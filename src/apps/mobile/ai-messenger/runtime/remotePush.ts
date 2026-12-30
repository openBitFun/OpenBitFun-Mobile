import { signal } from "nsh";
import { Community } from "bifang-native";
import type { NotificationPreferences } from "../domain/messageNotifications.ts";
import { pushDestination, registration } from "../domain/remotePush.ts";

type Session = { account: string; prefs: NotificationPreferences; enabled: boolean; active: boolean };
type Result = { revision?: string; press?: string; ok?: boolean; space?: string; messageId?: string; seq?: number };
export const remoteStatus = signal<"local" | "waiting" | "ready">("local");
export const remotePress = signal<{ account: string; space?: string } | null>(null);
let session: Session | undefined;
let bound = "";
let lastRequest = 0;
let nextAttempt = 0;
let lastHeartbeat = 0;
let revision = "";
let removalPending = false;
let lastPress = "";
let enabled = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let pending = Promise.resolve();
const received = new Set<string>();
const read = new Set<string>();

async function call(op: string, account: string, body?: object, event?: string): Promise<Result> {
  return JSON.parse(await Community.remotePush(op, JSON.stringify({ account, body, event })));
}

export function remoteBound(account: string) {
  return !!account && bound === account && session?.enabled;
}

export function remoteReceipt(account: string, id: string, opened: boolean) {
  if (!remoteBound(account) || !id.startsWith("im:")) return;
  const set = opened ? read : received;
  if (set.size < 32) set.add(id.slice(3));
}

function resetBinding() {
  bound = "";
  revision = "";
  lastRequest = nextAttempt = lastHeartbeat = 0;
  received.clear();
  read.clear();
  remoteStatus.set("local");
}

async function sync(s: Session, changed: boolean) {
  if (s !== session) return;
  const { account, active, prefs } = s;
  const now = Date.now();
  if (!s.enabled) {
    if (enabled || changed) {
      enabled = false;
      resetBinding();
      removalPending = !!account;
      await call("disable", account);
    }
    if (removalPending && now >= nextAttempt) {
      await call("remove", account);
      removalPending = false;
    }
    return;
  }
  removalPending = false;
  if (!enabled || (active && !bound && now - lastRequest >= 60000)) {
    lastRequest = now;
    enabled = true;
    remoteStatus.set("waiting");
    await call("enable", account);
  }
  const host = await call("poll", account);
  if (host.press) {
    const event = host.press;
    lastPress = event;
    void call("resolve", account, undefined, event).then(pushDestination).catch(() => null).then(target => {
      if (session?.account === account && lastPress === event) remotePress.set({ account, space: target?.space });
    });
  }
  if (s !== session) return;
  if (!host.revision) {
    if (now - lastRequest >= 10000) remoteStatus.set("local");
    return;
  }
  if ((changed || revision !== host.revision || !bound) && now >= nextAttempt) {
    const result = await call("register", account, registration(prefs, active));
    if (s !== session || !result.ok) return;
    revision = host.revision;
    bound = account;
    lastHeartbeat = now;
    remoteStatus.set("ready");
  }
  if (bound && (received.size || read.size || now - lastHeartbeat >= 20000 || !active)) {
    const batch = { active, received: [...received], read: [...read] };
    const result = await call("update", account, batch);
    if (s !== session || !result.ok) return;
    batch.received.forEach(id => received.delete(id));
    batch.read.forEach(id => read.delete(id));
    lastHeartbeat = now;
  }
}

export function watchRemote(s: Session) {
  const old = session;
  const changed = !old || old.account !== s.account || old.enabled !== s.enabled || old.prefs !== s.prefs;
  if (old?.account !== s.account) {
    resetBinding();
    lastPress = "";
    remotePress.set(null);
  }
  if (changed) nextAttempt = 0;
  if (old?.active !== s.active) lastHeartbeat = 0;
  session = s;
  const run = (initial: boolean) => {
    pending = pending.then(() => sync(s, initial && changed)).catch(() => {
      if (s !== session) return;
      bound = "";
      nextAttempt = Date.now() + 30000;
      remoteStatus.set("local");
    }).finally(() => {
      if (s === session && s.active && (s.enabled || removalPending)) {
        timer = setTimeout(() => run(false), removalPending ? 30000 : bound ? 3000 : 2000);
      }
    });
  };
  run(true);
  return () => {
    if (timer) clearTimeout(timer);
    // Cancel scheduled work without disturbing a replacement session.
    if (s === session) session = { ...s };
  };
}
