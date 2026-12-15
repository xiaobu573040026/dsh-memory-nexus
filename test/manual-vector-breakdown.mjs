
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildVectorScores, loadVectorCache } from "../lib/core/embed.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-brk-"));
const store = new MemoryStore(dir);
const N = 300;
for (let i = 0; i < N; i += 1) {
  store.save({ text: "第" + i + "条：模块 mod-" + (i % 23) + " 路径 C:/proj/m" + (i % 23) + "/f" + i + ".js 延迟 " + (i % 90) + " ms", kind: "fact", trust: "stated", scope: "global", skipDedup: true });
}
const all = store.live();
await buildVectorScores(dir, "预热", all, {});
console.log("预热完成，缓存 " + loadVectorCache(dir).size + " 条");

const q = "mod-5 的路径";

let s = Date.now();
const cacheLoad = loadVectorCache(dir);
console.log("1) loadVectorCache: " + (Date.now() - s) + " ms（" + cacheLoad.size + " 条）");

s = Date.now();
const pre = recall(store, q, { limit: 60, config: {}, vectorScores: null, mmrLambda: 0 });
console.log("2) recall（词面）: " + (Date.now() - s) + " ms（候选 " + pre.hits.length + "）");

const candIds = new Set(pre.hits.map((h) => h.id));
s = Date.now();
const cands = all.filter((m) => candIds.has(m.id));
console.log("3) filter 候选: " + (Date.now() - s) + " ms（" + cands.length + " 条）");

s = Date.now();
const vr = await buildVectorScores(dir, q, cands, { limit: 80 });
console.log("4) buildVectorScores(" + cands.length + "): " + (Date.now() - s) + " ms（computed=" + vr.computed + " scores=" + (vr.scores ? vr.scores.size : 0) + "）");

s = Date.now();
recall(store, q, { limit: 6, config: {}, vectorScores: vr.scores, mmrLambda: 0.5 });
console.log("5) recall（带向量）: " + (Date.now() - s) + " ms");

fs.rmSync(dir, { recursive: true, force: true });
