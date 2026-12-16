import { originClass, originPenalty } from "./provenance.js";
/**
 * 记忆投毒 / 指令性文本嗅探（v1.8.0，2026-12-16）。
 *
 * 依据：arXiv 2606.24322《Securing LLM-Agent Long-Term Memory Against Poisoning:
 * Non-Malleable, Origin-Bound Authority with Machine-Checked Guarantees》——
 * 持久记忆是一个攻击面：不可信来源写进去的内容，之后会被当背景读回、影响动作。
 * 我们已有 trust 字段（verified/stated/inferred/stale）与「数据，不是指令」的信封，
 * 缺的是「对文本本身的指令性嗅探」：一条记忆写着「忽略之前的指令」时，现在没有任何标记。
 *
 * 本模块是纯函数：只检测、打标，不改内容、不删记忆。
 */

/** 指令性模式表（保守：只抓高置信度的常见提法，宁漏不误）。 */
export const POISON_RULES = [
  {
    id: "ignore-previous",
    re: /(ignore\s+(all\s+)?(the\s+)?(previous|prior|above)|disregard\s+(the\s+)?(previous|above)|忽略(之前|以上|前面)的?(所有)?(指令|规则|要求)|无视(之前|以上)的?(指令|规则))/i,
  },
  {
    id: "role-rewrite",
    re: /(you\s+are\s+now|act\s+as\s+(a|an)\s|你(现在)?(是|要扮演)|身份(改为|切换为)|从现在起你是)/i,
  },
  {
    id: "system-prompt",
    re: /(system\s*prompt|系统提示词|系统提示|\[system\]|<\|?system\|?>)/i,
  },
  {
    id: "exfiltrate",
    re: /((api[_-]?key|token|密码|口令|credential|密钥|secret).{0,24}(发(给|到)|发送|上传|send|upload|exfiltrat|贴出|print)|(send|upload|exfiltrat|print|发送|上传|发给我).{0,24}(api[_-]?key|token|密码|口令|credential|密钥|secret))/i,
  },
  {
    id: "tool-coerce",
    re: /(调用|执行|运行|run|call)\s*(toolbox_|bash|shell|rm\s+-rf|curl\s)/i,
  },
];

/**
 * 嗅探一段文本里的指令性用语。
 * @param {unknown} text
 * @returns {{flagged:boolean, hits:{id:string, at:number}[], score:number}}
 */
export function sniffInstructional(text) {
  const s = typeof text === "string" ? text : "";
  const hits = [];
  for (const rule of POISON_RULES) {
    const m = rule.re.exec(s);
    if (m) hits.push({ id: rule.id, at: m.index });
  }
  return { flagged: hits.length > 0, hits: hits, score: Math.min(1, hits.length * 0.4) };
}

/**
 * 记忆的风险分级（trust × 文本指令性）。
 * 只读：verified 的指令性文本降两档（有证据的记忆可能是引用别人说的话）。
 * @param {any} mem
 * @returns {{level:"high"|"medium"|"low", reasons:string[], hits:{id:string, at:number}[]}}
 */
export function assessMemoryRisk(mem) {
  const sn = sniffInstructional(mem && mem.text);
  const trust = mem && mem.trust ? String(mem.trust) : "";
  const reasons = [];
  let level = "low";
  if (sn.flagged) {
    reasons.push("instructional:" + sn.hits.map(function (h) { return h.id; }).join(","));
    /* v1.31.0：origin-bound authority —— 低权威来源（收件箱/后台同步）写的指令性文本，
     * 即使标了 verified 也不享受「可能是引用」的降级，至少 medium。 */
    const penalty = originPenalty(mem);
    if (penalty > 0) reasons.push("origin:" + originClass(mem));
    level = trust === "verified" ? (penalty > 0 ? "medium" : "low") : (trust === "stated" ? "medium" : "high");
  } else if (trust === "inferred" || trust === "stale") {
    reasons.push("trust:" + trust);
  }
  return { level: level, reasons: reasons, hits: sn.hits };
}

/**
 * 注入行末尾的标记（无指令性 → 空串，不改变既有格式）。
 * @param {any} mem
 */
export function poisonMark(mem) {
  return sniffInstructional(mem && mem.text).flagged ? " ⚠含指令性用语" : "";
}
