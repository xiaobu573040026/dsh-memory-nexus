/**
 * agent/pre-step —— 宿主 waterfall 钩子。
 *
 * 宿主签名：async (payload, next) => decision
 *
 * next() 返回 { kind: "enter", messages }；返回值会被宿主采用（agent-loop:719-731）。
 *
 * 本文件是**唯一**允许出现这个事件名字符串的地方。业务模块只看到语义化回调，
 * 宿主改签名时只改这里。
 *
 * 2026-12-15：钩子注册本身也在声明台账上自注册（kind=hook，owner=core）。
 *   claims 通过 mount 的可选参数注入；拿不到就静默跳过，绝不抛错。
 */
import { safeClaim } from "../../core/claims.js";

/** 本模块挂的宿主事件名（ctx.on 与声明台账共用同一个常量，避免两处漂移）。 */
export const HOOK_EVENT = "agent/pre-step";

/**
 * @param {object} ctx   宿主上下文
 * @param {object} handlers
 * @param {function} handlers.onPreStep  (payload, decision) => decision   同步，抛错则退回原 decision
 * @param {function} [handlers.onAttach] (ok, error) => void
 * @param {object} [claims] 声明台账（可选）。不传则用当前台账；连台账都没有就跳过。
 */
export function mount(ctx, handlers, claims) {
  const h = handlers || {};
  try {
    /* 2026-12-18（v1.72.0）：返回 off —— 与 assistant-stream/request 同形，调用方可退订。 */
    const off = ctx.on(HOOK_EVENT, async function (payload, next) {
      let decision;
      try {
        decision = await next();
      } catch (error) {
        throw error;   // 上游失败原样抛，绝不在这一层吞掉
      }
      if (typeof h.onPreStep !== "function") return decision;
      try {
        return h.onPreStep(payload, decision);
      } catch (error) {
        /* 注入异常只跳过本插件，不能影响宿主这一步 */
        if (typeof h.onAttach === "function") h.onAttach(true, String(error && error.message || error));
        return decision;
      }
    });
    /* 注册成功后才登记：挂失败不该在台账上留下「已挂」的假声明。 */
    safeClaim(claims || h.claims, "core", "hook", HOOK_EVENT, "宿主钩子：记忆注入 / 中文思考兜底 / 破甲预填");
    return { ok: true, off };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
