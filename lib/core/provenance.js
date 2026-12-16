/**
 * 记忆来源（origin）标记（v1.12.0，2026-12-16）。
 *
 * 依据：arXiv 2606.24322「origin-bound authority」—— 记忆要能回答「这条是谁写的」，
 * 读回时才判权威。我们已有 `source` 字段（写入点：tool / ui / inbox / autonomy-sync），
 * 但注入端从不展示 —— 模型读到的每条记忆长得一样，分不出是用户说的还是收件箱自动抽的。
 *
 * 本模块只读：把 source 归一成类别，给出注入行尾标记；不改内容、不改排序。
 */

/** 归一化 source.kind；缺省返回 unknown。 */
export function originClass(mem) {
  const k = mem && mem.source && typeof mem.source === "object" ? mem.source.kind : null;
  if (typeof k === "string" && k.trim()) return k.trim().slice(0, 24);
  return "unknown";
}

/** 注入行尾的来源标记；无 source.kind 返回空串（旧记忆的注入行不变）。 */
export function provenanceMark(mem) {
  const k = originClass(mem);
  if (k === "unknown") return "";
  return " · 源:" + k;
}

/**
 * 来源的权威惩罚（越小越权威）：用户界面/工具写入 = 0；收件箱（自动抽取）= 4；
 * autonomy-sync（后台同步）= 8；无来源的旧数据 = 0（不惩罚 —— 它可能正是用户写的）。
 * 只用于 pinned 名额排序（rank），不改变 recall 分数。
 */
export const ORIGIN_PENALTY = { inbox: 4, "autonomy-sync": 8 };

export function originPenalty(mem) {
  const k = originClass(mem);
  return Object.prototype.hasOwnProperty.call(ORIGIN_PENALTY, k) ? ORIGIN_PENALTY[k] : 0;
}

/**
 * 完整来源摘要（v1.27.0）：source 里的审计字段白名单，供 /memories 出口与面板使用。
 * 只暴露已知键、字符串化、限长 64 —— 防止把任意 source 对象整包透出。
 * @returns {{kind:string, [key:string]:string}|null}
 */
export function sourceSummary(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const keys = ["kind", "tool", "sessionId", "inboxId", "goalId", "cwd", "label", "form"];
  const out = {};
  for (const k of keys) {
    const raw = source[k];
    if (raw == null) continue;
    const s = String(raw).trim().slice(0, 64);
    if (s) out[k] = s;
  }
  return Object.keys(out).length ? out : null;
}
