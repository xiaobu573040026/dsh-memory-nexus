/**
 * agent/request —— 宿主 waterfall 钩子。
 *
 * 宿主签名：async (payload, next) => config
 *
 * payload 只有 { turn, step, signal } —— 完整请求配置要调 next() 才拿到。返回值里 provider/model/reasoningEffort 必须与 selection 一致，否则宿主抛错（agent-loop:1011-1012）。
 *
 * 本文件是**唯一**允许出现这个事件名字符串的地方。业务模块只看到语义化回调，
 * 宿主改签名时只改这里。
 *
 * 2026-12-15：钩子注册本身也在声明台账上自注册（kind=hook，owner=core）。
 */
import { safeClaim } from "../../core/claims.js";

/** 本模块挂的宿主事件名（ctx.on 与声明台账共用同一个常量）。 */
export const HOOK_EVENT = "agent/request";

/**
 * @param {object} handlers
 * @param {function} handlers.onRequest  async (payload, config) => config   可改 config，必须原样返回或返回新对象
 * @param {object} [claims] 声明台账（可选）；拿不到就静默跳过。
 */
export function mount(ctx, handlers, claims) {
  const h = handlers || {};
  try {
    /* 2026-12-18（v1.71.0）：返回 off —— 模块关掉时 applyZhReqProbeSection() 要退订，
       否则中文思考模块关了请求探针还在观察（同 v1.69.0 的 assistant-stream）。 */
    const off = ctx.on(HOOK_EVENT, async function (payload, next) {
      const config = await next();
      if (typeof h.onRequest !== "function") return config;
      try {
        const out = await h.onRequest(payload, config);
        /* 防御：业务侧返回 undefined 会让宿主拿不到 config，直接抛错 —— 这里退回原值 */
        return out && typeof out === "object" ? out : config;
      } catch {
        return config;
      }
    });
    safeClaim(claims || h.claims, "core", "hook", HOOK_EVENT, "宿主钩子：请求配置探针（只观察不改）");
    return { ok: true, off };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
