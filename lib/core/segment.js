/**
 * 连贯段检索：在一串轮次里找「最相关的一段连续区间」，而不是零散地取 top-k 单轮。
 *
 * 依据（2026-12-13）：《D-ACR: Dialogue-Aware Context Retrieval for Long-Term Conversational
 * Memory》(arXiv 2612.01976, EACL 2027 Findings)
 *
 *   核心观察：对话历史是**连贯的序列**，一句话的意思依赖它的上下文。
 *   而现有方法（分段 / 摘要 / 混合记忆）都是**离线**构造检索单元，
 *   因此**无法适应当前 query 表达的信息需求** —— 切分粒度在查询前就定死了。
 *
 *   它的解法：查询时**动态**识别相关段，用 **Kadane 最大子数组算法**的改编（KadaneDial）。
 *   实测（4 个会话记忆 benchmark × 4 个 backbone LLM）：
 *     命中率与召回都最高，**且检索的轮数更少**，性能对 backbone 不敏感。
 *
 * 我们的缺口：toolbox_history 是「按单轮取」（action=turn turn=12），
 *   要回答「那段关于部署的讨论」得自己拼好几轮，模型拿到的可能是断章。
 *
 * 实现要点（Kadane 的改编）：
 *   ① 给每一轮算一个「与 query 的相关性分」（用 BM25/token 重叠，纯本地）
 *   ② 用 Kadane 找「净收益最大」的连续区间：sum(rel) - penalty × 长度
 *   ③ 长度惩罚是必须的：没有它，算法会倾向于吞下整段历史（因为总分总是非负累加）
 *   ④ 段首尾各外扩 1 轮：D-ACR 强调「意思依赖上下文」，边界轮往往是铺垫句
 */

import { tokenize } from "./text.js";

/** 单轮与 query 的相关性（0~1，token 重叠的 IDF 近似 —— 不引 IDF 表，保持零依赖）。 */
function relevance(queryTokens, turnText) {
  const q = queryTokens;
  const t = new Set(tokenize(String(turnText ?? "")));
  if (!q.size || !t.size) return 0;
  let hit = 0;
  for (const tok of q) if (t.has(tok)) hit += 1;
  return hit / q.size;
}

/**
 * Kadane 变体：在 scores 上找「sum - penalty×len」最大的连续区间。
 * @param {number[]} scores 每轮的相关性分
 * @param {{penalty?:number, minLen?:number, maxLen?:number}} opts
 * @returns {{start:number, end:number, score:number, len:number}|null} 闭区间下标
 */
export function bestSegment(scores, { penalty = 0.25, minLen = 1, maxLen = 20 } = {}) {
  const s = Array.isArray(scores) ? scores : [];
  const n = s.length;
  if (!n) return null;
  const pen = Math.max(0, Number(penalty) || 0);
  const cap = Math.max(1, Math.trunc(Number(maxLen) || 20));

  /*
   * 关键：比较用**净收益**（curNet），不是还原后的原始和。
   *
   * 第一版写错了这一点：curSum 里减了 pen，但记录 best 时又加回 pen*len 还原成原始和去比较，
   * 于是惩罚在关键时刻完全失效 —— 实测 [0.9,0,0,0,0,0,0.8,0] 被吞成 [0,7]（应该只选 [0,0]）。
   * 惩罚要起作用，就必须贯穿到比较那一步。
   */
  let bestNet = -Infinity;
  let bestStart = 0;
  let bestEnd = -1;
  let curNet = 0;
  let curStart = 0;

  for (let i = 0; i < n; i += 1) {
    curNet += (Number(s[i]) || 0) - pen;
    // 超过长度上限：强制把左端收到 i-cap+1 再重算（n 很小，重算成本可忽略）
    if (i - curStart + 1 > cap) {
      curStart = i - cap + 1;
      curNet = 0;
      for (let k = curStart; k <= i; k += 1) curNet += (Number(s[k]) || 0) - pen;
    }
    if (curNet > bestNet) {
      bestNet = curNet;
      bestStart = curStart;
      bestEnd = i;
    }
    // 净收益转负就从下一轮重新开始（Kadane 的核心）
    if (curNet < 0) {
      curStart = i + 1;
      curNet = 0;
    }
  }

  if (bestEnd < 0 || bestNet <= 0) return null;
  const len = bestEnd - bestStart + 1;
  if (len < Math.max(1, Math.trunc(Number(minLen) || 1))) return null;

  // 返回原始和（给调用方看），净收益与长度也一并带上（便于解释）
  let rawSum = 0;
  for (let k = bestStart; k <= bestEnd; k += 1) rawSum += Number(s[k]) || 0;
  return {
    start: bestStart,
    end: bestEnd,
    score: Number(rawSum.toFixed(3)),
    net: Number(bestNet.toFixed(3)),
    len,
  };
}
/**
 * 在轮次数组上做连贯段检索。
 * @param {Array<{turn:number, fullUser?:string, fullAssistant?:string, userPreview?:string}>} turns
 * @param {string} query
 * @param {{penalty?:number, maxLen?:number, expand?:boolean}} opts
 * @returns {{start:number, end:number, from:number, to:number, turns:Array, score:number}|null}
 */
export function segmentSearch(turns, query, { penalty = 0.25, maxLen = 20, expand = false } = {}) {
  const list = Array.isArray(turns) ? turns : [];
  if (!list.length) return null;
  const qTokens = new Set(tokenize(String(query ?? "")));
  if (!qTokens.size) return null;

  const scores = list.map((t) => {
    // 用户消息权重高于助手消息：用户说的是「要什么」，助手说的是「怎么做的」
    const u = relevance(qTokens, String(t.fullUser ?? t.userPreview ?? ""));
    const a = relevance(qTokens, String(t.fullAssistant ?? ""));
    return u * 0.7 + a * 0.3;
  });

  const seg = bestSegment(scores, { penalty, maxLen });
  if (!seg) return null;

  // 段首尾各外扩一轮：D-ACR 强调「意思依赖上下文」，边界轮往往是铺垫句
  let lo = seg.start;
  let hi = seg.end;
  if (expand) {
    lo = Math.max(0, lo - 1);
    hi = Math.min(list.length - 1, hi + 1);
  }
  const picked = list.slice(lo, hi + 1);
  return {
    start: lo,
    end: hi,
    from: picked[0]?.turn ?? 0,
    to: picked[picked.length - 1]?.turn ?? 0,
    turns: picked,
    score: Number(seg.score.toFixed(3)),
  };
}