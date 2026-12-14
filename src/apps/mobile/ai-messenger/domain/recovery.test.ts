import assert from "node:assert/strict";
import { test } from "node:test";
import { createCleanState, reduce } from "./model.ts";
import { needsDecision, recoveryApproval, recoveryChoice, recoveryTitle } from "./recovery.ts";

const item = { conversationId: "topic", sessionId: "session", turnId: "turn", reconciliationRequired: 1, awaitingApproval: 0 };
test("only a definitive journal result can skip reconciliation", () => {
  for (const reconciliationJournalStatus of [undefined, null, "dispatched", "unknown", "other"]) {
    const record = { ...item, reconciliationJournalStatus, reconciliationToolName: "internal_name" };
    assert.ok(needsDecision(record));
    assert.equal(recoveryTitle(record), "这次操作完成了吗？");
  }
  for (const reconciliationJournalStatus of ["succeeded", "failed"]) {
    assert.equal(needsDecision({ ...item, reconciliationJournalStatus }), false);
  }
  const approval = { ...item, reconciliationRequired: 0, awaitingApproval: 1 };
  assert.equal(needsDecision(approval), false);
  assert.equal(recoveryTitle(approval), "需要重新确认操作");
});

test("a delivery decision is about receipt, not the subsequent work", () => {
  const send = { ...item, reconciliationToolName: "remote_send_session_input" };
  assert.equal(recoveryChoice(send).yes, "确认已收到");
  assert.equal(recoveryChoice(send).no, "确认未收到");
  assert.equal(recoveryTitle({ ...send, reconciliationJournalStatus: "succeeded" }), "发送电脑指令 · 已成功");
});

test("only a single matching approved action is evidence, even with several in one turn", () => {
  const record = { ...item, conversationId: "primary", reconciliationCallId: "wanted",
    reconciliationToolName: "remote_send_session_input" };
  let state = createCleanState();
  for (const id of ["first", "wanted", "last"]) {
    state = reduce(state, { type: "live_approval_requested", approvalId: id, toolCallId: id,
      turnId: "turn", conversationId: "primary", toolName: record.reconciliationToolName,
      resource: "电脑", operation: "write", purpose: id, argumentsPreview: id, expiresAt: 10, now: 1 });
    if (id === "wanted") assert.equal(recoveryApproval(state, record), undefined);
    state = reduce(state, { type: "live_approval_resolved", approvalId: id, status: "approved" });
  }
  assert.equal(recoveryApproval(state, record)?.purpose, "wanted");
  for (const mismatch of [{ conversationId: "other" }, { turnId: "other" }, { reconciliationCallId: null },
    { reconciliationToolName: "remote_control_session" }]) {
    assert.equal(recoveryApproval(state, { ...record, ...mismatch }), undefined);
  }
  assert.equal(recoveryApproval({ ...state, messages: [...state.messages, ...state.messages] }, record), undefined);
});

test("only a native read classification suppresses the unknown outcome question", () => {
  const read = { ...item, reconciliationToolName: "remote_read_session_digest" };
  assert.equal(needsDecision(read), true);
  assert.equal(needsDecision({ ...read, interruptedRead: true }), false);
  assert.equal(recoveryTitle({ ...read, interruptedRead: true }), "读取电脑进展时中断了");
});
