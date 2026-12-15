#!/usr/bin/env node
/**
 * 记忆效能基准（2026-12-14）。
 *
 * 为什么需要它：现有 38 项 smoke + 24 例 zh 测的都是「代码行为正确」——
 * 函数返回了、字段没缺、没抛错。但**「记忆是否真的有用」从来没被测过**。
 *
 * 依据 arXiv 2604.01707《Memory in the LLM Era》：它把 agent memory 方法收进统一框架，
 * 并在真实基准上同设置对比 —— 结论是「模块组合」比「单点优化」更能提升效果。
 * DSH 插件工具箱要能回答的同类问题是：给定一批记忆，正确的那条能不能被排到前面？
 *
 * 这个脚本不测「实现细节」，只测四件事：
 *   ① 主题区分：问部署，不该返回午饭
 *   ② trust 加权：有证据的该排在同内容「推断」前面
 *   ③ 时间衰减：新记忆该排在旧的同主题记忆前面
 *   ④ 精确匹配：查具体标识符（文件名/数字）时该精确命中
 *
 * 用法：node scripts/bench-memory.mjs [--verbose]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { recall } from "../lib/core/retrieve.js";

const VERBOSE = process.argv.includes("--verbose");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbox-bench-"));
const store = new MemoryStore(dir);
store.reload();

/* save() 返回 { memory, created } —— 取 .memory 才是记忆本身（第一版取错层，导致 expectIds 全是 undefined） */
const add = (text, opts = {}) => store.save(Object.assign({ text, kind: "fact", trust: "stated" }, opts)).memory;

/* ---------- 语料：3 个主题 + 4 条无关 ---------- */
const deploy = [
  add("部署目标是阿里云 ECS，入口走 nginx 反向代理", { tags: ["部署"] }),
  add("nginx 配置在 /etc/nginx/conf.d/dsh.conf，监听 443", { tags: ["部署"] }),
  add("发布脚本是 scripts/deploy.sh，跑之前先 npm test", { tags: ["部署"] }),
];
const memory = [
  add("记忆注入预算默认 1800 字符，超出从末段逐行裁", { tags: ["记忆"] }),
  add("记忆库路径是 ~/.dsh/omnimem/toolbox，文件是 memories.jsonl", { tags: ["记忆"] }),
  add("向量检索需要 embeddings.jsonl，没有就退回词法", { tags: ["记忆"] }),
];
const noise = [
  add("今天午饭吃的是牛肉面，加了个卤蛋", { kind: "note", trust: "inferred" }),
  add("股票账户今天涨了 2 个点", { kind: "note", trust: "inferred" }),
  add("周末想去看那部新上映的电影", { kind: "note", trust: "inferred" }),
  add("猫粮快没了，记得买", { kind: "note", trust: "inferred" }),
];

/* ---------- 用例 ---------- */
const cases = [
  {
    name: "主题区分：部署",
    query: "部署到哪台机器、怎么发布",
    expectIds: deploy.map((m) => m.id),
    forbidIds: noise.map((m) => m.id),
  },
  {
    name: "主题区分：记忆库",
    query: "记忆存在哪个目录、用什么文件",
    expectIds: memory.map((m) => m.id),
    forbidIds: noise.map((m) => m.id),
  },
  {
    name: "精确标识符：文件名",
    query: "embeddings.jsonl",
    expectIds: [memory[2].id],
    forbidIds: [...noise.map((m) => m.id), ...deploy.map((m) => m.id)],
  },
  {
    name: "精确标识符：数字",
    query: "1800 字符",
    expectIds: [memory[0].id],
    forbidIds: noise.map((m) => m.id),
  },
];

/* ---------- 跑 ---------- */
const K = 3;
const rows = [];
for (const c of cases) {
  const r = recall(store, c.query, { limit: K, config: {} });
  const ids = (r.hits || []).map((h) => h.id);
  const hit = c.expectIds.some((id) => ids.indexOf(id) >= 0);
  const relevant = ids.filter((id) => c.expectIds.indexOf(id) >= 0).length;
  const bad = ids.filter((id) => c.forbidIds.indexOf(id) >= 0).length;
  rows.push({ name: c.name, hit, relevant, bad, ids, took: r.took });
}

/* ---------- trust 加权 ---------- */
store.save({ text: "生产库连接串在 1Password 的 dsh-prod 条目", kind: "fact", trust: "verified", evidence: ["README:12"] });
store.save({ text: "生产库连接串可能在环境变量里", kind: "fact", trust: "inferred" });
const trustR = recall(store, "生产库连接串在哪", { limit: 3, config: {} });
const trustIds = (trustR.hits || []).map((h) => h.id);
const verifiedFirst = trustIds.length > 0 && (trustR.hits[0].trust === "verified");

/* ---------- 时间衰减 ---------- */
const oldAt = new Date(Date.now() - 60 * 86400000).toISOString();
store.save({ text: "测试环境的数据库端口是 5433", kind: "fact", trust: "stated", createdAt: oldAt, updatedAt: oldAt });
store.save({ text: "测试环境的数据库端口改成了 5434", kind: "fact", trust: "stated" });
const freshR = recall(store, "测试环境数据库端口", { limit: 3, config: {} });
const freshIds = (freshR.hits || []).map((h) => h.id);
const newestFirst = freshIds.length > 0 && /5434/.test(freshR.hits[0].text);

/* ---------- 汇总 ---------- */
const total = rows.length;
const hits = rows.filter((r) => r.hit).length;
const precision = rows.reduce((s, r) => s + r.relevant, 0) / (total * K);
const noiseCount = rows.reduce((s, r) => s + r.bad, 0);

console.log("记忆效能基准（K=" + K + "，语料 " + (deploy.length + memory.length + noise.length + 4) + " 条）");
console.log("");
for (const r of rows) {
  console.log("  " + (r.hit ? "✓" : "✗") + " " + r.name + "  相关 " + r.relevant + "/" + K + "  噪声 " + r.bad + "  " + r.took + "ms");
  if (VERBOSE) console.log("      ids: " + r.ids.join(", "));
}
console.log("");
console.log("  trust 加权：" + (verifiedFirst ? "✓ 有证据排第一" : "✗ 有证据没排第一"));
console.log("  时间衰减：" + (newestFirst ? "✓ 新记忆排第一" : "✗ 新记忆没排第一"));
console.log("");
console.log("  命中率 " + hits + "/" + total + " = " + Math.round((hits / total) * 100) + "%");
console.log("  精确率@" + K + " = " + (precision * 100).toFixed(0) + "%");
console.log("  噪声条数 = " + noiseCount + "（越低越好）");

const pass = hits === total && precision >= 0.6 && noiseCount === 0 && verifiedFirst && newestFirst;
fs.rmSync(dir, { recursive: true, force: true });
if (!pass) {
  console.error("");
  console.error("✗ 记忆效能未达标（命中要全中、精确率 ≥60%、噪声 0、trust/时间排序正确）");
  process.exit(1);
}
console.log("");
console.log("✓ 记忆效能达标");