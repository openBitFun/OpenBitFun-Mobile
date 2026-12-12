import { PendingLoginPanel } from "../components/PendingLoginPanel";
import { accountSignIn } from "./accountSignIn";
import { keyboardFrame, signal, View } from "nsh";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, Feedback } from "../ui";
import { authState, hapticSelection, hapticSuccess, pendingLogin, skipWelcomeLogin } from "../store";
import { navigation } from "../navigation";

export function WelcomeScreen() {
  const auth = () => authState();
  const relayUrlDraft = signal(auth().relayUrl);
  const { busy, feedback, startSignIn, openPage, check, cancel } = accountSignIn(relayUrlDraft);

  function openByoSetup() {
    hapticSelection();
    navigation.push({ name: "model_setup" });
    skipWelcomeLogin();
  }

  function enterWorkspace() {
    hapticSelection();
    skipWelcomeLogin();
  }

  return <View
    class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    style={{ paddingBottom: keyboardFrame().height }}
  >
    <View class="flex-1 justify-center px-7 pb-8">
      <View class="items-center gap-5">
        <BifangSprite mood={pendingLogin() ? "running" : "idle"} size={88} interactive/>
        <View class="items-center gap-2">
          <Copy bold size={27}>毕方</Copy>
          <Copy size={15} muted class="text-center">记得你的习惯，也接得上电脑上的工作</Copy>
        </View>
      </View>
      <View class="mt-12 gap-1 border-t border-border pt-5">
        <Copy size={13} bold>开始使用个人助理</Copy>
        <Copy size={12} muted>账号开通托管服务后会自动启用，也可以连接你自己的模型。</Copy>
      </View>
    </View>

    <View class="px-6 pb-5 gap-2.5">
      {feedback() ? <Feedback message={feedback()!.text} tone={feedback()!.ok ? "neutral" : "warning"}/> : null}

      {pendingLogin() ? <PendingLoginPanel showMethods code={pendingLogin()?.userCode}
          onOpen={openPage} onCheck={check} onCancel={cancel}/> : <>
        <Action variant="primary" testID="welcome-sign-in" busy={busy()}
          title={busy() ? "正在前往登录…" : "登录并检查托管服务"} onPress={() => void startSignIn()}/>
        <Action variant="secondary" testID="welcome-configure-byo" title="连接自己的模型"
          onPress={openByoSetup}/>
        <View role="button" focusable testID="welcome-skip-login" onPress={enterWorkspace}
          class="min-h-11 items-center justify-center active:opacity-60">
          <Copy size={13} muted>先浏览工作区</Copy>
        </View>
      </>}
    </View>
  </View>;
}
