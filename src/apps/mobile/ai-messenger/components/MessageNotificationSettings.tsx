import { View } from "nsh";
import { Switch } from "nsh/base";
import type { NotificationPreferences } from "../domain/messageNotifications.ts";
import {
  checkNotifications, notificationError, notificationPermission, notificationPreferences,
  notificationSettingsReady, setNotificationPreference,
} from "../runtime/messageNotifications";
import { remoteStatus } from "../runtime/remotePush";
import { Copy, ListGroup } from "../ui";

export function MessageNotificationSettings() {
  const available = () => notificationPermission() === "granted";
  const system = () => available() && notificationPreferences().system;
  const description = () => ({
    loading: "正在读取系统权限", denied: "请在系统设置中允许毕方发送通知",
    unavailable: "当前设备暂不支持系统通知", default: "开启时将申请通知权限",
    granted: "后台运行时提醒并更新角标",
  })[notificationPermission()];

  function row(key: keyof NotificationPreferences, title: string, hint?: string, last = false) {
    const checked = () => key === "system" ? system() : notificationPreferences()[key];
    const disabled = () => !notificationSettingsReady() || (key === "system" && !["default", "granted"].includes(notificationPermission()))
      || (key === "preview" && !system());
    return <View class={"mx-4 py-3 min-h-[54px] flex-row items-center gap-3" + (last ? "" : " border-b border-border")}>
      <View class="flex-1 gap-1">
        <Copy size={16}>{title}</Copy>
        {hint ? <Copy size={13} muted>{hint}</Copy> : null}
      </View>
      <Switch testID={"im-notify-" + key} accessibilityLabel={title} checked={checked()} disabled={disabled()}
        class="h-11 w-[52px] items-center justify-center disabled:opacity-45"
        trackClass="w-[50px] h-[30px] rounded-full bg-im-muted/30 checked:bg-im-tint p-[2px] justify-center"
        thumbClass="h-[26px] w-[26px] rounded-full bg-white checked:translate-x-5 transition-transform"
        onChange={({ checked }) => {
          if (key === "system" && checked && !available()) void checkNotifications(true);
          else setNotificationPreference(key, checked);
        }}/>
    </View>;
  }

  const footer = () => {
    if (!system()) return "应用内显示横幅。开启系统通知后，可在后台接收提醒。";
    if (remoteStatus() === "ready") return "社区离线提醒已开启。离线通知仅显示通用提示，点击后查看会话。";
    if (remoteStatus() === "waiting") return "正在连接社区离线提醒服务…";
    return "仅在应用运行时提醒。当前设备暂未连接社区离线提醒服务。";
  };
  return <ListGroup title="消息通知" footer={notificationError() || footer()}>
    {row("system", "系统通知", description())}
    {row("preview", "显示消息预览", "锁屏可见发件人和消息内容")}
    {row("messages", "私信、纸条和留言")}
    {row("mentions", "@ 提及我")}
    {row("assistants", "助理消息和请示")}
    {row("quiet", "免打扰", "暂停提醒和振动，保留未读数", true)}
  </ListGroup>;
}
