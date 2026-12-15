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
