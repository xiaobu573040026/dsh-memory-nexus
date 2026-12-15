#!/usr/bin/env node
/**
 * ADD-only 记忆抽取器 —— 照 mem0 的三段流水线，但落到本机条件下。
 *
 * 为什么需要它（这是「写入 30 分」的直接原因）：
 *   toolbox 原来的写入侧是 12 条正则（distill.js 的 CLAIM_PATTERNS），只能抓
 *   「我叫…」「以后都…」「必须…」这类**显式断言**。用户说「这个项目别用 pnpm」，
 *   正则抓不到「项目 = Note11Tpro」这层绑定；用户说「刚才那个报错是因为 X」，
 *   正则也抓不到这是一条带因果的结论。
 *
 *   mem0 的做法是：Phase0 取最近 N 条消息 → Phase1 取已有记忆 top-K →
 *   Phase2 一次 LLM 抽取，输出 {text, attributed_to, linked_memory_ids}。
 *   本文件复刻这三段，只把 Phase1 的向量召回换成 BM25（本机没有向量库）。
 *
 * 三条从 mem0 源码学来的关键细节：
 *   1. **UUID→整数映射**（mem0 源码注释：`# Map UUIDs to integers (anti-hallucination)`）——
 *      让模型用 [1] [2] 引用已有记忆，而不是让它复述 32 位 id。后者它一定会编。
 *   2. **ADD-only**：mem0 V3 已把自动路径从「ADD/UPDATE/DELETE/NOOP 四选一」改为只 ADD。
 *      理由是冲突判定靠 LLM 做不可靠；矛盾留给 bi-temporal（我们已用 supersedes 实现）。
 *   3. **失败要抛，不要返回空数组**：返回 [] 会让调用方以为「确实没有值得记的」，
 *      而真相是「这次抽取失败了」。两者混淆会让记忆静默丢失。
 *
 * 用法：
 *   node bin/extract.mjs                    # 处理最近 40 条事件
 *   node bin/extract.mjs --limit 80         # 处理更多
 *   node bin/extract.mjs --dry-run          # 只打印抽取结果，不写库
 *   node bin/extract.mjs --base http://127.0.0.1:7863/v1 --key test_key --model cn:deepseek-v4.1-flash
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { MemoryStore, normalizeKind } from "../lib/core/memory.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { recall } from "../lib/core/retrieve.js";
import { recordAudit } from "../lib/core/audit.js";
import { pathsOf, readJsonl } from "../lib/core/store.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);

const argv = process.argv.slice(2);
function flag(name, dflt) {
  const i = argv.indexOf("--" + name);
  if (i < 0) return dflt;
  const v = argv[i + 1];
  return v && !String(v).startsWith("--") ? v : true;
}

/*
 * --help 早退（2026-12-13 加）。
 *
 * 起因：`node bin/extract.mjs --help` 会**真的开始干活**（读事件 + 调 LLM），25 秒超时。
 * 因为它不认 --help，把未知参数忽略掉就继续往下跑了。
 * 用户敲一次 help 就卡住，这是可用性 bug。
 */
if (argv.includes("--help") || argv.includes("-h")) {
  console.log([
    "DSH 插件工具箱 · ADD-only 记忆抽取器",
    "",
    "用法：",
    "  node bin/extract.mjs                    处理最近 40 条事件",
    "  node bin/extract.mjs --limit 80         处理更多",
    "  node bin/extract.mjs --dry-run          只打印抽取结果，不写库",
    "  node bin/extract.mjs --base <url> --key <k> --model <m>",
    "",
    "说明：走 mem0 的三段流水线（取消息 → 取已有记忆 top-K → 一次 LLM 抽取），",
    "      Phase1 的向量召回在本机换成了 BM25。ADD-only：矛盾留给 bi-temporal 处理。",
  ].join("\n"));
  process.exit(0);
}

const BASE = String(flag("base", process.env.DSH_MODEL_BASE || "http://127.0.0.1:7863/v1")).replace(/\/+$/, "");
const KEY = String(flag("key", process.env.DSH_MODEL_KEY || "test_key"));
const MODEL = String(flag("model", process.env.DSH_MODEL || "cn:deepseek-v4.1-flash"));
const LIMIT = Math.max(4, Math.min(400, Number(flag("limit", 40)) || 40));
const TOPK = Math.max(2, Math.min(30, Number(flag("topk", 8)) || 8));
const DRY = Boolean(flag("dry-run", false));
const SCOPE = String(flag("scope", "global"));

const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);
const files = pathsOf(dataDir);

/** 抽取 prompt：结构照 mem0，但把「已有记忆」换成序号引用。 */
function buildPrompt(events, existing) {
  const msgLines = events.map((e) => {
    const who = e.role === "assistant" ? "助手" : "用户";
    return who + "：" + String(e.text ?? "").replace(/\s+/g, " ").slice(0, 800);
  });
  const memLines = existing.map((m, i) => "[" + (i + 1) + "] " + String(m.text ?? "").replace(/\s+/g, " ").slice(0, 200));
  const now = new Date();
  const isoDay = now.toISOString().slice(0, 10);
  return [
    "# ROLE",
    "你是记忆抽取器 —— 精确、有据。你唯一的操作是 ADD，不改写、不删除已有记忆。",
    "「漏抽」意味着上下文永久丢失；「错抽」会污染后续每一轮。两者都要避免，宁缺勿错。",
    "",
    "## New Messages",
    msgLines.join("\n") || "（无）",
    "",
    "## Existing Memories（只用于去重与建边，禁止把它们的细节混进新抽取）",
    memLines.join("\n") || "（库是空的）",
    "",
    "## Observation Date",
    isoDay,
    "相对时间（昨天 / 上周 / 刚才）只能以这个日期为锚点换算成绝对日期。",
    "「用户上周去了巴黎」如果不换算，六个月后就是一句废话。",
    "",
    "## Current Date",
    isoDay,
    "注意：不要用它来解析对话里的相对时间 —— 用上面的 Observation Date。",
    "两者通常相同，但把「锚点」和「今天」混用会导致跨天对话算错。",
    "",
    "# 判据",
    "## 该抽",
    "- 用户的明确事实 / 偏好 / 规则 / 决策 / 实体",
    "- 助手给出的**有依据的结论**（实测过、验证过、带数字或带原始错误的）",
    "- 闲聊里顺带说出的稳定事实（「我种了樱桃番茄」这类看似无关但长期有用的）",
    "",
    "## 不该抽",
    "- 助手的过程叙述（我正在做X / 让我看看 / 稍等）",
    "- 客套、情绪表达、对自身能力的元评论",
    "- 模糊表述（也许 / 可以考虑 / 建议试试）",
    "- 已有记忆里语义等价的（宁缺勿重）",
    "- **不要因为已有记忆提到过某实体，就认为该实体的一切都已记录** ——",
    "  「用户养了只狗叫 Max」不代表「用户带 Max 去看兽医」已被记录。",
    "- **调度文本不是事实**：像「你是 X 子代理」「任务：…」「工作目录是…」「输出格式：…」",
    "  「必须回答：1. …」这类是 agent 之间的任务说明，不是用户的事实或偏好。一律不抽。",
    "  （实测事故：一条子代理 prompt 被抽成「用户是 lead 委派的 mem-survey 子代理」，",
    "   然后每轮注入。判断依据看句式 —— 第二人称指令、带编号的任务清单、含「你」的祈使句。）",
    "",
    "# 质量要求",
    "## 必须包含区分性细节（这条最重要）",
    "记忆文本会被拿去算 embedding。如果十条记忆都写成「用户要求 DSH 插件改进 X」，",
    "它们在向量空间里几乎重合，语义检索就废了 —— 实测：查「界面难看死了」时，",
    "「插件 link 安装在 C:\\…」的余弦 0.47 高于真正的答案「UI 采用现代惊艳风格」。",
    "所以每条记忆必须带**至少一个别的记忆不会有的具体东西**：",
    "具体文件名 / 路径 / 端口 / 版本号 / 错误码 / 数字 / 专有名词 / 明确的对比关系。",
    "反例（区分度不够）：「用户要求改进 UI」",
    "正例（有区分度）：「用户要求把DSH 插件工具箱面板从偏灰配色改为现代风格，强调颜色主题与元素搭配」",
    "",
    "- 上下文完整，不要原子化：「用户有只狗」是坏的，「用户有只叫 Poppy 的狗，每天早上带它散步」是好的",
    "- 变化要带旧状态：「用户从杏仁奶换成了燕麦奶拿铁，因为查出杏仁过敏」",
    "- 自包含：不许用代词，换成具体名称",
    "- 15~80 字（中文按字算），上限 100 字",
    "- 数值精确保留（「416 页」就是「416 页」，不要写成「四百多页」）",
    "- 专名不泛化（把「Note11Tpro」写成「某款手机」等于丢信息）",
    "",
    "# 完整性自检",
    "10 条以上消息的对话，通常应该抽出 5~15 条。如果你只抽出 0~2 条，重读一遍再决定。",
    "",
    "# OUTPUT（只输出 JSON，不要解释，不要 markdown 代码块）",
    '{"memory":[{"text":"...","attributed_to":"user|assistant","kind":"fact|preference|rule|decision|entity","linked":[1,2]}]}',
    "",
    "- text：上面质量要求里的自包含陈述句",
    "- attributed_to：这条是谁的 —— user（用户说的）或 assistant（助手得出的结论）",
    "- kind：fact / preference / rule / decision / entity",
    "- linked：填「Existing Memories」的**方括号数字**（不是 id），只填确实相关的，没有就 []",
    "- 没有值得记的就输出 {\"memory\":[]}",
  ].join("\n");
}

function stripFence(s) {
  const t = String(s ?? "").trim();
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  return m ? m[1].trim() : t;
}

async function callLLM(prompt) {
  const res = await fetch(BASE + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      max_tokens: 2000,
      stream: false,
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error("LLM HTTP " + res.status + "：" + body.slice(0, 300));
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) throw new Error("LLM 返回空内容（finish_reason=" + (json?.choices?.[0]?.finish_reason ?? "?") + "）");
  return text;
}

/* ---------------- 主流程 ---------------- */

const { rows: events } = readJsonl(files.events);
const recent = events.slice(-LIMIT);
if (!recent.length) {
  console.log("没有事件可抽取（events.jsonl 为空）。先让对话跑几轮。");
  process.exit(0);
}

// Phase1：用最近事件拼一个查询，取已有记忆 top-K 作为「已有记忆」参照
const query = recent.map((e) => String(e.text ?? "")).join(" ").slice(-2000);
const existing = query.trim() ? (recall(store, query, { limit: TOPK, config }).hits ?? []) : [];

const prompt = buildPrompt(recent, existing);
const raw = await callLLM(prompt);

let parsed;
try {
  parsed = JSON.parse(stripFence(raw));
} catch (e) {
  // 失败要抛：返回空数组会让调用方以为「确实没有值得记的」，而真相是抽取失败
  console.error("✗ LLM 输出不是合法 JSON：" + String(e?.message ?? e));
  console.error("原文前 400 字：" + String(raw).slice(0, 400));
  process.exit(1);
}

const items = Array.isArray(parsed?.memory) ? parsed.memory : [];
console.log("事件 " + recent.length + " 条 → 已有记忆参照 " + existing.length + " 条 → 抽出 " + items.length + " 条");

if (!items.length) {
  console.log("（没有值得新增的条目）");
  process.exit(0);
}

let created = 0;
let merged = 0;
let linked = 0;
for (const it of items) {
  const text = String(it?.text ?? "").trim();
  if (text.length < 6) continue;
  const attributed = String(it?.attributed_to ?? "user").toLowerCase() === "assistant" ? "assistant" : "user";
  const kind = normalizeKind(it?.kind ?? "fact");
  if (DRY) {
    console.log("  [dry] " + kind + " / " + attributed + " / " + text.slice(0, 80));
    continue;
  }
  // trust：用户原话=stated；助手结论=inferred（没证据就不是事实，这条边界不许松）
  const trust = attributed === "user" ? "stated" : "inferred";
  const saved = store.save({
    text,
    kind,
    trust,
    scope: SCOPE,
    layer: "L1",
    tags: ["llm-extract"],
    source: { kind: "llm-extract", model: MODEL, attributed_to: attributed },
  });
  if (saved.created) created += 1; else merged += 1;

  // 建边：linked 是序号，换成真实 id（这就是「UUID→整数」的反向映射）
  const links = Array.isArray(it?.linked) ? it.linked : [];
  for (const idx of links) {
    const n = Number(idx);
    if (!Number.isInteger(n) || n < 1 || n > existing.length) continue;
    const target = existing[n - 1];
    if (!target || target.id === saved.memory.id) continue;
    try {
      store.link(saved.memory.id, target.id, "related", 0.6);
      linked += 1;
    } catch { /* 重复边或非法关系，跳过 */ }
  }
}

if (!DRY) {
  recordAudit(dataDir, {
    action: "save",
    actor: "llm-extract",
    target: "batch",
    detail: { events: recent.length, existing: existing.length, extracted: items.length, created, merged, linked, model: MODEL },
  });
}

console.log("新增 " + created + " / 合并 " + merged + " / 建边 " + linked + (DRY ? "（dry-run，未写库）" : ""));