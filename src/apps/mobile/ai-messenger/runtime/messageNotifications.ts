import { lifecycle, Notifications, platform, signal, Storage, type NotificationPermission } from "nsh";
import {
  defaultPreferences, deliveryFor, readPosted, readPreferences, sameTarget, systemContent,
  type MessageKind, type MessageTarget, type NotificationPreferences, type PostedMessage,
} from "../domain/messageNotifications.ts";

const settingsKey = "bf.im.preferences.v1";
const postedKey = "bf.im.posted.v1";
export const notificationPreferences = signal({ ...defaultPreferences });
export const notificationPermission = signal<NotificationPermission | "loading">("loading");
export const notificationSettingsReady = signal(false);
export const notificationError = signal("");
export const visibleChat = signal<MessageTarget | null>(null);
const supported = platform.os !== "web";
let posted: PostedMessage[] = [];
let serial = 0;
let asking = false;

const ready = Promise.all([Storage.getItem(settingsKey), Storage.getItem(postedKey)]).then(([prefs, rows]) => {
  notificationPreferences.set(readPreferences(prefs));
  posted = readPosted(rows);
}).catch(() => notificationError.set("无法读取本机通知设置")).finally(() => notificationSettingsReady.set(true));

// Serialize native posts, reads and sign-out. A delayed show must not outlive a
// newer close, and a cold-start press must see the record written before show.
let pending: Promise<unknown> = ready;
function enqueue(work: () => Promise<void>) {
  pending = pending.then(work).catch(() => notificationError.set("系统通知暂不可用，请检查系统设置"));
}

export async function checkNotifications(request = false) {
  // The OS dialog can reactivate the app before requestPermission resolves.
  // A passive foreground refresh must never supersede the user's opt-in.
  if (asking) return;
  if (request) asking = true;
  const current = ++serial;
  try {
    const access = !supported ? "unavailable" : request
      ? await Notifications.requestPermission() : await Notifications.permission();
    if (serial !== current) return;
    notificationPermission.set(access);
    if (request && access === "granted") setNotificationPreference("system", true);
  } catch {
    if (serial === current) notificationPermission.set("unavailable");
  } finally {
    if (request) asking = false;
  }
}

export function setNotificationPreference(key: keyof NotificationPreferences, value: boolean) {
  const next = { ...notificationPreferences(), [key]: value };
  notificationPreferences.set(next);
  notificationError.set("");
  enqueue(() => Storage.setItem(settingsKey, JSON.stringify(next)));
  if ((key === "system" && !value) || (key === "preview" && !value) || (key === "quiet" && value)) {
    closePosted(() => true);
  }
}

export function updateSystemBadge(count: number) {
  if (!supported || notificationPermission() !== "granted") return;
  enqueue(() => Notifications.setBadge(count));
}

export function postMessage(
  alert: MessageTarget & { kind: MessageKind; title: string; body: string; seq?: number },
  account: string, stillCurrent: () => boolean, count: () => number,
) {
  if (!supported || !account) return;
  enqueue(async () => {
    const prefs = notificationPreferences();
    if (!stillCurrent() || deliveryFor(prefs, alert, lifecycle() === "active", visibleChat(),
        notificationPermission() === "granted") !== "system") return;
    const old = posted.find(row => row.account === account && sameTarget(row, alert));
    const id = old?.id ?? "bf-im-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const row: PostedMessage = { id, account, source: alert.source, space: alert.space, seq: alert.seq };
    const next = [...posted.filter(item => item.id !== id), row];
    const dropped = next.length > 64 ? next.shift() : undefined;
    await Storage.setItem(postedKey, JSON.stringify(next));
    posted = next;
    if (dropped) await Notifications.close(dropped.id).catch(() => {});
    if (!stillCurrent() || prefs !== notificationPreferences() || lifecycle() === "active") return;
    // Android attaches the current count when the notification is posted.
    await Notifications.setBadge(count()).catch(() => {});
    if (!stillCurrent() || prefs !== notificationPreferences() || lifecycle() === "active") return;
    if (!await Notifications.show({ id, ...systemContent(alert.title, alert.body, prefs.preview) })) {
      void checkNotifications();
    }
  });
}

export function closePosted(matches: (row: PostedMessage) => boolean) {
  if (!supported) return;
  enqueue(async () => {
    const removed = posted.filter(matches);
    if (!removed.length) return;
    posted = posted.filter(row => !removed.includes(row));
    await Promise.all(removed.map(row => Notifications.close(row.id).catch(() => {})));
    await Storage.setItem(postedKey, JSON.stringify(posted));
  });
}

export function watchMessagePress(onPress: (row: PostedMessage) => void) {
  if (!supported) return;
  try {
    let live = true;
    const off = Notifications.on("press", ({ id }) => {
      if (!id.startsWith("bf-im-")) return;
      void ready.then(() => {
        const row = posted.find(item => item.id === id);
        if (live && row) onPress(row);
      });
    });
    return () => { live = false; off(); };
  } catch { return; }
}
