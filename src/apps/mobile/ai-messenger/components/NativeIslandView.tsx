import { computed, effect, gpuView, lifecycle, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { PlayerStylePayload } from "../domain/appearance.ts";
import type { PetActionKind } from "../domain/petReactions.ts";
import { placeIslandMarkers, type IslandPeerBadge, type IslandSpeech } from "../domain/islandChat.ts";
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
  speakingPeers: string[];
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
    "speakingPeers",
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
  peerSpeech?: Record<string, IslandSpeech>;
  peerBadges?: Record<string, IslandPeerBadge>;
  onReply: (messageId: string) => void;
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
  const size = signal({ width: 0, height: 0 });
  const ids = signal<string[]>([]);
  const peerId = (id: string) => id.startsWith("community:") && id !== "community:staff" && !id.startsWith("community:job:")
    ? id.slice("community:".length) : "";
  const positions = computed(() => placeIslandMarkers(agents().map(m => ({
    id: m.id, x: m.x, y: m.y, speech: !!p.peerSpeech?.[peerId(m.id)], badge: !!p.peerBadges?.[peerId(m.id)],
  })), size().width, size().height, p.ratio));
  // Marker projection updates at 16 Hz. Keep the native buttons alive between
  // touch-down and touch-up instead of rebuilding the row on every frame.
  function projectAgents(next: NativeIslandAgentMarker[]) {
    const previous = ids();
    if (next.length !== previous.length || next.some((m, i) => m.id !== previous[i])) {
      ids.set(next.map(m => m.id));
    }
    agents.set(next);
  }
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
    onLayout={e => { size.set(e.bounds.size); }}>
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
      speakingPeers={Object.keys(p.peerSpeech ?? {}).map(id => "community:" + id)}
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
      onAgentMarkers={e => projectAgents(e.agents)}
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
        if (!size().width || !size().height) return;
        tap.set({
          x: e.position.x / size().width,
          y: e.position.y / size().height,
          seq: tap().seq + 1,
        });
      }}
    />

    {p.showOverlays && p.speech && size().width > 0 ? (
      <View
        testID="world-pet-speech"
        style={{
          position: "absolute",
          pointerEvents: "none",
          left: Math.max(20, Math.min(size().width - 230, anchor().x * size().width - 105)),
          top: Math.max(72, Math.min(size().height * p.ratio - 64, anchor().y * size().height - 46)),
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

    {p.showOverlays ? (
      <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
        {ids().map(id => {
          const uid = peerId(id);
          const agent = () => agents().find(a => a.id === id);
          const badge = () => p.peerBadges?.[uid];
          const quote = () => p.peerSpeech?.[uid];
          const box = () => positions()[id];
          return <View style={{
            position: "absolute", alignItems: "center", pointerEvents: "box-none",
            left: box()?.left ?? -240, top: box()?.top ?? -240, width: box()?.width ?? 140,
          }}>
            {quote() ? (
              <Button testID={"island-speech-" + uid}
                accessibilityLabel={"回复" + agent()?.name + "的大厅发言，" + quote()?.text}
                onPress={() => { const current = quote(); if (current) p.onReply(current.id); }}
                class="mb-1 h-8 justify-center rounded-2xl bg-card/95 border border-border/60 px-2.5 active:opacity-70"
                style={{ maxWidth: 136 }}>
                <Copy size={11} lines={1}>{quote()?.text}</Copy>
              </Button>
            ) : null}
            <Button testID={"island-actor-" + id}
              accessibilityLabel={(agent()?.name ?? "") + (badge()?.mentioned ? "，提到了你" : "") + (badge()?.unread ? "，有未读私信" : "")}
              onPress={() => p.onAgentInteract(id)}
              class={`h-8 rounded-full px-2 flex-row items-center gap-1 border active:opacity-75 ${
                p.selectedAgentId === id ? "bg-card border-primary" : "bg-card/90 border-border/60"
              }`}
              style={{ maxWidth: badge() ? 136 : 96 }}>
              <View class={`h-1.5 w-1.5 rounded-full ${dotClass(agent()?.activity ?? "")}`}/>
              <View style={{ maxWidth: 52 }}><Copy size={11} bold lines={1}>{agent()?.name}</Copy></View>
              {badge()?.mentioned ? <Copy size={10} bold class="text-obf-link">@你</Copy> : null}
              {badge()?.unread ? <View class="min-w-4 h-4 rounded-full bg-primary px-1 items-center justify-center">
                <Copy size={10} bold class="text-primary-foreground">{badge()!.unread > 9 ? "9+" : badge()!.unread}</Copy>
              </View> : !badge() && p.peerPresences?.[uid]?.phoneRaised ? <ControlIcon name="phone" size={10} tone="link"/> : null}
            </Button>
          </View>;
        })}
      </View>
    ) : null}
  </View>;
}
