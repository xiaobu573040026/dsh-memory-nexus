/**
 * 图：记忆不是一堆卡片，是一张能被走动的网。
 *
 * 这里只做三件在 UI 上真能看出价值的事：
 *  1. **导出**：节点 + 边，带 degree，前端直接画（无布局算法依赖，前端用简单的力导向或径向排布）。
 *  2. **邻接**：某个记忆连着谁，为什么连着（rel + weight）。
 * 3. **扩散**：从一个记忆出发 N 跳，按衰减给候选加权 —— 这是「联想检索」的实际实现，
 *     不是把相关记忆随机列出来。衰减 0.5^k：两跳的关系只有一半可信，这符合直觉。
 *
 * 明确不做：持久化图数据库。记忆量级在几千条内，内存建图 < 5ms，
 * 引一个图库只会让安装体积和故障面变大。
 */
import { oneLine } from "./text.js";

export const RELS = ["related", "supersedes", "depends", "part-of", "contradicts"];

function weightOf(edge) {
  const w = Number(edge?.weight);
  return Number.isFinite(w) && w > 0 ? Math.min(1, w) : 0.5;
}

/** 邻接表：id → [{id, rel, weight, dir}]，两个方向都收，dir 标 incoming/outgoing。 */
export function adjacency(store) {
  const map = new Map();
  const touch = (id) => {
    if (!map.has(id)) map.set(id, []);
    return map.get(id);
  };
  for (const edge of store.edgeList ?? []) {
    if (edge.deleted) continue;
    if (!store.get(edge.from) || !store.get(edge.to)) continue; // 悬空边不参与
    touch(edge.from).push({ id: edge.to, rel: edge.rel ?? "related", weight: weightOf(edge), dir: "outgoing" });
    touch(edge.to).push({ id: edge.from, rel: edge.rel ?? "related", weight: weightOf(edge), dir: "incoming" });
  }
  return map;
}

export function neighbors(store, id) {
  return adjacency(store).get(id) ?? [];
}

/**
 * 扩散：从起点出发 BFS，最多 hops 跳，权重 = 边权 × 0.5^depth。
 * @returns {Map<string, {score: number, via: string[], depth: number}>}
 */
export function spread(store, startIds, { hops = 1, decay = 0.5, maxNodes = 400 } = {}) {
  const adj = adjacency(store);
  const out = new Map();
  const queue = [];
  for (const id of startIds ?? []) {
    if (!id) continue;
    out.set(id, { score: 1, via: [id], depth: 0 });
    queue.push([id, 0, [id]]);
  }
  while (queue.length) {
    const [id, depth, via] = queue.shift();
    if (depth >= hops) continue;
    for (const nb of adj.get(id) ?? []) {
      if (out.has(nb.id)) continue;
      if (out.size >= maxNodes) break;
      const parentScore = out.get(id)?.score ?? 0;
      const score = parentScore * nb.weight * decay;
      if (score < 0.02) continue;
      out.set(nb.id, { score, via: [...via, nb.id], depth: depth + 1 });
      queue.push([nb.id, depth + 1, [...via, nb.id]]);
    }
  }
  return out;
}

/**
 * 导出给前端：节点按 degree 排序，边取两端都在节点集内的。
 * limit 保护：5000 条记忆的图在浏览器里画不动，先给最高连接的一批。
 */
export function exportGraph(store, { limit = 240, palette = null } = {}) {
  const adj = adjacency(store);
  const memories = store.all();
  const nodes = memories
    .map((m) => {
      const d = (adj.get(m.id) ?? []).length;
      return {
        id: m.id,
        label: oneLine(m.title || m.text, 40),
        kind: m.kind,
        trust: m.trust,
        scope: m.scope,
        layer: m.layer,
        pinned: !!m.pinned,
        degree: d,
        group: palette?.groupOf ? palette.groupOf(m) : m.kind,
        tokens: m.text?.length ?? 0,
        updatedAt: m.updatedAt,
      };
    })
    .sort((a, b) => b.degree - a.degree || (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
    .slice(0, Math.max(1, limit));
  const allowed = new Set(nodes.map((n) => n.id));
  const edges = (store.edgeList ?? [])
    .filter((e) => !e.deleted && allowed.has(e.from) && allowed.has(e.to))
    .map((e) => ({ from: e.from, to: e.to, rel: e.rel ?? "related", weight: weightOf(e) }));
  const isolated = nodes.filter((n) => n.degree === 0).length;
  return {
    nodes,
    edges,
    stats: {
      nodes: nodes.length,
      edges: edges.length,
      isolated,
      total: memories.length,
      truncated: memories.length > nodes.length,
    },
  };
}
