import test from "node:test";
import assert from "node:assert/strict";
import { workReferences } from "./work-reference.ts";

test("desktop references search visible titles and workspace names only", () => {
  const session = { id: "a", title: "Release 检查", workspaceName: "C:\\hidden\\项目", deviceId: "desk",
    headline: "正文", recentSteps: ["内部"], status: "idle" as const, updatedLabel: "" };
  const rows = [session, { ...session, deviceId: "other" }];
  for (const query of ["", " ", "hidden", "正文", "内部", "release 未知"]) {
    assert.deepEqual(workReferences(rows, "desk", query), []);
  }
  assert.deepEqual(workReferences(rows, "desk", " 项目  release "), [{ id: "a", title: "Release 检查", workspaceName: "项目" }]);
});
