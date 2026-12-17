import { effect, openUrl, platform, signal, WebView } from "nsh";
import { OAuth2 } from "nsh-oauth2";
import { beginRelaySignIn, cancelActiveLogin, hapticSuccess, pendingLogin, pollActiveLogin } from "../store";

const callbackUrl = "openbitfun://auth/callback";

export interface InAppAuthSession {
  url: string;
  userCode?: string | null;
  onCallback: () => void;
  onDismiss: () => void;
}

export const inAppAuthSession = signal<InAppAuthSession | null>(null);

export function closeInAppAuthSession(): void {
  inAppAuthSession.set(null);
}

export async function shouldUseInAppAuthWebView(): Promise<boolean> {
  if (platform.os === "ios") return false;
  if (platform.name !== "harmonyos" && platform.os !== "android") return false;
  return await WebView.available();
}

export function prepareAuthPageUrl(rawUrl: string, attachReturnTo: boolean): URL {
  const url = new URL(rawUrl);
  if (attachReturnTo && url.origin === "https://auth.openbitfun.com" && url.pathname === "/sign-in") {
    url.searchParams.set("returnTo", callbackUrl);
  }
  return url;
}

export function isAuthCallbackUrl(rawUrl: string | undefined): boolean {
  return typeof rawUrl === "string"
    && (rawUrl === callbackUrl || rawUrl.startsWith(callbackUrl + "?") || rawUrl.startsWith(callbackUrl + "#"));
}

export function accountSignIn(relayUrl: () => string, visible: () => boolean = () => true) {
  const busy = signal(false);
  const feedback = signal<{ ok: boolean; text: string } | null>(null);
  let showingSession = false;

  async function check() {
    const active = pendingLogin();
    if (!active) return;
    try {
      const result = await pollActiveLogin();
      if (result.completed) {
        hapticSuccess();
        feedback.set({ ok: true, text: "登录成功" });
      } else if (result.status !== "pending" && result.status !== "idle") {
        feedback.set({ ok: false, text: "本次登录未完成，请重新登录。" });
      }
      if (!pendingLogin()) {
        closeInAppAuthSession();
        if (showingSession) await OAuth2.closeAuthSession();
      }
    } catch {
      if (pendingLogin() === active) feedback.set({ ok: false, text: "暂时无法确认登录状态，请重试。" });
    }
  }

  effect(() => {
    const active = pendingLogin();
    if (!active || !visible()) return;
    const timer = setInterval(() => void check(), active.intervalSeconds * 1000);
    return () => clearInterval(timer);
  });

  async function openPage() {
    const active = pendingLogin();
    if (!active || showingSession) return;
    try {
      if (platform.os !== "ios") {
        if (await shouldUseInAppAuthWebView()) {
          const url = prepareAuthPageUrl(active.verificationUrl, true);
          inAppAuthSession.set({
            url: url.href,
            userCode: active.userCode,
            onCallback: () => {
              closeInAppAuthSession();
              void check();
            },
            onDismiss: () => {
              closeInAppAuthSession();
            },
          });
          return;
        }
        const externalUrl = prepareAuthPageUrl(active.verificationUrl, false);
        if (!(await openUrl(externalUrl.href)).opened) throw new Error();
        return;
      }
      const url = prepareAuthPageUrl(active.verificationUrl, true);
      showingSession = true;
      const callback = await OAuth2.openAuthSession({ url: url.href, callbackScheme: "openbitfun" });
      if (pendingLogin() !== active) return;
      if (callback === null) {
        cancelActiveLogin();
        feedback.set(null);
      } else if (isAuthCallbackUrl(callback)) {
        await check();
      } else {
        throw new Error();
      }
    } catch {
      if (pendingLogin() === active) feedback.set({ ok: false, text: "无法打开或返回登录页，请重试。" });
    } finally {
      showingSession = false;
    }
  }

  async function startSignIn() {
    if (busy() || pendingLogin()) return;
    busy.set(true);
    feedback.set(null);
    try {
      await beginRelaySignIn(relayUrl().trim() || undefined);
      await openPage();
    } catch {
      feedback.set({ ok: false, text: "暂时无法登录，请检查网络后重试。" });
    } finally {
      busy.set(false);
    }
  }

  function cancel() {
    cancelActiveLogin();
    closeInAppAuthSession();
    feedback.set(null);
    if (showingSession) void OAuth2.closeAuthSession();
  }
  return { busy, feedback, startSignIn, openPage, check, cancel };
}
