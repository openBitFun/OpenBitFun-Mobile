import { Scroll, View } from "nsh";
import { isAvailable } from "nsh/mobile";
import { authState, bifangColor, bifangFinish, deviceListStatus, hapticSelection, modelConfig } from "../store";
import { navigation } from "../navigation";
import { BIFANG_COLORS } from "../assets";
import { BifangAvatar } from "../components/BifangCompanion";
import { ControlIcon, Copy, ListRow } from "../ui";
import type { State } from "../domain/types";

export function MeTab(p: { state: State; topInset?: number; bottomInset?: number }) {
  const auth = () => authState();
  const cfg = () => modelConfig();
  const coat = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const onlineCount = () => p.state.devices.filter(d => d.online && !d.presenceUnknown).length;
  const userInitial = () => {
    const login = auth().login?.trim();
    return login ? Array.from(login)[0].toUpperCase() : "我";
  };

  return <View class="flex-1 bg-background">
    <Scroll class="flex-1" contentClass="px-4 gap-4"
      contentStyle={{ paddingTop: (p.topInset ?? 0) + 12, paddingBottom: (p.bottomInset ?? 0) + (isAvailable ? 28 : 20) }}>
      {/* User identity card */}
      <View class="rounded-3xl border border-border bg-card p-4 flex-row items-center justify-between gap-3">
        <View class="flex-row items-center gap-3.5 min-w-0 flex-1">
          <View class={`h-12 w-12 shrink-0 rounded-full items-center justify-center ${auth().signedIn ? "bg-accent" : "bg-secondary"}`}>
            {auth().signedIn
              ? <Copy size={18} bold class="text-accent-foreground">{userInitial()}</Copy>
              : <ControlIcon name="person" size={22} tone="muted"/>}
          </View>
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={17} lines={1}>{auth().signedIn ? (auth().login ?? "OpenBitFun 用户") : "未登录"}</Copy>
            <Copy size={13} muted lines={1}>
              {auth().signedIn ? "已登录 OpenBitFun" : "登录后可同步电脑与消息"}
            </Copy>
          </View>
        </View>
        {!auth().signedIn ? <View role="button" focusable testID="me-open-login"
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_account" }); }}
          class="min-h-10 items-center justify-center rounded-full bg-primary px-4 active:opacity-85">
          <Copy size={13} bold class="text-primary-foreground">登录</Copy>
        </View> : null}
      </View>

      {/* Bifang companion card */}
      <View role="button" focusable onPress={() => { hapticSelection(); navigation.push({ name: "settings_wardrobe" }); }}
        class="rounded-3xl border border-border bg-card p-4 flex-row items-center gap-3.5 active:bg-secondary">
        <BifangAvatar size={52} mood={cfg().ready ? "idle" : "sleeping"} showOrb/>
        <View class="min-w-0 flex-1 gap-1">
          <View class="flex-row items-center gap-2">
            <Copy bold size={16}>毕方</Copy>
            <View class={`rounded-full px-2 py-0.5 ${cfg().ready ? "bg-accent" : "bg-secondary"}`}>
              <Copy size={11} bold class={cfg().ready ? "text-accent-foreground" : "text-muted-foreground"}>
                {cfg().ready ? "已就绪" : "待配置模型"}
              </Copy>
            </View>
          </View>
          <Copy size={12} muted lines={1}>
            {coat().name} · {bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"} · {p.state.memories.length} 条记忆
          </Copy>
        </View>
        <ControlIcon name="chevron" size={16} tone="muted"/>
      </View>

      {/* Settings rows */}
      <View class="rounded-2xl border border-border bg-card overflow-hidden">
        <ListRow
          testID="me-row-account"
          icon="laptop"
          iconTone={auth().signedIn ? "link" : "muted"}
          title="账号与电脑"
          subtitle={auth().requiresDeviceAuthorization ? "重新授权以查看电脑" : auth().signedIn && deviceListStatus() !== "ready" ? "查看账号下的电脑" : auth().signedIn ? `${onlineCount()} 台电脑在线` : "登录账号并管理已连接电脑"}
          value={auth().signedIn ? "已登录" : "未登录"}
          valueTone={auth().signedIn ? "link" : "muted"}
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_account" }); }}
        />
        <ListRow
          testID="me-row-model"
          icon="cpu"
          iconTone={cfg().ready ? "link" : "muted"}
          title="模型"
          subtitle={cfg().ready ? (cfg().mode === "managed" ? "OpenBitFun 托管" : cfg().model) : "选择对话使用的模型"}
          value={cfg().ready ? "已配置" : "未配置"}
          valueTone={cfg().ready ? "link" : "warning"}
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_model" }); }}
        />
        <ListRow
          testID="me-row-plugins"
          icon="link"
          title="插件与自动化"
          subtitle="需要时交给已连接电脑处理 GitHub / Gmail"
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_plugins" }); }}
        />
        <ListRow
          testID="me-row-memory"
          icon="memory"
          iconTone="default"
          title="记忆"
          subtitle="毕方记住的偏好与备忘"
          value={`${p.state.memories.length} 条`}
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_memory" }); }}
        />
        <ListRow
          testID="me-row-wardrobe"
          icon="palette"
          iconTone="default"
          title="外观"
          subtitle={`${coat().name} · ${bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"}`}
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_wardrobe" }); }}
        />
        <ListRow
          testID="me-row-notifications"
          icon="bell"
          iconTone="default"
          title="通知与数据"
          subtitle="提醒权限与本机记录"
          divider={false}
          onPress={() => { hapticSelection(); navigation.push({ name: "settings_notifications" }); }}
        />
      </View>
    </Scroll>
  </View>;
}
