import { effect, gpuView, lifecycle, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { PlayerStylePayload } from "../domain/appearance.ts";
import type { PetActionKind } from "../domain/petReactions.ts";
import type { PeerPresence } from "../domain/worldPresence.ts";
import { defaultPlayerCharacter, resolvePlayerStylePayload } from "../domain/appearance.ts";
import type { WorldInteractTarget, WorldSpace, WorldSnapshot } from "../domain/world.ts";
import { ControlIcon, Copy } from "../ui";

export type NativeIslandAgentMarker = {
  id: string;
  name: string;
  status: string;
  activity: string;
  x: number;
  y: number;
};

type SeqPoint = { x: number; y: number; seq: number };
type SeqOrbit = { dx: number; dy: number; seq: number };
type SeqPet = { seq: number; celebrate: boolean };
type SeqPetAction = { seq: number; kind: PetActionKind };
type SeqIntro = { seq: number; immediate: boolean };
type SeqFocusAgent = { id: string; seq: number };

const IslandSurface = gpuView<{
  snapshot: WorldSnapshot;
  sceneSpace: WorldSpace;
  ratio: number;
  paused: boolean;
  overlays: "hidden" | "markers" | "speech";
  cameraMode: "follow" | "closeup" | "aerial" | "creator" | "creator-face";
  creatorWalk: boolean;
  phoneRaised: boolean;
  playerStyle: PlayerStylePayload;
  pet: SeqPet;
  petAction: SeqPetAction;
  doorplate: { number: string };
  mailboxAlert: boolean;
  guestbookAlert: boolean;
  intro: SeqIntro;
  orbit: SeqOrbit;
  tap: SeqPoint;
  focusAgent: SeqFocusAgent;
}, {
  ready: { width: number; height: number };
  phoneReady: {};
  phoneClosed: {};
  interact: { target: WorldInteractTarget | "player" | "agent" | "background"; agentId?: string };
  bubbleAnchor: { x: number; y: number };
  agentMarkers: { agents: NativeIslandAgentMarker[] };
}>("bifang.island", {
  props: [
    "snapshot",
    "sceneSpace",
    "ratio",
    "paused",
    "overlays",
    "cameraMode",
    "creatorWalk",
    "phoneRaised",
    "playerStyle",
    "pet",
    "petAction",
    "doorplate",
    "mailboxAlert",
    "guestbookAlert",
    "intro",
    "orbit",
    "tap",
    "focusAgent",
  ],
  events: ["ready", "phoneReady", "phoneClosed", "interact", "bubbleAnchor", "agentMarkers"],
});

function dotClass(activity: string): string {
  if (activity === "awaiting_approval" || activity === "failed") return "bg-obf-warning-ink";
  if (activity === "working" || activity === "delegating") return "bg-obf-brand-dot";
  if (activity === "celebrating") return "bg-obf-success";
  return "bg-obf-link";
}

export function NativeIslandView(p: {
  snapshot: WorldSnapshot;
  sceneSpace: WorldSpace;
  ratio: number;
  paused?: boolean;
  cameraMode: "follow" | "closeup" | "aerial" | "creator" | "creator-face";
  creatorWalk?: boolean;
  phoneRaised?: boolean;
  phoneActive?: boolean;
  onPhoneReady?: () => void;
  onPhoneClosed?: () => void;
  playerStyle?: PlayerStylePayload;
  petSeq: SeqPet;
  petActionSeq: SeqPetAction;
  doorplateNumber: string;
  mailboxAlert: boolean;
  guestbookAlert: boolean;
  introSeq: SeqIntro;
  focusAgentSeq?: SeqFocusAgent;
  selectedAgentId?: string | null;
  agentQuotes?: Record<string, string>;
  peerPresences?: Record<string, PeerPresence>;
  speech: string;
  showOverlays: boolean;
  onReady: () => void;
  onPet: () => void;
  onPlayerInteract?: () => void;
  onAgentInteract: (agentId: string) => void;
  onInteract: (target: Exclude<WorldInteractTarget, "bifang"> | "background") => void;
}) {
  const orbit = signal<SeqOrbit>({ dx: 0, dy: 0, seq: 0 });
  const tap = signal<SeqPoint>({ x: 0, y: 0, seq: 0 });
  const anchor = signal({ x: 0.5, y: 0.42 });
  const agents = signal<NativeIslandAgentMarker[]>([]);
  let size = { width: 0, height: 0 };
  let lastPageX = 0;
  let lastPageY = 0;
  let dragging = false;
  let suppressUntil = 0;

  effect(() => {
    if (lifecycle() !== "active") {
      dragging = false;
      suppressUntil = 0;
    }
  });

  return <View
    testID="bifang-native-island"
    class="flex-1"
    style={{ position: "relative", pointerEvents: p.phoneActive ? "none" : "auto" }}
    onLayout={e => { size = e.bounds.size; }}>
    <IslandSurface
      testID="bifang-island-surface"
      style={{ flex: 1 }}
      snapshot={p.snapshot}
      sceneSpace={p.sceneSpace}
      ratio={p.ratio}
      paused={lifecycle() !== "active" || !!p.paused}
      overlays={!p.showOverlays ? "hidden" : p.speech ? "speech" : "markers"}
      cameraMode={p.cameraMode}
      creatorWalk={!!p.creatorWalk}
      phoneRaised={!!p.phoneRaised}
      playerStyle={p.playerStyle ?? resolvePlayerStylePayload(defaultPlayerCharacter)}
      pet={p.petSeq}
      petAction={p.petActionSeq}
      doorplate={{ number: p.doorplateNumber }}
      mailboxAlert={p.mailboxAlert}
      guestbookAlert={p.guestbookAlert}
      intro={p.introSeq}
      orbit={orbit()}
      tap={tap()}
      focusAgent={p.focusAgentSeq ?? { id: "", seq: 0 }}
      onReady={p.onReady}
      onPhoneReady={p.onPhoneReady}
      onPhoneClosed={p.onPhoneClosed}
      onBubbleAnchor={e => anchor.set({ x: e.x, y: e.y })}
      onAgentMarkers={e => agents.set(e.agents)}
      onInteract={e => {
        if (e.target === "bifang") p.onPet();
        else if (e.target === "player") p.onPlayerInteract?.();
        else if (e.target === "agent") {
          if (e.agentId) p.onAgentInteract(e.agentId);
        } else {
          p.onInteract(e.target);
        }
      }}
      onTouchStart={() => {
        dragging = false;
        suppressUntil = 0;
      }}
      onMoveShouldSetResponder={(_, g) => Math.hypot(g.dx, g.dy) > 8}
      onResponderGrant={e => {
        dragging = true;
        suppressUntil = Infinity;
        lastPageX = e.pageX;
        lastPageY = e.pageY;
      }}
      onResponderMove={e => {
        if (!dragging) return;
        const dx = (e.pageX - lastPageX) * 0.0082;
        const dy = (e.pageY - lastPageY) * 0.0062;
        lastPageX = e.pageX;
        lastPageY = e.pageY;
        orbit.set({ dx, dy, seq: orbit().seq + 1 });
      }}
      onResponderRelease={() => {
        dragging = false;
        suppressUntil = Date.now() + 120;
      }}
      onResponderTerminate={() => {
        dragging = false;
        suppressUntil = Date.now() + 120;
      }}
      onPress={e => {
        if (lifecycle() !== "active") return;
        if (e.clickCount && Date.now() < suppressUntil) return;
        if (!size.width || !size.height) return;
        tap.set({
          x: e.position.x / size.width,
          y: e.position.y / size.height,
          seq: tap().seq + 1,
        });
      }}
    />

    {p.showOverlays && p.speech && size.width > 0 ? (
      <View
        testID="world-pet-speech"
        style={{
          position: "absolute",
          pointerEvents: "none",
          left: Math.max(20, Math.min(size.width - 230, anchor().x * size.width - 105)),
          top: Math.max(72, Math.min(size.height * p.ratio - 64, anchor().y * size.height - 46)),
          width: 210,
          alignItems: "center",
        }}>
        <View
          class="rounded-2xl bg-card/95 border border-border/50 px-3.5 py-2"
          style={{ boxShadow: "0 8px 20px rgba(0,0,0,0.14)" }}>
          <Copy size={12} bold class="text-center">{p.speech}</Copy>
        </View>
      </View>
    ) : null}

    {p.showOverlays && agents().length > 0 && size.width > 0 ? (
      <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
        {agents()
          .filter(m => m.x > 0.04 && m.x < 0.96 && m.y > 0.08 && m.y < p.ratio - 0.08)
          .map(m => {
            const selected = p.selectedAgentId === m.id;
            const quote = p.agentQuotes?.[m.id];
            const peerId = m.id.startsWith("community:") && m.id !== "community:staff" && !m.id.startsWith("community:job:")
              ? m.id.slice("community:".length)
              : null;
            const peerPhoneRaised = !!(peerId && p.peerPresences?.[peerId]?.phoneRaised);
            return <View
              style={{
                position: "absolute",
                left: Math.max(8, Math.min(size.width - 148, m.x * size.width - 70)),
                top: Math.max(56, m.y * size.height - (quote ? 56 : 30)),
                width: 140,
                alignItems: "center",
                pointerEvents: "box-none",
              }}>
              {quote ? (
                <View
                  class="mb-1 rounded-xl bg-card/95 border border-border/60 px-2 py-0.5"
                  style={{ maxWidth: 136 }}>
                  <Copy size={10} lines={1}>{quote}</Copy>
                </View>
              ) : null}
              <Button
                accessibilityLabel={m.name}
                onPress={() => p.onAgentInteract(m.id)}
                class={`rounded-full px-2.5 py-1 flex-row items-center gap-1.5 border active:opacity-75 ${
                  selected ? "bg-card border-primary" : "bg-card/90 border-border/60"
                }`}
                style={{ maxWidth: 136 }}>
                <View class={`h-1.5 w-1.5 rounded-full ${dotClass(m.activity)}`}/>
                <Copy size={10} bold lines={1}>{m.name}</Copy>
                {peerPhoneRaised ? <ControlIcon name="phone" size={10} tone="link"/> : null}
              </Button>
            </View>;
          })}
      </View>
    ) : null}
  </View>;
}
