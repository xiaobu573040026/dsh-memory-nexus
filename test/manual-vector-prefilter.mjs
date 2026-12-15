
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildVectorScores } from "../lib/core/embed.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-pf-"));
const store = new MemoryStore(dir);
const N = 300;
for (let i = 0; i < N; i += 1) {
  store.save({
    text: "第" + i + "条：模块 mod-" + (i % 23) + " 路径 C:/proj/m" + (i % 23) + "/f" + i + ".js 延迟 " + (i % 90) + " ms",
    kind: "fact", trust: "stated", scope: "global", skipDedup: true,
  });
}
const all = store.live();
console.log("记忆 " + all.length + " 条\n");

// 预热（首次全量，模拟第一次启动）
const w0 = Date.now();
await buildVectorScores(dir, "预热查询", all, {});
console.log("首次全量预热: " + (Date.now() - w0) + " ms");

// 两段式：先词面拿候选，只算候选
for (const q of ["mod-5 的路径", "延迟 40 ms", "f123.js"]) {
  const s = Date.now();
  const pre = recall(store, q, { limit: 60, config: {}, vectorScores: null, mmrLambda: 0 });
  const candIds = new Set((pre.hits ?? []).map((h) => h.id));
  const cands = all.filter((m) => candIds.has(m.id));
  const vr = await buildVectorScores(dir, q, cands.length >= 20 ? cands : all, { limit: 80 });
  const fin = recall(store, q, { limit: 6, config: {}, vectorScores: vr.scores, mmrLambda: 0.5 });
  console.log("  「" + q + "」候选 " + cands.length + " → 总 " + (Date.now() - s) + " ms, 命中 " + fin.hits.length);
}

fs.rmSync(dir, { recursive: true, force: true });
