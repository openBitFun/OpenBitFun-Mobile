import type {
  AppToWorldMessage,
  CabinMarkers,
  RoomId,
  WorldInteractTarget,
  WorldSnapshot,
  WorldToAppMessage,
} from "../../domain/world.ts";

declare global {
  interface Window {
    nsh?: { postMessage: (data: string) => void };
    __BIFANG_WORLD_PREVIEW__?: boolean;
    __worldDebug?: {
      dispatch: (msg: AppToWorldMessage) => void;
      getSnapshot: () => WorldSnapshot;
      setCameraMode?: (mode: "follow" | "aerial" | "closeup" | "focus") => void;
      setCameraAngles?: (az: number, el: number, dist: number) => void;
      walkTo?: (x: number, z: number) => void;
      getPose?: () => { bifang: number[]; mode: string; agentCount: number };
    };
  }
}

export class AppBridge {
  private onMessageFn: ((msg: AppToWorldMessage) => void) | null = null;

  constructor() {
    window.addEventListener("message", (event: MessageEvent) => {
      if (typeof event.data === "string") {
        this.receiveRaw(event.data);
      }
    });
  }

  onMessage(fn: (msg: AppToWorldMessage) => void): void {
    this.onMessageFn = fn;
  }

  receiveRaw(raw: string): void {
    let msg: AppToWorldMessage;
    try {
      msg = JSON.parse(raw) as AppToWorldMessage;
    } catch {
      return;
    }
    this.onMessageFn?.(msg);
  }

  post(msg: WorldToAppMessage): void {
    if (window.nsh && typeof window.nsh.postMessage === "function") {
      window.nsh.postMessage(JSON.stringify(msg));
    }
  }

  emitReady(): void {
    this.post({ type: "world_ready" });
  }

  emitMarkers(room: RoomId, positions: CabinMarkers, aspect: number): void {
    this.post({ type: "markers", room, positions, aspect });
  }

  emitInteract(target: WorldInteractTarget): void {
    this.post({ type: "interact", target });
  }

  emitAgentInteract(agentId: string): void {
    this.post({ type: "agent_interact", agentId });
  }

  emitPet(): void {
    this.post({ type: "bifang_pet" });
  }

  emitBackgroundTap(): void {
    this.post({ type: "background_tap" });
  }
}
