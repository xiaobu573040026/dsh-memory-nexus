/**
 * 文本工具：分词、token 估算、哈希、时间。
 *
 * 全部零依赖。这里每个函数都被检索/注入/预算三条路径共用，
 * 所以「估算口径」只允许存在这一份 —— 面板显示的水位和注入时用的预算
 * 必须是同一个数，否则用户看到的 60% 和实际裁掉的 60% 会对不上。
 */

/** 中日韩统一表意文字（含扩展 A、兼容区、日文汉字/假名、韩文） */
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

/**
 * 保守的 token 估算。
 *
 * 为什么不用「字符数 / 4」：那是英文经验值。中文一个字在 BPE 里通常 1~2 token，
 * 用 /4 会把中文上下文的实际占用低估 4~6 倍 —— 预算条显示 20% 的时候可能已经过半。
 *
 * 口径（可复现，不神秘）：
 *   - CJK 字符：0.9 token/字
 *   - 拉丁单词：1.3 token/词（含空格与标点的均摊）
 *   - 其他（数字、符号、空白）：0.25 token/字符
 * 这是估算，不是分词器的真实输出。面板与文档都必须把它标成「估算」。
 */
export function estimateTokens(input) {
  const s = String(input ?? "");
  if (!s) return 0;
  let cjk = 0;
  let latinWords = 0;
  let other = 0;
  let inWord = false;
  for (const ch of s) {
    if (CJK.test(ch)) {
      cjk += 1;
      inWord = false;
    } else if (/[A-Za-z0-9_]/.test(ch)) {
      if (!inWord) latinWords += 1;
      inWord = true;
    } else {
      other += 1;
      inWord = false;
    }
  }
  return Math.max(1, Math.ceil(cjk * 0.9 + latinWords * 1.3 + other * 0.25));
}

/**
 * 分词：检索侧的倒排用。
 *
 * 中文没有空格，所以用「二元组」而不是「单字」：
 * 单字会让「记忆」「记录」「记住」三个词全挤在「记」上，召回精度崩掉；
 * 二元组能把它们分开，代价只是索引大一点。
 * 英文按词，统一小写，长度 >= 2 才留（丢掉 a / of 这类噪声）。
 */
export function tokenize(input) {
  const s = String(input ?? "").toLowerCase();
  const out = [];
  let latin = "";
  let cjkRun = "";
  const flushLatin = () => {
    if (latin.length >= 2) out.push(latin);
    latin = "";
  };
  const flushCjk = () => {
    if (cjkRun.length === 1) out.push(cjkRun);
    else if (cjkRun.length > 1) {
      for (let i = 0; i < cjkRun.length - 1; i += 1) out.push(cjkRun.slice(i, i + 2));
    }
    cjkRun = "";
  };
  for (const ch of s) {
    if (CJK.test(ch)) {
      flushLatin();
      cjkRun += ch;
    } else if (/[a-z0-9_]/.test(ch)) {
      flushCjk();
      latin += ch;
    } else {
      flushLatin();
      flushCjk();
    }
  }
  flushLatin();
  flushCjk();
  return out;
}

/** 规范化：折叠空白，用于去重比较（不改原文）。 */
export function normText(input) {
  return String(input ?? "").replace(/\s+/g, " ").trim();
}

/** 短的稳定哈希：用于「同一条记忆不要存两遍」。 */
export function hashOf(input) {
  const s = normText(input).toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = (h1 ^ c) * 0x01000193;
    h2 = (h2 + c * (i + 1)) ^ (h2 << 5);
    h1 >>>= 0;
    h2 >>>= 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 12);
}

export function nowIso() {
  return new Date().toISOString();
}

/** 两个 ISO 时间之间隔了几天（用于时效衰减）。 */
export function daysSince(iso, now = Date.now()) {
  const t = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, (now - t) / 86400000);
}

/** 截断到字符上限，保留首尾并明确标出省略，绝不静默砍。 */
export function clip(input, max) {
  const s = String(input ?? "");
  const limit = Math.max(8, Math.trunc(max || 0));
  if (s.length <= limit) return s;
  const head = s.slice(0, Math.max(1, limit - 24));
  return head + " …[截断 共" + s.length + "字]";
}

/** 把任意值说成一句可读短句（不含换行），用于列表摘要。 */
export function oneLine(input, max = 120) {
  const s = normText(input);
  return clip(s, max);
}
