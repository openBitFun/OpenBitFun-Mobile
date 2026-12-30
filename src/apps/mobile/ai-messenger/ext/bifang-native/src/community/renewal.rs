//! Native-only rotating Community credentials. No secrets cross the NSH bridge.
use super::*;
use rand::RngCore;

const OUTBOX: &str = "community.revocations.v1";
const RETRY: &str = "暂时无法续期社区登录，稍后将自动重试";
const CHANGED: &str = "社区账号已切换";

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Grant {
    refresh: String,
    revoke: String,
    renew_at: i64,
    pending: Option<String>,
    #[serde(skip)]
    retry_at: i64,
}

#[derive(Serialize, Deserialize, Clone)]
struct Revocation {
    base: String,
    revoke: String,
}

fn secret(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit())
}

pub(super) fn family(cookie: &str) -> Option<&str> {
    let (prefix, access) = cookie.rsplit_once('.')?;
    let value = prefix.split_once('=').map_or(prefix, |p| p.1);
    (is_hex32(value.strip_prefix("m1.")?) && secret(access)).then_some(prefix)
}

fn renew_at(data: &Value) -> Result<i64, String> {
    let ttl = data["expiresIn"]
        .as_i64()
        .filter(|v| (1..=43200).contains(v))
        .ok_or(RETRY)?;
    Ok(now_ms() + (ttl - 600.min(ttl / 2)) * 1000)
}

impl Grant {
    pub(super) fn from_login(body: &Value, value: &str) -> Result<Option<Self>, String> {
        let data = &body["mobile"];
        if data.is_null() && family(value).is_none() {
            return Ok(None);
        }
        if family(value).is_none() {
            return Err("无效的移动端登录响应".into());
        }
        let read = |field: &str| {
            data[field]
                .as_str()
                .filter(|v| secret(v))
                .map(str::to_owned)
                .ok_or("无效的移动端登录凭据")
        };
        Ok(Some(Self {
            refresh: read("refresh")?,
            revoke: read("revoke")?,
            renew_at: renew_at(data)?,
            pending: None,
            retry_at: 0,
        }))
    }
}

impl CommunityClient {
    fn store_grant(
        &self,
        base: &str,
        name: &str,
        token: &str,
        grant: &Grant,
    ) -> Result<(), String> {
        let saved = SavedSession {
            base_url: base.to_owned(),
            cookie_name: name.to_owned(),
            cookie_value: token.to_owned(),
            mobile: Some(grant.clone()),
        };
        let data = serde_json::to_string(&saved).map_err(|_| RETRY)?;
        self.secrets
            .set(SECRET_KEY_SESSION, &data)
            .map_err(|_| RETRY.to_string())
    }

    pub(super) async fn credentials(&self) -> Result<(String, String), String> {
        let (base, cookie) = self.load_creds()?;
        let due = self
            .state
            .lock()
            .unwrap()
            .mobile
            .as_ref()
            .is_some_and(|g| g.pending.is_some() || now_ms() >= g.renew_at);
        if due {
            self.renew(&base, &cookie).await
        } else {
            Ok((base, cookie))
        }
    }

    // Concurrent inbox, IM and notification calls wait for the same rotation.
    // Never replay an application write or take over a displaced IM connection.
    pub(super) async fn renew(&self, base: &str, cookie: &str) -> Result<(String, String), String> {
        let _guard = self.rotating.lock().await;
        let (name, refresh, next) = {
            let mut state = self.state.lock().unwrap();
            let (name, value) = state.session_cookie.clone().ok_or(CHANGED)?;
            if !state.matches_session(base, cookie) {
                let current = format!("{name}={value}");
                if state.base_url == base
                    && family(cookie).is_some()
                    && family(cookie) == family(&current)
                {
                    return Ok((base.into(), current));
                }
                return Err(CHANGED.into());
            }
            let grant = state.mobile.as_mut().ok_or(CHANGED)?;
            if grant.retry_at > now_ms() {
                return Err(RETRY.into());
            }
            grant.retry_at = now_ms() + 3000;
            let next = match &grant.pending {
                Some(s) => s.clone(),
                None => {
                    let mut bytes = [0; 32];
                    rand::rngs::OsRng
                        .try_fill_bytes(&mut bytes)
                        .map_err(|_| RETRY)?;
                    let next: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
                    let mut staged = grant.clone();
                    staged.pending = Some(next.clone());
                    self.store_grant(base, &name, &value, &staged)?;
                    *grant = staged;
                    next
                }
            };
            (name, grant.refresh.clone(), next)
        };
        let response = self
            .http
            .post(format!("{base}/api/auth/mobile/refresh"))
            .header(COOKIE, cookie)
            .header("X-OBF-Client", "community")
            .header("X-OBF-Mobile", "1")
            .json(&json!({"refresh":refresh,"next":next}))
            .send()
            .await
            .map_err(|_| RETRY)?;
        if response.status().as_u16() == 401 {
            if self.clear_session(Some((base, cookie))) {
                return Err("unauthorized: 社区登录已失效，请重新连接".into());
            }
            return Err(CHANGED.into());
        }
        if !response.status().is_success() {
            return Err(RETRY.into());
        }
        let (_, token) = extract_named_cookie(response.headers(), &[name.as_str()]).ok_or(RETRY)?;
        let new_cookie = format!("{name}={token}");
        if family(&new_cookie).is_none() || family(&new_cookie) != family(cookie) {
            return Err(RETRY.into());
        }
        let result = response.json::<Value>().await.map_err(|_| RETRY)?;
        let mut state = self.state.lock().unwrap();
        if !state.matches_session(base, cookie) {
            return Err(CHANGED.into());
        }
        let mut updated = state.mobile.clone().ok_or(CHANGED)?;
        updated.refresh = next;
        updated.pending = None;
        updated.renew_at = renew_at(&result)?;
        updated.retry_at = 0;
        self.store_grant(base, &name, &token, &updated)?;
        state.session_cookie = Some((name, token));
        state.mobile = Some(updated);
        Ok((base.into(), new_cookie))
    }

    fn revocations(&self) -> Result<Vec<Revocation>, String> {
        match self
            .secrets
            .get(OUTBOX)
            .map_err(|_| "暂时无法读取设备注销记录")?
        {
            Some(raw) => serde_json::from_str(&raw).map_err(|_| "设备注销记录不可用".to_owned()),
            None => Ok(vec![]),
        }
    }
    fn save_revocations(&self, items: &[Revocation]) -> Result<(), String> {
        if items.is_empty() {
            self.secrets.delete(OUTBOX)
        } else {
            self.secrets.set(
                OUTBOX,
                &serde_json::to_string(items).map_err(|_| "无法保存设备注销记录")?,
            )
        }
        .map_err(|_| "无法保存设备注销记录".to_owned())
    }
    pub(super) fn queue_revocation(&self) -> Result<bool, String> {
        let state = self.state.lock().unwrap();
        let Some(grant) = &state.mobile else {
            return Ok(false);
        };
        let mut items = self.revocations()?;
        items.push(Revocation {
            base: state.base_url.clone(),
            revoke: grant.revoke.clone(),
        });
        self.save_revocations(&items)?;
        Ok(true)
    }

    // Offline logout retains only a one-purpose revocation secret. Retry in
    // the native runtime, including on next launch, without blocking cache reads.
    pub fn resume_revocations(self: &Arc<Self>) {
        let client = Arc::clone(self);
        tokio::spawn(async move {
            let Ok(_guard) = client.revoking.try_lock() else {
                return;
            };
            let mut wait = 5;
            loop {
                let Ok(items) = client.revocations() else {
                    return;
                };
                if items.is_empty() {
                    return;
                }
                for row in items {
                    let result = client
                        .http
                        .post(format!("{}/api/auth/mobile/revoke", row.base))
                        .header("X-OBF-Client", "community")
                        .header("X-OBF-Mobile", "1")
                        .json(&json!({"revoke":row.revoke}))
                        .send()
                        .await;
                    if result.is_ok_and(|r| r.status().is_success()) {
                        let _state = client.state.lock().unwrap();
                        if let Ok(mut latest) = client.revocations() {
                            latest.retain(|item| item.revoke != row.revoke);
                            let _ = client.save_revocations(&latest);
                        }
                    }
                }
                if client.revocations().is_ok_and(|items| items.is_empty()) {
                    return;
                }
                tokio::time::sleep(Duration::from_secs(wait)).await;
                wait = (wait * 2).min(300);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::{TcpListener, TcpStream};

    fn request(listener: &TcpListener, path: &str) -> (TcpStream, Value) {
        let (mut stream, _) = listener.accept().unwrap();
        let mut reader = BufReader::new(&mut stream);
        let mut headers = String::new();
        while !headers.ends_with("\r\n\r\n") {
            assert!(reader.read_line(&mut headers).unwrap() > 0)
        }
        assert!(headers.starts_with(&format!("POST /api/{path} ")));
        let lower = headers.to_ascii_lowercase();
        assert!(lower.contains("x-obf-mobile: 1"));
        assert!(!lower.contains("\r\norigin:"));
        let len: usize = lower
            .lines()
            .find_map(|line| line.strip_prefix("content-length: "))
            .unwrap()
            .parse()
            .unwrap();
        let mut body = vec![0; len];
        reader.read_exact(&mut body).unwrap();
        (stream, serde_json::from_slice(&body).unwrap())
    }
    fn respond(mut stream: TcpStream, code: u16, headers: &str, value: Value) {
        let body = value.to_string();
        write!(stream,"HTTP/1.1 {code} Test\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
    }
    fn client(store: Arc<dyn SecretStore>) -> CommunityClient {
        let mut c = CommunityClient::new(store);
        c.http = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(3))
            .build()
            .unwrap();
        c
    }
    fn access(c: &str) -> String {
        format!("m1.{}.{}", "a".repeat(32), c.repeat(64))
    }
    fn header(c: &str) -> String {
        format!(
            "Set-Cookie: obf_local_session={}; HttpOnly; Path=/\r\n",
            access(c)
        )
    }
    fn sign_in(listener: &TcpListener) {
        let (socket, _) = request(listener, "local");
        respond(
            socket,
            200,
            &header("b"),
            json!({"ok":true,"mobile":{"refresh":"c".repeat(64),"revoke":"d".repeat(64),"expiresIn":43200}}),
        );
    }

    #[tokio::test]
    async fn staged_rotation_survives_restart_and_coalesces_parallel_requests() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Arc::new(crate::secret_store::SandboxSecretStore::open(tmp.path()).unwrap());
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            sign_in(&listener);
            let (socket, first) = request(&listener, "auth/mobile/refresh");
            assert_eq!(first["refresh"], "c".repeat(64));
            assert!(secret(first["next"].as_str().unwrap()));
            drop(socket);
            let (retry, second) = request(&listener, "auth/mobile/refresh");
            assert_eq!(first, second);
            respond(
                retry,
                200,
                &header("e"),
                json!({"ok":true,"expiresIn":43200}),
            );
            let (end, body) = request(&listener, "auth/mobile/revoke");
            assert_eq!(body, json!({"revoke":"d".repeat(64)}));
            respond(end, 200, "", json!({"ok":true}));
        });
        let original = client(store.clone());
        original
            .local_login(url.clone(), "chenmo".into())
            .await
            .unwrap();
        let before = original.load_creds().unwrap().1;
        original
            .state
            .lock()
            .unwrap()
            .mobile
            .as_mut()
            .unwrap()
            .renew_at = 0;
        assert_eq!(original.credentials().await.unwrap_err(), RETRY);
        assert_eq!(original.load_creds().unwrap().1, before);
        drop(original);
        let restored = client(store.clone());
        let (a, b, c) = tokio::join!(
            restored.credentials(),
            restored.credentials(),
            restored.credentials()
        );
        let after = a.unwrap();
        assert_eq!(b.unwrap(), after);
        assert_eq!(c.unwrap(), after);
        assert_ne!(before, after.1);
        assert_eq!(
            CachedPreview::tag(&url, &before),
            CachedPreview::tag(&url, &after.1)
        );
        let status = restored.status_json().unwrap();
        for s in ["c", "d", "e"] {
            assert!(!status.contains(&s.repeat(64)))
        }
        assert_eq!(client(store.clone()).load_creds().unwrap(), after);
        restored.logout().await.unwrap();
        assert!(store.get(SECRET_KEY_SESSION).unwrap().is_none());
        assert!(store.get(OUTBOX).unwrap().is_some());
        let next = Arc::new(client(store.clone()));
        next.resume_revocations();
        tokio::time::timeout(Duration::from_secs(3), async {
            while store.get(OUTBOX).unwrap().is_some() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        server.join().unwrap();
    }

    #[tokio::test]
    async fn unauthorized_state_refreshes_once_but_revoked_grant_clears_login() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Arc::new(crate::secret_store::SandboxSecretStore::open(tmp.path()).unwrap());
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            sign_in(&listener);
            for i in 0..2 {
                let (mut stream, _) = listener.accept().unwrap();
                let mut bytes = [0; 2048];
                let n = stream.read(&mut bytes).unwrap();
                let headers = String::from_utf8_lossy(&bytes[..n]);
                assert!(headers.starts_with("GET /api/state"));
                assert!(headers.contains(&access(if i == 0 { "b" } else { "e" })));
                if i == 0 {
                    respond(stream, 401, "", json!({}));
                    let (socket, _) = request(&listener, "auth/mobile/refresh");
                    respond(
                        socket,
                        200,
                        &header("e"),
                        json!({"ok":true,"expiresIn":43200}),
                    );
                } else {
                    respond(
                        stream,
                        200,
                        "",
                        json!({"currentUserId":"chenmo","repo":"demo","issueIndex":{},"spaces":[]}),
                    );
                }
            }
            let (end, _) = request(&listener, "auth/mobile/refresh");
            respond(end, 401, "", json!({}));
        });
        let app = client(store.clone());
        app.local_login(url, "chenmo".into()).await.unwrap();
        app.fetch_snapshot(false).await.unwrap();
        app.state.lock().unwrap().mobile.as_mut().unwrap().renew_at = 0;
        assert!(
            app.credentials()
                .await
                .unwrap_err()
                .starts_with("unauthorized:")
        );
        assert!(store.get(SECRET_KEY_SESSION).unwrap().is_none());
        assert!(store.get(PREVIEW_KEY).unwrap().is_none());
        server.join().unwrap();
    }
}
