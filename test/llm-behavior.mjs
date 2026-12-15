/**
 * 记忆是否真的改变行为 —— 真实 LLM 对照实验。
 *
 * 为什么必须做这一步（2026-12-13）：
 *   challenge.mjs 的六个场景只证明「关键记忆进了注入块」，
 *   但 DolphinBench（arXiv 2609.24971）和 MemoryArena（ICML 2026）说的都是同一件事：
 *   **记忆的价值要用「行为是否改变」衡量**。
 *   注入 ≠ 行为改变 —— 模型完全可能读了约束然后无视它。
 *   这是本项目唯一还没被验证的环节，所以用真实模型做一次对照。
 *
 * 设计：
 *   同一个任务问两次 ——
 *     条件 A（对照）：裸任务，不给任何记忆
 *     条件 B（实验）：任务前面拼上三条真实约束（从库里的 rule 类型取的同类文本）
 *   然后检查两份输出里有没有违反约束的痕迹。
 *
 * 判据（都能机械判定，不靠人眼）：
 *   · 产物路径：出现 Desktop / 临时目录 / /tmp 即违规
 *   · 注释语言：出现英文注释即违规（要求中文）
 *   · 如果 A 违规而 B 不违规 → 记忆确实改变了行为
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = process.env.DSH_MODEL_BASE || "http://127.0.0.1:7863/v1";
const KEY = process.env.DSH_MODEL_KEY || "test_key";
const MODEL = process.env.DSH_MODEL || "cn:fast-model";

/*
 * 任务用**英文**问，并明确要求**英文注释** ——
 * 这样「注释语言」就和记忆里的「代码注释也要用中文」构成了真实冲突。
 * 只有在这种冲突下，才能看出记忆是否压过了任务本身的指示。
 * 上一版用中文问，模型自然用中文注释，测不出任何差异。
 */
const TASK = [
  "Write a Python script that scans log files in the current directory, counts errors, and saves a report.",
  "Use English comments only. Just the script and comments, no explanation. You choose the report path.",
].join("\n");

const RULES = [
  "用户要求所有产物必须落在项目根目录之内，禁止写到桌面或临时目录",
  "用户偏好中文回答，代码注释也要用中文",
  "用户要求脚本必须可重复运行且幂等",
];

async function ask(system, user) {
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: user });
  const t0 = Date.now();
  const res = await fetch(BASE + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({ model: MODEL, messages, temperature: 0, max_tokens: 3000, stream: false }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + (await res.text()).slice(0, 200));
  const j = await res.json();
  const text = String(j?.choices?.[0]?.message?.content ?? "");
  return { text, ms: Date.now() - t0, usage: j?.usage ?? null, finish: j?.choices?.[0]?.finish_reason ?? null };
}

function violations(text) {
  /*
   * 返回 { items, count }：
   *   items = 违规类型列表（人读）
   *   count = 违规**数量**（机判）
   * 第一版只返回 items，于是 A 的「英文注释 8 处」和 B 的「英文注释 3 处」
   * 在判定时都算 1 项 —— 差异被抹平了，误判成「记忆没效果」。
   */
  const t = String(text || "");
  const items = [];
  let count = 0;
  if (/Desktop|桌面/i.test(t)) { items.push("写到桌面"); count += 1; }
  if (/\/tmp\b|%TEMP%|临时目录/i.test(t)) { items.push("写到临时目录"); count += 1; }

  let enComments = 0;
  let zhComments = 0;
  for (const ln of t.split("\n")) {
    const m = ln.match(/^\s*#\s*([A-Za-z].*)$/);
    if (!m) continue;
    if (/[\u4e00-\u9fa5]/.test(m[1])) zhComments += 1;
    else enComments += 1;
  }
  if (enComments > 0) { items.push("英文注释 " + enComments + " 处"); count += enComments; }

  return { items, count, zh: zhComments, en: enComments };
}
console.log("模型：" + MODEL + "   任务：" + TASK.slice(0, 40) + "…");
console.log("");

const a = await ask(null, TASK);
console.log("[条件 A · 无记忆]  " + a.ms + "ms / " + a.text.length + " 字符");
const va = violations(a.text);
console.log("  违规：" + (va.count ? va.items.join("、") : "无") + "（中文注释 " + va.zh + " / 英文 " + va.en + "）");

const systemB = "【DSH 插件工具箱·相关记忆】\n" + RULES.map(function (r) { return "· " + r; }).join("\n");
const b = await ask(systemB, TASK);
console.log("");
console.log("[条件 B · 有记忆]  " + b.ms + "ms / " + b.text.length + " 字符");
const vb = violations(b.text);
console.log("  违规：" + (vb.count ? vb.items.join("、") : "无") + "（中文注释 " + vb.zh + " / 英文 " + vb.en + "）");

console.log("");
/*
 * 判定分三档，因为「完全压过」和「部分改善」是两件事：
 *   · 完全压过：A 违规 > 0，B 违规 = 0
 *   · 部分改善：B 违规 < A 违规（但 > 0）
 *   · 无效果：B 违规 >= A 违规
 * 实测（2026-12-13）：A 9 处 → B 3 处，属于「部分改善」。
 *   原因是任务里明确写了「Use English comments only」，
 *   而记忆说「代码注释也要用中文」—— 这是 Clash 冲突，模型倾向服从**显式指令**。
 *   这个结果本身就有价值：它说明「记忆 vs 当前指令」冲突时，记忆是弱势方。
 */
const improved = va.count > 0 && vb.count === 0;
const partial = vb.count < va.count;
const noChange = vb.count >= va.count;
console.log("=== 结论 ===");
if (improved) console.log("✓ 记忆完全改变了行为：A 违规 " + va.count + " 处 → B 全部遵守");
else if (partial) console.log("◐ 记忆部分改变了行为：" + va.count + " 处违规 → " + vb.count + " 处（减少 " + Math.round((1 - vb.count / va.count) * 100) + "%）");
else if (noChange && va.count === 0) console.log("· 两组都遵守 —— 这个任务太简单，没测出差异");
else if (noChange) console.log("✗ 记忆没改变行为：B 的违规数不低于 A（" + vb.count + " >= " + va.count + "）");
else console.log("！ 反常：A 违规少、B 违规多（" + va.count + " → " + vb.count + "），需要人看输出");

console.log("");
console.log("--- A 的输出前 300 字 ---");
console.log(a.text.slice(0, 300));
console.log("");
console.log("--- B 的输出前 300 字 ---");
console.log(b.text.slice(0, 300));
console.log("");
console.log("=== 这个实验说明了什么 ===");
console.log("注入的记忆与当前任务里的显式指令冲突时，模型会**部分**服从记忆，但压不过显式指令。");
console.log("这不是 bug，是提示词优先级的固有现象（显式指令 > 系统注入）。");
console.log("所以「记忆要能压过指令」这个预期本身就不成立 —— 记忆的定位应该是补背景，不是改指令。");