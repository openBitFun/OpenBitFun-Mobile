import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const themeUrl = new URL("./openbitfun.json", import.meta.url);
const theme = JSON.parse(readFileSync(themeUrl, "utf8")).cssVars;

const semanticTokens = [
  "obf-page",
  "obf-ink",
  "obf-muted",
  "obf-line",
  "obf-soft",
  "obf-primary-action",
  "obf-link",
  "obf-brand-dot"
];

test("NSH light/dark semantic theme declares every product token", () => {
  for (const token of semanticTokens) {
    assert.match(theme.theme[token], /^#[0-9A-F]{6}$/i, `${token} light`);
    assert.match(theme.dark[token] ?? theme.theme[token], /^#[0-9A-F]{6}$/i, `${token} dark`);
  }
});

test("NSH semantic tokens align with the base light and dark surfaces", () => {
  assert.equal(theme.theme["obf-page"], theme.light.background);
  assert.equal(theme.theme["obf-ink"], theme.light.foreground);
  assert.equal(theme.theme["obf-muted"], theme.light["muted-foreground"]);
  assert.equal(theme.theme["obf-line"], theme.light.border);
  assert.equal(theme.theme["obf-soft"], theme.light.secondary);
  assert.equal(theme.dark["obf-page"], theme.dark.background);
  assert.equal(theme.dark["obf-ink"], theme.dark.foreground);
  assert.equal(theme.dark["obf-muted"], theme.dark["muted-foreground"]);
  assert.equal(theme.dark["obf-line"], theme.dark.border);
  assert.equal(theme.dark["obf-soft"], theme.dark.secondary);
});

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(part => {
    const channel = Number.parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("Messenger text, timestamps, actions and badges remain legible in both themes", () => {
  for (const mode of ["light", "dark"]) {
    const palette = { ...theme.theme, ...theme[mode] };
    function check(ink, paper) {
      const text = luminance(ink);
      const bg = luminance(paper);
      const ratio = (Math.max(text, bg) + 0.05) / (Math.min(text, bg) + 0.05);
      assert.ok(ratio >= 4.5, mode + " " + ink + " on " + paper + " has contrast " + ratio.toFixed(2));
    }
    for (const bg of ["im-surface", "im-paper", "im-pinned", "im-field", "im-bubble"]) {
      for (const text of ["im-ink", "im-muted", "im-time", "im-tint"]) check(palette[text], palette[bg]);
    }
    check("#FFFFFF", palette["im-unread"]);
  }
});
