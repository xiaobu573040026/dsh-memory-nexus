/**
 * 矛盾检测：找出「同主体、不同值」的两条记忆。
 *
 * 依据（2026-12-13）：《Temporal Validity in Retrieval Memory: Eliminating Stale-Fact Errors》
 * （arXiv 2606.26511）—— RAG 给 agent 一堆积累的知识，但**没有时间模型**；
 * 一条事实变了之后，旧的那条仍会被检索出来，于是 agent 拿过期事实做决策。
 * 加上 SodaMem (arXiv 2608.08055) 的表述：「必须记住**当前**为真的，而不只是曾经说过的」。
 *
 * 我们已有的机制：
 *   · `supersedes` —— 新条目推翻旧条目，但**要人手标**
 *   · `expiresAt` —— 到期自动失效，但**要人手设**
 *   · `trust: stale` —— 标记为可能过期，也是人手
 * 缺的是：**没人发现「这两条互相矛盾」**。于是库里同时躺着 100K 与 1M 两份窗口配置，
 * recall 时两条都返回，模型随便挑一条 —— 挑错就是过期事实。
 *
 * 为什么用实体而不是向量判断矛盾：
 *   向量只能告诉你「像不像」，不能告诉你「值一样不一样」。
 *   两条「上下文窗口是 X」的句子余弦可能 0.98，一个是 100K 一个是 1M，向量完全分不出来。
 *   而实体里的 num/path/version/ident 是**精确值**，直接比就能判「同主体、不同值」。
 *
 * 边界（宁可少报，不要误报）：
 *   · 只在**共享至少一个非数字实体**时才算同主体（否则「3 条记忆」与「5 个文件」会被误判）
 *   · 两边都必须**有数字**且**不相等**才算值冲突
 *   · 只报「可能矛盾」，**不自动 supersede** —— 自动推翻的代价太大，交给人决定
 */
import { extractEntities } from "./entity.js";

/**
 * 抽实体并分成两桶：非数字实体（定主体）、数字实体（定值）。
 */
/*
 * 【2026-12-13 修】extractEntities 返回的是 **Set<string>**，元素形如 "num:100k" / "path:c:\\users\\sgy666"，
 * 不是 {kind, value} 数组。第一版按数组遍历，`for (const e of set)` 拿到的每个 e 是字符串，
 * 于是 `e?.kind` 恒为 undefined → 所有实体都归进 subjects 的 empty 分支 → 全部判「无共同主体」。
 * 而且喂给 `JSON.stringify(Set)` 会打印成 `{}` —— 那个 `{}` 让我先误以为是空对象。
 */
function buckets(text) {
  const set = extractEntities(text); // Set<string> "kind:value"
  const subjects = new Set();
  const numbers = new Set();
  /** kind → 值集合（版本号冲突要用：v2.9.0 与 v2.9.1 是同一软件的两次版本） */
  const byKind = new Map();
  if (!set || typeof set[Symbol.iterator] !== "function") return { subjects, numbers };
  for (const item of set) {
    const s = String(item ?? "");
    const cut = s.indexOf(":");
    if (cut <= 0) continue;
    const kind = s.slice(0, cut);
    const value = s.slice(cut + 1);
    if (!value) continue;
    /*
     * 【2026-12-13 修】version 不再进 subjects。
     *
     * 实测误报 21 对：`shared` 里是 ["version:0.6.1","version:0.7.0"] ——
     * **版本号本身被当成了「共同主体」**，于是 `shared.length > 0` 恒成立，
     * 任意两条提到不同版本号的记忆都判「同一对象版本号不同」。
     *
     * 而「同一软件的两个版本」这件事由 byKind.get("version") 单独处理，
     * 那里的前提是**有真正的共同主体**（软件名），不靠版本号自己给自己作证。
     */
    if (kind === "num") numbers.add(value);
    else if (kind !== "version") subjects.add(value);
    if (!byKind.has(kind)) byKind.set(kind, new Set());
    byKind.get(kind).add(value);
  }
  return { subjects, numbers, byKind };
}

/*
 * 中文二元组（2026-12-13 加）：补 entity.js 的边界。
 *
 * entity.js 只抽拉丁字符类的实体（path/version/ident/num/quote），
 * 纯中文主体抽不到 —— 实测 `数据库端口 5432` 抽出来是空集。
 * 于是「数据库端口 5432」与「数据库端口 3306」判不出矛盾，而这明显是矛盾。
 *
 * 兜底方案：字符二元组的 Jaccard 相似度。中文没有空格分词，二元组是最稳的近似：
 *   「数据库端口 5432」→ 数据库/据库端/库端口/... + 数字
 *   「数据库端口 3306」→ 同样的中文二元组 + 不同数字
 *   中文部分几乎全重叠 → Jaccard 高 → 同主体；数字不同 → 值冲突。
 *
 * 阈值 0.5 的理由：低于它多半是「都提到端口」这类泛泛相关，不是同一件事。
 */
function charBigrams(text) {
  /*
   * 【2026-12-13 修】先剥离数字再切二元组。
   *
   * 实测失败：`数据库端口 5432` → 数据/据库/库端/端口/口5/54/43/32（8 个，数字占一半），
   * 与 `数据库端口 3306` 的交集只有 4 个 → Jaccard 4/12 = 0.33，判不出。
   * 数字本来就该由 rawNumbers 单独比，不该参与「主体是否相同」的计算。
   */
  /*
   * 剥离「数字 + 紧跟的单位后缀」，再切二元组。
   *
   * 【2026-12-13 修】只剥 \d+ 会留下单位字母：
   *   「上下文窗口改成 100K」→ 剥成 "上下文窗口改成K"（7 个二元组，含 "成k"）
   *   「上下文窗口应该是 1000000」→ "上下文窗口应该是"（7 个）
   *   共享 4 个 → 4/7 = 0.57 < 0.6，判不出。
   * 单位（K/M/G/s/ms/个/条/秒…）本来就属于数值，不属于主体。
   */
  const s = String(text ?? "")
    .replace(/\d+(?:\.\d+)?\s*[a-zA-Z]*/g, "")
    .replace(/[\s\p{P}]/gu, "")
    .toLowerCase();
  const set = new Set();
  for (let i = 0; i + 2 <= s.length; i += 1) set.add(s.slice(i, i + 2));
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/*
 * containment：共享二元组数 / 较短者二元组数。
 *
 * 为什么不用 Jaccard：长度差一点 Jaccard 就掉得很快。
 *   「上下文窗口改成」(6) vs 「上下文窗口应该是」(7) 共享 4 个 →
 *     Jaccard 4/9 = 0.44（判不出）
 *     containment 4/6 = 0.67（判出）
 * 语义上我们要问的是「短的那句的主体是否被长句包含」，不是「两句话有多像」。
 */
function containment(a, b) {
  if (!a.size || !b.size) return 0;
  const small = a.size <= b.size ? a : b;
  const big = a.size <= b.size ? b : a;
  let inter = 0;
  for (const x of small) if (big.has(x)) inter += 1;
  return inter / small.size;
}

/**
 * 提取「可能是数值断言」的数字。
 *
 * 【2026-12-13 修】第一版是「提取所有数字」——在生产库上导致 10/10 误报：
 *   · `SGY666` 里的 666 被当成数值
 *   · `2026-11-27` 的日期被当成数值
 *   · `127.0.0.1` 的 IP 被当成版本号
 *   · `66.6/97.9` 的实验数据被当成版本号
 * 于是「检查点 O-012」（含实验数据）与 9 条会话交接（含 IP/日期）被判成互相矛盾。
 *
 * 现在的做法：先删掉已知的「数字但不是数值断言」的形态，再提取。
 * 宁可漏报不误报 —— 误报会让人不再看这个功能，那等于没有。
 */
function rawNumbers(text) {
  const cleaned = String(text ?? "")
    /* 日期时间：2026-11-27 / 2026/11/27 / 17:30 / 2026-11-27T08:46:36 */
    .replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T ]\d{1,2}:\d{1,2}(?::\d{1,2})?)?/g, " ")
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ")
    /* IP：127.0.0.1 / 192.168.1.1 */
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, " ")
    /* 标识符里的数字：SGY666 / session-abc123 / v3 之后由版本正则单独处理 */
    .replace(/[A-Za-z_][\w-]*\d+[\w-]*/g, " ")
    /* 十六进制 / 哈希：**必须含字母**，否则纯数字会被误删 */
    /* 【2026-12-13 修】第一版是 /\b[0-9a-f]{7,}\b/，把 `1000000`（7 位纯数字）当哈希删掉了 —— */
    /* 于是 `上下文窗口改成 100K` vs `1000000` 的用例失败（rawNumbers(b) 返回空）。 */
    /* 现在要求：至少 8 位且**至少含一个 a-f 字母**（真正的哈希/十六进制都有字母）。 */
    .replace(/\b(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi, " ")
    /* 比例与区间：66.6/97.9 这类斜杠连写，多半是两组实验数据而非一个值 */
    .replace(/\d+(?:\.\d+)?\/\d+(?:\.\d+)?/g, " ")
    /* Windows 路径里的盘符与目录数字 */
    .replace(/[A-Za-z]:\\[^\s]*/g, " ");
  const list = cleaned.match(/\d+(?:\.\d+)?/g) ?? [];
  return [...new Set(list)];
}

/**
 * 判断两条记忆是否矛盾。
 *
 * @returns {{conflict:boolean, shared:string[], numbersA:string[], numbersB:string[], why:string}|null}
 *   两者没有共同主体时返回 null（不是「不矛盾」，是「无从判断」）。
 */
export function detectConflict(textA, textB) {
  const a = buckets(textA);
  const b = buckets(textB);
  const shared = [...a.subjects].filter((s) => b.subjects.has(s));

  /*
   * 版本号冲突（2026-12-13 补）。
   *
   * 实测漏判：`DSH v2.9.0 修了注入` 与 `DSH v2.9.1 修了注入` 判「无共同主体」——
   * 因为 version 实体本身就在 subjects 里，两边是 `version:v2.9.0` 与 `version:v2.9.1`，**不相等**。
   * 但同一个软件的两个版本号，语义上就是冲突的（同一个东西不能既是 A 版又是 B 版）。
   * 所以对 `version` 这一类单独处理：同 kind 但值不同 → 判冲突。
   *
   * 为什么只放开 version，不放 path/ident：
   *   两个不同路径（c:\\a 与 c:\\b）常常只是两个不同文件，不是矛盾；
   *   而两个不同版本号指向同一个东西，必然有一个是过期的。
   */
  /*
   * 【2026-12-13 修】version 判定原来只看「两边都有 version 实体且值不同」就判矛盾，
   * **完全不看是不是同一个软件** —— 于是在生产库上把「检查点里的实验数据」和「会话交接里的 IP」
   * 判成「同一对象的版本号不同」。
   *
   * 现在要求：**必须有共同的非版本主体**（shared.length > 0）才认为在说同一个对象。
   * 否则 v2.9.0 与 v1.0.0 分属两个项目，本来就不该算矛盾。
   */
  const vA = a.byKind.get("version");
  const vB = b.byKind.get("version");
  if (vA && vB && vA.size && vB.size && shared.length > 0) {
    const la = [...vA];
    const lb = [...vB];
    const same = la.length === lb.length && la.every((v) => vB.has(v));
    if (!same) {
      return {
        conflict: true,
        shared: la.map((v) => "version:" + v),
        numbersA: la.slice(0, 4),
        numbersB: lb.slice(0, 4),
        why: "同一对象的版本号不同：" + la.slice(0, 2).join("/") + " vs " + lb.slice(0, 2).join("/"),
      };
    }
  }

  /*
   * 中文兜底（2026-12-13 加）。实体判不出主体时，用字符二元组再试一次。
   * 覆盖 `数据库端口 5432` vs `3306` 这类纯中文 + 数字的场景。
   */
  /*
   * 【2026-12-13 修】中文兜底加长度上限。
   *
   * 会话交接摘要有 4000 字，两两对比时中文二元组很容易过 0.6 ——
   * 因为它们都含「会话」「时间」「用户」「要求」这类高频词。
   * 这类长文本本来就不适合做「两两数值对比」，直接跳过。
   */
  /*
   * 【2026-12-13 修】长文本直接判「无从判断」，不做任何两两数值对比。
   *
   * 第一版写的是 `if (!shared.length && !tooLong)` —— 只跳过了中文兜底，
   * 但**长文本仍然落到后面的实体判定**，而那里不检查 shared。
   * 实测后果：160 对误报（检查点 O-012 的实验数据 vs 9 条会话交接摘要）。
   *
   * 长文本（>300 字）多是会话交接摘要、检查点，里面混着日期/编号/实验数据/IP，
   * 任何「数字不同就矛盾」的判据都会炸。这类矛盾该靠人/LLM 发现，不该靠正则。
   */
  const tooLong = String(textA ?? "").length > 300 || String(textB ?? "").length > 300;
  if (tooLong) return null;

  if (!shared.length) {
    const jac = containment(charBigrams(textA), charBigrams(textB));
    const rnA = rawNumbers(textA);
    const rnB = rawNumbers(textB);
    const sameRaw = rnA.length === rnB.length && rnA.every((n) => rnB.includes(n));
    if (jac >= 0.6 && rnA.length && rnB.length && !sameRaw) {
      return {
        conflict: true,
        shared: ["中文二元组相似度 " + jac.toFixed(2)],
        numbersA: rnA.slice(0, 4),
        numbersB: rnB.slice(0, 4),
        why: "表述高度相似（" + jac.toFixed(2) + "）但数值不同：" + rnA.slice(0, 2).join("/") + " vs " + rnB.slice(0, 2).join("/"),
      };
    }
    return null;
  }

  const numsA = [...a.numbers];
  const numsB = [...b.numbers];
  /*
   * 【2026-12-13 修】加 `shared.length > 0`。
   *
   * 原来只要求「两边都有数字且不同」就判矛盾 —— **完全不要求是同一个主体**。
   * 于是「检查点里的 012/569」与「会话交接里的 390/2026」被判成矛盾（shared 是空数组）。
   * 这是 160 对误报的最后一层原因。
   */
  const sameNumbers = numsA.length === numsB.length && numsA.every((n) => b.numbers.has(n));
  if (shared.length > 0 && numsA.length && numsB.length && !sameNumbers) {
    return {
      conflict: true,
      shared: shared.slice(0, 4),
      numbersA: numsA.slice(0, 4),
      numbersB: numsB.slice(0, 4),
      why: "同主体（" + shared.slice(0, 2).join("/") + "）但数值不同：" + numsA.slice(0, 2).join("/") + " vs " + numsB.slice(0, 2).join("/"),
    };
  }

  // 同主体、数字相同或没有数字 → 不判矛盾（可能只是两条描述同一件事的记忆）
  return {
    conflict: false,
    shared: shared.slice(0, 4),
    numbersA: numsA.slice(0, 4),
    numbersB: numsB.slice(0, 4),
    why: "同主体但值可比（不明显矛盾）",
  };
}

/**
 * 在一批候选里找与 text 矛盾的条目。
 *
 * @param {string} text 新写入的正文
 * @param {Array<{id:string,text:string}>} pool 候选（一般是 store.live()）
 * @param {{limit?:number}} opts
 * @returns {Array<{id:string, why:string, numbersA:string[], numbersB:string[]}>}
 */
export function findConflicts(text, pool, opts = {}) {
  const limit = Math.max(1, Math.min(10, Number(opts.limit) || 3));
  const out = [];
  for (const mem of pool ?? []) {
    if (!mem || !mem.text || mem.text === text) continue;
    const r = detectConflict(text, mem.text);
    if (r && r.conflict) {
      out.push({ id: mem.id, why: r.why, numbersA: r.numbersA, numbersB: r.numbersB });
      if (out.length >= limit) break;
    }
  }
  return out;
}