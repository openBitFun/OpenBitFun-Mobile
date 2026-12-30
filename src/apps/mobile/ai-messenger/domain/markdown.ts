export type InlineSpan =
  | { type: "text"; text: string }
  | { type: "bold"; text: string }
  | { type: "code"; text: string };

/**
 * Parse inline **bold** and `code` spans safely. Links, HTML, and images stay literal text.
 */
export function parseInlineSpans(text: string): InlineSpan[] {
  if (!text) return [];
  const spans: InlineSpan[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n](?:[^*\n]*?[^*\n])?\*\*)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) {
      spans.push({ type: "text", text: text.slice(cursor, match.index) });
    }
    const token = match[0];
    if (token.startsWith("`")) {
      spans.push({ type: "code", text: token.slice(1, -1) });
    } else {
      spans.push({ type: "bold", text: token.slice(2, -2) });
    }
    cursor = match.index + token.length;
  }
  if (cursor < text.length) {
    spans.push({ type: "text", text: text.slice(cursor) });
  }
  return spans;
}

/** Flatten structure for a one-line excerpt, preserving literal code. */
export function richTextPreview(text: string) {
  const blocks = parseRichBlocks(text);
  const lines = blocks.map(block => {
    if (block.type === "divider") return "";
    if (block.type === "code") return block.text;
    return parseInlineSpans(block.text).map(span => span.text).join("");
  });
  const title = blocks[0]?.type === "heading" ? lines.shift() : undefined;
  const body = lines.join(" ").replace(/\s+/g, " ").trim();
  return { title, body, summary: [title, body].filter(Boolean).join(" ") };
}

export type RichBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "bullet"; text: string }
  | { type: "numbered"; index: string; text: string }
  | { type: "quote"; text: string }
  | { type: "code"; lang?: string; text: string }
  | { type: "divider" }
  | { type: "paragraph"; text: string };

/**
 * Parse assistant replies and delivery documents into safe mobile reading blocks.
 * Links and image syntax remain literal inert text; only structural blocks are interpreted.
 */
export function parseRichBlocks(body: string, skipLeadingTitle?: string): RichBlock[] {
  const blocks: RichBlock[] = [];
  const normalized = body.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return blocks;

  const lines = normalized.split("\n");
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = /^```([a-zA-Z0-9_-]*)\s*$/.exec(trimmed);
    if (fence) {
      const lang = fence[1] || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      if (codeLines.length) {
        blocks.push({ type: "code", lang, text: codeLines.join("\n") });
      }
      continue;
    }

    // Horizontal divider
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      blocks.push({ type: "divider" });
      i++;
      continue;
    }

    // Heading (#, ##, ### ...)
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const text = heading[2].trim();
      if (i === 0 && skipLeadingTitle && text === skipLeadingTitle.trim()) {
        i++;
        continue;
      }
      const level = Math.min(3, heading[1].length) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, text });
      i++;
      continue;
    }

    // Bullet item (- , * , • )
    const bullet = /^(?:[-*•])\s+(.+)$/.exec(trimmed);
    if (bullet) {
      blocks.push({ type: "bullet", text: bullet[1].trim() });
      i++;
      continue;
    }

    // Numbered item (1. , 2. )
    const numbered = /^(\d+)[.)]\s+(.+)$/.exec(trimmed);
    if (numbered) {
      blocks.push({ type: "numbered", index: numbered[1], text: numbered[2].trim() });
      i++;
      continue;
    }

    // Blockquote (> ...)
    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      const quoteLines = [quote[1]];
      i++;
      while (i < lines.length) {
        const nextQuote = /^>\s?(.*)$/.exec(lines[i].trim());
        if (!nextQuote) break;
        quoteLines.push(nextQuote[1]);
        i++;
      }
      const text = quoteLines.join("\n").trim();
      if (text) blocks.push({ type: "quote", text });
      continue;
    }

    // Plain paragraph (merge consecutive plain lines)
    const paraLines = [raw];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed ||
        /^```/.test(nextTrimmed) ||
        /^(?:---+|\*\*\*+|___+)$/.test(nextTrimmed) ||
        /^#{1,6}\s+/.test(nextTrimmed) ||
        /^(?:[-*•])\s+/.test(nextTrimmed) ||
        /^\d+[.)]\s+/.test(nextTrimmed) ||
        /^>\s?/.test(nextTrimmed)
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    blocks.push({ type: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}
