import { effect, mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";
import { listNativeMemories } from "../runtime/bridge";
import { Copy } from "../ui";

function MemoryApp() {
  const ready = signal(false);
  const result = signal("读取");
  const id = "proposal-" + Date.now();
  effect(() => {
    if (!nativeBootReady()) return;
    appState.set(reduce(createCleanState(), { type: "propose_memory", conversationId: "primary",
      proposalId: id, scope: "偏好", text: "每周回顾先列待决定的事，再列已完成的事。", source: "本次对话", now: Date.now() }));
    ready.set(true);
  });
  async function read() {
    const rows = await listNativeMemories();
    const row = rows.find(item => item.id === id);
    result.set(!row ? "原生缺失" : row.scope === "偏好" && row.text === "每周回顾先列待决定的事，再列已完成的事。" ? "原生存在" : "记录不符");
  }
  return <View class="flex-1">
    {ready() ? <AppShell/> : null}
    <Button testID="read-native" class="absolute top-6 right-3 min-h-11" onPress={() => void read()}>
      <Copy>{result()}</Copy>
    </Button>
  </View>;
}

mount(MemoryApp);
