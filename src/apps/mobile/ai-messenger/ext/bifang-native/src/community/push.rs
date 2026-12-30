use super::*;
use std::path::PathBuf;

const INSTALLATION: &str = "community.push.installation.v1";
const APP: &str = "com.openbitfun.messenger.prototype";

#[cfg(target_os = "ios")]
pub(crate) mod apple {
    use nsh_platform_apple::notifications::{
        ForeignNotification, ForeignNotificationHandler, Presentation, set_foreign_handler,
    };
    use nsh_platform_ios::ApplicationEvent;
    use objc2::{MainThreadMarker, msg_send};
    use objc2_ui_kit::UIApplication;
    use std::sync::{Mutex, Once};
    pub(super) static TOKEN: Mutex<Option<String>> = Mutex::new(None);
    pub(super) static PRESS: Mutex<Option<String>> = Mutex::new(None);

    struct Handler;
    impl ForeignNotificationHandler for Handler {
        fn presentation(&self, _: &ForeignNotification) -> Presentation {
            Presentation::default()
                .banner(false)
                .sound(false)
                .badge(false)
                .list(false)
        }
        fn pressed(&self, event: &ForeignNotification) {
            if let Some(id) = event.user_info.get("obfPush").and_then(|v| v.as_str()) {
                *PRESS.lock().unwrap() = Some(id.to_owned());
            }
        }
    }

    pub(crate) fn install() {
        static ONCE: Once = Once::new();
        if MainThreadMarker::new().is_none() {
            return;
        }
        ONCE.call_once(|| {
            nsh_platform_ios::on_application_event(|event| match event {
                ApplicationEvent::Launched { .. } => set_foreign_handler(Handler),
                ApplicationEvent::RegisteredForRemoteNotifications { device_token, .. } => {
                    *TOKEN.lock().unwrap() =
                        Some(device_token.iter().map(|b| format!("{b:02x}")).collect());
                }
                ApplicationEvent::FailedToRegisterForRemoteNotifications { .. } => {
                    *TOKEN.lock().unwrap() = None
                }
                _ => {}
            })
        });
    }
    pub(super) fn request() {
        dispatch2::DispatchQueue::main().exec_async(|| {
            let app = UIApplication::sharedApplication(MainThreadMarker::new().unwrap());
            // UIKit requires this on the main thread. The NSH app delegate returns the token.
            let _: () = unsafe { msg_send![&*app, registerForRemoteNotifications] };
        });
    }
}

fn reference(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit())
}

impl CommunityClient {
    pub async fn remote_push(
        &self,
        op: &str,
        payload: &str,
        dir: Option<PathBuf>,
    ) -> Result<String, String> {
        let mut data: Value = serde_json::from_str(payload).map_err(|_| "invalid_push_payload")?;
        let dir = dir.ok_or("push_unavailable")?;
        let enabled = dir.join("enabled");
        if op == "disable" {
            let _ = std::fs::remove_file(enabled);
            let _ = std::fs::remove_file(dir.join("token"));
            return Ok("{}".into());
        }
        if op == "enable" {
            std::fs::create_dir_all(&dir).map_err(|_| "push_storage")?;
            std::fs::write(enabled, b"1").map_err(|_| "push_storage")?;
            #[cfg(target_os = "ios")]
            apple::request();
            return Ok("{}".into());
        }
        #[cfg(target_os = "ios")]
        let token = apple::TOKEN.lock().unwrap().clone();
        #[cfg(not(target_os = "ios"))]
        let token = std::fs::read_to_string(dir.join("token")).ok();
        let token = token.filter(|s| (32..=4096).contains(&s.len()) && enabled.exists());
        if op == "poll" {
            #[cfg(target_os = "ios")]
            let press = apple::PRESS.lock().unwrap().take();
            #[cfg(not(target_os = "ios"))]
            let press = std::fs::read_to_string(dir.join("press"))
                .ok()
                .inspect(|_| {
                    let _ = std::fs::remove_file(dir.join("press"));
                });
            use sha2::{Digest, Sha256};
            let revision = token.map(|t| format!("{:x}", Sha256::digest(t.as_bytes())));
            return Ok(
                json!({"revision":revision,"press":press.filter(|s|reference(s))}).to_string(),
            );
        }
        let (base, cookie) = self.credentials().await?;
        if base != DEFAULT_COMMUNITY_URL
            && !cfg!(test)
            && option_env!("BIFANG_PUSH_ORIGIN") != Some(base.as_str())
        {
            return Err("push_unavailable".into());
        }
        let account = data
            .get("account")
            .and_then(Value::as_str)
            .ok_or("push_account")?;
        {
            let state = self.state.lock().unwrap();
            if !state.matches_session(&base, &cookie)
                || state.last_user.as_ref().map(|u| u.0.as_str()) != Some(account)
            {
                return Err("push_account".into());
            }
        }
        let id = match self.secrets.get(INSTALLATION).map_err(|_| "push_storage")? {
            Some(id) if reference(&id) => id,
            _ if op == "register" => {
                let id = uuid::Uuid::new_v4().simple().to_string();
                self.secrets
                    .set(INSTALLATION, &id)
                    .map_err(|_| "push_storage")?;
                id
            }
            _ => return Ok("{}".into()),
        };
        let url = format!("{base}/api/push/installations/{id}");
        let request = match op {
            "register" => {
                let provider = if cfg!(target_os = "ios") {
                    "apns"
                } else if cfg!(target_os = "android") {
                    "fcm"
                } else {
                    "huawei"
                };
                let environment =
                    if provider == "apns" && option_env!("BIFANG_APNS_ENV") == Some("sandbox") {
                        "sandbox"
                    } else {
                        "production"
                    };
                let prefs = &mut data["body"];
                if !prefs.is_object() {
                    return Err("invalid_push_payload".into());
                }
                prefs["token"] = json!(token.ok_or("push_wait")?);
                prefs["provider"] = json!(provider);
                prefs["environment"] = json!(environment);
                prefs["appId"] = json!(APP);
                self.http.put(url).json(prefs)
            }
            "update" => self.http.post(url).json(&data["body"]),
            "remove" => self.http.delete(url).json(&json!({})),
            "resolve" => {
                let event = data["event"]
                    .as_str()
                    .filter(|s| reference(s))
                    .ok_or("push_reference")?;
                self.http.get(format!("{base}/api/push/events/{event}"))
            }
            _ => return Err("invalid_push_operation".into()),
        };
        let response = request
            .header(COOKIE, &cookie)
            .header(ORIGIN, &base)
            .header("X-OBF-Client", "community")
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .map_err(|_| "push_transport")?;
        if !response.status().is_success() {
            return Err(format!("push_http_{}", response.status().as_u16()));
        }
        let result = response.text().await.map_err(|_| "push_transport")?;
        if !self.state.lock().unwrap().matches_session(&base, &cookie) {
            return Err("push_account".into());
        }
        Ok(result)
    }
}

#[cfg(all(test, not(target_os = "ios")))]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};

    #[tokio::test]
    async fn token_and_tap_stay_scoped_to_current_login() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = crate::secret_store::SandboxSecretStore::open(tmp.path()).unwrap();
        let dir = tmp.path().join("push");
        let mut client = CommunityClient::new(Arc::new(storage));
        client.http = reqwest::Client::builder().no_proxy().build().unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        client
            .persist_session(&url, "obf_session", "fixture", None)
            .unwrap();
        client.state.lock().unwrap().last_user = Some(("gh-1".into(), "one".into(), false));
        let account = json!({"account":"gh-1","body":{"quiet":false}}).to_string();
        let token = "aa".repeat(32);
        client
            .remote_push("enable", "{}", Some(dir.clone()))
            .await
            .unwrap();
        std::fs::write(dir.join("token"), &token).unwrap();
        std::fs::write(dir.join("press"), "ab".repeat(16)).unwrap();
        let state = client
            .remote_push("poll", "{}", Some(dir.clone()))
            .await
            .unwrap();
        assert!(!state.contains(&token));
        assert!(state.contains(&"ab".repeat(16)));
        assert!(!dir.join("press").exists());
        assert!(
            client
                .remote_push("register", r#"{"account":"gh-2"}"#, Some(dir.clone()))
                .await
                .is_err()
        );
        let handle = std::thread::spawn(move || {
            let mut installation = String::new();
            for method in ["PUT", "POST", "DELETE"] {
                let (mut stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&mut stream);
                let mut headers = String::new();
                while !headers.ends_with("\r\n\r\n") {
                    assert!(reader.read_line(&mut headers).unwrap() > 0)
                }
                let first = headers.lines().next().unwrap();
                assert!(first.starts_with(&format!("{method} /api/push/installations/")));
                let id = first
                    .split_whitespace()
                    .nth(1)
                    .unwrap()
                    .split('/')
                    .next_back()
                    .unwrap();
                assert!(reference(id));
                if installation.is_empty() {
                    installation = id.to_string()
                }
                assert_eq!(installation, id);
                let lower = headers.to_ascii_lowercase();
                assert!(lower.contains("cookie: obf_session=fixture"));
                assert!(lower.contains("x-obf-client: community"));
                let len: usize = lower
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                let mut body = vec![0; len];
                reader.read_exact(&mut body).unwrap();
                assert_eq!(
                    String::from_utf8(body).unwrap().contains(&token),
                    method == "PUT"
                );
                stream
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}",
                    )
                    .unwrap();
            }
        });
        for operation in ["register", "update", "remove", "disable"] {
            client
                .remote_push(operation, &account, Some(dir.clone()))
                .await
                .unwrap();
        }
        handle.join().unwrap();
        assert!(!dir.join("token").exists());
    }
}
