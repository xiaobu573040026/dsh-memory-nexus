/**
 * llm/stream —— 宿主 waterfall 钩子。
 *
 * 宿主签名：(options, next) => chunk stream
 *
 * 2026-12-15 修正：3.87/3.88 实测**每轮都在触发**（zh-gate streamSeen 计数 + 重采样生效，chunk 协议含 block-start）。
 * 早期「0.3.0-rc.1 零触发点」的判断是 probe 计数被 payload-shape 覆盖造成的误判，已作废。
 *
 * 本文件是**唯一**允许出现这个事件名字符串的地方。业务模块只看到语义化回调，
 * 宿主改签名时只改这里。
 *
 * 2026-12-15：钩子注册本身也在声明台账上自注册（kind=hook，owner=core）。
 */
import { safeClaim } from "../../core/claims.js";

/** 本模块挂的宿主事件名（ctx.on 与声明台账共用同一个常量）。 */
export const HOOK_EVENT = "llm/stream";

/**
 * @param {object} handlers
 * @param {function} handlers.onStream  (options, next) => stream   **必须**调用 next() 或返回合法流
 * @param {function} [handlers.onFirstCall] (options) => void       首次触发时通知（用于把能力标记翻真）
 * @param {object} [claims] 声明台账（可选）；拿不到就静默跳过。
 */
export function mount(ctx, handlers, claims) {
  const h = handlers || {};
  let firstSeen = false;
  try {
    /* 2026-12-18（v1.72.0）：返回 off —— 与 assistant-stream/request 同形，调用方可退订。 */
    const off = ctx.on(HOOK_EVENT, function (options, next) {
      if (!firstSeen) {
        firstSeen = true;
        if (typeof h.onFirstCall === "function") { try { h.onFirstCall(options); } catch { /* */ } }
      }
      if (typeof h.onStream !== "function") return next();
      try {
        return h.onStream(options, next);
      } catch {
        /* fail-open：包装出错必须放行原请求 */
        return next();
      }
    });
    safeClaim(claims || h.claims, "core", "hook", HOOK_EVENT, "宿主钩子：中文思考拦流 + 破甲请求侧追加（3.87/3.88 实测每轮触发）");
    return { ok: true, off };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
