#!/usr/bin/env node
/**
 * UI 接线核对（2026-12-14）。
 *
 * 目的：机械地找出「按钮点了没反应」「功能存在但没入口」这两类缺口。
 * 不靠肉眼读代码 —— 靠三张表对账：
 *   ① 后端路由表（lib/http/routes.js 的 path: P + "/xxx"）
 *   ② 前端调用表（client.js / panel.html 里的 api("/xxx")）
 *   ③ 页面表（client.js 的 PAGES / panel.html 的 nav）
 *
 * 判据：
 *   · 前端调用了但后端没有 → **死链**（点了报错或静默失败）
 *   · 后端有但前端从未调用 → **未接线**（功能存在但没入口）
 *   · 方法不匹配（前端 GET，后端只收 POST）→ **405 陷阱**
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* 2026-12-14 模块化：面板源码从 lib/panel.html 拆到 lib/panel/ 目录。 */
function callsOfPanel() {
  return callsOf("lib/panel/", readPanelSource());
}

function readPanelSource() {
  const dir = path.join(ROOT, "lib", "panel");
  const parts = [];
  const shell = fs.readFileSync(path.join(dir, "shell.html"), "utf8");
  parts.push(shell.replace("%%STYLE%%", fs.readFileSync(path.join(dir, "style.css"), "utf8")));
  for (let i = 1; i <= 5; i += 1) {
    const f = path.join(dir, "script-" + i + ".js");
    if (fs.existsSync(f)) parts.push(fs.readFileSync(f, "utf8"));
  }
  return parts.join("\n");
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const read = (p) => { try { return fs.readFileSync(path.join(ROOT, p), "utf8"); } catch { return ""; } };

/* ---------- ① 后端路由 ---------- */
/* 2026-12-14 模块化：路由表搬到 lib/http/routes.js。 */
const server = read("lib/http/routes.js");
const routes = new Map(); // name -> { methods:Set }
for (const m of server.matchAll(/path: P \+ "(\/[\w/-]+)"/g)) {
  const name = m[1];
  if (!routes.has(name)) routes.set(name, { methods: new Set() });
}
/* 粗判每个路由接受的方法：出现 req.method === "GET" 即认为支持 GET；出现 !== "POST" 即 POST-only */
for (const name of routes.keys()) {
  const idx = server.indexOf('path: P + "' + name + '"');
  const seg = server.slice(idx, idx + 900);
  const r = routes.get(name);
  /*
   * 方法推断只能粗判：静态读不出分支逻辑，所以：
   *   · 出现 `req.method !== "POST"` → 只收 POST（明确的排他写法）
   *   · 其余只要出现 req.method → 视为多方法（ANY）
   * 误报一次「405」比漏报一次缺口代价小，但误报会让人不再信任检查 —— 所以宁可放宽。
   */
  if (/req\.method !== "POST"/.test(seg)) r.methods.add("POST");
  else if (/req\.method/.test(seg)) r.methods.add("ANY");
  if (r.methods.size === 0) r.methods.add("ANY");
}

/* ---------- ② 前端调用 ---------- */
function callsOf(file, textOverride) {
  const text = textOverride !== undefined ? textOverride : read(file);
  const out = [];
  /* 形如 api("/state") / api("/memory", { method: "POST" }) / fetchJson(API + "/zh/status") */
  const clean = (n) => String(n).split("?")[0];
  for (const m of text.matchAll(/api\(\s*"([^"]+)"/g)) {
    const seg = text.slice(m.index, m.index + 200);
    const isPost = /method:\s*"POST"/.test(seg);
    out.push({ file, name: clean(m[1]), method: isPost ? "POST" : "GET" });
  }
  for (const m of text.matchAll(/fetchJson\(\s*API \+\s*"([^"]+)"/g)) {
    const seg = text.slice(m.index, m.index + 220);
    const isPost = /method:\s*"POST"/.test(seg);
    out.push({ file, name: clean(m[1]), method: isPost ? "POST" : "GET" });
  }
  return out;
}

const calls = [...callsOf("lib/client.js"), ...callsOfPanel()];

/* ---------- ③ 对账 ---------- */
const deadLinks = [];
const methodMismatch = [];
for (const c of calls) {
  const r = routes.get(c.name);
  if (!r) { deadLinks.push(c); continue; }
  if (!r.methods.has("ANY") && !r.methods.has(c.method)) {
    methodMismatch.push({ ...c, allowed: [...r.methods].join("/") });
  }
}

/*
 * 「是否接线」不能只看 api("/x") 这一种写法 —— 实测前端有四种调用形态：
 *   api("/x")                              ← 最规范
 *   fetchJson(API + "/x")                 ← 等价写法
 *   var url = "/x?mode=..."; fetchJson(API + url)  ← 变量拼接（脚本漏判过）
 *   fetch(PREFIX + "/x") / window.open(...)        ← 直接 fetch 或下载（脚本漏判过）
 * 所以判据改成：**路由名是否在前端文本里出现过**。宽一点，但不会漏。
 */
const frontendText = read("lib/client.js") + readPanelSource();
const calledNames = new Set(calls.map((c) => c.name));
const mentioned = (n) => frontendText.includes('"' + n) || frontendText.includes("'" + n) || frontendText.includes(n + "?");
/*
 * 这些路由**故意**不由 UI 直接调用：
 *   /panel          —— 浏览器直接打开（window.open 已在 client.js 里）
 *   /health         —— 给外部探测 / 脚本用
 *   /client-report  —— 客户端槽位注册后上报
 *   /graph /audit   —— 数据已由 /state 汇总，独立路由是给外部（MCP/脚本）用的
 */
const EXTERNAL_OK = new Set(["/panel", "/health", "/client-report", "/graph", "/audit"]);
const unwired = [...routes.keys()].filter((n) => !mentioned(n) && !EXTERNAL_OK.has(n));

/* ---------- ④ 页面 ---------- */
const client = read("lib/client.js");
const clientPages = [...new Set([...client.matchAll(/\{ key: "(\w+)", label: "([^"]+)"/g)].map((m) => m[1] + " (" + m[2] + ")"))];
const panel = read("lib/panel/shell.html");   /* 2026-12-15（audit-main P0）：lib/panel.html 已删（拆成 lib/panel/），原来读空 → 控制台页面 0 个 */
const panelPages = [...new Set([...panel.matchAll(/data-page="(\w+)"/g)].map((m) => m[1]))];

/* ---------- 输出 ---------- */
console.log("路由 " + routes.size + " 条 · 前端调用 " + calls.length + " 处");
console.log("应用内页面 " + clientPages.length + " 个 · 控制台页面 " + panelPages.length + " 个");

let bad = 0;
if (deadLinks.length) {
  bad += deadLinks.length;
  console.error("");
  console.error("✗ 死链（前端调用了，后端没有这个路由）：");
  for (const d of deadLinks) console.error("  · " + d.file + " → " + d.name);
}
if (methodMismatch.length) {
  bad += methodMismatch.length;
  console.error("");
  console.error("✗ 方法不匹配（会 405）：");
  for (const d of methodMismatch) console.error("  · " + d.file + " → " + d.name + " 用了 " + d.method + "，后端只收 " + d.allowed);
}
if (unwired.length) {
  console.warn("");
  console.warn("! 未接线（后端有、前端从未调用）：" + unwired.join(", "));
}

if (!bad) {
  console.log("");
  console.log("✓ UI 接线核对通过（无死链、无方法不匹配）");
  process.exit(0);
}
process.exit(1);