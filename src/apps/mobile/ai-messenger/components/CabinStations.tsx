import { computed, Text, View } from "nsh";
import { Button } from "nsh/base";
import { cabinRadio, cartridgeFor, type CabinApp } from "../domain/cabinStations.ts";
import { navigation } from "../navigation";
import { appState, authState, deviceListStatus, hapticSelection, refreshAccountDevices, worldDeviceDirectory } from "../store";
import { Action, ControlIcon, Copy } from "../ui";
import { cartridges, library, loadedApp, selectedCartridge } from "../world/cartridges";
import { DeviceSessions } from "./DeviceSessions";

const art = {
  board: { paper: "#FFD592", mark: "●○" },
  code: { paper: "#87E1C7", mark: "</>" },
  star: { paper: "#E0BAEB", mark: "✦" },
  grid: { paper: "#A8D6F6", mark: "▦" },
};

export function CartridgeDeck(p: { close: () => void }) {
  function card(item: CabinApp) {
    const cover = art[cartridgeFor(item.id)];
    const selected = () => loadedApp()?.id === item.id;
    return <Button testID={"cartridge-" + item.id} onPress={() => {
      hapticSelection();
      selectedCartridge.set(item.id);
      p.close();
      if (!item.status || item.status === "ready") library.open?.(item.id);
    }} class={`flex-row items-center gap-3 rounded-2xl border p-3 active:opacity-70 ${selected() ? "bg-accent/50 border-primary" : "bg-card border-border"}`}>
      <View style={{ backgroundColor: cover.paper }} class="w-14 h-14 rounded-xl justify-center items-center gap-1">
        <View class="w-10 h-7 rounded-md items-center justify-center" style={{ backgroundColor: "#243D40" }}>
          <Text style={{ color: cover.paper, fontSize: 16, fontWeight: "700" }}>{cover.mark}</Text>
        </View>
        <View class="w-6 rounded-full" style={{ height: 3, backgroundColor: "#243D4066" }}/>
      </View>
      <View class="min-w-0 flex-1 gap-1">
        <Copy size={15} bold lines={1}>{item.title}</Copy>
        <Copy size={12} muted lines={2}>{item.description}</Copy>
      </View>
      <Copy bold size={13} class="text-obf-link">{library.open && (!item.status || item.status === "ready") ? "打开" : selected() ? "已插入" : "换卡"}</Copy>
    </Button>;
  }
  return <View class="gap-3">
    <Copy size={13} muted>{!cartridges().length ? "还没有收藏的小应用。" : library.open
      ? "选择一张卡带，打开小应用。" : "卡带预览 · 换一张卡，看看小屋里的屏幕。应用暂未接入。"}</Copy>
    {cartridges().map(card)}
  </View>;
}

const station = {
  quiet: { color: "#8A9794", title: "等待信号" },
  online: { color: "#3DBC88", title: "电脑已连接" },
  busy: { color: "#399FDD", title: "电脑正在工作" },
  waiting: { color: "#E69729", title: "有操作等你确认" },
};

export function DeviceRadio(p: { close: () => void }) {
  const authorized = () => authState().signedIn && !!authState().userId && !authState().requiresDeviceAuthorization;
  const radio = computed(() => cabinRadio(appState(), worldDeviceDirectory()));
  const lamp = () => station[radio().light];
  const detail = () => !authState().signedIn ? "登录后，可以在这里看到同一账号下的电脑。"
    : !authorized() ? "请先在账号设置中完成设备授权。"
    : deviceListStatus() === "failed" ? "暂时没收到电脑的连接状态，请刷新重试。"
    : deviceListStatus() === "loading" ? "正在确认连接状态…"
    : !radio().channels.length ? "在电脑端登录同一账号，再回来刷新。"
    : "可用电脑 " + radio().available + " / " + radio().channels.length;
  return <View class="gap-3">
    <View class="bg-secondary rounded-2xl flex-row items-center gap-3 p-4">
      <View class="w-11 h-11 rounded-full bg-card items-center justify-center">
        <ControlIcon name="radio" size={24}/>
        <View class="absolute w-3 h-3 rounded-full right-0 top-0" style={{ backgroundColor: lamp().color }}/>
      </View>
      <View class="flex-1 gap-1">
        <Copy bold size={16}>{lamp().title}</Copy>
        <Copy muted size={13}>{detail()}</Copy>
      </View>
    </View>
    {authorized() ? radio().channels.map(({device, issue, sessions}) => <View class="border border-border rounded-2xl py-2">
      <View class="px-4 py-2 flex-row items-center gap-3">
        <ControlIcon name="laptop" size={19} tone={issue ? "muted" : "link"}/>
        <View class="flex-1 min-w-0">
          <Copy size={15} bold lines={1}>{device.name}</Copy>
          <Copy muted size={12}>{device.platform} · {issue ?? "可用"}</Copy>
        </View>
      </View>
      {sessions.map(session => <Button testID={"radio-session-" + session.id}
        onPress={() => { p.close(); navigation.push({name: "session", id: session.id}); }}
        class="px-4 min-h-11 flex-row gap-2 items-center active:opacity-70">
        <Copy size={12} bold class={session.status === "awaiting_approval" ? "text-obf-warning-ink" : "text-obf-link"}>
          {session.status === "awaiting_approval" ? "待确认" : "进行中"}
        </Copy>
        <Copy size={14} lines={1} class="flex-1">{session.title}</Copy>
        <ControlIcon name="chevron" size={15} tone="muted"/>
      </Button>)}
      {!issue ? <DeviceSessions deviceId={device.id} onQuote={p.close}/> : null}
    </View>) : null}
    <View class="flex-row gap-3">
      {authorized() ? <Action grow title="刷新" disabled={deviceListStatus() === "loading"}
        onPress={() => void refreshAccountDevices().catch(() => { /* deviceListStatus drives the retry hint. */ })}/> : null}
      <Action grow testID="radio-settings" variant="primary" title="账号与电脑"
        onPress={() => { p.close(); navigation.push({name: "settings_account"}); }}/>
    </View>
  </View>;
}
