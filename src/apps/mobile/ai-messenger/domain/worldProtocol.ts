import type { GuestbookStamp } from "./world.ts";

export type WorldProtocolKind =
  | "mail"
  | "guestbook"
  | "relay"
  | "relay_approval"
  | "mention"
  | "dm";

export interface EncodedWorldMessage {
  text: string;
  ex: string;
}

export interface ParsedWorldEvent {
  kind: WorldProtocolKind;
  body: string;
  stamp?: GuestbookStamp;
  needsApproval?: boolean;
}

const VALID_STAMPS = new Set<GuestbookStamp>(["flower", "tea", "star", "paw"]);

export function encodeWorldMail(body: string): EncodedWorldMessage {
  const clean = body.trim();
  return {
    text: `[信箱纸条] ${clean}`,
    ex: "bf:1:mail",
  };
}

export function encodeWorldGuestbook(stamp: GuestbookStamp, body: string): EncodedWorldMessage {
  const clean = body.trim();
  return {
    text: `[串门留言:${stamp}] ${clean}`,
    ex: `bf:1:guestbook:${stamp}`,
  };
}

export function encodeAssistantRelay(body: string, needsApproval = false): EncodedWorldMessage {
  const clean = body.trim();
  return {
    text: `${needsApproval ? "[助理请示]" : "[助理转告]"} ${clean}`,
    ex: needsApproval ? "bf:1:relay_approval" : "bf:1:relay",
  };
}

export function detectMentionForUser(
  text: string,
  currentUserName?: string | null,
  currentUserId?: string | null,
): boolean {
  // Quoted names belong to the original message, not the new mention list.
  const low = text.replace(/^\s*>.*$/gm, "").toLowerCase();
  if (!low.includes("@")) return false;
  for (const value of [currentUserName, currentUserId]) {
    const name = value?.trim().toLowerCase();
    if (!name) continue;
    const tag = "@" + name;
    let at = low.indexOf(tag);
    while (at !== -1) {
      const before = low.slice(Math.max(0, at - 1), at);
      const after = low.slice(at + tag.length);
      // Do not notify for an email address or a longer handle with this prefix.
      if (!/[a-z0-9_.+-]/.test(before) && !/^[\p{L}\p{N}_-]/u.test(after)) return true;
      at = low.indexOf(tag, at + 1);
    }
  }
  return false;
}

export function parseWorldProtocolMessage(input: {
  text: string;
  ex?: string | null;
  space?: string;
  currentUserName?: string | null;
  currentUserId?: string | null;
}): ParsedWorldEvent | null {
  const raw = input.text.trim();
  const ex = (input.ex ?? "").trim();

  if (ex === "bf:1:mail" || raw.startsWith("[信箱纸条]")) {
    return {
      kind: "mail",
      body: raw.replace(/^\[信箱纸条\]\s*/, "").trim() || raw,
    };
  }

  if (ex.startsWith("bf:1:guestbook:") || raw.startsWith("[串门留言:")) {
    let stamp: GuestbookStamp = "flower";
    if (ex.startsWith("bf:1:guestbook:")) {
      const s = ex.slice("bf:1:guestbook:".length) as GuestbookStamp;
      if (VALID_STAMPS.has(s)) stamp = s;
    } else {
      const m = raw.match(/^\[串门留言:([a-z]+)\]/);
      if (m && VALID_STAMPS.has(m[1] as GuestbookStamp)) stamp = m[1] as GuestbookStamp;
    }
    return {
      kind: "guestbook",
      stamp,
      body: raw.replace(/^\[串门留言:[a-z]+\]\s*/, "").trim() || raw,
    };
  }

  if (ex === "bf:1:relay_approval" || raw.startsWith("[助理请示]")) {
    return {
      kind: "relay_approval",
      needsApproval: true,
      body: raw.replace(/^\[助理请示\]\s*/, "").trim() || raw,
    };
  }

  if (ex === "bf:1:relay" || raw.startsWith("[助理转告]")) {
    return {
      kind: "relay",
      needsApproval: false,
      body: raw.replace(/^\[助理转告\]\s*/, "").trim() || raw,
    };
  }

  if (detectMentionForUser(raw, input.currentUserName, input.currentUserId)) {
    return { kind: "mention", body: raw };
  }

  if (input.space?.startsWith("dm:")) {
    return { kind: "dm", body: raw };
  }

  return null;
}
