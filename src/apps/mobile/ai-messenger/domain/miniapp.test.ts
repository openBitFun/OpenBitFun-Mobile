import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_MINIAPPS } from "./builtin-miniapps.generated.ts";
import {
  buildBuiltinMiniAppShellHtml,
  buildMiniAppThemeCss,
  buildProbeChecksFromReport,
  chunkIntoPairs,
  computeDeckCardLayout,
  computeMiniAppNowDigest,
  deckCardTransform,
  defaultCapabilityManifest,
  formatCalendarActionSummary,
  formatMiniAppLastUsed,
  getBuiltinMiniApp,
  listMiniAppCatalog,
  MAX_MINIAPP_KV_BYTES,
  miniAppDeepLinkUrl,
  resolveDeckFocusIndex,
  validateBuiltinBridgeRequest,
  validateGenUiRuntimeAction,
} from "./miniapp.ts";

test("BUILTIN_MINIAPPS includes all three built-in bundles", () => {
  const gomoku = getBuiltinMiniApp("builtin-gomoku");
  assert.ok(gomoku, "expected builtin-gomoku bundle");
  assert.equal(gomoku.kind, "builtin");
  assert.ok(gomoku.html.includes("window.app"), "expected window.app shim in bundle");
  assert.deepEqual(gomoku.allowedStorageKeys, ["stats"]);

  const regex = getBuiltinMiniApp("builtin-regex-playground");
  assert.ok(regex, "expected builtin-regex-playground bundle");
  assert.deepEqual(regex.allowedStorageKeys, ["regex-state"]);

  const divination = getBuiltinMiniApp("builtin-daily-divination");
  assert.ok(divination, "expected builtin-daily-divination bundle");
  assert.deepEqual(divination.allowedStorageKeys, ["lastReading"]);

  assert.equal(BUILTIN_MINIAPPS.length, 3);
});

test("validateBuiltinBridgeRequest enforces allowlist, size limit, and dryRun", () => {
  const validGet = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ jsonrpc: "2.0", id: "1", method: "storage.get", params: { key: "stats" } }),
  );
  assert.deepEqual(validGet, { ok: true, id: "1", method: "storage.get", key: "stats" });

  const validSet = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ jsonrpc: "2.0", id: "2", method: "storage.set", params: { key: "stats", value: { black: 1 } } }),
  );
  assert.equal(validSet.ok, true);

  const regexSet = validateBuiltinBridgeRequest(
    "builtin-regex-playground",
    JSON.stringify({ jsonrpc: "2.0", id: "2b", method: "storage.set", params: { key: "regex-state", value: { pattern: "\\d+" } } }),
  );
  assert.equal(regexSet.ok, true);

  const divinationGet = validateBuiltinBridgeRequest(
    "builtin-daily-divination",
    JSON.stringify({ jsonrpc: "2.0", id: "2c", method: "storage.get", params: { key: "lastReading" } }),
  );
  assert.equal(divinationGet.ok, true);

  const crossAppKey = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "2d", method: "storage.get", params: { key: "lastReading" } }),
  );
  assert.equal(crossAppKey.ok, false);

  const badKey = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "3", method: "storage.get", params: { key: "secret" } }),
  );
  assert.equal(badKey.ok, false);

  const badMethod = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "4", method: "fs.read", params: { path: "/etc/passwd" } }),
  );
  assert.equal(badMethod.ok, false);

  const unknownApp = validateBuiltinBridgeRequest(
    "builtin-unknown",
    JSON.stringify({ id: "5", method: "storage.get", params: { key: "stats" } }),
  );
  assert.equal(unknownApp.ok, false);

  const oversized = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "6", method: "storage.set", params: { key: "stats", value: "x".repeat(MAX_MINIAPP_KV_BYTES + 1) } }),
  );
  assert.equal(oversized.ok, false);

  const dryRunWrite = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "7", method: "storage.set", params: { key: "stats", value: { black: 2 } } }),
    { dryRun: true },
  );
  assert.equal(dryRunWrite.ok, false);

  const dryRunClipboard = validateBuiltinBridgeRequest(
    "builtin-gomoku",
    JSON.stringify({ id: "8", method: "clipboard.writeText", params: { text: "hello" } }),
    { dryRun: true },
  );
  assert.equal(dryRunClipboard.ok, false);
});

test("buildBuiltinMiniAppShellHtml wraps inner HTML with strict CSP and theme vars", () => {
  const gomoku = getBuiltinMiniApp("builtin-gomoku")!;
  const css = buildMiniAppThemeCss("dark", 47, 34);
  assert.ok(css.includes("--openbitfun-safe-top: 47px;"));
  assert.ok(css.includes("--openbitfun-safe-bottom: 34px;"));

  const shell = buildBuiltinMiniAppShellHtml(gomoku.html, {
    locale: "zh-CN",
    scheme: "dark",
    safeTop: 47,
    safeBottom: 34,
  });
  assert.ok(shell.includes("connect-src 'none'"));
  assert.ok(shell.includes('<iframe sandbox="allow-scripts" title="MiniApp"></iframe>'));
  assert.ok(shell.includes("frame.srcdoc ="));
  assert.ok(!shell.includes("URL.createObjectURL"));
  assert.ok(shell.includes("window.nsh.postMessage"));
  assert.ok(shell.includes("window.__miniappLocale"));
});

test("listMiniAppCatalog merges pin, privacy cover, and messageId into catalog", () => {
  const catalog = listMiniAppCatalog([
    {
      id: "builtin-gomoku",
      kind: "builtin",
      title: "五子棋",
      description: "",
      source: "",
      sourceRevision: 1,
      stateJson: "{}",
      stateRevision: 0,
      saved: true,
      savedOrder: 1,
      pinnedToNow: true,
      hideCoverPreview: true,
      createdAt: 100,
      updatedAt: 200,
      lastOpenedAt: 300,
    },
    {
      id: "miniapp-coffee",
      kind: "openui",
      title: "咖啡记录",
      description: "每日咖啡因",
      source: "root = Page([])",
      sourceRevision: 2,
      stateJson: "{}",
      stateRevision: 0,
      saved: true,
      savedOrder: 5,
      pinnedToNow: false,
      hideCoverPreview: true,
      conversationId: "topic-health",
      createdAt: 150,
      updatedAt: 250,
    },
  ]);
  assert.equal(catalog.length, 4);
  const gomoku = catalog.find(item => item.id === "builtin-gomoku");
  assert.ok(gomoku);
  assert.equal(gomoku.pinnedToNow, true);
  assert.equal(gomoku.hideCoverPreview, true);
  assert.equal(gomoku.lastOpenedAt, 300);

  const coffee = catalog.find(item => item.id === "miniapp-coffee");
  assert.ok(coffee);
  assert.equal(coffee.hideCoverPreview, true);
  assert.equal(coffee.messageId, "msg-miniapp-miniapp-coffee");
});

test("chunkIntoPairs and formatMiniAppLastUsed format grid rows and dates cleanly", () => {
  assert.deepEqual(chunkIntoPairs([1, 2, 3]), [[1, 2], [3, null]]);
  assert.deepEqual(chunkIntoPairs([]), []);
  const noon = new Date(2026, 5, 10, 14, 0, 0).getTime();
  assert.equal(formatMiniAppLastUsed(undefined, noon), "");
  assert.equal(formatMiniAppLastUsed(noon - 60_000, noon), "今天使用过");
  assert.equal(formatMiniAppLastUsed(noon - 25 * 3600_000, noon), "昨天使用过");
  assert.equal(formatMiniAppLastUsed(noon - 4 * 86_400_000, noon), "4 天前使用");
});

test("defaultCapabilityManifest reflects honest platform support", () => {
  const ios = defaultCapabilityManifest("ios");
  assert.equal(ios.calendarRead, true);
  assert.equal(ios.calendarCreate, true);
  assert.equal(ios.calendarMutate, true);
  assert.equal(ios.imageSearch, true);
  assert.equal(ios.orientationLock, true);
  assert.equal(ios.gestureCamera, false);
  const harmony = defaultCapabilityManifest("harmonyos");
  assert.equal(harmony.haptics, true);
  assert.equal(harmony.orientationLock, true);
  assert.equal(harmony.calendarRead, false);
  const web = defaultCapabilityManifest("web");
  assert.equal(web.sqlite, false);
  assert.equal(web.imageSearch, false);
  assert.equal(web.desktopShortcut, "none");
});

test("computeMiniAppNowDigest enforces privacy flags and formats local metrics safely", () => {
  assert.equal(
    computeMiniAppNowDigest({
      pinnedToNow: true,
      shareNowDigest: false,
      hideCoverPreview: false,
      stateJson: JSON.stringify({ today: 1200, goal: 2000, secretMemo: "保密" }),
    }),
    null,
  );
  assert.equal(
    computeMiniAppNowDigest({
      pinnedToNow: true,
      shareNowDigest: true,
      hideCoverPreview: true,
      stateJson: JSON.stringify({ today: 1200, goal: 2000 }),
    }),
    null,
  );
  assert.equal(
    computeMiniAppNowDigest({
      pinnedToNow: true,
      shareNowDigest: true,
      hideCoverPreview: false,
      stateJson: JSON.stringify({ today: 1200, goal: 2000, secretMemo: "私密日记" }),
    }),
    "进度 1200/2000（60%）",
  );
  assert.equal(
    computeMiniAppNowDigest({
      pinnedToNow: true,
      shareNowDigest: true,
      hideCoverPreview: false,
      stateJson: JSON.stringify({ tasks: [{ title: "订机票", done: true }, { title: "订酒店", done: false }] }),
    }),
    "已完成 1/2 项",
  );
});

test("validateGenUiRuntimeAction enforces dryRun and payload limits", () => {
  const dry = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "state", appId: "miniapp-1", sourceRevision: 1, baseStateRevision: 0, state: { cups: 1 } },
    { dryRun: true },
  );
  assert.equal(dry.ok, false);

  const liveState = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "state", appId: "miniapp-1", sourceRevision: 1, baseStateRevision: 0, state: { cups: 2 } },
    { dryRun: false },
  );
  assert.equal(liveState.ok, true);

  const mismatch = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "haptic", appId: "miniapp-other", kind: "selection" },
    { dryRun: false },
  );
  assert.equal(mismatch.ok, false);

  const turn = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "action", appId: "miniapp-1", action: "continue_conversation", message: "帮我总结本周记录" },
  );
  assert.deepEqual(turn, { ok: true, kind: "continue_conversation", message: "帮我总结本周记录" });

  const img = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "image_search", appId: "miniapp-1", requestId: "img-1", query: "latte" },
  );
  assert.deepEqual(img, { ok: true, kind: "image_search", requestId: "img-1", query: "latte" });

  const orient = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "orientation", appId: "miniapp-1", orientation: "landscape" },
  );
  assert.deepEqual(orient, { ok: true, kind: "orientation", orientation: "landscape" });

  const cal = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "action", appId: "miniapp-1", action: "CreateCalendarEvent", requestId: "cal-1", sourceRevision: 2, params: { title: "装修比价" } },
  );
  assert.equal(cal.ok, true);
  if (cal.ok && cal.kind === "calendar") {
    assert.equal(cal.action, "CreateCalendarEvent");
    assert.equal(cal.requestId, "cal-1");
  }

  const calDry = validateGenUiRuntimeAction(
    "miniapp-1",
    { type: "action", appId: "miniapp-1", action: "CreateCalendarEvent", requestId: "cal-1", params: {} },
    { dryRun: true },
  );
  assert.equal(calDry.ok, false);

  const calSummary = formatCalendarActionSummary("CreateCalendarEvent", {
    title: "验收水电",
    startTime: "2026-12-20T09:30:00+08:00",
    location: "新家",
  });
  assert.equal(calSummary.title, "验收水电");
  assert.equal(calSummary.locationLabel, "新家");
  assert.equal(miniAppDeepLinkUrl("miniapp-1"), "openbitfun://miniapp/miniapp-1");
});

test("buildProbeChecksFromReport detects render, overflow, and host duplication failures", () => {
  const passed = buildProbeChecksFromReport({
    requestId: "p1",
    appId: "miniapp-1",
    sourceRevision: 1,
    viewport: { width: 390, height: 844, devicePixelRatio: 3 },
    contentBounds: { left: 0, right: 390, top: 0, bottom: 520 },
    scrollWidth: 390,
    visibleElements: 12,
    componentCount: 8,
    renderErrors: [],
    unsupportedComponents: [],
    hostPartsInDocument: 0,
    contractOk: true,
  });
  assert.ok(passed.every(c => c.result === "passed"));

  const failed = buildProbeChecksFromReport({
    requestId: "p2",
    appId: "miniapp-1",
    sourceRevision: 1,
    viewport: { width: 390, height: 844, devicePixelRatio: 3 },
    contentBounds: { left: 0, right: 460, top: 0, bottom: 520 },
    scrollWidth: 460,
    visibleElements: 0,
    componentCount: 2,
    renderErrors: ["Unknown component Foo"],
    unsupportedComponents: ["Foo"],
    hostPartsInDocument: 1,
    contractOk: false,
    widestElement: "div.wide-table",
  });
  assert.equal(failed.find(c => c.name === "actual-render")?.result, "failed");
  assert.equal(failed.find(c => c.name === "no-horizontal-overflow")?.result, "failed");
  assert.equal(failed.find(c => c.name === "host-shell-duplication")?.result, "failed");
});

test("resolveDeckFocusIndex centers 3+ cards by default and honors valid focus ids", () => {
  const one = [{ id: "a" }];
  const two = [{ id: "a" }, { id: "b" }];
  const three = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(resolveDeckFocusIndex([], null), 0);
  assert.equal(resolveDeckFocusIndex(one, null), 0);
  assert.equal(resolveDeckFocusIndex(two, null), 0);
  assert.equal(resolveDeckFocusIndex(three, null), 1);
  assert.equal(resolveDeckFocusIndex(three, "c"), 2);
  assert.equal(resolveDeckFocusIndex(three, "missing"), 1);
});

test("computeDeckCardLayout fans side cards symmetrically with proper z-order and opacity", () => {
  const center = computeDeckCardLayout(0, 390);
  const left1 = computeDeckCardLayout(-1, 390);
  const right1 = computeDeckCardLayout(1, 390);
  const left2 = computeDeckCardLayout(-2, 390);
  const far = computeDeckCardLayout(3, 390);

  assert.equal(center.translateX, 0);
  assert.equal(center.scale, 1);
  assert.equal(center.rotateDeg, 0);
  assert.ok(center.zIndex > left1.zIndex && left1.zIndex > left2.zIndex && left2.zIndex > far.zIndex);

  assert.equal(left1.translateX, -right1.translateX);
  assert.equal(left1.rotateDeg, -right1.rotateDeg);
  assert.ok(left1.rotateDeg < 0 && right1.rotateDeg > 0);
  assert.ok(left1.translateY > center.translateY && left2.translateY > left1.translateY);
  assert.equal(far.visible, false);
  assert.equal(far.interactive, false);
  assert.equal(far.opacity, 0);

  assert.equal(
    deckCardTransform(center),
    "translateX(0px) translateY(0px) scale(1) rotate(0deg)",
  );
});
