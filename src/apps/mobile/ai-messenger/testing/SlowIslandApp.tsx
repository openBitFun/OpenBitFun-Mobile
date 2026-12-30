import { effect, mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { NativeIslandView } from "../components/NativeIslandView";
import { WorldScreen } from "../screens/WorldScreen";
import { Copy } from "../ui";

// Let the test deliver the first frame on demand, independent of GPU speed.
const firstFrame = signal<{ render: () => void } | null>(null);
function SlowIsland(p: Parameters<typeof NativeIslandView>[0]) {
  const frame = { render: p.onReady };
  firstFrame.set(frame);
  effect(() => () => {
    if (firstFrame() === frame) firstFrame.set(null);
  });
  return <View testID="slow-island" class="flex-1"/>;
}

mount(() => <View class="flex-1">
  <WorldScreen islandView={SlowIsland}/>
  {firstFrame() ? <Button testID="render-first-frame" class="absolute right-3 top-40 h-11 px-3 bg-card rounded-full justify-center"
    onPress={() => { firstFrame()?.render(); firstFrame.set(null); }}><Copy>模拟首帧</Copy></Button> : null}
</View>);
