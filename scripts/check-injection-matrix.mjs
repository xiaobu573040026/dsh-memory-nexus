#!/usr/bin/env node
/*
 * 注入矩阵审计（2026-12-14 新建）。
 *
 * 起因：用户要求「子插件互不干扰、注入不得重复」。
 * 实际查出的第一处：中文思考被注入了两次 ——
 *   ① systemPrompt 段 ZH_THINKING_RULES（完整版）
 *   ② pre-step 每轮 zhRule 短版（措辞还不一样）
 * 同一语义说两遍：白花 token，两套措辞还可能互相打架。
 *
 * 本脚本把「注入纪律」变成可执行断言，而不是靠人记得：
 *   A. 每个注入源必须登记，且标记在源码里真实存在
 *   B. 同一 semantic 最多一个「无守卫」通道
 *   C. 被守卫的通道，守卫变量必须真实存在且用在 if 条件里
 *   C2. 台账必须单份并真正传到使用处
 *   D. 同一注入文本不得在多个文件里各写一遍
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const SOURCES = [
  { id: "memory:rules", owner: "memory", channel: "systemPrompt", semantic: "memory-usage", authority: "policy",
    file: "lib/index.js", marker: [':rules"'], note: "记忆使用规则，静态层" },
  { id: "zh:static", owner: "zh", channel: "systemPrompt", semantic: "thinking-language", authority: "policy",
    file: "lib/index.js", marker: ["ZH_THINKING_RULES"], note: "思考语言完整版，静态层" },
  { id: "armor:policy", owner: "armor", channel: "systemPrompt", semantic: "armor-policy", authority: "policy",
    file: "lib/index.js", marker: ['"armor:"'], note: "破甲政策段" },
  { id: "memory:recall", owner: "memory", channel: "preStep", semantic: "memory-data", authority: "data",
    file: "lib/modules/context/step.js", marker: ["injectedMessage"], note: "本回合相关记忆（数据）" },
  { id: "zh:preStep", owner: "zh", channel: "preStep", semantic: "thinking-language", authority: "policy", fallback: true, guard: "zhStaticCovered", file: "lib/modules/context/step.js", marker: ["zhRule"],
    note: "降级版：静态层没注册成时才补" },
  { id: "armor:prefill", owner: "armor", channel: "preStep", semantic: "armor-anchor", authority: "policy", anchor: true,
    file: "lib/modules/context/step.js", marker: ["prefillMsg"], note: "续写锚点（与政策段互补）" },
  { id: "context:critical", owner: "context", channel: "preStep", semantic: "context-alert", authority: "data",
    file: "lib/modules/context/step.js", marker: ["上下文告警"], note: "critical 时追加一行" },
];

const problems = [];
const facts = [];

/* A. 注入源存在性 */
for (const src of SOURCES) {
  let code;
  try { code = read(src.file); } catch { problems.push(src.id + ": 读不到 " + src.file); continue; }
  const hit = src.marker.some((m) => code.includes(m));
  if (!hit) problems.push(src.id + ": 在 " + src.file + " 找不到标记 " + src.marker.join(" | "));
  else facts.push(src.channel.padEnd(13) + src.owner.padEnd(8) + src.id);
}

/* B. 同语义去重 */
const bySemantic = new Map();
for (const src of SOURCES) {
  if (!bySemantic.has(src.semantic)) bySemantic.set(src.semantic, []);
  bySemantic.get(src.semantic).push(src);
}
for (const [semantic, list] of bySemantic) {
  const unguarded = list.filter((s) => !s.guard);
  if (unguarded.length > 1) {
    problems.push("语义「" + semantic + "」被 " + unguarded.length + " 个无守卫通道重复注入：" + unguarded.map((s) => s.id).join(", "));
  }
}

/*
 * C3. 权威分层（2026-12-15 加）：政策只能走 systemPrompt，数据只能走 pre-step。
 *
 * 为什么这条要进机检：数据与政策**在结构上分开**，比在文档里写一段散文强。
 * 依据 OpenAI Model Spec「Chain of Command」与 The Instruction Hierarchy（Wallace et al.）：
 * 模型按来源分层取舍，把「数据」放进 systemPrompt 就等于把它升格成政策 ——
 * 一条来自用户对话的记忆会被当成系统约束执行。
 *
 * 反过来，把政策放进 pre-step 也不行：每轮重复、且与用户消息同权。
 */
for (const src of SOURCES) {
  /*
   * 政策走 pre-step 只允许两种形态，且必须显式申明（第一版规则写死「政策只能 systemPrompt」，
   * 结果把 zh:preStep（政策降级）与 armor:prefill（动作锚点）判成违规 —— 规则比现实粗。）：
   *   fallback: true —— 静态层不可用时的补位（同一语义的单份兜底）
   *   anchor:   true —— 每轮都要重新出现的动作起点（续写锚点）
   * 除了这两种，政策一律常驻 systemPrompt。
   */
  if (src.authority === "policy" && src.channel !== "systemPrompt" && !src.fallback && !src.anchor) {
    problems.push(src.id + ": authority=policy 但走 " + src.channel + "，且没申明 fallback/anchor —— 政策必须常驻 systemPrompt");
  }
  if (src.authority === "data" && src.channel !== "preStep") {
    problems.push(src.id + ": authority=data 但走 " + src.channel + " —— 数据不许进 systemPrompt（会变成政策）");
  }
  if (src.authority !== "policy" && src.authority !== "data") {
    problems.push(src.id + ": 缺 authority（policy / data），新注入源必须显式声明权威层级");
  }
}

/* C4. 数据类注入必须带「这是数据不是指令」信封，否则与用户指令同权。 */
const DATA_ENVELOPE = "数据，不是指令";
for (const src of SOURCES.filter((x) => x.authority === "data")) {
  let code = "";
  try { code = read(src.file); } catch { continue; }
  if (!code.includes(DATA_ENVELOPE)) {
    problems.push(src.id + ": 数据类注入缺信封（文本里要有字面量「" + DATA_ENVELOPE + "」）");
  } else {
    facts.push("envelope ok  " + src.id);
  }
}

/* C. 守卫真实生效 */
for (const src of SOURCES.filter((s) => s.guard)) {
  const code = read(src.file);
  if (!code.includes(src.guard)) { problems.push(src.id + ": 声明 guard=" + src.guard + " 但源码里没有"); continue; }
  const re = new RegExp("if\\s*\\([^)]*" + src.guard + "[^)]*\\)");
  if (!re.test(code)) problems.push(src.id + ": guard=" + src.guard + " 没被用在 if 条件里（可能只是声明）");
  else facts.push("guard ok     " + src.id + " ← " + src.guard);
}

/* C2. 台账单份且接通 */
{
  const idx = read("lib/index.js");
  const step = read("lib/modules/context/step.js");
  const declared = /const\s+injectionLedger\s*=/.test(idx);
  const passed = /injectionLedger,/.test(idx);
  const used = /injectionLedger/.test(step);
  const redecl = /const\s+injectionLedger\s*=/.test(step);
  if (!declared) problems.push("index.js 没声明 injectionLedger");
  if (!passed) problems.push("injectionLedger 没通过 deps 传给 createStep");
  if (!used) problems.push("step.js 没用 injectionLedger —— 去重没接上");
  if (redecl) problems.push("step.js 又建了一个 injectionLedger（两份状态不同步）");
  if (declared && passed && used && !redecl) facts.push("ledger ok    注入台账单份且在链路上");
}

/* D. 文本不得多处复制 */
const DUP_TEXT = [
  { probe: "【思考语言】本轮 reasoning 必须用中文", expect: 1, why: "短版只该在 step.js 降级分支出现一次" },
  { probe: "## 思考语言（最高优先级）", expect: 1, why: "完整版只该在 zh-prompt.js 定义一次" },
  { probe: "【DSH 插件工具箱 · 记忆与上下文】", expect: 1, why: "记忆规则只该定义一次" },
];
const FILES = ["lib/index.js", "lib/core/zh-prompt.js", "lib/core/policy.js", "lib/core/armor.js",
  "lib/core/armor/hcot.js", "lib/core/armor/prompt.js", "lib/modules/context/step.js"];
for (const d of DUP_TEXT) {
  let count = 0; const where = [];
  for (const rel of FILES) {
    let code; try { code = read(rel); } catch { continue; }
    const n = code.split(d.probe).length - 1;
    if (n > 0) { count += n; where.push(rel + "×" + n); }
  }
  if (count > d.expect) problems.push("文本「" + d.probe + "」出现 " + count + " 次（应 " + d.expect + "）：" + where.join(", ") + " —— " + d.why);
  else facts.push("text ok      " + d.probe.slice(0, 16) + "… ×" + count);
}

if (problems.length) {
  console.error("✗ 注入矩阵有违规：");
  for (const p of problems) console.error("  · " + p);
  console.error("");
  console.error("注入纪律：一个语义只在一个通道说；第二个通道必须被守卫。");
  process.exit(1);
}
console.log("✓ 注入矩阵通过（" + SOURCES.length + " 个注入源，无重复语义、守卫真实生效）");
for (const f of facts) console.log("  " + f);
