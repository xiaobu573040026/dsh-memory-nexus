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

function ageDaysOf(mem, now = Date.now()) {
  const t = Date.parse(String(mem?.createdAt ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.floor((now - t) / 86400000);
}

/**
 * @param {object} store MemoryStore
 * @param {{minAgeDays?:number, maxUseCount?:number, maxSalience?:number,
 *          skipWithEvidence?:boolean, includePinned?:boolean, limit?:number}} opts
 */
export function findDecayCandidates(store, opts = {}) {
  const minAgeDays = Number.isFinite(Number(opts.minAgeDays)) ? Number(opts.minAgeDays) : 7;
  const maxUseCount = Number.isFinite(Number(opts.maxUseCount)) ? Number(opts.maxUseCount) : 0;
  const maxSalience = Number.isFinite(Number(opts.maxSalience)) ? Number(opts.maxSalience) : 0.5;
  const skipWithEvidence = opts.skipWithEvidence !== false;
  const includePinned = opts.includePinned === true;
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 20));
  const now = Date.now();

  const all = store.live();
  const candidates = [];
  let skippedEvidence = 0;
  let skippedPinned = 0;
  let skippedYoung = 0;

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
    stats: { skippedYoung, skippedEvidence, skippedPinned },
    suggestion,
    candidates: candidates.slice(0, limit),
  };
}