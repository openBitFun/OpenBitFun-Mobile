import { Text, View } from "nsh";
import { parseInlineSpans, parseRichBlocks, type RichBlock } from "../domain/markdown";
import { Copy } from "../ui";

function inlineContent(text: string) {
  const spans = parseInlineSpans(text);
  if (spans.length === 1 && spans[0].type === "text") return spans[0].text;
  return spans.map(span => {
    if (span.type === "bold") return <Text style={{ fontWeight: "700" }}>{span.text}</Text>;
    if (span.type === "code") return <Text class="text-obf-link" style={{ fontWeight: "500" }}>{span.text}</Text>;
    return span.text;
  });
}

export function RichText(p: {
  text: string;
  skipLeadingTitle?: string;
  bodySize?: number;
  compact?: boolean;
}) {
  const blocks = () => parseRichBlocks(p.text, p.skipLeadingTitle);
  const size = p.bodySize ?? 16;

  function renderBlock(block: RichBlock) {
    switch (block.type) {
      case "heading":
        return <View class={p.compact ? "pt-1.5" : "pt-3"}>
          <Copy bold size={block.level === 1 ? size + 4 : block.level === 2 ? size + 2 : size + 1}>
            {inlineContent(block.text)}
          </Copy>
        </View>;
      case "bullet":
        return <View class="flex-row items-start gap-2.5 pl-0.5">
          <View class="w-1.5 h-1.5 rounded-full bg-obf-link mt-[9px] shrink-0"/>
          <View class="min-w-0 flex-1"><Copy size={size}>{inlineContent(block.text)}</Copy></View>
        </View>;
      case "numbered":
        return <View class="flex-row items-start gap-2 pl-0.5">
          <Copy size={size - 1} bold class="text-obf-link pt-[1px]">{block.index}.</Copy>
          <View class="min-w-0 flex-1"><Copy size={size}>{inlineContent(block.text)}</Copy></View>
        </View>;
      case "quote":
        return <View class="rounded-2xl bg-secondary px-3.5 py-2.5 flex-row gap-2.5">
          <View class="w-[3px] self-stretch rounded-full bg-obf-link"/>
          <View class="min-w-0 flex-1"><Copy size={size - 1} muted>{inlineContent(block.text)}</Copy></View>
        </View>;
      case "code":
        return <View class="rounded-2xl border border-border bg-secondary px-3.5 py-2.5 gap-1">
          {block.lang ? <Copy size={11} bold muted>{block.lang}</Copy> : null}
          <Copy size={13}>{block.text}</Copy>
        </View>;
      case "divider":
        return <View class="h-px bg-border my-1"/>;
      case "paragraph":
        return <Copy size={size}>{inlineContent(block.text)}</Copy>;
    }
  }

  return <View class={p.compact ? "gap-2" : "gap-3"}>
    {blocks().map(renderBlock)}
  </View>;
}
