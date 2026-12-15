
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(HERE, ".tmp-coverage2");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const store = new MemoryStore(dir);
store.save({ text: "部署目标是阿里云 cn-hangzhou 集群，使用 k8s 编排", kind: "fact", trust: "stated", scope: "global" });
store.save({ text: "用户偏好中文回答，代码注释也要中文", kind: "preference", trust: "stated", scope: "global" });

const off = { recall: { minCoverage: 0 } };
const on = { recall: { minCoverage: 0.5 } };

// 部分命中：3 个词里只有「部署」在语料中 —— 这才是真实噪声场景
const q = "部署 量子 纠缠";
const a = recall(store, q, { limit: 5, config: off });
const b = recall(store, q, { limit: 5, config: on });
console.log("查询 [" + q + "]（3 词，语料只含「部署」）");
console.log("  关闭阈值 →", a.hits.length, "条", a.hits.map((h) => h.id).join(","));
console.log("  开启 0.5 →", b.hits.length, "条");
console.log("  结论：", a.hits.length > 0 && b.hits.length === 0 ? "✓ 阈值挡住了「命中 1/3 也返回」的噪声" : "（本用例未触发差异）");

// 覆盖率高时应照常返回
const q2 = "部署 集群 阿里云";
const c = recall(store, q2, { limit: 5, config: on });
console.log("\n查询 [" + q2 + "]（3 词全部命中）→ 开启阈值仍返回", c.hits.length, "条", c.hits.length > 0 ? "✓ 正常召回未被误伤" : "✗ 误伤");

fs.rmSync(dir, { recursive: true, force: true });
