import assert from "node:assert/strict";
import test from "node:test";
import { initialState, latestMessages, reduce } from "./model.ts";
import { outingConversationId, outingInvitation, outingMemoryId } from "./outings.ts";
import type { State } from "./types.ts";

const start = (state: State) => reduce(state, { type: "start_outing", now: 1 });
const share = (state: State, body = outingInvitation(state.outing)) => reduce(state, { type: "share_outing", body, now: 3 });
const receive = (state: State) => reduce(state, { type: "outing_reply", now: 4 });
const close = (state: State) => reduce(state, { type: "close_outing", now: 5 });

test("a personal request works offline and shares only the approved invitation", () => {
  const base = reduce(initialState(), { type: "set_connected_online", online: false, now: 0 });
  let state = start(base);
  state = reduce(state, { type: "outing_note", text: "下午，别太晚，我晚上要陪家人。", now: 2 });
  state = reduce(state, { type: "outing_note", text: "家里的事情只跟你说。", now: 2 });
  assert.equal(state.outing?.period, "afternoon");
  assert.deepEqual(state.outing?.notes, ["下午，别太晚，我晚上要陪家人。", "家里的事情只跟你说。"]);
  assert.equal(latestMessages(state, outingConversationId).length, 0);
  const invitation = outingInvitation(state.outing);
  assert.match(invitation, /周六下午三点/);
  assert.doesNotMatch(invitation, /家人|家里|别太晚/);
  state = share(state);
  assert.deepEqual(latestMessages(state, outingConversationId).map(m => m.text), [invitation]);
  state = receive(state);
  assert.equal(state.outing?.phase, "replied");
  const replies = latestMessages(state, outingConversationId);
  assert.deepEqual(replies.map(m => m.authorId), ["user", "xiaolin"]);
  assert.match(replies[1].text, /周六下午三点/);
  const followUp = latestMessages(state, "primary").at(-1)!;
  assert.equal(followUp.authorId, "bifang");
  assert.equal(followUp.outingId, replies[1].outingId);
  assert.match(followUp.text, /小林回了/);
  assert.equal(state.tasks.length, base.tasks.length);
  assert.equal(close(state).outing?.phase, "closed");
});

test("edits are authoritative and a simulated response never invents a time from a discarded draft", () => {
  const draft = start(initialState());
  const body = "小林，有空一起看看展览目录吗？";
  const received = receive(share(draft, body));
  assert.equal(latestMessages(received, outingConversationId)[0].text, body);
  assert.doesNotMatch(received.outing?.reply ?? "", /周六|周日|点/);
});

test("an invitation and acknowledgement happen only once and an old preview cannot send a newer outing", () => {
  const base = initialState();
  assert.equal(receive(base), base);
  const draft = start(base);
  assert.equal(start(draft), draft);
  assert.equal(share(draft, "  "), draft);
  assert.equal(close(draft), draft);
  const shared = share(draft);
  assert.equal(share(shared), shared);
  const received = receive(shared);
  assert.equal(receive(received), received);
  const closed = close(received);
  assert.equal(close(closed), closed);
  const second = start(closed);
  assert.notEqual(second.outing?.id, draft.outing?.id);
  assert.equal(reduce(second, { type: "share_outing", body: "已过期", outingId: draft.outing!.id, now: 6 }), second);
});

test("only an explicitly saved preference is reused and forgetting it removes recall on the next outing", () => {
  let state = start(initialState());
  state = reduce(state, { type: "outing_note", period: "morning", text: "想约早一点", now: 2 });
  const next = start(close(receive(share(state))));
  assert.equal(next.outing?.period, "any");
  assert.equal(reduce(next, { type: "remember_outing_period", now: 7 }), next);
  state = reduce(next, { type: "outing_note", text: "上午", now: 8 });
  state = reduce(state, { type: "remember_outing_period", now: 9 });
  state = reduce(state, { type: "outing_note", text: "下午，上午我要陪家人复诊", now: 10 });
  state = reduce(state, { type: "remember_outing_period", now: 11 });
  assert.equal(reduce(state, { type: "remember_outing_period", now: 12 }), state);
  assert.deepEqual(state.memories.filter(item => item.id === outingMemoryId).map(item => item.text), ["周末看展优先下午"]);
  state = start(close(receive(share(state))));
  assert.equal(state.outing?.period, "afternoon");
  assert.match(latestMessages(state, "primary").at(-1)!.text, /记得.*下午/);
  state = reduce(state, { type: "forget_memory", memoryId: outingMemoryId });
  state = start(close(receive(share(state))));
  assert.equal(state.outing?.period, "any");
  assert.deepEqual(state.outing?.notes, []);
});

test("a human conversation only accepts messages from participants and does not implicitly invoke Bifang", () => {
  const base = initialState();
  const message = { type: "send_message", conversationId: outingConversationId, text: "这周末想去看展", now: 1 } as const;
  assert.equal(reduce(base, { ...message, authorId: "bifang" }), base);
  const sent = reduce(base, { ...message, authorId: "user" });
  assert.equal(sent.outing, undefined);
  assert.equal(latestMessages(sent, "primary").length, 0);
  assert.equal(reduce(sent, { type: "propose_task", id: "bad-proposal", conversationId: outingConversationId,
    title: "私事", objective: "准备邀请", suggestedTarget: "mobile", now: 2 }), sent);
  assert.equal(reduce(sent, { type: "delegate_task", id: "bad-task", runId: "r", approvalId: "a",
    conversationId: outingConversationId, title: "私事", objective: "准备邀请", target: "mobile", now: 3 }), sent);
});

test("a saved state from before direct chats existed can send its first approved invitation", () => {
  const base = initialState();
  const old = { ...base, conversations: base.conversations.filter(item => item.kind !== "direct") };
  const state = share(start(old));
  assert.equal(state.conversations.find(item => item.id === outingConversationId)?.kind, "direct");
  assert.equal(latestMessages(state, outingConversationId).length, 1);
});

test("private timing notes accept explicit corrections without turning reasons or ambiguous alternatives into choices", () => {
  const note = (state: State, text: string) => reduce(state, { type: "outing_note", text, now: 2 });
  let state = note(start(initialState()), "我想约在下午，上午有私事");
  assert.equal(state.outing?.period, "afternoon");
  state = note(state, "想改到上午");
  assert.equal(state.outing?.period, "morning");
  for (const text of ["别选下午", "我下午要去接人", "下午或晚上都行", "下午，或者晚上也行", "下午，下午不方便"]) {
    state = note(state, text);
    assert.equal(state.outing?.period, "morning");
  }
  state = note(state, "下午，别太晚");
  assert.equal(state.outing?.period, "afternoon");
  assert.equal(state.outing?.notes.length, 8);
  const invitation = outingInvitation(state.outing);
  assert.doesNotMatch(invitation, /私事|接人|别太晚/);
});
