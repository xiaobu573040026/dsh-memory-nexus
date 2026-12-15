
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-mmr4");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
const store = new MemoryStore(dir);

const seeds = [
  "用户要求所有产物必须落在项目根目录之内，禁止写到桌面",
  "用户要求所有产物必须落在项目根目录之内，禁止写到临时目录",
  "用户要求所有产物必须落在项目根目录之内，禁止写到用户主目录",
  "产物目录必须是项目根，不能是桌面或临时目录",
  "部署目标是阿里云 cn-hangzhou 集群，使用 k8s 编排",
  "用户偏好中文回答，代码注释也要中文",
  "结论是 BM25 在中文短查询上比向量召回更可解释",
];
for (const s of seeds) store.save({ text: s, kind: "fact", trust: "stated", scope: "global" });

const q = "产物 目录 项目 根目录 禁止 桌面 临时 中文 集群";
for (const lam of [0, 0.5]) {
  const r = recall(store, q, { limit: 4, config: {}, mmrLambda: lam });
  console.log("MMR " + (lam === 0 ? "关闭" : "λ=0.5") + "（候选 " + r.candidates + "）:");
  for (const h of r.hits) console.log("   " + h.score.toFixed(2) + "  " + h.text.slice(0, 40));
  const dup = r.hits.filter(h => /根目录之内/.test(h.text)).length;
  console.log("   「根目录之内」条数: " + dup + "\n");
}
fs.rmSync(dir, { recursive: true, force: true });
