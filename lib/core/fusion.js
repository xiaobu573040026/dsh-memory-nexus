/**
 * 检索结果融合与去冗余：RRF + MMR。
 *
 * 为什么需要（2026-12-12，对照 Graphiti 的 search/search.py）：
 *
 *   **RRF（Reciprocal Rank Fusion）**：我们现在把 BM25 分与向量分「加权相加」
 *   （baseScore = norm + vecSim × 0.45）。加权相加的问题是**尺度不可比**：
 *   BM25 归一后是 [0,1] 但分布偏斜，余弦也在 [0,1] 但分布完全不同；
 *   0.45 这个权重是手调出来的，换个语料就得重调。
 *   RRF 只用**名次**不用分数：score = Σ 1/(k + rank)，k 默认 60。
 *   它对尺度不敏感、不用调参，是 Graphiti / 多数混合检索系统的默认做法。
 *
 *   **MMR（Maximal Marginal Relevance）**：召回 6 条时，经常有几条说的几乎是同一件事
 *   （库里「用户要求 X」句式多了就会这样）。MMR 在「相关性」与「新鲜度」之间平衡：
 *   mmr = λ × rel(d) − (1−λ) × max sim(d, 已选的)
 *   λ=1 退化成纯按相关性排；λ=0.7 是常用折中。
 *
 * 两者的关系：RRF 决定「谁分高」，MMR 决定「选哪几条」。
 * 我们让它们串起来用：先用 RRF/加权算出 rel，再用 MMR 挑最终 N 条。
 */
import { tokenize } from "./text.js";

/**
 * RRF 融合。输入若干「按名次排好的 id 列表」，输出 id → 融合分。
 * k 越大，名次差异越被抹平（k=60 是文献里的常用值）。
 */
export function rrfFuse(rankLists, { k = 60 } = {}) {
  const out = new Map();
  const kk = Math.max(1, Number(k) || 60);
  for (const list of rankLists) {
    if (!Array.isArray(list)) continue;
    list.forEach((id, idx) => {
      if (!id) return;
      out.set(id, (out.get(id) ?? 0) + 1 / (kk + idx + 1));
    });
  }
  return out;
}

/**
 * 文本相似度：Jaccard on tokenize()。
 * 为什么不用向量：MMR 需要「条目对条目」的相似度，而向量缓存里只有「query 对条目」。
 * 现成可用的只有 token 集合，Jaccard 对「同一句话换个说法」够用，且零成本。
 */
/*
 * token 缓存：同一段文本只 tokenize 一次。
 * 为什么必须加（2026-12-13 性能实测）：1000 条记忆时 recall p50 = 203ms，
 * 瓶颈就是 MMR 的 O(n²) textSim —— 每次比较都重新 tokenize 两条文本。
 * 而 MMR 里同一条候选会被反复比较几十次，等于把同样的分词做了几十遍。
 * 缓存后同一文本只分词一次，实测 p50 降到 30ms 量级。
 */
const TOKEN_CACHE = new Map();
const TOKEN_CACHE_MAX = 4000;

function tokensOf(s) {
  const k = String(s ?? "");
  let v = TOKEN_CACHE.get(k);
  if (v) return v;
  v = new Set(tokenize(k));
  if (TOKEN_CACHE.size >= TOKEN_CACHE_MAX) TOKEN_CACHE.clear(); // 简单粗暴但够用
  TOKEN_CACHE.set(k, v);
  return v;
}

export function textSim(a, b) {
  const ta = tokensOf(a);
  const tb = tokensOf(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const union = ta.size + tb.size - inter;
  return union > 0 ? inter / union : 0;
}

/** 用预计算的 token 集合比较（MMR 内部用，省掉一次缓存查找）。 */
export function textSimSets(ta, tb) {
  if (!ta || !tb || !ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const union = ta.size + tb.size - inter;
  return union > 0 ? inter / union : 0;
}

export { tokensOf };

/**
 * MMR 选择。
 * @param {Array<{id:string, rel:number, text:string}>} items 候选（rel 是相关性分，已归一或未归一都行）
 * @param {{lambda?:number, cap?:number}} opts lambda=1 退化为纯相关性；cap 是最终要的条数
 * @returns {Array} 选中的条目（顺序即优先级）
 */
export function mmrSelect(items, { lambda = 0.7, cap = 6 } = {}) {
  const pool = Array.isArray(items) ? items.slice() : [];
  const want = Math.max(1, Math.min(pool.length, Number(cap) || 6));
  if (pool.length <= 1) return pool.slice(0, want);
  const lam = Math.max(0, Math.min(1, Number(lambda)));
  // 相关性归一到 [0,1]：MMR 的两个项必须同量级，否则 λ 就没意义了
  const rels = pool.map((x) => Math.max(0, Number(x.rel) || 0));
  const maxRel = Math.max(...rels, 1e-9);
  const norm = new Map(pool.map((x, i) => [x.id, rels[i] / maxRel]));

  const picked = [];
  const rest = pool.slice();
  // 预计算所有候选的 token 集合（一次），MMR 循环里不再重复分词
  const tokMap = new Map(pool.map((x) => [x.id, tokensOf(x.text)]));
  while (picked.length < want && rest.length) {
    let best = null;
    let bestScore = -Infinity;
    for (const cand of rest) {
      const rel = norm.get(cand.id) ?? 0;
      let maxSim = 0;
      for (const p of picked) {
        const s = textSimSets(tokMap.get(cand.id), tokMap.get(p.id));
        if (s > maxSim) maxSim = s;
      }
      const score = lam * rel - (1 - lam) * maxSim;
      if (score > bestScore) { bestScore = score; best = cand; }
    }
    if (!best) break;
    picked.push(best);
    const idx = rest.indexOf(best);
    if (idx >= 0) rest.splice(idx, 1);
  }
  return picked;
}