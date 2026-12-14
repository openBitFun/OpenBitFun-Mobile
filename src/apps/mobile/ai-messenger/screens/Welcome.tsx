import { PendingLoginPanel } from "../components/PendingLoginPanel";
import { accountSignIn } from "./accountSignIn";
import { Scroll, signal, View } from "nsh";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, Feedback } from "../ui";
import { authState, hapticSelection, pendingLogin, skipWelcomeLogin } from "../store";
import { navigation } from "../navigation";

export function WelcomeScreen() {
  const auth = () => authState();
  const relayUrlDraft = signal(auth().relayUrl);
  const { busy, feedback, startSignIn, openPage, check, cancel } = accountSignIn(relayUrlDraft, () => navigation.routes().length === 1);

  function openByoSetup() {
    hapticSelection();
    navigation.push({ name: "model_setup", initialMode: "byo" });
  }

  function enterWorkspace() {
    hapticSelection();
    skipWelcomeLogin();
  }

  return <View
    class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
  >
    <Scroll class="flex-1" contentClass="grow justify-between px-6 pt-5 pb-3 gap-6">
      <View class="grow justify-center py-6">
        <View class="items-center gap-5">
          <View class="h-28 w-28 rounded-[34px] border border-border bg-card items-center justify-center">
            <BifangSprite mood={pendingLogin() ? "running" : "idle"} size={88} interactive/>
          </View>
          <View class="items-center gap-2">
            <Copy bold size={28}>毕方</Copy>
            <Copy size={15} muted class="text-center">记得你的习惯，也接得上电脑上的工作</Copy>
          </View>
          <View class="flex-row flex-wrap justify-center gap-2 pt-1">
            {(["记得偏好", "接续电脑工作", "操作前先确认"] as const).map(tag =>
              <View class="rounded-full border border-border bg-card px-3 py-1">
                <Copy size={12} muted>{tag}</Copy>
              </View>)}
          </View>
        </View>
      </View>
      <View class="gap-2.5">
        {!pendingLogin() ? <Copy size={13} muted class="text-center pb-2">登录后可选择官方托管，也可以直接连接自己的模型。</Copy> : null}
        {feedback() ? <Feedback message={feedback()!.text} tone={feedback()!.ok ? "neutral" : "warning"}/> : null}

        {pendingLogin() ? <PendingLoginPanel showMethods code={pendingLogin()?.userCode}
            onOpen={openPage} onCheck={check} onCancel={cancel}/> : <>
          <Action variant="primary" testID="welcome-sign-in" busy={busy()}
            title={busy() ? "正在前往登录…" : "登录 OpenBitFun"} onPress={() => void startSignIn()}/>
          <Action variant="secondary" testID="welcome-configure-byo" title="连接自己的模型"
            onPress={openByoSetup}/>
          <View role="button" focusable testID="welcome-skip-login" onPress={enterWorkspace}
            class="min-h-11 items-center justify-center active:opacity-60">
            <Copy size={13} muted>先浏览工作区</Copy>
          </View>
        </>}
      </View>
    </Scroll>
  </View>;
}
