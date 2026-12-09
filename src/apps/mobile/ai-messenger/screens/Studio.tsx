import { Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import {
  appState, bifangColor, bifangFinish, dispatch, hapticSelection,
  resetDemo, setBifangColor, setBifangFinish, wardrobeBounce
} from "../store";
import { navigation } from "../navigation";
import { ART, BIFANG_COLORS, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, PageHeader, SectionTitle } from "../components/Primitives";

const PREVIEW_MOODS: readonly { key: BifangMood; label: string }[] = [
  { key: "idle", label: "待命" },
  { key: "running", label: "执行中" },
  { key: "awaiting", label: "待确认" },
  { key: "done", label: "完成" },
  { key: "sleeping", label: "休眠" }
];

export function StudioScreen() {
  const state = () => appState();
  const previewMood = signal<BifangMood>("idle");
  const petMsg = signal("切换配色与质感，全 App 的毕方会立刻同步换装");
  const newMemDraft = signal("");
  const confirmingReset = signal(false);
  const selectedMeta = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const currentLook = () => selectedMeta().name + " · " + (bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑");

  function addMemory() {
    const text = newMemDraft().trim();
    if (!text) return;
    hapticSelection();
    dispatch({ type: "add_memory", id: "mem-" + Date.now(), scope: "偏好", text, source: "手动添加 · 刚刚" });
    newMemDraft.set("");
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="我的毕方" subtitle="装扮 · 记忆 · 账号设备" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-5 px-4 py-3 pb-10">
      {/* 1. PR #4041 Wardrobe Studio */}
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 10, blur: 24, color: "rgba(46, 140, 134, 0.12)" }] }}>
        <View style={{ position: "relative" }}>
          <Image src={ART.heroCanvas} style={{
            position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
            width: "100%", height: "100%", objectFit: "cover", opacity: 0.28,
            maskImage: "linear-gradient(to bottom, black 0%, black 60%, transparent 100%)"
          }}/>
          <View class="items-center gap-2 py-5 px-4" style={{ position: "relative" }}>
            <BifangSprite
              mood={previewMood()}
              size={122}
              hopTrigger={wardrobeBounce()}
              interactive
              onPet={(q) => petMsg.set(q)}
            />
            <View accessible accessibilityLabel={currentLook()} testID="wardrobe-current">
              <Copy bold size={20}>{currentLook()}</Copy>
            </View>
            <Copy size={12} muted>{petMsg()}</Copy>
          </View>
        </View>

        <View class="p-4 gap-4">
          <View class="flex-row gap-2">
            {(["plush", "smooth"] as const).map(item =>
              <View role="radio" focusable testID={"wardrobe-finish-" + item} accessibilityState={{ checked: bifangFinish() === item }}
                onPress={() => setBifangFinish(item)}
                class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 ${bifangFinish() === item ? "bg-primary" : "bg-secondary"}`}>
                <Copy size={13} bold class={bifangFinish() === item ? "text-primary-foreground" : ""}>
                  {item === "plush" ? "3D 毛绒" : "3D 光滑"}
                </Copy>
              </View>)}
          </View>

          <View class="flex-row flex-wrap gap-2">
            {BIFANG_COLORS.map(opt => {
              const active = bifangColor() === opt.key;
              return <View role="radio" focusable testID={"wardrobe-color-" + opt.key} accessibilityState={{ checked: active }}
                onPress={() => setBifangColor(opt.key)}
                class={`flex-row items-center gap-2 rounded-2xl px-3 py-2 ${active ? "bg-accent border border-primary" : "bg-secondary"}`}
                style={{ width: "31%" }}>
                <View style={{ width: 15, height: 15, borderRadius: 8, backgroundColor: opt.hex }}/>
                <Copy size={12} bold={active} class={active ? "text-accent-foreground" : ""}>{opt.name}</Copy>
              </View>;
            })}
          </View>

          <View class="flex-row flex-wrap gap-1.5">
            {PREVIEW_MOODS.map(m =>
              <View role="button" focusable onPress={() => { hapticSelection(); previewMood.set(m.key); }}
                class={`rounded-full px-3 py-1.5 ${previewMood() === m.key ? "bg-primary" : "bg-secondary"}`}>
                <Copy size={11} bold={previewMood() === m.key} class={previewMood() === m.key ? "text-primary-foreground" : ""}>{m.label}</Copy>
              </View>)}
          </View>
        </View>
      </View>

      {/* 2. Personal Agent Memory (Muse-class transparent & forgettable memory) */}
      <View class="gap-2.5">
        <SectionTitle title="毕方的记忆" subtitle="透明可见，随时可补充或让它忘掉"/>
        <View class="rounded-3xl border border-border bg-card overflow-hidden">
          {state().memories.map((mem, idx) =>
            <View class={`px-4 py-3.5 flex-row items-start gap-3 ${idx === state().memories.length - 1 ? "" : "border-b border-border"}`}>
              <View class="min-w-0 flex-1 gap-1">
                <View class="flex-row items-center gap-2">
                  <View class="rounded-full bg-secondary px-2 py-0.5"><Copy size={10} bold muted>{mem.scope}</Copy></View>
                  <Copy size={11} muted>{mem.source}</Copy>
                </View>
                <Copy size={14}>{mem.text}</Copy>
              </View>
              <View role="button" focusable accessibilityLabel={"忘掉：" + mem.text} onPress={() => { hapticSelection(); dispatch({ type: "forget_memory", memoryId: mem.id }); }}
                class="min-h-10 items-center justify-center rounded-full bg-secondary px-3 active:opacity-70">
                <Copy size={12} muted>忘掉</Copy>
              </View>
            </View>)}
          {!state().memories.length ? <View class="p-4"><Copy size={13} muted>目前没有保存的长期记忆。</Copy></View> : null}
        </View>
        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1">
            <Input value={newMemDraft()} onChange={({ value }) => newMemDraft.set(value)} onSubmit={addMemory}
              placeholder="告诉毕方一条要记住的偏好…" class="min-h-11 rounded-2xl bg-secondary px-3.5 text-foreground"/>
          </View>
          <View role="button" focusable disabled={!newMemDraft().trim()} onPress={addMemory}
            class="h-11 items-center justify-center rounded-2xl bg-primary px-4 disabled:opacity-40">
            <Copy size={13} bold class="text-primary-foreground">记住</Copy>
          </View>
        </View>
      </View>

      {/* 3. Signed-in Account Devices */}
      <View class="gap-2.5">
        <SectionTitle title="账号下已登录的设备" subtitle="用于感知 OpenBitFun 会话并由毕方代控"/>
        {state().devices.map(dev =>
          <View class="rounded-3xl border border-border bg-card p-4 gap-2.5">
            <View class="flex-row items-center justify-between">
              <View class="gap-0.5 flex-1">
                <Copy bold size={16}>{dev.name}</Copy>
                <Copy size={12} muted>{dev.platform} · {dev.summary}</Copy>
              </View>
              <View class={`rounded-full px-2.5 py-1 ${dev.online ? "bg-accent" : "bg-obf-warning"}`}>
                <Copy size={11} bold class={dev.online ? "text-accent-foreground" : "text-obf-warning-ink"}>
                  {dev.online ? "● 在线" : "○ 离线"}
                </Copy>
              </View>
            </View>
            <View role="switch" focusable accessibilityState={{ checked: dev.online }}
              onPress={() => { hapticSelection(); dispatch({ type: "set_device_online", deviceId: dev.id, online: !dev.online, now: Date.now() }); }}
              class="min-h-10 items-center justify-center rounded-2xl bg-secondary px-3 active:opacity-75">
              <Copy size={12} bold>{dev.online ? "模拟断开此设备" : "模拟重新上线"}</Copy>
            </View>
          </View>)}
      </View>

      <View class="gap-2 pt-1">
        {confirmingReset() ? <View class="gap-2">
          <Copy size={13}>重置会清除本机演示对话、记忆和跟进记录，并恢复毕方的初始装扮。</Copy>
          <Action title="取消" onPress={() => confirmingReset.set(false)}/>
          <Action title="清除并重置" destructive onPress={() => {
            hapticSelection();
            resetDemo();
            confirmingReset.set(false);
          }}/>
        </View> : <Action title="重置演示数据" onPress={() => confirmingReset.set(true)}/>}
        <Copy muted size={12}>跨平台架构：NSH 0.8.1 原生 iOS / Android，以及 HarmonyOS（nsh-platform-harmonyos）。</Copy>
      </View>
    </Scroll>
  </View>;
}
