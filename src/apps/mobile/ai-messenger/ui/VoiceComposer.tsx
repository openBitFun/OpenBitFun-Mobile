import { Canvas, effect, reduceMotion, Scroll, signal, token, View, type ScrollRef } from "nsh";
import { Button } from "nsh/base";
import { ControlIcon } from "./ControlIcon";
import { Copy } from "./Copy";

type VoiceComposerProps = {
  value: string;
  startedAt: number | null;
  readLevel: () => number;
  onCancel: () => void;
  onFinish: () => void;
};

function elapsed(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// Sample only while the listening controls are mounted. The canvas owns the
// fast updates so neither the transcript nor chat history reflows with sound.
function SpeechMeter(p: Pick<VoiceComposerProps, "readLevel">) {
  const levels = signal<number[]>([]);
  effect(() => {
    if (reduceMotion()) return;
    const timer = setInterval(() => {
      levels.set([...levels().slice(-79), p.readLevel()]);
    }, 80);
    return () => clearInterval(timer);
  });
  return <Canvas class="min-w-0 flex-1 h-8" style={{ pointerEvents: "none" }} draw={(cx, bounds) => {
    const samples = levels();
    const count = Math.max(1, Math.floor(bounds.width / 4.5));
    const middle = bounds.height / 2;
    cx.lineWidth = 2.5;
    cx.lineCap = "round";
    cx.strokeStyle = token("obf-link");
    for (let i = 0; i < count; i++) {
      const x = (i + 0.5) * bounds.width / count;
      const level = reduceMotion() ? 0 : samples[samples.length - count + i] ?? 0;
      const height = Math.max(0.3, (middle - 2) * level);
      cx.globalAlpha = Math.min(1, 0.28 + level * 1.4);
      cx.beginPath();
      cx.moveTo(x, middle - height);
      cx.lineTo(x, middle + height);
      cx.stroke();
    }
  }}/>;
}

export function VoiceComposer(p: VoiceComposerProps) {
  const seconds = signal(0);
  let preview: ScrollRef | undefined;
  effect(() => {
    const start = p.startedAt;
    if (start === null) return;
    const timer = setInterval(() => seconds.set(Math.max(0, Math.floor((Date.now() - start) / 1000))), 1000);
    return () => clearInterval(timer);
  });

  return <View testID="speech-listening-bar" class="w-full pt-2">
    <Scroll ref={node => { preview = node; }} class="mx-4 max-h-[108px]">
      <View onLayout={e => preview?.scrollTo({ y: Math.max(0, e.bounds.size.height - 108), animated: false })}>
        <Copy size={17} muted={!p.value}>{p.value || (p.startedAt === null ? "正在准备听写…" : "请说话…")}</Copy>
      </View>
    </Scroll>
    <View class="flex-row items-center gap-2 pt-1">
      <Button testID="speech-cancel" accessibilityLabel="取消听写，保留原稿" onPress={p.onCancel}
        class="w-11 h-11 items-center justify-center active:opacity-50">
        <ControlIcon name="close" size={24}/>
      </Button>
      {p.startedAt === null ? <View class="flex-1"/> : <>
        <SpeechMeter readLevel={p.readLevel}/>
        <View class="min-w-10 items-end">
          <Copy size={14} muted lines={1}>{elapsed(seconds())}</Copy>
        </View>
      </>}
      <Button testID="speech-stop" accessibilityLabel="完成听写，放入草稿" onPress={p.onFinish}
        disabled={p.startedAt === null} class="h-11 w-11 items-center justify-center active:opacity-60 disabled:opacity-40">
        <View class="h-9 w-9 rounded-full bg-primary items-center justify-center">
          <ControlIcon name="check" size={20} inverted/>
        </View>
      </Button>
    </View>
  </View>;
}
