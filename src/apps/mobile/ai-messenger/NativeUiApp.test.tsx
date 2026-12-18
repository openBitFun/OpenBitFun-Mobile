import { expect, open, test } from "nsh/test";

test("ledger validates amount, filters independently, cancels and deletes the correct source row", async () => {
  const app = await open("./testing/NativeUiApp.tsx");
  await app.waitFor("id:native-ui-trend");
  await app.press("id:native-ui-submit-form");
  await app.waitFor("text:请填写金额");
  await app.type("id:native-ui-field-amount", "23.50");
  await app.type("id:native-ui-field-note", "午餐");
  await app.press("id:native-ui-submit-form");
  await app.waitFor("text:午餐");
  await app.waitFor("text:合计 23.5 元");
  await app.press("id:native-ui-quick-quick_add-metro");
  await app.waitFor("text:地铁");
  await app.press("id:native-ui-filter-history-0");
  await app.press("id:native-ui-row-history-0");
  await app.press("id:native-ui-edit-open");
  await app.clear("id:native-ui-edit-field-note");
  await app.type("id:native-ui-edit-field-note", "通勤地铁");
  await app.press("id:native-ui-submit-edit");
  await app.waitFor("text:通勤地铁");
  await app.press("id:native-ui-filter-history-1");
  await app.waitFor("text:午餐");
  expect(app.shows("text:通勤地铁")).toBe(false);
  await app.press("id:native-ui-row-history-1");
  await app.press("id:native-ui-delete-open");
  await app.press("id:native-ui-delete-cancel");
  expect(app.shows("text:午餐")).toBe(true);
  await app.press("id:native-ui-delete-open");
  await app.press("id:native-ui-delete-confirm");
  await app.waitFor("text:合计 4 元");
  await app.press("id:native-ui-filter-history-2");
  await app.waitFor("text:通勤地铁");
  expect(app.shows("text:午餐")).toBe(false);
  await app.press("id:native-ui-field-category-2");
  await app.type("id:native-ui-field-amount", "0");
  await app.press("id:native-ui-submit-form");
  await app.waitFor("text:请填写有效的金额");
  await app.clear("id:native-ui-field-amount");
  await app.type("id:native-ui-field-amount", "12");
  await app.press("id:native-ui-submit-form");
  await app.waitFor("text:合计 16 元");
  await app.press("id:native-ui-filter-history-3");
  await app.waitFor("text:12 元");
  expect(app.shows("text:通勤地铁")).toBe(false);
  await app.press("id:native-ui-search-history");
  await app.type("id:native-ui-query", "咖啡");
  await app.waitFor("text:没有匹配的记录");
});

test("travel checklist and new itinerary survive updates to each other", async () => {
  const app = await open("./testing/TripApp.tsx");
  await app.waitFor("text:西湖");
  await app.press("id:native-ui-check-packing-hotel");
  await app.waitFor("text:1/3");
  await app.type("id:native-ui-field-place", "西溪湿地");
  await app.press("id:native-ui-submit-add");
  await app.waitFor("text:西溪湿地");
  expect(app.shows("text:1/3")).toBe(true);
});

test("reading shortcuts update both rolling and daily totals", async () => {
  const app = await open("./testing/ReadingApp.tsx");
  await app.waitFor("text:合计 160 分钟");
  await app.press("id:native-ui-quick-read-add30");
  await app.waitFor("text:合计 190 分钟");
  await app.waitFor("text:100%");
});

test("all native UI section types render with stable test ids", async () => {
  const app = await open("./testing/NativeUiAllSectionsApp.tsx");
  for (const id of [
    "cover", "overview", "ticket", "countdown", "hero", "metrics", "progress", "chart", "form",
    "quick", "filters", "list", "checklist", "timeline", "leaderboard", "callout", "divider",
  ]) await app.waitFor("id:native-ui-" + id);
  await app.press("id:native-ui-filter-filters-1");
  await app.waitFor("text:工作");
  await app.press("id:native-ui-check-checklist-one");
  await app.waitFor("text:1/1");
  await app.press("id:native-ui-quick-quick-focus");
  await app.waitFor("text:专注");
});
