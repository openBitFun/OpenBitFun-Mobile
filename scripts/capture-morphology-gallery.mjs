import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(new URL("..", import.meta.url).pathname);
const outDir = path.join(root, "src/apps/mobile/ai-messenger/world");
const variants = ["fan","crown","nest","orbit","spine","river","constellation","tactile","book","caravan","cocoon","archipelago"];
fs.mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ headless: true, executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--no-sandbox"] });
for (const variant of variants) {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:8899/world/preview.html?morph=${variant}&gallery=1&v=${Date.now()}`, { waitUntil: "networkidle0" });
  await new Promise(resolve => setTimeout(resolve, 650));
  await page.screenshot({ path: path.join(outDir, `morphology-${variant}.png`) });
  await page.close();
}
await browser.close();
