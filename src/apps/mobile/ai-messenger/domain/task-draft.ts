import type { State, Task } from "./types.ts";

export function taskContext(state: State, task: Task) {
  if (task.requestedTarget === "mobile") return "此手机";
  const device = state.devices.find(item => item.id === task.deviceId);
  return device ? device.name + (device.online ? "" : " · 离线") : "原电脑不可用";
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

export function taskRequest(state: State, task: Task) {
  const goal = goalText(state, task);
  if (!goal) return;
  const lines = [goal];
  for (const id of task.instructionIds) {
    const instruction = state.instructions.find(item => item.id === id && item.taskId === task.id);
    if (instruction) lines.push(instruction.text);
  }
  return lines.join("\n");
}
