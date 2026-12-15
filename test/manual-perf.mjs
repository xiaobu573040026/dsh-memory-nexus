import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";
import { buildIdf, findNearDuplicate } from "../lib/core/dedup.js";
import { buildPhaseTree, renderPhaseTree } from "../lib/core/tree.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-perf-"));
const store = new MemoryStore(dir);

// 造 1000 条真实感的记忆（长短混合，带数字与专名）
const N = 1000;
const t0 = Date.now();
for (let i = 0; i < N; i += 1) {
  const kind = i % 5 === 0 ? "rule" : i % 3 === 0 ? "preference" : "fact";
  store.save({
    text: "第" + i + "条记忆：模块 mod-" + (i % 37) + " 的路径是 C:/proj/m" + (i % 37) + "/f" + i + ".js，实测延迟 " + (i % 200) + " ms，阈值 " + (i % 1000) + " tokens",
    kind, trust: "stated", scope: i % 7 === 0 ? "project:p" + (i % 3) : "global",
    tags: ["t" + (i % 11)], skipDedup: true,
  });
}
const buildMs = Date.now() - t0;
console.log("写入 " + N + " 条：" + buildMs + " ms（" + (buildMs / N).toFixed(2) + " ms/条，含近重复检查）");

// recall 延迟
const queries = ["mod-5 的路径", "延迟 120 ms", "阈值 500 tokens", "project:p1 的规则", "f123.js"];
for (const mode of ["weighted", "rrf"]) {
  const times = [];
  for (let k = 0; k < 20; k += 1) {
    const q = queries[k % queries.length];
    const s = Date.now();
    recall(store, q, { limit: 6, config: {}, fusion: mode, mmrLambda: 0.5 });
    times.push(Date.now() - s);
  }
  times.sort((a, b) => a - b);
  console.log("recall(" + mode + ") p50=" + times[10] + "ms p95=" + times[18] + "ms max=" + times[19] + "ms");
}

// IDF 索引构建（写前查重要用）
const s1 = Date.now();
buildIdf(store);
console.log("buildIdf（" + N + " 条）:" + (Date.now() - s1) + " ms");

// 近重复检查单次延迟
const idx = buildIdf(store);
const s2 = Date.now();
for (let k = 0; k < 20; k += 1) findNearDuplicate(store, idx, "新的一条：模块 mod-9 路径 C:/proj/m9/f999.js 延迟 88 ms");
console.log("findNearDuplicate:" + ((Date.now() - s2) / 20).toFixed(2) + " ms/次");

// 阶段树
const fakeTurns = Array.from({ length: 200 }, (_, i) => ({
  turn: i + 1, userChars: 50, assistantChars: 200,
  fullUser: "第" + (i + 1) + "轮用户要求：把模块 mod-" + (i % 20) + " 的延迟从 " + (i % 100) + "ms 降到更低",
  fullAssistant: "第" + (i + 1) + "轮结论：改了缓存策略，实测降到 " + (i % 50) + "ms，回归全过",
  tools: [{ name: "edit" }, { name: "bash" }],
}));
const s3 = Date.now();
const ph = buildPhaseTree(fakeTurns);
const lines = renderPhaseTree(ph);
console.log("buildPhaseTree（200 轮）:" + (Date.now() - s3) + " ms → " + ph.length + " 段 / " + lines.join("\n").length + " 字");

fs.rmSync(dir, { recursive: true, force: true });