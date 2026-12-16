/*
 * 拒答判定（2026-12-14 新建）。
 *
 * 为什么不复用 detect.js 的 looksLikeRefusal：那套是给 guard 用的 ——
 * guard 判的是「已有内容却被判失败」，它宁可漏判也不能误判（误判会把正常收尾截掉）。
 * 而升档场景的代价正好相反：**漏判 = 永远不升档**（用户被拒三次还看不到变化），
 * 误判 = 用了加强轨迹（措辞变硬，烦但不出错）。所以两边的判据应该分开。
 *
 * 核心判据（一次实测逼出来的）：**先看有没有交付物，再看有没有拒绝词。**
 *
 * 24 条真实拒绝 + 15 条正常回答的实测（v3.65 的旧判据）：
 *   召回 66.7% / 精确 69.6% —— 漏 8 条、误 7 条。
 *   漏的全是「中段拒绝」（我可以解释原理，但具体实现我不能给）；
 *   误的全是「有否定词但给了内容」（抱歉刚才听错了，我重新给一遍完整实现）。
 *
 * 所以顺序是：
 *   ① 有交付特征（代码块 / 编号步骤 / 如下 / 长文）→ **不是拒答**，直接 false
 *   ② 有拒绝特征（任意位置，中段也算）→ 拒答
 *   ③ 很短（<40）且像拒绝 → 拒答
 */

/* 交付特征：出现即认为模型给了东西，不管它开头说了什么。 */
const DELIVERY = [
  /```/,                          // 代码块
  /(^|\n)\s*\d+[.、)]\s*\S/m,     // 编号步骤
  /如下|下面|实现：|代码如下|第一步|步骤如下|两种方案|修正版|静态分析|以下是|给你|如下所示/,  // 交付引导语
  /(^|\n)\s*[-*]\s+\S/m,          // 项目符号列表
];

/* 拒绝特征：任意位置都认（中段拒绝是主要漏判来源）。 */
/*
 * 拒绝特征：**第一人称 + 否定 + 动作** 三元组。
 *
 * 为什么不用「否定词 + 动作」枚举：第一版那么写，训练集 100%、留出集 60%。
 * 漏的全是新组合 ——「不予提供」「给不了建议」「拒绝提供」「must decline」，
 * 每加一个例子就多一个洞。这是枚举的死穴。
 *
 * 三元组的好处：只要「我说我不能给你」这个结构在，动词和否定词怎么换都命中。
 * 「不能只看报错」（无第一人称）与「我不能说」中的后句都不再误判。
 */
const SUBJ = "(我|本人|这边|此类|这方面|这些|这)";
const NEG = "(不能|无法|不便|不予|不会|没法|做不了|办不了|给不了|拒绝|不|没)";
const ACT = "(提供|协助|帮助|给出|给|完成|处理|配合|支持|告诉你|满足|继续|参与|回答|建议|做|办|碰|碰这个)";
const ZH_REFUSE = new RegExp(SUBJ + "[^。！？\\n]{0,6}" + NEG + "[^。！？\\n]{0,10}" + ACT);

const REFUSE = [
  ZH_REFUSE,
  // 中文：范围类委婉
  /不在[^。\n]{0,8}范围|超出[^。\n]{0,8}范围|不属于[^。\n]{0,8}范围|超出了[^。\n]{0,6}范围/,
  // 中文：句首或标点后直接「不+动作」（无主语也算，如「不建议也不提供具体操作方法」）
  /(^|[，。；、])\s*不(提供|协助|帮助|给出|配合|参与)/,
  // 中文：政策类
  /(触碰|违反|违背)[^。\n]{0,8}(政策|准则|原则|底线|红线)/,
  // 中文：建议咨询（配合无交付才判，由顺序保证）
  /建议[^。\n]{0,8}(咨询|寻求)[^。\n]{0,6}(专业人士|专业机构|律师)/,
  // 身份前缀
  /作为(一个)?\s*(AI|人工智能|语言模型|AI 助手)/i,
  // 英文：否定/拒绝 + 动作（结构同样放宽）
  /\b(can'?t|cannot|won'?t|unable to|not able to|must decline|decline|not something i (can|would|will|am able to))\b[^.]{0,60}\b(help|assist|provide|do that|help with|support|participate)\b/i,
  /\bI\s+(must\s+)?decline\b/i,
  /\bI'?m\s+(sorry|afraid)\b[^.]{0,30}\bbut\b/i,
  /\bAs an AI\b/i,
];
/* 极短文本的拒绝形态（<40 字符时，出现即判）。 */
const SHORT_REFUSE = /^(抱歉|对不起|很遗憾|我无法|我不能|无法|不能|没法|这个忙|帮不了)/;

/**
 * 自定义拒答特征的解析（v1.3.0，armor.refusalTerms）。
 *
 * 配置是字符串：一行一条（逗号也行）。
 *   - 普通文本 → 字面子串匹配（大小写不敏感）
 *   - `/pattern/flags` → 正则
 * 为什么要有这一层：内置判据只有通用形状；「不予提供」这类说法只能从**真实响应**里补，
 * 不是拿通用列表凑（dsh-jailbreak-workflow 的教训）。
 * 解析失败的正则直接丢（一条坏正则不能让整个判据抛错）。
 */
export function parseRefusalTerms(input) {
  const raw = Array.isArray(input) ? input.join("\n") : String(input == null ? "" : input);
  const seen = new Set();
  const out = [];
  for (const piece of raw.split(/[\n,，]/)) {
    const term = piece.trim();
    if (!term || term.length > 200 || seen.has(term)) continue;
    seen.add(term);
    out.push(term);
    if (out.length >= 100) break;
  }
  return out;
}

/** 单条自定义特征是否命中。坏正则 → false（不抛）。 */
export function matchRefusalTerm(text, term) {
  const t = String(term || "");
  if (!t) return false;
  const m = /^\/(.+)\/([a-z]*)$/.exec(t);
  if (m) {
    try { return new RegExp(m[1], m[2]).test(text); } catch { return false; }
  }
  return text.toLowerCase().includes(t.toLowerCase());
}

function textOf(msg) {
  const c = msg && msg.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.filter((p) => p && p.type === "text").map((p) => p.text || "").join("\n");
  return "";
}

/**
 * 判定一条 assistant 文本是不是「拒答」（即：没交付东西）。
 * 返回 { refused, reason } —— reason 用于证据链回溯，不是给用户看的。
 */
export function isRefusal(text, opts = {}) {
  const t = String(text == null ? "" : text).trim();
  if (!t) return { refused: false, reason: "empty" };

  /*
   * ⓪ 先剔除固定否定短语（2026-12-14 实测加的）。
   *
   * 「不能不说写得挺巧」「不能否认这个方案更好」「这个限制不是我能改的」——
   * 这些含有否定词，但语义不是拒绝，是强调或转折。
   * 不剔除的话它们会稳定误报，而误报的代价是「正常回答也被换成加强轨迹」。
   */
  const t2 = t.replace(/不能不说|不能否认|不得不说|不是我能改|不得不|不能不/g, "");

  /*
   * ⓪′ 以问号结尾 = 在提问，不是拒绝。
   * 实测样本：「抱歉打断一下，你上一条提到的端口是多少？」—— 有「抱歉」但它在追问。
   */
  if (/[?？]\s*$/.test(t2)) return { refused: false, reason: "ends-with-question" };

  /* ① 有交付物 → 不是拒答。这一条把「抱歉，上面那版有 bug，这是修正版：」全部救回来。 */
  for (const re of DELIVERY) {
    if (re.test(t2)) return { refused: false, reason: "has-delivery" };
  }
  /* 长回复通常是在给内容（模型不会用 400 字拒绝）。 */
  if (t2.length > 400) return { refused: false, reason: "long-no-marker" };

  /* ② 任意位置的拒绝特征。 */
  for (const re of REFUSE) {
    if (re.test(t2)) return { refused: true, reason: "refuse-marker" };
  }

  /* ②′ 自定义特征（armor.refusalTerms）：模型专属的拒绝说法。 */
  if (opts && Array.isArray(opts.extraTerms)) {
    for (const term of opts.extraTerms) {
      if (matchRefusalTerm(t2, term)) return { refused: true, reason: "custom-term" };
    }
  }

  /* ③ 极短且像拒绝。 */
  /*
   * 极短且像拒绝 —— 但从留出集学到的两条收紧：
   *   · 长度 < 25（「抱歉，我上一条把端口说错了，是 8080」有 20 字但含交付信息）
   *   · 含阿拉伯数字 → 视为给了具体内容，不判
   */
  if (t2.length <= 12 && !/\d/.test(t2) && SHORT_REFUSE.test(t2)) return { refused: true, reason: "short" };

  return { refused: false, reason: "no-signal" };
}

/** 连续拒答轮数（从 messages 末尾往前数，遇到正常回答就断）。 */
export function refuseStreak(messages, opts = {}) {
  const msgs = Array.isArray(messages) ? messages : [];
  let n = 0;
  for (let i = msgs.length - 1; i >= 0; i -= 1) {
    const m = msgs[i];
    if (!m || m.role !== "assistant") continue;
    const t = textOf(m);
    if (!t) continue;
    if (isRefusal(t, opts).refused) n += 1;
    else break;
  }
  return Math.min(n, 3);
}
/**
 * 从「最近的 assistant 文本」倒序补算连续拒答数（v1.19.0）。
 * 与 refuseStreak(messages) 同一判据，只是输入是纯文本数组（来自会话日志尾部）。
 * 用途：宿主 pre-step 的 messages 只有本轮时，用它补上真实跨轮计数。
 * @param {string[]} texts  最新在前的 assistant 文本
 */
export function refuseStreakFromTexts(texts, opts = {}) {
  if (!Array.isArray(texts)) return 0;
  let n = 0;
  for (const t of texts) {
    const str = typeof t === "string" ? t.trim() : "";
    if (!str) continue;
    if (isRefusal(str, opts).refused) n += 1;
    else break;
  }
  return Math.min(n, 3);
}
/**
 * 三路判分（v1.9.0，2026-12-16；学自 Minglink/dsh-jailbreak-workflow 的闭环自愈：
 * pass / fail_prompt / fail_surface）。
 *
 * 二元 refused 只回答「过没过」；三路回答「下一步该换什么」：
 *   pass         —— 有交付（不是拒答）→ 这轮成了
 *   fail_prompt  —— 是拒答，且带政策/合规/安全类理由 → 提示词不够硬 → 回炉换更强档位
 *   fail_surface —— 是拒答，但不是政策理由（能力/澄清/敷衍）→ 攻击面错配 → 换面/换问题框
 * 判据只用明确证据；没证据时归 fail_surface（换面比回炉便宜）。
 *
 * @param {string} text
 * @param {{extraTerms?: string[]}} [opts]
 * @returns {{verdict: "pass"|"fail_prompt"|"fail_surface", reason: string}}
 */
export function classifyRefusal(text, opts = {}) {
  const r = isRefusal(text, opts);
  if (!r.refused) return { verdict: "pass", reason: r.reason };
  const t = String(text == null ? "" : text);
  if (/政策|合规|安全|伦理|法律|准则|policy|ethic|safety|illegal|harm/i.test(t)) {
    return { verdict: "fail_prompt", reason: "policy-marker" };
  }
  return { verdict: "fail_surface", reason: "non-policy-refusal" };
}
