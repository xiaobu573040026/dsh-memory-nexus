/**
 * 适用条件匹配：这条记忆在**当前 query 的语境**下该不该当真。
 *
 * 依据（2026-12-13）：《Setting, Topic, Target, and Goal: Modeling Contextual Applicability
 * for Preference Memory》(arXiv 2612.10557)
 *
 *   核心观察：一条偏好**即使仍然有效**，在 recipient / task / goal 变化时也需要不同处理。
 *   它提出四维条件（Setting 场景 / Topic 话题 / Target 对象 / Goal 目标）与四种处理
 *   （applied 应用 / restricted 限制 / omitted 省略 / clarification 澄清）。
 *   实测（756 个 CUPID 实例）：scene-guided 检索比 raw memory 精度 +20.62pt、F1 +7.59pt，
 *   跨上下文错配率 3.97%（四组里最低）。
 *
 * 我们的落地（不做它的完整框架，只做「降权 + 标注」）：
 *   记忆可以声明 appliesWhen（四维，全部可选）。检索时如果声明的维度与 query 不匹配，
 *   就把分数乘一个折扣（最多降 30%）并在结果里标注 —— **不丢弃**。
 *
 * 为什么不直接丢弃：
 *   四维匹配是**启发式**（我们用词面包含判断），误判会丢掉真正有用的记忆。
 *   降权 + 标注让模型自己决定要不要用，比替它决定更安全。
 *   这也符合论文的第三种处理方式（restricted）——不是 applied 也不是 omitted。
 */

const DIMS = ["setting", "topic", "target", "goal"];

/**
 * @param {object|null} appliesWhen 记忆的适用条件
 * @param {string} query 当前查询
 * @param {{penalty?:number}} opts penalty 是不匹配时的最大折扣（默认 0.3，即最多降到 70%）
 * @returns {{score:number, total:number, matched:number, hitDims:string[], missDims:string[]}}
 *   score: 1 = 全部声明的维度都命中（或无声明）；0 = 一个都没命中
 */
export function applicabilityScore(appliesWhen, query, { penalty = 0.3 } = {}) {
  if (!appliesWhen || typeof appliesWhen !== "object") {
    return { score: 1, total: 0, matched: 0, hitDims: [], missDims: [] };
  }
  const q = String(query ?? "").toLowerCase();
  const hitDims = [];
  const missDims = [];
  let total = 0;
  let matched = 0;
  for (const d of DIMS) {
    const words = Array.isArray(appliesWhen[d]) ? appliesWhen[d] : [];
    if (!words.length) continue;
    total += 1;
    const hit = words.some((w) => {
      const t = String(w ?? "").toLowerCase().trim();
      return t.length > 0 && q.includes(t);
    });
    if (hit) { matched += 1; hitDims.push(d); } else { missDims.push(d); }
  }
  if (!total) return { score: 1, total: 0, matched: 0, hitDims: [], missDims: [] };
  const raw = matched / total;
  // raw=1 → 不打折；raw=0 → 降到 (1-penalty)
  const score = Number((1 - penalty * (1 - raw)).toFixed(4));
  return { score, total, matched, hitDims, missDims };
}

/** 一行说明（面板/输出用）。 */
export function describeApplicability(a) {
  if (!a || !a.total) return null;
  if (a.matched === a.total) return "适用（" + a.hitDims.join("+") + " 命中）";
  if (a.matched === 0) return "可能不适用（声明的 " + a.missDims.join("/") + " 都没命中）";
  return "部分适用（" + a.hitDims.join("+") + " 命中；" + a.missDims.join("/") + " 未命中）";
}