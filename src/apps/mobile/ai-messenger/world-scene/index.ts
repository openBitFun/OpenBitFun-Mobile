import * as THREE from "three";
import type { AppToWorldMessage, TimeOfDay, WorldInteractTarget, WorldSnapshot } from "../domain/world.ts";
import { WorldEngine } from "./engine/WorldEngine.ts";
import { CameraRig } from "./engine/CameraRig.ts";
import { InputController } from "./engine/InputController.ts";
import { ZONE_CENTERS, sampleWalkY } from "./engine/NavWorld.ts";
import { Atmosphere } from "./environment/Atmosphere.ts";
import { TerrainWorld } from "./environment/TerrainWorld.ts";
import { InteractiveProps } from "./environment/InteractiveProps.ts";
import { BifangActor } from "./characters/BifangActor.ts";
import { AgentActorPool } from "./characters/AgentActorPool.ts";
import { FloatingMarkers } from "./characters/FloatingMarkers.ts";
import { AppBridge } from "./bridge/AppBridge.ts";
import { PreviewHud } from "./bridge/PreviewHud.ts";

declare const __WORLD_PREVIEW__: boolean;

function makeRadialTexture(inner: string, mid: string, outer: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.5, mid);
  grad.addColorStop(1, outer);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function defaultSnapshot(): WorldSnapshot {
  const now = new Date();
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const hour = now.getHours();
  const timeOfDay: TimeOfDay =
    hour >= 5 && hour <= 10 ? "morning" : hour >= 11 && hour <= 16 ? "afternoon" : hour >= 17 && hour <= 20 ? "evening" : "night";
  return {
    agents: [],
    encounters: [],
    bifang: {
      color: "bifang",
      finish: "plush",
      form: "mascot",
      mood: "idle",
      activity: "idle",
      modelReady: false,
      statusLabel: "基础陪伴模式",
    },
    workstation: {
      modelReady: false,
      radio: "quiet",
      cartridge: "board",
      onlineDevicesCount: 0,
      runningSessionsCount: 0,
      runningCount: 0,
      waitingCount: 0,
      draftCount: 0,
      pendingApprovalsCount: 0,
      artifactCount: 0,
      latestArtifactTitle: null,
    },
    environment: {
      activeRoom: "cabin",
      scenePreset: "cozy-cabin",
      timeOfDay,
      bedtime: hour >= 23 || hour < 5,
      roomTheme: "warm-wood",
      plantStage: 2,
      notes: [
        { id: "n1", color: "amber", done: false },
        { id: "n2", color: "teal", done: false },
      ],
      dayOfMonth: now.getDate(),
      weekdayLabel: weekdays[now.getDay()],
    },
  };
}

function boot(): void {
  const rootEl = document.getElementById("scene-root");
  if (!rootEl) return;
  const bubbleEl = document.getElementById("bifang-bubble");

  const glowTex = makeRadialTexture("rgba(255,248,225,0.95)", "rgba(255,232,185,0.38)", "rgba(255,220,160,0)");
  const contactTex = makeRadialTexture("rgba(18,12,8,0.44)", "rgba(18,12,8,0.16)", "rgba(18,12,8,0)");

  const engine = new WorldEngine(rootEl);
  const cameraRig = new CameraRig(engine.camera);
  if (!__WORLD_PREVIEW__ && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    cameraRig.armIntro();
  }
  const atmosphere = new Atmosphere(engine.scene, engine.renderer, glowTex);
  const terrain = new TerrainWorld();
  const fol = terrain.getFoliageTextures();
  const props = new InteractiveProps(glowTex, fol.map, fol.bumpMap);

  const bifang = new BifangActor(glowTex, contactTex);
  const agents = new AgentActorPool(glowTex, contactTex);
  const markers = new FloatingMarkers(bubbleEl);
  const bridge = new AppBridge();

  engine.scene.add(terrain.group, props.group, bifang.root, agents.group);
  bifang.attachEffectsTo(engine.scene);

  let snapshot = defaultSnapshot();
  let previewHud: PreviewHud | null = null;

  function applySnapshot(next: WorldSnapshot): void {
    snapshot = next;
    const mood = atmosphere.apply(next.environment.scenePreset, next.environment.timeOfDay);
    terrain.applyTheme(next.environment.scenePreset, next.environment.roomTheme, next.environment.timeOfDay);
    terrain.setWaterPalette(mood.waterColor, mood.waterFoam, atmosphere.getSunDirection(), mood.skyBot);
    bifang.applySnapshot(next);
    agents.sync(next.agents, next.encounters, next.bifang.finish);
    props.applySnapshot(next, agents.getOccupiedDesks());
  }

  function handleInteract(target: WorldInteractTarget): void {
    if (target === "bifang") {
      bifang.triggerPet();
      bridge.emitPet();
      return;
    }
    if (__WORLD_PREVIEW__) {
      if (target === "window") {
        const order: TimeOfDay[] = ["morning", "afternoon", "evening", "night"];
        const next = structuredClone(snapshot);
        next.environment.timeOfDay = order[(order.indexOf(next.environment.timeOfDay) + 1) % order.length];
        applySnapshot(next);
        previewHud?.renderTopBar();
        markers.showBubble(`天色已切换为：${next.environment.timeOfDay === "morning" ? "清晨" : next.environment.timeOfDay === "afternoon" ? "午后" : next.environment.timeOfDay === "evening" ? "傍晚" : "深夜"}`, 1.8);
      } else if (target === "cartridge") {
        const cards = ["board", "code", "star", "grid"] as const;
        const next = structuredClone(snapshot);
        next.workstation.cartridge = cards[(cards.indexOf(next.workstation.cartridge) + 1) % cards.length];
        applySnapshot(next);
        markers.showBubble("已切换小应用卡带！", 1.8);
      } else if (target === "plant") {
        const next = structuredClone(snapshot);
        next.environment.plantStage = ((next.environment.plantStage + 1) % 4) as 0 | 1 | 2 | 3;
        applySnapshot(next);
        markers.showBubble(`目标之树成长至阶段 ${next.environment.plantStage + 1}！`, 1.8);
      }
    }
    bridge.emitInteract(target);
  }

  function handleAgentTap(agentId: string): void {
    agents.triggerPet(agentId);
    const npc = agents.getAgentNpc(agentId);
    const pos = agents.getAgentWorldPosition(agentId);
    if (pos) {
      terrain.spawnMoveRipple(pos.x, sampleWalkY(pos.x, pos.z), pos.z, 0xfbbf24);
    }
    if (npc) {
      markers.showBubble(`${npc.name}：${npc.speech ?? npc.statusLabel}`, 2.6);
      previewHud?.selectAgent(npc);
    }
    bridge.emitAgentInteract(agentId);
  }

  markers.setAgentTapHandler(handleAgentTap);

  const input = new InputController(
    engine.renderer.domElement,
    engine.camera,
    cameraRig,
    {
      bifang: bifang.hitMesh,
      agents: () => agents.getHitMeshes(),
      landmarks: () => props.hitMeshes,
      terrain: () => terrain.terrainMeshes,
    },
    {
      onTapBifang: () => {
        bifang.triggerPet();
        bridge.emitPet();
        if (!window.nsh) markers.showBubble("嘿嘿，今天也在海湾小岛陪着你～", 2.0);
      },
      onTapAgent: handleAgentTap,
      onTapLandmark: handleInteract,
      onTapGround: (x, z) => {
        cameraRig.cancelIntro();
        if (cameraRig.getMode() === "focus") {
          cameraRig.setMode("follow");
          previewHud?.renderTopBar();
        }
        bifang.walkTo(x, z);
        terrain.spawnMoveRipple(x, sampleWalkY(x, z), z, 0x38bdf8);
      },
      onTapBackground: () => {
        bridge.emitBackgroundTap();
      },
      onStrokeCoat: dir => {
        bifang.setStrokeDir(dir);
      },
    },
  );

  function handleMessage(msg: AppToWorldMessage): void {
    switch (msg.type) {
      case "sync_snapshot":
        applySnapshot(msg.snapshot);
        previewHud?.renderTopBar();
        break;
      case "set_room": {
        const next = structuredClone(snapshot);
        next.environment.activeRoom = msg.room;
        applySnapshot(next);
        previewHud?.renderTopBar();
        break;
      }
      case "set_stage_framing":
        cameraRig.setVisibleRatio(msg.visibleRatio);
        break;
      case "trigger_pet":
        bifang.triggerPet();
        if (msg.speech) markers.showBubble(msg.speech, 3.0);
        break;
      case "trigger_celebrate":
        bifang.triggerCelebrate();
        if (msg.speech) markers.showBubble(msg.speech, 3.2);
        break;
      case "play_intro":
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
          cameraRig.cancelIntro();
          cameraRig.setAnglesImmediate(0.62, 0.44, 8.4);
        } else {
          cameraRig.playIntro(() => {
            bifang.triggerPet();
            const p = bifang.getWorldPosition();
            terrain.spawnMoveRipple(p.x, sampleWalkY(p.x, p.z), p.z, 0x38bdf8);
          });
        }
        break;
      case "set_paused":
        engine.setPaused(msg.paused);
        break;
      case "cabin_cue":
        if (msg.cue.kind === "deliver") bifang.triggerCelebrate();
        else bifang.triggerPet();
        break;
      default:
        break;
    }
  }

  bridge.onMessage(handleMessage);

  engine.setActiveProbe(
    () =>
      input.isInteracting() ||
      cameraRig.isMoving() ||
      bifang.isAnimating() ||
      agents.hasMovingActors(),
  );

  engine.onTick(({ dt, nowSec, width, height }) => {
    const move = input.getMoveInput();
    const bifangPos = bifang.getWorldPosition();

    // Update focus position dynamically if focusing on a moving agent
    if (cameraRig.getMode() === "focus" && focusedAgentId) {
      const p = agents.getAgentWorldPosition(focusedAgentId);
      if (p) cameraRig.setFocusPoint(p);
    }

    cameraRig.update(dt, width, height, bifangPos);
    atmosphere.update(dt, nowSec, bifangPos);
    terrain.update(dt, nowSec);

    bifang.setSpeaking(markers.isBubbleVisible());
    bifang.update({
      dt,
      nowSec,
      camera: engine.camera,
      moveRight: move.right,
      moveForward: move.forward,
      camForwardXZ: cameraRig.getForwardXZ(),
      camRightXZ: cameraRig.getRightXZ(),
      sun: atmosphere.sunLight,
      hemi: atmosphere.hemiLight,
      lampPos: atmosphere.localLampPos,
      lampColor: atmosphere.localLampColor,
      lampIntensity: atmosphere.lampIntensity,
      rimColor: atmosphere.rimColor,
      close: cameraRig.getMode() === "closeup",
      nearbyAgentPos: agents.findNearestAgent(bifangPos.x, bifangPos.z, 2.6),
    });

    agents.update({
      dt,
      nowSec,
      camera: engine.camera,
      bifangPos,
      sun: atmosphere.sunLight,
      hemi: atmosphere.hemiLight,
      lampPos: atmosphere.localLampPos,
      lampColor: atmosphere.localLampColor,
      lampIntensity: atmosphere.lampIntensity,
      rimColor: atmosphere.rimColor,
      focusedAgentId,
    });
    props.applySnapshot(snapshot, agents.getOccupiedDesks());
    props.update(nowSec, snapshot.workstation.radio !== "quiet", atmosphere.haloOpacity);

    const nearest = props.getNearestLandmark(bifangPos.x, bifangPos.z);
    previewHud?.setNearbyLandmark(nearest);

    const darkTheme =
      snapshot.environment.scenePreset === "ai-office" ||
      snapshot.environment.timeOfDay === "night" ||
      snapshot.environment.timeOfDay === "evening";

    markers.updateBubble(dt, engine.camera, bifangPos, width, height, cameraRig.getVisibleRatio());
    markers.updateAgentPills(agents.projectLabels(engine.camera, width, height), darkTheme);
    markers.maybeProjectCabinMarkers(nowSec, engine.camera, width / Math.max(1, height), (positions, aspect) => {
      bridge.emitMarkers(snapshot.environment.activeRoom, positions, aspect);
    });
  });

  let focusedAgentId: string | null = null;

  if (__WORLD_PREVIEW__) {
    previewHud = new PreviewHud({
      getSnapshot: () => snapshot,
      applySnapshot,
      setCameraMode: mode => {
        if (mode !== "focus") focusedAgentId = null;
        cameraRig.setMode(mode);
      },
      getCameraMode: () => cameraRig.getMode(),
      walkToZone: zone => {
        const dest = ZONE_CENTERS[zone];
        bifang.walkTo(dest.x, dest.z);
        terrain.spawnMoveRipple(dest.x, sampleWalkY(dest.x, dest.z), dest.z, 0x38bdf8);
        if (cameraRig.getMode() !== "follow") {
          cameraRig.setMode("follow");
          previewHud?.renderTopBar();
        }
      },
      setJoystick: (x, y) => input.setJoystickVector(x, y),
      onTriggerInteract: handleInteract,
      showBubble: (t, d) => markers.showBubble(t, d),
      focusAgent: id => {
        const pos = agents.getAgentWorldPosition(id);
        if (pos) {
          focusedAgentId = id;
          cameraRig.setMode("focus", pos);
          previewHud?.renderTopBar();
        }
      },
    });
  }

  window.__worldDebug = {
    dispatch: msg => handleMessage(msg),
    getSnapshot: () => snapshot,
    setCameraMode: mode => {
      if (mode !== "focus") focusedAgentId = null;
      cameraRig.setMode(mode);
      previewHud?.renderTopBar();
    },
    setCameraAngles: (az, el, dist) => {
      cameraRig.setAnglesImmediate(az, el, dist);
    },
    walkTo: (x, z) => {
      bifang.walkTo(x, z);
      terrain.spawnMoveRipple(x, sampleWalkY(x, z), z, 0x38bdf8);
    },
    getPose: () => ({
      bifang: bifang.getWorldPosition().toArray(),
      mode: cameraRig.getMode(),
      agentCount: snapshot.agents.length,
    }),
  };

  applySnapshot(snapshot);
  engine.start();
  Promise.all([terrain.ready, agents.ready]).then(() => {
    bridge.emitReady();
  });
}

boot();
