import { open, test } from "nsh/test";

// Run on a portrait phone in the GPU product profile, starting from the inbox.
test("WorldScreen picks the pet and furniture and follows Bifang across the water in both directions", async () => {
  const app = await open("./App.tsx");
  if (app.shows("id:im-conversations")) await app.press("id:phone-put-down");
  const home = "id:world-waypoint-cabin";
  const studio = "id:world-waypoint-studio";
  const garden = "id:world-waypoint-garden";
  await app.waitUntil(() => app.shows(home) || app.shows(studio), { timeout: 20000 });
  if (app.shows(home)) await app.press(home);
  await app.waitFor("id:world-camera", { timeout: 10000 });
  const view = "id:bifang-cabin";
  const size = app.layout(view);
  if (!size) throw new Error("Cabin is not mounted");
  const tap = (x: number, y: number) =>
    app.press(view, { position: { x: x * size.width, y: y * size.height } });
  await app.wait(3200); // let the first-visit greeting finish
  await app.screenshot(".nsh/review/world.png");
  // The table follows the space remaining above the conversation cards.
  // Use its caption to locate the physical objects, then exercise GPU picking.
  await app.waitFor("id:pin-workbench");
  const pin = app.layout("id:pin-workbench");
  if (!pin) throw new Error("Desk caption is missing");
  const tableY = (pin.y - Math.min(60, Math.max(36, size.width * 0.095))) / size.height;
  const hit = (x: number, dy: number) => tap(x, tableY + dy * size.width / size.height);
  await hit(0.64, 0.083);
  await app.waitFor("小应用卡带机");
  await app.wait(550);
  await app.screenshot(".nsh/review/cartridges.png");
  await app.press("id:cartridge-builtin-daily-divination");
  await app.waitUntil(() => !app.shows("id:world-sheet-close"));
  await app.wait(800);
  await app.screenshot(".nsh/review/swapped.png");
  await hit(0.30, 0.045);
  await app.waitFor("设备电台");
  await app.waitFor("id:radio-settings");
  await app.wait(550);
  await app.screenshot(".nsh/review/radio.png");
  await app.press("id:world-sheet-close");
  await app.wait(650);
  await hit(0.72, -0.05);
  await app.waitFor("id:world-pet-speech");
  await app.wait(350);
  await app.screenshot(".nsh/review/pet.png");
  await app.wait(1000);
  await app.press("id:world-camera");
  await app.wait(1600);
  if (app.shows(studio) || app.shows(garden)) throw new Error("Exits cover the portrait");
  await app.screenshot(".nsh/review/close.png");
  await app.drag(view, { x: -64, y: 47 }, { hold: 250 });
  if (app.shows("id:world-pet-speech")) throw new Error("Stroking also triggered a tap");
  await app.press("id:world-camera");
  await app.wait(1100);
  await app.screenshot(".nsh/review/returned.png");
  for (const [x, dy, title] of [
    [0.26, -0.26, "待办墙"], [0.57, -0.34, "小屋书架"], [0.49, 0, "毕方的工作台"],
  ] as const) {
    await hit(x, dy);
    await app.waitFor("id:world-sheet-close");
    await app.waitFor(title);
    await app.press("id:world-sheet-close");
    await app.wait(550);
  }
  await hit(0.15, -0.22);
  await app.waitFor("小屋日历");
  await app.screenshot(".nsh/review/calendar.png");
  await app.press("id:world-sheet-close");
  await app.wait(650);
  await app.waitFor(studio);
  await app.waitFor(garden);
  const left = app.layout(studio);
  const right = app.layout(garden);
  if (!left || !right || left.x >= right.x) throw new Error("Cabin exits reversed");
  await app.drag(view, { x: -size.width * 0.43, y: 0 }, { hold: 250 });
  await app.wait(650);
  if (!app.shows(view) || !app.shows(studio) || !app.shows(garden)) throw new Error("Orbit changed room");
  await app.screenshot(".nsh/review/turned.png");
  for (const room of ["studio", "garden"]) {
    await app.waitFor("id:world-waypoint-" + room);
    await app.press("id:world-waypoint-" + room);
    await app.waitFor("id:world-passage");
    await app.wait(810);
    if (!app.shows(view) || app.shows("id:world-web-loading")) throw new Error("Lost native scene");
    await app.screenshot(".nsh/review/to-" + room + ".png");
    await app.waitFor(home, { timeout: 12000 });
    await app.wait(850);
    await app.screenshot(".nsh/review/" + room + ".png");
    await app.press(home);
    await app.waitFor("id:world-passage");
    await app.waitFor("id:world-camera", { timeout: 10000 });
    await app.waitFor(studio);
    await app.waitFor(garden);
    await app.wait(500);
  }
  await app.screenshot(".nsh/review/back.png");
}, 90000);
