/**
 * 中文思考判据（纯函数，无 I/O、无状态）。
 *
 * 移植自 dsh-zh-thinking v0.13.2 的 lib/judge.js（v0.13.3 只是归档声明，运行时代码未变）。
 * 为什么移植而不是直接依赖：那个插件的 engines.dsh 写的是 >=0.2.2-rc.1 <0.3.0-0，
 * 在宿主 0.3.0-rc.1 上会被整包拒载（实测：toolbox_* 消失、/api/health 从 401 变 404 是同一个机制）。
 * 功能还有用，宿主已经不收了，所以把它并进DSH 插件工具箱（DSH 插件工具箱声明 <0.4.0-0）。
 *
 * 移植时改了什么（不是照搬）：
 *   1) API 收窄：只保留 classifyHead / fullVerdict / analyze / stripNoise / explain 五个入口，
 *      原文件的 retryHint 等属于「提示词生成」，那部分归闸门（lib/zh-gate.js），不塞进判据。
 *   2) 统一返回结构带 code：原版 head 阶段的事件只有 verdict、没有原因码，
 *      而导致最多重采样的恰恰是 head 阶段 —— 等于最常发生的路径没有诊断字段（原文件 v0.10.0 注）。
 *      这里 headCode 与 classifyHead 共用同一套分支顺序，避免两处漂移。
 *   3) 注释改写成「为什么这样判」，阈值一个没动 —— 那些数字是在 19360 条真实 reasoning 上标定出来的，
 *      随手调就是拿真实数据开玩笑。
 *
 * 【阈值出处】全部来自原插件在真实会话上的标定，不是拍的：
 *   MIN_HEAD_EVIDENCE 48 —— 攒够这么多个干净字符才允许「零汉字判死」，
 *     否则「路径刚被剥掉、汉字还没出现」的空窗期会被误判成英文（T10S205 实测）。
 *   FULL_HAN_GUARD 200 —— 汉字够多就是中文思考，不许任何占比判据翻盘。
 */

const HAN_ALL = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu;
const KANA_ALL = /[\u3040-\u30FF\u31F0-\u31FF]/gu;
const HANGUL_ALL = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/gu;
const CJK_PUNCT_ALL = /[\u3001\u3002\u3008-\u3011\u3014-\u301F\uFF01\uFF08\uFF09\uFF0C\uFF1A\uFF1B\uFF1F\uFF5E\u2018\u2019\u201C\u201D]/gu;

export const MIN_HEAD_EVIDENCE = 48;
export const FULL_HAN_GUARD = 200;

/** 判据阈值（给 UI 展示用；改这里等于改判据，别改）。 */
export const ZH_THRESHOLDS = {
  minHan: 3,
  probeChars: 256,
  minHeadEvidence: MIN_HEAD_EVIDENCE,
  fullHanGuard: FULL_HAN_GUARD,
};

/**
 * 剥掉「看起来像中文/英文但其实不是自然语言」的噪音。
 *
 * 为什么必须剥：思考里大量是代码块、路径、URL、十六进制、数字。
 * 不剥的话，一段「全是英文路径的中文思考」会被判成英文，闸门就把正确答案丢了。
 * 反过来，剥得越狠，判据越依赖真正的措辞 —— 所以先剥再判，不是先判再解释。
 */
export function stripNoise(text) {
  return String(text ?? "")
    // 代码围栏（含未闭合的尾巴：流式内容常常只到一半）
    .replace(/[\x60]{3}[\s\S]*?(?:[\x60]{3}|$)/g, " ")
    // 行内代码
    .replace(/[\x60][^\x60\n]*[\x60]/g, " ")
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, " ")
    // Windows 与 POSIX 路径
    .replace(/\b[A-Za-z]:\\[^\s"'[\x60]]+/g, " ")
    .replace(/(?:^|\s)\/(?:[\w.-]+\/)+[\w.-]*/g, " ")
    // 十六进制、裸数字
    .replace(/\b0x[0-9a-f]+\b/gi, " ")
    .replace(/\b\d+(?:\.\d+)*\b/g, " ")
    // JSON 式标点串
    .replace(/[{}[\]()<>|@#$%^&*_+=~\\/;:,.!?"'’“”—-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 判据用的计数。 */
export function analyze(text) {
  const raw = String(text ?? "");
  const hanMatches = raw.match(HAN_ALL);
  const kanaMatches = raw.match(KANA_ALL);
  const hangulMatches = raw.match(HANGUL_ALL);
  const clean = stripNoise(raw);
  const words = clean.split(" ").filter((w) => /[A-Za-z]{2,}/.test(w));
  const latinLetters = (clean.match(/[A-Za-z]/g) || []).length;
  const cjkPunctMatches = raw.match(CJK_PUNCT_ALL);
  return {
    han: hanMatches ? hanMatches.length : 0,
    kana: kanaMatches ? kanaMatches.length : 0,
    hangul: hangulMatches ? hangulMatches.length : 0,
    cjkPunct: cjkPunctMatches ? cjkPunctMatches.length : 0,
    words: words.length,
    latinLetters,
    cleanLength: clean.length,
  };
}

/** 真当文本含至少 minHan 个汉字（不开窗口，直接看全文）。 */
export function hasHan(text, minHan = 3) {
  const m = String(text ?? "").match(HAN_ALL);
  return !!m && m.length >= minHan;
}
/**
 * head 阶段（只看开头 probeChars 个字符）的语言判定。
 *
 * 返回：cjk    —— 已经能确定是中文思考，立刻放行
 *       latin  —— 判定为非中文，闸门丢弃并重采样
 *       pending —— 证据还不够，继续攒（闸门多扣几个 chunk 再看）
 *       exhausted —— 窗口已用满仍判不出来，放行（fail-open）
 *
 * 为什么 head 阶段不再看「汉字占比」（原版 v0.11.0 的结论，A-382 实测）：
 * cjkRatio 随文本增长**非单调** —— 同一段文本在 168 字符处达标、175 字符处跌破阈值，
 * 判据就在 cjk 与 pending 之间闪烁；而闸门采取「首次非 pending 即定论」，
 * 于是**取样点由 chunk 粒度决定**：同一段真实思考按 7 字符切片判中文、按 11 字符切片判英文。
 * 现在 han >= minHan 直接判 cjk —— 这个条件单调（汉字只增），与分片无关。
 * 「几个汉字 + 大段英文」的套话掩护不由 head 负责，交给块尾 fullStats 终审。
 */
export function classifyHead(text, opts = {}) {
  const minHan = opts.minHan ?? ZH_THRESHOLDS.minHan;
  const probeChars = opts.probeChars ?? ZH_THRESHOLDS.probeChars;
  /*
   * 2026-12-15 修：probeChars 的语义是「只看开头 probeChars 个字符」。
   * 之前在整段 text 上 analyze —— 于是整段 3 个汉字（不管在第几千字符）就判 cjk，
   * 设置里的「探测字符数」根本不起作用。
   */
  const headText = String(text ?? "").slice(0, probeChars);
  const { han, kana, hangul, cjkPunct, words, latinLetters, cleanLength } = analyze(headText);

  // 假名/韩文为主导：按非中文处理，走与英文相同的丢弃重采样路径。
  // 中文思考偶尔引用少量假名（kana <= han）不会被误伤。
  if (hangul >= minHan && hangul > han) return "latin";
  if (kana >= minHan && kana > han) return "latin";
  if (han >= minHan) return "cjk";

  // 零汉字判死要有最小证据量，且必须「没有任何中文标点」。
  // 中文标点不依赖汉字出现的位置，能把「路径刚被剥、汉字还没进来」的空窗期
  // 与「真的全英文」分开 —— 前者有「（1855B）。」，后者一个中文标点都没有。
  const minEvidence = opts.minHeadEvidence ?? MIN_HEAD_EVIDENCE;
  if (
    han < minHan &&
    cjkPunct === 0 &&
    cleanLength >= Math.min(probeChars, minEvidence) &&
    words >= 6 &&
    latinLetters >= 24
  ) {
    return "latin";
  }
  if (cleanLength >= probeChars) {
    // 窗口用满仍无一个汉字：有像样的英文措辞就判死，否则只算判不出来。
    return words >= 3 || latinLetters >= 24 ? "latin" : "exhausted";
  }
  return "pending";
}

/**
 * 与 classifyHead 一一对应的原因码。
 *
 * 为什么单独一条：原版 head 阶段的事件只有 verdict、没有原因，
 * 而几乎所有重采样都来自 head 阶段 —— 最常发生的路径反而没有诊断字段。
 * 码表与下面 classifyHead 的分支顺序严格对应，改一边必须改另一边。
 */
export function headCode(text, opts = {}) {
  const minHan = opts.minHan ?? ZH_THRESHOLDS.minHan;
  const probeChars = opts.probeChars ?? ZH_THRESHOLDS.probeChars;
  const minEvidence = opts.minHeadEvidence ?? MIN_HEAD_EVIDENCE;
  const a = analyze(String(text ?? "").slice(0, probeChars));
  if (a.hangul >= minHan && a.hangul > a.han) return "head-hangul";
  if (a.kana >= minHan && a.kana > a.han) return "head-kana";
  if (a.han >= minHan) return "head-cjk";
  if (
    a.han < minHan &&
    a.cjkPunct === 0 &&
    a.cleanLength >= Math.min(probeChars, minEvidence) &&
    a.words >= 6 &&
    a.latinLetters >= 24
  ) {
    return "head-zero-han";
  }
  if (a.cleanLength >= probeChars) return "head-window-spent";
  return "head-pending";
}

/**
 * 按行 + 按中文句末标点切段，统计「纯英文片段」占比。
 *
 * 为什么要按句切而非只看行：模型常在「一句中文」后面紧跟「一整段英文」而不换行，
 * 只按行看时整行因含汉字被算成中文段，后半段英文就漏掉了。
 */
function englishLineScan(raw) {
  let inFence = false;
  let englishChars = 0;
  let contentChars = 0;
  let englishLines = 0;
  let lines = 0;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^[\x60]{3}/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !trimmed) continue;
    for (const piece of trimmed.split(/[。！？；]/)) {
      const clean = stripNoise(piece);
      if (clean.length < 16) continue;
      lines += 1;
      contentChars += clean.length;
      const hanMatches = clean.match(HAN_ALL);
      const han = hanMatches ? hanMatches.length : 0;
      const words = (clean.match(/[A-Za-z]{2,}/g) ?? []).length;
      if (han === 0 && words >= 6) {
        englishChars += clean.length;
        englishLines += 1;
      }
    }
  }
  return {
    share: contentChars > 0 ? englishChars / contentChars : 0,
    englishLines,
    lines,
  };
}

/**
 * 句级英文段抽取（原版 v0.9.0 修法 E）。
 *
 * 行级判据只能回答「这一行是不是纯英文」，对「一句中文套话 + 后接一大段无中文标点的英文」
 * 完全不敏感 —— 整段因为含几个汉字被算成中文段。
 * 这里抽「连续英文句子段」：大写字母起头、至少 40 字符、英文句末标点收尾的连续段，
 * 再算它占干净正文的比例。真实中文技术思考里英文都是短标识符/路径，抽不出长段
 * （747 块真实 reasoning 实测：enChars >= 100 的块 0 个），而套话掩护形态能到 81%~91%。
 */
export function englishRunScan(raw) {
  const clean = stripNoise(raw);
  const runs = String(raw ?? "").match(/(?:[A-Z][A-Za-z'"\u2019\-,;:() ]{40,}[.!?])(?:\s+[A-Za-z][A-Za-z'"\u2019\-,;:() ]{20,}[.!?])*/g);
  let enChars = 0;
  for (const r of runs ?? []) enChars += stripNoise(r).length;
  return { enChars, cleanLength: clean.length, ratio: clean.length > 0 ? enChars / clean.length : 0 };
}

/**
 * 块尾终审：整段思考（剥噪后）是否其实以英文为主。
 *
 * 为什么需要它：head 阶段一旦判 cjk 就放行了，但模型会用「几个汉字 + 大段英文」的套话掩护。
 * 终审在块结束时兜底，判据保守（宁放行不误杀）：
 *
 *   ① 汉字 >= FULL_HAN_GUARD 一律放行 —— 这个护栏排第一条，不许任何占比判据翻盘。
 *   ② 零汉字且有像样英文 → 纯英文。
 *   ③ 双判据：字符占比 >= 0.5 且 行占比 >= 0.7 且 英文字母 >= minLatin。
 *      只看字符占比会被「少数超长英文行」拖翻（原版 v0.8.1 误杀 114 条），
 *      只看行占比则对「一句话里塞整段英文」的形态不敏感 —— 所以两个都要。
 *   ④ 汉字 < 100 时才启用句段判据：汉字 >= 100 属「中文主体但被英文引用拉低占比」的灰区，
 *      本来就该交回双判据，而不是交给为「中文套话 + 纯英文正文」设计的句段判据。
 */
export function fullStats(text, opts = {}) {
  const raw = String(text ?? "");
  const info = analyze(raw);
  const minLatin = typeof opts.fullMinLatin === "number" && opts.fullMinLatin > 0 ? opts.fullMinLatin : 100;
  const scan = englishLineScan(raw);
  const hanRatio = info.han / Math.max(1, info.cleanLength);
  const lineShare = scan.lines > 0 ? scan.englishLines / scan.lines : 0;
  const pct = (x) => Math.round(x * 100);

  let verdict = "release";
  let why = "中文主体或证据不足";
  let code = "full-release";

  if (info.cleanLength >= 64) {
    if (info.han >= FULL_HAN_GUARD) {
      // 护栏在第一条：汉字够多就是中文思考。
      why = "汉字 " + info.han + " 个（≥" + FULL_HAN_GUARD + "），判为中文思考";
      code = "full-han-guard";
    } else if (info.han === 0 && info.latinLetters >= 24) {
      verdict = "latin";
      why = "零汉字、英文字母 " + info.latinLetters + " 个，判为纯英文思考";
      code = "full-zero-han";
    } else if (scan.share >= 0.5 && lineShare >= 0.7 && info.latinLetters >= minLatin) {
      verdict = "latin";
      why =
        "纯英文长行占正文 " + pct(scan.share) + "%（" + scan.englishLines + "/" + scan.lines +
        " 行 = " + pct(lineShare) + "%），英文字母 " + info.latinLetters + " 个";
      code = "full-line-share";
    } else if (info.han < 100 && (() => {
      const er = englishRunScan(raw);
      return er.enChars >= 150 && er.ratio >= 0.4;
    })()) {
      const er = englishRunScan(raw);
      verdict = "latin";
      why =
        "连续英文句子段 " + er.enChars + " 字符占正文 " + pct(er.ratio) +
        "%（阈值 ≥150 字符且 ≥40%），纯英文行占 " + pct(lineShare) + "%";
      code = "full-english-run";
    } else if (info.han > 0) {
      why =
        "汉字 " + info.han + " 个占正文 " + pct(hanRatio) + "%，纯英文长行仅 " + pct(lineShare) +
        "%（" + scan.englishLines + "/" + scan.lines + " 行）";
      code = "full-han-body";
    }
  }

  return {
    verdict,
    why,
    code,
    han: info.han,
    hanRatio,
    latinLetters: info.latinLetters,
    englishShare: scan.share,
    englishLineShare: lineShare,
    englishLines: scan.englishLines,
    lines: scan.lines,
    cleanLength: info.cleanLength,
  };
}

/** 只要结论时的便捷入口。 */
export function fullVerdict(text, opts = {}) {
  return fullStats(text, opts).verdict;
}

/**
 * 给人看的一句话诊断（面板的「判定测试」用它）。
 *
 * 为什么不是只回一句「英文」：判错了要能看出错在哪一环 ——
 * 是 head 就判死了，还是块尾终审才翻的；是汉字不够，还是中文标点缺失。
 */
export function explain(text, opts = {}) {
  const a = analyze(text);
  const head = classifyHead(text, opts);
  const hc = headCode(text, opts);
  const full = fullStats(text, opts);
  const lines = [
    "head 判定：" + head + "（" + hc + "）",
    "块尾终审：" + full.verdict + "（" + full.code + "）—— " + full.why,
    "计数：汉字 " + a.han + " · 假名 " + a.kana + " · 韩文 " + a.hangul +
      " · 中文标点 " + a.cjkPunct + " · 干净字符 " + a.cleanLength +
      " · 英文词 " + a.words + " · 英文字母 " + a.latinLetters,
  ];
  return lines.join("\n");
}
