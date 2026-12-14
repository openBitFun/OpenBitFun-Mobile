import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryBlocks, deliveryInfo, deliveryTime } from "./delivery.ts";
import { createCleanState, reduce } from "./model.ts";

test("match metadata by delivery even when a space is reused", () => {
  const action = { type: "publish_space_artifact", conversationId: "primary", artifactId: "a", spaceId: "s",
    kind: "简报", title: "路线", summary: "沿湖走", metric: "", body: "内容", now: 1 } as const;
  const first = reduce(createCleanState(), action);
  const next = reduce(first, { ...action, artifactId: "b", summary: "路线", now: 2 });
  const item = first.artifacts[0];
  assert.equal(deliveryInfo(first, item).summary, "沿湖走");
  assert.equal(deliveryInfo(next, item).kind, "交付物");
  assert.equal(deliveryInfo(next, item).summary, "");
  assert.equal(deliveryInfo(next, next.artifacts[1]).summary, "");
  assert.equal(deliveryInfo(next, { ...item, conversationId: "missing" }).source, undefined);
});

test("keep paragraphs, headings and literal hashtags, skip only a repeated leading heading", () => {
  assert.deepEqual(deliveryBlocks({ title: "路线", body: "# 路线\r\n\r\n#杭州\n西湖\n## 返程\n步行\n\n乘车" }), [
    { heading: false, text: "#杭州\n西湖" }, { heading: true, text: "返程" },
    { heading: false, text: "步行" }, { heading: false, text: "乘车" },
  ]);
  assert.deepEqual(deliveryBlocks({ title: "路线", body: "  " }), []);
});

test("delivery time disambiguates years and never presents missing dates as 1970", () => {
  const date = new Date(2026, 11, 31, 9, 5).getTime();
  assert.equal(deliveryTime(date, date), "12/31  09:05");
  assert.equal(deliveryTime(date, new Date(2027, 0, 1).getTime()), "2026/12/31  09:05");
  assert.equal(deliveryTime(0), "");
});
