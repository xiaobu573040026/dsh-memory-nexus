/**
 * 时间局部性：同一段时间窗内写入的记忆，视为「同一次交互的产物」，互相加成。
 *
 * 为什么需要它（2026-12-13，来自 MGTM 论文）：
 *
 *   《Multi-Granular Tree Memory》(arXiv 2612.14626, 2026-12-09) 指出：
 *   现有系统从单轮或重叠窗口抽原子记录、再事后重连（atomize-then-reconnect），有两个问题：
 *     ① 可靠抽取需要周围对话，同一段上下文被反复喂给生成调用 —— 构建成本高；
 *     ② 同一局部事件的事实在复杂架构里被打散到不同记忆，**丢弃了天然的时间局部性**。
 *
 *   它的解法是把交互流切成不相邻的写入单元，每单元只处理一次，产出「父摘要 + 原子子事实」，
 *   查询时摘要命中就把全部子事实带进候选池。
 *
 * 我们怎么落地（不改存储结构，只加一个打分项）：
 *   DSH 插件工具箱的记忆没有 turnId，但每条都有 createdAt。
 *   把 createdAt 按时间窗分桶，同桶的记忆视为「同一次交互的产物」，
 *   检索时给彼此一个小幅加成 —— 效果等价于「父命中带子」，但不需要先造父节点。
 *
 * 为什么是小幅（默认 0.08）而不是决定性权重：
 *   时间局部性是**弱先验**。同一时间窗里也可能写了完全无关的两件事
 *   （用户在一次对话里既问了部署又问晚餐吃什么）。
 *   给太高的权重会让「同时间的无关记忆」污染结果 —— 那就是 context confusion。
 */

/** 把时间戳分到桶里。bucketMs 默认 10 分钟。 */
export function timeBucket(iso, bucketMs = 10 * 60 * 1000) {
  const t = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(t)) return null;
  return Math.floor(t / bucketMs);
}

/**
 * 时间局部性加成：给每条候选算一个「同桶伙伴数」，归一后作为加成。
 * @param {Array<{id, createdAt}>} candidates 候选记忆
 * @param {{bucketMs?:number, maxBoost?:number, cap?:number}} opts
 * @returns {Map<string, number>} id → 加成值（0 ~ maxBoost）
 */
export function localityBoost(candidates, { bucketMs = 10 * 60 * 1000, maxBoost = 0.08, cap = 5 } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length < 2) return new Map();
  const buckets = new Map();
  for (const m of list) {
    const b = timeBucket(m?.createdAt, bucketMs);
    if (b === null) continue;
    if (!buckets.has(b)) buckets.set(b, []);
    buckets.get(b).push(m.id);
  }
  const out = new Map();
  for (const m of list) {
    const b = timeBucket(m?.createdAt, bucketMs);
    if (b === null) continue;
    const mates = (buckets.get(b) ?? []).length - 1;   // 不含自己
    if (mates <= 0) continue;
    // 伙伴越多加成越大，但封顶（cap 个伙伴就到满额）
    const ratio = Math.min(1, mates / Math.max(1, cap));
    out.set(m.id, Number((ratio * maxBoost).toFixed(4)));
  }
  return out;
}

/** 给面板看的统计。 */
export function localityStats(candidates, { bucketMs = 10 * 60 * 1000 } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const buckets = new Map();
  for (const m of list) {
    const b = timeBucket(m?.createdAt, bucketMs);
    if (b === null) continue;
    buckets.set(b, (buckets.get(b) ?? 0) + 1);
  }
  const sizes = [...buckets.values()];
  return {
    buckets: sizes.length,
    multiMember: sizes.filter((n) => n > 1).length,
    maxSize: sizes.length ? Math.max(...sizes) : 0,
  };
}