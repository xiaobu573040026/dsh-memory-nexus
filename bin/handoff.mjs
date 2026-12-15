#!/usr/bin/env node
/**
 * 批量会话交接：把每个老会话压成一份可注入的交接摘要，存进全局记忆库。
 *
 * 为什么需要它（2026-12-12 的实际困境）：
 *   之前那一批会话受旧插件影响，上下文已经撞坏（5 个主会话出现过 prompt_too_long），
 *   在它们里面继续对话等于在一个坏掉的窗口上开工。但直接丢掉又不行 ——
 *   里面有几十轮决策与实测数据。
 *
 * 所以做法是：**把「历史」从「会话」里剥出来**。
 *   · 每个老会话 → 一份 handoff 摘要（规则式，零 LLM 成本）
 *   · 摘要写进全局记忆库，pinned + tags=[handoff, session:<id>]
 *   · 之后在任何新会话里，pinned 注入会自动带上它
 *
 * 这就是「继承但不带上下文」—— 新会话只有摘要（几百 token），没有那几十万 token 的历史。
 *
 * 摘要为什么用规则而不是 LLM：
 *   62 个主会话 × 一次 LLM 摘要 = 62 次调用、十几分钟、还要花钱。
 *   而规则式能拿到的东西已经够用：用户问过什么、每轮结论的开头、用过哪些工具、
 *   哪一轮出现过报错。需要更深的细节时，原文还在磁盘上（toolbox_history 能查）。
 *
 * 用法：
 *   node bin/handoff.mjs --list              # 只看有哪些会话
 *   node bin/handoff.mjs --all --dry-run     # 预览不写库
 *   node bin/handoff.mjs --all               # 全部生成并写库
 *   node bin/handoff.mjs --session <id>      # 只做一个
 *   node bin/handoff.mjs --ptl-only          # 只做出现过 prompt_too_long 的
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { MemoryStore } from "../lib/core/memory.js";
import { normalizeConfig, resolveDataDir } from "../lib/core/config.js";
import { recordAudit } from "../lib/core/audit.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const has = (k) => argv.includes("--" + k);
const val = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };

/* --help 早退（2026-12-13 加）：原来不认 --help，只打一行用法后 exit 1。 */
if (argv.includes("--help") || argv.includes("-h")) {
  console.log([
    "DSH 插件工具箱 · 会话交接",
    "",
    "用法：",
    "  node bin/handoff.mjs --list                 列出可交接的会话",
    "  node bin/handoff.mjs --all                  全部生成交接",
    "  node bin/handoff.mjs --session <id>         指定会话",
    "  node bin/handoff.mjs --ptl-only             只处理撞过 prompt_too_long 的",
    "",
    "可加 --dry-run 只打印不写库。",
  ].join("\n"));
  process.exit(0);
}

const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const ROOT = path.join(process.env.USERPROFILE || process.env.HOME || "", ".dsh", "sessions");

function readAll(f) {
  const buf = fs.readFileSync(f);
  const offs = [];
  for (let i = 0; i + 4 <= buf.length; i += 1) {
    if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) offs.push(i);
  }
  let text = "";
  for (let k = 0; k < offs.length; k += 1) {
    const s = offs[k];
    const e = k + 1 < offs.length ? offs[k + 1] : buf.length;
    try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { /* 坏帧跳过 */ }
  }
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try { const r = JSON.parse(line); if (r && r.type) rows.push(r); } catch { /* 坏行跳过 */ }
  }
  return rows;
}

function msgText(m) {
  const c = m?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).join("\n");
  return "";
}

function oneLine(s, n) {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
}

/** 把一个会话压成交接摘要（规则式）。 */
/**
 * 子代理判据（2026-12-12 修）：只看 subagent/descriptor 会漏掉一批。
 * 实测 survey-repomap 那条会话没有 descriptor 事件，身份写在
 * user/message 的 runtime-context.sections 里的 subagent:identity。
 * 而且它的 prompt 标的是 kind="user" —— 靠 source.kind 区分不出来。
 */
function looksSubagent(rows) {
  if (rows.some((r) => r.type === "subagent/descriptor")) return true;
  for (const r of rows) {
    if (r.type !== "user/message") continue;
    const src = r.data && typeof r.data.source === "object" ? r.data.source : null;
    if (!src || String(src.kind ?? "") !== "runtime-context") continue;
    const secs = Array.isArray(src.sections) ? src.sections : [];
    /*
     * 两条判据，缺一不可（2026-12-12 实测两次踩坑后的结论）：
     *
     * ① **不能只看 section 名**：主会话也有 subagent:identity ——
     *    实测主会话的 sections 是
     *      working-directory, sandbox, approval, subagent:identity, harness:source, app:web-surface
     *    和子代理的前几项一模一样。用 startsWith("subagent:") 判会把所有主会话都误杀
     *    （实测：改成那个判据后 106 个会话全被判成子代理，生成 0 份交接）。
     *
     * ② **看子代理独有的三项**：子代理的 sections 里额外有
     *      tool:subagent:depth / tool:subagent_fork:depth / subagent:delegation
     *    这三项主会话没有 —— 因为只有被委派的一方才有委派深度限制。
     *
     * ③ 兜底看 identity 的正文：子代理写的是
     *      "You are a subagent delegated by agent \"lead\". Your name is \"survey-repomap\"."
     *    主会话写的是 root agent。
     */
    if (secs.some((s) => String(s && s.name ? s.name : "") === "subagent:delegation")) return true;
    if (secs.some((s) => String(s && s.name ? s.name : "") === "tool:subagent:depth")) return true;
    const ident = secs.find((s) => String(s && s.name ? s.name : "") === "subagent:identity");
    const identText = String(ident && ident.text ? ident.text : "");
    if (/subagent delegated by agent/i.test(identText)) return true;
  }
  return false;
}

function buildHandoff(sessionId, file, rows) {
  const isSub = looksSubagent(rows);
  if (isSub) return null; // 子代理会话不交接

  let title = null;
  let firstTime = 0;
  let lastTime = 0;
  let lastTotal = 0;
  let hasPTL = false;
  const turns = [];
  const toolCount = new Map();
  let cur = null;

  for (const r of rows) {
    const d = r.data ?? {};
    const t = Number(r.time) || 0;
    if (t) { if (!firstTime) firstTime = t; lastTime = t; }
    if (r.type === "session/title" && d.title) title = String(d.title);
    if (r.type === "user/message") {
      const kind = d.source && typeof d.source === "object" ? String(d.source.kind ?? "") : "";
      if (kind && kind !== "user") continue;
      cur = { user: msgText(d), assistant: "", tools: [], errs: [] };
      turns.push(cur);
    } else if (r.type === "assistant/message") {
      if (!cur) { cur = { user: "", assistant: "", tools: [], errs: [] }; turns.push(cur); }
      const txt = msgText(d.message);
      if (txt) cur.assistant += (cur.assistant ? "\n" : "") + txt;
      const u = d.usage ?? {};
      if (Number.isFinite(u.totalTokens) && u.totalTokens > 0) lastTotal = u.totalTokens;
    } else if (r.type === "tool/call") {
      const name = String(d.name ?? "?");
      toolCount.set(name, (toolCount.get(name) ?? 0) + 1);
      if (cur) cur.tools.push(name);
    }
    /*
     * hasPTL 只看真正的失败事件，不做字符串扫描。
     *
     * 为什么改（2026-12-12 实测）：原来用 JSON.stringify(d) 再正则匹配
     * prompt_too_long / context_length_exceeded，结果连「工具输出里提到了这个词」
     * 都算命中 —— 于是 15 份交接全被判成「撞坏过」，全部置顶。
     * 而 composeInjection 的 alwaysPinned 有 maxItems=6 上限，
     * 15 份全置顶等于只有 6 份能注入，最该被继承的反而可能被挤掉。
     *
     * 真正能证明「这个会话的上下文撞坏过」的只有两处：
     *   ① compaction/end 带 error（压缩失败）
     *   ② assistant/attempt 里 finish.reason.kind === "error" 且 message 含 prompt too long
     */
    if (r.type === "compaction/end" && d.error) {
      hasPTL = true;
      cur?.errs.push("compaction 失败：" + oneLine(d.error, 120));
    }
    if (r.type === "assistant/attempt") {
      const reason = d.stream && Array.isArray(d.stream)
        ? d.stream.find((x) => x && x.type === "chunk" && x.chunk && x.chunk.type === "finish")
        : null;
      const failure = reason && reason.chunk && reason.chunk.reason && reason.chunk.reason.failure;
      if (failure && /prompt is too long|prompt_too_long|context_length_exceeded/i.test(String(failure.message ?? ""))) {
        hasPTL = true;
      }
    }
  }

  if (!turns.length) return null;

  const fmt = (ms) => ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "?";
  const lines = [];
  lines.push("【会话交接 " + sessionId.slice(0, 20) + "】" + (title ? oneLine(title, 60) : ""));
  lines.push("时间 " + fmt(firstTime) + " ~ " + fmt(lastTime) + " · " + turns.length + " 轮 · 末次真实 token " + lastTotal + (hasPTL ? " · 曾出现 prompt_too_long" : ""));
  lines.push("");
  lines.push("## 用户逐轮要求");
  turns.slice(-30).forEach((t, i) => {
    const n = turns.length <= 30 ? i + 1 : turns.length - 30 + i + 1;
    if (t.user) lines.push("T" + n + " " + oneLine(t.user, 180));
  });
  lines.push("");
  lines.push("## 每轮结论的开头（细节见 toolbox_history）");
  turns.slice(-15).forEach((t, i) => {
    const n = turns.length <= 15 ? i + 1 : turns.length - 15 + i + 1;
    if (t.assistant) lines.push("T" + n + " " + oneLine(t.assistant, 220));
  });
  const topTools = [...toolCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (topTools.length) {
    lines.push("");
    lines.push("## 用过的工具");
    lines.push(topTools.map(([n, c]) => n + "×" + c).join("  "));
  }
  const errs = turns.flatMap((t) => t.errs).slice(-3);
  if (errs.length) {
    lines.push("");
    lines.push("## 出过的问题");
    for (const e of errs) lines.push("- " + e);
  }
  lines.push("");
  lines.push("（要继续这个会话：新开一个会话，说「继承 " + sessionId.slice(0, 20) + "」，" +
    "或用 toolbox_history action=turn 逐轮取原文。）");

  return {
    sessionId,
    title,
    turns: turns.length,
    lastTotal,
    hasPTL,
    text: lines.join("\n"),
    chars: lines.join("\n").length,
  };
}

/* ---------------- 主流程 ---------------- */

const cands = [];
for (const wsName of fs.readdirSync(ROOT)) {
  const ws = path.join(ROOT, wsName);
  try { if (!fs.statSync(ws).isDirectory()) continue; } catch { continue; }
  for (const d of fs.readdirSync(ws)) {
    const f = path.join(ws, d, "session.v4.jsonl.zstd");
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (st.size < 3000) continue;
    cands.push({ workspace: wsName, session: d, file: f, kb: Math.round(st.size / 1024), mtime: st.mtimeMs });
  }
}
cands.sort((a, b) => b.mtime - a.mtime);

if (has("list")) {
  console.log("会话共 " + cands.length + " 个（>3KB）：");
  for (const c of cands.slice(0, 40)) {
    console.log("  " + new Date(c.mtime).toISOString().slice(5, 16).replace("T", " ") + "  " +
      c.session.slice(0, 34).padEnd(34) + String(c.kb).padStart(6) + " KB");
  }
  process.exit(0);
}

const only = val("session");
const doAll = has("all");
const ptlOnly = has("ptl-only");
const DRY = has("dry-run");
if (!only && !doAll && !ptlOnly) {
  console.error("用法：--list / --all / --session <id> / --ptl-only，可加 --dry-run");
  process.exit(1);
}

const config = normalizeConfig({});
const dataDir = resolveDataDir(config, PKG_ROOT);
const store = new MemoryStore(dataDir);

let made = 0;
let skipped = 0;
let bytes = 0;
const results = [];

for (const c of cands) {
  if (only && !c.session.includes(only)) continue;
  let rows;
  try { rows = readAll(c.file); } catch { skipped += 1; continue; }
  const h = buildHandoff(c.session, c.file, rows);
  if (!h) { skipped += 1; continue; }
  if (ptlOnly && !h.hasPTL) { skipped += 1; continue; }
  results.push(h);
  if (DRY) continue;

  const tag = "handoff:" + c.session.slice(0, 20);
  const existing = store.live().find((m) => Array.isArray(m.tags) && m.tags.some((t) => String(t).toLowerCase() === tag.toLowerCase()));
  if (existing) {
    if (String(existing.text ?? "") === h.text) {
      // 内容没变，但 pinned 可能要从 true 改回 false（PTL 判据修过之后）
      if (existing.pinned !== (h.hasPTL === true)) {
        store.update(existing.id, { pinned: h.hasPTL === true });
      } else {
        skipped += 1;
        continue;
      }
    } else {
      // 注意 pinned 要跟着 hasPTL 走，不能硬编码 true ——
      // 否则 15 份全置顶，而 composeInjection 只取前 6 条，会把该继承的挤掉。
      store.update(existing.id, { text: h.text, pinned: h.hasPTL === true });
    }
  } else {
    /*
     * 只把「出现过 prompt_too_long」的会话设为 pinned。
     *
     * 为什么不能全 pinned：composeInjection 的 alwaysPinned 有 maxItems=6 上限，
     * 62 份交接全置顶 = 只有 6 份能被注入，而取哪 6 份取决于 rank()，
     * 结果就是「最该被继承的那几个恰好被挤掉」。
     * 撞坏过的会话优先级最高（它们的原窗口已经不可用），其余的靠 recall 检索即可。
     */
    store.save({
      text: h.text,
      title: "会话交接 " + c.session.slice(0, 12),
      kind: "note",
      trust: "stated",
      scope: "global",
      layer: "L2",
      tags: [tag, "handoff"],
      pinned: h.hasPTL === true,
      source: { kind: "handoff", sessionId: c.session, turns: h.turns, hasPTL: h.hasPTL },
    });
  }
  made += 1;
  bytes += h.chars;
}

if (DRY) {
  console.log("dry-run：可生成 " + results.length + " 份交接");
  for (const r of results.slice(0, 8)) {
    console.log("\n--- " + r.sessionId.slice(0, 30) + " | " + r.turns + " 轮 | " + r.chars + " 字 | PTL=" + r.hasPTL);
    console.log(r.text.split("\n").slice(0, 8).join("\n"));
  }
  process.exit(0);
}

recordAudit(dataDir, { action: "save", actor: "handoff", target: "batch", detail: { made, skipped, chars: bytes } });
const pinnedCount = results.filter((r) => r.hasPTL).length;
console.log("生成 " + made + " 份交接 / 跳过 " + skipped + " / 共 " + bytes + " 字");
console.log("其中置顶 " + pinnedCount + " 份（只有出现过 prompt_too_long 的才置顶，避免挤掉注入配额）");
console.log("库内共 " + store.live().length + " 条记忆");