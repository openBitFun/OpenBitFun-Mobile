import { Scroll, View } from "nsh";
import { isAvailable } from "nsh/mobile";
import { authState, bifangColor, bifangFinish, deviceListStatus, hapticSelection, modelConfig, notificationPrefs, returnToWelcomeLogin } from "../store";
import { navigation } from "../navigation";
import { BIFANG_COLORS } from "../assets";
import { BifangAvatar } from "../components/BifangCompanion";
import { Copy, ListRow } from "../ui";
import type { State } from "../domain/types";

export function MeTab(p: { state: State }) {
  const auth = () => authState();
  const cfg = () => modelConfig();
  const coat = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const onlineCount = () => p.state.devices.filter(d => d.online).length;

  return <View class="flex-1 bg-background">
    <View class="px-4 pt-3 pb-2">
      <Copy bold size={22}>我的</Copy>
    </View>
    <Scroll class="flex-1" contentClass={isAvailable ? "pb-24" : "pb-10"}>
      <View class="px-4 py-5 border-b border-border flex-row items-center justify-between gap-3">
        <View class="flex-row items-center gap-3 min-w-0 flex-1">
          <BifangAvatar size={50} mood={auth().signedIn ? "idle" : "sleeping"}/>
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={17}>{auth().signedIn ? (auth().login ?? "OpenBitFun 用户") : "未登录"}</Copy>
            <Copy size={13} muted>
              {auth().signedIn
                ? "已登录"
                : "登录后可同步电脑与消息"}
            </Copy>
          </View>
        </View>
        {!auth().signedIn ? <View role="button" focusable testID="me-open-login"
          onPress={() => { hapticSelection(); returnToWelcomeLogin(); }}
          class="h-9 items-center justify-center rounded-xl bg-primary px-4 active:opacity-85">
          <Copy size={13} bold class="text-primary-foreground">登录</Copy>
        </View> : null}
      </View>

      <View class="mx-4 mt-3 gap-px rounded-2xl overflow-hidden">
      <ListRow
        testID="me-row-account"
        title="账号与电脑"
        subtitle={auth().requiresDeviceAuthorization ? "重新授权以查看电脑" : auth().signedIn && deviceListStatus() !== "ready" ? "查看账号下的电脑" : auth().signedIn ? `${onlineCount()} 台电脑在线` : "登录账号并管理已连接电脑"}
        value={auth().signedIn ? "已登录" : "未登录"}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_account" }); }}
      />
      <ListRow
        testID="me-row-model"
        title="模型"
        subtitle={cfg().ready ? (cfg().mode === "managed" ? (cfg().managedModel || "官方托管") : cfg().model) : "选择对话使用的模型"}
        value={cfg().ready ? "已就绪" : "未配置"}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_model" }); }}
      />
      <ListRow
        testID="me-row-memory"
        title="记忆"
        subtitle="毕方记住的偏好与备忘"
        value={`${p.state.memories.length} 条`}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_memory" }); }}
      />
      <ListRow
        testID="me-row-wardrobe"
        title="外观"
        subtitle={`${coat().name} · ${bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"}`}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_wardrobe" }); }}
      />
      <ListRow
        testID="me-row-notifications"
        title="通知与数据"
        subtitle={notificationPrefs().quietHoursEnabled ? "夜间免打扰已开启" : "提醒方式与本地缓存"}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_notifications" }); }}
      />
      </View>
    </Scroll>
  </View>;
}
