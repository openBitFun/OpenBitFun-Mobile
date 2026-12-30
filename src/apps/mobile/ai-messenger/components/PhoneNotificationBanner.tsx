import { platform, safeArea, View } from "nsh";
import { Button } from "nsh/base";
import { activePhoneBanner, dismissPhoneBanner, hapticSelection, type PhoneAlert } from "../store";
import { ControlIcon, Copy } from "../ui";

function badgeLabel(kind: PhoneAlert["kind"]): string {
  switch (kind) {
    case "relay_approval": return "助理请示";
    case "assistant": return "助理消息";
    case "relay": return "助理转告";
    case "mention": return "@提及";
    case "guestbook": return "留言本";
    case "mail": return "信箱";
    case "dm": return "私信";
  }
}

export function PhoneNotificationBanner(p: {
  hidden?: boolean;
  inWorld?: boolean;
  onOpenAlert: (alert: PhoneAlert) => void;
}) {
  return <>{!p.hidden && activePhoneBanner() ? banner(activePhoneBanner()!) : null}</>;

  function banner(a: PhoneAlert) {
    const isIOS = platform.os === "ios";
    const isUrgent = a.kind === "relay_approval" || a.kind === "mention";

    return <View
      testID="phone-notification-banner"
      style={{
        position: "absolute",
        top: Math.max(12, safeArea().top + 8),
        left: 14,
        right: 14,
        pointerEvents: "box-none",
      }}>
      <Button testID="im-notification-open" accessibilityLabel={"查看" + (p.inWorld ? badgeLabel(a.kind) : a.title)}
        onPress={() => {
          hapticSelection();
          dismissPhoneBanner();
          p.onOpenAlert(a);
        }}
        class={`rounded-3xl border px-3.5 py-2.5 flex-row items-center gap-2.5 active:opacity-80 ${
          isUrgent
            ? "border-obf-warning-ink/40 bg-card/95"
            : isIOS
              ? "border-border/70 bg-card/90"
              : "border-border/70 bg-card/95"
        }`}
        style={isIOS ? { glassEffect: "regular" as const } : { boxShadow: "0 12px 28px rgba(0,0,0,0.20)" }}>
        <View class={`h-8 w-8 rounded-2xl items-center justify-center ${
          isUrgent ? "bg-obf-warning" : "bg-accent"
        }`}>
          <ControlIcon name={a.kind === "mail" ? "mail" : "chat"} size={15} tone={isUrgent ? "warning" : "link"}/>
        </View>
        {p.inWorld ? <View class="flex-1 min-w-0 flex-row items-center gap-2">
          <Copy size={14} bold lines={1} class="flex-1">{a.kind === "mention" ? "有人提到了你" : "收到新的" + badgeLabel(a.kind)}</Copy>
          <Copy size={13} bold class="text-obf-link">查看</Copy>
          <ControlIcon name="chevron" size={14} tone="link"/>
        </View> : <View class="flex-1 min-w-0 gap-0.5">
          <View class="flex-row items-center gap-1.5">
            <Copy size={15} bold lines={1} class="flex-1">{a.title}</Copy>
            <View class="rounded-full bg-secondary px-1.5 py-0.5">
              <Copy size={11} bold muted>{badgeLabel(a.kind)}</Copy>
            </View>
          </View>
          <Copy size={14} muted lines={1}>{a.body}</Copy>
        </View>}
      </Button>
    </View>;
  }
}
