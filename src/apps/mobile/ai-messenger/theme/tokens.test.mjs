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
