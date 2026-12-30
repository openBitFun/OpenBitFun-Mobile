import { hostSession } from "../runtime/host";
import { Scroll, View } from "nsh";
import { isAvailable } from "nsh/mobile";
import { IslandAvatar } from "../components/IslandMessages";
import {
  authState, bifangColor, bifangFinish, communityAvatarMap, communityError, communitySnapshot, communityStatus,
  deviceListStatus, hapticSelection, modelConfig,
} from "../store";
import { navigation } from "../navigation";
import { BIFANG_COLORS } from "../assets";
import { BifangAvatar } from "../components/BifangCompanion";
import { ControlIcon, Copy, ListGroup, ListRow } from "../ui";
import type { State } from "../domain/types";

export function MeTab(p: { state: State; topInset?: number; bottomInset?: number; onOpenMembers?: () => void }) {
  const community = () => communityStatus().connected;
  const profile = () => {
    if (!community()) return null;
    const s = communitySnapshot();
    const status = communityStatus();
    const user = s?.users.find(u => u.id === s.currentUserId);
    const name = user?.name || s?.currentUserName || status.currentUserName || status.preview?.name || "社区伙伴";
    return <ListRow testID="me-row-community" title={name}
      subtitle={s ? "社区已登录" : communityError() ? "等待社区连接恢复" : "正在同步社区消息…"}
      leading={<IslandAvatar id={"dm:" + (s?.currentUserId ?? status.currentUserId ?? name)} name={name} size={40}
        avatar={user?.avatarVersion ? communityAvatarMap()[user.avatarVersion] : null}/>}
      onPress={p.onOpenMembers}/>;
  };
  const auth = () => authState();
  const cfg = () => modelConfig();
  const coat = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const onlineCount = () => p.state.devices.filter(d => d.online && !d.presenceUnknown).length;
  const userInitial = () => {
    const login = auth().login?.trim();
    return login ? Array.from(login)[0].toUpperCase() : "我";
  };

  return <Scroll class="flex-1 bg-background ios:bg-grouped" contentClass="px-5 gap-6"
    contentStyle={{ paddingTop: (p.topInset ?? 0) + 12, paddingBottom: (p.bottomInset ?? 0) + (isAvailable ? 28 : 20) }}>
    <ListGroup>
      {profile()}
      <ListRow testID="me-row-account" title={auth().signedIn ? auth().login || "账号与电脑" : community() ? "OpenBitFun 账号与电脑" : "账号与电脑"}
        leading={<View class="h-10 w-10 rounded-full bg-secondary ios:bg-grouped-fill items-center justify-center">
          {auth().signedIn ? <Copy size={17} bold>{userInitial()}</Copy> : <ControlIcon name="person" size={22}/>}
        </View>}
        subtitle={auth().requiresDeviceAuthorization ? "重新授权以查看电脑" : !auth().signedIn ? (community() ? "连接电脑，同步工作会话" : "登录后可同步电脑与消息") :
          deviceListStatus() === "ready" ? `账号与电脑 · ${onlineCount()} 台在线` : "账号与电脑"}
        divider={false} onPress={() => { hapticSelection(); navigation.push({ name: "settings_account" }); }}/>
    </ListGroup>
    <ListGroup title="毕方">
      <ListRow testID="me-row-wardrobe" title="外观" leadingWidth={24} leading={<View class="w-6 items-center"><BifangAvatar size={30} mood={cfg().ready ? "idle" : "sleeping"}/></View>}
        subtitle={`${coat().name} · ${bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"}`}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_wardrobe" }); }}/>
      <ListRow testID="me-row-model" icon="cpu" title="模型"
        subtitle={hostSession.remote() ? "远端 · " + (hostSession.latest()?.chat?.model || "请重新连接") : cfg().ready ? (cfg().mode === "managed" ? "OpenBitFun 托管" : cfg().model) : undefined}
        value={hostSession.remote() || cfg().ready ? undefined : "未配置"}
        onPress={() => { hapticSelection(); navigation.push(hostSession.remote() ? { name: "settings_plugins" } : { name: "settings_model" }); }}/>
      <ListRow testID="me-row-memory" icon="memory" title="记忆" value={`${p.state.memories.length} 条`} divider={false}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_memory" }); }}/>
    </ListGroup>
    <ListGroup title="服务与权限">
      <ListRow testID="me-row-plugins" icon="link" title="连接器" subtitle="GitHub、Gmail 与自动化"
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_plugins" }); }}/>
      <ListRow testID="me-row-notifications" icon="bell" title="通知与数据" divider={false}
        onPress={() => { hapticSelection(); navigation.push({ name: "settings_notifications" }); }}/>
    </ListGroup>
  </Scroll>;
}
