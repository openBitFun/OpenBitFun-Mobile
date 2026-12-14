import assert from "node:assert/strict";
import { test } from "node:test";
import { needsDecision, recoveryTitle } from "./recovery.ts";

const item = { conversationId: "topic", sessionId: "session", turnId: "turn", reconciliationRequired: 1, awaitingApproval: 0 };
test("only a definitive journal result can skip reconciliation", () => {
  for (const reconciliationJournalStatus of [undefined, null, "dispatched", "unknown", "other"]) {
    const record = { ...item, reconciliationJournalStatus, reconciliationToolName: "internal_name" };
    assert.ok(needsDecision(record));
    assert.equal(recoveryTitle(record), "上次操作 · 结果待核对");
  }
  for (const reconciliationJournalStatus of ["succeeded", "failed"]) {
    assert.equal(needsDecision({ ...item, reconciliationJournalStatus }), false);
  }
  const approval = { ...item, reconciliationRequired: 0, awaitingApproval: 1 };
  assert.equal(needsDecision(approval), false);
  assert.equal(recoveryTitle(approval), "需要重新确认操作");
});
