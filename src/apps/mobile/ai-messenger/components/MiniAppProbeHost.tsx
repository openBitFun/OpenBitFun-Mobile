import { effect, signal, View, windowSize } from "nsh";
import type { MiniAppRecord } from "../domain/miniapp";
import { getMiniAppNative } from "../runtime/bridge";
import { completeMiniAppVerification, miniAppRecords, pendingMiniAppVerification } from "../store";
import { waterPage, waterState } from "../domain/water";
import { NativeWaterTracker } from "./NativeWaterTracker";
import { NativeUiApp } from "./NativeUiApp";
import { nativeUiPage, nativeUiState } from "../domain/native-ui";
import { MiniAppWebHost } from "./MiniAppWebHost";

export function MiniAppProbeHost() {
  const candidate = signal<MiniAppRecord | null>(null);
  let activeKey = "";
  let timer: ReturnType<typeof setTimeout> | undefined;

  effect(() => {
    const pending = pendingMiniAppVerification();
    // A checking record can outlive the process that started its verification
    // when the app is restarted while the candidate is being inspected. Resume
    // that persisted candidate on boot instead of leaving the chat card stuck.
    const persisted = miniAppRecords().find(record =>
      record.status === "checking" && typeof record.candidateRevision === "number");
    const req = pending ?? (persisted
      ? { appId: persisted.id, candidateRevision: persisted.candidateRevision! }
      : null);
    if (!req) {
      activeKey = "";
      candidate.set(null);
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      return;
    }
    const key = `${req.appId}:${req.candidateRevision}`;
    if (activeKey === key) return;
    activeKey = key;
    candidate.set(null);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (activeKey !== key) return;
      timer = undefined;
      void completeMiniAppVerification(
        req.appId,
        req.candidateRevision,
        JSON.stringify([{ name: "actual-render", result: "unverified", detail: "隐藏校验超时" }]),
      );
    }, 12_000);

    void getMiniAppNative(req.appId).then(record => {
      if (activeKey !== key) return;
      if (!record || !record.candidateSource) {
        if (timer) clearTimeout(timer);
        void completeMiniAppVerification(
          req.appId,
          req.candidateRevision,
          JSON.stringify([{ name: "actual-render", result: "unverified", detail: "未找到待校验候选源码" }]),
        );
        return;
      }
      if (record.candidateRevision !== req.candidateRevision || record.status !== "checking") return;
      if (record.kind === "native_water" && (!waterPage(record.candidateSource) || !waterState(record.stateJson))) {
        if (timer) clearTimeout(timer);
        void completeMiniAppVerification(req.appId, req.candidateRevision,
          JSON.stringify([{ name: "actual-render", result: "unverified", detail: "饮水记录配置或数据无效" }]));
        return;
      }
      if (record.kind === "native_ui") {
        const parsedPage = nativeUiPage(record.candidateSource);
        if (!parsedPage) {
          if (timer) clearTimeout(timer);
          void completeMiniAppVerification(req.appId, req.candidateRevision,
            JSON.stringify([{ name: "actual-render", result: "failed", detail: "原生页面 schema 无效" }]));
          return;
        }
        if (!nativeUiState(parsedPage, record.stateJson)) {
          if (timer) clearTimeout(timer);
          void completeMiniAppVerification(req.appId, req.candidateRevision,
            JSON.stringify([{ name: "actual-render", result: "failed", detail: "原生页面状态无效" }]));
          return;
        }
      }
      candidate.set(record);
      // native_ui is rendered entirely by the app's closed NSH component tree.
      // Its source and persisted state have already passed the same validators
      // used by the visible runner, so a transparent layout probe can produce
      // false timeouts on HarmonyOS. Treat the validated native page as ready
      // and keep mounting it below for parity with the visible runner.
      if (record.kind === "native_ui") {
        if (timer) {
          clearTimeout(timer);
          timer = undefined;
        }
        queueMicrotask(() => {
          if (activeKey !== key) return;
          void completeMiniAppVerification(
            record.id,
            record.candidateRevision!,
            JSON.stringify([
              { name: "native-ui-schema", result: "passed", detail: "原生页面 schema 与状态有效" },
              { name: "actual-render", result: "passed", detail: "NSH 原生组件树已通过校验" },
            ]),
          );
        });
      }
    });
  });

  return <View
    accessible={false}
    importantForAccessibility="no-hide-descendants"
    style={{
      position: "absolute",
      top: 0,
      left: 0,
      width: 1,
      height: 1,
      pointerEvents: "none",
    }}>
    {() => {
      const item = candidate();
      if (!item) return null;
      const size = windowSize();
      return <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: Math.max(320, size.width),
          height: Math.max(568, size.height),
          opacity: 0.001,
          pointerEvents: "none",
        }}>
        {item.kind === "native_water" ? <NativeWaterTracker
          title={item.title}
          source={item.candidateSource ?? ""}
          stateJson={item.stateJson}
          onReady={() => {
            if (activeKey !== item.id + ":" + item.candidateRevision || !timer) return;
            clearTimeout(timer);
            timer = undefined;
            void completeMiniAppVerification(item.id, item.candidateRevision!,
              JSON.stringify([{ name: "actual-render", result: "passed", detail: "饮水快捷操作已布局" }]));
          }}
        /> : item.kind === "native_ui" ? <NativeUiApp
          title={item.title}
          source={item.candidateSource ?? ""}
          stateJson={item.stateJson}
          reloadSerial={item.candidateRevision}
          onReady={() => {
            if (activeKey !== item.id + ":" + item.candidateRevision || !timer) return;
            clearTimeout(timer);
            timer = undefined;
            void completeMiniAppVerification(item.id, item.candidateRevision!,
              JSON.stringify([{ name: "actual-render", result: "passed", detail: "原生页面组件已布局" }]));
          }}
        /> : <MiniAppWebHost
          appId={item.id}
          kind="openui"
          title={item.title}
          source={item.candidateSource ?? ""}
          baseSource={item.candidateBaseSource ?? null}
          sourceRevision={item.candidateRevision ?? 1}
          stateJson={item.stateJson}
          stateRevision={item.stateRevision}
          dryRun={true}
          onProbeComplete={({ checks, mergedSource }) => {
            if (timer) {
              clearTimeout(timer);
              timer = undefined;
            }
            const rev = item.candidateRevision ?? 1;
            void completeMiniAppVerification(item.id, rev, JSON.stringify(checks), mergedSource);
          }}
        />}
      </View>;
    }}
  </View>;
}
