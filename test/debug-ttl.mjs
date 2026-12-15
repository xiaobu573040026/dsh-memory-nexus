import { createHarness } from "./harness.mjs";

const h = await createHarness({ recall: { minCoverage: 0 } });
try {
  const rem = h.toolDefs.find((x) => x.name === "toolbox_remember");
  const a = await rem.execute({ text: "临时状态今天要修注入顺序", kind: "note", ttlDays: 1 }, {});
  const b = await rem.execute({ text: "永久规则注释一律中文", kind: "rule", decisionCritical: true }, {});
  const idA = String(String(a).match(/m-[0-9a-f]{10}/)?.[0] || "");
  const idB = String(String(b).match(/m-[0-9a-f]{10}/)?.[0] || "");
  const api = h.getLastApplyApi ? h.getLastApplyApi() : null;
  const store = api && api.store;
  if (!store) { console.log("拿不到 store"); } else {
    const ma = store.get(idA);
    const mb = store.get(idB);
    console.log("临时条 expiresAt: " + (ma && ma.expiresAt));
    console.log("规则条 decisionCritical: " + (mb && mb.decisionCritical));
    console.log("规则条 trust/kind: " + (mb && mb.trust + "/" + mb.kind));
  }
} finally {
  await h.close();
}