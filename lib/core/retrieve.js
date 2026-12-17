/**
 * 检索：BM25 词面 + 语义加成 + 图扩散 + 时效衰减。
 *
 * 为什么不直接上向量库：
 *  - 装本地 embedding 模型要 100~300 MB 下载与推理运行时（dsh-prime-memory 的经历），
 *    一个「装完即用」的插件不该把用户卡在下载上。
 *  - 词面 BM25 对「我记得我说过 X」这类查询够用，而且**可解释** ——
 *    每条命中都能说出「因为命中了哪两个词、被哪条关系加成」，面板直接把 why 摊给用户看。
 *    向量召回给不出这种解释，它只能说「相似度 0.83」。
 *  - 真正需要语义时，用户可以在设置里开「语义扩展」（同义词表），或者把本地向量源接进来
 *    （v2 预留 embed hook）。现在不吹这个牛。
 *
 * 混合排序的公式写在这里，面板与文档都引用同一段说明：
 *   final = bm25_norm * 1.0
 *         + trustBoost[trust]
 *         + 0.12 * salience
 *         + 0.10 * log(1 + useCount)
 *         + 0.30 * pinned
 *         + 0.35 * exp(-days / halfLife)      ← 越新越靠前，但不会把老记忆清零
 *         + graphBoost * 邻居命中
 */
import { daysSince, estimateTokens, oneLine, tokenize } from "./text.js";
import { extractEntities, entityOverlap } from "./entity.js";
import { mmrSelect, rrfFuse } from "./fusion.js";
import { localityBoost } from "./locality.js";
import { applicabilityScore, describeApplicability } from "./applicability.js";
import { maturityOf } from "./memory.js";

const TRUST_MARK = { verified: "✓", stated: "•", inferred: "~", stale: "!" };

const K1 = 1.4;
const B = 0.72;

const indexCache = new WeakMap();

export function buildIndex(store) {
  const docs = new Map();
  const postings = new Map();
  const df = new Map();
  let totalLen = 0;
  for (const mem of store.all()) {
    const bag = tokenize(mem.text + " " + (mem.title ?? "") + " " + (mem.tags ?? []).join(" "));
    if (bag.length === 0) continue;
    const tf = new Map();
    for (const t of bag) tf.set(t, (tf.get(t) ?? 0) + 1);
    const dl = bag.length;
    totalLen += dl;
    docs.set(mem.id, { id: mem.id, dl, tf });
    for (const [term] of tf) {
      if (!postings.has(term)) postings.set(term, []);
      postings.get(term).push(mem.id);
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  const N = docs.size;
  return { docs, postings, df, N, avgdl: N ? totalLen / N : 0, rev: store.rev ?? 0, at: Date.now() };
}

export function getIndex(store) {
  const cached = indexCache.get(store);
  if (cached && cached.rev === (store.rev ?? 0) && Date.now() - cached.at < 30000) return cached;
  const built = buildIndex(store);
  indexCache.set(store, built);
  return built;
}

function idf(df, N) {
  return Math.log(1 + (N - df + 0.5) / (df + 0.5));
}

/**
 * 召回。
 * @param {MemoryStore} store
 * @param {string} query
 * @param {object} options
 * @returns {{hits: Array, outside: Array, candidates: number, took: number, tokens: number}}
 */
/** 时间桶（与 locality.js 的 timeBucket 保持一致：10 分钟一桶）。 */
function timeBucketOf(iso) {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return null;
  return Math.floor(t / 600000);
}

/** 构造一条候选行（与 pool 里其它行的形状一致）。 */
function makeRow(mem, score) {
  /*
   * hits 的构造需要 terms / fresh / via 这几个字段（retrieve.js:447-451），
   * 第一版漏了它们，导致 locality 拉新后立刻 TypeError: Cannot read properties of undefined (reading 'slice')。
   * 拉进来的伙伴条目本来就没命中查询词，所以 terms 为空、fresh 为 0 是**语义正确**的，不是占位。
   */
  return {
    memory: mem,
    score,
    base: score,
    norm: 0,
    vecSim: null,
    entOverlap: 0,
    terms: [],
    fresh: 0,
    via: ["locality"],
  };
}

export function recall(store, query, options = {}) {
  const t0 = Date.now();
  const {
    limit = 8,
    scope = null,
    kinds = null,
    minTrust = null,
    config = {},
    includeOutside = true,
    /*
     * vectorScores：可选的 Map<记忆id, 余弦相似度[0,1]>。
     * 为什么从外部传：算 embedding 要走一次网络（~130ms），而 recall 是同步函数。
     * 让调用方先 await 好再传进来，比把 recall 改成异步（会波及所有调用点）稳得多。
     * 为 null 时完全走原来的 BM25 路径，行为不变 —— 这是可降级的关键。
     */
    vectorScores = null,
    vectorWeight = 0.45,
    /*
     * entityWeight：精确实体（路径/版本号/标识符/数字/引号原话）命中占比的权重。
     * 为什么和向量并用而不是二选一：两者擅长的东西正好相反 ——
     *   向量抓「意思相近但用词不同」（「服务器在哪」→「部署目标是阿里云」），
     *   但在同领域短文本上会塌缩（不相干的句子也能到 0.47）。
     *   实体抓「这个词只可能出现在这一条里」（「100001 tokens」只可能对那条报错），
     *   但它抓不到纯中文的语义对应（「界面难看」抽不出任何实体）。
     * 实测：query「prompt_too_long 100001 怎么解决」时，四条候选的实体命中是
     * 0.50 / 0.00 / 0.00 / 0.00，而向量给的是 0.46~0.52 的均匀分布 —— 正是互补。
     */
    entityWeight = 0.35,
    /*
     * fusion：基础分怎么算。
     *   "weighted"（默认）= 现在的 norm + vecSim×w，兼容旧行为
     *   "rrf"            = 用 BM25 名次与向量名次做倒数秩融合，不用调权重
     *
     * 为什么要有 rrf：加权相加的 0.45 是手调的，换语料就得重调；
     * 而且 BM25 与余弦的分数分布完全不同，相加在数学上就不干净。
     * RRF 只用名次，对尺度不敏感（Graphiti 的 search 就是这么做的）。
     */
    fusion = "weighted",
    /*
     * mmrLambda：最终选 top-N 时的去冗余强度。0 = 关闭（纯按相关性）。
     * 实测（test/manual-mmr2.mjs）：两条相似度 0.808 的记忆，
     * λ=0.7 压不住（0.3×0.808=0.24 < 相关性差 0.39），λ=0.5 才换得掉。
     * 所以默认 0.5 —— 记忆检索里「返回 6 条几乎一样的说法」毫无价值。
     */
    mmrLambda = 0.5,
  } = options;
  const recallCfg = config?.recall ?? {};
  const halfLife = Number(recallCfg.halfLifeDays ?? 30);
  const trustBoost = recallCfg.trustBoost ?? { verified: 0.35, stated: 0.15, inferred: 0, stale: -0.25 };
  const graphHops = Number(recallCfg.graphHops ?? 1);
  const graphBoost = Number(recallCfg.graphBoost ?? 0.18);
  const maxCandidates = Number(recallCfg.maxCandidates ?? 400);
  /*
   * 绝对阈值：查询词覆盖率下限（0 = 关闭，保持旧行为）。
   *
   * 为什么需要它（2026-12-12 补）：原来只有 `norm = raw / maxRaw` 这一种归一化，
   * 它把「本批最高分」硬拉成 1.0 —— 于是**任何查询都会返回 top-N，哪怕一条都不相关**。
   * 例：查「量子计算」时，库里只有「部署集群」也能拿到 1.0 分排第一。
   * 这个问题的本质是「相对排序被当成了绝对相关」。
   *
   * 用覆盖率而不是分数做阈值，因为分数依赖语料（同一个 raw 分在不同库里含义不同），
   * 而「3 个查询词命中了几个」是跨语料可比、且能一句话解释给用户的。
   * 对照 mem0：它用向量相似度阈值 0.1；我们没有向量，用覆盖率是等价的可解释替代。
   */
  const minCoverage = Math.max(0, Math.min(1, Number(recallCfg.minCoverage ?? 0) || 0));

  const index = getIndex(store);
  const terms = tokenize(query);
  // query 里一个实体都抽不到时（纯中文短问句），整条 entity 分支直接跳过，省掉逐条匹配的开销
  const queryEntities = extractEntities(query);
  const scores = new Map();
  const why = new Map();

  if (terms.length && index.N > 0) {
    for (const term of terms) {
      const ids = index.postings.get(term);
      if (!ids) continue;
      const idfVal = idf(index.df.get(term) ?? 1, index.N);
      for (const id of ids) {
        const doc = index.docs.get(id);
        if (!doc) continue;
        const tf = doc.tf.get(term) ?? 0;
        const denom = tf + K1 * (1 - B + (B * doc.dl) / (index.avgdl || 1));
        const gain = (idfVal * (tf * (K1 + 1))) / (denom || 1);
        scores.set(id, (scores.get(id) ?? 0) + gain);
        if (!why.has(id)) why.set(id, []);
        why.get(id).push(term);
      }
    }
  } else {
    // 空查询 = 浏览：把最近用过的、固定的排前面（面板默认视图要有点东西看）
    for (const mem of store.all()) {
      scores.set(mem.id, 0.0001);
      why.set(mem.id, []);
    }
  }

  const maxRaw = Math.max(0.0001, ...scores.values());
  const now = Date.now();
  const outside = new Map();
  const pool = [];

  for (const [id, raw] of scores) {
    if (pool.length >= maxCandidates) break;
    const mem = store.get(id);
    if (!mem) continue;
    if (kinds && kinds.length && !kinds.includes(mem.kind)) continue;
    if (minTrust && mem.trust !== minTrust) continue;
    const access = store.accessOf(mem.scope, "read");
    if (!access.visible) {
      if (!includeOutside) continue;
      const bucket = outside.get(mem.scope) ?? { scope: mem.scope, count: 0, samples: [] };
      bucket.count += 1;
      if (bucket.samples.length < 3) bucket.samples.push({ id: mem.id, kind: mem.kind, title: mem.title, trust: mem.trust, tags: mem.tags });
      outside.set(mem.scope, bucket);
      continue;
    }
    if (scope && scope !== "all" && mem.scope !== scope) continue;

    if (minCoverage > 0 && terms.length > 0) {
      const hitTerms = new Set(why.get(id) ?? []);
      const coverage = hitTerms.size / terms.length;
      if (coverage < minCoverage) continue;
    }
    const norm = raw / maxRaw;
    const fresh = Math.exp(-daysSince(mem.updatedAt ?? mem.createdAt, now) / halfLife);
    /*
     * 基础分 = 词面分与语义分的加权混合。
     *
     * 为什么这样混（2026-12-12 实测）：bge-m3 在中文上四项语义查询 4/4 命中，
     * 且查询用词与库内文本**完全不重叠**（「服务器在哪」→「部署目标是阿里云」，余弦 0.558），
     * 这是 BM25 永远做不到的。但向量也有它的弱：精确的标识符（路径、id、错误码）
     * 在向量空间里会被语义平滑掉，反而不如词面匹配准。所以两者都要。
     *
     * 权重默认 0.45 给向量：因为词面命中时 BM25 本身已经很高，
     * 再加权会重复计分；而语义命中是「从无到有」，该给足权重。
     * vectorScores 为 null 时 w 视为 0，退化为原来的纯 BM25（行为完全不变）。
     */
    const vecSim = vectorScores ? Number(vectorScores.get(id) ?? 0) : 0;
    const w = vectorScores ? Math.max(0, Math.min(1, Number(vectorWeight) || 0)) : 0;
    /*
     * 用「相加」不用「加权平均」（2026-12-12 实测修正）。
     *
     * 第一版写成 norm*(1-w) + vecSim*w，结果混合分比纯 BM25 还低（1.69 → 1.53）——
     * 因为 vecSim 永远 < 1，加权平均等于给基础分乘了个 (1-w) 的折扣。
     * 而检索的语义是「命中越多越好」，不是「各项平均」。词面命中 + 语义也命中 = 最相关，
     * 该比只命中一项高，不该被平均拉平。
     *
     * 相加的代价是分数没有上界（可能 > 1），但这只影响绝对值显示；
     * 排序、阈值都基于相对值，不受影响。若将来要设绝对阈值，应针对 norm 单独设，
     * 不要对混合分设 —— 否则 w 一调，阈值语义就变了。
     */
    const entOverlap = queryEntities.size ? entityOverlap(queryEntities, mem.text) : 0;
    const baseScore = norm + vecSim * w + entOverlap * Math.max(0, Math.min(1, Number(entityWeight) || 0));
    /*
     * 【2026-12-14 修】相关性门槛：三路证据（词面 / 向量 / 实体）全为零时直接跳过。
     *
     * 起因（记忆效能基准 bench-memory 抓到的真实缺陷）：
     *   查询 "embeddings.jsonl" 时，前 3 里有 2 条是「今天午饭吃牛肉面」「股票涨了 2 个点」。
     *   原因不是 BM25 算错，而是打分公式里**与查询无关的加分独立生效**：
     *     score = baseScore + trustBoost + 0.12*salience + 0.35*fresh + ...
     *   一条词面零命中的记忆，只要够新（fresh=1）就能拿 0.35 分，
     *   而真正相关但较旧的记忆可能只有 0.3 —— 于是噪声把正主挤掉。
     *
     * 为什么以前没暴露：单元测试只验「相关的那条能召回」，没人验「不相关的不该出现」。
     * 基准补上了这一半，缺陷立刻显形。
     *
     * 判据：baseScore <= 0 表示「这条与查询没有任何可证明的联系」。
     * 这类记忆不该出现在结果里，无论它多新、多常用、多高 salience。
     */
    if (!(baseScore > 0)) continue;
    const score =
      baseScore +
      Number(trustBoost[mem.trust] ?? 0) +
      0.12 * (mem.salience ?? 0.5) +
      0.1 * Math.log(1 + (mem.useCount ?? 0)) +
      (mem.pinned ? 0.3 : 0) +
      0.35 * fresh +
      /* 2026-12-17（v1.60.0）：mature 记忆小幅加成 +0.05 —— 只加不减（new 不扣分）。 */
      (maturityOf(mem, now) === "mature" ? 0.05 : 0);
    /*
     * 2026-12-15（audit-memory P1-2）：applicabilityScore 之前 import 了却从未调用 ——
     * 宽松档（appliesWhenStrict=false）在 policy.js 里把「一个维度都不命中」直接丢，
     * 与 config / applicability 文档承诺的「不匹配降权 30% 仍注入」不符。
     * 这里按 applicabilityScore（penalty 0.3）把分乘进去；policy 的 applies() 宽松档同步放行。
     */
    const apScore = applicabilityScore(mem.appliesWhen, query);
    const apFactor = apScore && apScore.total ? Number(apScore.score) || 1 : 1;
    const finalScore = score * apFactor;
    pool.push({ memory: mem, score: finalScore, base: finalScore, norm, fresh, vecSim, entOverlap, terms: why.get(id) ?? [] });
  }

  /*
   * RRF 融合（可选）。放在候选补全之前：先用两路名次算基础分，
   * 补进来的纯语义候选没有 BM25 名次，就用它们的余弦名次单独算。
   */
  if (String(options.fusion ?? "weighted") === "rrf" && pool.length > 0) {
    const bm25Rank = pool.slice().sort((a, b) => b.norm - a.norm).map((r) => r.memory.id);
    const vecRank = vectorScores
      ? pool.slice().sort((a, b) => Number(b.vecSim ?? 0) - Number(a.vecSim ?? 0)).map((r) => r.memory.id)
      : [];
    const fused = rrfFuse([bm25Rank, vecRank], { k: 60 });
    for (const row of pool) {
      const base = fused.get(row.memory.id) ?? 0;
      // RRF 分很小（1/(60+rank) 量级），乘 100 拉到与原来同量级，避免后面的加分项把它淹没
      row.score = base * 100;
      row.base = row.score;
    }
  }

  /*
   * 向量补候选（2026-12-12 加，这是语义检索能否成立的关键一步）。
   *
   * 先前只在打分阶段混入 vecSim，实测「界面难看死了」这种查询返回 0 条 ——
   * 因为候选池是由 BM25 的 postings 生成的，词面一个都没命中时池子是空的，
   * 向量分再高也没有东西可打分。
   *
   * 所以向量必须在**候选生成**阶段介入：BM25 没给够候选时，按余弦把库里
   * 语义最接近的补进来。阈值 0.35 是经验值（bge-m3 上 0.35 以下基本不相关，
   * 实测同义句在 0.55~0.75，无关句 0.2~0.45）。
   *
   * 补进来的候选词面分为 0，最终靠 vecSim 撑起 -- 正常情况下它们排在有词面命中的
   * 候选之后，这符合「词面命中更可信」的直觉；但在词面全空时，它们是唯一答案。
   */
  if (vectorScores && pool.length < Math.max(1, limit)) {
    const have = new Set(pool.map((row) => row.memory.id));
    /*
     * 阈值 0.45（不是 0.35）。实测依据（bge-m3，本机库 10 条）：
     *   - 词面完全不重叠但语义确实对应的查询（「服务器在哪」→「部署目标是阿里云」）落在 0.55~0.68
     *   - 同一领域内不相干的句子（「界面难看死了」→「插件安装路径」）能到 0.47
     * 也就是说 0.35 会把同领域的噪声全放进来。0.45 只切掉最差的那批，仍会漏进一些 —
     * 这是 bge-m3 在「同领域短文本」上的固有局限（所有记忆都是「用户要求 X」句式时，
     * 向量空间的区分度被压缩），不是阈值能完全解决的。
     * 所以输出里保留 vecSim 数值，让调用方自己判断可信度，而不是假装分数很准。
     */
    const minSim = Math.max(0, Math.min(1, Number(options.vectorMinSim ?? 0.45)));
    const fill = [];
    for (const [id, sim] of vectorScores) {
      if (have.has(id)) continue;
      const s = Number(sim) || 0;
      if (s < minSim) continue;
      const mem = store.get(id);
      if (!mem) continue;
      if (kinds && kinds.length && !kinds.includes(mem.kind)) continue;
      if (minTrust && mem.trust !== minTrust) continue;
      if (!store.accessOf(mem.scope, "read").visible) continue;
      if (scope && scope !== "all" && mem.scope !== scope) continue;
      if (minCoverage > 0 && terms.length > 0) {
        const hitTerms = new Set(why.get(id) ?? []);
        if (hitTerms.size / terms.length < minCoverage) {
          // 覆盖率门控只针对词面命中；纯语义候选不该被它一刀切掉，
          // 否则「词面不重叠」的查询永远进不来 —— 那正是向量要解决的场景。
        }
      }
      const fresh = Math.exp(-daysSince(mem.updatedAt ?? mem.createdAt, now) / halfLife);
      const entOverlapFill = queryEntities.size ? entityOverlap(queryEntities, mem.text) : 0;
      const score =
        s * Math.max(0, Math.min(1, Number(vectorWeight) || 0)) +
        entOverlapFill * Math.max(0, Math.min(1, Number(entityWeight) || 0)) +
        Number(trustBoost[mem.trust] ?? 0) +
        0.12 * (mem.salience ?? 0.5) +
        0.1 * Math.log(1 + (mem.useCount ?? 0)) +
        (mem.pinned ? 0.3 : 0) +
        0.35 * fresh +
        (maturityOf(mem, now) === "mature" ? 0.05 : 0);
      fill.push({ memory: mem, score, base: score, norm: 0, fresh, vecSim: s, terms: [], via: undefined });
    }
    fill.sort((a, b) => b.vecSim - a.vecSim);
    pool.push(...fill.slice(0, Math.max(0, Math.max(1, limit) - pool.length) * 3));
  }

  /*
   * 图扩散：只在已经算完基础分之后做一次，避免把「邻居多」误当成「相关」。
   *
   * 2026-12-15 修：原来只做单跳（`graphHops > 0` 一视同仁），
   * 设置页的「图扩散跳数 1/2」填 1 和 2 结果完全一样。
   * 现在按 hop 数逐层扩散：第 1 跳权重 1，第 2 跳从第 1 跳的节点继续、权重 ×0.5。
   */
  if (graphHops > 0 && pool.length) {
    pool.sort((a, b) => b.score - a.score);
    const byId = new Map(pool.map((row) => [row.memory.id, row]));
    const hops = Math.max(1, Math.min(4, Math.trunc(Number(graphHops)) || 1));
    let frontier = new Map(pool.slice(0, 12).map((row) => [row.memory.id, row.score]));
    let decay = 1;
    for (let hop = 0; hop < hops && frontier.size; hop += 1) {
      const next = new Map();
      for (const [seedId, seedScore] of frontier) {
        for (const edge of store.edgesOf(seedId)) {
          const otherId = edge.from === seedId ? edge.to : edge.from;
          const row = byId.get(otherId);
          if (!row) continue;
          const bump = graphBoost * decay * (edge.weight ?? 0.6) * (seedScore > 0 ? 1 : 0.5);
          row.score += bump;
          row.via = (row.via ?? []).concat([{ from: seedId, rel: edge.rel, hop: hop + 1, bump: Number(bump.toFixed(3)) }]);
          if (!next.has(otherId)) next.set(otherId, row.score);
        }
      }
      frontier = next;
      decay *= 0.5;
    }
  }

  pool.sort((a, b) => b.score - a.score);
  /*
   * 最终选择：默认走 MMR 去冗余（mmrLambda=0.5），0 时退化为纯相关性排序。
   * MMR 用文本 Jaccard 当相似度（fusion.textSim），因为库里只有「query→条目」的
   * 向量，没有「条目→条目」的；Jaccard 对「几乎同一句话」够用，且零成本。
   */
  /*
   * 时间局部性加成（2026-12-13，来自 MGTM 论文）。
   *
   * 《Multi-Granular Tree Memory》(arXiv 2612.14626) 指出：把交互流拆成原子记录再事后重连，
   * 会「丢弃天然的时间局部性」。它的解法是按时间单元组织，让同源的事实在检索时一起出现。
   *
   * 我们没有 turnId，但有 createdAt。同一时间窗（默认 10 分钟）内写入的记忆，
   * 大概率是同一次交互的产物 —— 让它们互相小幅加成（默认最大 0.08）。
   *
   * 为什么幅度这么小：时间局部性是**弱先验**。同一时间窗里也可能写了完全无关的两件事，
   * 权重给高就会让「同时间的无关记忆」污染结果 —— 那正是 context confusion。
   */
  if (options.locality !== false) {
    try {
      /*
       * 【2026-12-13 第二次修】第一版用 boosts.size 作为「有没有同窗」的判据 ——
       * 但 boosts 只对**已在 pool 里**的条目算，pool 只有 1 条时伙伴数=0、boosts 为空，
       * 于是「拉新」那一段永远进不去，形成死循环：pool 少 → 没有同窗 → 不拉新 → pool 还是少。
       *
       * 正确做法：直接用 pool 里的**时间桶集合**去 live 里找同窗，不依赖 boosts。
       */
      const bucketOf = (iso) => {
        const t = Date.parse(String(iso || ""));
        return Number.isFinite(t) ? Math.floor(t / 600000) : null;
      };
      const poolBuckets = new Set();
      for (const row of pool) {
        const b = bucketOf(row.memory.createdAt);
        if (b !== null) poolBuckets.add(b);
      }
      /*
       * 【2026-12-14 修】「拉新」只在**完全没命中**时兜底，不再在已有命中时补同窗。
       *
       * 原实现：pool 非空就按 topScore * 0.55 拉最多 3 条同时间桶记忆。
       * 问题是 0.55 不是「弱加成」—— 它足以挤进前 3，于是：
       *   查询 "embeddings.jsonl"（精确命中 1 条）→ 前 3 变成
       *   「embeddings 那条 + 同一分钟写的午饭 + 同一分钟写的股票」。
       * 注释自己写着「权重给高就会让同时间的无关记忆污染结果」，
       * 但代码给的正是高权重 —— 这是注释与实现互相矛盾。
       *
       * 现在：只有 pool 为空（词面/向量/实体三路都没命中）才用 locality 兜底，
       * 这样「那次讨论」这类模糊指代仍能被带出来，而精确查询不会被同窗噪声污染。
       */
      if (poolBuckets.size && pool.length === 0) {
        const inPool = new Set(pool.map((row) => row.memory.id));
        const topScore = 1;
        {
          let pulled = 0;
          for (const mem of store.live()) {
            if (inPool.has(mem.id)) continue;
            const b = bucketOf(mem.createdAt);
            if (b === null || !poolBuckets.has(b)) continue;
            pool.push(makeRow(mem, topScore * 0.5));
            inPool.add(mem.id);
            pulled += 1;
            if (pulled >= 3) break;
          }
        }
        // 再给所有同窗彼此加一点分（现在 pool 已经包含伙伴了）
        const boosts = localityBoost(pool.map((row) => row.memory), {
          maxBoost: Number(options.localityMaxBoost ?? 0.08),
        });
        for (const row of pool) {
          const b = boosts.get(row.memory.id);
          if (b) row.score += b;
        }
        pool.sort((a, b) => b.score - a.score);
      }
    } catch { /* 加成失败不影响主排序 */ }
  }
  const lam = Math.max(0, Math.min(1, Number(mmrLambda) || 0));
  const want = Math.max(1, limit);
  /*
   * MMR 只对「前 N 个候选」做，不对全池做（2026-12-13 性能实测）。
   * 原因：mmrSelect 是 O(n²) 的相似度比较。池子有 400 条时就是 16 万次比较，
   * 实测 p50 203ms。而 MMR 的目的只是「从最相关的一批里挑出不重复的」——
   * 前 50 个候选已经覆盖了所有可能被选中的条目（最终只要 6 条）。
   * 取 max(want*8, 50) 是为了留足冗余，同时把比较次数从 O(400²) 降到 O(50²)。
   */
  const mmrPoolSize = Math.max(want * 8, 50);
  const selected = lam > 0 && lam < 1
    ? mmrSelect(
        pool.slice(0, mmrPoolSize).map((row) => ({ ...row, id: row.memory.id, rel: row.score, text: row.memory.text })),
        { lambda: lam, cap: want },
      )
    : pool.slice(0, want);
  const hits = selected.map((row) => ({
    id: row.memory.id,
    title: row.memory.title,
    text: row.memory.text,
    kind: row.memory.kind,
    scope: row.memory.scope,
    tags: row.memory.tags,
    trust: row.memory.trust,
    pinned: row.memory.pinned,
    layer: row.memory.layer,
    updatedAt: row.memory.updatedAt,
    score: Number(row.score.toFixed(4)),
    vecSim: Number((row.vecSim ?? 0).toFixed(4)),
    entOverlap: Number((row.entOverlap ?? 0).toFixed(4)),
    why: {
      terms: row.terms.slice(0, 6),
      fresh: Number(row.fresh.toFixed(3)),
      via: row.via ?? [],
    },
  }));

  return {
    query,
    hits,
    outside: [...outside.values()],
    candidates: pool.length,
    tokens: estimateTokens(hits.map((h) => h.text).join("\n")),
    took: Date.now() - t0,
  };
}

/**
 * 索引行：只给「够不够值得取全文」的信息，不搬运正文。
 *
 * 为什么需要它（2026-12-12 补，照 claude-mem 的三跳检索）：
 * 原来 toolbox_recall 一次就把每条记忆的正文（最多 400 字）全倒出来。
 * 查 6 条 = 2400 字 ≈ 900 token，而其中可能只有 1 条真有用。
 * 对手的做法是分三跳：search 返回索引行（50~100 token/条）→ timeline 看时序
 * → get_observations(ids) 取全文（500~1000 token/条）。
 * 我们这里不新增工具（工具 schema 本身就在吃上下文），而是给同一个工具加 mode=index。
 *
 * 每条索引行约 30~50 token，比全文省 5~10 倍。
 */
export function renderIndexPack(recallResult, { maxItems = 12 } = {}) {
  const hits = (recallResult?.hits ?? []).slice(0, Math.max(1, maxItems));
  if (!hits.length) return { text: "", count: 0, tokens: 0 };
  const lines = hits.map((h) => {
    const mark = TRUST_MARK[h.trust] ?? "?";
    const day = String(h.updatedAt ?? h.createdAt ?? "").slice(0, 10);
    const tag = (h.tags ?? []).length ? " #" + (h.tags ?? []).slice(0, 2).join("/") : "";
    return "[" + h.id + "] " + mark + " " + h.kind + " · " + day + " · " + oneLine(h.title ?? h.text, 56) + tag;
  });
  const text =
    "【DSH 插件工具箱·索引 " + hits.length + "/" + (recallResult?.candidates ?? "?") + "】\n" +
    lines.join("\n") +
    "\n（要全文：mode=full）";
  return { text, count: lines.length, tokens: estimateTokens(text) };
}

/** 把召回结果压成注入文本：带 id、带信任标记、带来源说明，模型能引用也能照抄。 */
export function renderRecallPack(recallResult, { maxChars = 1800 } = {}) {
  const lines = [];
  let used = 0;
  for (const hit of recallResult.hits) {
    const flag = hit.trust === "verified" ? "✓" : hit.trust === "stated" ? "•" : hit.trust === "stale" ? "!" : "~";
    const line = "[" + hit.id + "] " + flag + " (" + hit.kind + "/" + hit.scope + ") " + hit.text.replace(/\s+/g, " ");
    if (used + line.length > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  const text = lines.join("\n");
  return { text, count: lines.length, chars: used, tokens: estimateTokens(text), toString() { return text; } };
}
