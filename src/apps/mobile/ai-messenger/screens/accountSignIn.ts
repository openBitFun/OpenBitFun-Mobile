import { effect, openUrl, platform, signal } from "nsh";
import { OAuth2 } from "nsh-oauth2";
import { beginRelaySignIn, cancelActiveLogin, hapticSuccess, pendingLogin, pollActiveLogin } from "../store";

const callbackUrl = "openbitfun://auth/callback";

export function accountSignIn(relayUrl: () => string) {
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
        feedback.set({ ok: false, text: result.message ?? "请重新登录" });
      }
      if (showingSession && !pendingLogin()) await OAuth2.closeAuthSession();
    } catch {
      if (pendingLogin() === active) feedback.set({ ok: false, text: "暂时无法确认登录状态，请重试。" });
    }
  }

  effect(() => {
    const active = pendingLogin();
    if (!active) return;
    const timer = setInterval(() => void check(), active.intervalSeconds * 1000);
    return () => clearInterval(timer);
  });

  async function openPage() {
    const active = pendingLogin();
    if (!active || showingSession) return;
    try {
      const url = new URL(active.verificationUrl);
      if (platform.os !== "ios") {
        if (!(await openUrl(url.href)).opened) throw new Error();
        return;
      }
      if (url.origin === "https://auth.openbitfun.com" && url.pathname === "/sign-in") {
        url.searchParams.set("returnTo", callbackUrl);
      }
      showingSession = true;
      const callback = await OAuth2.openAuthSession({ url: url.href, callbackScheme: "openbitfun" });
      if (pendingLogin() !== active) return;
      if (callback === null) {
        cancelActiveLogin();
        feedback.set(null);
      } else if (callback === callbackUrl) {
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
    } catch (error) {
      feedback.set({ ok: false, text: "无法开始登录：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

  function cancel() {
    cancelActiveLogin();
    feedback.set(null);
    if (showingSession) void OAuth2.closeAuthSession();
  }
  return { busy, feedback, startSignIn, openPage, check, cancel };
}
