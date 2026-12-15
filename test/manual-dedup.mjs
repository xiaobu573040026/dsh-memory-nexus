
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { buildIdf, findNearDuplicate, idfSim, nearestNeighbors } from "../lib/core/dedup.js";
import { tokenize } from "../lib/core/text.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-dedup");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const store = new MemoryStore(dir);

store.save({ text: "用户要求所有产物必须落在项目根目录之内，禁止写到桌面", kind: "rule", trust: "stated", scope: "global" });
store.save({ text: "部署目标是阿里云 cn-hangzhou 集群，使用 k8s 编排", kind: "fact", trust: "stated", scope: "global" });
store.save({ text: "用户偏好中文回答，代码注释也要中文", kind: "preference", trust: "stated", scope: "global" });

const idx = buildIdf(store);
console.log("库内 " + store.live().length + " 条，IDF 词表 " + idx.idf.size + " 个\n");

const cases = [
  "产物目录必须是项目根，不能是桌面或临时目录",           // 同义改写 → 应判重
  "用户要求所有产物必须落在项目根目录之内，禁止写到临时目录", // 只换一个词 → 应判重
  "用户要求所有产物必须落在项目根目录之内",               // 更短 → 应判重（覆盖度高）
  "结论是 BM25 在中文短查询上比向量召回更可解释",         // 无关 → 不应判重
  "bge-m3 返回 1024 维向量，缓存 embeddings.jsonl",     // 无关 → 不应判重
];
for (const c of cases) {
  const d = findNearDuplicate(store, idx, c);
  console.log((d ? "判重 → " + d.memory.text.slice(0, 26) + "  [" + d.why + "]" : "新条目") + "  ← " + c.slice(0, 30));
}

console.log("\n--- 相似度明细（第一条 query）---");
for (const n of nearestNeighbors(store, idx, cases[0], { top: 3 })) console.log("  " + n.sim.toFixed(3) + "  " + n.text);

fs.rmSync(dir, { recursive: true, force: true });
