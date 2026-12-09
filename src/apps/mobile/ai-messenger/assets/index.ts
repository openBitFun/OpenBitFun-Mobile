import type { ImageAsset } from "nsh";
import type { TaskStatus } from "../domain/types";

import heroCanvas from "./hero-canvas.jpg";
import coverWorkstation from "./cover-workstation.jpg";
import coverBrief from "./cover-brief.jpg";

import bifangPlushIdle from "./mascots/bifang-plush-idle.png";
import bifangPlushRunning from "./mascots/bifang-plush-running.png";
import bifangPlushAwaiting from "./mascots/bifang-plush-awaiting.png";
import bifangPlushDone from "./mascots/bifang-plush-done.png";
import bifangPlushSleeping from "./mascots/bifang-plush-sleeping.png";
import bifangSmoothIdle from "./mascots/bifang-smooth-idle.png";
import bifangSmoothRunning from "./mascots/bifang-smooth-running.png";
import bifangSmoothAwaiting from "./mascots/bifang-smooth-awaiting.png";
import bifangSmoothDone from "./mascots/bifang-smooth-done.png";
import bifangSmoothSleeping from "./mascots/bifang-smooth-sleeping.png";

import blackPlushIdle from "./mascots/black-plush-idle.png";
import blackPlushRunning from "./mascots/black-plush-running.png";
import blackPlushAwaiting from "./mascots/black-plush-awaiting.png";
import blackPlushDone from "./mascots/black-plush-done.png";
import blackPlushSleeping from "./mascots/black-plush-sleeping.png";
import blackSmoothIdle from "./mascots/black-smooth-idle.png";
import blackSmoothRunning from "./mascots/black-smooth-running.png";
import blackSmoothAwaiting from "./mascots/black-smooth-awaiting.png";
import blackSmoothDone from "./mascots/black-smooth-done.png";
import blackSmoothSleeping from "./mascots/black-smooth-sleeping.png";

import orangePlushIdle from "./mascots/orange-plush-idle.png";
import orangePlushRunning from "./mascots/orange-plush-running.png";
import orangePlushAwaiting from "./mascots/orange-plush-awaiting.png";
import orangePlushDone from "./mascots/orange-plush-done.png";
import orangePlushSleeping from "./mascots/orange-plush-sleeping.png";
import orangeSmoothIdle from "./mascots/orange-smooth-idle.png";
import orangeSmoothRunning from "./mascots/orange-smooth-running.png";
import orangeSmoothAwaiting from "./mascots/orange-smooth-awaiting.png";
import orangeSmoothDone from "./mascots/orange-smooth-done.png";
import orangeSmoothSleeping from "./mascots/orange-smooth-sleeping.png";

import cyanPlushIdle from "./mascots/cyan-plush-idle.png";
import cyanPlushRunning from "./mascots/cyan-plush-running.png";
import cyanPlushAwaiting from "./mascots/cyan-plush-awaiting.png";
import cyanPlushDone from "./mascots/cyan-plush-done.png";
import cyanPlushSleeping from "./mascots/cyan-plush-sleeping.png";
import cyanSmoothIdle from "./mascots/cyan-smooth-idle.png";
import cyanSmoothRunning from "./mascots/cyan-smooth-running.png";
import cyanSmoothAwaiting from "./mascots/cyan-smooth-awaiting.png";
import cyanSmoothDone from "./mascots/cyan-smooth-done.png";
import cyanSmoothSleeping from "./mascots/cyan-smooth-sleeping.png";

import lavenderPlushIdle from "./mascots/lavender-plush-idle.png";
import lavenderPlushRunning from "./mascots/lavender-plush-running.png";
import lavenderPlushAwaiting from "./mascots/lavender-plush-awaiting.png";
import lavenderPlushDone from "./mascots/lavender-plush-done.png";
import lavenderPlushSleeping from "./mascots/lavender-plush-sleeping.png";
import lavenderSmoothIdle from "./mascots/lavender-smooth-idle.png";
import lavenderSmoothRunning from "./mascots/lavender-smooth-running.png";
import lavenderSmoothAwaiting from "./mascots/lavender-smooth-awaiting.png";
import lavenderSmoothDone from "./mascots/lavender-smooth-done.png";
import lavenderSmoothSleeping from "./mascots/lavender-smooth-sleeping.png";

import tomatoPlushIdle from "./mascots/tomato-plush-idle.png";
import tomatoPlushRunning from "./mascots/tomato-plush-running.png";
import tomatoPlushAwaiting from "./mascots/tomato-plush-awaiting.png";
import tomatoPlushDone from "./mascots/tomato-plush-done.png";
import tomatoPlushSleeping from "./mascots/tomato-plush-sleeping.png";
import tomatoSmoothIdle from "./mascots/tomato-smooth-idle.png";
import tomatoSmoothRunning from "./mascots/tomato-smooth-running.png";
import tomatoSmoothAwaiting from "./mascots/tomato-smooth-awaiting.png";
import tomatoSmoothDone from "./mascots/tomato-smooth-done.png";
import tomatoSmoothSleeping from "./mascots/tomato-smooth-sleeping.png";

export const ART = {
  heroCanvas,
  coverWorkstation,
  coverBrief
};

export type BifangColor = "bifang" | "black" | "orange" | "cyan" | "lavender" | "tomato";
export type BifangFinish = "plush" | "smooth";
export type BifangMood = "idle" | "running" | "awaiting" | "done" | "sleeping";

export interface BifangColorOption {
  key: BifangColor;
  name: string;
  hex: string;
  cushionBg: string;
  note: string;
}

export const BIFANG_COLORS: readonly BifangColorOption[] = [
  { key: "bifang", name: "毕方青", hex: "#2E8C86", cushionBg: "rgba(46, 140, 134, 0.14)", note: "《山海经》特别版" },
  { key: "black", name: "终端黑", hex: "#141414", cushionBg: "rgba(47, 207, 216, 0.13)", note: "经典原版" },
  { key: "orange", name: "暖橙", hex: "#D47628", cushionBg: "rgba(212, 118, 40, 0.15)", note: "暖阳活力" },
  { key: "cyan", name: "湖青", hex: "#07879A", cushionBg: "rgba(7, 135, 154, 0.14)", note: "清透海盐" },
  { key: "lavender", name: "薰衣草", hex: "#A995E8", cushionBg: "rgba(169, 149, 232, 0.18)", note: "数字微光" },
  { key: "tomato", name: "番茄红", hex: "#FF4A2E", cushionBg: "rgba(255, 74, 46, 0.14)", note: "热忱醒目" }
];

const MATRIX: Record<BifangColor, Record<BifangFinish, Record<BifangMood, ImageAsset>>> = {
  bifang: {
    plush: { idle: bifangPlushIdle, running: bifangPlushRunning, awaiting: bifangPlushAwaiting, done: bifangPlushDone, sleeping: bifangPlushSleeping },
    smooth: { idle: bifangSmoothIdle, running: bifangSmoothRunning, awaiting: bifangSmoothAwaiting, done: bifangSmoothDone, sleeping: bifangSmoothSleeping }
  },
  black: {
    plush: { idle: blackPlushIdle, running: blackPlushRunning, awaiting: blackPlushAwaiting, done: blackPlushDone, sleeping: blackPlushSleeping },
    smooth: { idle: blackSmoothIdle, running: blackSmoothRunning, awaiting: blackSmoothAwaiting, done: blackSmoothDone, sleeping: blackSmoothSleeping }
  },
  orange: {
    plush: { idle: orangePlushIdle, running: orangePlushRunning, awaiting: orangePlushAwaiting, done: orangePlushDone, sleeping: orangePlushSleeping },
    smooth: { idle: orangeSmoothIdle, running: orangeSmoothRunning, awaiting: orangeSmoothAwaiting, done: orangeSmoothDone, sleeping: orangeSmoothSleeping }
  },
  cyan: {
    plush: { idle: cyanPlushIdle, running: cyanPlushRunning, awaiting: cyanPlushAwaiting, done: cyanPlushDone, sleeping: cyanPlushSleeping },
    smooth: { idle: cyanSmoothIdle, running: cyanSmoothRunning, awaiting: cyanSmoothAwaiting, done: cyanSmoothDone, sleeping: cyanSmoothSleeping }
  },
  lavender: {
    plush: { idle: lavenderPlushIdle, running: lavenderPlushRunning, awaiting: lavenderPlushAwaiting, done: lavenderPlushDone, sleeping: lavenderPlushSleeping },
    smooth: { idle: lavenderSmoothIdle, running: lavenderSmoothRunning, awaiting: lavenderSmoothAwaiting, done: lavenderSmoothDone, sleeping: lavenderSmoothSleeping }
  },
  tomato: {
    plush: { idle: tomatoPlushIdle, running: tomatoPlushRunning, awaiting: tomatoPlushAwaiting, done: tomatoPlushDone, sleeping: tomatoPlushSleeping },
    smooth: { idle: tomatoSmoothIdle, running: tomatoSmoothRunning, awaiting: tomatoSmoothAwaiting, done: tomatoSmoothDone, sleeping: tomatoSmoothSleeping }
  }
};

export function mascotImage(color: BifangColor, finish: BifangFinish, mood: BifangMood): ImageAsset {
  return MATRIX[color][finish][mood];
}

export function cushionForColor(color: BifangColor): string {
  return BIFANG_COLORS.find(item => item.key === color)?.cushionBg ?? "rgba(46, 140, 134, 0.14)";
}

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

export function orbColorForMood(mood: BifangMood): string {
  switch (mood) {
    case "running": return "#2563EB";
    case "awaiting": return "#D97706";
    case "done": return "#10B981";
    case "sleeping": return "#8E8D87";
    default: return "#2FCFD8";
  }
}

export function quipForTaskStatus(status: TaskStatus, ownerName: string): string {
  switch (status) {
    case "needs_input": return `${ownerName}举手啦，等你确认读取范围`;
    case "running": return `${ownerName}正在专心推进中…`;
    case "paused": return "先歇一会儿，随时可以继续";
    case "waiting_resource": return "工作站打盹了，重连就能继续";
    case "completed": return "亮晶晶交付啦，快来看看！";
    case "cancelled": return "这项任务已经收起啦";
    default: return "我在这里随时看着进度";
  }
}
