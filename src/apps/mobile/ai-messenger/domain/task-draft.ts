import type { State, Task } from "./types.ts";

type Directory = "loading" | "ready" | "failed";

export function computerIssue(state: State, id: string | undefined, directory: Directory, saving = false) {
  const device = state.devices.find(item => item.id === id);
  if (saving) return "正在保存访问设置";
  if (device?.awarenessEnabled === false) return "已暂停访问";
  if (directory !== "ready" || device?.presenceUnknown) return "连接状态待确认";
  if (!device) return "原电脑不可用";
  if (device.compatible === false) return "电脑端需要更新";
  if (!device.online) return "离线";
}

export function taskContext(state: State, task: Task, directory: Directory, saving = false) {
  if (task.requestedTarget === "mobile") {
    const source = state.conversations.find(c => c.id === task.conversationId && c.kind !== "direct");
    return source?.title || "原对话不可用";
  }
  const name = state.devices.find(item => item.id === task.deviceId)?.name;
  return [name, computerIssue(state, task.deviceId, directory, saving)].filter(Boolean).join(" · ");
}

/** Only compose user-visible text. Sending and permission decisions remain separate. */
export function goalText(state: State, task: Pick<Task, "conversationId" | "title" | "objective" | "requestedTarget" | "deviceId">) {
  const thread = state.conversations.find(item => item.id === task.conversationId);
  if (!thread || thread.kind === "direct") return;
  const lines = task.title === task.objective ? [task.objective] : [task.title, task.objective];
  if (task.requestedTarget === "connected") {
    const device = state.devices.find(item => item.id === task.deviceId);
    if (!device?.online || device.compatible === false || device.presenceUnknown || device.awarenessEnabled === false) return;
    lines.push("仅使用电脑「" + device.name + "」的工作上下文，操作前请先向我确认。");
  }
  return lines.join("\n");
}

export function taskRequest(state: State, task: Task, discussion = false) {
  if (discussion && (task.status !== "draft" || (task.requestedTarget !== "connected" && !task.discussionOnly))) return;
  const goal = goalText(state, discussion ? { ...task, requestedTarget: "mobile" } : task);
  if (!goal) return;
  const lines = [goal];
  for (const id of task.instructionIds) {
    const instruction = state.instructions.find(item => item.id === id && item.taskId === task.id);
    if (instruction) lines.push(instruction.text);
  }
  return lines.join("\n");
}
