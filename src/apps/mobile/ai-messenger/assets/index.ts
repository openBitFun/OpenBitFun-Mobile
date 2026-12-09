import bifangIdle from "./mascots/bifang-idle.png";
import bifangThinking from "./mascots/bifang-thinking.png";
import bifangRunning from "./mascots/bifang-running.png";
import bifangAwaiting from "./mascots/bifang-awaiting.png";
import bifangDone from "./mascots/bifang-done.png";
import bifangSleeping from "./mascots/bifang-sleeping.png";
import agentResearch from "./mascots/agent-research.png";
import agentResearchAwaiting from "./mascots/agent-research-awaiting.png";
import agentWriting from "./mascots/agent-writing.png";
import agentCode from "./mascots/agent-code.png";
import heroCanvas from "./hero-canvas.jpg";
import coverWorkstation from "./cover-workstation.jpg";
import coverBrief from "./cover-brief.jpg";
import type { ImageAsset } from "nsh";
import type { TaskStatus } from "../domain/types";

export const ART = {
  heroCanvas,
  coverWorkstation,
  coverBrief
};

export const MASCOTS = {
  bifangIdle,
  bifangThinking,
  bifangRunning,
  bifangAwaiting,
  bifangDone,
  bifangSleeping,
  agentResearch,
  agentResearchAwaiting,
  agentWriting,
  agentCode
};

export type BifangMood = "idle" | "thinking" | "running" | "awaiting" | "done" | "sleeping";

export function moodFromTaskStatus(status?: TaskStatus): BifangMood {
  switch (status) {
    case "needs_input": return "awaiting";
    case "running":
    case "queued": return "running";
    case "completed": return "done";
    case "paused":
    case "waiting_resource":
    case "cancelled":
    case "failed": return "sleeping";
    default: return "idle";
  }
}

export function mascotForAgent(agentId: string, mood: BifangMood = "idle"): ImageAsset {
  if (agentId === "research") {
    return mood === "awaiting" ? MASCOTS.agentResearchAwaiting : MASCOTS.agentResearch;
  }
  if (agentId === "writing") return MASCOTS.agentWriting;
  if (agentId === "code") return MASCOTS.agentCode;
  switch (mood) {
    case "thinking": return MASCOTS.bifangThinking;
    case "running": return MASCOTS.bifangRunning;
    case "awaiting": return MASCOTS.bifangAwaiting;
    case "done": return MASCOTS.bifangDone;
    case "sleeping": return MASCOTS.bifangSleeping;
    default: return MASCOTS.bifangIdle;
  }
}

export function orbColorForMood(mood: BifangMood): string {
  switch (mood) {
    case "thinking": return "#7B43F8";
    case "running": return "#2563EB";
    case "awaiting": return "#D97706";
    case "done": return "#10B981";
    case "sleeping": return "#8E8D87";
    default: return "#2FCFD8";
  }
}

export function quipForTaskStatus(status: TaskStatus, ownerName: string): string {
  switch (status) {
    case "needs_input": return `${ownerName}举手啦，等你确认范围`;
    case "running": return `${ownerName}正在专心推进中…`;
    case "paused": return "先歇一会儿，随时可以继续";
    case "waiting_resource": return "工作站打盹了，重连就能继续";
    case "completed": return "亮晶晶交付啦，快来看看！";
    case "cancelled": return "这项任务已经收起啦";
    default: return "我在这里随时看着进度";
  }
}
