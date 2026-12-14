import type { RemoteSession } from "./types.ts";

export type WorkReference = Pick<RemoteSession, "id" | "title" | "workspaceName">;

export function workReferences(rows: RemoteSession[], deviceId: string, query: string, browse = false) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches: WorkReference[] = [];
  if (!terms.length && !browse) return matches;
  for (const row of rows) {
    if (row.deviceId !== deviceId || !row.title.trim()) continue;
    const workspaceName = row.workspaceName.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
    const text = (row.title + " " + workspaceName).toLowerCase();
    if (terms.every(term => text.includes(term))) matches.push({ id: row.id, title: row.title, workspaceName });
  }
  return matches;
}
