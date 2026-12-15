import { createHarness } from "./harness.mjs";

const h = await createHarness({ recall: { minCoverage: 0 } });
try {
  const rem = h.toolDefs.find((t) => t.name === "toolbox_remember");
  const trace = h.toolDefs.find((t) => t.name === "toolbox_trace");
  const link = h.toolDefs.find((t) => t.name === "toolbox_link");

  const a = await rem.execute({ text: "部署脚本在 deploy.sh，参数 --prod", kind: "fact", trust: "verified", evidence: ["deploy.sh:12"], scope: "global" }, {});
  const b = await rem.execute({ text: "部署会自动跑数据库迁移", kind: "fact", trust: "inferred", scope: "global" }, {});
  const c = await rem.execute({ text: "迁移步骤可以跳过", kind: "fact", trust: "inferred", scope: "global" }, {});

  const idA = String(String(a).match(/m-[0-9a-f]{10}/)?.[0] ?? "");
  const idB = String(String(b).match(/m-[0-9a-f]{10}/)?.[0] ?? "");
  const idC = String(String(c).match(/m-[0-9a-f]{10}/)?.[0] ?? "");
  console.log("ids: " + idA + " / " + idB + " / " + idC);

  await link.execute({ from: idB, to: idA, rel: "related", weight: 0.9 }, {});
  await link.execute({ from: idC, to: idA, rel: "related", weight: 0.8 }, {});

  const r = await trace.execute({ id: idA, hops: 2 }, {});
  console.log("\n--- toolbox_trace 输出 ---");
  console.log(String(r).slice(0, 900));
} finally {
  await h.close();
}