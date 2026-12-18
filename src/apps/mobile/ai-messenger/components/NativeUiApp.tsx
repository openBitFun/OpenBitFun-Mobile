import { Canvas, computed, effect, Keyboard, keyboardFrame, safeArea, Scroll, signal, token, View, windowSize } from "nsh";
import { Pie, Plot } from "nsh/base/plot";
import { Button, Input } from "nsh/base";
import { applyNativeUiAction, uiWeek, validDay, shiftDay, nativeUiLocalDay, nativeUiPage, nativeUiState, nativeUiValue, type NativeUiAction, type NativeUiField, type NativeUiPage, type NativeUiSection, type NativeUiState, type NativeUiValue } from "../domain/native-ui";
import { ControlIcon, Copy } from "../ui";
import { Action } from "../ui/Action";
import { Overview } from "../ui/Overview";
import { WeeklyBars } from "../ui/WeeklyBars";

const number = (value: unknown) => typeof value === "number" ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value) : String(value ?? "—");
const asNumber = (value: unknown) => typeof value === "number" ? value : 0;
type FieldSignal = (() => string | number | boolean) & { set: (value: string | number | boolean) => void };

function AppValue(p: { value: NativeUiValue; state: NativeUiState; unit?: string; large?: boolean }) {
  const value = nativeUiValue(p.value, p.state);
  return <View class="flex-row items-baseline gap-1"><Copy bold size={p.large ? 42 : 22}>{number(value)}</Copy>
    {p.unit ? <Copy size={p.large ? 16 : 12} muted>{p.unit}</Copy> : null}</View>;
}

function NativeCover(p: { section: Extract<NativeUiSection, { type: "cover" }>; look: NativeUiPage["look"] }) {
  const blueprint = p.look === "blueprint";
  const paper = p.look === "paper";
  return <View testID="native-ui-cover" class={"relative overflow-hidden rounded-3xl px-5 pt-5 pb-5 gap-5 " + (blueprint ? "bg-primary" : paper ? "bg-card border border-border" : p.look === "celadon" ? "bg-accent" : "bg-secondary")}>
    {!paper ? <Canvas style={{ position: "absolute", top: 0, right: 0, width: 190, height: 170, opacity: 0.5, pointerEvents: "none" }} draw={(cx, bounds) => {
      const ink = token(blueprint ? "primary-foreground" : "accent-foreground");
      cx.strokeStyle = ink; cx.fillStyle = ink; cx.lineWidth = 1;
      if (p.look === "blueprint") {
        for (let x = 12; x < bounds.width; x += 16) { cx.beginPath(); cx.moveTo(x, 0); cx.lineTo(x, bounds.height); cx.stroke(); }
        for (let y = 10; y < bounds.height; y += 16) { cx.beginPath(); cx.moveTo(0, y); cx.lineTo(bounds.width, y); cx.stroke(); }
        cx.lineWidth = 2; cx.beginPath(); cx.arc(bounds.width - 46, 55, 32, 0, Math.PI * 2); cx.stroke();
        cx.beginPath(); cx.moveTo(bounds.width - 78, 55); cx.lineTo(bounds.width - 14, 55); cx.stroke();
      } else if (p.look === "celadon") {
        for (let index = 0; index < 5; index++) {
          cx.beginPath(); cx.ellipse(bounds.width - 32, 8 + index * 20, 56 + index * 12, 20, -0.25, 0.15, 2.8); cx.stroke();
        }
      } else {
        for (let index = 0; index < 4; index++) {
          cx.beginPath(); cx.arc(bounds.width - 45, 55, 24 + index * 17, Math.PI * 0.15, Math.PI * 1.55); cx.stroke();
        }
        cx.beginPath(); cx.arc(bounds.width - 45, 55, 7, 0, Math.PI * 2); cx.fill();
      }
    }}/> : null}
    <View class="flex-row items-start justify-between gap-3">
      <View class="flex-1 gap-2">
        {p.section.eyebrow ? <Copy size={11} bold muted>{p.section.eyebrow.toLocaleUpperCase()}</Copy> : null}
        <Copy size={paper ? 25 : 27} bold lines={2} class={blueprint ? "text-primary-foreground" : paper ? "text-foreground" : "text-accent-foreground"}>{p.section.title}</Copy>
      </View>
      {p.section.icon ? <View class="w-12 h-12 rounded-2xl bg-card items-center justify-center">
        <ControlIcon name={p.section.icon as "apps"} size={22} tone="accent"/>
      </View> : null}
    </View>
    {p.section.subtitle ? <Copy size={13} class={blueprint ? "text-primary-foreground" : paper ? "text-muted-foreground" : "text-accent-foreground"}>{p.section.subtitle}</Copy> : null}
    {p.section.meta ? <View class="self-start rounded-full px-3 py-1.5 bg-card"><Copy size={11} bold>{p.section.meta}</Copy></View> : null}
  </View>;
}

function SectionTitle(p: { title: string; aside?: string }) {
  return <View class="flex-row items-end justify-between gap-3"><Copy size={19} bold>{p.title}</Copy>
    {p.aside ? <Copy size={12} muted>{p.aside}</Copy> : null}</View>;
}

function FieldControl(p: { field: NativeUiField; edit?: boolean; value: FieldSignal; onChange: FieldSignal["set"] }) {
  const field = p.field, id = (p.edit ? "native-ui-edit-field-" : "native-ui-field-") + field.id;
  if (field.kind === "select" || field.kind === "boolean") {
    return <View class="flex-row flex-wrap gap-2">
      {(field.options ?? [true, false]).map((option, index) => {
        const active = () => p.value() === option;
        return <Button testID={id + "-" + index} onPress={() => p.onChange(option)}
          class={"min-h-11 px-4 rounded-xl flex-row gap-1 items-center justify-center active:opacity-70 " + (active() ? "bg-accent" : "bg-background")}>
          {active() ? <ControlIcon name="check" tone="accent" size={16}/> : null}
          <Copy size={14} bold={active()} class={active() ? "text-accent-foreground" : "text-muted-foreground"}>
            {typeof option === "boolean" ? option ? "是" : "否" : option}
          </Copy>
        </Button>;
      })}
    </View>;
  }
  const numeric = field.kind === "number";
  const date = field.kind === "date";
  return <View class={"flex-row gap-2 items-center " + (numeric ? "border-b border-border pb-1" : "rounded-xl bg-background px-3.5")}>
    {date ? <ControlIcon name="calendar" tone="muted" size={18}/> : null}
    <Input testID={id} value={String(p.value())} keyboardType={numeric ? "decimal-pad" : "default"}
      placeholder={date ? "YYYY-MM-DD" : numeric ? "输入" + field.label : field.required === false ? "选填" : "填写" + field.label}
      accessibilityLabel={field.label} onChange={({ value }) => p.onChange(value)}
      class={"min-h-12 flex-1 min-w-0 " + (p.value() === "" ? "text-muted-foreground " : "text-foreground ") + (numeric ? (p.value() === "" ? "text-lg" : "text-3xl font-semibold") : "text-sm")}/>
    {field.unit ? <Copy muted size={14}>{field.unit}</Copy> : null}
    {date ? [0, -1].map(offset => <Button class="min-h-11 items-center justify-center px-1" onPress={() => p.onChange(shiftDay(nativeUiLocalDay(), offset))}>
      <Copy bold size={13} class="text-obf-link">{offset ? "昨天" : "今天"}</Copy></Button>) : null}
  </View>;
}

function formatCell(value: unknown, kind?: string): string {
  if (kind === "number") return number(value);
  if (kind === "date" && typeof value === "string") return value === nativeUiLocalDay() ? "今天" : value.slice(5).replace("-", "/");
  if (typeof value === "boolean") return value ? "是" : "否";
  return String(value ?? "");
}

type Entry = Extract<NativeUiSection, { type: "entry_form" }>;
type Perform = (action: NativeUiAction) => Promise<boolean>;
function emptyValue(field: NativeUiField) {
  return field.kind === "number" ? "" : field.kind === "date" ? nativeUiLocalDay() : field.default;
}

function NativeEntryForm(p: { section: Entry; fields: NativeUiField[]; disabled: boolean; form: Record<string, FieldSignal>;
  error: FieldSignal; onAction: Perform; editIndex?: number; onClose?: () => void }) {
  const submit = async () => {
    const values: Record<string, string | number | boolean> = {};
    for (const field of p.fields) {
      const input = p.form[field.id]!();
      const raw = typeof input === "string" ? input.trim() : input;
      if (raw === "" && field.required === false && field.kind !== "text") continue;
      if (raw === "" && field.required !== false) { p.error.set("请填写" + field.label); return; }
      if (field.kind === "date" && !validDay(raw)) { p.error.set("日期格式应为 YYYY-MM-DD"); return; }
      if (typeof raw === "string" && raw.length > 240) { p.error.set(field.label + "最多 240 字"); return; }
      if (field.kind === "number") {
        const value = Number(raw);
        if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(String(raw)) || !Number.isFinite(value) || Math.abs(value) > 1e12 ||
            (field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
          p.error.set("请填写有效的" + field.label); return;
        }
        values[field.id] = value;
      } else values[field.id] = raw;
    }
    p.error.set("");
    const collection = p.section.collection;
    if (await p.onAction(p.editIndex === undefined ? { type: "add_record", collection, values } :
      { type: "edit_record", collection, values, index: p.editIndex })) {
      p.fields.forEach(field => p.form[field.id]!.set(emptyValue(field)));
      Keyboard.dismiss();
      p.onClose?.();
    }
  };
  return <View testID={"native-ui-" + p.section.id} class="rounded-3xl bg-card p-5 gap-4">
    <View class="flex-row items-center justify-between"><Copy size={19} bold>{p.section.title}</Copy>
      {p.onClose ? <Button class="min-h-11 items-center justify-center px-2" onPress={p.onClose}><Copy muted size={14}>取消</Copy></Button> : null}
    </View>
    {p.fields.map(field => <View class="gap-1.5"><Copy muted size={13}>{field.label}</Copy>
      <FieldControl edit={p.editIndex !== undefined} field={field} value={p.form[field.id]!} onChange={value => { p.form[field.id]!.set(value); p.error.set(""); }}/>
    </View>)}
    {p.error() ? <Copy size={13} class="text-destructive">{p.error()}</Copy> : null}
    <Action testID={"native-ui-submit-" + p.section.id} variant="primary" title={p.section.submitLabel ?? "保存记录"} disabled={p.disabled} onPress={submit}/>
  </View>;
}

function RecordList(p: { section: Extract<NativeUiSection, { type: "record_list" }>; page: NativeUiPage; state: NativeUiState; onAction: Perform; disabled: boolean }) {
  const s = p.section, collection = s.collection, spec = p.page.collections.find(item => item.id === collection)!;
  const filter = p.page.fields.find(field => field.id === s.filterField);
  const selected = signal(""), query = signal(""), searching = signal(false), limit = signal(s.limit ?? 6);
  const opened = signal(-1), deleting = signal(false), editing = signal(false);
  const fields = spec.fields.map(id => p.page.fields.find(field => field.id === id)!);
  const form = Object.fromEntries(fields.map(f => [f.id, signal(emptyValue(f))])) as Record<string, FieldSignal>;
  const error = signal<string | number | boolean>("");
  const close = () => { opened.set(-1); deleting.set(false); editing.set(false); error.set(""); };
  const rows = computed(() => (p.state.collections[collection] ?? []).map((row, index) => ({ row, index }))
    .filter(({ row }) => (!filter || !selected() || row[filter.id] === selected()) &&
      (!query().trim() || Object.values(row).join(" ").toLowerCase().includes(query().trim().toLowerCase()))));
  const source = p.state.collections[collection] ?? [];
  const chips = p.page.sections.find(item => item.type === "filter_chips" && item.field === s.filterField);
  if (chips) selected.set(p.state.filters[chips.id] ?? "");
  return <View testID={"native-ui-" + s.id} class="gap-2">
    <View class="flex-row items-center justify-between"><SectionTitle title={s.title} aside={rows().length + " 条"}/>
      {source.length ? <Button testID={"native-ui-search-" + s.id} class="min-h-11 items-center justify-center px-2"
        onPress={() => { searching.set(!searching()); query.set(""); close(); }}>
        <Copy size={13} class="text-obf-link">{searching() ? "收起" : "搜索"}</Copy></Button> : null}
    </View>
    {searching() ? <Input testID="native-ui-query" placeholder="搜索记录" value={query()} onChange={({ value }) => { close(); query.set(value); }}
      class="min-h-12 rounded-xl bg-card px-4 text-foreground"/> : null}
    {filter && !chips && source.length ? <View class="flex-row gap-2 flex-wrap">
      {["", ...filter.options ?? []].map((option, i) => <Button testID={"native-ui-filter-" + s.id + "-" + i}
        onPress={() => { close(); selected.set(option); limit.set(s.limit ?? 6); }}
        class={"min-h-10 px-3 rounded-full items-center justify-center " + (selected() === option ? "bg-primary" : "bg-secondary")}>
        <Copy size={13} class={selected() === option ? "text-primary-foreground" : "text-muted-foreground"}>{option || "全部"}</Copy>
      </Button>)}
    </View> : null}
    {rows().length ? <View class="bg-card rounded-3xl px-4">{rows().slice(0, limit()).map(({ row, index }, pos) => {
      const cells = s.columns.map(c => formatCell(row[c.field], c.kind) + (row[c.field] !== undefined && c.unit ? " " + c.unit : "")).filter(Boolean);
      const amount = cells.length > 1 ? cells.pop() : "";
      const title = cells.shift() || spec.label;
      return <View class={pos ? "border-t border-border" : ""}>
        <Button testID={"native-ui-row-" + s.id + "-" + index} disabled={p.disabled} onPress={() => {
          const active = opened() === index;
          close(); if (!active) opened.set(index);
        }} class="min-h-16 flex-row items-center gap-3 py-3 active:opacity-70">
          <View class="min-w-0 flex-1 gap-1"><Copy size={15} bold lines={2}>{title}</Copy>
            {cells.length ? <Copy size={12} muted lines={2}>{cells.join("  ·  ")}</Copy> : null}</View>
          {amount ? <View style={{ maxWidth: "44%" }}><Copy size={16} bold lines={2}>{amount}</Copy></View> : null}
          <ControlIcon name={opened() === index ? "down" : "chevron"} size={15} tone="muted"/>
        </Button>
        {opened() === index ? editing() ? <NativeEntryForm section={{ type: "entry_form", id: "edit", fields: spec.fields, collection, title: "编辑记录", submitLabel: "保存修改" }}
          fields={fields} editIndex={index} disabled={p.disabled} form={form} error={error} onAction={p.onAction} onClose={close}/> :
          <View class="flex-row gap-2 pb-3 px-1">
            <Action grow testID={deleting() ? "native-ui-delete-cancel" : "native-ui-edit-open"} title={deleting() ? "取消" : "编辑"}
              onPress={() => { if (deleting()) { deleting.set(false); return; }
                fields.forEach(f => form[f.id]!.set(row[f.id] ?? emptyValue(f))); editing.set(true); }}/>
            <Action grow variant="destructive" disabled={p.disabled} testID={deleting() ? "native-ui-delete-confirm" : "native-ui-delete-open"}
              title={deleting() ? "确认删除" : "删除"} onPress={async () => {
                if (!deleting()) { deleting.set(true); return; }
                if (await p.onAction({ type: "delete_record", collection, index })) close();
              }}/>
          </View> : null}
      </View>;
    })}</View> : <View class="items-center justify-center py-5 gap-2">
      <ControlIcon name="doc" size={24} tone="muted"/>
      <Copy size={14} muted>{source.length ? "没有匹配的记录" : spec.emptyText ?? "还没有记录"}</Copy>
    </View>}
    {rows().length > limit() ? <Action variant="quiet" title="查看更多" onPress={() => limit.set(limit() + (s.limit ?? 6))}/> : null}
  </View>;
}

function NativeSection(p: { page: NativeUiPage; section: NativeUiSection; state: NativeUiState;
  disabled: boolean; forms: Record<string, Record<string, FieldSignal>>; formErrors: Record<string, FieldSignal>;
  onAction: (action: NativeUiAction) => Promise<boolean> }) {
  const section = p.section;
  const field = (id: string) => p.page.fields.find(item => item.id === id);
  const collection = (id: string) => p.page.collections.find(item => item.id === id);
  switch (section.type) {
    case "overview": {
      const { collection, dateField, valueField } = section;
      const total = asNumber(nativeUiValue({ kind: "sum", collection, dateField, field: valueField, period: "month" }, p.state));
      return <Overview look={p.page.look} label={section.label} total={total} goal={section.goal} goalLabel={section.goalLabel} unit={section.unit}
        week={uiWeek(p.state.collections[collection] ?? [], dateField, valueField, nativeUiLocalDay()).map(day => day.value)}/>;
    }
    case "cover": return <NativeCover section={section} look={p.page.look}/>;
    case "ticket": return <View testID={"native-ui-" + section.id} class={"rounded-2xl bg-card border border-border overflow-hidden " + (p.page.look === "paper" ? "rounded-xl" : "")}>
      {p.page.look === "paper" ? <View class="flex-row items-center justify-between gap-3 px-4 pt-3"><Copy size={12} bold>{section.title}</Copy>
        <Copy size={11} bold class="text-obf-link">{section.badge}</Copy></View> : <View class="flex-row items-center justify-between gap-3 px-4 py-3 bg-secondary"><Copy size={12} bold>{section.title}</Copy>
        <Copy size={11} bold class="text-obf-link">{section.badge}</Copy></View>}
      <View class={"px-4 gap-1 " + (p.page.look === "paper" ? "pb-3 pt-1" : "px-5 py-5")}><AppValue value={section.value} state={p.state} unit={section.unit} large/>
        {section.subtitle ? <Copy size={13} muted>{section.subtitle}</Copy> : null}</View>
      {section.footer ? <View class="border-t border-dashed border-border px-4 py-3"><Copy size={11} muted>{section.footer}</Copy></View> : null}
    </View>;
    case "countdown": {
      const raw = p.state.fields[section.dateField];
      const remaining = typeof raw === "string" ? Math.round((Date.parse(raw) - Date.parse(nativeUiLocalDay())) / 86_400_000) : NaN;
      return <View testID={"native-ui-" + section.id} class="rounded-2xl bg-primary px-5 py-5 gap-2">
        <Copy size={13} muted class="text-primary-foreground">{section.title}</Copy>
        <View class="flex-row items-baseline gap-2"><Copy size={44} bold class="text-primary-foreground">{Number.isFinite(remaining) ? Math.max(0, remaining) : "—"}</Copy>
          <Copy size={14} class="text-primary-foreground">天</Copy></View>
        {section.detail ? <Copy size={12} muted class="text-primary-foreground">{section.detail}</Copy> : null}
      </View>;
    }
    case "hero_metric": return <View testID={"native-ui-" + section.id} class={"rounded-3xl p-5 gap-2 " + (section.tone === "success" ? "bg-accent" : section.tone === "warning" ? "bg-obf-warning" : "bg-card")}>
      <Copy size={13} muted>{section.label}</Copy><AppValue value={section.value} state={p.state} unit={section.unit} large/>
      {section.detail ? <Copy size={13} muted>{section.detail}</Copy> : null}</View>;
    case "metric_grid": return <View testID={"native-ui-" + section.id} class="flex-row flex-wrap gap-2">
      {section.items.map(item => <View class={"min-w-0 flex-1 gap-1.5 rounded-2xl bg-card p-3 " + (section.columns === 3 ? "basis-[28%]" : "basis-[44%]")}>
        <Copy size={12} muted>{item.label}</Copy><AppValue value={item.value} state={p.state} unit={item.unit}/>
        {item.detail ? <Copy size={11} muted>{item.detail}</Copy> : null}</View>)}
    </View>;
    case "progress": {
      const value = asNumber(nativeUiValue(section.value, p.state)), max = asNumber(nativeUiValue(section.max, p.state));
      const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
      return <View testID={"native-ui-" + section.id} class="rounded-2xl border border-border bg-card px-4 py-4 gap-3">
        <View class="flex-row items-start justify-between gap-3"><Copy size={14} bold>{section.label}</Copy>
          <Copy size={12} muted>{number(value)} / {number(max)}{section.unit ? " " + section.unit : ""}</Copy></View>
        {section.style === "ring" ? <View class="h-36 items-center justify-center">
          <Plot data={[{ kind: "完成", amount: ratio }, { kind: "剩余", amount: 1 - ratio }]} class="h-36 w-36" interactive={false}
            colorScale={{ type: "ordinal", domain: ["完成", "剩余"], range: [token("obf-brand-dot"), token("border")] }}>
            <Pie value="amount" color="kind" innerRadius="74%"/>
          </Plot><View class="absolute items-center"><Copy size={24} bold>{Math.round(ratio * 100)}%</Copy></View></View> :
          <View class="gap-2"><View class="h-2.5 rounded-full bg-secondary overflow-hidden">
            <View class="h-full rounded-full bg-obf-brand-dot" style={{ width: (ratio * 100 + "%") as `${number}%` }}/></View>
            <Copy size={12} muted>{section.detail ?? Math.round(ratio * 100) + "%"}</Copy></View>}
      </View>;
    }
    case "chart": {
      const rows = uiWeek(p.state.collections[section.collection] ?? [], section.dateField, section.valueField, nativeUiLocalDay());
      return <View testID={"native-ui-" + section.id} class="rounded-2xl border border-border bg-card px-4 py-4 gap-3">
        <SectionTitle title={section.title} aside={"合计 " + number(rows.reduce((sum, row) => sum + row.value, 0)) + (section.unit ? " " + section.unit : "")}/>
        <WeeklyBars color={section.color} rows={rows} minimumMax={Math.max(1, ...rows.map(row => row.value))} unit={section.unit ?? ""}/>
      </View>;
    }
    case "entry_form": {
      const fields = section.fields.map(field).filter((item): item is NativeUiField => !!item);
      return <NativeEntryForm section={section} fields={fields} disabled={p.disabled} form={p.forms[section.id]!}
        error={p.formErrors[section.id]!} onAction={p.onAction}/>;
    }
    case "quick_actions": return <View testID={"native-ui-" + section.id} class="gap-3">
      {section.title ? <SectionTitle title={section.title}/> : null}
      <View class="flex-row flex-wrap gap-2">{section.actions.map(action => <Button testID={"native-ui-quick-" + section.id + "-" + action.id} disabled={p.disabled}
        onPress={() => p.onAction({ type: "quick_action", section: section.id, action: action.id })}
        class="min-h-12 flex-1 rounded-xl bg-secondary px-3 items-center justify-center active:opacity-70">
        <Copy size={13} bold>{action.label}</Copy></Button>)}</View>
    </View>;
    case "record_list": return <RecordList section={section} state={p.state} page={p.page} disabled={p.disabled} onAction={p.onAction}/>;
    case "checklist": {
      const checked = section.items.filter(item => p.state.checks[section.id + ":" + item.id]).length;
      return <View testID={"native-ui-" + section.id} class="gap-3"><SectionTitle title={section.title} aside={checked + "/" + section.items.length}/>
        <View class="rounded-2xl bg-card border border-border px-3 py-1">{section.items.map((item, index) => {
          const done = Boolean(p.state.checks[section.id + ":" + item.id]);
          return <Button testID={"native-ui-check-" + section.id + "-" + item.id} disabled={p.disabled} onPress={() => p.onAction({ type: "toggle_check", section: section.id, item: item.id })}
            class={"min-h-14 flex-row items-center gap-3 px-1 " + (index ? "border-t border-border" : "")}>
            <View class={"w-6 h-6 rounded-lg border items-center justify-center " + (done ? "bg-primary border-primary" : "border-muted-foreground")}>
              {done ? <ControlIcon name="check" size={15} inverted/> : null}</View>
            <View class="flex-1 gap-0.5"><Copy size={14} bold={!done} muted={done}>{item.label}</Copy>
              {item.detail ? <Copy size={11} muted>{item.detail}</Copy> : null}</View></Button>;
        })}</View></View>;
    }
    case "timeline": {
      const rows = [...p.state.collections[section.collection] ?? []].sort((a, b) =>
        String(a[section.dateField]).localeCompare(String(b[section.dateField]))).slice(0, section.limit ?? 12);
      return <View testID={"native-ui-" + section.id} class="gap-3"><SectionTitle title={section.title}/>
        <View class="rounded-2xl bg-card border border-border px-4">{rows.length ? rows.map((row, index) =>
          <View class={"min-h-14 flex-row items-center gap-3 py-3 " + (index ? "border-t border-border" : "")}>
            <View class="w-2 h-2 rounded-full bg-obf-brand-dot"/><View class="flex-1 gap-1">
              <Copy size={14} bold>{String(row[section.titleField] ?? "—")}</Copy>
              {section.detailField ? <Copy size={12} muted>{String(row[section.detailField] ?? "")}</Copy> : null}</View>
            <Copy size={11} muted>{String(row[section.dateField] ?? "")}</Copy></View>) :
          <Copy size={13} muted>{collection(section.collection)?.emptyText ?? "还没有记录"}</Copy>}</View></View>;
    }
    case "leaderboard": {
      const rows = (p.state.collections[section.collection] ?? []).filter(row => typeof row[section.valueField] === "number")
        .slice().sort((a, b) => Number(b[section.valueField]) - Number(a[section.valueField])).slice(0, section.limit ?? 5);
      const max = Math.max(1, ...rows.map(row => Number(row[section.valueField])));
      return <View testID={"native-ui-" + section.id} class="rounded-2xl border border-border bg-card px-4 py-4 gap-4">
        <SectionTitle title={section.title}/>{!rows.length ? <Copy muted size={13}>{collection(section.collection)?.emptyText ?? "还没有记录"}</Copy> : null}{rows.map((row, index) => <View class="gap-1.5">
          <View class="flex-row items-center justify-between gap-2"><Copy size={13} bold lines={1}>{index + 1}. {String(row[section.labelField] ?? "—")}</Copy>
            <Copy size={12} muted>{number(row[section.valueField])}{section.unit ? " " + section.unit : ""}</Copy></View>
          <View class="h-1.5 rounded-full bg-secondary overflow-hidden"><View class="h-full rounded-full bg-obf-brand-dot" style={{ width: (Math.max(0, Number(row[section.valueField])) / max * 100 + "%") as `${number}%` }}/></View>
        </View>)}</View>;
    }
    case "filter_chips": {
      const selected = p.state.filters[section.id] ?? "";
      return <View testID={"native-ui-" + section.id} class="flex-row flex-wrap gap-2">{[{ label: "全部", value: "" }, ...section.options].map((option, index) =>
        <Button testID={"native-ui-filter-" + section.id + "-" + index} disabled={p.disabled} onPress={() => p.onAction({ type: "set_filter", section: section.id, value: option.value })}
          class={"min-h-10 rounded-full px-4 items-center justify-center " + (selected === option.value ? "bg-primary" : "bg-secondary")}>
          <Copy size={12} bold class={selected === option.value ? "text-primary-foreground" : ""}>{option.label}</Copy></Button>)}</View>;
    }
    case "callout": return <View testID={"native-ui-" + section.id} class={"rounded-2xl px-4 py-3 gap-1 " + (section.tone === "warning" ? "bg-obf-warning" : section.tone === "success" ? "bg-accent" : "bg-secondary")}>
      {section.title ? <Copy size={13} bold>{section.title}</Copy> : null}<Copy size={12}>{section.text}</Copy></View>;
    case "divider": return <View testID={"native-ui-" + section.id} class="h-px bg-border"/>;
  }
}

type AppProps = { title: string; source: string; stateJson: string; reloadSerial?: number; standalone?: boolean; onSave?: (json: string) => Promise<void>; onReady?: () => void };

export function NativeUiApp(p: AppProps) {
  return <>{() => {
    const source = p.source;
    p.reloadSerial;
    return <PageContent source={source} title={p.title} stateJson={p.stateJson} onReady={p.onReady} onSave={p.onSave} standalone={p.standalone}/>;
  }}</>;
}

function PageContent(p: AppProps) {
  const stateJson = signal(p.stateJson || "{}");
  effect(() => { stateJson.set(p.stateJson || "{}"); });
  const page = computed(() => nativeUiPage(p.source));
  const forms = Object.fromEntries((page()?.sections ?? []).filter(section => section.type === "entry_form").map(section => [
    section.id,
    Object.fromEntries(section.fields.map(id => {
      const field = page()?.fields.find(item => item.id === id);
      return [id, signal<string | number | boolean>(field ? emptyValue(field) : "")];
    })),
  ])) as Record<string, Record<string, FieldSignal>>;
  const formErrors = Object.fromEntries((page()?.sections ?? []).filter(section => section.type === "entry_form")
    .map(section => [section.id, signal("")])) as Record<string, FieldSignal>;
  const day = signal(nativeUiLocalDay());
  effect(() => {
    if (!p.onSave) return;
    const timer = setInterval(() => day.set(nativeUiLocalDay()), 15000);
    return () => clearInterval(timer);
  });
  const data = computed(() => page() ? nativeUiState(page()!, stateJson()) : null);
  const saving = signal(false), error = signal("");
  let ready = false;
  // The verification host mounts this view in a transparent, non-interactive
  // overlay. Some HarmonyOS WebView/native layout paths do not emit onLayout
  // for that kind of subtree, so use the validated page/state as the primary
  // readiness signal and keep the layout callback as a visual-layout fallback.
  effect(() => {
    if (!page() || !data() || ready) return;
    ready = true;
    queueMicrotask(() => p.onReady?.());
  });
  const perform = async (action: NativeUiAction): Promise<boolean> => {
    const spec = page(), current = data();
    if (!spec || !current || saving() || !p.onSave) return false;
    const next = applyNativeUiAction(spec, current, action, nativeUiLocalDay());
    if (next === current) {
      const id = action.type === "quick_action" ? spec.sections.find(item => item.id === action.section) : undefined;
      const target = id?.type === "quick_actions" ? id.collection : action.type === "add_record" ? action.collection : undefined;
      const list = spec.collections.find(item => item.id === target);
      error.set(list && current.collections[list.id]!.length >= (list.maxItems ?? 200)
        ? "记录已满，请先删除不需要的记录。" : "未保存，请检查记录内容。");
      return false;
    }
    const json = JSON.stringify(next);
    if (!nativeUiState(spec, json)) { error.set("存储空间不足，请先精简记录。"); return false; }
    saving.set(true); error.set("");
    try { await p.onSave(json); stateJson.set(json); return true; }
    catch { error.set("保存失败，请重试。"); return false; }
    finally { saving.set(false); }
  };
  if (!page() || !data()) return <View class="flex-1 bg-background px-6 py-8"><Copy>应用配置无法读取，已保留原数据。</Copy></View>;
  const sections = page()!.sections;
  const split = sections.findIndex(section => section.type === "record_list");
  const columns = computed(() => windowSize().width >= 640 && split > 0 &&
    sections.slice(0, split).some(s => s.type === "entry_form") && sections.slice(split).some(s => s.type === "record_list"));
  return <View class="flex-1 bg-background" style={{ paddingTop: safeArea().top + (p.standalone ? 8 : 52), paddingBottom: Math.max(safeArea().bottom, keyboardFrame().height) }}>
    {error() ? <View class="px-6 py-3 bg-obf-warning"><Copy size={13} class="text-obf-warning-ink">{error()}</Copy></View> : null}
    <Scroll testID="native-ui-app" class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-5 pt-3 pb-10">
      <View class="w-full self-center gap-4" style={{ maxWidth: columns() ? 990 : 540 }}>
        <View class="flex-row items-center justify-between gap-4 px-1">
          <View class="flex-1 gap-1"><Copy size={24} bold>{p.title}</Copy>
            {page()!.subtitle ? <Copy muted size={13}>{page()!.subtitle}</Copy> : null}</View>
          <Copy size={13} muted>{Number(day().slice(5, 7))} 月 {Number(day().slice(8))} 日</Copy>
        </View>
        <View class={columns() ? "flex-row gap-5 items-start" : "gap-5"}>
          {(columns() ? [sections.slice(0, split), sections.slice(split)] : [sections]).map(group =>
            <View class={columns() ? "min-w-0 flex-1 gap-4" : "gap-4"}>
              {group.map(section => <View onLayout={event => {
                if (section === sections[0] && !ready && event.bounds.size.height > 0) { ready = true; p.onReady?.(); }
              }}>{() => {
                day();
                const current = data();
                if (!current) return null;
                return <NativeSection page={page()!} section={section} state={current} disabled={!p.onSave}
                  forms={forms} formErrors={formErrors} onAction={perform}/>;
              }}</View>)}
            </View>)}
        </View>
      </View>
    </Scroll>
  </View>;
}
