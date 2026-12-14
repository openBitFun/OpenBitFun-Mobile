import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInlineSpans, parseRichBlocks } from "./markdown.ts";

test("parseRichBlocks parses headings, lists, quotes, code fences, dividers and paragraphs", () => {
  const md = [
    "# 路线",
    "",
    "## 今日结论",
    "先去南山路，",
    "傍晚回湖边。",
    "",
    "- 确认预约时间",
    "* 带上身份证",
    "1. 核对天气",
    "2. 预留雨天方案",
    "",
    "> 雨天直接改为室内展馆",
    "> 不用提前取消",
    "",
    "---",
    "",
    "```sh",
    "pnpm run check",
    "```",
  ].join("\n");

  assert.deepEqual(parseRichBlocks(md, "路线"), [
    { type: "heading", level: 2, text: "今日结论" },
    { type: "paragraph", text: "先去南山路，\n傍晚回湖边。" },
    { type: "bullet", text: "确认预约时间" },
    { type: "bullet", text: "带上身份证" },
    { type: "numbered", index: "1", text: "核对天气" },
    { type: "numbered", index: "2", text: "预留雨天方案" },
    { type: "quote", text: "雨天直接改为室内展馆\n不用提前取消" },
    { type: "divider" },
    { type: "code", lang: "sh", text: "pnpm run check" },
  ]);
});

test("parseRichBlocks preserves literal hashtags, links, images, and handles unclosed fences", () => {
  const md = "#杭州\n查看 https://example.com 和 ![图](a.png)\n```ts\nconst x = 1;";
  assert.deepEqual(parseRichBlocks(md), [
    { type: "paragraph", text: "#杭州\n查看 https://example.com 和 ![图](a.png)" },
    { type: "code", lang: "ts", text: "const x = 1;" },
  ]);
  assert.deepEqual(parseRichBlocks("   "), []);
});

test("parseInlineSpans parses bold and inline code while keeping links and stray markers literal", () => {
  assert.deepEqual(
    parseInlineSpans("一台**在线**，约 **515 条**，调用 `web_fetch` 查看 https://example.com 和 *未闭合"),
    [
      { type: "text", text: "一台" },
      { type: "bold", text: "在线" },
      { type: "text", text: "，约 " },
      { type: "bold", text: "515 条" },
      { type: "text", text: "，调用 " },
      { type: "code", text: "web_fetch" },
      { type: "text", text: " 查看 https://example.com 和 *未闭合" },
    ],
  );
  assert.deepEqual(parseInlineSpans("普通文本"), [{ type: "text", text: "普通文本" }]);
});
