import { gpuView, lifecycle, signal } from "nsh";
import type { WorldAgentEncounter, WorldAgentNpc } from "../../domain/worldAgents.ts";

type Point = { x: number; y: number };
type Place = "cabin" | "studio" | "garden";
type Target = "plant" | "radio" | "cartridge" | "bifang" | "agent" | "calendar" | "corkboard" | "mirror" | "window" | "bookshelf" | "workbench" | "background";
type CabinProps = {
  near: boolean;
  night: boolean;
  sleeping: boolean;
  pet: number;
  cue?: { seq: number; kind: "deliver" | "check"; color?: string; slot?: number } | null;
  ratio?: number;
  color?: string;
  smooth?: boolean;
  mood?: string;
  /** The same projected Agent state sent to the WebGL world. */
  agents?: readonly WorldAgentNpc[];
  /** Short-lived links between Agents, approvals and deliveries. */
  encounters?: readonly WorldAgentEncounter[];
  room?: {
    place?: Place;
    preset?: string;
    stage?: number;
    reduce?: boolean;
    online?: boolean;
    monitor?: string;
    mail?: string;
    radio?: string;
    cartridge?: string;
    bedtime?: boolean;
    delivered?: boolean;
    period: string;
    theme: string;
    day: number;
    weekday: number;
    notes: { color: string; done: boolean }[];
  };
};

type Markers = Record<"corkboard" | "workbench" | "bookshelf" | "leftExit" | "rightExit", Point>;
export type NativeAgentMarker = {
  id: string;
  name: string;
  status: string;
  activity: string;
  progress: number | null;
  x: number;
  y: number;
};

const Surface = gpuView<CabinProps & {
  paused: boolean;
  tap: Point & { seq: number };
  orbit: Point;
  stroke: Point & { active: boolean };
}, {
  ready: { width: number; height: number };
  interact: { target: Target; agentId?: string };
  markers: { positions: Markers; room: Place };
  agentMarkers: { agents: NativeAgentMarker[] };
}>("bifang.cabin", {
  props: ["near", "night", "sleeping", "pet", "cue", "paused", "ratio", "color", "smooth", "mood", "room", "agents", "encounters", "tap", "orbit", "stroke"],
  events: ["ready", "interact", "markers", "agentMarkers"],
});

export function Cabin(props: CabinProps & {
  onPet: () => void;
  onReady: () => void;
  onMarkers?: (positions: Markers, room: Place) => void;
  onAgentMarkers?: (agents: NativeAgentMarker[]) => void;
  suspended?: boolean;
  onInteract?: (target: Exclude<Target, "bifang">) => void;
  onAgentInteract?: (agentId: string) => void;
}) {
  const tap = signal({ x: 0, y: 0, seq: 0 });
  const orbit = signal({ x: 0, y: 0 });
  const stroke = signal({ x: 0, y: 0, active: false });
  // Some hosts deliver a press after releasing a captured drag. Bound the
  // suppression to that release, leaving accessibility input available.
  let suppressUntil = 0;
  function endStroke() {
    suppressUntil = Date.now() + 120;
    if (stroke().active) stroke.set({ ...stroke(), active: false });
  }
  let start = orbit();
  let size = { width: 0, height: 0 };
  return <Surface
    testID="bifang-cabin"
    style={{ flex: 1 }}
    near={props.near}
    night={props.night}
    sleeping={props.sleeping}
    pet={props.pet}
    cue={props.cue ?? null}
    ratio={props.ratio ?? 0.92}
    smooth={props.smooth ?? false}
    color={props.color ?? "#2E8C86"}
    mood={props.mood ?? "idle"}
    agents={props.agents ?? []}
    encounters={props.encounters ?? []}
    room={props.room ?? {
      period: props.night ? "night" : "afternoon",
      theme: "warm-wood", day: new Date().getDate(), weekday: new Date().getDay(), notes: [],
    }}
    paused={lifecycle() !== "active" || !!props.suspended}
    onReady={props.onReady}
    onMarkers={e => props.onMarkers?.(e.positions, e.room)}
    onAgentMarkers={e => props.onAgentMarkers?.(e.agents)}
    onLayout={e => { size = e.bounds.size; }}
    tap={tap()}
    orbit={orbit()}
    stroke={stroke()}
    onTouchStart={() => { suppressUntil = 0; }}
    onMoveShouldSetResponder={(_, g) => Math.hypot(g.dx, g.dy) > 9}
    onResponderGrant={e => {
      suppressUntil = Infinity;
      start = { x: orbit().x + e.pageX * 0.0028, y: orbit().y - e.pageY * 0.0022 };
    }}
    onResponderMove={e => {
      if (props.near) {
        if (size.width && size.height) {
          stroke.set({ x: e.locationX / size.width, y: e.locationY / size.height, active: true });
        }
        return;
      }
      orbit.set({
        x: Math.max(-0.42, Math.min(0.42, start.x - e.pageX * 0.0028)),
        y: Math.max(-0.18, Math.min(0.18, start.y + e.pageY * 0.0022)),
      });
    }}
    onResponderRelease={endStroke}
    onResponderTerminate={endStroke}
    onPress={e => {
      if (e.clickCount && Date.now() < suppressUntil) return;
      if (!props.onInteract || !e.clickCount || props.near) return props.onPet();
      if (size.width && size.height) {
        tap.set({ x: e.position.x / size.width, y: e.position.y / size.height, seq: tap().seq + 1 });
      }
    }}
    onInteract={e => {
      if (e.target === "bifang") props.onPet();
      else if (e.target === "agent") {
        if (e.agentId) props.onAgentInteract?.(e.agentId);
      }
      else props.onInteract?.(e.target);
    }}
  />;
}
