import type {
  BifangColor,
  BifangFinish,
  BifangForm,
  CompanionAvatarId,
  CompanionModelSeries,
  Wardrobe,
} from "./appearance.ts";
import { cabinRadio, type Cartridge, type RadioLight } from "./cabinStations.ts";
import { cabinWork, shelfArtifacts } from "./cabinWork.ts";
import type { State } from "./types.ts";
import {
  projectWorldAgentEncounters,
  projectWorldAgents,
  selectActiveWorldRoster,
  type WorldAgentCharacter,
  type WorldAgentEncounter,
  type WorldAgentNpc,
} from "./worldAgents.ts";

export type BifangMood = "idle" | "running" | "awaiting" | "done" | "sleeping";
export type RoomId = "cabin" | "studio" | "garden";
export type WorldSpace = "cabin" | "island";
export type StageDetent = "compact" | "split" | "expanded";
export type WorldDialogueMode = "ambient" | "veil" | "clean";
export type RoomTheme = "warm-wood" | "nordic-mist" | "midnight-studio";
export type ScenePreset = "cozy-cabin" | "ai-office";
export type TimeOfDay = "morning" | "afternoon" | "evening" | "night";
export type TimeOverride = "auto" | TimeOfDay;
export type GuestbookStamp = "flower" | "tea" | "star" | "paw";

export interface GuestbookEntry {
  id: string;
  authorName: string;
  stamp: GuestbookStamp;
  message: string;
  createdAt: number;
  reply?: string;
  repliedAt?: number;
  read: boolean;
}

export interface MailboxNote {
  id: string;
  fromName: string;
  body: string;
  kind: "note" | "relay" | "greeting";
  createdAt: number;
  read: boolean;
}

export interface VisitingCabinHost {
  userId: string;
  name: string;
  houseNumber: string;
  online: boolean;
  avatar?: CompanionAvatarId;
}

export type WorldInteractTarget =
  | "radio"
  | "cartridge"
  | "bifang"
  | "workbench"
  | "bookshelf"
  | "corkboard"
  | "calendar"
  | "mirror"
  | "plant"
  | "meeting"
  | "window"
  | "door"
  | "doorplate"
  | "mailbox"
  | "guestbook";
export type BifangWorldActivity =
  | "greeting"
  | "idle"
  | "working"
  | "awaiting"
  | "celebrating"
  | "resting";

export interface WorldNote {
  id: string;
  text: string;
  due?: string;
  color: "amber" | "teal" | "coral" | "lavender";
  done: boolean;
  createdAt: number;
}

export interface WorldGoal {
  id: string;
  title: string;
  progress: number;
  maxSteps: number;
  updatedAt: number;
}

export interface WorldState {
  version: 1;
  activeRoom: RoomId;
  scenePreset?: ScenePreset;
  roomTheme: RoomTheme;
  timeOverride: TimeOverride;
  lastVisitedAt: number | null;
  wakeUpSeenDate: string | null;
  notes: WorldNote[];
  goals: WorldGoal[];
  petCount: number;
  houseMotto?: string;
  guestbook?: GuestbookEntry[];
  mailboxNotes?: MailboxNote[];
}

export interface WorldSnapshot {
  agents: WorldAgentNpc[];
  encounters: WorldAgentEncounter[];
  bifang: {
    color: BifangColor;
    finish: BifangFinish;
    form?: BifangForm;
    avatar?: CompanionAvatarId;
    series?: CompanionModelSeries;
    mood: BifangMood;
    activity: BifangWorldActivity;
    modelReady: boolean;
    statusLabel: string;
  };
  community?: {
    connected: boolean;
    onlineCount: number;
    openIssuesCount: number;
    pendingProposalsCount: number;
    unreadLobbyCount: number;
    unreadDmCount: number;
    activeMilestoneProgress: number | null;
  };
  workstation: {
    modelReady: boolean;
    radio: RadioLight;
    cartridge: Cartridge;
    onlineDevicesCount: number;
    runningSessionsCount: number;
    runningCount: number;
    waitingCount: number;
    draftCount: number;
    pendingApprovalsCount: number;
    artifactCount: number;
    latestArtifactTitle: string | null;
  };
  environment: {
    activeRoom: RoomId;
    scenePreset: ScenePreset;
    timeOfDay: TimeOfDay;
    bedtime: boolean;
    roomTheme: RoomTheme;
    plantStage: 0 | 1 | 2 | 3;
    notes: Array<{ id: string; color: WorldNote["color"]; done: boolean }>;
    dayOfMonth: number;
    weekdayLabel: string;
  };
}

export type CabinMarkers = Record<"corkboard" | "workbench" | "bookshelf" | "leftExit" | "rightExit", { x: number; y: number }>;

export type WorldToAppMessage =
  | { type: "markers"; room: RoomId; positions: CabinMarkers; aspect: number }
  | { type: "world_ready" }
  | { type: "interact"; target: WorldInteractTarget }
  | { type: "agent_interact"; agentId: string }
  | { type: "bifang_pet" }
  | { type: "background_tap" }
  | {
      type: "dispatch_agent";
      character: WorldAgentCharacter;
      prompt: string;
      deskSlot?: number;
      spawnSubagent?: boolean;
    };

export type CabinCue = { seq: number; kind: "deliver" | "check"; color?: WorldNote["color"]; slot?: number };

export type AppToWorldMessage =
  | { type: "cabin_cue"; cue: CabinCue }
  | { type: "sync_snapshot"; snapshot: WorldSnapshot }
  | { type: "set_room"; room: RoomId }
  | { type: "set_stage_framing"; visibleRatio: number }
  | { type: "set_field_mode"; enabled: boolean }
  | { type: "set_morph_mode"; enabled: boolean }
  | { type: "set_morph_scene"; scene: "wind-platform" | "root-canopy" | "nest-cave" | "river-crossing" | "star-archipelago" }
  | { type: "set_morph_variant"; variant: "fan" | "crown" | "nest" | "orbit" | "spine" | "river" | "constellation" | "tactile" | "book" | "caravan" | "cocoon" | "archipelago" }
  | { type: "trigger_pet"; speech?: string }
  | { type: "trigger_celebrate"; speech?: string }
  | { type: "play_intro" }
  | { type: "set_paused"; paused: boolean };

const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WAKEUP_ABSENCE_MS = 4 * 60 * 60 * 1000;
const RECENT_ARTIFACT_MS = 15 * 60 * 1000;
const WORLD_STORAGE_KEY = "bifang.world.state.v1";

export function localDateKey(now = Date.now()): string {
  const date = new Date(now);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function deriveHouseNumber(seed?: string): string {
  const clean = (seed ?? "").trim();
  if (!clean) return "NO.007";
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) % 999;
  }
  const num = (Math.abs(hash) % 998) + 1;
  return `NO.${String(num).padStart(3, "0")}`;
}

export function defaultGuestbookEntries(now = Date.now()): GuestbookEntry[] {
  return [
    {
      id: "gb-welcome-1",
      authorName: "毕方管家",
      stamp: "flower",
      message: "欢迎入住海景小屋！朋友来串门时可以在这本留言本上打卡签名～",
      createdAt: now,
      read: false,
    },
  ];
}

export function addGuestbookEntry(
  world: WorldState,
  authorName: string,
  stamp: GuestbookStamp,
  message: string,
  now = Date.now(),
  sourceId?: string,
): WorldState {
  if (sourceId && world.guestbook?.some(item => item.id === sourceId)) return world;
  const clean = message.trim();
  if (!clean) return world;
  const entry: GuestbookEntry = {
    id: sourceId ?? `gb-${now}-${(world.guestbook?.length ?? 0) + 1}`,
    authorName: authorName.trim() || "岛民朋友",
    stamp,
    message: clean.slice(0, 140),
    createdAt: now,
    read: false,
  };
  const prev = world.guestbook ?? defaultGuestbookEntries(now);
  return { ...world, guestbook: [entry, ...prev].slice(0, 40) };
}

export function replyGuestbookEntry(
  world: WorldState,
  entryId: string,
  reply: string,
  now = Date.now(),
): WorldState {
  const clean = reply.trim();
  if (!clean) return world;
  const prev = world.guestbook ?? [];
  return {
    ...world,
    guestbook: prev.map(item =>
      item.id === entryId
        ? { ...item, reply: clean.slice(0, 140), repliedAt: now, read: true }
        : item,
    ),
  };
}

export function markGuestbookRead(world: WorldState): WorldState {
  const prev = world.guestbook ?? [];
  if (prev.every(item => item.read)) return world;
  return { ...world, guestbook: prev.map(item => (item.read ? item : { ...item, read: true })) };
}

export function addMailboxNote(
  world: WorldState,
  fromName: string,
  body: string,
  kind: MailboxNote["kind"] = "note",
  now = Date.now(),
  sourceId?: string,
): WorldState {
  const clean = body.trim();
  if (!clean) return world;
  if (sourceId && world.mailboxNotes?.some(item => item.id === sourceId)) return world;
  const note: MailboxNote = {
    id: sourceId ?? `mail-${now}-${(world.mailboxNotes?.length ?? 0) + 1}`,
    fromName: fromName.trim() || "我自己",
    body: clean.slice(0, 220),
    kind,
    createdAt: now,
    read: false,
  };
  const prev = world.mailboxNotes ?? [];
  return { ...world, mailboxNotes: [note, ...prev].slice(0, 40) };
}

export function markMailboxRead(world: WorldState): WorldState {
  const prev = world.mailboxNotes ?? [];
  if (prev.every(item => item.read)) return world;
  return { ...world, mailboxNotes: prev.map(item => (item.read ? item : { ...item, read: true })) };
}

export function setHouseMotto(world: WorldState, motto: string): WorldState {
  return { ...world, houseMotto: motto.trim().slice(0, 60) };
}

export function createDefaultWorldState(now = Date.now()): WorldState {
  return {
    version: 1,
    activeRoom: "cabin",
    scenePreset: "cozy-cabin",
    roomTheme: "warm-wood",
    timeOverride: "auto",
    lastVisitedAt: null,
    wakeUpSeenDate: null,
    notes: [],
    goals: [
      {
        id: "starter-goal-1",
        title: "整理本周个人计划",
        progress: 1,
        maxSteps: 4,
        updatedAt: now,
      },
    ],
    petCount: 0,
    houseMotto: "吹着海风发发呆，有事敲门找我呀",
    guestbook: defaultGuestbookEntries(now),
    mailboxNotes: [],
  };
}

export function resolveTimeOfDay(override: TimeOverride, now = Date.now()): TimeOfDay {
  if (override !== "auto") return override;
  const hour = new Date(now).getHours();
  if (hour >= 5 && hour <= 10) return "morning";
  if (hour >= 11 && hour <= 16) return "afternoon";
  if (hour >= 17 && hour <= 20) return "evening";
  return "night";
}

export function greetingForTime(timeOfDay: TimeOfDay): string {
  switch (timeOfDay) {
    case "morning": return "早上好，欢迎回来";
    case "afternoon": return "下午好，欢迎回来";
    case "evening": return "傍晚好，欢迎回来";
    case "night": return "夜深了，欢迎回来";
  }
}

export function shouldPlayWakeUp(world: WorldState, now = Date.now()): boolean {
  if (world.lastVisitedAt === null) return true;
  if (world.wakeUpSeenDate !== localDateKey(now)) return true;
  return now - world.lastVisitedAt >= WAKEUP_ABSENCE_MS;
}

export function computePlantStage(goals: readonly WorldGoal[]): 0 | 1 | 2 | 3 {
  const total = goals.reduce((sum, goal) => sum + Math.max(0, goal.progress), 0);
  if (total <= 0) return 0;
  if (total <= 2) return 1;
  if (total <= 5) return 2;
  return 3;
}

export function addWorldNote(
  world: WorldState,
  text: string,
  color: WorldNote["color"] = "amber",
  now = Date.now(),
  due?: string,
): WorldState {
  const clean = text.trim();
  if (!clean) return world;
  const note: WorldNote = {
    id: `note-${now}-${world.notes.length + 1}`,
    text: clean.slice(0, 120),
    ...(due ? { due } : {}),
    color,
    done: false,
    createdAt: now,
  };
  return { ...world, notes: [note, ...world.notes] };
}

export function boardNotes(world: WorldState) {
  return world.notes.filter(note => !note.id.startsWith("starter-note-"))
    .sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? "z").localeCompare(b.due ?? "z"));
}

export function toggleWorldNote(world: WorldState, id: string): WorldState {
  return {
    ...world,
    notes: world.notes.map(note => (note.id === id ? { ...note, done: !note.done } : note)),
  };
}

export function deleteWorldNote(world: WorldState, id: string): WorldState {
  return {
    ...world,
    notes: world.notes.filter(note => note.id !== id),
  };
}

export function addWorldGoal(
  world: WorldState,
  title: string,
  maxSteps = 4,
  now = Date.now(),
): WorldState {
  const clean = title.trim();
  if (!clean) return world;
  const steps = Math.max(1, Math.min(12, Math.round(maxSteps)));
  const goal: WorldGoal = {
    id: `goal-${now}-${world.goals.length + 1}`,
    title: clean.slice(0, 60),
    progress: 0,
    maxSteps: steps,
    updatedAt: now,
  };
  return { ...world, goals: [goal, ...world.goals].slice(0, 8) };
}

export function advanceWorldGoal(world: WorldState, id: string, now = Date.now()): WorldState {
  return {
    ...world,
    goals: world.goals.map(goal =>
      goal.id === id
        ? { ...goal, progress: Math.min(goal.maxSteps, goal.progress + 1), updatedAt: now }
        : goal,
    ),
  };
}

export function setActiveRoom(world: WorldState, activeRoom: RoomId): WorldState {
  return world.activeRoom === activeRoom ? world : { ...world, activeRoom };
}

export function setRoomTheme(world: WorldState, roomTheme: RoomTheme): WorldState {
  return world.roomTheme === roomTheme ? world : { ...world, roomTheme };
}

export function setScenePreset(world: WorldState, scenePreset: ScenePreset): WorldState {
  return (world.scenePreset ?? "cozy-cabin") === scenePreset ? world : { ...world, scenePreset };
}

export function setTimeOverride(world: WorldState, timeOverride: TimeOverride): WorldState {
  return world.timeOverride === timeOverride ? world : { ...world, timeOverride };
}

export function recordWorldVisit(world: WorldState, now = Date.now()): WorldState {
  return {
    ...world,
    lastVisitedAt: now,
    wakeUpSeenDate: localDateKey(now),
  };
}

export function recordWorldPet(world: WorldState): WorldState {
  return { ...world, petCount: world.petCount + 1 };
}

export function projectWorldSnapshot(input: {
  state: State;
  wardrobe: Wardrobe;
  modelReady: boolean;
  activeTurn: boolean;
  directory?: Parameters<typeof cabinRadio>[1];
  cartridge?: Cartridge;
  world: WorldState;
  now?: number;
}): WorldSnapshot {
  const now = input.now ?? Date.now();
  const { state, wardrobe, modelReady, activeTurn, world } = input;
  const work = cabinWork(state, now);
  const runningSessions = state.remoteSessions.filter(s => s.status === "running");
  const radio = cabinRadio(state, input.directory);
  const pendingApprovalsCount = work.waiting.filter(item => item.approval).length;
  const hasRunningWork = activeTurn || work.running.length > 0;
  const sortedArtifacts = shelfArtifacts(state);
  const latestArtifact = sortedArtifacts[0] ?? null;
  const recentArtifact = latestArtifact && now - latestArtifact.createdAt <= RECENT_ARTIFACT_MS;

  let mood: BifangMood = "idle";
  let activity: BifangWorldActivity = "idle";
  let statusLabel = modelReady ? "随时待命" : "基础陪伴模式";

  if (work.waiting.length > 0) {
    mood = "awaiting";
    activity = "awaiting";
    statusLabel = pendingApprovalsCount ? "有待你确认的操作" : "工作台有事等你处理";
  } else if (hasRunningWork) {
    mood = "running";
    activity = "working";
    statusLabel = activeTurn ? "正在思考与回复" : runningSessions.length ? "正在跟进电脑上的任务" : "正在处理委托";
  } else if (recentArtifact) {
    mood = "done";
    activity = "idle";
    statusLabel = `刚刚交付：${latestArtifact.title}`;
  }

  const timeOfDay = resolveTimeOfDay(world.timeOverride, now);
  const date = new Date(now);
  const bedtime = timeOfDay === "night" && (world.timeOverride === "night" || date.getHours() >= 23 || date.getHours() < 5);

  return {
    agents: selectActiveWorldRoster(projectWorldAgents(state, now, { bedtime })).visible,
    encounters: projectWorldAgentEncounters(state, now),
    bifang: {
      color: wardrobe.color,
      finish: wardrobe.finish,
      form: wardrobe.form ?? "mascot",
      avatar: wardrobe.avatar ?? "bifang",
      series: "plush",
      mood,
      activity,
      modelReady,
      statusLabel,
    },
    workstation: {
      modelReady,
      onlineDevicesCount: radio.available,
      radio: radio.light,
      cartridge: input.cartridge ?? "board",
      runningSessionsCount: runningSessions.length,
      runningCount: work.running.length,
      waitingCount: work.waiting.length,
      draftCount: work.drafts.length,
      pendingApprovalsCount,
      artifactCount: state.artifacts.length,
      latestArtifactTitle: latestArtifact ? latestArtifact.title : null,
    },
    environment: {
      activeRoom: world.activeRoom,
      scenePreset: world.scenePreset ?? "cozy-cabin",
      timeOfDay,
      bedtime,
      roomTheme: world.roomTheme,
      plantStage: computePlantStage(world.goals),
      notes: boardNotes(world).filter(n => !n.done).slice(0, 8).map(n => ({ id: n.id, color: n.color, done: n.done })),
      dayOfMonth: date.getDate(),
      weekdayLabel: WEEKDAY_LABELS[date.getDay()],
    },
  };
}

interface LocalStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const VALID_ROOMS = new Set<RoomId>(["cabin", "studio", "garden"]);
const VALID_SCENE_PRESETS = new Set<ScenePreset>(["cozy-cabin", "ai-office"]);
const VALID_THEMES = new Set<RoomTheme>(["warm-wood", "nordic-mist", "midnight-studio"]);
const VALID_TIME_OVERRIDES = new Set<TimeOverride>(["auto", "morning", "afternoon", "evening", "night"]);
const VALID_NOTE_COLORS = new Set<WorldNote["color"]>(["amber", "teal", "coral", "lavender"]);

function readWorldState(raw: string): WorldState {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid world state");
  }
  const obj = parsed as Partial<WorldState>;
  if (obj.version !== 1) throw new Error("Unsupported world version");
  if (!obj.roomTheme || !VALID_THEMES.has(obj.roomTheme)) throw new Error("Invalid room theme");
  if (!obj.timeOverride || !VALID_TIME_OVERRIDES.has(obj.timeOverride)) {
    throw new Error("Invalid time override");
  }
  if (obj.lastVisitedAt !== null && (typeof obj.lastVisitedAt !== "number" || !Number.isFinite(obj.lastVisitedAt))) {
    throw new Error("Invalid lastVisitedAt");
  }
  if (obj.wakeUpSeenDate !== null && typeof obj.wakeUpSeenDate !== "string") {
    throw new Error("Invalid wakeUpSeenDate");
  }
  if (typeof obj.petCount !== "number" || !Number.isInteger(obj.petCount) || obj.petCount < 0) {
    throw new Error("Invalid petCount");
  }
  if (!Array.isArray(obj.notes) || !Array.isArray(obj.goals)) {
    throw new Error("Invalid notes or goals");
  }
  const notes: WorldNote[] = obj.notes.map(item => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      typeof item.text !== "string" ||
      !VALID_NOTE_COLORS.has(item.color) ||
      typeof item.done !== "boolean" ||
      typeof item.createdAt !== "number"
    ) {
      throw new Error("Invalid note entry");
    }
    return {
      id: item.id,
      text: item.text,
      color: item.color,
      ...(typeof item.due === "string" && /^\d{4}-\d\d-\d\d$/.test(item.due) ? { due: item.due } : {}),
      done: item.done,
      createdAt: item.createdAt,
    };
  });
  const goals: WorldGoal[] = obj.goals.map(item => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      typeof item.title !== "string" ||
      typeof item.progress !== "number" ||
      typeof item.maxSteps !== "number" ||
      typeof item.updatedAt !== "number"
    ) {
      throw new Error("Invalid goal entry");
    }
    return {
      id: item.id,
      title: item.title,
      progress: item.progress,
      maxSteps: item.maxSteps,
      updatedAt: item.updatedAt,
    };
  });
  const activeRoom: RoomId =
    obj.activeRoom && VALID_ROOMS.has(obj.activeRoom) ? obj.activeRoom : "cabin";
  const scenePreset: ScenePreset =
    obj.scenePreset && VALID_SCENE_PRESETS.has(obj.scenePreset) ? obj.scenePreset : "cozy-cabin";
  const VALID_STAMPS = new Set<GuestbookStamp>(["flower", "tea", "star", "paw"]);
  const VALID_MAIL_KINDS = new Set<MailboxNote["kind"]>(["note", "relay", "greeting"]);
  const guestbook: GuestbookEntry[] = Array.isArray(obj.guestbook)
    ? obj.guestbook
        .filter((item): item is GuestbookEntry =>
          !!item &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.authorName === "string" &&
          typeof item.message === "string" &&
          VALID_STAMPS.has(item.stamp) &&
          typeof item.createdAt === "number",
        )
        .map(item => ({
          id: item.id,
          authorName: item.authorName,
          stamp: item.stamp,
          message: item.message,
          createdAt: item.createdAt,
          ...(typeof item.reply === "string" ? { reply: item.reply } : {}),
          ...(typeof item.repliedAt === "number" ? { repliedAt: item.repliedAt } : {}),
          read: item.read === true,
        }))
    : defaultGuestbookEntries();
  const mailboxNotes: MailboxNote[] = Array.isArray(obj.mailboxNotes)
    ? obj.mailboxNotes
        .filter((item): item is MailboxNote =>
          !!item &&
          typeof item === "object" &&
          typeof item.id === "string" &&
          typeof item.fromName === "string" &&
          typeof item.body === "string" &&
          VALID_MAIL_KINDS.has(item.kind) &&
          typeof item.createdAt === "number",
        )
        .map(item => ({
          id: item.id,
          fromName: item.fromName,
          body: item.body,
          kind: item.kind,
          createdAt: item.createdAt,
          read: item.read === true,
        }))
    : [];
  const houseMotto =
    typeof obj.houseMotto === "string" ? obj.houseMotto.slice(0, 60) : "吹着海风发发呆，有事敲门找我呀";
  return {
    version: 1,
    activeRoom,
    scenePreset,
    roomTheme: obj.roomTheme,
    timeOverride: obj.timeOverride,
    lastVisitedAt: obj.lastVisitedAt ?? null,
    wakeUpSeenDate: obj.wakeUpSeenDate ?? null,
    notes,
    goals,
    petCount: obj.petCount,
    houseMotto,
    guestbook,
    mailboxNotes,
  };
}

export function worldArchive(storage: LocalStorage, report: (message: string | null) => void) {
  let writable = false;
  let pending: WorldState | undefined;
  let writing: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load(): Promise<WorldState | null> {
    writable = false;
    try {
      const raw = await storage.getItem(WORLD_STORAGE_KEY);
      writable = true;
      return raw === null ? null : readWorldState(raw);
    } catch {
      writable = true;
      report("小屋状态未能完整恢复，已为你打开默认布置。");
      return null;
    }
  }

  async function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (writing) return writing;
    writing = (async () => {
      while (pending) {
        const current = pending;
        pending = undefined;
        try {
          await storage.setItem(WORLD_STORAGE_KEY, JSON.stringify(current));
          report(null);
        } catch {
          report("小屋状态暂时未能保存到本机。");
        }
      }
    })().finally(() => {
      writing = undefined;
    });
    return writing;
  }

  function save(next: WorldState): void {
    if (!writable) return;
    pending = next;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      void flush();
    }, 200);
  }

  return { load, save, flush };
}
