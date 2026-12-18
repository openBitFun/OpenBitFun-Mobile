import { expect, open, test } from "nsh/test";

test("water tracker recalculates after undo, goal changes and reaching the goal", async () => {
  const app = await open("./testing/WaterApp.tsx");
  await app.waitFor("id:water-add-300");
  await app.press("id:water-add-300");
  await app.waitFor("text:还差 1500 毫升");
  await app.waitFor("text:合计 300 毫升");
  await app.press("id:water-add-500");
  await app.waitFor("text:还差 1000 毫升");
  await app.waitFor("text:合计 800 毫升");
  await app.press("id:water-undo");
  await app.waitFor("text:合计 300 毫升");
  await app.waitFor("text:还差 1500 毫升");
  await app.press("id:water-edit");
  await app.clear("id:water-goal");
  await app.type("id:water-goal", "450");
  await app.press("id:water-save");
  await app.waitFor("text:还差 150 毫升");
  await app.press("id:water-add-150");
  await app.waitFor("text:今日已达标");
}, 30000);

test("a generated history-only tracker still records cups without a chart", async () => {
  const app = await open("./testing/WaterApp.tsx", { host: { params: { sections: ["history"] } } });
  await app.waitFor("id:water-history");
  await app.press("id:water-add-300");
  await app.waitFor("text:300 ml");
  expect(app.shows("id:water-trend")).toBe(false);
});
