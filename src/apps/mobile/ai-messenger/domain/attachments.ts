import type { AttachmentRef } from "./types.ts";

export interface StagedAttachment extends AttachmentRef {
  content?: string;
}

const READABLE_TEXT_EXTS = new Set([
  "txt", "md", "markdown", "json", "csv", "tsv", "log", "yaml", "yml", "toml",
  "xml", "html", "htm", "css", "js", "jsx", "mjs", "cjs", "ts", "tsx",
  "py", "rs", "go", "java", "kt", "swift", "c", "h", "cpp", "hpp", "sh", "sql",
]);

export const MAX_ATTACHMENT_FILE_BYTES = 256 * 1024;
export const MAX_ATTACHMENT_PROMPT_CHARS = 24_000;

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
