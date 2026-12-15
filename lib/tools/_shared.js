/**
 * 工具定义共享件（2026-12-14 从 lib/tools.js 抽出）。
 *
 * 三类东西：
 *   ① 参数构造器 str/num/bool/arr —— 统一 schema 写法，避免每个工具重复 { type: "string" }
 *   ② 输出格式 ok/fail/memLine —— 保证所有工具的错误文本与记忆行格式一致
 *   ③ 会话/收件箱小工具 sessionIdOf/dismissInbox
 *
 * 为什么单独一个文件：21 个工具分到 5 个能力文件后，这些东西必须共享，
 * 复制 5 份就等于给自己制造 5 个不一致点。
 */
import fs from "node:fs";
import { scopeLabel } from "../core/memory.js";
import { TRUST_MARK } from "../core/policy.js";
import { oneLine } from "../core/text.js";

export const str = (description, extra = {}) => ({ type: "string", description, ...extra });
export const num = (description, extra = {}) => ({ type: "number", description, ...extra });
export const bool = (description, extra = {}) => ({ type: "boolean", description, ...extra });
export const arr = (description, items = { type: "string" }) => ({ type: "array", description, items });

// 宿主工具协议（本机 DSH 版本）：execute 返回「值」，由 output.schema + output.render 转成 content。
// 旧写法 { content: [...] } 会全部注册失败（真机报 must declare output { schema, render }）。
// 参照样本：dsh-autonomy/lib/tools.js:980-987（同一台机器、同一版本、确定可用）。
export const ok = (text) => (text === undefined || text === null ? "" : String(text));
export const fail = (text) => "✗ " + String(text);

export function sessionIdOf(exec) {
  return exec?.session?.id ?? exec?.sessionId ?? exec?.context?.sessionId ?? exec?.meta?.sessionId ?? null;
}

export function memLine(m) {
  const mark = TRUST_MARK[m.trust] ?? "?";
  const pin = m.pinned ? "[置顶] " : "";
  return (
    "[" + m.id + "] " + pin + mark + " " + m.kind + " · " + scopeLabel(m.scope) + " · " + m.layer +
    "\n  " + oneLine(m.text, 300) +
    ((m.tags ?? []).length ? "\n  tags: " + m.tags.join(", ") : "")
  );
}

/*
 * 归属标注（2026-12-14 子插件闭环审计加）。
 *
 * 工具定义必须说明自己属于哪个子插件，否则 index.js 里注册时无从判断
 * 「这个模块关了要不要跳过」——v3.84.0 就是因为没有 owner，21 个工具全部
 * 无条件注册、台账还一律记成 core，隔离门禁因此永远看不见工具面。
 *
 * overrides 用于同一文件里归属不同的工具（例：context.js 的 toolbox_decay
 * 实际是记忆侧的遗忘动作，toolbox_injection_preview 属于注入模块）。
 */
export function withOwner(defs, defaultOwner, overrides = {}) {
  return defs.map(function (d) {
    const owner = overrides[d.name] || defaultOwner;
    return Object.assign({ owner: owner }, d);
  });
}

export function dismissInbox(file, row, extra = {}) {
  const patch = { ...row, dismissed: true, dismissedAt: new Date().toISOString(), ...extra };
  fs.appendFileSync(file, JSON.stringify(patch) + "\n", "utf8");
}
