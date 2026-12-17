import { computed, signal } from "nsh";
import { cartridgeFor, type CabinApp } from "../domain/cabinStations.ts";

// Same ids and summary fields as wgq/miniapp-migration. Until the runner
// lands, switching a preview changes only the model in this cabin.
type Library = {
  catalog: () => readonly CabinApp[];
  open?: (id: string) => void;
};
export const library: Library = {
  catalog: () => [
    { id: "builtin-gomoku", title: "五子棋", description: "黑白落子，连成五颗棋子。" },
    { id: "builtin-regex-playground", title: "正则游乐场", description: "匹配文字，预览替换结果。" },
    { id: "builtin-daily-divination", title: "每日占卜", description: "每天翻开一张灵感牌。" },
  ],
};

export const cartridges = computed(() => [...library.catalog()].sort((a, b) =>
  Number(!!b.pinnedToNow) - Number(!!a.pinnedToNow) || (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)));
export const selectedCartridge = signal("");
export const loadedApp = computed(() => cartridges().find(a => a.id === selectedCartridge()) ?? cartridges()[0]);
export const cartridgeArt = computed(() => cartridgeFor(loadedApp()?.id ?? ""));
