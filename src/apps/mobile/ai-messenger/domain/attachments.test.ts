import { test } from "node:test";
import assert from "node:assert/strict";
import { arrayBufferToBase64, composePromptWithAttachments, extractPublicHttpUrl, formatBytes, isReadableTextFile } from "./attachments.ts";

test("isReadableTextFile identifies text/code extensions and MIME types", () => {
  assert.equal(isReadableTextFile("notes.md", ""), true);
  assert.equal(isReadableTextFile("report.csv", ""), true);
  assert.equal(isReadableTextFile("data", "application/json"), true);
  assert.equal(isReadableTextFile("photo.png", "image/png"), false);
  assert.equal(isReadableTextFile("archive.zip", "application/zip"), false);
});

test("extractPublicHttpUrl pulls clean http/https URLs from clipboard text", () => {
  assert.equal(extractPublicHttpUrl("看看这篇 https://example.com/post?a=1。"), "https://example.com/post?a=1");
  assert.equal(extractPublicHttpUrl("not a link"), null);
  assert.equal(extractPublicHttpUrl("javascript:alert(1)"), null);
});

test("composePromptWithAttachments formats text files and links within bounds and skips native images", () => {
  const prompt = composePromptWithAttachments("帮我总结要点", [
    { id: "a1", name: "agenda.md", kind: "file", size: 24, content: "# 会议\n- 发布检查" },
    { id: "a2", name: "example.com", kind: "link", content: "https://example.com/spec" },
    { id: "a3", name: "shot.jpg", kind: "image", mimeType: "image/jpeg", dataBase64: "AAAA" },
  ]);
  assert.ok(prompt.includes("帮我总结要点"));
  assert.ok(prompt.includes("[附件：agenda.md]"));
  assert.ok(prompt.includes("# 会议\n- 发布检查"));
  assert.ok(prompt.includes("[附带网页链接] https://example.com/spec"));
  assert.equal(prompt.includes("shot.jpg"), false);
  assert.equal(formatBytes(2048), "2 KB");
});

test("arrayBufferToBase64 encodes binary buffers cleanly", () => {
  const bytes = new Uint8Array([72, 101, 108, 108, 111]);
  assert.equal(arrayBufferToBase64(bytes.buffer), "SGVsbG8=");
  const two = new Uint8Array([0xff, 0xd8]);
  assert.equal(arrayBufferToBase64(two.buffer), "/9g=");
});
