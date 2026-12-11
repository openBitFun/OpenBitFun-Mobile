import test from "node:test";
import assert from "node:assert/strict";
import { ensureWorkExample, initialState, latestMessages, reduce } from "./model.ts";
import type { State, Message } from "./types.ts";
import { createDemoState } from "../fixtures/demo.ts";
import {
  isWorkStatusQuestion, workConversationId, workEvidence, workQuestionId, workReplyContext, workSessionId
} from "./work-reply.ts";

const now = 1_800_000_000_000;
const ask = (state: State) => reduce(state, { type: "consult_work", sourceMessageId: workQuestionId, now });
const latest = (state: State) => latestMessages(state, "primary").at(-1)!;
const privateQuestion = (state: State) => reduce(state, { type: "consult_work", text: "昨晚 Mac 上那个回归怎么样了？", now });
function confirmAction(state: State, summary: Message, body: string) {
  return { type: "send_work_reply" as const, summaryId: summary.id, body, expectedSuggestion: workEvidence(state, now).reply,
    threadRevision: state.conversations.find(item => item.id === workConversationId)!.revision, now };
}

test("an existing account gets exactly one local example, without losing chats or changing read state on reopen", () => {
  const base = reduce(initialState(), { type: "send_message", conversationId: "primary", authorId: "user", text: "私人备忘", now });
  const first = ensureWorkExample(base, now);
  assert.deepEqual(latestMessages(first, "primary"), latestMessages(base, "primary"));
  const incoming = latestMessages(first, workConversationId);
  assert.deepEqual(incoming.map(item => [item.id, item.authorId, item.text]), [[workQuestionId, "chen", "昨天那个深色模式问题修好了吗？"]]);
  const read = reduce(first, { type: "mark_read", conversationId: workConversationId });
  assert.equal(ensureWorkExample(read, now + 500), read);
  assert.equal(ensureWorkExample(createDemoState(now)).conversations.filter(item => item.id === workConversationId).length, 1);
});

test("opting in quotes one incoming message, uses only the matching Mac session and sends only edited plaintext", () => {
  let base = createDemoState(now);
  base = reduce(base, { type: "send_message", conversationId: workConversationId, authorId: "chen", text: "另一条不相关的事", now });
  base = reduce(base, { type: "send_message", conversationId: "primary", authorId: "user", text: "内部代码和截图仅供我参考", now });
  const inspected = ask(base);
  const question = latestMessages(inspected, "primary").at(-2)!;
  assert.match(question.text, /昨天那个深色模式问题修好了吗/);
  assert.doesNotMatch(question.text, /不相关/);
  const result = latest(inspected);
  assert.equal(result.sessionId, workSessionId);
  assert.equal(result.sourceMessageId, workQuestionId);
  assert.equal(result.kind, "work_summary");
  assert.match(result.text, /1 处深色模式/);
  assert.doesNotMatch(result.text, /本周 4 个 PR|同步鸿蒙/);
  assert.deepEqual(inspected.runs, base.runs);
  assert.deepEqual(inspected.approvals, base.approvals);
  assert.deepEqual(latestMessages(inspected, workConversationId), latestMessages(base, workConversationId));
  assert.equal(ask(inspected), inspected);

  const body = "还在等复验。\n我看过结果再回你。";
  const confirm = confirmAction(inspected, result, body);
  const sent = reduce(inspected, confirm);
  const delivered = latestMessages(sent, workConversationId).at(-1)!;
  assert.equal(delivered.text, body);
  assert.equal(delivered.authorId, "user");
  assert.equal(delivered.replyToId, workQuestionId);
  assert.equal(delivered.sessionId, undefined);
  assert.equal(delivered.sourceMessageId, undefined);
  assert.equal(workReplyContext(sent, result)?.sent, true);
  assert.equal(reduce(sent, confirm), sent);
});

test("a standalone status question works in primary or private topics with no recipient; a regular reply never invokes the assistant", () => {
  const base = createDemoState(now);
  const standalone = privateQuestion(base);
  assert.equal(latest(standalone).sourceMessageId, undefined);
  assert.equal(workReplyContext(standalone, latest(standalone)), undefined);
  assert.equal(reduce(standalone, confirmAction(standalone, latest(standalone), "给谁？")), standalone);
  const inTopic = reduce(base, {
    type: "consult_work", conversationId: "topic-review", text: "昨晚 Mac 上那个回归怎么样了？", now
  });
  const topicLatest = latestMessages(inTopic, "topic-review").at(-1)!;
  assert.equal(topicLatest.kind, "work_summary");
  assert.equal(topicLatest.sessionId, workSessionId);
  assert.equal(topicLatest.sourceMessageId, undefined);
  assert.equal(workReplyContext(inTopic, topicLatest), undefined);
  const manual = reduce(base, { type: "send_message", conversationId: workConversationId, authorId: "user", text: "我去看看", now });
  assert.deepEqual(latestMessages(manual, "primary"), latestMessages(base, "primary"));
  assert.equal(reduce(base, { type: "consult_work", sourceMessageId: latest(base).id, now }), base);
  assert.equal(isWorkStatusQuestion("昨晚 Mac 上那个回归怎么样了？"), true);
  assert.equal(isWorkStatusQuestion("帮我修复回归并执行补丁"), false);
  assert.equal(isWorkStatusQuestion("安卓的支付回归进展怎么样？"), false);
  assert.equal(isWorkStatusQuestion("Mac 上支付回归的状态？"), false);
  assert.equal(isWorkStatusQuestion("不用查 Mac 回归进度"), false);
  assert.equal(isWorkStatusQuestion("请重跑 iOS 截图回归，看看进展"), false);
  assert.equal(isWorkStatusQuestion("iOS 截图回归修复有结果了吗？"), true);
});

test("changed evidence or a newer direct message invalidates an old reply preview; offline/denied states stay honest", () => {
  const delegated = reduce(createDemoState(now), {
    type: "accept_proposal", proposalId: "proposal-mac-fix",
    taskId: "task-mac-fix", runId: "run-unused", approvalId: "approval-mac-1", now
  });
  const inspected = ask(delegated);
  const confirmed = confirmAction(inspected, latest(inspected), "之前的进展");
  const offline = reduce(inspected, { type: "set_device_online", deviceId: "macbook-pro", online: false, now });
  assert.match(workEvidence(offline, now).summary, /离线/);
  assert.equal(reduce(offline, confirmed), offline);
  const reopened = reduce(inspected, { type: "send_message", conversationId: workConversationId, authorId: "chen", text: "等一下", now });
  assert.equal(reduce(reopened, confirmed), reopened);
  const denied = reduce(inspected, { type: "deny", approvalId: "approval-mac-1", now });
  assert.match(workEvidence(denied, now).summary, /取消/);
  assert.match(workEvidence(inspected, now + 31 * 60_000).summary, /重新确认/);
  const running = reduce(inspected, { type: "approve", approvalId: "approval-mac-1", runId: "run-work", now });
  assert.match(workEvidence(running, now).reply, /复验结果还没出来/);
  const missing = { ...inspected, remoteSessions: inspected.remoteSessions.filter(item => item.id !== workSessionId) };
  assert.match(workEvidence(missing, now).summary, /无法核实/);
});
