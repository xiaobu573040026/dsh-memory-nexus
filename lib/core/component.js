/**
 * 记忆组件：把「互相关联的几条记忆」当成一个单元来检索与注入。
 *
 * 为什么需要它（2026-12-13，来自 xMemory 论文）：
 *
 *   《Beyond RAG for Agent Memory: Retrieval by Decoupling and Aggregation》
 *   （arXiv 2602.02007v2, 2026-02）指出：agent memory 的检索不该是 **span matching** ——
 *   把记忆当成一堆互不相干的文本片段，各自算相似度再取 top-k。
 *   那有两个问题：
 *     ① **冗余**：同一个话题的三条记忆会同时进 top-3，占了三个名额说的是一件事；
 *     ② **碎片**：一条记忆单独看没意义，要有旁边那条才成立，但两者分数一高一低，
 *        高的进了、低的被截掉了，于是模型看到半句话。
 *
 *   它的解法叫 **decoupling to aggregation**：先把流拆成语义组件，组织成更高层结构，
 *   再把这个结构**反过来驱动检索** —— 检索的单位是「组件」而不是「span」，
 *   于是「不冗余」是**结构性保证**（by construction），不靠事后去重。
 *
 * 我们怎么落地（不做它那套层级聚类，用已有的图边）：
 *   DSH 插件工具箱的记忆本来就带关系边（related / depends / part-of / contradicts）。
 *   用这些边做**连通分量**，天然就是「组件」。
 *   检索时按组件分组，每组只让**最高分的那条**占名额，
 *   同组其余条目压成一行「同组还有 N 条：xxx」放在它后面。
 *
 * 这样做的两个效果：
 *   · 3 条讲同一件事的记忆只占 1 个名额（而不是 3 个）—— 直接减少 dilution；
 *   · 但同组的其他条目仍然被点名，模型知道「还有别的角度」—— 不丢信息。
 */

/**
 * 用关系边算连通分量。
 * @param {Array} memories store.live() 的结果
 * @param {Array} edges 形如 { from, to, rel, weight }
 * @param {{maxSize?:number, skipRels?:string[]}} opts
 * @returns {Map<string, string[]>} 记忆 id → 同组 id 列表（含自己）
 */
export function buildComponents(memories, edges, { maxSize = 6, skipRels = ["contradicts", "supersedes"] } = {}) {
  const ids = new Set((memories ?? []).map((m) => m.id));
  // 邻接表（只保留两端都 live 的边；contradicts 不进同一个组件 —— 矛盾项要并列展示，不是合并）
  const adj = new Map();
  for (const e of edges ?? []) {
    if (!e || !e.from || !e.to) continue;
    if (!ids.has(e.from) || !ids.has(e.to)) continue;
    if (skipRels.includes(String(e.rel ?? ""))) continue;
    if (!adj.has(e.from)) adj.set(e.from, new Set());
    if (!adj.has(e.to)) adj.set(e.to, new Set());
    adj.get(e.from).add(e.to);
    adj.get(e.to).add(e.from);
  }

  const comp = new Map();
  const visited = new Set();
  for (const id of ids) {
    if (visited.has(id)) continue;
    // BFS 收集连通分量（超过 maxSize 就停，避免一条边把半个库连成一个组件）
    const group = [];
    const queue = [id];
    visited.add(id);
    while (queue.length && group.length < maxSize) {
      const cur = queue.shift();
      group.push(cur);
      for (const nb of adj.get(cur) ?? []) {
        if (visited.has(nb)) continue;
        visited.add(nb);
        queue.push(nb);
      }
    }
    for (const m of group) comp.set(m, group);
  }
  return comp;
}

/**
 * 按组件分组 hits，每组只留最高分的代表，其余压成摘要行。
 * @param {Array<{id, score, text}>} hits 已按分数降序
 * @param {Map<string,string[]>} components buildComponents 的结果
 * @param {{maxGroups?:number, summaryChars?:number}} opts
 * @returns {{representatives: Array, mergedAway: number, groupSizes: number[]}}
 */
export function groupByComponent(hits, components, { maxGroups = 6, summaryChars = 40 } = {}) {
  const list = Array.isArray(hits) ? hits : [];
  const byId = new Map(list.map((h) => [h.id, h]));
  const used = new Set();
  const representatives = [];
  let mergedAway = 0;
  const groupSizes = [];

  for (const hit of list) {
    if (used.has(hit.id)) continue;
    const group = components.get(hit.id) ?? [hit.id];
    // 组内其他**也在 hits 里**的条目，才谈得上「被合并掉了」
    const others = group.filter((id) => id !== hit.id && byId.has(id) && !used.has(id));
    for (const id of group) used.add(id);
    representatives.push({
      ...hit,
      sameGroup: others.map((id) => ({
        id,
        text: String(byId.get(id)?.text ?? "").replace(/\s+/g, " ").slice(0, summaryChars),
      })),
    });
    mergedAway += others.length;
    groupSizes.push(group.length);
    if (representatives.length >= maxGroups) break;
  }
  return { representatives, mergedAway, groupSizes };
}

/** 组件统计（面板与测试用）。 */
export function componentStats(components) {
  const sizes = new Map();
  for (const [, group] of components) {
    if (sizes.has(group[0])) continue;
    sizes.set(group[0], group.length);
  }
  const arr = [...sizes.values()];
  const multi = arr.filter((n) => n > 1).length;
  return {
    groups: arr.length,
    multiMemberGroups: multi,
    maxSize: arr.length ? Math.max(...arr) : 0,
    avgSize: arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : 0,
  };
}