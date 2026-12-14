import { Reminders } from "bifang-native";
import { DeviceSessions } from "../components/DeviceSessions";
import { MemoryRow } from "../components/MemoryRow";
import { PendingLoginPanel } from "../components/PendingLoginPanel";
import { accountSignIn } from "./accountSignIn";
import { effect, lifecycle, platform, fontScale, keyboardFrame, Scroll, signal, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import {
  accessState, appState, authState, computerPresence, deviceListStatus, bifangColor, bifangFinish,
  checkModelConnection, chatClearBlocker, clearLocalChatCache, clearModelApiKey, changeMemory, hapticSelection,
  hapticSuccess, modelConfig, pendingLogin,
  refreshAccountDevices, saveModelSettings, setBifangColor, setBifangFinish, signOutAccount,
  toggleDeviceAwareness, updateRelayUrl, wardrobeBounce
} from "../store";
import { navigation } from "../navigation";
import { BIFANG_COLORS, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, Feedback, FormField, PageHeader, SegmentedControl } from "../ui";
import { activeModelSettings, modelSetupState } from "../domain/modelSetup";
import { defaultPublicModelConfig } from "../runtime/bridge";
import type { ModelMode, ProviderFormat } from "../runtime/bridge";
import type { MemoryItem } from "../domain/types";

const PREVIEW_MOODS: readonly { key: BifangMood; label: string }[] = [
  { key: "idle", label: "待命" },
  { key: "running", label: "执行中" },
  { key: "awaiting", label: "待确认" },
  { key: "done", label: "完成" },
  { key: "sleeping", label: "休眠" }
];

const PROVIDER_PRESETS: readonly {
  key: ProviderFormat;
  label: string;
  baseUrl: string;
  model: string;
}[] = [
  { key: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  { key: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com", model: "claude-sonnet-4-5" },
  { key: "gemini", label: "Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.5-flash" },
  { key: "responses", label: "Responses", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1" },
];

const MEMORY_SCOPES: readonly ("全部" | MemoryItem["scope"])[] = ["全部", "偏好", "工作", "边界", "备忘"];

// ── 1. 账号与电脑 ────────────────────────────────────────────────────────────

export function SettingsAccountScreen() {
  const auth = () => authState();
  const devices = () => appState().devices;
  const showServer = signal(false);
  const relayUrlDraft = signal(auth().relayUrl);
  const { busy, feedback, startSignIn, openPage, check, cancel } = accountSignIn(relayUrlDraft);

  async function saveServer() {
    if (busy()) return;
    busy.set(true);
    try {
      const updated = await updateRelayUrl(relayUrlDraft().trim());
      relayUrlDraft.set(updated.relayUrl);
      hapticSuccess();
      feedback.set({ ok: true, text: "已更新服务器地址" });
    } catch (error) {
      feedback.set({ ok: false, text: "服务器地址无效：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

  async function refresh() {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      await refreshAccountDevices();
      hapticSuccess();
    } catch {
      // The directory reports its own failure, including when showing cached names.
    } finally {
      busy.set(false);
    }
  }

  async function signOut() {
    if (busy()) return;
    busy.set(true);
    try {
      await signOutAccount();
      navigation.popToRoot();
    } catch (error) {
      feedback.set({ ok: false, text: String(error) });
    } finally {
      busy.set(false);
    }
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="账号与电脑" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="pb-10">
      <View class="px-4 py-5 border-b border-border gap-3.5">
        <View class="gap-1">
          <Copy bold size={18}>{auth().signedIn ? (auth().login ?? "OpenBitFun 用户") : "尚未登录"}</Copy>
          <Copy size={13} muted>
            {auth().signedIn
              ? "已登录"
              : "支持 GitHub 或邮箱验证码，与电脑端保持一致即可自动同步"}
          </Copy>
        </View>

        {auth().requiresDeviceAuthorization && !pendingLogin() ? <View class="gap-2">
          <Copy size={13} muted>重新授权后，即可查看同一账号下的新版 OpenBitFun 电脑。</Copy>
          <Action title="重新授权" onPress={() => void startSignIn()}/>
        </View> : null}
        {auth().retiredEndpointWarning ? <View class="rounded-xl bg-obf-warning px-3.5 py-2.5">
          <Copy size={12} class="text-obf-warning-ink">{auth().retiredEndpointWarning}</Copy>
        </View> : null}

        {pendingLogin() ? <PendingLoginPanel code={pendingLogin()?.userCode}
          onOpen={openPage} onCheck={check} onCancel={cancel}/> : auth().signedIn ? <View class="flex-row gap-2.5">
          <Action grow variant="primary" testID="relay-refresh-devices" disabled={busy()}
            title={busy() ? "刷新中…" : "刷新电脑"} onPress={() => void refresh()}/>
          <Action title="退出登录" testID="relay-sign-out" disabled={busy()} onPress={() => void signOut()}/>
        </View> : <Action variant="primary" testID="relay-sign-in" busy={busy()}
          title={busy() ? "正在前往登录…" : "登录 OpenBitFun"} onPress={() => void startSignIn()}/>}

        {feedback() ? <Feedback message={feedback()!.text} tone={feedback()!.ok ? "neutral" : "warning"}/> : null}
      </View>

      {/* Connected computers */}
      <View class="border-b border-border">
        <View class="px-4 pt-4 pb-2 flex-row items-center justify-between">
          <Copy size={13} bold muted>关联电脑</Copy>
          <Copy size={12} muted>{auth().signedIn && deviceListStatus() !== "ready" ? "" : devices().length + " 台"}</Copy>
        </View>
        {auth().signedIn && !auth().requiresDeviceAuthorization && devices().length ? <View class="px-4 pb-3 gap-2">
          <Copy size={14} muted>毕方可以按需查找电脑上的工作，执行操作前会请你确认。</Copy>
        </View> : null}
        {auth().signedIn && !auth().requiresDeviceAuthorization && devices().length && deviceListStatus() === "failed" ? <View class="px-4 pb-3">
          <Copy size={13} class="text-obf-warning-ink">刷新失败，以下是上次同步的电脑。</Copy>
        </View> : null}
        {!auth().signedIn ? <View class="px-4 pb-5 pt-1">
          <Copy size={13} muted>登录账号后，在线的 Mac、Windows 或 Linux 电脑会自动显示在这里。</Copy>
        </View> : auth().requiresDeviceAuthorization ? <View class="px-4 pb-5 pt-1"><Copy size={13} muted>授权后显示电脑列表。</Copy></View> : !devices().length ? <View class="px-4 pb-5 pt-1">
          <Copy size={13} muted>{deviceListStatus() === "failed" ? "暂时无法读取电脑列表，请点刷新重试。" : deviceListStatus() === "loading" ? "正在查找电脑…" : "暂未发现关联的电脑。在桌面端或 CLI 登录同一账号后，点刷新查看。"}</Copy>
        </View> : devices().map(dev =>
          <View class="border-t border-border">
            <View class="px-4 py-2 flex-row items-center gap-3">
              <View class="min-w-0 flex-1 gap-1">
                <Copy bold size={16}>{dev.name}</Copy>
                <View class="flex-row flex-wrap gap-1.5">
                  <Copy size={13} muted>{dev.platform}</Copy>
                  <Copy size={13} muted>{computerPresence(dev)}</Copy>
                  {dev.awarenessEnabled === false ? <Copy size={13}>已暂停访问</Copy> : null}
                </View>
              </View>
              <Button testID={"computer-access-" + dev.id} disabled={accessState(dev.id)?.saving}
                accessibilityLabel={(dev.awarenessEnabled === false ? "恢复访问 " : "暂停访问 ") + dev.name}
                onPress={() => void toggleDeviceAwareness(dev.id, dev.awarenessEnabled === false)}
                class="min-h-11 justify-center px-1 active:opacity-60">
                <Copy size={14} class="text-obf-link">{accessState(dev.id)?.saving ? "保存中…" :
                  dev.awarenessEnabled === false ? "恢复访问" : "暂停访问"}</Copy>
              </Button>
            </View>
            {accessState(dev.id)?.failed ? <View class="px-4 pb-3">
              <Copy size={14} class="text-destructive">{dev.awarenessEnabled === false
                ? "未能恢复访问，请重试。" : "未能暂停，仍允许访问。请重试。"}</Copy>
            </View> : null}
            {deviceListStatus() === "ready" && dev.awarenessEnabled !== false && dev.summary && (dev.compatible === false || (dev.online && dev.summary !== "可按需查看会话"))
              ? <View class="px-4 pb-2"><Copy size={13} muted>{dev.summary}</Copy></View> : null}
            {computerPresence(dev) === "在线" && dev.awarenessEnabled !== false && !accessState(dev.id)?.saving ? <DeviceSessions deviceId={dev.id}/> : null}
          </View>)}
      </View>

      {/* Progressive disclosure for self-hosted server */}
      <View>
        <View role="button" focusable testID="account-server-toggle"
          onPress={() => { hapticSelection(); showServer.set(!showServer()); }}
          class="px-4 py-4 flex-row items-center justify-between active:bg-secondary">
          <Copy size={14} muted>自定义服务器</Copy>
          <Copy size={14} muted>{showServer() ? "收起" : "›"}</Copy>
        </View>
        {showServer() ? <View class="px-4 pb-4 gap-2">
          <View class="flex-row items-center gap-2">
            <View class="min-w-0 flex-1">
              <Input testID="relay-url-input" value={relayUrlDraft()} onChange={({ value }) => relayUrlDraft.set(value)}
                placeholder="https://remote.openbitfun.com/relay?v=1.0.10"
                class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
            </View>
            <View role="button" focusable testID="relay-url-save" disabled={busy()} onPress={() => void saveServer()}
              class="h-11 items-center justify-center rounded-xl bg-primary px-4 disabled:opacity-40 active:opacity-85">
              <Copy size={13} bold class="text-primary-foreground">保存</Copy>
            </View>
          </View>
        </View> : null}
      </View>
    </Scroll>
  </View>;
}

// ── 2. 模型 ──────────────────────────────────────────────────────────────────

export function SettingsModelScreen(p: { onboarding?: boolean; initialMode?: ModelMode } = {}) {
  const onboarding = p.onboarding === true;
  const cfg = () => modelConfig();
  const modeDraft = signal<ModelMode>(p.initialMode ?? (onboarding && authState().signedIn && !cfg().ready ? "managed" : cfg().mode));
  const managedLogin = accountSignIn(() => authState().relayUrl, () => onboarding && modeDraft() === "managed");
  const providerDraft = signal<ProviderFormat>(cfg().providerFormat);
  const baseUrlDraft = signal(cfg().baseUrl);
  const modelDraft = signal(cfg().model);
  const apiKeyDraft = signal("");
  const managedEndpointDraft = signal(cfg().managedEndpoint);
  const managedModelDraft = signal(cfg().managedModel);
  const managedTokenDraft = signal("");
  const feedback = signal<{ ok: boolean; text: string } | null>(null);
  const busy = signal(false);
  const showAdvanced = signal(false);

  const testing = signal(false);
  const presetWidth = () => {
    const available = windowSize().width - 40;
    const minimum = 68 * fontScale() + 8;
    if (available >= 4 * minimum + 12) return (available - 12) / 4;
    return available >= 2 * minimum + 4 ? (available - 4) / 2 : available;
  };
  const draft = () => ({
    mode: modeDraft(), providerFormat: providerDraft(), baseUrl: baseUrlDraft(), model: modelDraft(),
    apiKey: apiKeyDraft(), managedEndpoint: managedEndpointDraft(), managedModel: managedModelDraft(),
    managedToken: managedTokenDraft(),
  });
  const state = () => modelSetupState(cfg(), draft());
  const managedSetup = () => onboarding && modeDraft() === "managed";
  const customManaged = () => cfg().managedEndpoint !== defaultPublicModelConfig.managedEndpoint;
  const blocked = () => busy() || testing();
  let revision = 0;
  function edited() {
    revision++;
    feedback.set(null);
  }

  function selectPreset(preset: typeof PROVIDER_PRESETS[number]) {
    if (blocked() || providerDraft() === preset.key) return;
    hapticSelection();
    edited();
    if (baseUrlDraft() !== preset.baseUrl) apiKeyDraft.set("");
    providerDraft.set(preset.key);
    baseUrlDraft.set(preset.baseUrl);
    modelDraft.set(preset.model);
  }

  async function save() {
    if (blocked() || !state().canSave) return;
    const current = revision;
    busy.set(true);
    feedback.set(null);
    try {
      const updated = await saveModelSettings(activeModelSettings(cfg(), draft()));
      if (revision !== current) return;
      if (modeDraft() === "byo") apiKeyDraft.set("");
      else managedTokenDraft.set("");
      if (updated.ready) hapticSuccess();
      feedback.set({ ok: updated.ready, text: updated.ready ? "已保存，可测试连接。" : "配置不完整，请检查后重试。" });
      if (onboarding && updated.ready && navigation.routes().at(-1)?.name === "model_setup") navigation.pop();
    } catch {
      feedback.set({ ok: false, text: "无法保存模型配置，请检查后重试。" });
    } finally {
      busy.set(false);
    }
  }

  async function testConn() {
    if (blocked() || !state().configured) return;
    const current = revision;
    testing.set(true);
    feedback.set(null);
    try {
      const res = await checkModelConnection();
      if (current !== revision || !state().configured) return;
      if (res.ok) hapticSuccess();
      feedback.set({ ok: res.ok, text: res.ok ? "连接成功" : modeDraft() === "managed"
        ? "未能连接托管服务，请检查网络和账号服务权限。" : "连接失败，请检查网络、接口地址、模型名称和密钥。" });
    } catch {
      if (current === revision) feedback.set({ ok: false, text: "暂时无法测试连接，请稍后重试。" });
    } finally {
      testing.set(false);
    }
  }

  async function clearKey() {
    if (blocked()) return;
    busy.set(true);
    try {
      await clearModelApiKey();
      apiKeyDraft.set("");
      feedback.set({ ok: true, text: "已清除本地密钥" });
    } catch {
      feedback.set({ ok: false, text: "清除失败，请稍后重试。" });
    } finally {
      busy.set(false);
    }
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title={onboarding ? "连接模型" : "模型"} back={() => navigation.pop()}/>
    <View class="flex-row border-b border-border">
      {([
        { key: "byo" as const, label: "自有密钥" },
        { key: "managed" as const, label: "官方托管" },
      ]).map(opt => {
        const active = () => modeDraft() === opt.key;
        return <View role="radio" focusable testID={"model-mode-" + opt.key}
          accessibilityState={{ checked: active() }}
          onPress={() => {
            if (blocked() || active()) return;
            hapticSelection();
            edited();
            modeDraft.set(opt.key);
          }}
          class="flex-1 items-center pt-3">
          <Copy size={14} bold={active()} muted={!active()}>{opt.label}</Copy>
          <View class={`mt-2.5 h-[3px] w-14 rounded-full ${active() ? "bg-primary" : "bg-transparent"}`}/>
        </View>;
      })}
    </View>

    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-4 py-4 gap-4 pb-10">
      {onboarding && modeDraft() === "byo" ? <View class="gap-1 pb-1">
        <Copy size={15} bold>选择你正在使用的模型服务</Copy>
        <Copy size={12} muted>密钥保存在这台设备上。你可以稍后调整连接细节。</Copy>
      </View> : null}
      <View class="flex-row items-center justify-between gap-3">
        <Copy bold size={15} class="flex-1" lines={2}>{modeDraft() === "managed"
          ? (customManaged() ? "自定义托管服务" : "OpenBitFun 托管")
          : modelDraft().trim() || "填写模型名称"}</Copy>
        <Copy size={13} muted={!state().configured} bold={state().configured}>{state().status}</Copy>
      </View>

      {modeDraft() === "byo" ? <View class="gap-4">
        <View class="flex-row flex-wrap rounded-xl bg-secondary p-1 gap-1">
          {PROVIDER_PRESETS.map(preset => {
            const active = () => providerDraft() === preset.key;
            return <View role="radio" focusable testID={"provider-" + preset.key} accessibilityState={{ checked: active() }} onPress={() => selectPreset(preset)}
              style={{ width: Math.floor(presetWidth()) }}
              class={`min-h-11 items-center justify-center rounded-lg ${active() ? "bg-background" : ""}`}>
              <Copy size={12} bold={active()} muted={!active()}>{preset.label}</Copy>
            </View>;
          })}
        </View>

        {!onboarding || showAdvanced() ? <>
          <FormField label="接口地址" testID="model-base-url" value={baseUrlDraft()} onChange={value => { edited(); baseUrlDraft.set(value); }}
            placeholder="https://api.openai.com/v1"/>
          <FormField label="模型名称" testID="model-name" value={modelDraft()} onChange={value => { edited(); modelDraft.set(value); }}
            placeholder="gpt-4.1-mini"/>
        </> : null}
        <FormField masked label="API Key" testID="model-api-key" value={apiKeyDraft()} onChange={value => { edited(); apiKeyDraft.set(value); }}
          placeholder={cfg().maskedApiKey ? `已保存 ${cfg().maskedApiKey}（留空不变）` : "输入 API Key"}
          action={cfg().hasApiKey ? <Action title="清除密钥" variant="quiet" onPress={() => void clearKey()}/> : null}/>
        {onboarding ? <View role="button" focusable testID="model-advanced-toggle"
          accessibilityState={{ expanded: showAdvanced() }} onPress={() => { hapticSelection(); showAdvanced.set(!showAdvanced()); }}
          class="min-h-11 justify-center active:opacity-60">
          <Copy size={13} muted>{showAdvanced() ? "收起高级设置" : "自定义接口地址或模型名称"}</Copy>
        </View> : null}
      </View> : onboarding ? <View class="gap-4">
        {customManaged() ? <>
          <Copy muted size={14}>此设备使用自定义服务地址，请先在模型设置中确认地址和令牌。</Copy>
          <Action title="查看模型设置" onPress={() => navigation.replace({ name: "settings_model" })}/>
        </> : pendingLogin() ? <PendingLoginPanel code={pendingLogin()?.userCode}
          onOpen={managedLogin.openPage} onCheck={managedLogin.check} onCancel={managedLogin.cancel}/>
          : cfg().hasManagedToken ? <>
            <Copy muted size={14}>启用后，对话将使用托管服务。服务权限和额度取决于你的账号。</Copy>
            <Action variant="primary" testID="model-managed-enable" busy={busy()} disabled={!state().canSave}
              title="使用托管模型" onPress={() => void save()}/>
          </> : <>
            <Copy muted size={14}>{authState().signedIn
              ? "已登录，尚未获取托管配置。可以重新登录，或改用自有密钥。"
              : "登录后可选择托管模型。服务权限和额度取决于你的账号。"}</Copy>
            <Action variant="primary" testID="model-managed-signin" busy={managedLogin.busy()}
              title={authState().signedIn ? "重新登录" : "登录 OpenBitFun"} onPress={() => void managedLogin.startSignIn()}/>
          </>}
        {managedLogin.feedback() && !managedLogin.feedback()!.ok
          ? <Feedback message={managedLogin.feedback()!.text} tone="warning"/> : null}
      </View> : <View class="gap-4">
        <Copy size={13} muted>登录账号获取托管配置，或填写自己的服务地址和令牌。</Copy>
        {!cfg().hasManagedToken ? <Action title="前往账号与电脑" onPress={() => navigation.push({ name: "settings_account" })}/> : null}
        <FormField label="服务地址" testID="model-managed-endpoint" value={managedEndpointDraft()} onChange={value => { edited(); managedEndpointDraft.set(value); }}
          placeholder="https://api.openbitfun.com/v1"/>
        <FormField label="模型名称" testID="model-managed-name" value={managedModelDraft()} onChange={value => { edited(); managedModelDraft.set(value); }}
          placeholder="bifang-default"/>
        <FormField masked label="访问令牌（可选）" testID="model-managed-token" value={managedTokenDraft()} onChange={value => { edited(); managedTokenDraft.set(value); }}
          placeholder={cfg().hasManagedToken ? "已保存（留空不变）" : "登录后自动填入"}/>
      </View>}

      {feedback() ? <Feedback message={feedback()!.text} tone={feedback()!.ok ? "neutral" : "warning"}/> : null}

      {state().requireNewSecret ? <Feedback message="服务地址已变更，请为新地址重新填写密钥或令牌。" tone="warning"/> : null}
      {managedSetup() ? null : <View class="flex-row gap-2.5 pt-1">
        <Action grow variant="primary" title={busy() ? "保存中…" : onboarding ? "保存并继续" : "保存"} testID="model-save-button" disabled={testing() || !state().canSave}
          busy={busy()} onPress={() => void save()}/>
        {!onboarding ? <Action grow title={testing() ? "测试中…" : "测试连接"} testID="model-test-button"
          busy={testing()} disabled={busy() || !state().configured} onPress={() => void testConn()}/> : null}
      </View>}
    </Scroll>
  </View>;
}

// ── 3. 记忆 ──────────────────────────────────────────────────────────────────

export function SettingsMemoryScreen() {
  const scopeFilter = signal<"全部" | MemoryItem["scope"]>("全部");
  const draft = signal("");
  const memories = () => {
    const all = appState().memories;
    const f = scopeFilter();
    return f === "全部" ? all : all.filter(m => m.scope === f);
  };

  const saving = signal(false);
  const targetScope = (): MemoryItem["scope"] => {
    const scope = scopeFilter();
    return scope === "全部" ? "偏好" : scope;
  };
  const failed = signal<{ id: string; text: string; scope: MemoryItem["scope"] } | null>(null);
  const retry = () => {
    const last = failed();
    return last && last.text === draft().trim() && last.scope === targetScope() ? last : null;
  };
  async function addMemory() {
    const original = draft();
    const text = original.trim();
    if (!text || saving()) return;
    const attempt = retry() ?? { id: "mem-" + Date.now(), text, scope: targetScope() };
    saving.set(true);
    failed.set(null);
    hapticSelection();
    const saved = await changeMemory({
      type: "add_memory", conversationId: null, source: "手动添加", ...attempt,
    });
    saving.set(false);
    if (!saved) failed.set(attempt);
    if (saved && draft() === original && targetScope() === attempt.scope) draft.set("");
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="记忆" back={() => navigation.pop()}/>
    <SegmentedControl appearance="underline" options={MEMORY_SCOPES} value={scopeFilter()}
      onChange={scope => { hapticSelection(); scopeFilter.set(scope); }}/>

    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="pb-6">
      {!memories().length ? <View class="px-6 py-16 items-center gap-1.5">
        <Copy bold size={15}>还没有记忆</Copy>
        <Copy size={13} muted>在对话里让毕方记住你的习惯，或在下方直接添加。</Copy>
      </View> : memories().map(mem => <MemoryRow item={mem}/>)}
    </Scroll>

    <View class="border-t border-border px-4 pt-2.5 gap-1">
      <Copy size={13} muted>{targetScope()} · 所有毕方对话均可使用</Copy>
      {failed() ? <Copy size={14} class="text-obf-warning-ink">{retry() ? "保存失败，内容已保留。" : "上一条记忆未能保存。"}</Copy> : null}
    </View>
    <View class="px-4 py-2.5 flex-row items-center gap-2">
      <View class="min-w-0 flex-1">
        <Input testID="memory-input" value={draft()} onChange={({ value }) => draft.set(value)} onSubmit={addMemory}
          placeholder={scopeFilter() === "备忘" ? "写一条备忘…" : "添加记忆…"} class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
      </View>
      <View role="button" focusable disabled={saving() || !draft().trim()} onPress={addMemory}
        class="min-h-11 items-center justify-center rounded-xl bg-primary px-4 disabled:opacity-40 active:opacity-85">
        <Copy size={14} bold class="text-primary-foreground">{saving() ? "保存中" : retry() ? "重试" : "记住"}</Copy>
      </View>
    </View>
  </View>;
}

// ── 4. 外观 ──────────────────────────────────────────────────────────────────

export function SettingsWardrobeScreen() {
  const previewMood = signal<BifangMood>("idle");
  const selectedMeta = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const currentLook = () => selectedMeta().name + " · " + (bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑");

  return <View class="flex-1 bg-background">
    <PageHeader title="外观" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="px-4 py-5 gap-6 pb-10">
      <View class="items-center gap-2 py-4 border-b border-border">
        <BifangSprite mood={previewMood()} size={124} hopTrigger={wardrobeBounce()} interactive/>
        <View accessible accessibilityLabel={currentLook()} testID="wardrobe-current">
          <Copy bold size={18}>{currentLook()}</Copy>
        </View>
      </View>

      <View class="gap-2">
        <Copy size={12} muted>材质</Copy>
        <View class="flex-row flex-wrap rounded-xl bg-secondary p-1 gap-1">
          {(["plush", "smooth"] as const).map(item => {
            const active = bifangFinish() === item;
            return <View role="radio" focusable testID={"wardrobe-finish-" + item} accessibilityState={{ checked: active }}
              onPress={() => setBifangFinish(item)}
              class={`flex-1 h-10 items-center justify-center rounded-lg ${active ? "bg-background" : ""}`}>
              <Copy size={13} bold={active} muted={!active}>
                {item === "plush" ? "3D 毛绒" : "3D 光滑"}
              </Copy>
            </View>;
          })}
        </View>
      </View>

      <View class="gap-2">
        <Copy size={12} muted>配色</Copy>
        <View class="flex-row flex-wrap gap-2">
          {BIFANG_COLORS.map(opt => {
            const active = bifangColor() === opt.key;
            return <View role="radio" focusable testID={"wardrobe-color-" + opt.key} accessibilityState={{ checked: active }}
              onPress={() => setBifangColor(opt.key)}
              class={`flex-row items-center gap-2 rounded-xl px-3 py-2.5 ${active ? "bg-secondary border border-primary" : "bg-secondary"}`}
              style={{ width: "31%" }}>
              <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: opt.hex }}/>
              <Copy size={12} bold={active}>{opt.name}</Copy>
            </View>;
          })}
        </View>
      </View>

      <View class="gap-2">
        <Copy size={12} muted>状态预览</Copy>
        <View class="flex-row flex-wrap gap-2">
          {PREVIEW_MOODS.map(m =>
            <View role="button" focusable onPress={() => { hapticSelection(); previewMood.set(m.key); }}
              class={`rounded-xl px-3.5 py-2 ${previewMood() === m.key ? "bg-primary" : "bg-secondary"}`}>
              <Copy size={12} bold={previewMood() === m.key} class={previewMood() === m.key ? "text-primary-foreground" : ""}>{m.label}</Copy>
            </View>)}
        </View>
      </View>
    </Scroll>
  </View>;
}

// ── 5. 通知与数据 ────────────────────────────────────────────────────────────

function reminderAccess(status: string) {
  switch (status) {
    case "loading": return "正在读取…";
    case "undetermined": return "尚未申请";
    case "denied": return "未允许";
    case "authorized": return "已允许";
    case "provisional": return "静默通知";
    case "ephemeral": return "临时允许";
    case "unsupported": return "暂不支持";
    default: return "读取失败";
  }
}

export function SettingsNotificationsScreen() {
  const confirmingClear = signal(false);
  const permission = signal("loading");
  const refresh = signal(0);
  effect(() => {
    refresh();
    if (platform.os !== "ios") { permission.set("unsupported"); return; }
    if (lifecycle() !== "active") return;
    let active = true;
    permission.set("loading");
    void Reminders.permission().then(value => {
      if (active) permission.set(value);
    }).catch(() => { if (active) permission.set("unknown"); });
    return () => { active = false; };
  });

  return <View class="flex-1 bg-background">
    <PageHeader title="通知与数据" back={() => navigation.pop()}/>
    <Scroll testID="notifications-body" class="flex-1" contentClass="px-5 pb-10">
      <View class="py-5 gap-2 border-b border-border">
        <View class="flex-row items-center justify-between gap-3">
          <Copy bold size={17} class="flex-1">本机提醒</Copy>
          <Copy size={14} muted>{reminderAccess(permission())}</Copy>
        </View>
        {permission() !== "unsupported" ? <Copy size={15} muted>{permission() === "denied"
          ? "请在 iPhone 的「设置」里允许通知，再请毕方设置提醒。"
          : permission() === "undetermined" ? "在对话里告诉毕方多久后提醒你。首次确认提醒时，iPhone 会询问是否允许通知。"
          : "在对话里设置一次性提醒，之后可以在「此刻」查看或取消。通知方式由 iPhone 设置控制。"}</Copy> : null}
        {permission() === "unknown" ? <Action title="重新读取" onPress={() => refresh.set(refresh() + 1)}/> : null}
      </View>
      <View class="py-5 gap-2 border-b border-border">
        <Copy bold size={17}>确认与交付</Copy>
        <Copy size={15} muted>待确认的操作和交付结果会出现在「此刻」，目前没有系统推送。</Copy>
      </View>

      <View class="py-5 gap-3">
        <Copy size={17} bold>本机记录</Copy>
        {chatClearBlocker() ? <Copy size={15} muted>{chatClearBlocker()}</Copy> : confirmingClear() ? <View class="gap-2">
          <Copy size={15}>将清除本机显示的对话、草稿、委托和交付记录。未同步的内容无法恢复。</Copy>
          <Copy size={14} muted>保留记忆、外观、账号和电脑连接。不会删除服务端或模型的历史记录。</Copy>
          <Action title="取消" onPress={() => confirmingClear.set(false)}/>
          <Action title="确认清除" variant="destructive" onPress={() => {
            hapticSelection();
            clearLocalChatCache();
            confirmingClear.set(false);
          }}/>
        </View> : <Action title="清除本机对话记录" onPress={() => confirmingClear.set(true)}/>}
      </View>
    </Scroll>
  </View>;
}
