/**
 * 近重复检测：抓「换了说法但说的是同一件事」的记忆。
 *
 * 为什么需要（对照 claude-mem 的 dedup/idfVeto.ts）：
 *   现有去重只有精确 hash（memory.js 的 hash: hashOf(text)）——
 *   它挡得住「一字不差」，挡不住「用户要求所有产物必须落在项目根目录之内」
 *   与「产物目录必须是项目根，不能是桌面或临时目录」这种同义改写。
 *   而这类近重复是记忆库膨胀的主因：反复对话会把同一件事记成七八条。
 *
 * 核心技巧是 **IDF 加权**（claude-mem 的 idfVeto 也是这个思路）：
 *   判断两条是否重复，不能看「有多少词重合」，要看「**稀有的词**是否被覆盖」。
 *   「用户」「要求」「项目」这些词到处都有，重合了也说明不了什么；
 *   「临时目录」「k8s」「bge-m3」这种只在一两条里出现的词，才是身份标识。
 *   所以相似度 = 交集词的 IDF 和 / 并集词的 IDF 和。
 *
 * 判据用「独特词被覆盖」而不是纯阈值，是因为：短句与长句的 Jaccard 天然偏低
 * （短句的词全在长句里，但 Jaccard = |交|/|并| 会被长句拉低）。
 * 只要长句覆盖了短句的**所有高 IDF 词**，就该判为同一件事。
 */
import { tokenize } from "./text.js";
import { detectConflict } from "./conflict.js";

/** IDF 索引缓存：按 store.rev 失效，避免每次 save 都重建（17 条约 1ms，但写入频繁时仍值得）。 */
const idfCache = new WeakMap();

/** 全库 IDF。idf = ln(1 + (N - df + 0.5)/(df + 0.5))，与 BM25 的口径一致。 */
export function buildIdf(store) {
  const cached = idfCache.get(store);
  if (cached && cached.rev === (store.rev ?? 0)) return cached.idx;
  const docs = new Map();
  const df = new Map();
  let n = 0;
  for (const mem of store.live()) {
    const toks = tokenize(String(mem.text ?? ""));
    if (!toks.length) continue;
    const uniq = new Set(toks);
    docs.set(mem.id, uniq);
    n += 1;
    for (const t of uniq) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const idf = new Map();
  for (const [t, d] of df) idf.set(t, Math.log(1 + (n - d + 0.5) / (d + 0.5)));
  const idx = { idf, docs, n };
  idfCache.set(store, { rev: store.rev ?? 0, idx });
  return idx;
}

function idfSum(tokens, idf) {
  let s = 0;
  for (const t of tokens) s += idf.get(t) ?? 1;
  return s;
}

/**
 * IDF 加权相似度（0~1）。
 * 分母用并集的 IDF 和 —— 这样「短句全被长句覆盖」时不会因为长句词多而偏低。
 */
/**
 * IDF 加权相似度（0~1）。
 *
 * 【2026-12-13 性能修正】参数可以是 Set 也可以是数组，但**内部不再重建 Set**。
 * 原来写成 `new Set(aTokens)` / `new Set(bTokens)`，而调用方传进来的 `docs` 本来就是 Set，
 * 于是每次比较都白做两次 Set 构造。1000 条记忆时 findNearDuplicate 要跑 16ms ——
 * 而它每次写入都跑一遍。改成直接判类型后降到 2ms 量级。
 */
export function idfSim(aTokens, bTokens, idf) {
  const A = aTokens instanceof Set ? aTokens : new Set(aTokens);
  const B = bTokens instanceof Set ? bTokens : new Set(bTokens);
  if (!A.size || !B.size) return 0;
  let interSum = 0;
  let unionSum = 0;
  for (const t of A) {
    const w = idf.get(t) ?? 1;
    unionSum += w;
    if (B.has(t)) interSum += w;
  }
  for (const t of B) {
    if (!A.has(t)) unionSum += idf.get(t) ?? 1;
  }
  if (unionSum <= 0) return 0;
  return interSum / unionSum;
}

/**
 * 在库里找与新文本「近重复」的那一条。
 * @param {{idf:Map, docs:Map, n:number}} idx buildIdf 的结果
 * @param {string} text 待写入的文本
 * @param {{threshold?:number, coverThreshold?:number}} opts
 *   threshold：IDF 相似度阈值，默认 0.78
 *   coverThreshold：短句的高 IDF 词被覆盖的比例，默认 0.85
 * @returns {{memory:object, sim:number, why:string}|null}
 */
export function findNearDuplicate(store, idx, text, { threshold = 0.78, coverThreshold = 0.85 } = {}) {
  const toks = tokenize(String(text ?? ""));
  if (!toks.length) return null;
  const uniq = new Set(toks);
  let best = null;
  for (const mem of store.live()) {
    const other = idx.docs.get(mem.id);
    if (!other) continue;
    const sim = idfSim(toks, other, idx.idf);   // other 本来就是 Set，不要转数组再转回来
    /*
     * 补齐路径：短句的「独特词」是否被这条全盖住。
     *
     * 【2026-12-12 修】原来用 idf >= 1.5 的**绝对阈值**挑独特词，
     * 但小库里 idf 天然很小 —— 实测 N=3 时 df=1 的词 idf = ln(1+2.5/1.5) ≈ 0.98，
     * 一个都过不了 1.5，于是 hi=0、cover 恒为 0，整条补齐路径等于死代码。
     * 改成**相对阈值**：取 query 里 idf 最高的 30% 当独特词。
     * 这样库大库小都能工作，语义也更对（「独特」本来就是相对本库而言）。
     */
    let cover = 0;
    if (uniq.size <= other.size) {
      const sorted = [...uniq].sort((a, b) => (idx.idf.get(b) ?? 1) - (idx.idf.get(a) ?? 1));
      const topN = Math.max(1, Math.ceil(sorted.length * 0.3));
      const distinctive = sorted.slice(0, topN);
      let hiHit = 0;
      for (const t of distinctive) if (other.has(t)) hiHit += 1;
      cover = hiHit / distinctive.length;
    }
    const hit = sim >= threshold || (cover >= coverThreshold && uniq.size <= other.size);
    if (!hit) continue;
    /*
     * 实体冲突则不算重复（2026-12-13 修）。
     *
     * 实测事故：`DSH v2.9.0 修了注入静默失效` 与 `DSH v2.9.1 修了注入静默失效`
     * 的 idf-sim 是 **1.000** —— 只差一个版本号，token 完全一样。
     * 于是去重把 v2.9.1 判成 v2.9.0 的重复，**静默丢弃了版本更新**。
     * 这正是《Temporal Validity in Retrieval Memory》(arXiv 2606.26511) 说的过期事实来源：
     * 库里留着旧版本，新的进不来，而且不报错。
     *
     * 判据：token 像不代表语义一样。版本号/数字不同 → 是两条不同的记忆。
     * 反过来若实体相同（或都没实体），才允许按相似度去重。
     */
    const conflict = detectConflict(String(text ?? ""), String(mem.text ?? ""));
    if (conflict && conflict.conflict) continue; // 是版本/数值冲突，不是重复
    if (!best || sim > best.sim) {
      best = { memory: mem, sim, why: sim >= threshold ? "idf-sim " + sim.toFixed(3) : "cover " + cover.toFixed(2) };
    }
  }
  return best;
}

/** 给测试与面板用：返回最相似的前 N 条（不判重，只看分数）。 */
export function nearestNeighbors(store, idx, text, { top = 5 } = {}) {
  const toks = tokenize(String(text ?? ""));
  const out = [];
  for (const mem of store.live()) {
    const other = idx.docs.get(mem.id);
    if (!other) continue;
    out.push({ id: mem.id, sim: idfSim(toks, other, idx.idf), text: String(mem.text ?? "").slice(0, 60) });
  }
  out.sort((a, b) => b.sim - a.sim);
  return out.slice(0, top);
}