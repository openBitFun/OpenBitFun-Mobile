import type { RoomId, ScenePreset, TimeOfDay, WorldInteractTarget, WorldSnapshot } from "../../domain/world.ts";
import type { WorldAgentCharacter, WorldAgentNpc } from "../../domain/worldAgents.ts";
import type { CameraMode } from "../engine/CameraRig.ts";

export interface PreviewHudCallbacks {
  getSnapshot: () => WorldSnapshot;
  applySnapshot: (snap: WorldSnapshot) => void;
  setCameraMode: (mode: CameraMode) => void;
  getCameraMode: () => CameraMode;
  walkToZone: (zone: RoomId) => void;
  setJoystick: (x: number, y: number) => void;
  onTriggerInteract: (target: WorldInteractTarget) => void;
  showBubble: (text: string, dur?: number) => void;
  focusAgent: (agentId: string) => void;
}

function makeDemoAgent(
  id: string,
  name: string,
  character: WorldAgentCharacter,
  activity: WorldAgentNpc["activity"],
  statusLabel: string,
  speech: string,
  opts: Partial<WorldAgentNpc> = {},
): WorldAgentNpc {
  return {
    id,
    agentId: id,
    source: "remote_session",
    name,
    role: character.toUpperCase(),
    avatar: "plush",
    character,
    room: activity === "working" ? "studio" : activity === "celebrating" ? "garden" : "cabin",
    position: { x: 0.5, y: 0.5 },
    activity,
    availability: activity === "offline" ? "offline" : activity === "working" ? "busy" : "available",
    statusLabel,
    focus: name,
    speech,
    progress: activity === "working" ? 0.55 : activity === "celebrating" ? 1 : null,
    targetAgentId: null,
    deviceId: "preview-mac",
    sessionId: id,
    updatedAt: Date.now(),
    ...opts,
  };
}

export function buildDemoScenario(
  base: WorldSnapshot,
  scenario: "busy" | "approval" | "celebrate" | "idle",
): WorldSnapshot {
  const next = structuredClone(base);
  if (scenario === "idle") {
    next.agents = [];
    next.encounters = [];
    next.bifang.mood = "idle";
    next.bifang.activity = "idle";
    next.workstation.runningSessionsCount = 0;
    next.workstation.pendingApprovalsCount = 0;
    return next;
  }

  if (scenario === "busy") {
    next.agents = [
      makeDemoAgent("demo-claude", "Claude · 架构重构", "claude", "working", "正在工作", "正在优化 3D 骨骼状态机", { preferredDeskSlot: 0 }),
      makeDemoAgent("demo-gpt", "GPT · 单元测试", "gpt", "working", "正在工作", "正在补全 NavWorld 碰撞测试", { preferredDeskSlot: 1 }),
      makeDemoAgent("demo-deepseek", "DeepSeek · 审批", "deepseek", "awaiting_approval", "等你确认", "需要确认 GLB 导出配置"),
      makeDemoAgent("demo-gemini", "Gemini · 探索", "gemini", "celebrating", "刚刚完成", "海湾小岛材质烘焙完毕！"),
      makeDemoAgent("sub-claude-1", "ShaderCheck", "claude", "working", "正在工作", "伴随精灵分析中", { isSubagent: true, parentNpcId: "demo-claude" }),
      makeDemoAgent("sub-gpt-1", "TypeGuard", "gpt", "working", "正在工作", "伴随精灵校验中", { isSubagent: true, parentNpcId: "demo-gpt" }),
    ];
    next.encounters = [
      {
        id: "enc-1",
        kind: "delegation",
        fromAgentId: "demo-claude",
        toAgentId: "demo-deepseek",
        text: "请复核材质主题切换",
        room: "cabin",
        startedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
      },
    ];
    next.bifang.mood = "running";
    next.bifang.activity = "working";
    next.workstation.runningSessionsCount = 2;
    next.workstation.pendingApprovalsCount = 1;
    next.workstation.radio = "busy";
    return next;
  }

  if (scenario === "approval") {
    next.agents = [
      makeDemoAgent("demo-claude", "Claude · 合并分支", "claude", "awaiting_approval", "等你确认", "已准备好提交，等待批准"),
      makeDemoAgent("demo-deepseek", "DeepSeek · 审查", "deepseek", "awaiting_approval", "等你确认", "请查看安全检查报告"),
      makeDemoAgent("sub-claude-1", "DiffBot", "claude", "awaiting_approval", "等你确认", "等待确认", { isSubagent: true, parentNpcId: "demo-claude" }),
    ];
    next.encounters = [];
    next.bifang.mood = "awaiting";
    next.bifang.activity = "awaiting";
    next.workstation.pendingApprovalsCount = 2;
    next.workstation.radio = "waiting";
    return next;
  }

  // celebrate
  next.agents = [
    makeDemoAgent("demo-claude", "Claude", "claude", "celebrating", "刚刚完成", "全部测试通过！"),
    makeDemoAgent("demo-gpt", "GPT", "gpt", "celebrating", "刚刚完成", "3D 世界构建完成！"),
    makeDemoAgent("demo-deepseek", "DeepSeek", "deepseek", "celebrating", "刚刚完成", "打包体积下降 60%"),
    makeDemoAgent("demo-gemini", "Gemini", "gemini", "celebrating", "刚刚完成", "真 3D 小岛上线啦"),
  ];
  next.encounters = [];
  next.bifang.mood = "done";
  next.bifang.activity = "celebrating";
  next.workstation.artifactCount = 4;
  return next;
}

export class PreviewHud {
  private readonly cb: PreviewHudCallbacks;
  private readonly topBar: HTMLDivElement;
  private readonly promptPill: HTMLButtonElement;
  private readonly agentBar: HTMLDivElement;
  private readonly joyBase: HTMLDivElement;
  private readonly joyKnob: HTMLDivElement;
  private readonly dispatchModal: HTMLDivElement;
  private liveEnabled = false;
  private liveTimer: number | undefined;
  private selectedAgent: WorldAgentNpc | null = null;
  private nearbyTarget: WorldInteractTarget | null = null;
  private dispatchChar: WorldAgentCharacter = "claude";
  private dispatchSub = true;
  private localSeq = 1;

  constructor(cb: PreviewHudCallbacks) {
    this.cb = cb;

    const glass =
      "backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 8px 24px rgba(15,23,42,0.18);";

    // Top floating pill bar
    this.topBar = document.createElement("div");
    this.topBar.id = "world-preview-topbar";
    this.topBar.style.cssText = `position:fixed;top:12px;left:12px;right:12px;z-index:30;display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;`;
    document.body.appendChild(this.topBar);

    // Proximity interact button
    this.promptPill = document.createElement("button");
    this.promptPill.type = "button";
    this.promptPill.style.cssText = `position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:28;display:none;padding:8px 16px;border-radius:999px;border:1px solid rgba(56,189,248,0.45);background:rgba(15,23,42,0.82);color:#e0f2fe;font-size:12px;font-weight:700;cursor:pointer;${glass}`;
    this.promptPill.addEventListener("click", () => {
      if (this.nearbyTarget) this.cb.onTriggerInteract(this.nearbyTarget);
    });
    document.body.appendChild(this.promptPill);

    // Agent action bar (appears when tapping a 3D Agent)
    this.agentBar = document.createElement("div");
    this.agentBar.style.cssText = `position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:35;display:none;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw;padding:8px 12px;border-radius:16px;background:rgba(15,23,42,0.88);border:1px solid rgba(56,189,248,0.38);color:#f1f5f9;font-size:12px;${glass}`;
    document.body.appendChild(this.agentBar);

    // Bottom-left touch/mouse virtual joystick
    this.joyBase = document.createElement("div");
    this.joyBase.id = "world-joystick";
    this.joyBase.style.cssText = `position:fixed;left:18px;bottom:22px;width:96px;height:96px;border-radius:50%;background:rgba(15,23,42,0.28);border:1.5px solid rgba(255,255,255,0.38);z-index:26;touch-action:none;display:flex;align-items:center;justify-content:center;${glass}`;
    this.joyKnob = document.createElement("div");
    this.joyKnob.style.cssText =
      "width:42px;height:42px;border-radius:50%;background:rgba(255,255,255,0.86);box-shadow:0 4px 12px rgba(0,0,0,0.25);pointer-events:none;transition:transform 60ms linear;";
    this.joyBase.appendChild(this.joyKnob);
    document.body.appendChild(this.joyBase);
    this.bindJoystick();

    // Hint chip bottom-right
    const hint = document.createElement("div");
    hint.textContent = "拖动360°环视 · 点地面移动 · WASD/摇杆";
    hint.style.cssText = `position:fixed;right:14px;bottom:18px;z-index:20;padding:5px 10px;border-radius:999px;background:rgba(15,23,42,0.42);color:rgba(248,250,252,0.92);font-size:10px;pointer-events:none;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);`;
    document.body.appendChild(hint);

    // Dispatch modal
    this.dispatchModal = document.createElement("div");
    this.dispatchModal.style.cssText =
      "position:fixed;inset:0;z-index:80;display:none;align-items:center;justify-content:center;background:rgba(7,11,20,0.45);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);font-family:-apple-system,'PingFang SC',sans-serif;";
    this.dispatchModal.addEventListener("click", () => {
      this.dispatchModal.style.display = "none";
    });
    document.body.appendChild(this.dispatchModal);

    // Load rich initial demo scenario automatically when opened standalone
    const url = new URLSearchParams(window.location.search);
    if (url.get("live") === "1") {
      this.toggleLive(true);
    } else if (url.get("scenario") === "idle") {
      this.cb.applySnapshot(buildDemoScenario(this.cb.getSnapshot(), "idle"));
    } else {
      this.cb.applySnapshot(buildDemoScenario(this.cb.getSnapshot(), "busy"));
    }
    this.renderTopBar();
  }

  private bindJoystick(): void {
    let ptrId: number | null = null;
    const maxR = 32;
    const updateVec = (clientX: number, clientY: number) => {
      const rect = this.joyBase.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.cb.setJoystick(dx / maxR, -dy / maxR);
    };
    const reset = () => {
      ptrId = null;
      this.joyKnob.style.transform = "translate(0px, 0px)";
      this.cb.setJoystick(0, 0);
    };
    this.joyBase.addEventListener("pointerdown", e => {
      e.stopPropagation();
      ptrId = e.pointerId;
      this.joyBase.setPointerCapture(e.pointerId);
      updateVec(e.clientX, e.clientY);
    });
    this.joyBase.addEventListener("pointermove", e => {
      if (e.pointerId !== ptrId) return;
      e.stopPropagation();
      updateVec(e.clientX, e.clientY);
    });
    this.joyBase.addEventListener("pointerup", e => {
      if (e.pointerId !== ptrId) return;
      e.stopPropagation();
      reset();
    });
    this.joyBase.addEventListener("pointercancel", reset);
  }

  setNearbyLandmark(lm: { target: WorldInteractTarget; label: string } | null): void {
    if (!lm) {
      this.nearbyTarget = null;
      this.promptPill.style.display = "none";
      return;
    }
    this.nearbyTarget = lm.target;
    this.promptPill.textContent = `✦ 互动：${lm.label}`;
    this.promptPill.style.display = "block";
  }

  selectAgent(agent: WorldAgentNpc | null): void {
    this.selectedAgent = agent;
    if (!agent) {
      this.agentBar.style.display = "none";
      return;
    }
    this.agentBar.innerHTML = "";
    this.agentBar.style.display = "flex";
    const info = document.createElement("span");
    info.textContent = `${agent.isSubagent ? "✦ " : ""}${agent.name} · ${agent.statusLabel}`;
    info.style.cssText = "font-weight:700;color:#67e8f9;margin-right:4px;";
    this.agentBar.appendChild(info);

    const mk = (label: string, bg: string, onClick: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = `border:none;border-radius:10px;padding:5px 10px;font-size:11px;font-weight:700;color:#fff;background:${bg};cursor:pointer;`;
      b.addEventListener("click", onClick);
      return b;
    };

    this.agentBar.appendChild(mk("聚焦", "#475569", () => this.cb.focusAgent(agent.id)));
    if (!agent.isSubagent) {
      if (agent.activity === "awaiting_approval") {
        this.agentBar.appendChild(mk("批准回工位", "#0284c7", () => this.mutateAgent(agent.id, "working", "正在工作", "已批准，回工坊执行！")));
      } else {
        this.agentBar.appendChild(mk("待审批", "#d97706", () => this.mutateAgent(agent.id, "awaiting_approval", "等你确认", "来到广场等你确认")));
      }
      this.agentBar.appendChild(mk("召唤精灵", "#6d28d9", () => this.spawnSubagent(agent)));
      this.agentBar.appendChild(mk("完成庆祝", "#059669", () => this.mutateAgent(agent.id, "celebrating", "刚刚完成", "去花园篝火庆祝啦！")));
    }
    this.agentBar.appendChild(mk("×", "transparent", () => {
      this.selectedAgent = null;
      this.agentBar.style.display = "none";
      this.cb.setCameraMode("follow");
      this.renderTopBar();
    }));
  }

  private mutateAgent(id: string, activity: WorldAgentNpc["activity"], statusLabel: string, speech: string): void {
    const next = structuredClone(this.cb.getSnapshot());
    const found = next.agents.find(a => a.id === id);
    if (found) {
      found.activity = activity;
      found.statusLabel = statusLabel;
      found.speech = speech;
      found.updatedAt = Date.now();
      this.cb.applySnapshot(next);
      this.selectAgent(found);
      this.cb.showBubble(`${found.name}：${speech}`, 2.6);
    }
  }

  private spawnSubagent(parent: WorldAgentNpc): void {
    const next = structuredClone(this.cb.getSnapshot());
    const subId = `sub-local-${this.localSeq++}`;
    next.agents.push(
      makeDemoAgent(subId, "SubTask", parent.character ?? "generic", "working", "正在工作", "伴随精灵已就绪", {
        isSubagent: true,
        parentNpcId: parent.id,
      }),
    );
    this.cb.applySnapshot(next);
    this.cb.showBubble(`已为 ${parent.name} 召唤伴随小精灵！`, 2.2);
  }

  private openDispatch(): void {
    this.dispatchModal.style.display = "flex";
    const render = () => {
      this.dispatchModal.innerHTML = "";
      const card = document.createElement("div");
      card.style.cssText =
        "width:min(340px,90vw);padding:16px;border-radius:18px;background:rgba(15,23,42,0.94);border:1px solid rgba(56,189,248,0.4);color:#f8fafc;display:flex;flex-direction:column;gap:12px;";
      card.addEventListener("click", e => e.stopPropagation());

      const h = document.createElement("div");
      h.textContent = "✦ 派发 3D Agent";
      h.style.cssText = "font-size:15px;font-weight:700;color:#67e8f9;";
      card.appendChild(h);

      const grid = document.createElement("div");
      grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:6px;";
      const items: Array<[WorldAgentCharacter, string, string]> = [
        ["claude", "Claude", "#ea580c"],
        ["gpt", "GPT", "#10b981"],
        ["deepseek", "DeepSeek", "#3b82f6"],
        ["gemini", "Gemini", "#8b5cf6"],
      ];
      for (const [k, label, col] of items) {
        const b = document.createElement("button");
        b.textContent = label;
        const active = this.dispatchChar === k;
        b.style.cssText = `padding:8px;border-radius:10px;border:1px solid ${active ? col : "rgba(148,163,184,0.3)"};background:${active ? col : "rgba(30,41,59,0.85)"};color:#fff;font-size:12px;font-weight:700;cursor:pointer;`;
        b.addEventListener("click", () => {
          this.dispatchChar = k;
          render();
        });
        grid.appendChild(b);
      }
      card.appendChild(grid);

      const input = document.createElement("input");
      input.type = "text";
      input.value = "新任务分析";
      input.style.cssText =
        "padding:9px 11px;border-radius:10px;border:1px solid rgba(148,163,184,0.35);background:rgba(30,41,59,0.9);color:#f8fafc;font-size:13px;outline:none;";
      card.appendChild(input);

      const lbl = document.createElement("label");
      lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:12px;color:#cbd5e1;cursor:pointer;";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = this.dispatchSub;
      chk.addEventListener("change", () => { this.dispatchSub = chk.checked; });
      lbl.append(chk, document.createTextNode("同时召唤伴随小精灵"));
      card.appendChild(lbl);

      const go = document.createElement("button");
      go.textContent = "派发前往工坊";
      go.style.cssText =
        "padding:10px;border:none;border-radius:12px;background:linear-gradient(135deg,#0891b2,#6366f1);color:#fff;font-size:13px;font-weight:700;cursor:pointer;";
      go.addEventListener("click", () => {
        const title = input.value.trim() || "新任务";
        this.dispatchModal.style.display = "none";
        const next = structuredClone(this.cb.getSnapshot());
        const id = `cmd-3d-${this.localSeq++}`;
        next.agents.push(makeDemoAgent(id, title, this.dispatchChar, "working", "正在工作", `前往工坊执行：${title}`));
        if (this.dispatchSub) {
          next.agents.push(makeDemoAgent(`sub-${id}`, "SubTask", this.dispatchChar, "working", "正在工作", "伴随协作中", {
            isSubagent: true,
            parentNpcId: id,
          }));
        }
        this.cb.applySnapshot(next);
        this.cb.showBubble(`已派发「${title}」！`, 2.6);
      });
      card.appendChild(go);
      this.dispatchModal.appendChild(card);
    };
    render();
  }

  private async pollLive(): Promise<void> {
    if (!this.liveEnabled) return;
    try {
      const snap = this.cb.getSnapshot();
      const resp = await fetch(`/api/openbitfun/snapshot?preset=${encodeURIComponent(snap.environment.scenePreset)}`, {
        cache: "no-store",
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { snapshot?: WorldSnapshot };
      if (data.snapshot) {
        this.cb.applySnapshot(data.snapshot);
      }
    } catch {
      // bridge not running
    }
  }

  private toggleLive(on?: boolean): void {
    this.liveEnabled = on ?? !this.liveEnabled;
    if (this.liveTimer !== undefined) {
      window.clearInterval(this.liveTimer);
      this.liveTimer = undefined;
    }
    if (this.liveEnabled) {
      void this.pollLive();
      this.liveTimer = window.setInterval(() => void this.pollLive(), 2000);
    }
    this.renderTopBar();
  }

  renderTopBar(): void {
    const snap = this.cb.getSnapshot();
    const isStarlight = snap.environment.scenePreset === "ai-office";
    const camMode = this.cb.getCameraMode();
    const dark = isStarlight || snap.environment.timeOfDay === "night" || snap.environment.timeOfDay === "evening";
    const pillBg = dark ? "rgba(15,23,42,0.72)" : "rgba(255,252,246,0.82)";
    const pillInk = dark ? "#f1f5f9" : "#221e1a";
    const pillBorder = dark ? "rgba(103,232,249,0.28)" : "rgba(30,24,18,0.12)";

    const groupCss = `pointer-events:auto;display:flex;align-items:center;gap:2px;padding:3px;border-radius:999px;background:${pillBg};border:1px solid ${pillBorder};backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 6px 18px rgba(0,0,0,0.14);`;

    const mkBtn = (label: string, active: boolean, onClick: () => void, accent = "#0891b2") => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = `border:none;border-radius:999px;padding:5px 10px;font-size:11px;font-weight:${active ? 700 : 600};cursor:pointer;white-space:nowrap;color:${active ? "#fff" : pillInk};background:${active ? accent : "transparent"};`;
      b.addEventListener("click", onClick);
      return b;
    };

    this.topBar.innerHTML = "";

    // Theme group
    const themeG = document.createElement("div");
    themeG.style.cssText = groupCss;
    const setPreset = (preset: ScenePreset) => {
      const next = structuredClone(this.cb.getSnapshot());
      next.environment.scenePreset = preset;
      next.environment.roomTheme = preset === "ai-office" ? "midnight-studio" : "warm-wood";
      this.cb.applySnapshot(next);
      this.renderTopBar();
    };
    themeG.append(
      mkBtn("暖木海湾", !isStarlight, () => setPreset("cozy-cabin"), "#d97757"),
      mkBtn("星空工坊", isStarlight, () => setPreset("ai-office"), "#0891b2"),
    );

    // Time group
    const timeG = document.createElement("div");
    timeG.style.cssText = groupCss;
    const times: Array<[TimeOfDay, string]> = [
      ["morning", "晨"],
      ["afternoon", "午"],
      ["evening", "暮"],
      ["night", "夜"],
    ];
    for (const [tk, tl] of times) {
      timeG.appendChild(mkBtn(tl, snap.environment.timeOfDay === tk, () => {
        const next = structuredClone(this.cb.getSnapshot());
        next.environment.timeOfDay = tk;
        next.environment.bedtime = tk === "night";
        this.cb.applySnapshot(next);
        this.renderTopBar();
      }, isStarlight ? "#6366f1" : "#3b82f6"));
    }

    // Camera mode group
    const camG = document.createElement("div");
    camG.style.cssText = groupCss;
    const cams: Array<[CameraMode, string]> = [
      ["follow", "跟随"],
      ["aerial", "鸟瞰"],
      ["closeup", "近景"],
    ];
    for (const [cm, cl] of cams) {
      camG.appendChild(mkBtn(cl, camMode === cm, () => {
        this.cb.setCameraMode(cm);
        this.renderTopBar();
      }, "#0d9488"));
    }

    // Quick-walk zones
    const zoneG = document.createElement("div");
    zoneG.style.cssText = groupCss;
    const zones: Array<[RoomId, string]> = [
      ["cabin", "小屋"],
      ["studio", "工坊"],
      ["garden", "花园"],
    ];
    for (const [zk, zl] of zones) {
      zoneG.appendChild(mkBtn(zl, false, () => this.cb.walkToZone(zk)));
    }

    // Actions
    const actG = document.createElement("div");
    actG.style.cssText = groupCss;
    actG.append(
      mkBtn("忙碌演示", false, () => {
        this.cb.applySnapshot(buildDemoScenario(this.cb.getSnapshot(), "busy"));
        this.cb.showBubble("已切换为 4 位 3D Agent + 2 位精灵！", 2.2);
      }),
      mkBtn("实时桥接", this.liveEnabled, () => this.toggleLive(), "#16a34a"),
      mkBtn("✦ 派发", true, () => this.openDispatch(), "#6366f1"),
    );

    this.topBar.append(themeG, timeG, camG, zoneG, actG);
  }
}
