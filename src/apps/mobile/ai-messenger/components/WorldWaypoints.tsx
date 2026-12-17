import { safeArea, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { CabinMarkers, RoomId } from "../domain/world.ts";
import { Copy } from "../ui";

type Shore = "leftExit" | "rightExit";
const LABELS: Record<RoomId, string> = { cabin: "小屋", studio: "工作室", garden: "花园" };

export function WorldWaypoints(p: {
  room: RoomId;
  positions: CabinMarkers;
  aspect?: number;
  visit: (room: RoomId) => void;
}) {
  const size = signal({ width: 0, height: 0 });
  const height = () => p.aspect && p.aspect > 0
    ? Math.min(size().height, size().width / p.aspect) : size().height;

  function shore(edge: Shore, destination: RoomId) {
    const x = () => p.positions[edge].x * size().width;
    const y = () => p.positions[edge].y * height();
    return <View class="absolute items-center" style={{
      pointerEvents: "box-none",
      width: 80,
      left: Math.max(4, Math.min(size().width - 84, x() - 40)),
      top: Math.max(safeArea().top + 46, Math.min(size().height - safeArea().bottom - 112, y() + 8)),
    }}>
      <Button testID={"world-waypoint-" + destination} accessibilityLabel={"前往" + LABELS[destination]}
        onPress={() => p.visit(destination)}
        class="h-11 w-20 items-center justify-center active:opacity-70">
        <View class="h-8 min-w-16 flex-row items-center justify-center rounded-full border border-white/35 bg-card/65 px-3">
          <Copy size={12} bold lines={1}>{LABELS[destination]}</Copy>
        </View>
      </Button>
    </View>;
  }

  return <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}
    onLayout={e => size.set(e.bounds.size)}>
    {size().width > 0 && p.room !== "studio"
      ? shore("leftExit", p.room === "cabin" ? "studio" : "cabin") : null}
    {size().width > 0 && p.room !== "garden"
      ? shore("rightExit", p.room === "cabin" ? "garden" : "cabin") : null}
  </View>;
}
