/**
 * 注入块的「信噪比」度量。
 *
 * 为什么需要它（2026-12-13，来自 dilution 那篇研究）：
 *   《Breaking Down Context Rot》指出，上下文失效的本质是 **dilution**：
 *   答案 token 在输入里的占比变小、距离变远。
 *   而「占比」这件事，一直没有可度量的指标 —— 我们只知道自己注入了多少字符，
 *   不知道这些字符里有多少是**有效信息**。
 *
 * 三个正交的信号：
 *   ① **去重率**（uniqRatio）—— 同一段话反复说，等于没增加信息
 *   ② **具体性**（concreteRatio）—— 数字、路径、标识符、版本号越多，可执行性越强
 *   ③ **罕见词占比**（highIdfRatio）—— 只在这条记忆里出现的词，才携带身份信息
 *
 * 三者加权成一个 0~1 的 density。它不能证明「模型读懂了」，
 * 但能证明「这块内容本身不水」——这是 dilution 最直接的可测代理。
 */
import { tokenize } from "./text.js";
import { extractEntities } from "./entity.js";

/** 具体信息片段：数字（含小数/单位）、英文标识符、路径、版本号。 */
const CONCRETE_RE = /\d+(?:\.\d+)?|[A-Za-z_][\w.\/\\:-]{3,}|[\/\\][\w.\/\\-]{2,}/g;

/**
 * @param {string} text
 * @param {{idf?: Map<string, number>}} opts idf 可选；给了才能算 highIdfRatio
 */
export function measureSignal(text, opts = {}) {
  const s = String(text ?? "");
  const toks = tokenize(s);
  const uniq = new Set(toks);
  if (!toks.length) {
    return { chars: s.length, tokens: 0, uniqRatio: 0, concreteRatio: 0, highIdfRatio: null, density: 0 };
  }

  const uniqRatio = uniq.size / toks.length;
  const concrete = (s.match(CONCRETE_RE) ?? []).length;
  // 除以 token 数会让长文本的分母过大 —— 用「每 50 个字符一个具体片段」作为满刻度
  const concreteRatio = Math.min(1, concrete / Math.max(1, s.length / 50));

  let highIdfRatio = null;
  if (opts.idf instanceof Map && uniq.size) {
    let hi = 0;
    for (const t of uniq) if ((opts.idf.get(t) ?? 0) > 1.5) hi += 1;
    highIdfRatio = hi / uniq.size;
  }

  // 加权：具体性最重要（能执行），去重率次之，罕见词兜底
  const density = Math.max(0, Math.min(1,
    0.45 * concreteRatio +
    0.35 * uniqRatio +
    0.20 * (highIdfRatio === null ? 0.5 : highIdfRatio),
  ));

  return {
    chars: s.length,
    tokens: toks.length,
    uniqRatio: Number(uniqRatio.toFixed(3)),
    concreteRatio: Number(concreteRatio.toFixed(3)),
    highIdfRatio: highIdfRatio === null ? null : Number(highIdfRatio.toFixed(3)),
    density: Number(density.toFixed(3)),
  };
}

/** 给一段注入打一个「等级」，便于面板与日志直接用。 */
export function signalGrade(density) {
  const d = Number(density) || 0;
  if (d >= 0.6) return { grade: "A", note: "信息密度高（具体、少重复）" };
  if (d >= 0.45) return { grade: "B", note: "中等" };
  if (d >= 0.3) return { grade: "C", note: "偏低：可能有较多套话" };
  return { grade: "D", note: "低：建议检查记忆文本是否过于笼统" };
}