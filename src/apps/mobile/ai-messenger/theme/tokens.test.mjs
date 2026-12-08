import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tokenUrl = new URL("../../mobile/design-system/tokens/mobile-tokens.json", import.meta.url);
const themeUrl = new URL("./openbitfun.json", import.meta.url);
const source = JSON.parse(readFileSync(tokenUrl, "utf8"));
const theme = JSON.parse(readFileSync(themeUrl, "utf8")).cssVars;

const mappings = {
  "obf-page": "page_bg",
  "obf-ink": "ink",
  "obf-muted": "muted",
  "obf-line": "line",
  "obf-soft": "soft",
  "obf-primary-action": "primary_action",
  "obf-link": "file_link",
  "obf-brand-dot": "brand_dot"
};

test("NSH light/dark semantic theme stays aligned with the canonical mobile tokens", () => {
  for (const [nshToken, mobileToken] of Object.entries(mappings)) {
    assert.equal(theme.theme[nshToken], source.colors[mobileToken].light, `${nshToken} light`);
    assert.equal(theme.dark[nshToken] ?? theme.theme[nshToken], source.colors[mobileToken].dark, `${nshToken} dark`);
  }
});
