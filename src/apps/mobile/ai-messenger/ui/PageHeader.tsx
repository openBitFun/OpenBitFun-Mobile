import { keyboardFrame, platform, View, type JSX } from "nsh";
import { Button, NavPage } from "nsh/base";
import { androidGlass, hasAndroidGlass } from "./androidGlass";
import { ControlIcon } from "./ControlIcon";
import { Copy } from "./Copy";

export function PageHeader(p: { title: string; subtitle?: string; large?: boolean; back?: () => void; action?: JSX.Element }) {
  return <View class="min-h-14 flex-row items-center gap-3 px-4 py-2 android:py-2.5 bg-background">
    {p.back ? <Button accessibilityLabel="返回" onPress={p.back}
      style={androidGlass(true)}
      class={`h-10 w-10 items-center justify-center rounded-full active:opacity-70 ${hasAndroidGlass ? "" : "bg-card border border-border"}`}>
      <ControlIcon name="back" size={20}/>
    </Button> : null}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold size={p.large ? 24 : 17} lines={1}>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted lines={1}>{p.subtitle}</Copy> : null}
    </View>
    {p.action}
  </View>;
}

// Large titles track a Scroll at the top of the page. UIKit owns the
// top inset and the interactive back gesture. Other hosts keep the app bar.
export function Screen(p: {
  title: string; large?: boolean; back: () => void; action?: JSX.Element;
  keyboard?: boolean; children?: JSX.Element;
}) {
  const native = platform.os === "ios";
  return <NavPage title={p.title} headerBackTitle="" headerVisible={native} headerShadowVisible={false}
    headerLargeTitle={native && p.large} headerTransparent={native && p.large}
    headerClass="bg-grouped text-label tint-label" headerRight={native ? p.action : undefined}>
    <View class={`flex-1 bg-background ios:bg-grouped pb-[env(safe-area-inset-bottom)] ${native ? "" : "pt-[env(safe-area-inset-top)]"}`}>
      {native ? null : <PageHeader title={p.title} back={p.back} action={p.action}/>}
      <View class="flex-1" style={{ paddingBottom: p.keyboard ? keyboardFrame().height : 0 }}>
        {p.children}
      </View>
    </View>
  </NavPage>;
}
