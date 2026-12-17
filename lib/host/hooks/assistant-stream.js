/**
 * agent/assistant-stream —— 宿主 emit 钩子。
 *
 * 宿主签名：(carrier, name, payload) —— **三个位置参数**，不是 (payload)
 *
 * 这是 emit 与 waterfall 的签名差异。历史上这里写错过一次，导致 frames 恒 0（实测症状）。适配收口在本文件。
 *
 * 本文件是**唯一**允许出现这个事件名字符串的地方。业务模块只看到语义化回调，
 * 宿主改签名时只改这里。
 *
 * 2026-12-15：钩子注册本身也在声明台账上自注册（kind=hook，owner=core）。
 */
import { safeClaim } from "../../core/claims.js";

/** 本模块挂的宿主事件名（ctx.on 与声明台账共用同一个常量）。 */
export const HOOK_EVENT = "agent/assistant-stream";

/**
 * @param {object} handlers
 * @param {function} handlers.onChunk  (payload) => void   只看不改
 * @param {object} [claims] 声明台账（可选）；拿不到就静默跳过。
 */
export function mount(ctx, handlers, claims) {
  const h = handlers || {};
  try {
    /* 2026-12-18（v1.69.0）：返回 off —— 调用方（index.js 的 applyZhMonitorSection）在开关关掉时要退订，
       否则模块关了监控还在收数据（「设置不生效」）。 */
    const off = ctx.on(HOOK_EVENT, function () {
      const args = arguments;
      /* 三参数取第三个；只有一参时（测试 harness / 老版本）取第一个。 */
      const payload = args.length >= 3 ? args[2] : args[0];
      if (typeof h.onChunk !== "function") return;
      try {
        h.onChunk(payload);
      } catch { /* 监控失败绝不影响流 */ }
    });
    safeClaim(claims || h.claims, "core", "hook", HOOK_EVENT, "宿主钩子：中文思考监控（emit 三参，只读广播）");
    return { ok: true, off };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
