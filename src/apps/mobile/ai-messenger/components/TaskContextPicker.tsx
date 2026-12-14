import { View } from "nsh";
import { Copy } from "../ui";
import type { State } from "../domain/types";

export function TaskContextPicker(p: { state: State; selected?: string; pinned?: string; choose: (id?: string) => void }) {
  const devices = () => p.state.devices.filter(device => !p.pinned || p.pinned === device.id);
  function option(name: string, id?: string, unavailable?: string) {
    const checked = () => p.selected === id;
    return <View role="radio" focusable disabled={!!unavailable} accessibilityState={{ checked: checked() }}
      onPress={() => p.choose(id)} class="min-h-11 flex-row items-center gap-3 py-2 active:opacity-60">
      <View class={`w-5 h-5 rounded-full border items-center justify-center ${checked() ? "border-primary" : "border-border"}`}>
        {checked() ? <View class="w-3 h-3 rounded-full bg-primary"/> : null}
      </View>
      <View class="flex-1 min-w-0"><Copy muted={!!unavailable}>{name}</Copy></View>
      {unavailable ? <Copy muted size={12}>{unavailable}</Copy> : null}
    </View>;
  }
  return <View>
    {devices().length || p.selected !== undefined ? <View>
      <Copy size={13} muted>工作上下文</Copy>
      {option("不指定电脑")}
      {devices().map(device => option(device.name, device.id, device.awarenessEnabled === false ? "已暂停访问"
        : device.compatible === false ? "需要更新" : device.presenceUnknown ? "状态未知" : !device.online ? "离线" : undefined))}
      {p.selected !== undefined && !devices().some(d => d.id === p.selected)
        ? <Copy size={13} muted>原电脑不可用，请重新选择。</Copy> : null}
      {p.selected !== undefined ? <Copy size={13} muted>选择电脑只会在草稿中注明设备，不会授权操作。</Copy> : null}
    </View> : null}
  </View>;
}
