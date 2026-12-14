import type { AttachmentRef } from "./types.ts";

export interface StagedAttachment extends AttachmentRef {
  content?: string;
  mimeType?: string;
  dataBase64?: string;
  localUri?: string;
}

const READABLE_TEXT_EXTS = new Set([
  "txt", "md", "markdown", "json", "csv", "tsv", "log", "yaml", "yml", "toml",
  "xml", "html", "htm", "css", "js", "jsx", "mjs", "cjs", "ts", "tsx",
  "py", "rs", "go", "java", "kt", "swift", "c", "h", "cpp", "hpp", "sh", "sql",
]);

export const MAX_ATTACHMENT_FILE_BYTES = 256 * 1024;
export const MAX_IMAGE_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_PROMPT_CHARS = 24_000;

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += BASE64_CHARS[(triple >> 18) & 0x3f];
    out += BASE64_CHARS[(triple >> 12) & 0x3f];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triple >> 6) & 0x3f] : "=";
    out += i + 2 < bytes.length ? BASE64_CHARS[triple & 0x3f] : "=";
  }
  return out;
}

export function isReadableTextFile(name: string, mimeType = ""): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (
    lowerMime.startsWith("text/") ||
    lowerMime === "application/json" ||
    lowerMime === "application/xml" ||
    lowerMime === "application/javascript" ||
    lowerMime === "application/typescript"
  ) {
    return true;
  }
  const dot = name.lastIndexOf(".");
  if (dot < 0) return false;
  return READABLE_TEXT_EXTS.has(name.slice(dot + 1).toLowerCase());
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function extractPublicHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /https?:\/\/[^\s<>()]+/i.exec(trimmed);
  if (!match) return null;
  return match[0].replace(/[.,;:!?。，；：！？）】》]+$/, "");
}

export function composePromptWithAttachments(text: string, attachments: readonly StagedAttachment[]): string {
  const base = text.trim();
  if (!attachments.length) return base;
  const parts: string[] = [];
  if (base) parts.push(base);
  let remaining = MAX_ATTACHMENT_PROMPT_CHARS;
  for (const item of attachments) {
    if (item.kind === "image") {
      // Images are delivered natively as multimodal image_url blocks rather than inline text.
      continue;
    }
    if (item.kind === "link" && item.content) {
      const line = `[附带网页链接] ${item.content}`;
      parts.push(line);
      remaining = Math.max(0, remaining - line.length);
      continue;
    }
    if (item.content && remaining > 0) {
      const body = item.content.length > remaining
        ? item.content.slice(0, remaining) + "\n…（文件内容已截断）"
        : item.content;
      const block = `[附件：${item.name}]\n\`\`\`\n${body}\n\`\`\``;
      parts.push(block);
      remaining = Math.max(0, remaining - body.length);
    } else {
      parts.push(`[附件：${item.name}（未能直接读取正文）]`);
    }
  }
  return parts.join("\n\n");
}
