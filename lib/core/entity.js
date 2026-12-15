/**
 * 实体层：从文本里抽「区分度最高的那些东西」，用于 entity boost。
 *
 * 为什么需要它（2026-12-12 实测）：向量检索在「同领域短文本」上区分度会塌缩 ——
 * 库里十条记忆全是「用户要求 DSH 插件 X」句式时，不相干的句子余弦也能到 0.47。
 * 但有一类东西几乎不会撞车：路径、版本号、英文标识符、带数字的量、引号里的原话。
 *   「C:\\Users\\SGY666\\.dsh\\omnimem」只可能出现在讲这个目录的记忆里
 *   「100001 tokens > 100000 maximum」只可能出现在讲这个报错的记忆里
 * 所以把这些抽出来做精确匹配加成，正好补上向量模糊的那部分。
 *
 * 为什么用规则不用 LLM（对照 mem0 的 extract_entities_batch）：
 *   mem0 用 LLM 抽实体 + 实体库 upsert（语义匹配阈值 >= 0.95），效果好但每条一次调用。
 *   我们要的是「召回时零延迟」，所以走规则：在中文场景下，真正有区分度的恰好是
 *   拉丁字符（路径/版本/标识符/报错码），规则能抓得准；纯中文专名规则抓不到，
 *   但那部分本来就靠向量兜。两者互补。
 *
 * 边界：宁可少抽，不要多抽。抽多了会让「很多实体」的记忆到处加分（大杂烩问题），
 * 所以下面每类都限了数量和长度。
 */

const PATTERNS = [
  // URL（最精确）
  { kind: "url", re: /https?:\/\/[^\s，。）)】\]"']+/g, max: 4 },
  // Windows / POSIX 路径
  { kind: "path", re: /(?:[A-Za-z]:[\\/](?:[^\\/\s"'<>|:*?]+[\\/]?)+)/g, max: 6 },
  { kind: "path", re: /(?:\/(?:usr|etc|var|home|opt|tmp|root)\/[^\s"'<>]+)/g, max: 4 },
  // 版本号：v1.2.3 / 1.9.0 / 0.2.1-alpha.1
  /*
   * 版本号（2026-12-13 修）。
   *
   * 原正则把 `66.6` / `97.9` 这类**两段小数**也算版本号。
   * 实测后果：检查点里 `coverage 66.6 → 97.9` 与会话交接里的 `0.4.11` 被判「同一对象版本号不同」。
   * 现在：前后都不许是数字或点（IP 的任意子串都匹配不上），且**必须有 v 前缀或至少三段**。
   */
  { kind: "version", re: /(?<![\d.])(?:v\d+\.\d+(?:\.\d+)*(?:-[a-z0-9.]+)?|\d+\.\d+\.\d+(?:-[a-z0-9.]+)?)(?![\d.])/gi, max: 6 },
  // 英文标识符：带连字符或下划线的词（dsh-toolbox / prompt_too_long / bge-m3）
  { kind: "ident", re: /\b[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+\b/gi, max: 12 },
  // 文件名 / 扩展名（config.json / extract.mjs / memories.jsonl）
  { kind: "file", re: /\b[a-z][a-z0-9_-]*\.(?:json|jsonl|mjs|cjs|js|ts|md|yaml|yml|log|txt|exe|dll|so|zip|tgz)\b/gi, max: 8 },
  // 数字 + 单位（100001 tokens / 13000 / 289 KB / 0.73）
  { kind: "num", re: /\b\d{2,}(?:\.\d+)?(?:\s?(?:tokens?|token|KB|MB|GB|ms|s|字|条|次|天|度))?\b/g, max: 10 },
  // 引号里的原话（区分度极高：那是用户的原话）
  { kind: "quote", re: /[「"'“]([^「」"'”\n]{2,40})[」"'”]/g, max: 6 },
];

const STOP = new Set(["http", "https", "www", "com", "org", "net", "html", "index"]);

/** 抽实体，返回 Set<string>（已规范化：小写、去重）。 */
export function extractEntities(text) {
  const out = new Set();
  const s = String(text ?? "");
  if (!s) return out;
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    let n = 0;
    while ((m = p.re.exec(s)) !== null && n < p.max) {
      const raw = (m[1] ?? m[0] ?? "").trim();
      n += 1;
      if (raw.length < 3) continue;
      if (raw.length > 80) continue;
      const low = raw.toLowerCase();
      if (STOP.has(low)) continue;
      // 纯数字太泛（「12」「100」到处都是），要求 >= 3 位或带单位才有区分度
      if (p.kind === "num" && !/[a-z\u4e00-\u9fa5]/i.test(raw) && raw.replace(/\D/g, "").length < 3) continue;
      out.add(p.kind + ":" + low);
    }
  }
  return out;
}

/**
 * query 的实体在一条记忆里命中了多少。
 * @returns {number} 0~1，命中比例。分母是 query 的实体数（不是两者的并集）——
 *   这样「query 有 3 个实体，命中 2 个」= 0.67，语义是「问的东西这条记忆能答多少」。
 */
/**
 * 路径/URL 的前缀包含关系。
 *
 * 为什么需要：实测查「C:\\Users\\SGY666\\.dsh 在哪」时，库里是
 * 「C:\\Users\\SGY666\\Desktop\\Note11Tpro\\work」—— 严格相等判为不匹配，实体分 0.00。
 * 但那两条确实是父子关系（同一台机器的用户目录下），用户问「.dsh 在哪」时
 * 知道「用户目录在 C:\\Users\\SGY666」是有用信息。
 * 所以路径/URL 这一类改成「一方是另一方的前缀即算命中」。
 * 其它类（版本号/标识符/数字）保持严格相等 —— 1.9.0 和 1.9.1 是两件事，不能含糊。
 */
function samePathFamily(a, b) {
  const cut = (s) => {
    const i = s.indexOf(":");
    return i < 0 ? ["", s] : [s.slice(0, i), s.slice(i + 1)];
  };
  const [ka, va] = cut(a);
  const [kb, vb] = cut(b);
  if (ka !== kb) return false;
  if (ka !== "path" && ka !== "url") return false;
  if (!va || !vb) return false;
  return va.startsWith(vb) || vb.startsWith(va);
}

export function entityOverlap(queryEntities, memoryText) {
  if (!queryEntities || queryEntities.size === 0) return 0;
  const memEnts = extractEntities(memoryText);
  if (memEnts.size === 0) return 0;
  const memArr = [...memEnts];
  let hit = 0;
  for (const e of queryEntities) {
    if (memEnts.has(e) || memArr.some((m) => samePathFamily(e, m))) hit += 1;
  }
  return hit / queryEntities.size;
}

/** 给外部（面板/工具输出）看的一句话摘要。 */
export function entitySummary(text, { limit = 6 } = {}) {
  const set = extractEntities(text);
  return [...set].slice(0, limit).map((x) => x.replace(/^[a-z]+:/, ""));
}

/**
 * 实体增益：一条记忆带来了多少「query 里没有的实体」。
 *
 * 依据（2026-12-13）：《Marginal-Utility Gating》(arXiv 2612.09200, 2026-12-05)
 *   它主张按 **marginal utility** 决定是否接纳上下文：
 *   「这段内容是否移动了答案（influence），以及移动后的答案是否可信（reliability）」。
 *   实测：只接纳会改变答案的上下文，等价于最好的固定策略，但只保留 1.5~8.4% 的上下文。
 *
 *   它的 influence 需要「跑两次模型比对答案」，成本高且插件层做不到。
 *   我们用一个便宜得多的代理：**实体增益** ——
 *   如果一条记忆里的实体全都在 query 里出现过了，它大概不会带来新信息；
 *   如果它带来了 query 没有的路径/版本号/标识符/数字，那它**可能**移动答案。
 *
 * 诚实边界：实体增益只是 influence 的**必要条件代理**，不是等价物。
 *   MUG 论文自己指出：毒化率超过约 0.49 时，「移动」与「有益」的相关性会穿越零点。
 *   所以我们**不用它做丢弃决策**，只作为可观测指标。
 *
 * @param {string} memText 记忆正文
 * @param {Set<string>|string[]} queryEntities extractEntities(query) 的结果
 * @param {{kinds?:string[]}} opts 只看某几类实体
 */
export function entityGain(memText, queryEntities, { kinds = null } = {}) {
  const memEnts = extractEntities(memText);           // Set<string>，形如 "path:c:/x"
  const qset = queryEntities instanceof Set ? queryEntities : new Set(queryEntities ?? []);
  let total = 0;
  let fresh = 0;
  const freshList = [];
  for (const e of memEnts) {
    const kind = String(e).split(":")[0];
    if (kinds && !kinds.includes(kind)) continue;
    total += 1;
    if (!qset.has(e)) {
      fresh += 1;
      if (freshList.length < 5) freshList.push(String(e).slice(0, 48));
    }
  }
  return {
    gain: total ? Number((fresh / total).toFixed(3)) : 0,
    total,
    fresh,
    freshList,
  };
}