#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createCleanState } from "../src/apps/mobile/ai-messenger/domain/model.ts";
import { defaultWardrobe } from "../src/apps/mobile/ai-messenger/domain/appearance.ts";
import {
  createDefaultWorldState,
  projectWorldSnapshot,
  setScenePreset,
  setTimeOverride,
} from "../src/apps/mobile/ai-messenger/domain/world.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const STATIC_DIR = path.join(REPO_ROOT, "src/apps/mobile/ai-messenger/world");
const OPENBITFUN_HOME = path.join(os.homedir(), ".openbitfun");
const PROJECTS_DIR = path.join(OPENBITFUN_HOME, "projects");
const RUNTIME_EVENTS_DIR = path.join(OPENBITFUN_HOME, "runtime-events");
const PORT = Number(process.env.PORT || 4174);
const HOST = "127.0.0.1";
const DEVICE_ID = "local-openbitfun-mac";
const DEVICE_NAME = "Mac · OpenBitFun";
const CACHE_TTL_MS = 1000;
const MAX_SESSIONS_RETURNED = 16;
const MAX_DIORAMA_SESSIONS = 5;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function normalizeStatus(raw) {
  switch (String(raw ?? "").trim().toLowerCase()) {
    case "running":
    case "streaming":
    case "active":
    case "in_progress":
      return "running";
    case "awaiting_approval":
    case "waiting_approval":
    case "needs_approval":
    case "waiting_input":
    case "pending_permission":
      return "awaiting_approval";
    case "completed":
    case "done":
    case "succeeded":
      return "completed";
    case "failed":
    case "error":
    case "errored":
    case "cancelled":
    case "canceled":
    case "interrupted":
      return "failed";
    case "offline":
      return "offline";
    default:
      return "idle";
  }
}

function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 10_000_000_000 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) {
        return n < 10_000_000_000 ? n * 1000 : n;
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function workspaceBasename(workspacePath) {
  if (typeof workspacePath !== "string" || !workspacePath.trim()) return "工作区";
  const parts = workspacePath.trim().replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || "工作区";
}

function isTempWorkspace(workspacePath) {
  if (typeof workspacePath !== "string") return false;
  return (
    workspacePath.startsWith("/tmp/") ||
    workspacePath.startsWith("/private/tmp/") ||
    workspacePath.includes("/var/folders/") ||
    workspacePath.includes("/.tmp")
  );
}

function formatRelativeLabel(timestampMs, now) {
  if (!timestampMs) return "本地记录";
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000));
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} 天前`;
}

function shortClip(text, maxChars = 96) {
  const cleaned = String(text ?? "").replace(/\s+/g, " ").trim();
  return cleaned.length <= maxChars ? cleaned : `${cleaned.slice(0, maxChars)}…`;
}

function detectOpenBitFunRunning() {
  try {
    execFileSync("pgrep", ["-x", "OpenBitFun"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Strictly read-only scan of ~/.openbitfun/runtime-events/*.jsonl.
 * Extracts live turn status, tool confirmation signals, and subagent links
 * without reading any credential, key, or account file.
 */
function scanRuntimeEvents(now) {
  const bySession = new Map();
  if (!fs.existsSync(RUNTIME_EVENTS_DIR)) return bySession;

  let files = [];
  try {
    files = fs
      .readdirSync(RUNTIME_EVENTS_DIR)
      .filter(name => name.endsWith(".jsonl"))
      .map(name => {
        const full = path.join(RUNTIME_EVENTS_DIR, name);
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(full).mtimeMs;
        } catch {}
        return { name, full, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, 24);
  } catch {
    return bySession;
  }

  for (const file of files) {
    let raw = "";
    try {
      raw = fs.readFileSync(file.full, "utf8");
    } catch {
      continue;
    }
    const lines = raw.trim().split("\n").slice(-160);
    const defaultSessionId = file.name.replace(/\.jsonl$/, "");
    for (const line of lines) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      const ev = record?.event && typeof record.event === "object" ? record.event : record;
      const type = String(ev?.type ?? ev?.event ?? ev?.kind ?? "");
      const payload = ev?.payload && typeof ev.payload === "object" ? ev.payload : ev;
      const sessionId =
        (typeof payload?.sessionId === "string" && payload.sessionId) ||
        (typeof payload?.session_id === "string" && payload.session_id) ||
        (typeof record?.streamId === "string" && record.streamId) ||
        defaultSessionId;
      if (!sessionId) continue;

      const info = bySession.get(sessionId) ?? {
        lastEventAt: file.mtimeMs || undefined,
      };
      if (file.mtimeMs && (!info.lastEventAt || file.mtimeMs > info.lastEventAt)) {
        info.lastEventAt = file.mtimeMs;
      }

      if (type === "SubagentSessionLinked") {
        const parentId = payload?.parentSessionId ?? payload?.parent_session_id;
        const childId = payload?.childSessionId ?? payload?.child_session_id ?? sessionId;
        const rel = payload?.relationshipKind ?? payload?.relationship_kind ?? "subagent";
        if (typeof parentId === "string" && typeof childId === "string") {
          const childInfo = bySession.get(childId) ?? {};
          childInfo.parentSessionId = parentId;
          childInfo.relationshipKind = String(rel);
          bySession.set(childId, childInfo);
        }
      } else if (type === "DialogTurnStarted" || type === "ModelRoundStarted" || type === "TurnStarted") {
        info.liveStatus = now - (file.mtimeMs || 0) < 5 * 60 * 1000 ? "running" : undefined;
      } else if (type === "ToolConfirmationRequired" || type === "PermissionRequest") {
        info.liveStatus = now - (file.mtimeMs || 0) < 10 * 60 * 1000 ? "awaiting_approval" : undefined;
        const toolName = payload?.toolName ?? payload?.tool_name;
        if (typeof toolName === "string" && toolName.trim()) {
          info.liveHeadline = `等待确认：${toolName.trim()}`;
        }
      } else if (type === "DialogTurnInterrupted" || type === "TurnFailed") {
        info.liveStatus = "failed";
        if (typeof payload?.reason === "string" && payload.reason.trim()) {
          info.liveHeadline = shortClip(payload.reason, 80);
        }
      } else if (type === "ModelRoundCompleted" || type === "TurnCompleted") {
        info.liveStatus = "completed";
      }

      bySession.set(sessionId, info);
    }
  }
  return bySession;
}

/**
 * Strictly read-only scan of ~/.openbitfun/projects/<hash>/sessions/<id>/metadata.json.
 * Never reads account_session.enc, keys, tokens, or writes to ~/.openbitfun.
 */
function scanLocalSessions(now) {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  const runtimeBySession = scanRuntimeEvents(now);
  const collected = [];

  let projectDirs = [];
  try {
    projectDirs = fs.readdirSync(PROJECTS_DIR);
  } catch {
    return [];
  }

  for (const proj of projectDirs) {
    const sessionsDir = path.join(PROJECTS_DIR, proj, "sessions");
    if (!fs.existsSync(sessionsDir)) continue;
    let sessionIds = [];
    try {
      sessionIds = fs.readdirSync(sessionsDir);
    } catch {
      continue;
    }
    for (const sid of sessionIds) {
      const metaPath = path.join(sessionsDir, sid, "metadata.json");
      if (!fs.existsSync(metaPath)) continue;
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch {
        continue;
      }
      const id = String(meta?.sessionId ?? meta?.session_id ?? sid).trim();
      if (!id) continue;

      const rawStatus = String(meta?.status ?? meta?.state ?? "").trim().toLowerCase();
      if (rawStatus === "archived" || rawStatus === "deleted") continue;

      const workspacePath = String(meta?.projectWorkspacePath ?? meta?.workspacePath ?? "");
      const isTemp = isTempWorkspace(workspacePath);
      const lastTurnStatus = String(meta?.lastTurn?.status ?? meta?.last_turn?.status ?? "").trim();
      const unreadCompletion = String(meta?.unreadCompletion ?? meta?.unread_completion ?? "").trim().toLowerCase();
      const runtimeInfo = runtimeBySession.get(id);

      let status;
      if (meta?.has_pending_permission === true || meta?.awaitingApproval === true) {
        status = "awaiting_approval";
      } else if (runtimeInfo?.liveStatus === "awaiting_approval" || runtimeInfo?.liveStatus === "running") {
        status = runtimeInfo.liveStatus;
      } else if (!rawStatus || rawStatus === "active") {
        if (lastTurnStatus) {
          status = normalizeStatus(lastTurnStatus);
        } else if (unreadCompletion === "error" || unreadCompletion === "failed") {
          status = "failed";
        } else if (unreadCompletion === "completed" || unreadCompletion === "done") {
          status = "completed";
        } else if (runtimeInfo?.liveStatus) {
          status = runtimeInfo.liveStatus;
        } else {
          status = "idle";
        }
      } else {
        status = normalizeStatus(rawStatus);
      }

      const updatedAt =
        parseTimestampMs(meta?.lastActiveAt) ??
        parseTimestampMs(meta?.lastFinishedAt) ??
        parseTimestampMs(meta?.updatedAt) ??
        parseTimestampMs(meta?.createdAt) ??
        runtimeInfo?.lastEventAt;

      const title = shortClip(meta?.sessionName ?? meta?.title ?? "未命名会话", 40);
      const agentType =
        typeof meta?.agentType === "string" && meta.agentType.trim()
          ? meta.agentType.trim()
          : undefined;
      const modelName =
        typeof meta?.modelName === "string" && meta.modelName.trim() && meta.modelName !== "default"
          ? meta.modelName.trim()
          : undefined;
      const parentSessionId =
        (typeof meta?.parentSessionId === "string" && meta.parentSessionId.trim()) ||
        runtimeInfo?.parentSessionId ||
        undefined;
      const relationshipKind =
        (typeof meta?.relationshipKind === "string" && meta.relationshipKind.trim()) ||
        runtimeInfo?.relationshipKind ||
        undefined;

      const headline =
        runtimeInfo?.liveHeadline ??
        (status === "running"
          ? "正在执行会话任务…"
          : status === "awaiting_approval"
            ? "等待你确认工具调用"
            : status === "failed"
              ? "最近一轮执行异常"
              : status === "completed"
                ? "最近一轮已完成"
                : "空闲待命中");

      const workspaceName = workspaceBasename(workspacePath);
      const recentSteps = [];
      if (agentType) recentSteps.push(`Agent：${agentType}`);
      if (modelName) recentSteps.push(`模型：${modelName}`);
      if (typeof meta?.turnCount === "number") recentSteps.push(`轮次：${meta.turnCount} · 消息：${meta?.messageCount ?? 0}`);
      if (typeof meta?.toolCallCount === "number" && meta.toolCallCount > 0) recentSteps.push(`工具调用：${meta.toolCallCount}`);

      collected.push({
        isTemp,
        session: {
          id,
          deviceId: DEVICE_ID,
          workspaceName,
          title,
          status,
          headline,
          recentSteps,
          updatedLabel: formatRelativeLabel(updatedAt, now),
          ...(agentType ? { agentType } : {}),
          ...(modelName ? { modelName } : {}),
          ...(parentSessionId ? { parentSessionId } : {}),
          ...(relationshipKind ? { relationshipKind } : {}),
          ...(updatedAt ? { updatedAt } : {}),
        },
      });
    }
  }

  // Prefer real non-temp project sessions, sorted most recently active first.
  // Only boost failed sessions if the failure happened within the last 24h so
  // old interrupted chats don't bury today's active work.
  const RECENT_FAILURE_MS = 24 * 60 * 60 * 1000;
  collected.sort((a, b) => {
    if (a.isTemp !== b.isTemp) return a.isTemp ? 1 : -1;
    const statusBoost = s => {
      if (s.status === "awaiting_approval") return 4;
      if (s.status === "running") return 3;
      if (s.status === "failed" && s.updatedAt && now - s.updatedAt <= RECENT_FAILURE_MS) return 2;
      return 0;
    };
    const boostDiff = statusBoost(b.session) - statusBoost(a.session);
    if (boostDiff !== 0) return boostDiff;
    return (b.session.updatedAt ?? 0) - (a.session.updatedAt ?? 0);
  });

  return collected.slice(0, MAX_SESSIONS_RETURNED).map(item => item.session);
}

let cachedScan = { at: 0, running: false, sessions: [] };

function getCachedScan(now) {
  if (now - cachedScan.at < CACHE_TTL_MS && cachedScan.sessions.length >= 0 && cachedScan.at > 0) {
    return cachedScan;
  }
  cachedScan = {
    at: now,
    running: detectOpenBitFunRunning(),
    sessions: scanLocalSessions(now),
  };
  return cachedScan;
}

function applyScenario(baseSessions, scenario, preset, now) {
  const cloned = baseSessions.map(s => ({ ...s }));
  const world = setScenePreset(createDefaultWorldState(), preset);
  let effectiveNow = now;
  let effectiveWorld = world;

  if (scenario === "idle") {
    return { sessions: [], world: effectiveWorld, now: effectiveNow };
  }
  if (scenario === "busy" && cloned.length > 0) {
    // Showcase concurrent multi-agent states using the user's real session titles,
    // plus 2 active subagent floating fairies attached to their parent sessions.
    const parentA = cloned[0];
    const parentB = cloned[1] ?? cloned[0];
    const overlays = [
      { status: "running", headline: "正在分析仓库结构与依赖…" },
      { status: "awaiting_approval", headline: "等待确认：运行 cargo test --locked" },
      { status: "failed", headline: "最近一轮执行异常：测试断言失败" },
      { status: "completed", headline: "已完成架构图草稿整理", updatedAt: now - 45_000 },
    ];
    const mainCount = Math.min(cloned.length, overlays.length);
    const mains = cloned.slice(0, mainCount).map((session, i) => ({
      ...session,
      ...overlays[i],
      updatedAt: overlays[i].updatedAt ?? (now - i * 15_000),
    }));
    mains.push(
      {
        id: "sub-review-fairy",
        deviceId: DEVICE_ID,
        workspaceName: parentA.workspaceName,
        title: "CodeReview",
        status: "running",
        headline: "正在审阅 diff 与边界条件…",
        recentSteps: ["子任务：代码审阅"],
        updatedLabel: "刚刚",
        agentType: "claude",
        parentSessionId: parentA.id,
        relationshipKind: "subagent",
        updatedAt: now - 5_000,
      },
      {
        id: "sub-test-fairy",
        deviceId: DEVICE_ID,
        workspaceName: parentB.workspaceName,
        title: "TestRunner",
        status: "running",
        headline: "正在跑单元测试回归…",
        recentSteps: ["子任务：测试验证"],
        updatedLabel: "刚刚",
        agentType: "deepseek",
        parentSessionId: parentB.id,
        relationshipKind: "subagent",
        updatedAt: now - 4_000,
      },
    );
    return { sessions: mains, world: effectiveWorld, now: effectiveNow };
  } else if (scenario === "approval" && cloned.length > 0) {
    Object.assign(cloned[0], {
      status: "awaiting_approval",
      headline: "等待确认：应用改动前需要你的许可",
      updatedAt: now - 5_000,
    });
    return { sessions: [cloned[0]], world: effectiveWorld, now: effectiveNow };
  } else if (scenario === "night") {
    const nightDate = new Date(now);
    nightDate.setHours(23, 30, 0, 0);
    effectiveNow = nightDate.getTime();
    effectiveWorld = setTimeOverride(world, "night");
    if (cloned.length > 0) {
      const mains = cloned.slice(0, 3).map((s, i) => ({
        ...s,
        status: i === 0 ? "running" : i === 1 ? "awaiting_approval" : "completed",
        headline: i === 0 ? "深夜加班构建中…" : i === 1 ? "等待你确认发布" : "刚刚完成",
        updatedAt: effectiveNow - (i + 1) * 30_000,
      }));
      mains.push({
        id: "sub-night-fairy",
        deviceId: DEVICE_ID,
        workspaceName: mains[0].workspaceName,
        title: "NightAudit",
        status: "running",
        headline: "后台巡检日志中…",
        recentSteps: ["子任务：夜间巡检"],
        updatedLabel: "刚刚",
        agentType: "gemini",
        parentSessionId: mains[0].id,
        relationshipKind: "subagent",
        updatedAt: effectiveNow - 10_000,
      });
      return { sessions: mains, world: effectiveWorld, now: effectiveNow };
    }
  }

  return { sessions: cloned, world: effectiveWorld, now: effectiveNow };
}

// In-memory command state for interactive multi-agent dispatch preview.
// ~/.openbitfun remains strictly read-only.
let dispatchedSeq = 1;
const dispatchedSessions = [];
const spawnedFairies = [];
const sessionOverrides = new Map();

function mergeCommandState(sessions, now) {
  const merged = [...sessions, ...dispatchedSessions, ...spawnedFairies].map(s => {
    const ov = sessionOverrides.get(s.id);
    if (!ov) return s;
    return { ...s, ...ov, updatedAt: ov.updatedAt ?? now };
  });
  return merged.filter(s => !s.dismissed);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 64 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function buildPayload(scenarioRaw, presetRaw) {
  const allowed = new Set(["live", "idle", "busy", "approval", "night"]);
  const scenario = allowed.has(scenarioRaw) ? scenarioRaw : "live";
  const preset = presetRaw === "ai-office" ? "ai-office" : "cozy-cabin";
  const now = Date.now();
  const scan = getCachedScan(now);
  const { sessions: baseSessions, world, now: effectiveNow } = applyScenario(scan.sessions, scenario, preset, now);
  const sessions = scenario === "idle" ? [] : mergeCommandState(baseSessions, effectiveNow);

  const state = createCleanState();
  state.devices = [
    {
      id: DEVICE_ID,
      name: DEVICE_NAME,
      platform: "macOS",
      online: true,
      summary: scan.running ? "OpenBitFun Desktop 运行中" : "已读取本地 OpenBitFun 会话记录",
      awarenessEnabled: true,
      hostStreamSupported: true,
      compatible: true,
    },
  ];
  const dioramaSessions = sessions.slice(0, scenario === "busy" || scenario === "night" ? 12 : Math.max(MAX_DIORAMA_SESSIONS, 8));
  state.remoteSessions = dioramaSessions;
  state.runtime = {
    mobile: true,
    connected: true,
    connectedLabel: DEVICE_NAME,
  };

  const snapshot = projectWorldSnapshot({
    state,
    wardrobe: defaultWardrobe,
    modelReady: true,
    activeTurn: false,
    world,
    now: effectiveNow,
  });

  // Preserve preferredDeskSlot metadata on projected NPCs
  for (const agent of snapshot.agents) {
    const match = dioramaSessions.find(s => agent.sessionId === s.id || agent.id === `session:${s.id}`);
    if (match && typeof match.preferredDeskSlot === "number") {
      agent.preferredDeskSlot = match.preferredDeskSlot;
    }
  }

  return {
    source: "openbitfun-local",
    scenario,
    preset,
    openbitfunRunning: scan.running,
    sessionCount: scan.sessions.length + dispatchedSessions.length,
    displayedCount: snapshot.agents.length,
    rawSessions: dioramaSessions,
    snapshot,
  };
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === "/" ? "/preview.html" : reqPath;
  const resolved = path.resolve(STATIC_DIR, `.${path.normalize(cleanPath)}`);
  if (!resolved.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(resolved).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }
  if (url.pathname === "/api/openbitfun/snapshot") {
    try {
      const scenario = url.searchParams.get("scenario") || "live";
      const preset = url.searchParams.get("preset") || "cozy-cabin";
      sendJson(res, 200, buildPayload(scenario, preset));
    } catch (error) {
      sendJson(res, 500, { error: String(error?.message || error) });
    }
    return;
  }
  if (url.pathname === "/api/openbitfun/dispatch" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const now = Date.now();
      const allowedChars = new Set(["gpt", "deepseek", "claude", "gemini", "generic"]);
      const character = allowedChars.has(body.character) ? body.character : "claude";
      const title = String(body.title || body.prompt || "新指派任务").trim().slice(0, 36);
      const prompt = String(body.prompt || title).trim().slice(0, 120);
      const scenario = url.searchParams.get("scenario") || String(body.scenario || "busy");
      const preset = url.searchParams.get("preset") || String(body.preset || "ai-office");
      const sessionId = `cmd-${dispatchedSeq++}`;
      const session = {
        id: sessionId,
        deviceId: DEVICE_ID,
        workspaceName: "OpenBitFun-Mobile",
        title,
        status: "running",
        headline: `执行中：${prompt}`,
        recentSteps: [`指挥台指派：${prompt}`],
        updatedLabel: "刚刚",
        agentType: character,
        preferredDeskSlot: typeof body.deskSlot === "number" ? body.deskSlot : undefined,
        updatedAt: now,
      };
      dispatchedSessions.unshift(session);
      if (body.spawnSubagent) {
        spawnedFairies.push({
          id: `sub-${sessionId}-fairy`,
          deviceId: DEVICE_ID,
          workspaceName: session.workspaceName,
          title: "SubTask",
          status: "running",
          headline: `伴随协作：${title}`,
          recentSteps: ["子任务：并行协作"],
          updatedLabel: "刚刚",
          agentType: character,
          parentSessionId: sessionId,
          relationshipKind: "subagent",
          updatedAt: now,
        });
      }
      sendJson(res, 200, { ok: true, session, payload: buildPayload(scenario, preset) });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
    return;
  }
  if (url.pathname === "/api/openbitfun/session-action" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const rawId = String(body.sessionId || "").replace(/^session:/, "");
      const action = String(body.action || "");
      const scenario = url.searchParams.get("scenario") || String(body.scenario || "busy");
      const preset = url.searchParams.get("preset") || String(body.preset || "ai-office");
      const now = Date.now();
      if (!rawId) {
        sendJson(res, 400, { ok: false, error: "Missing sessionId" });
        return;
      }
      if (action === "request_approval") {
        sessionOverrides.set(rawId, {
          status: "awaiting_approval",
          headline: "已上楼至 2F 指挥台等待你确认",
          updatedAt: now,
        });
      } else if (action === "approve") {
        sessionOverrides.set(rawId, {
          status: "running",
          headline: "已批准，正在返回 1F 工位继续执行",
          updatedAt: now,
        });
      } else if (action === "complete") {
        sessionOverrides.set(rawId, {
          status: "completed",
          headline: "任务已完成，前往休闲区庆祝！",
          updatedAt: now,
        });
      } else if (action === "fail") {
        sessionOverrides.set(rawId, {
          status: "failed",
          headline: "执行遇到异常，等待排查",
          updatedAt: now,
        });
      } else if (action === "spawn_fairy") {
        const fairyId = `sub-${rawId}-${dispatchedSeq++}`;
        spawnedFairies.push({
          id: fairyId,
          deviceId: DEVICE_ID,
          workspaceName: "OpenBitFun-Mobile",
          title: `Helper-${dispatchedSeq}`,
          status: "running",
          headline: "已召唤伴随精灵协助处理",
          recentSteps: ["子任务：伴随协作"],
          updatedLabel: "刚刚",
          agentType: body.character || "gemini",
          parentSessionId: rawId,
          relationshipKind: "subagent",
          updatedAt: now,
        });
      } else if (action === "dismiss") {
        sessionOverrides.set(rawId, { dismissed: true });
      }
      sendJson(res, 200, { ok: true, payload: buildPayload(scenario, preset) });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: String(error?.message || error) });
    }
    return;
  }
  if (url.pathname === "/health") {
    sendJson(res, 200, { ok: true, openbitfunRunning: detectOpenBitFunRunning() });
    return;
  }
  serveStatic(url.pathname, res);
});

server.listen(PORT, HOST, () => {
  const scan = getCachedScan(Date.now());
  console.log(
    `[openbitfun-live-bridge] Listening on http://${HOST}:${PORT}/preview.html?live=1 ` +
    `(OpenBitFun running: ${scan.running}, indexed sessions: ${scan.sessions.length})`,
  );
});
