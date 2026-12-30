import { platform, safeArea, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { CabinMarkers, WorldSnapshot } from "../domain/world.ts";
import { Copy, ControlIcon } from "../ui";

type Place = Exclude<keyof CabinMarkers, "leftExit" | "rightExit">;

// The host supplies normalized projections so the controls can keep a readable
// type size and a finger-sized hit target as the camera moves.
export function CabinPins(p: {
  positions: CabinMarkers;
  aspect?: number;
  todos: number;
  work: WorldSnapshot["workstation"];
  visit: (place: Place) => void;
}) {
  const isIOS = platform.os === "ios";
  const size = signal({ width: 0, height: 0 });
  const viewportHeight = () => p.aspect && p.aspect > 0
    ? Math.min(size().height, size().width / p.aspect) : size().height;
  const crowded = () => Math.abs(p.positions.corkboard.x - p.positions.bookshelf.x) * size().width < 94 &&
    Math.abs(p.positions.corkboard.y - p.positions.bookshelf.y) * viewportHeight() < 45;
  function deskLabel() {
    const w = p.work;
    if (w.waitingCount) return "待处理 " + w.waitingCount;
    if (w.runningCount) return "进行中 " + w.runningCount;
    if (w.draftCount) return "草稿 " + w.draftCount;
    return "工作台";
  }
  function pin(place: Place) {
    const desk = place === "workbench";
    const board = place === "corkboard";
    const label = () => desk ? deskLabel() : board ? (p.todos ? "待办 " + p.todos : "待办墙")
      : p.work.artifactCount ? "交付 " + p.work.artifactCount : "书架";
    const x = () => Math.max(45, Math.min(size().width - 45, p.positions[place].x * size().width));
    const y = () => p.positions[place].y * viewportHeight();
    const gap = () => Math.min(66, Math.max(44, size().width * (desk ? 0.115 : 0.105)));
    const top = () => desk ? y() + gap() : y() - gap() - 42;
    const waiting = () => desk && p.work.waitingCount > 0;
    return <View class="absolute items-center" style={{
      pointerEvents: "box-none", left: x() - 45, width: 90, top: top(),
    }}>
      <View class="absolute bg-white/55" style={{ width: 1, top: desk ? -14 : 34, height: 18, pointerEvents: "none" }}/>
      <View class="absolute w-1.5 h-1.5 rounded-full bg-white/85" style={{ top: desk ? -17 : 51, pointerEvents: "none" }}/>
      <Button testID={"pin-" + place} accessibilityLabel={label()} onPress={() => p.visit(place)}
        class="min-h-10 justify-center active:opacity-70">
        <View
          class={`h-7 flex-row items-center gap-1.5 px-2.5 rounded-full ${waiting() ? "bg-obf-warning/90" : (isIOS ? "" : "bg-card/80 border border-border/60")}`}
          style={!waiting() && isIOS ? { glassEffect: "regular", overflow: "hidden" } : undefined}>
          <ControlIcon name={board ? "check" : desk ? (waiting() ? "bell" : "laptop") : "memory"}
            tone={waiting() ? "warning" : board ? "link" : "default"} size={13}/>
          <Copy bold lines={1} size={11} class={waiting() ? "text-obf-warning-ink" : ""}>{label()}</Copy>
        </View>
      </Button>
    </View>;
  }
  return <View class="absolute inset-0" style={{ pointerEvents: "box-none" }} onLayout={e => size.set(e.bounds.size)}>
    {size().width > 0 && p.positions.corkboard.y * viewportHeight() > safeArea().top + 126 ? pin("corkboard") : null}
    {size().width > 0 && !crowded() && p.positions.bookshelf.y * viewportHeight() > safeArea().top + 126 ? pin("bookshelf") : null}
    {size().width > 0 && p.positions.workbench.y < 0.76 ? pin("workbench") : null}
  </View>;
}
