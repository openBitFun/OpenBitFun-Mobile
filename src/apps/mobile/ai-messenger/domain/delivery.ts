import type { Artifact, State } from "./types.ts";

export function deliveryInfo(state: State, item: Artifact) {
  const space = state.spaces.find(s => s.linkedArtifactId === item.id);
  const source = state.conversations.find(c => c.id === item.conversationId);
  const summary = space?.summary.trim();
  return {
    source,
    kind: space?.kind ?? (item.taskId ? "任务交付" : "交付物"),
    summary: summary && summary !== item.title.trim() ? summary : "",
  };
}

// Keep links and image references inert. Only interpret standalone heading markers.
export function deliveryBlocks(item: Pick<Artifact, "body" | "title">) {
  const blocks: { heading: boolean; text: string }[] = [];
  const lines = item.body.replace(/\r\n?/g, "\n").trim().split("\n");
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading && index === 0 && heading[1].trim() === item.title.trim()) continue;
    const last = blocks[blocks.length - 1];
    if (!heading && last && !last.heading && lines[index - 1].trim()) last.text += "\n" + line;
    else blocks.push({ heading: !!heading, text: heading ? heading[1] : line });
  }
  return blocks;
}
