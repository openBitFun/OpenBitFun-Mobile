import { Clipboard, colorScheme, computed, effect, platform, safeArea, signal, untracked, View, WebView, type WebViewRef } from "nsh";
import { Button } from "nsh/base";
import genuiRuntimeUrl from "../assets/genui-runtime.html?url";
import { GENUI_RUNTIME_MANIFEST } from "../domain/genui-manifest.generated";
import {
  buildBuiltinMiniAppShellHtml,
  buildMiniAppThemeCss,
  buildProbeChecksFromReport,
  getBuiltinMiniApp,
  validateBuiltinBridgeRequest,
  validateGenUiRuntimeAction,
  type LocalProbeReportInput,
  type MiniAppBridgeReply,
  type MiniAppCalendarActionName,
  type MiniAppKind,
  type MiniAppVerificationCheck,
} from "../domain/miniapp";
import {
  builtinMiniAppKvGet,
  builtinMiniAppKvSet,
  getMiniAppCapabilities,
  listMiniAppCalendarReceiptsNative,
  searchMiniAppImagesNative,
} from "../runtime/bridge";
import { openChat } from "../navigation";
import {
  hapticImpact,
  hapticSelection,
  hapticSuccess,
  saveMiniAppState,
  sendToBifang,
  setMiniAppOrientation,
} from "../store";
import { ControlIcon, Copy } from "../ui";

let cachedGenUiRuntimePromise: Promise<string> | null = null;
function loadGenUiRuntimeHtml(): Promise<string> {
  if (!cachedGenUiRuntimePromise) {
    cachedGenUiRuntimePromise = fetch(genuiRuntimeUrl)
      .then(async res => {
        if (!res.ok) throw new Error(`加载运行时失败 (${res.status})`);
        return res.text();
      })
      .catch(err => {
        cachedGenUiRuntimePromise = null;
        throw err;
      });
  }
  return cachedGenUiRuntimePromise;
}

export interface MiniAppCalendarRequest {
  appId: string;
  action: MiniAppCalendarActionName;
  requestId?: string;
  sourceRevision: number;
  params: Record<string, unknown>;
  message: string;
  reply: (ok: boolean) => void;
}

export function MiniAppWebHost(p: {
  appId: string;
  kind?: MiniAppKind;
  title?: string;
  source?: string;
  baseSource?: string | null;
  sourceRevision?: number;
  stateJson?: string;
  stateRevision?: number;
  conversationId?: string | null;
  reloadSerial?: number;
  dryRun?: boolean;
  onProbeComplete?: (result: { checks: MiniAppVerificationCheck[]; mergedSource?: string }) => void;
  onCalendarRequest?: (req: MiniAppCalendarRequest) => void;
}) {
  const localReload = signal(0);
  const loadError = signal<string | null>(null);
  const genuiHtml = signal<string>("");
  let webRef: WebViewRef | undefined;
  let mergedSource: string | undefined;
  let probeDispatched = false;
  let probeSettled = false;

  const isOpenUi = () => (p.kind ?? "builtin") === "openui";
  const bundle = () => getBuiltinMiniApp(p.appId);
  const generation = () => `${p.appId}:${p.kind ?? "builtin"}:${p.sourceRevision ?? 0}:${p.reloadSerial ?? 0}:${localReload()}`;

  effect(() => {
    if (!isOpenUi() || genuiHtml()) return;
    void loadGenUiRuntimeHtml()
      .then(html => {
        genuiHtml.set(html);
      })
      .catch(err => {
        loadError.set(err instanceof Error && err.message ? err.message : "无法加载小应用运行时");
      });
  });

  const shellHtml = computed(() => {
    void generation();
    if (isOpenUi()) {
      return genuiHtml();
    }
    const app = bundle();
    if (!app) return "";
    const scheme = untracked(() => colorScheme());
    const insets = untracked(() => safeArea());
    return buildBuiltinMiniAppShellHtml(app.html, {
      locale: "zh-CN",
      scheme,
      safeTop: insets.top,
      safeBottom: insets.bottom,
    });
  });

  function postToRuntime(payload: unknown) {
    if (!webRef) return;
    try {
      webRef.postMessage(JSON.stringify(payload));
    } catch {
      // Ignore if webview is not yet mounted or was disposed.
    }
  }

  function pushTheme() {
    if (!webRef) return;
    const scheme = colorScheme();
    const insets = safeArea();
    if (isOpenUi()) {
      postToRuntime({ type: "theme", scheme });
      postToRuntime({
        type: "insets",
        top: insets.top + 52,
        left: insets.left,
        right: insets.right,
        bottom: insets.bottom,
      });
      return;
    }
    const css = buildMiniAppThemeCss(scheme, insets.top, insets.bottom);
    postToRuntime({ type: "openbitfun:theme", scheme, css });
  }

  effect(() => {
    void colorScheme();
    void safeArea();
    pushTheme();
  });

  function sendBuiltinReply(reply: MiniAppBridgeReply) {
    postToRuntime(reply);
  }

  async function handleBuiltinMessage(raw: string) {
    const req = validateBuiltinBridgeRequest(p.appId, raw, { dryRun: p.dryRun });
    if (!req.ok) {
      if (req.id) {
        sendBuiltinReply({ jsonrpc: "2.0", id: req.id, error: { message: req.message } });
      }
      return;
    }
    try {
      if (req.method === "storage.get") {
        const value = await builtinMiniAppKvGet(p.appId, req.key);
        sendBuiltinReply({ jsonrpc: "2.0", id: req.id, result: value });
        return;
      }
      if (req.method === "storage.set") {
        await builtinMiniAppKvSet(p.appId, req.key, req.valueJson);
        sendBuiltinReply({ jsonrpc: "2.0", id: req.id, result: null });
        return;
      }
      if (req.method === "clipboard.writeText") {
        await Clipboard.writeText(req.text);
        sendBuiltinReply({ jsonrpc: "2.0", id: req.id, result: null });
      }
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : "操作失败";
      sendBuiltinReply({ jsonrpc: "2.0", id: req.id, error: { message } });
    }
  }

  function parsedInitialState(): Record<string, unknown> {
    if (!p.stateJson) return {};
    try {
      const parsed = JSON.parse(p.stateJson);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  function sendOpenUiInit() {
    mergedSource = undefined;
    probeDispatched = false;
    probeSettled = false;
    const scheme = untracked(() => colorScheme());
    const insets = untracked(() => safeArea());
    const caps = getMiniAppCapabilities(platform.name);
    postToRuntime({
      type: "init",
      manifest: GENUI_RUNTIME_MANIFEST,
      identity: {
        appId: p.appId,
        title: p.title ?? p.appId,
        template: GENUI_RUNTIME_MANIFEST.template,
        libraryId: GENUI_RUNTIME_MANIFEST.libraryId,
        libraryRevision: GENUI_RUNTIME_MANIFEST.libraryRevision,
        designSpec: GENUI_RUNTIME_MANIFEST.designSpec,
        sourceFormat: "openui-lang",
      },
      mode: p.dryRun ? "checker" : "live",
      source: p.source ?? "",
      base: p.baseSource || undefined,
      streaming: false,
      sourceRevision: p.sourceRevision ?? 1,
      stateRevision: p.stateRevision ?? 0,
      state: parsedInitialState(),
      scheme,
      locale: "zh-CN",
      imageSearchAvailable: !p.dryRun && caps.imageSearch,
    });
    postToRuntime({
      type: "insets",
      top: insets.top + 52,
      left: insets.left,
      right: insets.right,
      bottom: insets.bottom,
    });
    if (p.dryRun && p.baseSource) {
      postToRuntime({
        type: "merge",
        requestId: "merge-1",
        base: p.baseSource,
        patch: p.source ?? "",
      });
    }
  }

  async function handleOpenUiMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof msg.type === "string" ? msg.type : "";
    if (type === "boot") {
      sendOpenUiInit();
      return;
    }
    if (type === "merge_result") {
      if (typeof msg.error === "string" && msg.error.trim()) {
        if (p.dryRun && !probeSettled) {
          probeSettled = true;
          p.onProbeComplete?.({
            checks: [{ name: "actual-render", result: "failed", detail: msg.error.trim() }],
          });
        }
        return;
      }
      if (typeof msg.source === "string" && msg.source.trim()) {
        mergedSource = msg.source;
      }
      return;
    }
    if (type === "ready") {
      if (msg.contractOk === false) {
        const reason = typeof msg.reason === "string" ? msg.reason : "运行时合约不匹配";
        if (p.dryRun && !probeSettled) {
          probeSettled = true;
          p.onProbeComplete?.({
            checks: [{ name: "actual-render", result: "failed", detail: reason }],
            mergedSource,
          });
        } else {
          loadError.set(reason);
        }
        return;
      }
      if (p.dryRun && !probeDispatched) {
        probeDispatched = true;
        postToRuntime({ type: "probe", requestId: "probe-1" });
      } else if (!p.dryRun) {
        void listMiniAppCalendarReceiptsNative(p.appId)
          .then(receipts => {
            postToRuntime({
              type: "calendar_receipts",
              appId: p.appId,
              sourceRevision: p.sourceRevision ?? 1,
              params: receipts,
            });
          })
          .catch(() => {});
      }
      return;
    }
    if (type === "probe_result" && p.dryRun && !probeSettled) {
      probeSettled = true;
      const report = msg.report as LocalProbeReportInput | undefined;
      if (!report) {
        p.onProbeComplete?.({
          checks: [{ name: "actual-render", result: "unverified", detail: "探针报告缺失" }],
          mergedSource,
        });
        return;
      }
      p.onProbeComplete?.({
        checks: buildProbeChecksFromReport(report),
        mergedSource: mergedSource ?? (p.baseSource ? undefined : p.source),
      });
      return;
    }
    if (type === "error") {
      const detail = typeof msg.message === "string" ? msg.message : "小应用运行异常";
      if (p.dryRun && !probeSettled) {
        probeSettled = true;
        p.onProbeComplete?.({
          checks: [{ name: "actual-render", result: "failed", detail }],
          mergedSource,
        });
      } else {
        loadError.set(detail);
      }
      return;
    }
    if (type === "preview_ready" || type === "query") {
      return;
    }

    const validated = validateGenUiRuntimeAction(p.appId, msg, { dryRun: p.dryRun });
    if (!validated.ok) return;
    if (validated.kind === "state") {
      await saveMiniAppState(p.appId, validated.sourceRevision, validated.baseStateRevision, validated.stateJson).catch(() => {});
      return;
    }
    if (validated.kind === "haptic") {
      if (validated.hapticKind === "success") hapticSuccess();
      else if (validated.hapticKind === "impact") hapticImpact();
      else hapticSelection();
      return;
    }
    if (validated.kind === "image_search") {
      void searchMiniAppImagesNative(validated.query)
        .then(images => {
          postToRuntime({
            type: "image_search_result",
            appId: p.appId,
            requestId: validated.requestId,
            images,
          });
        })
        .catch(() => {
          postToRuntime({
            type: "image_search_result",
            appId: p.appId,
            requestId: validated.requestId,
            images: [],
          });
        });
      return;
    }
    if (validated.kind === "orientation") {
      setMiniAppOrientation(validated.orientation);
      return;
    }
    if (validated.kind === "calendar") {
      const reply = (ok: boolean) => {
        if (!validated.requestId) return;
        postToRuntime({
          type: "calendar_result",
          appId: p.appId,
          sourceRevision: validated.sourceRevision,
          requestId: validated.requestId,
          ok,
        });
      };
      if (p.onCalendarRequest) {
        p.onCalendarRequest({
          appId: p.appId,
          action: validated.action,
          requestId: validated.requestId,
          sourceRevision: validated.sourceRevision,
          params: validated.params,
          message: validated.message,
          reply,
        });
      } else {
        reply(false);
      }
      return;
    }
    if (validated.kind === "continue_conversation") {
      const targetConv = p.conversationId || "primary";
      openChat(targetConv);
      void sendToBifang(targetConv, validated.message);
    }
  }

  return <View class="flex-1 bg-background">
    {() => {
      const err = loadError();
      if (err) {
        return <View class="flex-1 bg-background items-center justify-center px-6 gap-4">
          <View class="h-12 w-12 rounded-2xl bg-obf-warning items-center justify-center">
            <ControlIcon name="alert" size={22} tone="warning"/>
          </View>
          <View class="items-center gap-1.5">
            <Copy bold size={16}>小应用暂时无法加载</Copy>
            <Copy size={13} muted class="text-center">{err}</Copy>
          </View>
          <Button testID="miniapp-webview-retry"
            onPress={() => {
              loadError.set(null);
              localReload.set(localReload() + 1);
            }}
            class="min-h-11 rounded-full bg-primary px-6 justify-center active:opacity-80">
            <Copy size={14} bold class="text-primary-foreground">重新加载</Copy>
          </Button>
        </View>;
      }
      const html = shellHtml();
      if (!html) {
        return <View class="flex-1 bg-background items-center justify-center">
          <Copy size={13} muted>正在准备小应用…</Copy>
        </View>;
      }
      return <WebView
        testID="miniapp-webview"
        ref={node => { webRef = node; }}
        html={html}
        allowNavigation={[]}
        incognito={true}
        scrollable={isOpenUi()}
        class="flex-1 bg-background"
        onLoad={() => {
          loadError.set(null);
          pushTheme();
        }}
        onError={e => {
          const detail = e.message || "网页运行视图异常";
          if (p.dryRun && !probeSettled) {
            probeSettled = true;
            p.onProbeComplete?.({
              checks: [{ name: "actual-render", result: "unverified", detail }],
              mergedSource,
            });
          } else {
            loadError.set(detail);
          }
        }}
        onMessage={e => {
          if (isOpenUi()) void handleOpenUiMessage(e.data);
          else void handleBuiltinMessage(e.data);
        }}
      />;
    }}
  </View>;
}
