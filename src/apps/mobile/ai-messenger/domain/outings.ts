import type { Conversation, Outing, OutingPeriod, State } from "./types.ts";

export const outingConversationId = "im-xiaolin";
export const outingMemoryId = "outing-time-preference";

export type OutingAction =
  | { type: "start_outing"; now: number; text?: string }
  | { type: "outing_note"; text: string; period?: OutingPeriod; outingId?: string; now: number }
  | { type: "share_outing"; body: string; outingId?: string; now: number }
  | { type: "outing_reply" | "close_outing" | "remember_outing_period"; outingId?: string; now: number };

const options = {
  any: { question: "周六还是周日方便？", answer: "周六下午三点我有空，一起去呀。", label: "周末" },
  morning: { question: "周六上午十点，或者周日上午十点半，哪个时间方便？", answer: "周六上午十点我有空，一起去呀。", label: "上午" },
  afternoon: { question: "周六下午三点，或者周日下午两点，哪个时间方便？", answer: "周六下午三点我有空，一起去呀。", label: "下午" },
  evening: { question: "周六晚上六点，或者周日晚上六点半，哪个时间方便？", answer: "周六晚上六点我有空，一起去呀。", label: "晚上" }
};

export function outingContact(): Conversation {
  return {
    id: outingConversationId, title: "小林", subtitle: "朋友 · 演示联系人", kind: "direct",
    participantIds: ["user", "xiaolin"], messageIds: [], unreadCount: 0, revision: 0
  };
}

export function outingInvitation(outing?: Outing): string {
  return "小林，周末要不要一起去看展？" + options[outing?.period ?? "any"].question;
}

const periodNames = { 上午: "morning", 下午: "afternoon", 晚上: "evening", 时间都行: "any" } as const;
const affirmativePrefixes = ["", "约", "约在", "改到", "改成", "改为", "安排在", "定在", "选", "周末看展优先", "优先"];
const affirmativeEndings = ["", "也行", "可以", "也可以", "都行", "有空", "比较方便", "方便"];

// Only explicit, unambiguous time choices affect this offline demo. Other
// notes stay private, with the invitation still editable before sharing.
function statedPeriod(text: string): OutingPeriod | undefined {
  const choices = new Set<OutingPeriod>();
  const unavailable = new Set<OutingPeriod>();
  for (const part of text.trim().split(/[，,。；;！!]/)) {
    const clause = part.trim();
    const match = /上午|下午|晚上|时间都行/.exec(clause);
    if (!match) continue;
    const period = periodNames[match[0] as keyof typeof periodNames];
    const before = clause.slice(0, match.index);
    const after = clause.slice(match.index + match[0].length);
    if (/(?:别选|不要约在?|不选|避开|不方便约在?)$/.test(before) ||
        /^(?:不行|不方便|没空|有事|有私事)/.test(after)) {
      unavailable.add(period);
      continue;
    }
    const prefix = before.replace(/^(?:或者|还是|那就|那|就|是)/, "").replace(/^(?:我)?(?:这次)?(?:想|希望|打算)?/, "");
    if (affirmativePrefixes.includes(prefix) && affirmativeEndings.includes(after)) choices.add(period);
  }
  if (choices.size !== 1) return undefined;
  const [choice] = choices;
  return unavailable.has(choice) ? undefined : choice;
}

type SendText = (state: State, conversationId: string, authorId: string, body: string, now: number, outingId: string) => State;

export function reduceOuting(state: State, action: OutingAction, sendText: SendText): State {
  const outing = state.outing;
  if (action.type !== "start_outing" && (!outing || (action.outingId && action.outingId !== outing.id))) return state;

  switch (action.type) {
    case "start_outing": {
      if (outing && outing.phase !== "closed") return state;
      const saved = state.memories.find(item => item.id === outingMemoryId && item.scope === "偏好");
      const period = statedPeriod(saved?.text ?? "") ?? "any";
      const draft: Outing = { id: "outing-" + (state.sequence + 1), phase: "draft", period, notes: [] };
      const next = sendText({ ...state, outing: draft }, "primary", "user",
        action.text?.trim() || "这周末想约小林去看展，帮我问问她哪天方便。", action.now, draft.id);
      const reply = period === "any"
        ? "想约上午还是下午？我可以先拟一句邀请，等你看过再发给小林。"
        : `记得你看展喜欢${options[period].label}。我先按这个时间拟了邀请，这回也可以换。`;
      return sendText(next, "primary", "bifang", reply, action.now, draft.id);
    }
    case "outing_note": {
      const text = action.text.trim();
      if (outing?.phase !== "draft" || !text) return state;
      const period = action.period ?? statedPeriod(text);
      const draft: Outing = { ...outing, period: period ?? outing.period, notes: [...outing.notes, text] };
      const next = sendText({ ...state, outing: draft }, "primary", "user", text, action.now, outing.id);
      const reply = period
        ? `好，我把邀请时间改成了${options[period].label}。你可以再改一改措辞。`
        : "这条补充留在我们这里。要让小林知道哪一部分，可以在邀请里改。";
      return sendText(next, "primary", "bifang", reply, action.now, outing.id);
    }
    case "remember_outing_period": {
      if (!outing || outing.period === "any") return state;
      const text = "周末看展优先" + options[outing.period].label;
      if (state.memories.some(item => item.id === outingMemoryId && item.text === text)) return state;
      return {
        ...state,
        memories: [
          { id: outingMemoryId, scope: "偏好", text, source: "毕方私聊 · 周末看展" },
          ...state.memories.filter(item => item.id !== outingMemoryId)
        ]
      };
    }
    case "share_outing": {
      const body = action.body.trim();
      if (outing?.phase !== "draft" || !body) return state;
      const conversations = state.conversations.some(item => item.id === outingConversationId)
        ? state.conversations : [...state.conversations, outingContact()];
      const next = sendText({ ...state, conversations, outing: { ...outing, phase: "shared", sharedBody: body } },
        outingConversationId, "user", body, action.now, outing.id);
      return sendText(next, "primary", "bifang", "邀请已放进你和小林的对话，等她回复。", action.now, outing.id);
    }
    case "outing_reply": {
      if (outing?.phase !== "shared") return state;
      const reply = outing.sharedBody === outingInvitation(outing)
        ? options[outing.period].answer : "收到你的邀请啦，我们再对一下时间吧。";
      const next = sendText({ ...state, outing: { ...outing, phase: "replied", reply } },
        outingConversationId, "xiaolin", reply, action.now, outing.id);
      return sendText(next, "primary", "bifang", `小林回了：「${reply}」`, action.now, outing.id);
    }
    case "close_outing": {
      if (outing?.phase !== "replied") return state;
      return sendText({ ...state, outing: { ...outing, phase: "closed" } },
        "primary", "user", "收到，这件事先跟到这里。", action.now, outing.id);
    }
  }
}
