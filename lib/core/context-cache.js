/**
 * contextCache 共享槽（2026-12-15）。
 *
 * 现象：toolbox_context 一直回「还没有观测到上下文数据」，而 boot-probe 里
 * messageCount=4 / historyTokens=4076 —— pre-step 明明在跑、step 也把 state.contextCache 写好了。
 * 根因（推断）：contextCache 是 apply 闭包内的 let；工具注册与 pre-step 走的是不同 apply 实例
 * （热重载/多次 apply），工具读到的是旧实例的 null。
 * 修法：写的时候同时落到 globalThis；读的时候优先取共享槽，没有才回退自己的闭包值。
 * 只在同进程内共享（一个 DSH 进程 = 一个 globalThis）。
 */
export const CONTEXT_CACHE_KEY = "__DSH_TOOLBOX_CONTEXT_CACHE__";

/** 写共享槽。失败（globalThis 被冻结之类）不影响主流程。 */
export function writeContextCache(value) {
  try { globalThis[CONTEXT_CACHE_KEY] = value; } catch { /* fail-open */ }
}

/** 读共享槽；槽未写过（undefined）时回退 fallback（本实例的闭包值）。 */
export function readContextCache(fallback) {
  try {
    const v = globalThis[CONTEXT_CACHE_KEY];
    return v === undefined ? fallback : v;
  } catch { return fallback; }
}
