import { effect, keyboardFrame, openUrl, signal, View } from "nsh";
import { Input } from "nsh/base";
import { BifangSprite } from "../components/BifangCompanion";
import { Copy } from "../components/Primitives";
import {
  authState, beginRelaySignIn, cancelActiveLogin, hapticSelection, hapticSuccess,
  pendingLogin, pollActiveLogin, skipWelcomeLogin, updateRelayUrl
} from "../store";

export function WelcomeScreen() {
  const auth = () => authState();
  const showServer = signal(false);
  const relayUrlDraft = signal(auth().relayUrl);
  const busy = signal(false);
  const feedback = signal<{ ok: boolean; text: string } | null>(null);

  effect(() => {
    const active = pendingLogin();
    if (!active) return;
    const timer = setInterval(() => {
      void pollActiveLogin().then(res => {
        if (res.completed) {
          hapticSuccess();
          feedback.set({ ok: true, text: res.message ?? "登录成功，正在进入…" });
        } else if (res.status !== "pending") {
          feedback.set({ ok: false, text: res.message ?? "登录未完成或已过期" });
        }
      }).catch(err => {
        feedback.set({ ok: false, text: "无法确认登录状态：" + String(err) });
      });
    }, Math.max(2000, active.intervalSeconds * 1000));
    return () => clearInterval(timer);
  });

  async function startSignIn() {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      const targetRelay = relayUrlDraft().trim();
      const started = await beginRelaySignIn(targetRelay || undefined);
      feedback.set({
        ok: true,
        text: started.userCode
          ? `请在浏览器输入验证码 ${started.userCode} 完成登录`
          : "请在浏览器使用 GitHub 或邮箱完成登录",
      });
      if (started.verificationUrl) {
        void openUrl(started.verificationUrl).catch(() => {});
      }
    } catch (error) {
      feedback.set({ ok: false, text: "暂时连不上登录服务：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

  async function saveCustomServer() {
    if (busy()) return;
    busy.set(true);
    try {
      const updated = await updateRelayUrl(relayUrlDraft().trim());
      relayUrlDraft.set(updated.relayUrl);
      hapticSuccess();
      showServer.set(false);
      feedback.set({ ok: true, text: "已更新服务器地址" });
    } catch (error) {
      feedback.set({ ok: false, text: "服务器地址无效：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

  return <View
    class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    style={{ paddingBottom: keyboardFrame().height }}
  >
    {/* Unobtrusive top-right advanced entry for self-hosted server */}
    <View class="h-11 flex-row items-center justify-end px-5">
      <View role="button" focusable testID="welcome-relay-toggle"
        onPress={() => { hapticSelection(); showServer.set(!showServer()); }}
        class="min-h-10 justify-center px-2 active:opacity-60">
        <Copy size={13} muted>{showServer() ? "收起" : "服务器"}</Copy>
      </View>
    </View>

    {showServer() ? <View class="mx-5 rounded-2xl bg-secondary p-3.5 gap-2.5">
      <Copy size={12} muted>自定义服务器地址</Copy>
      <View class="flex-row items-center gap-2">
        <View class="min-w-0 flex-1">
          <Input testID="welcome-relay-url" value={relayUrlDraft()} onChange={({ value }) => relayUrlDraft.set(value)}
            placeholder="https://remote.openbitfun.com/relay?v=1.0.10"
            class="min-h-10 rounded-xl bg-background px-3 text-foreground"/>
        </View>
        <View role="button" focusable disabled={busy()} onPress={() => void saveCustomServer()}
          class="h-10 items-center justify-center rounded-xl bg-primary px-4 disabled:opacity-40 active:opacity-80">
          <Copy size={13} bold class="text-primary-foreground">保存</Copy>
        </View>
      </View>
    </View> : null}

    {/* Cohesive brand lockup positioned slightly above optical center */}
    <View class="flex-1 items-center justify-center px-7 pb-10">
      <View class="items-center gap-4">
        <BifangSprite mood={pendingLogin() ? "running" : "idle"} size={92} interactive/>
        <View class="items-center gap-2">
          <Copy bold size={26}>OpenBitFun</Copy>
          <Copy size={15} muted class="text-center">你的随身 AI 助手，与电脑保持同步</Copy>
        </View>
      </View>
    </View>

    {/* Bottom decision group — only the user's real choices, zero web boilerplate */}
    <View class="px-6 pb-5 gap-2">
      {feedback() ? <View class={`mb-1 rounded-xl px-3.5 py-2.5 ${feedback()!.ok ? "bg-secondary" : "bg-obf-warning"}`}>
        <Copy size={12} class={feedback()!.ok ? "text-foreground" : "text-obf-warning-ink"}>
          {feedback()!.text}
        </Copy>
      </View> : null}

      {pendingLogin() ? <View class="rounded-2xl bg-secondary p-4 gap-3">
        <View class="gap-1">
          <Copy size={14} bold>等待浏览器完成登录</Copy>
          <Copy size={12} muted>支持 GitHub 账号或邮箱验证码</Copy>
        </View>
        {pendingLogin()!.userCode ? <Copy size={22} bold>{pendingLogin()!.userCode}</Copy> : null}
        {pendingLogin()!.verificationUrl ? <View role="button" focusable
          onPress={() => void openUrl(pendingLogin()!.verificationUrl!).catch(() => {})}
          class="self-start py-1 active:opacity-60">
          <Copy size={13} bold>重新打开登录页 ›</Copy>
        </View> : null}
        <View class="flex-row gap-2 pt-1">
          <View role="button" focusable onPress={() => void pollActiveLogin()}
            class="flex-1 h-12 items-center justify-center rounded-[14px] bg-primary px-4 active:opacity-85">
            <Copy size={14} bold class="text-primary-foreground">已完成登录</Copy>
          </View>
          <View role="button" focusable onPress={cancelActiveLogin}
            class="h-12 items-center justify-center rounded-[14px] bg-background px-4 active:opacity-70">
            <Copy size={14}>取消</Copy>
          </View>
        </View>
      </View> : <>
        <View role="button" focusable testID="welcome-sign-in" disabled={busy()} onPress={() => void startSignIn()}
          class="h-[50px] items-center justify-center rounded-[14px] bg-primary px-5 disabled:opacity-45 active:opacity-85">
          <Copy size={16} bold class="text-primary-foreground">
            {busy() ? "正在前往登录…" : "登录 OpenBitFun"}
          </Copy>
        </View>

        <View role="button" focusable testID="welcome-skip-login"
          onPress={() => { hapticSelection(); skipWelcomeLogin(); }}
          class="h-11 items-center justify-center active:opacity-55">
          <Copy size={14} muted>先在本地使用</Copy>
        </View>
      </>}
    </View>
  </View>;
}
