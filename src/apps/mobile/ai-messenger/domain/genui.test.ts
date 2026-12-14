import test from "node:test";
import assert from "node:assert/strict";
import { validateGenUIPayload } from "./genui.ts";

test("validates a well-formed allowlisted GenUI v1 card", () => {
  const raw = JSON.stringify({
    schemaVersion: 1,
    minRendererVersion: 1,
    title: "发版前自检看板",
    fallbackText: "发版前自检：4/5 已通过，待复验深色模式截图。",
    blocks: [
      {
        type: "metric_row",
        items: [
          { label: "Rust 单测", value: "16/16", tone: "accent" },
          { label: "iOS 实测", value: "4/4", tone: "accent" },
        ],
      },
      {
        type: "checklist",
        items: [
          { id: "c1", label: "端侧 OpenBitFun-SDK 联调", checked: true },
          { id: "c2", label: "真机 Relay E2EE 验证", checked: false, detail: "等待公司 Mac 上线" },
        ],
      },
      {
        type: "action_bar",
        actions: [
          {
            id: "a1",
            label: "记住发版偏好",
            intent: "save_memory",
            payload: { scope: "工作", text: "发版前必须先跑 iOS 模拟器测试" },
          },
        ],
      },
    ],
  });

  const res = validateGenUIPayload(raw);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.payload.title, "发版前自检看板");
    assert.equal(res.payload.blocks.length, 3);
  }
});

test("rejects disallowed component types and degrades to fallbackText safely", () => {
  const raw = JSON.stringify({
    schemaVersion: 1,
    minRendererVersion: 1,
    title: "恶意测试",
    fallbackText: "降级摘要文本",
    blocks: [{ type: "eval_script", code: "alert(1)" }],
  });
  const res = validateGenUIPayload(raw);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.fallbackText, "降级摘要文本");
    assert.match(res.reason, /不支持的 GenUI 组件类型/);
  }
});

test("rejects disallowed action intents and unsupported future renderer versions", () => {
  const badIntent = validateGenUIPayload(
    JSON.stringify({
      schemaVersion: 1,
      minRendererVersion: 1,
      title: "越权动作",
      fallbackText: "仅安全降级",
      blocks: [
        {
          type: "action_bar",
          actions: [{ id: "x", label: "跑命令", intent: "exec_shell", payload: { cmd: "rm -rf /" } }],
        },
      ],
    })
  );
  assert.equal(badIntent.ok, false);

  const futureVer = validateGenUIPayload(
    JSON.stringify({
      schemaVersion: 1,
      minRendererVersion: 99,
      title: "未来卡片",
      fallbackText: "请升级客户端查看完整卡片",
      blocks: [{ type: "callout", tone: "accent", text: "hello" }],
    })
  );
  assert.equal(futureVer.ok, false);
  if (!futureVer.ok) {
    assert.equal(futureVer.fallbackText, "请升级客户端查看完整卡片");
  }
});

test("ambiguous checklist and action identifiers fall back across sections", () => {
  for (const block of [
    { type: "checklist", items: [{ id: "same", label: "核对", checked: false }] },
    { type: "action_bar", actions: [{ id: "same", label: "查看", intent: "open_artifact" }] },
  ]) {
    const result = validateGenUIPayload(JSON.stringify({
      schemaVersion: 1, title: "路线", blocks: [block, { type: "section", title: "交通", children: [block] }],
    }), "路线摘要");
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.fallbackText, "路线摘要");
  }
});
