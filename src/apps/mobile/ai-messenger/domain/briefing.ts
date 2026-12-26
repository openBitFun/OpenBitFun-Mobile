import { allowedLink } from "./plugins.ts";

export type BriefingPlan = {
  version: number; enabled: boolean; days: "daily" | "weekdays"; time: string;
  source: "both" | "github" | "gmail"; timeZone: string; nextDay: string | null; due: boolean;
};
export type DigestEntry = { kind: "mail" | "merge"; title: string; target: string; url?: string; at?: string; summary?: string };
export type DailyDigest = {
  day: string; body: string; mailCount: number; githubCount: number; created: number;
  entries?: DigestEntry[]; unavailable?: string[];
};
export const sources = { both: "GitHub 和 Gmail", github: "GitHub 合入", gmail: "Gmail 新邮件" };
export const days = { daily: "每天", weekdays: "周一至周五" };

export function calendarDay(day: string) {
  return Number(day.slice(5, 7)) + " 月 " + Number(day.slice(8)) + " 日";
}
export function nextCheck(plan: BriefingPlan) {
  if (!plan.enabled) return "已暂停";
  if (plan.due || !plan.nextDay) return "等待同步";
  return calendarDay(plan.nextDay) + " " + plan.time;
}
export function clockTime(text: string) {
  const m = /^([01]?\d|2[0-3])[:：]?([0-5]\d)$/.exec(text.trim());
  return m ? m[1].padStart(2, "0") + ":" + m[2] : null;
}
export function digestLink(item: DigestEntry) {
  if (!item.url) return;
  try {
    const url = new URL(allowedLink(item.url));
    if (item.kind === "merge" && url.hostname === "github.com" &&
        /^\/[\w.-]+\/[\w.-]+\/pull\/\d+\/?$/.test(url.pathname)) return url.href;
    if (item.kind === "mail" && url.hostname === "mail.google.com" &&
        url.pathname === "/mail/u/" && /^#all\/[\w-]+$/.test(url.hash)) return url.href;
  } catch { /* Keep the title readable without an invalid external link. */ }
}
export function digestSummary(digest: DailyDigest) {
  const counts = [digest.githubCount ? digest.githubCount + " 个 PR 已合入" : "",
    digest.mailCount ? "收到 " + digest.mailCount + " 封新邮件" : ""].filter(Boolean);
  return counts.join("，") || (digest.unavailable?.length ? "已同步的记录里没有新动态" : "暂无新动态");
}
