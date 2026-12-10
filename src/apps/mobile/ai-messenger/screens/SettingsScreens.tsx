import { effect, keyboardFrame, openUrl, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import {
  appState, authState, beginRelaySignIn, bifangColor, bifangFinish, cancelActiveLogin,
  checkModelConnection, clearLocalChatCache, clearModelApiKey, dispatch, hapticSelection,
  hapticSuccess, modelConfig, notificationPrefs, pendingLogin, pollActiveLogin,
  refreshAccountDevices, saveModelSettings, setBifangColor, setBifangFinish, signOutAccount,
  toggleDeviceAwareness, toggleNotificationPref, updateRelayUrl, wardrobeBounce
} from "../store";
import { navigation } from "../navigation";
import { BIFANG_COLORS, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, PageHeader } from "../components/Primitives";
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
  const busy = signal(false);
  const feedback = signal<{ ok: boolean; text: string } | null>(null);

  effect(() => {
    const active = pendingLogin();
    if (!active) return;
    const timer = setInterval(() => {
      void pollActiveLogin().then(res => {
        if (res.completed) {
          hapticSuccess();
          feedback.set({ ok: true, text: res.message ?? "登录成功" });
        } else if (res.status !== "pending") {
          feedback.set({ ok: false, text: res.message ?? "登录未完成" });
        }
      }).catch(err => feedback.set({ ok: false, text: String(err) }));
    }, Math.max(2000, active.intervalSeconds * 1000));
    return () => clearInterval(timer);
  });

  async function startSignIn() {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      const started = await beginRelaySignIn(relayUrlDraft().trim() || undefined);
      feedback.set({
        ok: true,
        text: started.userCode
          ? `请在浏览器输入验证码 ${started.userCode} 完成登录`
          : "请在浏览器使用 GitHub 或邮箱完成登录",
      });
      if (started.verificationUrl) void openUrl(started.verificationUrl).catch(() => {});
    } catch (error) {
      feedback.set({ ok: false, text: "暂时连不上登录服务：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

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
      feedback.set({ ok: true, text: "已刷新在线电脑列表" });
    } catch (error) {
      feedback.set({ ok: false, text: "刷新失败：" + String(error) });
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
              ? (auth().connectionState === "connected" ? "已连接，电脑进度实时同步" : auth().connectionState === "connecting" ? "正在连接…" : "暂未连接")
              : "支持 GitHub 或邮箱验证码，与电脑端保持一致即可自动同步"}
          </Copy>
        </View>

        {auth().retiredEndpointWarning ? <View class="rounded-xl bg-obf-warning px-3.5 py-2.5">
          <Copy size={12} class="text-obf-warning-ink">{auth().retiredEndpointWarning}</Copy>
        </View> : null}

        {pendingLogin() ? <View class="rounded-2xl bg-secondary p-4 gap-3">
          <Copy size={13} bold>等待浏览器完成登录</Copy>
          {pendingLogin()!.userCode ? <Copy size={22} bold>{pendingLogin()!.userCode}</Copy> : null}
          {pendingLogin()!.verificationUrl ? <View role="button" focusable
            onPress={() => void openUrl(pendingLogin()!.verificationUrl!).catch(() => {})}
            class="self-start py-0.5 active:opacity-60">
            <Copy size={13} bold>重新打开登录页 ›</Copy>
          </View> : null}
          <View class="flex-row gap-2">
            <View role="button" focusable onPress={() => void pollActiveLogin()}
              class="flex-1 h-11 items-center justify-center rounded-[14px] bg-primary px-3 active:opacity-85">
              <Copy size={13} bold class="text-primary-foreground">已完成登录</Copy>
            </View>
            <View role="button" focusable onPress={cancelActiveLogin}
              class="h-11 items-center justify-center rounded-[14px] bg-background px-4 active:opacity-70">
              <Copy size={13}>取消</Copy>
            </View>
          </View>
        </View> : auth().signedIn ? <View class="flex-row gap-2.5">
          <View role="button" focusable testID="relay-refresh-devices" disabled={busy()} onPress={() => void refresh()}
            class="flex-1 h-11 items-center justify-center rounded-[14px] bg-primary px-4 disabled:opacity-40 active:opacity-85">
            <Copy size={14} bold class="text-primary-foreground">{busy() ? "刷新中…" : "刷新电脑"}</Copy>
          </View>
          <View role="button" focusable testID="relay-sign-out" disabled={busy()} onPress={() => void signOut()}
            class="h-11 items-center justify-center rounded-[14px] bg-secondary px-4 disabled:opacity-40 active:opacity-75">
            <Copy size={14} bold>退出登录</Copy>
          </View>
        </View> : <View role="button" focusable testID="relay-sign-in" disabled={busy()} onPress={() => void startSignIn()}
          class="h-12 items-center justify-center rounded-[14px] bg-primary px-4 disabled:opacity-40 active:opacity-85">
          <Copy size={15} bold class="text-primary-foreground">{busy() ? "正在前往登录…" : "登录 OpenBitFun"}</Copy>
        </View>}

        {feedback() ? <View class={`rounded-xl px-3.5 py-2.5 ${feedback()!.ok ? "bg-secondary" : "bg-obf-warning"}`}>
          <Copy size={12} class={feedback()!.ok ? "text-foreground" : "text-obf-warning-ink"}>{feedback()!.text}</Copy>
        </View> : null}
      </View>

      {/* Connected computers */}
      <View class="border-b border-border">
        <View class="px-4 pt-4 pb-2 flex-row items-center justify-between">
          <Copy size={13} bold muted>已连接电脑</Copy>
          <Copy size={12} muted>{devices().length} 台</Copy>
        </View>
        {!auth().signedIn ? <View class="px-4 pb-5 pt-1">
          <Copy size={13} muted>登录账号后，在线的 Mac、Windows 或 Linux 电脑会自动显示在这里。</Copy>
        </View> : !devices().length ? <View class="px-4 pb-5 pt-1">
          <Copy size={13} muted>暂未发现其他已登录电脑，请在电脑上登录同一账号后点击刷新。</Copy>
        </View> : devices().map(dev =>
          <View class="px-4 py-3.5 border-t border-border flex-row items-center justify-between gap-3">
            <View class="min-w-0 flex-1 gap-0.5">
              <View class="flex-row items-center gap-2">
                <Copy bold size={15}>{dev.name}</Copy>
                <Copy size={11} muted>{dev.online ? "在线" : "离线"}</Copy>
              </View>
              <Copy size={12} muted>{dev.platform} · {dev.summary}</Copy>
            </View>
            <View role="switch" focusable accessibilityState={{ checked: dev.awarenessEnabled !== false }}
              onPress={() => { hapticSelection(); void toggleDeviceAwareness(dev.id, dev.awarenessEnabled === false); }}
              class={`rounded-lg px-3 py-1.5 ${dev.awarenessEnabled !== false ? "bg-primary" : "bg-secondary"}`}>
              <Copy size={12} bold class={dev.awarenessEnabled !== false ? "text-primary-foreground" : "text-muted-foreground"}>
                {dev.awarenessEnabled !== false ? "同步中" : "已暂停"}
              </Copy>
            </View>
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

export function SettingsModelScreen() {
  const cfg = () => modelConfig();
  const modeDraft = signal<ModelMode>(cfg().mode);
  const providerDraft = signal<ProviderFormat>(cfg().providerFormat);
  const baseUrlDraft = signal(cfg().baseUrl);
  const modelDraft = signal(cfg().model);
  const apiKeyDraft = signal("");
  const managedEndpointDraft = signal(cfg().managedEndpoint);
  const managedModelDraft = signal(cfg().managedModel);
  const managedTokenDraft = signal("");
  const feedback = signal<{ ok: boolean; text: string } | null>(null);
  const busy = signal(false);

  function selectPreset(preset: typeof PROVIDER_PRESETS[number]) {
    hapticSelection();
    providerDraft.set(preset.key);
    baseUrlDraft.set(preset.baseUrl);
    modelDraft.set(preset.model);
  }

  async function save() {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      const updated = await saveModelSettings({
        mode: modeDraft(),
        providerFormat: providerDraft(),
        baseUrl: baseUrlDraft().trim(),
        model: modelDraft().trim(),
        apiKey: apiKeyDraft().trim() || undefined,
        managedEndpoint: managedEndpointDraft().trim() || undefined,
        managedModel: managedModelDraft().trim() || undefined,
        managedToken: managedTokenDraft().trim() || undefined,
      });
      apiKeyDraft.set("");
      managedTokenDraft.set("");
      hapticSuccess();
      feedback.set({ ok: updated.ready, text: updated.ready ? "模型配置已保存" : updated.readinessHint });
    } catch (error) {
      feedback.set({ ok: false, text: "保存失败：" + String(error) });
    } finally {
      busy.set(false);
    }
  }

  async function testConn() {
    if (busy()) return;
    busy.set(true);
    feedback.set(null);
    try {
      const res = await checkModelConnection();
      if (res.ok) hapticSuccess();
      feedback.set({ ok: res.ok, text: `${res.message}${res.latencyMs ? `（${res.latencyMs}ms）` : ""}` });
    } catch (error) {
      feedback.set({ ok: false, text: String(error) });
    } finally {
      busy.set(false);
    }
  }

  async function clearKey() {
    if (busy()) return;
    busy.set(true);
    try {
      await clearModelApiKey();
      feedback.set({ ok: false, text: "已清除本地密钥" });
    } catch (error) {
      feedback.set({ ok: false, text: String(error) });
    } finally {
      busy.set(false);
    }
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="模型" back={() => navigation.pop()}/>
    <View class="flex-row border-b border-border">
      {([
        { key: "byo" as const, label: "自有密钥" },
        { key: "managed" as const, label: "官方托管" },
      ]).map(opt => {
        const active = () => modeDraft() === opt.key;
        return <View role="radio" focusable testID={"model-mode-" + opt.key}
          accessibilityState={{ checked: active() }}
          onPress={() => { hapticSelection(); modeDraft.set(opt.key); }}
          class="flex-1 items-center pt-3">
          <Copy size={14} bold={active()} muted={!active()}>{opt.label}</Copy>
          <View class={`mt-2.5 h-[3px] w-14 rounded-full ${active() ? "bg-primary" : "bg-transparent"}`}/>
        </View>;
      })}
    </View>

    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-4 py-4 gap-4 pb-10">
      <View class="flex-row items-center justify-between pb-1">
        <Copy bold size={15}>{cfg().mode === "managed" ? (cfg().managedModel || "官方托管") : cfg().model}</Copy>
        <Copy size={12} muted={!cfg().ready} bold={cfg().ready}>
          {cfg().ready ? "已就绪" : "未配置"}
        </Copy>
      </View>

      {modeDraft() === "byo" ? <View class="gap-4">
        <View class="flex-row rounded-xl bg-secondary p-1 gap-1">
          {PROVIDER_PRESETS.map(preset => {
            const active = providerDraft() === preset.key;
            return <View role="button" focusable onPress={() => selectPreset(preset)}
              class={`flex-1 h-9 items-center justify-center rounded-lg ${active ? "bg-background" : ""}`}>
              <Copy size={12} bold={active} muted={!active}>{preset.label}</Copy>
            </View>;
          })}
        </View>

        <View class="gap-1.5">
          <Copy size={12} muted>接口地址</Copy>
          <Input testID="model-base-url" value={baseUrlDraft()} onChange={({ value }) => baseUrlDraft.set(value)}
            placeholder="https://api.openai.com/v1" class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
        <View class="gap-1.5">
          <Copy size={12} muted>模型名称</Copy>
          <Input testID="model-name" value={modelDraft()} onChange={({ value }) => modelDraft.set(value)}
            placeholder="gpt-4.1-mini" class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
        <View class="gap-1.5">
          <View class="flex-row items-center justify-between">
            <Copy size={12} muted>API Key</Copy>
            {cfg().hasApiKey ? <View role="button" focusable onPress={() => void clearKey()} class="active:opacity-60">
              <Copy size={12} muted>清除密钥</Copy>
            </View> : null}
          </View>
          <Input testID="model-api-key" value={apiKeyDraft()} onChange={({ value }) => apiKeyDraft.set(value)}
            placeholder={cfg().maskedApiKey ? `已保存 ${cfg().maskedApiKey}（留空不变）` : "输入 API Key"}
            class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
      </View> : <View class="gap-4">
        <Copy size={13} muted>登录账号后会自动使用托管服务，也可按需调整地址与模型。</Copy>
        <View class="gap-1.5">
          <Copy size={12} muted>服务地址</Copy>
          <Input value={managedEndpointDraft()} onChange={({ value }) => managedEndpointDraft.set(value)}
            placeholder="https://api.openbitfun.com/v1" class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
        <View class="gap-1.5">
          <Copy size={12} muted>模型名称</Copy>
          <Input value={managedModelDraft()} onChange={({ value }) => managedModelDraft.set(value)}
            placeholder="bifang-default" class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
        <View class="gap-1.5">
          <Copy size={12} muted>访问令牌（可选）</Copy>
          <Input value={managedTokenDraft()} onChange={({ value }) => managedTokenDraft.set(value)}
            placeholder={cfg().hasManagedToken ? "已保存（留空不变）" : "登录后自动填入"}
            class="min-h-11 rounded-xl bg-secondary px-3.5 text-foreground"/>
        </View>
      </View>}

      {feedback() ? <View class={`rounded-xl px-3.5 py-2.5 ${feedback()!.ok ? "bg-secondary" : "bg-obf-warning"}`}>
        <Copy size={12} class={feedback()!.ok ? "text-foreground" : "text-obf-warning-ink"}>{feedback()!.text}</Copy>
      </View> : null}

      <View class="flex-row gap-2.5 pt-1">
        <View role="button" focusable testID="model-save-button" disabled={busy()} onPress={() => void save()}
          class="flex-1 h-12 items-center justify-center rounded-[14px] bg-primary px-4 disabled:opacity-45 active:opacity-85">
          <Copy size={15} bold class="text-primary-foreground">{busy() ? "保存中…" : "保存"}</Copy>
        </View>
        <View role="button" focusable testID="model-test-button" disabled={busy() || !cfg().ready} onPress={() => void testConn()}
          class="flex-1 h-12 items-center justify-center rounded-[14px] bg-secondary px-4 disabled:opacity-40 active:opacity-75">
          <Copy size={15} bold>测试连接</Copy>
        </View>
      </View>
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

  function addMemory() {
    const text = draft().trim();
    if (!text) return;
    hapticSelection();
    const targetScope = scopeFilter() === "全部" ? "偏好" : scopeFilter();
    dispatch({
      type: "add_memory",
      id: "mem-" + Date.now(),
      scope: targetScope as MemoryItem["scope"],
      text,
      source: "手动添加",
    });
    draft.set("");
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="记忆" back={() => navigation.pop()}/>
    <View class="flex-row border-b border-border px-2">
      {MEMORY_SCOPES.map(sc => {
        const active = () => scopeFilter() === sc;
        return <View role="tab" focusable accessibilityState={{ selected: active() }}
          onPress={() => { hapticSelection(); scopeFilter.set(sc); }}
          class="flex-1 items-center pt-3">
          <Copy size={13} bold={active()} muted={!active()}>{sc}</Copy>
          <View class={`mt-2 h-[3px] w-8 rounded-full ${active() ? "bg-primary" : "bg-transparent"}`}/>
        </View>;
      })}
    </View>

    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="pb-6">
      {!memories().length ? <View class="px-6 py-16 items-center gap-1.5">
        <Copy bold size={15}>还没有记忆</Copy>
        <Copy size={13} muted>在对话里让毕方记住你的习惯，或在下方直接添加。</Copy>
      </View> : memories().map(mem =>
        <View class="px-4 py-3.5 border-b border-border flex-row items-start gap-3">
          <View class="min-w-0 flex-1 gap-1">
            <Copy size={11} muted>{mem.scope} · {mem.source}</Copy>
            <Copy size={14}>{mem.text}</Copy>
          </View>
          <View role="button" focusable accessibilityLabel={"忘掉：" + mem.text}
            onPress={() => { hapticSelection(); dispatch({ type: "forget_memory", memoryId: mem.id }); }}
            class="min-h-9 items-center justify-center px-2 active:opacity-60">
            <Copy size={12} muted>删除</Copy>
          </View>
        </View>)}
    </Scroll>

    <View class="border-t border-border px-4 py-2.5 flex-row items-center gap-2">
      <View class="min-w-0 flex-1">
        <Input value={draft()} onChange={({ value }) => draft.set(value)} onSubmit={addMemory}
          placeholder="添加一条偏好或备忘…" class="min-h-10 rounded-xl bg-secondary px-3.5 text-foreground"/>
      </View>
      <View role="button" focusable disabled={!draft().trim()} onPress={addMemory}
        class="h-10 items-center justify-center rounded-xl bg-primary px-4 disabled:opacity-40 active:opacity-85">
        <Copy size={13} bold class="text-primary-foreground">记住</Copy>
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
        <View class="flex-row rounded-xl bg-secondary p-1 gap-1">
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

export function SettingsNotificationsScreen() {
  const confirmingClear = signal(false);

  return <View class="flex-1 bg-background">
    <PageHeader title="通知与数据" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="pb-10">
      {([
        { key: "immediateApprovals" as const, title: "确认请求提醒", detail: "电脑上的任务需要你确认时立即通知" },
        { key: "milestoneDigest" as const, title: "完成通知", detail: "任务完成或交付结果生成时提醒" },
        { key: "quietHoursEnabled" as const, title: `夜间免打扰（${notificationPrefs().quietStart} - ${notificationPrefs().quietEnd}）`, detail: "免打扰时段仅静默留存" },
      ]).map(row => {
        const on = () => notificationPrefs()[row.key];
        return <View role="switch" focusable accessibilityState={{ checked: on() }}
          onPress={() => { hapticSelection(); toggleNotificationPref(row.key); }}
          class="px-4 py-4 border-b border-border flex-row items-center justify-between gap-3">
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={15}>{row.title}</Copy>
            <Copy size={12} muted>{row.detail}</Copy>
          </View>
          <View class={`rounded-lg px-3 py-1 ${on() ? "bg-primary" : "bg-secondary"}`}>
            <Copy size={11} bold class={on() ? "text-primary-foreground" : "text-muted-foreground"}>{on() ? "开启" : "关闭"}</Copy>
          </View>
        </View>;
      })}

      <View class="px-4 py-5 gap-3">
        <Copy size={12} muted>本地缓存</Copy>
        {confirmingClear() ? <View class="gap-2">
          <Copy size={13} muted>清除对话缓存会清空当前本地聊天记录，不影响账号登录和模型配置。</Copy>
          <Action title="取消" onPress={() => confirmingClear.set(false)}/>
          <Action title="确认清除" destructive onPress={() => {
            hapticSelection();
            clearLocalChatCache();
            confirmingClear.set(false);
          }}/>
        </View> : <Action title="清除本地对话缓存" onPress={() => confirmingClear.set(true)}/>}
      </View>
    </Scroll>
  </View>;
}
