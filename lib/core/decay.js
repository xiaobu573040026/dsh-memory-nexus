/**
 * 「该忘的忘了没」——列出遗忘候选。
 *
 * 依据（2026-12-13）：
 *   · ACL 2026《From Recall to Forgetting: Benchmarking Long-Term Memory for Personalized Agents》——
 *     长期记忆的评测不只问「能不能找回」，还要问「**该忘的有没有忘**」。
 *     一个只会积累不会清理的记忆库，最终会让检索越来越慢、注入越来越稀释。
 *   · arXiv 2604.20943《SCM: Sleep-Consolidated Memory with Algorithmic Forgetting》——
 *     把「算法遗忘」当作巩固的一部分，而不是失败。
 *
 * 实测动机（2026-12-13）：库里 36 条记忆，**18 条 useCount = 0**（从没被召回）。
 * 它们占着检索候选位置与注入名额，但从未发挥过作用。
 *
 * **这个函数只列候选，不删任何东西**。理由与 toolbox_trace 一致：
 * 自动删除的代价太大 —— 一条「从没被召回」的记忆，可能只是还没遇到需要它的场景。
 * 交给人判断，并给出理由让他能快速决策。
 *
 * 判据（保守）：
 *   · 创建时间超过 minAgeDays（默认 7 天）—— 新记忆还没来得及被用
 *   · useCount <= maxUseCount（默认 0）—— 从没被召回
 *   · salience <= maxSalience（默认 0.5）—— 没有被人为提权
 *   · **有 evidence 的不算候选**（默认跳过）—— 证据是硬凭据，「没被用过」不等于「不该留」
 *   · pinned 的永远不算 —— 用户明确要求每回合带上的
 */

import { buildIdf, idfSim } from "./dedup.js";
import { tokenize } from "./text.js";

function ageDaysOf(mem, now = Date.now()) {
  const t = Date.parse(String(mem?.createdAt ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.floor((now - t) / 86400000);
}

/**
 * @param {object} store MemoryStore
 * @param {{minAgeDays?:number, maxUseCount?:number, maxSalience?:number,
 *          skipWithEvidence?:boolean, includePinned?:boolean, limit?:number,
 *          interferenceMinSim?:number,
 *          minPrevalence?:number, lowPrevalenceMinAge?:number}} opts
 */
export function findDecayCandidates(store, opts = {}) {
  const minAgeDays = Number.isFinite(Number(opts.minAgeDays)) ? Number(opts.minAgeDays) : 7;
  const maxUseCount = Number.isFinite(Number(opts.maxUseCount)) ? Number(opts.maxUseCount) : 0;
  const maxSalience = Number.isFinite(Number(opts.maxSalience)) ? Number(opts.maxSalience) : 0.5;
  const skipWithEvidence = opts.skipWithEvidence !== false;
  const includePinned = opts.includePinned === true;
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 20));
  const minInterferenceSim = Number.isFinite(Number(opts.interferenceMinSim)) ? Number(opts.interferenceMinSim) : 0.25;
  /* 2026-12-17（v1.59.0）λ-prevalence 防护：tag 在库内出现次数 < minPrevalence（默认 1，孤儿 tag = 频次 ≤ 1）
     且年龄 ≥ lowPrevalenceMinAge（默认 30 天）→ 从候选剔除（阈值按流行度放宽）。minPrevalence=0 关闭。 */
  const minPrevalence = Number.isFinite(Number(opts.minPrevalence)) ? Math.max(0, Number(opts.minPrevalence)) : 1;
  const lowPrevalenceMinAge = Number.isFinite(Number(opts.lowPrevalenceMinAge)) ? Math.max(0, Number(opts.lowPrevalenceMinAge)) : 30;
  const now = Date.now();

  const all = store.live();
  const candidates = [];
  let skippedEvidence = 0;
  let skippedPinned = 0;
  let skippedYoung = 0;
  let skippedLowPrevalence = 0;
  const tagFreq = new Map();
  for (const m of all) for (const t of (m.tags ?? [])) tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1);

  for (const mem of all) {
    if (!includePinned && mem.pinned) { skippedPinned += 1; continue; }
    const ev = Array.isArray(mem.evidence) ? mem.evidence.length : 0;
    if (skipWithEvidence && ev > 0) { skippedEvidence += 1; continue; }
    const age = ageDaysOf(mem, now);
    if (age === null || age < minAgeDays) { skippedYoung += 1; continue; }
    const useCount = Number(mem.useCount) || 0;
    if (useCount > maxUseCount) continue;
    const salience = Number.isFinite(Number(mem.salience)) ? Number(mem.salience) : 0.5;
    if (salience > maxSalience) continue;
    /* λ-prevalence 防护：仅对有 tag 且所有 tag 都在库内低于 minPrevalence（默认 1：孤儿 tag）
       且年龄 ≥ lowPrevalenceMinAge（默认 30 天）的候选跳过。无 tag 记忆视为未知流行度、不参与。 */
    if (minPrevalence > 0) {
      const tags = Array.isArray(mem.tags) ? mem.tags : [];
      if (tags.length) {
        const prevalence = Math.max.apply(null, tags.map((t) => tagFreq.get(t) ?? 0));
        if (prevalence <= minPrevalence && age >= lowPrevalenceMinAge) { skippedLowPrevalence += 1; continue; }
      }
    }

    candidates.push({
      id: mem.id,
      ageDays: age,
      useCount,
      salience,
      trust: mem.trust,
      kind: mem.kind,
      scope: mem.scope,
      pinned: mem.pinned === true,
      text: String(mem.text ?? "").slice(0, 100),
      reason: "创建 " + age + " 天 · 从未被召回 · salience " + salience + (ev === 0 ? " · 无证据" : ""),
    });
  }

  /*
   * 2026-12-17（v1.56.0）：干扰式遗忘（interference-based forgetting，arXiv 2605.08538）。
   * 对每条候选找「比它更新的、语义相近（idfSim ≥ interferenceMinSim，默认 0.25）的记忆」——
   * 这种旧记忆被新记忆干扰了，优先复核。只标注，不删除、不改 salience。
   */
  if (minInterferenceSim <= 1) {
    try {
      const idx = buildIdf(store);
      const tokCache = new Map();
      const toksOf = (m) => {
        let t = tokCache.get(m.id);
        if (!t) { t = new Set(tokenize(String(m.text ?? ""))); tokCache.set(m.id, t); }
        return t;
      };
      for (const c of candidates) {
        const mem = store.get(c.id);
        if (!mem) continue;
        const mine = toksOf(mem);
        if (!mine.size) continue;
        let best = null;
        for (const other of all) {
          if (other.id === c.id) continue;
          if (String(other.createdAt ?? "") <= String(mem.createdAt ?? "")) continue;
          const theirs = toksOf(other);
          if (!theirs.size) continue;
          const sim = idfSim(mine, theirs, idx.idf);
          if (sim >= minInterferenceSim && (!best || sim > best.sim)) best = { by: other.id, sim };
        }
        if (best) {
          c.interference = { by: best.by, sim: Number(best.sim.toFixed(3)) };
          c.reason += " · 被更新相似记忆干扰：" + best.by + "（相似度 " + best.sim.toFixed(2) + "）";
        }
      }
    } catch { /* 标注失败不影响候选列表 */ }
  }
  candidates.sort((a, b) => b.ageDays - a.ageDays || a.salience - b.salience);

  let suggestion;
  if (!candidates.length) {
    suggestion = all.length
      ? "没有遗忘候选（" + skippedYoung + " 条太新、" + skippedEvidence + " 条有证据、" + skippedPinned + " 条置顶）"
      : "库是空的";
  } else if (candidates.length >= all.length * 0.5) {
    suggestion = "候选过半（" + candidates.length + "/" + all.length + "）—— 这不正常：要么记忆写入太宽（什么都在记），要么它们确实该清";
  } else {
    suggestion = candidates.length + " 条候选（共 " + all.length + " 条）—— 逐条看过再决定，别批量删";
  }

  return {
    ok: true,
    total: all.length,
    candidateCount: candidates.length,
    stats: { skippedYoung, skippedEvidence, skippedPinned, skippedLowPrevalence },
    suggestion,
    candidates: candidates.slice(0, limit),
  };
}