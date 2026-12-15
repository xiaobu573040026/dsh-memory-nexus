
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureVectors, cosine, embedOne } from "../lib/core/embed.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-embed");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const docs = [
  "部署目标是阿里云 cn-hangzhou 集群，使用 k8s 编排",
  "用户偏好中文回答，代码注释也要中文",
  "结论是 BM25 在中文短查询上比向量召回更可解释",
  "用户要求所有产物必须落在项目根目录之内",
];

console.log("--- 批量算向量 ---");
const t0 = Date.now();
const r = await ensureVectors(dir, docs);
console.log("computed=" + r.computed, "cached=" + r.cached, "error=" + (r.error ?? "none"), "耗时=" + (Date.now() - t0) + "ms");

if (r.error) { console.log("✗ embedding 不可用：" + r.error); process.exit(1); }

// 语义查询：用词与库里完全不重叠
const queries = [
  "服务器在哪",           // 应该命中「部署目标是阿里云」
  "用什么语言写注释",     // 应该命中「偏好中文回答」
  "检索算法哪个更好",     // 应该命中「BM25 更可解释」
  "文件应该放哪",         // 应该命中「产物必须落在项目根目录」
];
const d2 = Date.now();
const qr = await ensureVectors(dir, queries);
console.log("query 耗时=" + (Date.now() - d2) + "ms, error=" + (qr.error ?? "none"));

const vecs = qr.map;
const h = (s) => s;

// 用 embedOne 逐个算（避免手写 hashOf）
for (const q of queries) {
  const qv = await embedOne(dir, q);
  if (!qv) { console.log("✗ query 向量失败：" + q); continue; }
  const scored = [];
  for (const d of docs) {
    const dv = await embedOne(dir, d);
    scored.push({ d, s: cosine(qv, dv) });
  }
  scored.sort((a, b) => b.s - a.s);
  console.log("\n查询「" + q + "」");
  for (const x of scored.slice(0, 3)) {
    console.log("  " + x.s.toFixed(3) + "  " + x.d.slice(0, 40));
  }
}

fs.rmSync(dir, { recursive: true, force: true });
