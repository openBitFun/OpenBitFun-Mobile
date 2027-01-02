import {
  computed,
  effect,
  Keyboard,
  keyboardFrame,
  lifecycle,
  platform,
  safeArea,
  reduceMotion,
  signal,
  View,
  WebView,
  windowSize,
  type WebViewRef,
} from "nsh";
import { Button } from "nsh/base";
import { BackHandler } from "nsh/mobile";
import { windowLayout } from "../domain/windowLayout.ts";
import { cartridgeArt } from "../world/cartridges";
import { CabinPins } from "../components/CabinPins";
import { BifangAvatar } from "../components/BifangCompanion";
import { CharacterCreatorOverlay, creatorDrawerHeight } from "../components/CharacterCreatorOverlay";
import { CommunityNpcCard } from "../components/CommunityNpcCard";
import { CommunitySheet, type CommunityTabKey } from "../components/CommunitySheet";
import { NativeIslandView } from "../components/NativeIslandView";
import { PetInteractBar } from "../components/PetInteractBar";
import { MessageNotifications } from "../components/MessageNotifications";
import { IslandQuickChat } from "../components/IslandQuickChat";
import { createIslandChat } from "./islandChat";
import { MessengerScreen } from "./MessengerScreen";
import { createPhoneTransition } from "../components/PhoneOverlay";
import { WorldHubSheet } from "../components/WorldHubSheet";
import { WorldInteractSheet } from "../components/WorldInteractSheets";
import { WorldSplashOverlay } from "../components/WorldSplashOverlay";
import { createPetReplies, type PetActionKind } from "../domain/petReactions.ts";
import { pendingApprovals } from "../domain/attention";
import {
  activeCommunityMilestone,
  pendingCommunityProposals,
  totalCommunityUnread,
} from "../domain/communityWorld.ts";
import { resolvePeerPresences } from "../domain/worldPresence.ts";
import {
  boardNotes,
  type CabinMarkers,
  type CabinCue,
  greetingForTime,
  resolveTimeOfDay,
  type AppToWorldMessage,
  type RoomId,
  type WorldDialogueMode,
  type WorldInteractTarget,
  type WorldSpace,
  type WorldToAppMessage,
} from "../domain/world.ts";
import {
  appState,
  archiveReady,
  authState,
  avatarCreated,
  cabinCue,
  changeActiveRoom,
  chatReady,
  communityImIndex,
  communitySnapshot,
  communityStatus,
  loadCommunityIssues,
  completeAvatarCreation,
  currentHousePlate,
  currentWorldSnapshot,
  deviceListStatus,
  enterFriendCabin,
  hapticSelection,
  leaveFriendCabin,
  activeConversationId,
  petBifangInWorld,
  playerCharacter,
  refreshCommunityChat,
  refreshCommunitySnapshot,
  restoreCommunity,
  communityRestore,
  setPlayerCharacter,
  setWorldDialogueMode,
  setWorldSpace,
  syncWorldRemoteSessions,
  totalPhoneBadgeCount,
  unreadGuestbookCount,
  unreadMailboxCount,
  visitingHost,
  worldDialogueMode,
  worldGreetingDue,
  worldSpace,
  worldState,
  type PhoneTabKey,
} from "../store";
import { ControlIcon, Copy } from "../ui";
import { navigation, openChat } from "../navigation";
import { BIFANG_COLORS, resolvePlayerStylePayload, type PlayerCharacter } from "../domain/appearance.ts";
import { Cabin, type NativeAgentMarker } from "../ext/bifang-world/Cabin";
import { nativeCabinEnabled } from "../world/nativeCabin";
import { WORLD_SCENE_HTML } from "../world/sceneHtml.generated";

const ROOMS: readonly { key: RoomId; label: string }[] = [
  { key: "cabin", label: "小屋" },
  { key: "studio", label: "工作室" },
  { key: "garden", label: "花园" },
];

export function WorldScreen(p: { islandView?: typeof NativeIslandView } = {}) {
  const IslandView = p.islandView ?? NativeIslandView;
  let webViewRef: WebViewRef | undefined;
  const webReady = signal(false);
  const webError = signal<string | null>(null);
  const activeSheet = signal<Exclude<WorldInteractTarget, "bifang"> | null>(null);
  const hubOpen = signal(false);
  const communityOpen = signal(false);
  const communityTab = signal<CommunityTabKey>("members");
  const communityChatSpace = signal<string>("lobby");
  const selectedCommunityNpc = signal<string | null>(null);
  const focusAgentSeq = signal({ id: "", seq: 0 });
  const attentionClock = signal(Date.now());
  const replyToPet = createPetReplies();
  const markers = signal<{ positions: CabinMarkers; aspect?: number } | null>(null);
  const traveling = signal(false);
  const nativeFailed = signal(false);
  const nativeReady = signal(false);
  const islandStage = signal<"loading" | "slow" | "ready" | "web">("loading");
  const gpuReady = () => islandStage() === "ready";
  const petSeq = signal({ seq: 0, celebrate: false });
  const petActionSeq = signal<{ seq: number; kind: PetActionKind }>({ seq: 0, kind: "pet" });
  const petBarOpen = signal(false);
  const photoMode = signal(false);
  // The inbox is usable before the player ever needs a native surface or WebGL.
  const worldStarted = signal(false);
  const phone = createPhoneTransition("open");
  const phonePhase = phone.phase;
  const phoneTab = signal<PhoneTabKey>("im");
  const phoneSpace = signal<string | null>(null);
  const creatorOpen = signal(false);
  const creatorFirstTime = signal(false);
  const creatorCloseup = signal(true);
  const creatorWalk = signal(false);
  function setCreatorCloseup(closeup: boolean) {
    creatorCloseup.set(closeup);
    if (closeup) creatorWalk.set(false);
  }
  const creatorBackup = signal<PlayerCharacter | null>(null);
  const firstTimeCreatorTriggered = signal(false);
  const splashDismissed = signal(false);
  const spaceTransition = signal<"to-island" | "to-cabin" | null>(null);
  const introSeq = signal({ seq: 0, immediate: false });
  let nextPetSeq = 0;
  let nextPetActionSeq = 0;
  let nextIntroSeq = 0;
  let transitionTimer: ReturnType<typeof setTimeout> | undefined;
  const closeUp = signal(false);
  const islandOverview = signal(false);
  const nativePet = signal(0);
  const nativeCue = signal<CabinCue | null>(null);
  const nativeAgentMarkers = signal<NativeAgentMarker[]>([]);
  const bubble = signal("");
  const useCabin = computed(() => nativeCabinEnabled && !nativeFailed());
  const useNativeIsland = computed(() => !useCabin() && platform.os !== "web" && islandStage() !== "web");
  // Frame the avatar behind the opaque splash, before the first GPU draw.
  const firstAvatar = computed(() => useNativeIsland() && archiveReady() && !firstTimeCreatorTriggered() && !avatarCreated());
  const creatorCamera = () => creatorOpen() || firstAvatar();
  const sceneReady = () => useCabin() ? nativeReady() : useNativeIsland() ? gpuReady() : webReady() && !webError();
  const splashHoldDone = signal(reduceMotion());
  const covered = computed(() =>
    !webError() && (!splashHoldDone() || !sceneReady() || (!useNativeIsland() && !traveling() && !markers())),
  );
  const introChromeReady = signal(reduceMotion());
  let introTriggered = false;
  let introChromeTimer: ReturnType<typeof setTimeout> | undefined;

  // Hold the splash only on the first trip to the island.
  effect(() => {
    if (!worldStarted() || splashHoldDone()) return;
    const timer = setTimeout(() => splashHoldDone.set(true), 850);
    return () => clearTimeout(timer);
  });

  // First-launch game-like 3D Character Creator (one-shot until confirmed).
  effect(() => {
    if (!worldStarted() || phonePhase() !== "closed" || !firstAvatar() || !splashDismissed() || covered() || creatorOpen()) return;
    creatorFirstTime.set(true);
    setCreatorCloseup(true);
    creatorBackup.set({ ...playerCharacter() });
    creatorOpen.set(true);
    firstTimeCreatorTriggered.set(true);
  });

  function openCharacterCreator(firstTime = false) {
    hapticSelection();
    activeSheet.set(null);
    hubOpen.set(false);
    petBarOpen.set(false);
    selectedCommunityNpc.set(null);
    closeUp.set(false);
    islandOverview.set(false);
    photoMode.set(false);
    creatorFirstTime.set(firstTime);
    setCreatorCloseup(true);
    creatorBackup.set({ ...playerCharacter() });
    creatorOpen.set(true);
  }

  function confirmCharacterCreator() {
    completeAvatarCreation();
    creatorOpen.set(false);
    creatorFirstTime.set(false);
    creatorBackup.set(null);
    nextPetActionSeq += 1;
    petActionSeq.set({ seq: nextPetActionSeq, kind: "wave" });
    bubble.set("新造型超好看！点右下角「消息」随时看消息哦～");
  }

  function cancelCharacterCreator() {
    const snapChar = creatorBackup();
    if (snapChar) setPlayerCharacter(snapChar);
    creatorOpen.set(false);
    creatorFirstTime.set(false);
    creatorBackup.set(null);
  }

  function islandFrameSubmitted() {
    if (useNativeIsland()) islandStage.set("ready");
  }

  function useLightScene() {
    if (islandStage() === "slow") islandStage.set("web");
  }

  function retryScene() {
    webReady.set(false);
    markers.set(null);
    webError.set(null);
    if (islandStage() === "web") islandStage.set("loading");
  }

  effect(() => {
    if (webError()) traveling.set(false);
  });

  // Cold first frame can include shader compilation. Only wait in foreground.
  effect(() => {
    if (!worldStarted() || !useCabin() || nativeReady() || lifecycle() !== "active") return;
    const timeout = setTimeout(() => nativeFailed.set(true), 5000);
    return () => clearTimeout(timeout);
  });
  effect(() => {
    if (!worldStarted()) return;
    if (useCabin()) {
      webReady.set(false);
      webViewRef = undefined;
    } else {
      nativeReady.set(false);
      closeUp.set(false);
      nativePet.set(0);
      nativeCue.set(null);
      nativeAgentMarkers.set([]);
      bubble.set("");
    }
  });
  effect(() => {
    if (!bubble()) return;
    const timer = setTimeout(() => bubble.set(""), 2350);
    return () => clearTimeout(timer);
  });

  const state = () => appState();
  const snap = computed(() => {
    const base = currentWorldSnapshot(Math.max(Date.now(), attentionClock()), cartridgeArt());
    const vh = visitingHost();
    if (vh?.avatar) {
      return {
        ...base,
        bifang: {
          ...base.bifang,
          avatar: vh.avatar,
        },
      };
    }
    return base;
  });
  const eligibleDeviceIds = computed(() =>
    state().devices
      .filter(device => device.online && device.awarenessEnabled !== false && device.compatible !== false)
      .map(device => device.id)
      .sort()
      .join(","),
  );
  const approvals = computed(() => pendingApprovals(state(), Math.max(Date.now(), attentionClock())));
  const unreadDirectCount = () =>
    state().conversations.reduce((sum, c) => (c.kind === "direct" ? sum + (c.unreadCount || 0) : sum), 0);

  effect(() => {
    const auth = authState();
    if (
      lifecycle() !== "active" ||
      !auth.signedIn ||
      auth.requiresDeviceAuthorization ||
      deviceListStatus() !== "ready" ||
      !eligibleDeviceIds()
    ) {
      return;
    }
    queueMicrotask(() => { void syncWorldRemoteSessions(); });
    const timer = setInterval(() => {
      void syncWorldRemoteSessions();
    }, 12_000);
    return () => clearInterval(timer);
  });

  effect(() => {
    if (worldStarted() && phonePhase() !== "open" && lifecycle() === "active" && communitySnapshot()?.issuesDeferred) {
      queueMicrotask(() => { void loadCommunityIssues(); });
    }
  });

  let lastCommunityFgRefresh = 0;
  effect(() => {
    if (lifecycle() !== "active") return;
    if (communityRestore() === "unavailable") {
      const retry = setTimeout(() => { void restoreCommunity(); }, 5000);
      return () => clearTimeout(retry);
    }
    if (!communityStatus().connected) return;
    if (Date.now() - lastCommunityFgRefresh > 4000) {
      lastCommunityFgRefresh = Date.now();
      queueMicrotask(() => { void refreshCommunitySnapshot({ silent: true }); });
    }
    const timer = setInterval(() => {
      lastCommunityFgRefresh = Date.now();
      void refreshCommunitySnapshot({ silent: true });
    }, 10_000);
    return () => clearInterval(timer);
  });

  effect(() => {
    if (lifecycle() !== "active") return;
    const now = Math.max(Date.now(), attentionClock());
    const nextHour = new Date(now);
    nextHour.setMinutes(60, 0, 0);
    const next = Math.min(nextHour.getTime(), approvals()[0]?.liveApproval.expiresAt ?? Infinity,
      ...state().approvals.filter(a => a.status === "pending" && a.expiresAt > now).map(a => a.expiresAt),
      // Conversation, delegation and delivery encounters are short-lived
      // visual signals too. Wake the snapshot at expiry so both renderers
      // remove their line or bubble without waiting for an hour.
      ...(worldStarted() ? snap().encounters.map(encounter => encounter.expiresAt).filter(expiresAt => expiresAt > now) : []));
    const timer = setTimeout(() => attentionClock.set(Date.now()), Math.max(1, next - now + 1));
    return () => clearTimeout(timer);
  });

  function sendToWorld(msg: AppToWorldMessage) {
    if (useCabin()) {
      if (msg.type === "trigger_pet" || msg.type === "trigger_celebrate") {
        const id = Math.abs(nativePet()) + 1;
        nativePet.set(msg.type === "trigger_celebrate" ? -id : id);
        bubble.set(msg.speech ?? "");
      }
      return;
    }
    if (useNativeIsland()) {
      if (msg.type === "trigger_pet" || msg.type === "trigger_celebrate") {
        nextPetSeq += 1;
        petSeq.set({ seq: nextPetSeq, celebrate: msg.type === "trigger_celebrate" });
        if (msg.speech) bubble.set(msg.speech);
      } else if (msg.type === "play_intro") {
        nextIntroSeq += 1;
        introSeq.set({ seq: nextIntroSeq, immediate: reduceMotion() });
      }
      return;
    }
    if (!webReady() || !webViewRef) return;
    try {
      webViewRef.postMessage(JSON.stringify(msg));
    } catch {
      // WebView may be detaching or unavailable in headless tests
    }
  }

  const shortLandscape = computed(
    () => (platform.os === "ios" || platform.os === "android") && windowLayout(windowSize()).shortLandscape,
  );

  function targetVisibleRatio(): number {
    if (creatorCamera()) return Math.max(0.32, 1 - creatorDrawerHeight() / Math.max(1, windowSize().height));
    if (shortLandscape()) return 0.96;
    if ((!activeSheet() && keyboardFrame().height > 0) || worldDialogueMode() === "veil") return 0.34;
    return useCabin() ? 0.94 : 0.92;
  }

  // A sheet obscures the wall and pauses the native surface. Only consume
  // the cue once the user can see the full sequence in the cabin.
  effect(() => {
    const event = cabinCue();
    if (!event || lifecycle() !== "active" || worldState().activeRoom !== "cabin" ||
        !sceneReady() || traveling() || activeSheet() || hubOpen() || closeUp() ||
        worldDialogueMode() === "veil" || keyboardFrame().height) return;
    const { seq, kind, slot, color } = event;
    const cue = { seq, kind, slot, color };
    if (useCabin()) nativeCue.set(cue);
    else sendToWorld({ type: "cabin_cue", cue });
    cabinCue.set(null);
  });

  // Sync full snapshot to 3D diorama
  effect(() => {
    if (!webReady()) return;
    sendToWorld({ type: "sync_snapshot", snapshot: snap() });
  });

  // Sync camera framing smoothly across ambient / veil / clean
  effect(() => {
    const ratio = targetVisibleRatio();
    if (!webReady()) return;
    sendToWorld({ type: "set_stage_framing", visibleRatio: ratio });
  });

  effect(() => {
    if (phonePhase() === "closed" && shortLandscape() && keyboardFrame().height > 0) Keyboard.dismiss();
  });

  const inWorld = () => worldStarted() && phonePhase() === "closed" && !communityOpen();
  const sceneVisible = () => inWorld() && !covered() && !webError() && !creatorCamera();
  const islandAvailable = () => sceneVisible() && !photoMode() && !hubOpen() && !activeSheet() && !shortLandscape();
  const quick = createIslandChat(islandAvailable, space => openPhone("im", space));
  const worldControls = () => islandAvailable() && !quick.current();
  const topControls = () => sceneVisible() && introChromeReady() && !quick.current() && !photoMode() && !hubOpen() && !activeSheet();
  function openQuick(space: string, replyId?: string, mentionId?: string) {
    hapticSelection();
    selectedCommunityNpc.set(null);
    petBarOpen.set(false);
    quick.open(space, replyId, mentionId);
  }

  // A pushed full-screen route can leave the home surface mounted.
  const worldPaused = computed(() => lifecycle() !== "active" ||
    navigation.routes().at(-1)?.name !== "home" ||
    hubOpen() || !!activeSheet() || communityOpen() || !!quick.current() || phonePhase() === "open");

  // A cold Metal surface may still be compiling shaders after five seconds.
  // Keep it mounted so a late first frame can complete the same visit.
  effect(() => {
    if (!worldStarted() || worldPaused() || !useNativeIsland() || islandStage() !== "loading") return;
    const timer = setTimeout(() => {
      if (!worldPaused() && islandStage() === "loading") {
        islandStage.set(platform.os === "ios" ? "slow" : "web");
      }
    }, 5000);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (!worldStarted() || worldPaused() || useCabin() || useNativeIsland() || webError() || markers()) return;
    const timer = setTimeout(() => webError.set("场景加载超时"), 15000);
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (!webReady()) return;
    sendToWorld({ type: "set_paused", paused: worldPaused() });
  });

  // Celebrate when AI model or remote host connects
  let wasModelReady = chatReady("primary");
  effect(() => {
    const ready = chatReady("primary");
    if (ready && !wasModelReady && sceneReady()) {
      queueMicrotask(() => {
        sendToWorld({ type: "trigger_celebrate", speech: "模型接通啦！点下方「说一句」就能和我聊天啦～" });
      });
    }
    wasModelReady = ready;
  });

  const animatePhone = () => useNativeIsland() && gpuReady() && !reduceMotion();

  function openPhone(tab: PhoneTabKey = "im", chatSpace?: string) {
    quick.close();
    hapticSelection();
    selectedCommunityNpc.set(null);
    petBarOpen.set(false);
    photoMode.set(false);
    activeSheet.set(null);
    hubOpen.set(false);
    communityOpen.set(false);
    phoneSpace.set(tab === "im" ? chatSpace ?? null : null);
    phoneTab.set(tab);
    phone.open(animatePhone() && !covered());
  }

  function closePhone() {
    if (keyboardFrame().height > 0) Keyboard.dismiss();
    worldStarted.set(true);
    phone.close(animatePhone() && !covered());
  }

  if (platform.os === "android") {
    BackHandler.on("press", () => {
      if (phonePhase() !== "closed" || navigation.routes().length !== 1) return false;
      if (quick.current()) { quick.close(); return true; }
      if (selectedCommunityNpc()) { selectedCommunityNpc.set(null); return true; }
      if (creatorOpen()) cancelCharacterCreator();
      openPhone();
      return true;
    });
  }

  // Bridge legacy openChat() calls (`worldDialogueMode === "veil"`) straight into the Phone OS assistant tab.
  effect(() => {
    if (worldDialogueMode() === "veil") {
      queueMicrotask(() => {
        setWorldDialogueMode("ambient");
        openPhone("assistant");
      });
    }
  });

  function openCommunity(tab: CommunityTabKey = "members", chatSpace?: string) {
    if (useNativeIsland()) {
      if (tab === "lobby") {
        openPhone("im", chatSpace ?? "lobby");
      } else {
        communityTab.set(tab);
        openPhone("community", chatSpace);
      }
      return;
    }
    selectedCommunityNpc.set(null);
    if (chatSpace) communityChatSpace.set(chatSpace);
    communityTab.set(tab);
    communityOpen.set(true);
    if (tab === "lobby") {
      void refreshCommunityChat(chatSpace ?? communityChatSpace(), true);
    }
  }

  function focusIslandAgent(agentId: string) {
    islandOverview.set(false);
    focusAgentSeq.set({ id: agentId, seq: focusAgentSeq().seq + 1 });
  }

  function locateCommunityAgent(agentId: string, room: RoomId) {
    communityOpen.set(false);
    if (activeRoom() !== room) {
      closeUp.set(false);
      bubble.set("");
      changeActiveRoom(room);
      sendToWorld({ type: "set_room", room });
    }
    selectedCommunityNpc.set(agentId);
    focusIslandAgent(agentId);
  }

  function openAgent(agentId: string) {
    if (agentId.startsWith("community:")) {
      hapticSelection();
      selectedCommunityNpc.set(agentId);
      focusIslandAgent(agentId);
      return;
    }
    const agent = snap().agents.find(item => item.id === agentId);
    if (agent?.sessionId) {
      navigation.push({ name: "session", id: agent.sessionId });
      return;
    }
    const thread = state().conversations.find(item => item.participantIds.includes(agent?.agentId ?? agentId));
    openChat(thread?.id ?? "primary");
  }

  function interactionSpeech(kind: PetActionKind) {
    const { environment, bifang } = snap();
    return replyToPet(kind, environment.timeOfDay, bifang.mood);
  }

  function triggerPet(customSpeech?: string) {
    const speech = customSpeech ?? interactionSpeech("pet");
    petBifangInWorld();
    sendToWorld({ type: "trigger_pet", speech });
  }

  function performPetAction(kind: PetActionKind, greeting?: string) {
    const speech = greeting ?? interactionSpeech(kind);
    petBifangInWorld();
    nextPetActionSeq += 1;
    petActionSeq.set({ seq: nextPetActionSeq, kind });
    bubble.set(speech);
  }

  function transitionToSpace(next: WorldSpace) {
    if (worldSpace() === next || spaceTransition()) return;
    hapticSelection();
    selectedCommunityNpc.set(null);
    petBarOpen.set(false);
    photoMode.set(false);
    closeUp.set(false);
    islandOverview.set(false);
    bubble.set("");
    if (keyboardFrame().height > 0) Keyboard.dismiss();
    if (worldDialogueMode() === "veil") setWorldDialogueMode("ambient");
    const kind = next === "island" ? "to-island" : "to-cabin";
    spaceTransition.set(kind);
    if (transitionTimer) clearTimeout(transitionTimer);
    transitionTimer = setTimeout(() => {
      setWorldSpace(next);
      setTimeout(() => {
        spaceTransition.set(null);
        transitionTimer = undefined;
      }, 180);
    }, 240);
  }

  function handleRoomSelect(room: RoomId) {
    if (room === worldState().activeRoom) return;
    selectedCommunityNpc.set(null);
    if (useCabin()) {
      traveling.set(!!markers() && sceneReady());
      markers.set(null);
    }
    closeUp.set(false);
    bubble.set("");
    nativeAgentMarkers.set([]);
    if (webError()) {
      webReady.set(false);
      webError.set(null);
    }
    changeActiveRoom(room);
    sendToWorld({ type: "set_room", room });
    if (keyboardFrame().height > 0) Keyboard.dismiss();
    if (worldDialogueMode() === "veil") setWorldDialogueMode("ambient");
  }

  function travel(room: RoomId) {
    if (traveling()) return;
    hapticSelection();
    handleRoomSelect(room);
  }

  function handleBackgroundTap() {
    if (keyboardFrame().height > 0) {
      Keyboard.dismiss();
      return;
    }
    if (selectedCommunityNpc()) {
      selectedCommunityNpc.set(null);
      return;
    }
    if (petBarOpen()) {
      petBarOpen.set(false);
      return;
    }
    if (worldDialogueMode() === "veil") {
      setWorldDialogueMode("clean");
    }
  }

  // Trigger the 3D aerial-to-follow intro swoop the first time the scene reveals.
  effect(() => {
    if (!worldStarted() || covered() || webError() || introTriggered) return;
    introTriggered = true;
    if (!reduceMotion() && !useCabin() && !creatorCamera()) {
      queueMicrotask(() => {
        sendToWorld({ type: "play_intro" });
      });
      introChromeTimer = setTimeout(() => {
        introChromeTimer = undefined;
        introChromeReady.set(true);
      }, 1350);
    } else {
      queueMicrotask(() => {
        introChromeReady.set(true);
      });
    }
  });

  effect(() => {
    return () => {
      if (introChromeTimer !== undefined) {
        clearTimeout(introChromeTimer);
        introChromeTimer = undefined;
      }
      if (transitionTimer !== undefined) {
        clearTimeout(transitionTimer);
        transitionTimer = undefined;
      }
      phone.dispose();
    };
  });

  effect(() => {
    if (phonePhase() !== "closed" || !sceneReady() || creatorCamera() || !introChromeReady() || !worldGreetingDue()) return;
    const timer = setTimeout(() => {
      worldGreetingDue.set(false);
      const greeting = greetingForTime(resolveTimeOfDay(worldState().timeOverride));
      sendToWorld({ type: "trigger_pet", speech: `${greeting}～` });
    }, 420);
    return () => clearTimeout(timer);
  });

  function handleWorldMessage(raw: string) {
    if (useCabin() || useNativeIsland()) return;
    let msg: WorldToAppMessage;
    try {
      msg = JSON.parse(raw) as WorldToAppMessage;
    } catch {
      return;
    }
    switch (msg.type) {
      case "markers":
        if (worldState().activeRoom === msg.room && msg.positions &&
            [msg.positions.corkboard, msg.positions.workbench, msg.positions.bookshelf,
             msg.positions.leftExit, msg.positions.rightExit]
              .every(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))) {
          // A WKWebView can have a shorter CSS viewport than its NSH host.
          traveling.set(false);
          markers.set({ positions: msg.positions, aspect: msg.aspect });
        }
        break;
      case "world_ready": {
        webReady.set(true);
        sendToWorld({ type: "sync_snapshot", snapshot: snap() });
        sendToWorld({ type: "set_stage_framing", visibleRatio: targetVisibleRatio() });
        sendToWorld({ type: "set_paused", paused: worldPaused() });
        break;
      }
      case "interact":
        if (msg.target === "bifang") {
          triggerPet();
          return;
        }
        activeSheet.set(msg.target);
        break;
      case "agent_interact": {
        openAgent(msg.agentId);
        break;
      }
      case "bifang_pet":
        triggerPet();
        break;
      case "background_tap":
        handleBackgroundTap();
        break;
      case "dispatch_agent":
        bubble.set(`已向指挥台派发任务：${msg.prompt}`);
        openChat("primary");
        break;
    }
  }

  const cabinRoom = computed(() => {
    const env = snap().environment;
    const desk = snap().workstation;
    return {
      place: env.activeRoom,
      preset: env.scenePreset,
      reduce: reduceMotion(),
      stage: env.plantStage,
      online: desk.onlineDevicesCount > 0,
      monitor: desk.pendingApprovalsCount ? "waiting" : desk.runningSessionsCount || snap().bifang.activity === "working" ? "running" : desk.modelReady ? "ready" : "",
      cartridge: desk.cartridge,
      radio: desk.radio,
      mail: desk.waitingCount ? "waiting" : desk.runningCount ? "running" : desk.draftCount ? "draft" : "",
      period: env.timeOfDay,
      bedtime: env.bedtime,
      delivered: desk.artifactCount > 0,
      theme: env.roomTheme,
      day: env.dayOfMonth,
      weekday: Math.max(0, "日一二三四五六".indexOf(env.weekdayLabel.slice(-1))),
      notes: env.notes.map(({ color, done }) => ({ color, done })),
    };
  });
  const activeRoom = () => worldState().activeRoom;
  const isIOS = platform.os === "ios";
  const glassFallbackClass = isIOS ? "bg-card/75" : "bg-card/85 border border-border/70";
  const glassStyle = isIOS ? { glassEffect: "regular" as const, overflow: "hidden" as const } : undefined;
  const moodDotClass = () => {
    const mood = snap().bifang.mood;
    if (mood === "awaiting") return "bg-obf-warning-ink";
    if (mood === "running") return "bg-obf-brand-dot";
    if (mood === "done") return "bg-obf-success";
    return null;
  };
  const agentMarkerDotClass = (activity: string) => {
    if (activity === "awaiting_approval") return "bg-obf-warning-ink";
    if (activity === "failed") return "bg-obf-warning-ink";
    if (activity === "offline" || activity === "sleeping") return "bg-secondary";
    if (activity === "celebrating") return "bg-obf-success";
    if (activity === "working" || activity === "delegating") return "bg-obf-brand-dot";
    return "bg-obf-link";
  };
  const hasCommunityApproval = () =>
    !!communitySnapshot()?.jobs.some(j => j.state === "approval" || j.permission);
  const pendingAdminProposalCount = () =>
    communitySnapshot()?.admin ? pendingCommunityProposals(communitySnapshot()).length : 0;
  const communityOnlineCount = () =>
    communitySnapshot()?.users.filter(u => u.online && !u.removed).length ?? 0;
  const communityUnread = () => totalCommunityUnread(communityImIndex());
  const peerPresences = computed(() =>
    resolvePeerPresences(communitySnapshot(), quick.activity().speech, Math.max(Date.now(), attentionClock())),
  );
  const selectedPeerId = () => selectedCommunityNpc()?.slice("community:".length) ?? "";
  const hasAttentionDot = () =>
    approvals().length > 0 || unreadDirectCount() > 0 || hasCommunityApproval() || pendingAdminProposalCount() > 0 || communityUnread() > 0;

  return <View class="flex-1 bg-background" style={{ position: "relative" }}>
    {worldStarted() ? <View testID="world-stage" class="absolute inset-0">
    {/* Full-screen 3D isometric diorama canvas */}
    <View class="absolute inset-0">
      {useCabin() ? (
        <Cabin
          near={closeUp() && targetVisibleRatio() > 0.34}
          room={cabinRoom()}
          suspended={worldPaused() || worldDialogueMode() === "veil" || keyboardFrame().height > 0}
          night={snap().environment.timeOfDay === "night" || snap().environment.timeOfDay === "evening"}
          sleeping={snap().bifang.mood === "sleeping"}
          mood={snap().bifang.mood}
          smooth={snap().bifang.finish === "smooth"}
          color={BIFANG_COLORS.find(c => c.key === snap().bifang.color)?.hex}
          pet={nativePet()}
          cue={nativeCue()}
          agents={snap().agents}
          encounters={snap().encounters}
          ratio={targetVisibleRatio()}
          onReady={() => nativeReady.set(true)}
          onMarkers={(positions, room) => {
            if (!useCabin() || room !== activeRoom()) return;
            markers.set({ positions });
            traveling.set(false);
          }}
          onAgentMarkers={agents => nativeAgentMarkers.set(agents)}
          onPet={() => triggerPet()}
          onAgentInteract={openAgent}
          onInteract={target => {
            if (target === "background") handleBackgroundTap();
            else if (target === "agent") return;
            else activeSheet.set(target);
          }}
        />
      ) : useNativeIsland() ? (
        <IslandView
          snapshot={snap()}
          sceneSpace={worldSpace()}
          ratio={targetVisibleRatio()}
          paused={worldPaused()}
          cameraMode={creatorCamera()
            ? (creatorCloseup() ? "creator-face" : "creator")
            : (closeUp() || photoMode()) && targetVisibleRatio() > 0.34 ? "closeup"
            : worldSpace() === "island" && islandOverview() ? "aerial" : "follow"}
          phoneActive={phonePhase() !== "closed"}
          phoneRaised={animatePhone() && (phonePhase() === "raising" || phonePhase() === "open")}
          onPhoneReady={phone.ready}
          onPhoneClosed={phone.closed}
          creatorWalk={creatorOpen() && creatorWalk()}
          playerStyle={resolvePlayerStylePayload(playerCharacter())}
          petSeq={petSeq()}
          petActionSeq={petActionSeq()}
          doorplateNumber={visitingHost()?.houseNumber ?? currentHousePlate().number}
          mailboxAlert={!visitingHost() && unreadMailboxCount() > 0}
          guestbookAlert={!visitingHost() && unreadGuestbookCount() > 0}
          introSeq={introSeq()}
          focusAgentSeq={focusAgentSeq()}
          selectedAgentId={selectedCommunityNpc()}
          peerSpeech={quick.activity().speech}
          peerBadges={quick.activity().badges}
          onReply={id => openQuick("lobby", id)}
          peerPresences={peerPresences()}
          speech={bubble()}
          showOverlays={sceneVisible() && !quick.current() && !photoMode() && !hubOpen() && !activeSheet() && !keyboardFrame().height}
          onReady={islandFrameSubmitted}
          onPet={() => {
            if (visitingHost()) {
              const vh = visitingHost()!;
              performPetAction("wave",
                vh.online
                  ? `你好呀，我是 ${vh.name} 的毕方！欢迎来串门～`
                  : `${vh.name} 暂时不在，我替 TA 招呼你，点茶几留言本留个章吧～`,
              );
              return;
            }
            performPetAction("pet");
            if (!photoMode()) petBarOpen.set(true);
          }}
          onPlayerInteract={() => {
            hapticSelection();
            bubble.set(worldSpace() === "island"
              ? "点地面走过去，拖动画面可以环顾小岛。"
              : "点右下角「消息」随时看消息，或点木门去小岛逛逛～");
          }}
          onAgentInteract={openAgent}
          onInteract={target => {
            if (target === "background") {
              handleBackgroundTap();
              return;
            }
            if (target === "door") {
              if (visitingHost()) leaveFriendCabin();
              transitionToSpace("island");
              return;
            }
            if (target === "mirror" && visitingHost()) {
              hapticSelection();
              bubble.set("这是好友的穿衣镜哦，回自己小屋再换装吧～");
              return;
            }
            if (target === "meeting") {
              openQuick("lobby");
              return;
            }
            if (target === "corkboard" && communityStatus().connected) {
              hapticSelection();
              openCommunity("issues");
              return;
            }
            if (target === "plant" && worldSpace() === "island" && communityStatus().connected) {
              const cSnap = communitySnapshot();
              if (cSnap && activeCommunityMilestone(cSnap)) {
                hapticSelection();
                openCommunity("roadmap");
                return;
              }
            }
            if (target === "radio" && communityStatus().connected) {
              const unreadDm = communityImIndex().find(
                item => item.space.startsWith("dm:") && item.newest > item.read,
              );
              if (unreadDm) {
                openQuick(unreadDm.space);
                return;
              }
            }
            activeSheet.set(target);
          }}
        />
      ) : webError() ? (
        <View class="flex-1 items-center justify-center px-8 pb-40 gap-3 bg-muted">
          <BifangAvatar size={64} mood={snap().bifang.mood} showOrb/>
          <Copy bold size={16}>毕方小屋</Copy>
          <Copy size={12} muted class="text-center">
            场景暂时无法加载（{webError()}）
          </Copy>
          <Button testID="world-recover" class="min-h-11 px-4 justify-center rounded-full bg-card"
            onPress={() => {
              if (activeRoom() !== "cabin") handleRoomSelect("cabin");
              retryScene();
            }}>
            <Copy bold>{activeRoom() === "cabin" ? "重新加载" : "回小屋"}</Copy>
          </Button>
        </View>
      ) : (
        <View testID={webReady() ? "world-web-ready" : "world-web-loading"} class="flex-1">
          <WebView
            ref={node => { webViewRef = node; }}
            html={WORLD_SCENE_HTML}
            scrollable={false}
            zoomable={false}
            onMessage={e => handleWorldMessage(e.data)}
            onError={e => { if (!useNativeIsland()) webError.set(e.message || e.code || "WebView unavailable"); }}
            style={{ flex: 1 }}
          />
        </View>
      )}
    </View>

    {useCabin() && (worldState().scenePreset ?? "cozy-cabin") !== "ai-office" && activeRoom() === "cabin" && sceneReady() && markers() && !closeUp() && !hubOpen() && !activeSheet() &&
     worldDialogueMode() === "ambient" && !keyboardFrame().height && !bubble() ? (
      <CabinPins positions={markers()!.positions} aspect={markers()!.aspect} work={snap().workstation}
        todos={boardNotes(worldState()).filter(n => !n.done).length}
        visit={place => { hapticSelection(); activeSheet.set(place); }}/>
    ) : null}

    {useCabin() && bubble() ? (
      <View testID="world-pet-speech" class="absolute left-0 right-0 items-center px-10"
        style={{ pointerEvents: "none", top: safeArea().top + 60 }}>
        <View class="rounded-2xl bg-card/95 px-4 py-2">
          <Copy size={13} class="text-center">{bubble()}</Copy>
        </View>
      </View>
    ) : null}

    {useCabin() && nativeAgentMarkers().length && !traveling() && !closeUp() && !activeSheet() && !hubOpen() &&
      worldDialogueMode() !== "veil" && !keyboardFrame().height ? (
      <View class="absolute inset-0" style={{ pointerEvents: "none" }}>
        {nativeAgentMarkers().filter(marker => marker.y < 0.80).map(marker => (
          <View
            class="rounded-xl bg-card/90 border border-white/20 px-2 py-1"
            style={{
              position: "absolute",
              left: marker.x * windowSize().width - 44,
              top: marker.y * windowSize().height - 34,
              maxWidth: 110,
            }}>
            <View class="flex-row items-center gap-1">
              <View class={`h-1.5 w-1.5 rounded-full ${agentMarkerDotClass(marker.activity)}`}/>
              <Copy size={10} bold lines={1}>{marker.name}</Copy>
            </View>
            <Copy size={9} muted lines={1}>{marker.status}</Copy>
          </View>
        ))}
      </View>
    ) : null}

    {/* Never blend splash artwork over the first character editor frame. */}
    {!creatorOpen() && !webError() ? <WorldSplashOverlay
      visible={covered()}
      revealingAvatar={firstAvatar()}
      onHidden={() => splashDismissed.set(true)}
      onLightScene={islandStage() === "slow" ? useLightScene : undefined}
      subtitle={islandStage() === "slow" ? "正在准备 3D 场景，首次加载可能稍久…"
        : traveling() ? `前往${ROOMS.find(room => room.key === activeRoom())?.label ?? "小岛"}…`
        : worldSpace() === "cabin"
          ? "正在推开你的海景小屋…"
          : "正在唤醒你的海湾小岛…"}
      timeOfDay={snap().environment.timeOfDay}
      isStarlight={(worldState().scenePreset ?? "cozy-cabin") === "ai-office"}
    /> : null}

    {spaceTransition() ? (
      <View
        testID="world-space-transition"
        class="absolute inset-0 bg-background/95 items-center justify-center gap-2"
        style={{ pointerEvents: "none" }}>
        <Copy bold size={16}>
          {spaceTransition() === "to-island" ? "推开木门，走向海湾小岛…" : "回到你的海景小屋…"}
        </Copy>
      </View>
    ) : null}

    {photoMode() ? (
      <View
        style={{
          position: "absolute",
          bottom: Math.max(28, safeArea().bottom + 20),
          left: 0,
          right: 0,
          alignItems: "center",
          pointerEvents: "box-none",
        }}>
        <Button
          testID="world-exit-photo"
          onPress={() => { hapticSelection(); photoMode.set(false); closeUp.set(false); }}
          class={`h-10 rounded-full px-5 flex-row items-center gap-2 active:opacity-75 ${glassFallbackClass}`}
          style={glassStyle}>
          <ControlIcon name="close" size={14}/>
          <Copy size={13} bold>退出拍照特写</Copy>
        </Button>
      </View>
    ) : null}

    {traveling() ? <View testID="world-passage" class="absolute inset-0"/> : null}
    {/* Native iOS 26 Liquid Glass floating top chrome (single row, hides under sheets / photo mode) */}
    <View
      class="absolute left-0 right-0"
      style={{
        top: Math.max(12, safeArea().top + 8),
        paddingLeft: Math.max(16, safeArea().left + 8),
        paddingRight: Math.max(16, safeArea().right + 8),
        pointerEvents: topControls() ? "box-none" : "none",
        opacity: topControls() ? 1 : 0,
        transform: introChromeReady() || reduceMotion() ? "translateY(0px)" : "translateY(-14px)",
        transitionProperty: reduceMotion() ? "none" : "opacity, transform",
        transitionTimingFunction: "spring(260, 26)",
      }}>
      <View class="flex-row items-center justify-between gap-2" style={{ pointerEvents: "box-none" }}>
        <View class="flex-row items-center gap-1.5" style={{ pointerEvents: "box-none" }}>
          {worldSpace() === "cabin" ? (
            <Button
              testID="world-doorplate-pill"
              accessibilityLabel="小屋门牌"
              onPress={() => {
                hapticSelection();
                activeSheet.set("doorplate");
              }}
              class={`h-10 rounded-full px-3 flex-row items-center gap-1.5 active:opacity-70 ${glassFallbackClass}`}
              style={glassStyle}>
              <ControlIcon name="home" size={14} tone="link"/>
              <Copy size={12} bold lines={1}>
                {visitingHost()
                  ? `串门 · ${visitingHost()!.name} (${visitingHost()!.houseNumber})`
                  : currentHousePlate().number}
              </Copy>
              {!visitingHost() && (unreadMailboxCount() > 0 || unreadGuestbookCount() > 0) ? (
                <View class="h-1.5 w-1.5 rounded-full bg-obf-warning-ink"/>
              ) : null}
            </Button>
          ) : (
            <Button
              testID="world-community-pill"
              accessibilityLabel="OpenBitFun 社区"
              onPress={() => {
                hapticSelection();
                if (communityStatus().connected && communitySnapshot()) {
                  openCommunity(pendingAdminProposalCount() > 0 ? "issues" : "lobby");
                } else {
                  openCommunity("lobby");
                }
              }}
              class={`h-10 rounded-full px-3.5 flex-row items-center gap-2 active:opacity-70 ${glassFallbackClass}`}
              style={glassStyle}>
              <View class={`h-2 w-2 rounded-full ${
                communityStatus().connected && communitySnapshot()
                  ? (hasCommunityApproval() || pendingAdminProposalCount() > 0 ? "bg-obf-warning-ink" : "bg-obf-success")
                  : (moodDotClass() || "bg-obf-link")
              }`}/>
              <Copy size={12} bold lines={1}>
                {communityStatus().connected && communitySnapshot()
                  ? (hasCommunityApproval()
                      ? "待授权"
                      : pendingAdminProposalCount() > 0
                        ? `社区 · ${pendingAdminProposalCount()}`
                        : communityUnread() > 0
                          ? `社区 · ${communityUnread()}`
                          : `社区 · ${communityOnlineCount()}`)
                  : "社区"}
              </Copy>
            </Button>
          )}

          {useNativeIsland() ? (
            <Button
              testID="world-space-toggle"
              accessibilityLabel={visitingHost() ? "回我的小屋" : worldSpace() === "cabin" ? "出门去小岛" : "回小屋"}
              onPress={() => {
                if (visitingHost()) {
                  leaveFriendCabin();
                  bubble.set("回到自己的海景小屋啦～");
                  return;
                }
                transitionToSpace(worldSpace() === "cabin" ? "island" : "cabin");
              }}
              class={`h-10 rounded-full px-3 flex-row items-center gap-1.5 active:opacity-70 ${glassFallbackClass}`}
              style={glassStyle}>
              <Copy size={12} bold lines={1}>
                {visitingHost()
                  ? "回我的小屋"
                  : worldSpace() === "cabin"
                    ? (communityOnlineCount() > 0 ? `去小岛 · ${communityOnlineCount()}` : "去小岛")
                    : "回小屋"}
              </Copy>
            </Button>
          ) : null}
        </View>

        <View
          class={`h-10 rounded-full px-1 flex-row items-center gap-0.5 ${glassFallbackClass}`}
          style={glassStyle}>
          {((useCabin() && nativeReady()) || (useNativeIsland() && gpuReady())) && !traveling() && targetVisibleRatio() > 0.34 ? (
            <Button
              testID="world-camera"
              accessibilityLabel={closeUp() ? (worldSpace() === "island" ? "看小岛" : "看小屋") : "看毕方"}
              onPress={() => { hapticSelection(); islandOverview.set(false); closeUp.set(!closeUp()); }}
              class="h-9 w-9 rounded-full items-center justify-center active:opacity-55">
              <ControlIcon name={closeUp() ? "zoomOut" : "zoomIn"} size={18}/>
            </Button>
          ) : null}
          <Button
            testID="world-mirror-button"
            accessibilityLabel="换装与装修"
            onPress={() => {
              hapticSelection();
              activeSheet.set("mirror");
            }}
            class="h-9 w-9 rounded-full items-center justify-center active:opacity-55">
            <ControlIcon name="palette" size={18}/>
          </Button>
          <View class="w-[1px] h-4 bg-border/60"/>
          <Button
            testID="world-hub-button"
            accessibilityLabel="世界总览与设置"
            onPress={() => {
              Keyboard.dismiss();
              hapticSelection();
              hubOpen.set(true);
            }}
            class="h-9 w-9 rounded-full items-center justify-center active:opacity-55">
            <View style={{ position: "relative" }}>
              <ControlIcon name="menu" size={18}/>
              {hasAttentionDot() ? (
                <View
                  class="h-2 w-2 rounded-full bg-obf-warning-ink"
                  style={{ position: "absolute", top: -2, right: -3 }}
                />
              ) : null}
            </View>
          </Button>
        </View>
      </View>
    </View>

    {/* Island overview and phone controls */}
    {worldControls() && !keyboardFrame().height ? (
      <View
        style={{
          position: "absolute",
          left: Math.max(18, safeArea().left + 12),
          right: Math.max(18, safeArea().right + 12),
          flexDirection: "row",
          justifyContent: "space-between",
          bottom: Math.max(22, safeArea().bottom + 14),
          pointerEvents: introChromeReady() ? "box-none" : "none",
          opacity: introChromeReady() ? 1 : 0,
        }}>
        {useNativeIsland() && worldSpace() === "island" && gpuReady() && !spaceTransition() ? (
          <Button
            testID="world-island-overview"
            accessibilityLabel={islandOverview() ? "跟随人物" : "俯瞰全岛"}
            onPress={() => {
              hapticSelection();
              petBarOpen.set(false);
              closeUp.set(false);
              islandOverview.set(!islandOverview());
            }}
            class={`h-12 rounded-full px-4 flex-row items-center gap-2 border border-border/70 active:opacity-75 ${glassFallbackClass}`}
            style={glassStyle}>
            <ControlIcon name={islandOverview() ? "person" : "map"} size={18}/>
            <Copy size={14} bold>{islandOverview() ? "跟随" : "全岛"}</Copy>
          </Button>
        ) : <View/>}
        <Button testID="world-quick-chat" accessibilityLabel="打开小岛聊天" onPress={() => openQuick("lobby")}
          class={`h-12 rounded-full px-3.5 flex-row items-center gap-1.5 border border-border/70 active:opacity-75 ${glassFallbackClass}`}
          style={glassStyle}>
          <ControlIcon name="people" size={18} tone="link"/>
          <Copy size={14} bold>聊天</Copy>
        </Button>
        <Button
          testID="world-phone-button"
          accessibilityLabel="返回消息"
          onPress={() => openPhone()}
          class={`h-12 rounded-full px-4 flex-row items-center gap-2 border border-border/70 active:opacity-75 ${glassFallbackClass}`}
          style={isIOS ? { ...glassStyle, boxShadow: "0 10px 24px rgba(0,0,0,0.14)" } : { boxShadow: "0 10px 24px rgba(0,0,0,0.16)" }}>
          <ControlIcon name="chat" size={18} tone="link"/>
          <Copy size={14} bold>消息</Copy>
          {totalPhoneBadgeCount() > 0 ? (
            <View class="min-w-5 h-5 px-1.5 rounded-full bg-obf-warning-ink items-center justify-center">
              <Copy size={10} bold class="text-primary-foreground">
                {totalPhoneBadgeCount() > 9 ? "9+" : totalPhoneBadgeCount()}
              </Copy>
            </View>
          ) : null}
        </Button>
      </View>
    ) : null}

    {worldControls() && !keyboardFrame().height ? (
      <PetInteractBar
        open={petBarOpen() && !selectedCommunityNpc()}
        space={worldSpace()}
        onAction={kind => performPetAction(kind)}
        onPhoto={() => {
          petBarOpen.set(false);
          closeUp.set(true);
          photoMode.set(true);
        }}
        onClose={() => petBarOpen.set(false)}
      />
    ) : null}

    {worldControls() && selectedCommunityNpc() && communitySnapshot() ? (
      <CommunityNpcCard
        agentId={selectedCommunityNpc()}
        snapshot={communitySnapshot()}
        activeRoom={activeRoom()}
        latestQuote={quick.activity().speech[selectedPeerId()]}
        badge={quick.activity().badges[selectedPeerId()]}
        onReply={id => openQuick("lobby", id)}
        onMention={id => openQuick("lobby", undefined, id)}
        onClose={() => selectedCommunityNpc.set(null)}
        onGreet={(id, speech) => {
          focusIslandAgent(id);
          triggerPet(speech);
        }}
        onGoToRoom={(room, id) => locateCommunityAgent(id, room)}
        onVisitCabin={host => {
          enterFriendCabin(host);
          bubble.set(
            host.online
              ? `欢迎来到 ${host.name} 的小屋（${host.houseNumber}）～`
              : `${host.name} 暂时不在，TA 的毕方替主人招待你～`,
          );
        }}
        onOpenChat={space => openQuick(space)}
        onOpenCommunity={tab => openCommunity(tab)}
      />
    ) : null}

    {/* First-launch & Mirror-reenterable live 3D Character Creator */}
    {creatorOpen() ? (
      <CharacterCreatorOverlay
        open
        firstTime={creatorFirstTime()}
        closeup={creatorCloseup()}
        walking={creatorWalk()}
        onToggleWalk={useNativeIsland() ? () => creatorWalk.set(!creatorWalk()) : undefined}
        onToggleCloseup={() => setCreatorCloseup(!creatorCloseup())}
        onCameraHint={setCreatorCloseup}
        onConfirm={confirmCharacterCreator}
        onCancel={() => {
          const first = creatorFirstTime();
          cancelCharacterCreator();
          if (first) openPhone();
        }}
      />
    ) : null}

    {/* Unified World Hub bottom sheet */}
    <WorldHubSheet
      open={hubOpen()}
      clock={attentionClock()}
      onClose={() => hubOpen.set(false)}
      onOpenInteract={target => activeSheet.set(target)}
      onOpenCreator={() => openCharacterCreator(false)}
      onSwitchSpace={space => {
        if (visitingHost() && space === "cabin") {
          leaveFriendCabin();
          return;
        }
        transitionToSpace(space);
      }}
    />

    {/* A slow or failed renderer and compact landscape mode must still offer a way back. */}
    {phonePhase() === "closed" && !photoMode() && !hubOpen() && !activeSheet() && !communityOpen() &&
      !creatorOpen() && (covered() || !!webError() || shortLandscape() || !introChromeReady()) ? (
      <Button testID="world-back-to-messages" accessibilityLabel="返回消息"
        onPress={() => openPhone()}
        class="absolute rounded-full bg-card px-3 h-11 flex-row items-center gap-1 active:opacity-70"
        style={{ left: Math.max(14, safeArea().left + 8), bottom: Math.max(16, safeArea().bottom + 8) }}>
        <ControlIcon name="back" size={17} tone="link"/>
        <Copy size={14} bold class="text-obf-link">消息</Copy>
      </Button>
    ) : null}
    </View> : null}

    {/* One messenger for cold launch, notifications and returning from the island. */}
    <MessengerScreen
      phase={phonePhase()}
      tab={phoneTab()}
      chatSpace={phoneSpace()}
      communityTab={communityTab()}
      clock={attentionClock()}
      onTabChange={next => phoneTab.set(next)}
      onChatSpaceChange={sp => phoneSpace.set(sp)}
      onCommunityTabChange={next => communityTab.set(next)}
      onClose={closePhone}
      onLocateAgent={locateCommunityAgent}
      onVisitCabin={host => {
        enterFriendCabin(host);
        bubble.set(
          host.online
            ? `欢迎来到 ${host.name} 的小屋（${host.houseNumber}）～`
            : `${host.name} 暂时不在，TA 的毕方替主人招待你～`,
        );
      }}
      onOpenGuestbook={() => activeSheet.set("guestbook")}
    />

    <IslandQuickChat chat={quick}/>
    <MessageNotifications
      inWorld={inWorld()}
      onWorldChat={openQuick}
      hidden={creatorOpen() || (inWorld() && covered()) || photoMode() || !!activeSheet() || hubOpen()}
      current={quick.reading() ? { source: "community", space: quick.reading()! }
        : phonePhase() === "open" && phoneTab() === "assistant"
        ? { source: "direct", space: activeConversationId() }
        : phonePhase() === "open" && phoneTab() === "im" && phoneSpace()
          ? { source: "community", space: phoneSpace()! }
          : communityOpen() && communityTab() === "lobby"
            ? { source: "community", space: communityChatSpace() } : null}
      navigate={openPhone}
    />

    {/* Direct room-entity sheets */}
    <WorldInteractSheet
      target={activeSheet()}
      clock={attentionClock()}
      onOpen={target => activeSheet.set(target)}
      onClose={() => activeSheet.set(null)}
      onGoOutside={() => transitionToSpace("island")}
      onOpenCommunity={(tab, chatSpace) => openCommunity(tab ?? "members", chatSpace)}
      onOpenCreator={() => openCharacterCreator(false)}
      onCelebrate={speech => sendToWorld({ type: "trigger_celebrate", speech })}
    />

    {/* OpenBitFun-Community live sync sheet (Web fallback) */}
    {worldStarted() ? <CommunitySheet
      open={communityOpen()}
      tab={communityTab()}
      chatSpace={communityChatSpace()}
      onTabChange={tab => {
        communityTab.set(tab);
        if (tab === "lobby") void refreshCommunityChat(communityChatSpace(), true);
      }}
      onChatSpaceChange={sp => {
        communityChatSpace.set(sp);
        void refreshCommunityChat(sp, true);
      }}
      onClose={() => communityOpen.set(false)}
      onConnected={speech => sendToWorld({ type: "trigger_celebrate", speech })}
      onMessageSent={speech => sendToWorld({ type: "trigger_celebrate", speech })}
      onLocateAgent={locateCommunityAgent}
      onVisitCabin={host => {
        communityOpen.set(false);
        enterFriendCabin(host);
        bubble.set(
          host.online
            ? `欢迎来到 ${host.name} 的小屋（${host.houseNumber}）～`
            : `${host.name} 暂时不在，TA 的毕方替主人招待你～`,
        );
      }}
    /> : null}
  </View>;
}
