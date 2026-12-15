import { createHarness } from "./harness.mjs";

const h = await createHarness({});
try {
  const t = h.toolDefs.find((x) => x.name === "toolbox_remember");
  const r1 = await t.execute({ text: "DSH v2.9.0 修了注入静默失效", kind: "fact", scope: "global" }, {});
  console.log("第一条：" + String(r1).slice(0, 120));
  const r2 = await t.execute({ text: "DSH v2.9.1 修了注入静默失效", kind: "fact", scope: "global" }, {});
  console.log("\n第二条（应带冲突提示）：");
  console.log(String(r2).slice(0, 700));
} finally {
  await h.close();
}