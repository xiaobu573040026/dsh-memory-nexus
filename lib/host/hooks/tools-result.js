/**
 * tools/result —— 宿主 emit 钩子。
 *
 * 宿主签名：(execution, result) => void
 *
 * 纯旁路统计用。回调体必须整体包 try —— 旁路统计把工具结果交付弄崩是明确禁止的。
 *
 * 本文件是**唯一**允许出现这个事件名字符串的地方。业务模块只看到语义化回调，
 * 宿主改签名时只改这里。
 *
 * 2026-12-15：钩子注册本身也在声明台账上自注册（kind=hook，owner=core）。
 */
import { safeClaim } from "../../core/claims.js";

/** 本模块挂的宿主事件名（ctx.on 与声明台账共用同一个常量）。 */
export const HOOK_EVENT = "tools/result";

/**
 * @param {object} handlers
 * @param {function} handlers.onResult  (execution, result) => void
 * @param {object} [claims] 声明台账（可选）；拿不到就静默跳过。
 */
export function mount(ctx, handlers, claims) {
  const h = handlers || {};
  try {
    /* 2026-12-18（v1.72.0）：返回 off —— 与 assistant-stream/request 同形，调用方可退订。 */
    const off = ctx.on(HOOK_EVENT, function (execution, result) {
      if (typeof h.onResult !== "function") return;
      try {
        h.onResult(execution, result);
      } catch { /* 统计失败不影响交付 */ }
    });
    safeClaim(claims || h.claims, "core", "hook", HOOK_EVENT, "宿主钩子：toolbox_* 工具调用统计（旁路）");
    return { ok: true, off };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
