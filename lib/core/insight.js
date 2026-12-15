/**
 * 上下文洞察：把「真实的上下文占用」这件事摊开给人看。
 *
 * 为什么需要这个模块（2026-12-12 的实测铺垫）：
 *   1. DSH 界面显示「49%」时，网关的真实 prompt_tokens 只有 8~17%。口径对不上。
 *   2. 每轮固定开销 = 63698 + 337.8 × 工具数（对 1511 条请求回归得出），193 个工具 ≈ 129K。
 *   3. DSH 自己的压缩是 compaction/prune（遮蔽消息），23 次 prune 里有失败 ——
 *      压缩请求本身可能 400，于是「压缩→仍超限→再压缩」形成死循环。
 *   4. 会话完整历史在磁盘上（session.v4.jsonl.zstd），可以做成索引而不占上下文。
 *
 * 这个模块只做一件事：把上述四件事的**当前数值**读出来给人看，不做解释性包装。
 * 数字必须来自真实来源（session 日志的 usage、request/header 的 tools 数组），
 * 不允许用估算值冒充测量值 —— 这正是「49%」那个问题的来源。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { buildTurnIndex, findSessionFile } from "./session-log.js";
import { estimateTokens } from "./text.js";

const factsCache = new Map();

/**
 * 2026-12-15（audit-context P1）：同文件同 mtime+size 的读结果缓存。
 * readSessionFacts 为拿 usage/compaction 会自己读整份会话 + 全量解压（buildTurnIndex 已经读过一次，等于两次解压）；
 * 洞察页每次 HTTP 都要它 → 80MB 会话一开就卡宿主。
 */
export function readSessionFacts(sessionFile) {
  if (sessionFile?.file) {
    try {
      const st = fs.statSync(sessionFile.file);
      const key = sessionFile.file + "|" + st.mtimeMs + "|" + st.size;
      const hit = factsCache.get(key);
      if (hit) return { ...hit };
      const out = readSessionFactsInner(sessionFile);
      if (factsCache.size > 32) factsCache.clear();
      factsCache.set(key, out);
      return out;
    } catch { /* stat 失败就直读 */ }
  }
  return readSessionFactsInner(sessionFile);
}

/** 从会话日志里读真实 usage 与 compaction 统计。 */
function readSessionFactsInner(sessionFile) {
  const facts = {
    sessionId: sessionFile?.sessionId ?? null,
    file: sessionFile?.file ?? null,
    turns: 0,
    diskMB: 0,
    promptTokens: 0,
    totalTokens: 0,
    cacheReadTokens: 0,
    toolCount: null,
    maxTokens: null,
    contextWindow: null,
    compactionStart: 0,
    compactionEnd: 0,
    compactionFailed: 0,
    prunedTokens: 0,
    lastCompactionError: null,
  };
  if (!sessionFile?.file) return facts;
  try {
    const st = fs.statSync(sessionFile.file);
    facts.diskMB = Number((st.size / 1024 / 1024).toFixed(2));
  } catch { /* 文件读不到就留 0 */ }

  const idx = buildTurnIndex(sessionFile, { maxTurns: 1 });
  facts.turns = idx?.totalTurns ?? 0;

  // 直接从原始事件里再扫一遍（buildTurnIndex 只保留轮次，丢掉 compaction/header 细节）
  try {
    // 注意：这是 ESM 模块，没有 require()。zlib 在文件顶部 import。
    const buf = fs.readFileSync(sessionFile.file);
    const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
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
    for (const line of text.split("\n")) {
      if (!line.trim().startsWith("{")) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      const d = r?.data ?? {};
      if (r.type === "assistant/message") {
        const u = d.usage ?? {};
        if (Number.isFinite(u.inputTokens) && u.inputTokens > 0) facts.promptTokens = u.inputTokens;
        if (Number.isFinite(u.totalTokens)) facts.totalTokens = u.totalTokens;
        if (Number.isFinite(u.cacheReadTokens)) facts.cacheReadTokens = u.cacheReadTokens;
      } else if (r.type === "request/context") {
        if (Number.isFinite(d.contextWindow)) facts.contextWindow = d.contextWindow;
      } else if (r.type === "request/header") {
        const cfg = d.header?.config ?? {};
        if (Number.isFinite(cfg.maxTokens)) facts.maxTokens = cfg.maxTokens;
        /*
         * 取**最大**的 tools 数，不是最后一个。
         * 实测：会话里有 reason="initial" 的请求只带 1 个工具（初始探测），
         * 取最后一个会把工具数读成 1，于是「固定开销 = 63698 + 337.8×1」——
         * 把 129K 的开销显示成 64K，等于把最大的问题藏起来了。
         */
        if (Array.isArray(d.header?.tools)) {
          const n = d.header.tools.length;
          if (!Number.isFinite(facts.toolCount) || n > facts.toolCount) facts.toolCount = n;
        }
      } else if (r.type === "compaction/start") {
        facts.compactionStart += 1;
      } else if (r.type === "compaction/end") {
        facts.compactionEnd += 1;
        if (d.error) {
          facts.compactionFailed += 1;
          facts.lastCompactionError = String(d.error).slice(0, 200);
        }
      } else if (r.type === "compaction/prune") {
        if (Number.isFinite(d.shadowedTokenCount)) facts.prunedTokens += d.shadowedTokenCount;
      }
    }
  } catch { /* 扫描失败就用已拿到的部分 */ }
  return facts;
}

/**
 * 固定开销估算。
 * 公式来自对 1511 条真实请求的回归：fixed = 63698 + 337.8 × tools。
 * 只有 toolCount 未知时才用默认 193。
 */
export function estimateFixedOverhead(toolCount) {
  /*
   * 工具数低于 10 视为「读不到」，用实测值 193 兜底。
   *
   * 为什么：request/header 里的 tools 数组不是全量 —— 实测 reason="initial" 的
   * 请求只带 1 个。如果直接拿它算，固定开销会显示成 64K 而真实是 129K，
   * 等于把最大的那块开销藏起来 —— 这比不显示更糟。
   * 193 这个数来自对 1511 条真实请求的 tools_declared 统计（网关归档）。
   */
  const raw = Number.isFinite(toolCount) ? toolCount : 0;
  const n = raw >= 10 ? raw : 193;
  const guessed = raw < 10;
  return { intercept: 63698, perTool: 337.8, toolCount: n, guessed, total: Math.round(63698 + 337.8 * n) };
}

/** 汇总成给「上下文洞察」页面用的结构。 */
export function buildInsight({ sessionFile, config }) {
  const facts = readSessionFacts(sessionFile);
  const fixed = estimateFixedOverhead(facts.toolCount);
  const window = facts.contextWindow || Number(config?.context?.windowTokens ?? 0) || 0;
  const used = facts.totalTokens || facts.promptTokens || 0;

  const idx = buildTurnIndex(sessionFile, { maxTurns: 40 });
  const turns = idx?.allTurns ?? [];
  const indexChars = turns.reduce((s, t) => s + 40 + t.userPreview.length, 0);

  const rows = [];
  rows.push({ label: "真实上下文（totalTokens）", value: used, unit: "token", note: "来自会话日志的 usage，不是界面百分比" });
  rows.push({ label: "窗口", value: window, unit: "token", note: facts.contextWindow ? "来自 request/context 事件" : "来自配置" });
  rows.push({
    label: "固定开销",
    value: fixed.total,
    unit: "token",
    note: "63698 + 337.8 × " + fixed.toolCount + " 工具" + (fixed.guessed ? "（工具数读不到，用实测值 193）" : ""),
  });
  rows.push({ label: "其中工具 schema", value: Math.round(fixed.perTool * fixed.toolCount), unit: "token", note: "砍掉工具能直接省这块" });

  const usable = Math.max(0, window - fixed.total);
  return {
    facts,
    fixed,
    window,
    used,
    ratio: window > 0 ? Number((used / window).toFixed(4)) : null,
    overheadShare: window > 0 ? Number((fixed.total / window).toFixed(4)) : null,
    usableForHistory: usable,
    rows,
    history: {
      turns: turns.length,
      diskMB: facts.diskMB,
      indexTokens: estimateTokens("T00 00-00 00:00 问:" + "x".repeat(46)),
      indexTotalEstimate: Math.round(indexChars / 3.6),
    },
    compaction: {
      start: facts.compactionStart,
      end: facts.compactionEnd,
      failed: facts.compactionFailed,
      prunedTokens: facts.prunedTokens,
      lastError: facts.lastCompactionError,
      verdict: facts.compactionFailed > 0
        ? "有过失败的压缩 —— 压缩请求本身可能超限，这是「对话卡住」的常见原因"
        : facts.prunedTokens > 0 ? "压缩在工作（已遮蔽 " + facts.prunedTokens + " token）" : "还没触发过压缩",
    },
  };
}