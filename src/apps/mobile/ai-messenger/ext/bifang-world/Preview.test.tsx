import { open, test } from "nsh/test";

// Run against either live preview via nsh test Preview.test.tsx --attach=<port>.
test("the cabin draws and responds to the same controls on both hosts", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("摸摸头", { timeout: 15000 });
  if (app.shows("看小屋")) await app.press("id:change-camera");
  if (app.shows("切到午后")) await app.press("id:change-light");
  if (app.shows("叫醒它")) await app.press("id:rest");
  await app.wait(500);
  await app.screenshot(".nsh/review/room.png");
  await app.press("id:change-camera");
  await app.waitFor("看小屋");
  await app.wait(400);
  await app.screenshot(".nsh/review/close.png");
  await app.press("id:rest");
  await app.waitFor("叫醒它");
  await app.wait(400);
  await app.screenshot(".nsh/review/rest.png");
  await app.press("id:bifang-cabin");
  await app.waitFor("打个盹");
  await app.wait(300);
  await app.screenshot(".nsh/review/pet.png");
  await app.press("id:change-light");
  await app.waitFor("切到午后");
  await app.wait(1250);
  await app.screenshot(".nsh/review/night.png");
  await app.press("id:change-light");
  await app.press("id:change-camera");
});
