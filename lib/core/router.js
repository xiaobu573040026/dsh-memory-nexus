/**
 * 按 query 路由检索策略。
 *
 * 依据（2026-12-13）：《Different Strokes for Different Folks: Memory Transformation Routing
 * for LLM Agents》(arXiv 2612.10320, 2026-12-07)
 *
 *   它指出：现有的记忆变换（整合 / 增强 / 关系结构化）**互补** ——
 *   每一种都改善一些查询、损害另一些，**没有一个始终占优**。
 *   所以它做 MemRx：按 query 选记忆视图，用「探针检索得到的记忆状态信号」估计每个视图的效用。
 *
 * 我们的对应物是三个检索旋钮：
 *   · fusion = weighted | rrf      （基础分怎么算）
 *   · vectorWeight                （语义占多少）
 *   · entityWeight                （精确实体占多少）
 *
 * 它们也是互补的：
 *   · 短词查询（「bge-m3」）—— BM25 + 实体最准，向量会引入噪声
 *   · 自然语言长句（「上次那个部署的事情是怎么定的」）—— 向量才是主力，词面几乎不命中
 *   · 带路径/版本/报错码（「prompt_too_long 100001」）—— 实体权重必须顶上去
 *
 * 所以这里做一个**规则式路由**（不做它那套探针 + 监督学习，那需要训练数据）：
 *   看 query 的形状，给出这三个旋钮的取值 + 一条可解释的理由。
 *
 * 边界：规则路由是近似，不是最优。它的价值在于「不再用一个固定配置打所有查询」，
 *   而不是「每类查询都调到最优」。用户可以在 config 里关掉（recall.autoRoute=false）。
 */
import { extractEntities } from "./entity.js";

/** 中文/日文的字符占比（用于判断是不是自然语言长句）。 */
function cjkRatio(s) {
  const t = String(s ?? "");
  if (!t) return 0;
  const cjk = (t.match(/[\u4e00-\u9fa5\u3040-\u30ff]/g) ?? []).length;
  return cjk / t.length;
}

/**
 * @param {string} query
 * @returns {{shape:string, fusion:string, vectorWeight:number, entityWeight:number, reason:string}}
 */
export function routeQuery(query) {
  const q = String(query ?? "").trim();
  const len = q.length;
  const ents = extractEntities(q);
  const entKinds = new Set([...ents].map((e) => String(e).split(":")[0]));
  const hasStructured = ["path", "url", "version", "file", "ident"].some((k) => entKinds.has(k));
  const hasNum = entKinds.has("num");
  const cjk = cjkRatio(q);

  // ① 带路径/版本/标识符/报错码：实体是最高信号，词面次之，向量只做补充
  if (hasStructured) {
    return {
      shape: "structured",
      fusion: "weighted",
      vectorWeight: 0.25,
      entityWeight: 0.55,
      reason: "query 含结构化实体（路径/版本/标识符），精确匹配优先",
    };
  }

  // ② 短查询（<=8 字）且没有实体：BM25 在中文短查询上最可解释，向量容易飘
  if (len <= 8 && ents.size === 0) {
    return {
      shape: "short",
      fusion: "weighted",
      vectorWeight: 0.30,
      entityWeight: 0.30,
      reason: "短查询，词面信号足够且更可解释",
    };
  }

  // ③ 自然语言长句（>=16 字且中文为主）：语义是主力，词面几乎不命中
  if (len >= 16 && cjk > 0.5) {
    return {
      shape: "natural",
      fusion: "weighted",
      vectorWeight: 0.60,
      entityWeight: 0.20,
      reason: "自然语言长句，语义检索是主力",
    };
  }

  // ④ 只有数字（「100001」这种）：数字实体的区分度极高
  if (ents.size > 0 && hasNum && len <= 20) {
    return {
      shape: "numeric",
      fusion: "weighted",
      vectorWeight: 0.30,
      entityWeight: 0.50,
      reason: "查询以数字为主，数字实体区分度最高",
    };
  }

  // ⑤ 其余：均衡配置
  return {
    shape: "default",
    fusion: "weighted",
    vectorWeight: 0.45,
    entityWeight: 0.35,
    reason: "均衡配置",
  };
}

/** 给面板/测试用：路由结果的一行说明。 */
export function describeRoute(r) {
  return r.shape + " · 向量 " + r.vectorWeight + " / 实体 " + r.entityWeight + " · " + r.reason;
}