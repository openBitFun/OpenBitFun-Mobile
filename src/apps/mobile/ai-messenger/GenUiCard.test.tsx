import { expect, open, test } from "nsh/test";

test("all GenUI block types render safely in a read-only preview", async () => {
  const app = await open("./testing/GenUiAllBlocksApp.tsx");
  for (const text of ["全类型 GenUI 探针", "完成", "3/4", "核对清单", "负责人", "毕方", "这是安全的提示区块。", "下一步", "注意截止时间。", "保存提案"]) {
    await app.waitFor("text:" + text);
  }
  expect(app.shows("text:GenUI 降级摘要")).toBe(false);
});
