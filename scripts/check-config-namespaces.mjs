#!/usr/bin/env node
/*
 * 配置命名空间门禁（2026-12-15 新建）。
 *
 * 问题：config 有 10 棵子树、84 个键，但**没有任何文档说哪个键归哪个子插件**。
 * 后果不是今天就炸，而是三个月后没人敢改 —— 你无法回答
 * 「把 inject.maxChars 调小会不会影响上下文观测」。
 *
 * 外部先例：Kubernetes 的 API 组按组划分所有权、VS Code 的 configuration 按扩展前缀划分
 * （`contributes.configuration` 里键必须带扩展自己的 namespace）。
 * 共同点：**键的名字里要能看出它归谁，归属冲突在合并期就暴露**。
 *
 * 本仓库做不到改键名（会破坏用户已有配置），所以改用「登记表 + 门禁」：
 *   每个子树登记 owner，其它文件要读必须显式登记为 reader，否则红。
 *
 * 三种角色：
 *   owner       —— 独占读写，改语义只由它决定
 *   composition —— 装配层（index.js / step.js / routes.js / state.js / capabilities.js），
 *                  本来就该读全部，白名单放行但要求「知道自己为什么读」
 *   ui          —— 渲染层，只读展示
 *
 * 这条门禁真正防的是：**新增一个 core 文件顺手读了别人的 config**，
 * 于是两个子插件在没人察觉的地方耦合上。
 */

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const { DEFAULT_CONFIG } = await import(pathToFileURL(path.join(ROOT, "lib", "core", "config.js")).href);

/** 每个子树：归属子插件 + 允许读它的非 owner 文件（除装配层/UI）。 */
const POLICY = {
  inject: {
    owner: "memory",
    why: "记忆注入包的形状与预算",
    readers: [
      ["lib/core/state.js", "注入预览（面板展示）"],
      ["lib/modules/context/step.js", "每轮组装注入包"],
      ["lib/tools/context.js", "上下文工具的预览"],
      ["lib/core/token-saver.js", "只读：给 memory 的省 token 建议（不改配置、不改行为）"],
    ],
  },
  recall: {
    owner: "memory",
    why: "检索参数（半衰期/图扩散/向量权重）",
    readers: [["lib/modules/context/step.js", "续写锚点开关"]],
  },
  distill: {
    owner: "memory",
    why: "巩固与收件箱",
    readers: [["lib/modules/context/step.js", "每轮捕获事件"]],
  },
  scopes: { owner: "memory", why: "作用域读写限制", readers: [] },
  context: {
    owner: "contextObserve",
    why: "上下文水位与自动折叠",
    readers: [["lib/core/policy.js", "按窗口算注入预算（跨读，已登记）"], ["lib/core/token-saver.js", "只读：给 contextObserve 的省 token 建议"]],
  },
  zhThinking: {
    owner: "zh",
    why: "中文思考约束",
    readers: [["lib/modules/context/step.js", "pre-step 兜底注入"], ["lib/core/token-saver.js", "只读：给 zh 的省 token 建议"]],
  },
  armor: { owner: "armor", why: "破甲档位与守护", readers: [["lib/core/token-saver.js", "只读：给 armor 的省 token 建议"]] },
  perf: { owner: "perf", why: "性能观测", readers: [] },
  tokenSaver: { owner: "tokenSaver", why: "省 token 压缩与报告", readers: [] },
  modules: { owner: "core", why: "总开关", readers: [], shared: true },
};

/**
 * 每个 owner 自己的文件。owner 读自己的子树天然合法 ——
 * 这里列全，因为「一个 core 文件算谁家的」本身就是需要写下来的信息。
 */
const OWNER_FILES = {
  memory: [
    "lib/core/memory.js", "lib/core/policy.js", "lib/core/retrieve.js", "lib/core/dedup.js",
    "lib/core/graph.js", "lib/core/distill.js", "lib/core/applicability.js", "lib/core/decay.js",
    "lib/core/conflict.js", "lib/core/fusion.js", "lib/core/locality.js", "lib/core/rerank.js",
    "lib/core/router.js", "lib/core/text.js", "lib/core/segment.js", "lib/core/entity.js",
    "lib/core/embed.js", "lib/core/trace.js", "lib/core/component.js", "lib/core/signal.js",
    "lib/core/store.js", "lib/core/state.js",
    "lib/tools/memory.js", "lib/tools/inbox.js", "lib/tools/context.js", "lib/tools/meta.js",
  ],
  contextObserve: [
    "lib/core/context.js", "lib/core/insight.js", "lib/core/usage-watch.js", "lib/modules/context/",
  ],
  zh: ["lib/core/zh.js", "lib/core/zh-prompt.js", "lib/core/zh-monitor.js", "lib/zh-gate.js"],
  armor: ["lib/core/armor.js", "lib/core/armor/"],
  perf: ["lib/core/perf.js", "lib/core/perf/"],
  tokenSaver: ["lib/core/token-saver.js", "lib/tools/token.js"],
  core: ["lib/core/config.js", "lib/core/capabilities.js", "lib/core/claims.js", "lib/host/"],
};

/** 文件是否属于某个 owner（前缀匹配目录，精确匹配文件）。 */
function belongsTo(rel, owner) {
  const list = OWNER_FILES[owner] || [];
  return list.some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));
}

/** 装配层：职责就是「把各子树拼起来」，白名单放行。 */
const COMPOSITION = [
  "lib/index.js",
  "lib/modules/context/step.js",
  "lib/http/routes.js",
  "lib/http/respond.js",
  "lib/core/state.js",
  "lib/core/capabilities.js",
];

/** UI 层：只读展示。 */
const UI_PREFIXES = ["lib/client", "lib/panel", "lib/zh-gate.js"];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".js")) out.push(p);
  }
  return out;
}

/** 子树 -> 它的叶子键（直接从 DEFAULT_CONFIG 取，新增键自动纳入）。 */
function subtreesOf(cfg) {
  const out = {};
  for (const [k, v] of Object.entries(cfg)) {
    if (v && typeof v === "object" && !Array.isArray(v)) out[k] = Object.keys(v);
  }
  return out;
}

const problems = [];
const subtrees = subtreesOf(DEFAULT_CONFIG);

/* ① 每个子树必须有归属。新增子树忘了登记 → 这里红。 */
for (const st of Object.keys(subtrees)) {
  if (!POLICY[st]) {
    problems.push("子树 " + st + " 没有登记归属（在 POLICY 里加一行，写清 owner 与 why）");
  }
}
/* ② 登记了但配置里没有 → 陈旧条目。 */
for (const st of Object.keys(POLICY)) {
  if (!subtrees[st]) problems.push("POLICY 登记了 " + st + "，但 DEFAULT_CONFIG 里没有这棵子树");
}

/* ③ 扫真实读取，按角色判定。 */
const files = walk(path.join(ROOT, "lib"));
const allowed = {};
for (const [st, p] of Object.entries(POLICY)) {
  allowed[st] = new Set((p.readers || []).map((r) => r[0]));
}

const rows = [];
for (const f of files) {
  const rel = path.relative(ROOT, f).replace(/\\/g, "/");
  const raw = fs.readFileSync(f, "utf8");
  /*
   * 只保留代码行：注释里举例写 config.foo 不算读取。
   * 踩过：lib/core/config.js 的注释里有一行 cfg.inject.budgetRatio，
   * 门禁第一版据此报「config.js 越权读 inject」，其实那只是解释为什么要加字段。
   */
  const text = raw.split("\n").filter((l) => {
    const t = l.trim();
    return !(t.startsWith("//") || t.startsWith("*") || t.startsWith("/*"));
  }).join("\n");
  const isComp = COMPOSITION.includes(rel);
  const isUi = UI_PREFIXES.some((p) => rel.startsWith(p));
  for (const st of Object.keys(POLICY)) {
    const re = new RegExp("(?:config|cfg|conf)\\??\\." + st + "\\b", "g");
    const hit = text.match(re);
    if (!hit) continue;
    const pol = POLICY[st];
    if (isComp || isUi) { rows.push({ rel, st, role: isComp ? "compose" : "ui", n: hit.length }); continue; }
    if (belongsTo(rel, pol.owner)) { rows.push({ rel, st, role: "owner", n: hit.length }); continue; }
    if (allowed[st].has(rel)) { rows.push({ rel, st, role: "reader", n: hit.length }); continue; }
    problems.push(rel + " 读了 config." + st + "（owner=" + pol.owner + "），但既不是 owner、也不在 readers 里");
  }
}

if (problems.length) {
  console.error("✗ 配置命名空间有违规：");
  for (const p of problems) console.error("  · " + p);
  console.error("");
  console.error("纪律：读别人的 config 子树必须在 POLICY.readers 登记并写清理由；装配层与 UI 白名单放行。");
  process.exit(1);
}

console.log("✓ 配置命名空间通过（" + Object.keys(POLICY).length + " 棵子树有归属，" + files.length + " 个文件里无未登记跨读）");
for (const [st, p] of Object.entries(POLICY)) {
  const keys = subtrees[st] ? subtrees[st].length : 0;
  const readers = (p.readers || []).map((r) => r[0].split("/").pop()).join("、") || "—";
  console.log("  " + st.padEnd(12) + "owner=" + p.owner.padEnd(15) + keys + " 键 · 跨读：" + readers);
}
