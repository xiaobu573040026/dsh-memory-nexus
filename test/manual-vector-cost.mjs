
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MemoryStore } from "../lib/core/memory.js";
import { buildVectorScores, loadVectorCache } from "../lib/core/embed.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-vec-"));
const store = new MemoryStore(dir);

const N = 200;
for (let i = 0; i < N; i += 1) {
  store.save({
    text: "第" + i + "条：模块 mod-" + (i % 19) + " 的路径 C:/proj/m" + (i % 19) + "/f" + i + ".js，延迟 " + (i % 150) + " ms",
    kind: "fact", trust: "stated", scope: "global", skipDedup: true,
  });
}
const live = store.live();
console.log("记忆条数:", live.length);
console.log("缓存命中前:", loadVectorCache(dir).size);

// 第一次：全量算向量
const t0 = Date.now();
const r1 = await buildVectorScores(dir, "mod-5 的延迟", live, {});
const t1 = Date.now();
console.log("\n首次 buildVectorScores（" + live.length + " 条）:", (t1 - t0) + " ms");
console.log("  computed=" + r1.computed, "error=" + (r1.error ?? "none"), "scores=" + (r1.scores ? r1.scores.size : 0));

// 第二次：应全部命中缓存
const t2 = Date.now();
const r2 = await buildVectorScores(dir, "mod-7 的路径", live, {});
const t3 = Date.now();
console.log("第二次（应命中缓存）:", (t3 - t2) + " ms", "computed=" + r2.computed);
console.log("缓存大小:", loadVectorCache(dir).size);

console.log("\n推算 1000 条的成本:", Math.round((t1 - t0) / live.length * 1000) + " ms（按 " + ((t1 - t0) / live.length).toFixed(1) + " ms/条线性外推）");

fs.rmSync(dir, { recursive: true, force: true });
