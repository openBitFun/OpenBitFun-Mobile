import { computed, Keyboard, signal, View } from "nsh";
import { Button } from "nsh/base";
import { cabinRadio } from "../domain/cabinStations.ts";
import { cabinWork, shelfArtifacts, type WorkItem } from "../domain/cabinWork.ts";
import { boardNotes, localDateKey, type WorldNote } from "../domain/world.ts";
import { navigation, openChat } from "../navigation";
import { addNote, appState, chatDrafts, modelConfig, removeNote, toggleNote, worldDeviceDirectory, worldState } from "../store";
import { Action, ControlIcon, Copy, FormField } from "../ui";
import { CalendarEvents } from "./CalendarEvents";
import { LocalReminders } from "./LocalReminders";

type SheetProps = { close: () => void; clock: number };
type OpenObject = (target: "radio" | "bookshelf" | "corkboard" | "workbench" | "calendar") => void;

function delegate(close: () => void, objective?: string) {
  close();
  navigation.push({ name: "new_task", conversationId: "primary", objective });
}

export function WorkTable(p: SheetProps & { open: OpenObject }) {
  const work = computed(() => cabinWork(appState(), Math.max(p.clock, Date.now())));
  const devices = () => cabinRadio(appState(), worldDeviceDirectory()).available;
  const latest = computed(() => shelfArtifacts(appState())[0]);
  const visit = (item: WorkItem) => {
    p.close();
    const { kind, id } = item.destination;
    if (kind === "chat") openChat(id);
    else navigation.push({ name: kind, id });
  };
  function group(title: string, rows: WorkItem[], alert = false) {
    if (!rows.length) return null;
    return <View class="gap-1">
      <Copy size={13} bold class={alert ? "text-obf-warning-ink" : "text-muted-foreground"}>{title} · {rows.length}</Copy>
      {rows.map(item => <Button testID={`desk-${item.destination.kind}-${item.key}`} onPress={() => visit(item)}
        class="flex-row items-center gap-3 border-b border-border/60 py-3 active:opacity-60">
        <ControlIcon name={alert ? "bell" : item.destination.kind === "session" ? "laptop" : item.destination.kind === "chat" ? "chat" : "doc"}
          tone={alert ? "warning" : "link"} size={19}/>
        <View class="flex-1 min-w-0 gap-0.5">
          <Copy bold size={15} lines={2}>{item.title}</Copy>
          <Copy size={12} muted lines={1}>{item.detail}</Copy>
        </View>
        <ControlIcon name="chevron" size={15} tone="muted"/>
      </Button>)}
    </View>;
  }
  return <View class="gap-4">
    <View class="flex-row items-center gap-3">
      <View class="flex-1 gap-1">
        <Copy bold size={17}>{work().waiting.length ? "有事等你处理" : work().running.length ? "毕方正在忙" : work().drafts.length ? "有委托还没寄出" : "桌上还没有委托"}</Copy>
        <Copy size={12} muted>进行中 {work().running.length} · 草稿 {work().drafts.length}</Copy>
      </View>
      <Action variant="primary" title="新建委托" testID="desk-new" onPress={() => delegate(p.close)}/>
    </View>
    {group("等你处理", work().waiting, true)}
    {group("进行中", work().running)}
    {group("委托草稿", work().drafts)}
    <Button testID="desk-shelf" onPress={() => p.open("bookshelf")}
      class="bg-secondary rounded-2xl p-3.5 flex-row items-center gap-3 active:opacity-70">
      <ControlIcon name="memory" tone="link" size={20}/>
      <View class="flex-1 min-w-0">
        <Copy size={14} bold>{latest() ? "最近交付" : "去书架看看"}</Copy>
        <Copy size={12} muted lines={1}>{latest()?.title ?? "交付物和毕方记住的事都在这里"}</Copy>
      </View>
      <ControlIcon name="chevron" tone="muted" size={16}/>
    </Button>
    <View class="flex-row gap-3">
      <Action grow title={modelConfig().ready ? "模型设置" : "连接模型"} onPress={() => {
        p.close(); navigation.push({ name: "settings_model" });
      }}/>
      <Action grow title={devices() ? `设备电台 · ${devices()}` : "设备电台"} onPress={() => p.open("radio")}/>
    </View>
  </View>;
}

export function CabinShelf(p: { close: () => void }) {
  const books = computed(() => shelfArtifacts(appState()));
  const memories = () => appState().memories;
  return <View class="gap-4">
    <Copy size={14} bold>毕方的交付物 · {books().length}</Copy>
    {books().length ? books().map(book => <Button testID={`shelf-${book.id}`}
      class="flex-row items-center gap-3 active:opacity-70"
      onPress={() => { p.close(); navigation.push({ name: "artifact", id: book.id }); }}>
      <View class="bg-accent items-center justify-center w-10 h-12 rounded-lg">
        <ControlIcon name="doc" size={20} tone="link"/>
      </View>
      <View class="flex-1 min-w-0 gap-0.5">
        <Copy bold lines={2}>{book.title}</Copy>
        <Copy size={12} muted>{localDateKey(book.createdAt)} · 第 {book.revision} 版</Copy>
      </View>
      <ControlIcon name="chevron" size={16} tone="muted"/>
    </Button>) : <Copy muted size={14}>毕方完成委托后，交付的文件会放到这层书架。</Copy>}
    <View class="border-t border-border pt-3 gap-2">
      <Button class="flex-row items-center justify-between min-h-10" testID="shelf-memory"
        onPress={() => { p.close(); navigation.push({ name: "settings_memory" }); }}>
        <Copy size={14} bold>毕方记住的事 · {memories().length}</Copy>
        <Copy size={13} bold class="text-obf-link">管理记忆 ›</Copy>
      </Button>
      {memories().length ? memories().slice(0, 4).map(memory => <View class="flex-row gap-3 py-1">
        <Copy size={12} muted>{memory.scope}</Copy>
        <Copy class="flex-1" size={14} lines={3}>{memory.text}</Copy>
      </View>) : <Copy muted size={14}>这里会收好你让毕方记住的偏好和备忘。</Copy>}
    </View>
  </View>;
}

const papers = [
  { key: "amber", name: "暖黄", hex: "#FBD38D" },
  { key: "teal", name: "青绿", hex: "#81E6D9" },
  { key: "coral", name: "珊瑚", hex: "#FEB2B2" },
  { key: "lavender", name: "薰衣草", hex: "#D6BCFA" },
] as const;

export function TodoBoard(p: SheetProps & { calendar: boolean; open: OpenObject; celebrate: (text: string) => void }) {
  const text = signal("");
  const paper = signal<WorldNote["color"]>("amber");
  const day = signal<"today" | "tomorrow" | "any">("today");
  const today = () => localDateKey(Math.max(p.clock, Date.now()));
  const tomorrow = () => {
    const d = new Date(Math.max(p.clock, Date.now()));
    return localDateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime());
  };
  const notes = computed(() => boardNotes(worldState()));
  const list = () => p.calendar ? notes().filter(n => n.due === today()) : notes();
  const remaining = () => list().filter(n => !n.done).length;
  function add() {
    if (!text().trim() || text().trim().length > 120) return;
    addNote(text(), paper(), day() === "today" ? today() : day() === "tomorrow" ? tomorrow() : undefined);
    text.set("");
    Keyboard.dismiss();
  }
  function toggle(note: WorldNote) {
    const last = !note.done && remaining() === 1;
    toggleNote(note.id);
    if (last) p.celebrate(p.calendar ? "今天的待办都勾完啦！" : "待办清空啦，喝杯茶吧～");
  }
  function askForSchedule() {
    const prompt = "帮我看看今天有什么日程和要做的事？";
    const draft = chatDrafts().primary ?? "";
    if (!draft.includes(prompt)) chatDrafts.set({ ...chatDrafts(), primary: draft.trim() ? draft + "\n\n" + prompt : prompt });
    p.close();
    openChat("primary");
  }
  return <View class="gap-4">
    {p.calendar ? <View class="gap-2">
      <Copy size={20} bold>{today().slice(5).replace("-", " 月 ")} 日 · 周{"日一二三四五六"[new Date(today() + "T12:00:00").getDay()]}</Copy>
      <CalendarEvents onVisible={() => {}} onPrepare={p.close}/>
      <LocalReminders onVisible={() => {}}/>
    </View> : <View class="gap-3">
      <FormField label="写一张待办" testID="board-input" value={text()} onChange={value => text.set(value)}
        placeholder="比如，整理这周的会议记录"/>
      {text().trim().length > 120 ? <Copy size={12} class="text-obf-warning-ink">待办最多 120 个字</Copy> : null}
      <View class="flex-row gap-2">
        {(["today", "tomorrow", "any"] as const).map(key => <Button onPress={() => day.set(key)}
          testID={"board-" + key}
          class={`flex-1 min-h-9 rounded-xl items-center justify-center ${day() === key ? "bg-accent" : "bg-secondary"}`}>
          <Copy bold={day() === key} size={13} class={day() === key ? "text-obf-link" : ""}>
            {key === "today" ? "今天" : key === "tomorrow" ? "明天" : "不定日期"}
          </Copy>
        </Button>)}
      </View>
      <View class="flex-row items-center justify-between">
        <View class="flex-row">
          {papers.map(color => <Button onPress={() => paper.set(color.key)} accessibilityLabel={color.name}
            class="w-10 h-11 items-center justify-center">
            <View class={`rounded-full items-center justify-center h-6 w-6 ${paper() === color.key ? "border-2 border-foreground" : ""}`}
              style={{ backgroundColor: color.hex }}>
              {paper() === color.key ? <ControlIcon name="check" size={14}/> : null}
            </View>
          </Button>)}
        </View>
        <Action testID="board-add" title="贴上墙" variant="primary" onPress={add} disabled={!text().trim() || text().trim().length > 120}/>
      </View>
    </View>}
    <View class="flex-row items-center justify-between">
      <Copy size={14} bold>{p.calendar ? "今天的待办" : "我的待办"} · {remaining()} 项未完成</Copy>
      <Button onPress={() => p.open(p.calendar ? "corkboard" : "calendar")} class="min-h-9 justify-center" testID="board-switch">
        <Copy size={13} bold class="text-obf-link">{p.calendar ? "去待办墙" : "看日历"} ›</Copy>
      </Button>
    </View>
    {!list().length ? <Copy muted size={14}>{p.calendar ? "今天没排待办，去墙上加一张吧。" : "写下第一件小事，选个颜色钉在墙上。"}</Copy> : null}
    {list().map(note => <View class="flex-row items-center rounded-2xl bg-card border border-border/60 px-2 py-2">
      <Button class="w-10 h-11 items-center justify-center" testID={"check-" + note.id}
        accessibilityLabel={(note.done ? "恢复" : "完成") + note.text} onPress={() => toggle(note)}>
        <View class="h-6 w-6 rounded-md items-center justify-center" style={{ backgroundColor: papers.find(c => c.key === note.color)?.hex }}>
          {note.done ? <ControlIcon name="check" size={16}/> : null}
        </View>
      </Button>
      <View class="flex-1 min-w-0 gap-0.5 pl-1">
        <Copy class={note.done ? "line-through text-muted-foreground" : ""} size={15}>{note.text}</Copy>
        {!note.done ? <View class="flex-row items-center gap-3">
          <Copy size={12} muted>{!note.due ? "未定日期" : note.due === today() ? "今天" : note.due === tomorrow() ? "明天" :
            (note.due < today() ? "已过期 · " : "") + note.due.slice(5)}</Copy>
          <Button testID={"delegate-" + note.id} class="min-h-8 justify-center" onPress={() => delegate(p.close, note.text)}>
            <Copy size={13} bold class="text-obf-link">委托毕方 ›</Copy>
          </Button>
        </View> : null}
      </View>
      {!p.calendar ? <Button accessibilityLabel={"删除" + note.text} class="w-10 h-11 items-center justify-center"
        onPress={() => removeNote(note.id)}><ControlIcon name="trash" size={16} tone="muted"/></Button> : null}
    </View>)}
    {p.calendar ? <Action title="把查询日程的请求带到对话" onPress={askForSchedule}/> : null}
  </View>;
}
