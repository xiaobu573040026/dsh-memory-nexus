/**
 * 历史折叠「真折叠」载荷构造（v1.5.0，2026-12-16）。
 *
 * v1.4.0 的只读预演证明 surface.nodes 可枚举、tool/result 能按体积排序；
 * 本模块把它们变成一条可 append 的 surface replace 事件 —— 模型可见的 surface
 * 从此就是折叠后的内容（不是每次 pre-step 临时改 messages）。
 *
 * 宿主 dsh-session/src/surface.ts 的 assertToolResultRewrite 约束：
 *   ① tool/result 的 replace 只能单点（shadowedSeqs.length === 1）→ startSeq === endSeq
 *   ② 被替换节点必须是 surface 上的 tool/result
 *   ③ 除 message.content 外，data 其余字段必须逐字段 deep-equal（改别的会 throw）
 *   ④ sourceEventSeqs 必须覆盖被替换区间的每个 surface node（这里就是那一个 seq）
 *
 * 本模块是纯函数：不读配置、不碰文件、不调 session。
 * 输入事件 + keepChars，输出「可 append 的 {data, surfaceOpts}」或 {ok:false, reason}。
 */

import fs from "node:fs";
import path from "node:path";
import { pickFoldCandidates } from "./fold-plan.js";

/** 折叠摘要的可见标记（想 grep 出来时用这个前缀）。 */
export const FOLD_MARK = "[[NXFOLD";

/** 错误/失败特征（保守：只认强信号，常规日志里的 error 单词不误伤）。 */
const ERROR_SIGNAL = [
  /^\s*(?:Error|TypeError|ReferenceError|SyntaxError|RangeError|Traceback|Exception)\b/m,
  /\bexit code [1-9]\d*\b/i,
  /\bcommand (?:failed|not found)\b/i,
  /\b(?:FAILED|FAILURE)\b/,
];

/**
 * 从 tool/result 事件里取出可读文本。
 * content 可能是 string，也可能是 block 数组（[{type:'text', text}]）。
 * @returns {string|null} null = 内容类型不认识（不折，别猜）
 */
export function toolContentText(event) {
  const message = event && event.data && event.data.message;
  if (!message || typeof message !== "object") return null;
  const content = message.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  const parts = [];
  for (const block of content) {
    if (typeof block === "string") { parts.push(block); continue; }
    if (block && typeof block === "object" && typeof block.text === "string") { parts.push(block.text); continue; }
    try { parts.push(JSON.stringify(block)); } catch { parts.push("[block]"); }
  }
  return parts.join("\n");
}

/**
 * 构造一条 surface replace 的 tool/result 载荷。
 * @param {any} event 原始 tool/result 事件（必须带 seq）
 * @param {{keepChars?: number, minChars?: number}} [opts]
 * @returns {{ok:false, reason:string, chars?:number}|{ok:true, type:"tool/result", data:any, surfaceOpts:any, seq:number, chars:number, newChars:number}}
 */
export function foldToolResultEvent(event, opts = {}) {
  if (!event || event.type !== "tool/result") return { ok: false, reason: "not-tool-result" };
  const seq = Number(event.seq);
  if (!Number.isSafeInteger(seq) || seq < 0) return { ok: false, reason: "no-seq" };
  const message = event.data && event.data.message;
  if (!message || typeof message !== "object") return { ok: false, reason: "no-message" };
  const text = toolContentText(event);
  if (text == null) return { ok: false, reason: "unsupported-content" };
  /*
   * v1.22.0（压缩失败模式保护）：
   *   ① 已折叠摘要（以 FOLD_MARK 开头）不得再折 —— 否则会产生「摘要的摘要」compaction cascade；
   *   ② 错误/失败特征的工具输出默认不折 —— 折叠会丢诊断信息（错误行常在尾部，只看开头必丢）。
   */
  if (text.startsWith(FOLD_MARK)) return { ok: false, reason: "already-folded" };
  if (message.isError === true || message.is_error === true) return { ok: false, reason: "error-output" };
  if (ERROR_SIGNAL.some(function (re) { return re.test(text.length > 2000 ? text.slice(0, 2000) : text); })) {
    return { ok: false, reason: "error-output" };
  }
  const keepChars = Math.max(0, Math.trunc(Number(opts.keepChars == null ? 260 : opts.keepChars)));
  const minChars = Math.max(keepChars + 80, Math.trunc(Number(opts.minChars == null ? 800 : opts.minChars)));
  if (text.length < minChars) return { ok: false, reason: "too-small", chars: text.length };
  const kept = Math.min(keepChars, text.length);
  const summary = FOLD_MARK + " 折叠 " + text.length + " → " + kept + " 字符] 原文在会话日志 seq=" + seq + "（可随时读取）。\n" + text.slice(0, kept);
  /* 2026-12-17（v1.58.0）：折叠收益判据（fold gain gate，S7/S8「compaction 何时划算」）。
     节省要比摘要开销大才划算；savedChars < minSaving（默认 200）则不折（low-gain）。
     防止 keepChars 配得大时「折了等于白折」（摘要几乎和原文一样长、还丢细节 + 写 archive）。 */
  const savedChars = text.length - summary.length;
  const minSaving = Number.isFinite(Number(opts.minSaving)) ? Math.max(0, Math.trunc(Number(opts.minSaving))) : 200;
  if (savedChars < minSaving) return { ok: false, reason: "low-gain", chars: text.length, newChars: summary.length, saved: savedChars };
  /* content 保持原类型：string 仍是 string，block 数组换成单个 text 块。 */
  const newContent = Array.isArray(message.content) ? [{ type: "text", text: summary }] : summary;
  /* 只改 message.content：先 JSON 深拷贝原始 data，保证其余字段逐字段相等（宿主会 deep-equal 校验）。 */
  const data = JSON.parse(JSON.stringify(event.data));
  data.message.content = newContent;
  return {
    ok: true,
    type: "tool/result",
    data: data,
    surfaceOpts: { surfaceOp: { op: "replace", startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] },
    seq: seq,
    chars: text.length,
    newChars: summary.length,
    /* v1.7.0：原文带上 —— 调用方折叠前用它写 fold-archive/<archiveId>.json。 */
    text: text,
  };
}

/**
 * 从 events + surface.nodes 里规划这一批要折的条目（不写任何东西）。
 * @param {readonly any[]} events session.snapshotEvents()
 * @param {readonly number[]} surfaceNodes session.surface.nodes
 * @param {{limit?: number, keepChars?: number, minChars?: number, minSaving?: number}} [opts]
 * @returns {Array<{ok:true, ...}>}
 */
export function planSurfaceFolds(events, surfaceNodes, opts = {}) {
  const limit = Math.max(0, Math.trunc(Number(opts.limit == null ? 4 : opts.limit)));
  if (limit === 0) return [];
  const bySeq = new Map();
  for (const e of Array.from(events || [])) {
    if (e && typeof e.seq === "number") bySeq.set(e.seq, e);
  }
  const candidates = pickFoldCandidates(events, surfaceNodes, Math.max(limit * 4, 12));
  const out = [];
  for (const c of candidates) {
    if (out.length >= limit) break;
    const built = foldToolResultEvent(bySeq.get(c.seq), opts);
    if (built.ok) out.push(built);
  }
  return out;
}

/**
 * 水位触发判定（v1.6.0，2026-12-16）。
 *
 * v1.5.0 的 applySurfaceFoldOnStep 只要开关打开就每步都折 —— 太急：
 * 水位还低的时候折叠没有收益（省不了多少，还丢细节）。本函数把 autoFold 的
 * atLevel 语义搬过来：warn 档 → level 为 warn/critical 才折；critical 档 → 只有 critical。
 * 硬阈值（hardRatio）优先且不看档位。没配窗口（没有 budget）时视为「无法判断」→
 * 按用户开关意图直接放行（开关 = 用户明确要折）。
 *
 * @param {{enabled?: boolean, atLevel?: string, level?: string|null, used?: number, windowTokens?: number, hardRatio?: number}} o
 * @returns {{armed: boolean, why: string}}
 */
export function surfaceFoldArmed(o) {
  const opt = o || {};
  if (opt.enabled !== true) return { armed: false, why: "disabled" };
  const win = Number(opt.windowTokens) || 0;
  const used = Number(opt.used) || 0;
  const hardRatio = Number(opt.hardRatio) || 0;
  if (win > 0 && hardRatio > 0 && used >= win * hardRatio) return { armed: true, why: "hard" };
  if (!win || !opt.level) return { armed: true, why: "no-budget" };
  if (opt.atLevel === "critical") {
    return opt.level === "critical" ? { armed: true, why: "critical" } : { armed: false, why: "below-critical" };
  }
  return (opt.level === "warn" || opt.level === "critical")
    ? { armed: true, why: "warn" }
    : { armed: false, why: "below-warn" };
}

/**
 * 构造「取消折叠」的载荷（v1.7.0，2026-12-16）。
 *
 * 折叠后的 surface 节点是新的 tool/result（content=摘要）。要恢复原文，再 append 一条
 * 同 seq 的 replace —— 目标必须是当前 surface 上的这个折叠节点，且除 message.content
 * 之外仍要 deep-equal（宿主同一条 assertToolResultRewrite 约束）。
 * 原文来自 fold-archive/<archiveId>.json（v1.7.0 落盘的完整存档）。
 *
 * @param {any} foldedEvent 当前 surface 上的折叠后 tool/result 事件（必须带 seq）
 * @param {string} originalText 存档里的完整原文
 * @returns {{ok:false, reason:string}|{ok:true, type:"tool/result", data:any, surfaceOpts:any, seq:number, chars:number}}
 */
export function restoreFoldEvent(foldedEvent, originalText) {
  if (!foldedEvent || foldedEvent.type !== "tool/result") return { ok: false, reason: "not-tool-result" };
  const seq = Number(foldedEvent.seq);
  if (!Number.isSafeInteger(seq) || seq < 0) return { ok: false, reason: "no-seq" };
  if (typeof originalText !== "string" || originalText.length === 0) return { ok: false, reason: "no-original" };
  const message = foldedEvent.data && foldedEvent.data.message;
  if (!message || typeof message !== "object") return { ok: false, reason: "no-message" };
  const newContent = Array.isArray(message.content) ? [{ type: "text", text: originalText }] : originalText;
  const data = JSON.parse(JSON.stringify(foldedEvent.data));
  data.message.content = newContent;
  return {
    ok: true,
    type: "tool/result",
    data: data,
    surfaceOpts: { surfaceOp: { op: "replace", startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] },
    seq: seq,
    chars: originalText.length,
  };
}

/**
 * 清理 fold-archive 目录里过旧 / 过多的原文存档（v1.26.0）。
 *
 * 为什么需要：v1.7.0 起每次折叠都写一份完整原文到 fold-archive/<archiveId>.json，
 * 只写不删、无上限 —— 会话越长目录越大。这里给一个有界的清理：
 *   · 默认最多 200 个文件、默认保留 30 天（都可传参覆盖）；
 *   · keepIds 里的存档永不删（正在使用 / 面板刚登记的恢复目标）；
 *   · 一切异常 fail-open（清理失败不该影响折叠主流程）。
 * @returns {{deleted:number, kept:number, errors:number}}
 */
export function pruneFoldArchives(archiveDir, opts = {}) {
  const out = { deleted: 0, kept: 0, errors: 0 };
  let files;
  try { files = fs.readdirSync(archiveDir).filter((n) => n.endsWith(".json")); }
  catch { return out; }
  const maxFiles = Math.max(1, Math.trunc(Number(opts.maxFiles ?? 200)) || 200);
  const maxAgeMs = Math.max(0, Number(opts.maxAgeMs ?? 30 * 86400000));
  const keep = new Set(Array.isArray(opts.keepIds) ? opts.keepIds.map(String) : []);
  const now = Date.now();
  const rows = [];
  for (const name of files) {
    const id = name.replace(/\.json$/, "");
    const full = path.join(archiveDir, name);
    let mtime = 0;
    try { mtime = fs.statSync(full).mtimeMs; } catch { out.errors += 1; continue; }
    rows.push({ id: id, name: name, full: full, mtime: mtime, age: now - mtime });
  }
  /* 先按年龄淘汰（maxAgeMs），再按数量淘汰最旧的；keepIds 一律跳过。 */
  const doomed = new Set();
  for (const r of rows) {
    if (keep.has(r.id)) continue;
    if (maxAgeMs > 0 && r.age > maxAgeMs) doomed.add(r.id);
  }
  /* 数量淘汰：keepIds 占总数名额但永不被删；从非保护池按最旧优先补足删除数。 */
  const survivors = rows.filter((r) => !doomed.has(r.id));
  const need = Math.max(0, survivors.length - maxFiles);
  const candidates = survivors.filter((r) => !keep.has(r.id)).sort((a, b) => a.mtime - b.mtime);
  for (let i = 0; i < need && i < candidates.length; i += 1) doomed.add(candidates[i].id);
  for (const r of rows) {
    if (!doomed.has(r.id)) { out.kept += 1; continue; }
    try { fs.unlinkSync(r.full); out.deleted += 1; } catch { out.errors += 1; }
  }
  return out;
}

/**
 * 折叠门控（v1.30.0）：子插件 contextObserve 关闭时一律不折。
 * 之前 applySurfaceFoldOnStep 只看 config.context.surfaceFold.enabled，
 * 不看子插件总开关 —— 关掉上下文观测后 surface 折叠仍在跑（模块隔离泄漏）。
 * 纯函数只收两个布尔：装配层负责从 config 取值，避免 core 层跨读别人的
 * config 子树（check-config-namespaces 纪律）。
 * @param {boolean} onCtxEnabled  contextObserve 子插件是否开启
 * @param {boolean} foldCfgEnabled  config.context.surfaceFold.enabled
 */
export function surfaceFoldEnabled(onCtxEnabled, foldCfgEnabled) {
  return !!(onCtxEnabled && foldCfgEnabled);
}
