/**
 * systemPrompt 服务注入 + section order 探测。
 *
 * 为什么单独成文件：order 是这个服务里最容易随版本变的东西。
 * 宿主对 order 的接受范围变过（dsh-zh-thinking 实测 0.2.2-rc.3 上界 10200），
 * 写死一个值会在升级后静默失效 —— 段落还在，但排到了错误位置。
 *
 * 策略：先问宿主（getSectionOrder），问不到就用保守常量；永不抛异常。
 */

/** 宿主上界兜底值。dsh-zh-thinking 实测 0.2.2-rc.3 = 10200；0.3.0-rc.1 未重测，保守沿用。 */
export const HOST_SECTION_MAX_FALLBACK = 10200;
/** 本节 order 兜底：比实测上界高得多，保证「最后一句」的位置。 */
export const SECTION_ORDER_FALLBACK = 11200;

/** 向宿主 registry 问某个 key 的 order；任何异常都回退。 */
export function probeHostOrder(registry, method, key, fallback) {
  try {
    const fn = registry && registry[method];
    if (typeof fn !== "function") return fallback;
    const value = fn.call(registry, key);
    return Number.isFinite(value) ? Math.max(value, fallback) : fallback;
  } catch {
    return fallback;
  }
}

/** 本节 order = max(兜底, 宿主上界 + 1000)，与 dsh-zh-thinking 的 tail 锚同策略。 */
export function resolveSectionOrder(sctx, ctx) {
  const registry = (sctx && sctx.systemPrompt) || (ctx && ctx.systemPrompt) || null;
  const hostMax = probeHostOrder(registry, "getSectionOrder", "DEPLOYMENT_PERSONA_SUFFIX", HOST_SECTION_MAX_FALLBACK);
  return Math.max(SECTION_ORDER_FALLBACK, hostMax + 1000);
}

/**
 * 注入 systemPrompt 服务。
 *
 * @param {object} handlers
 * @param {function} handlers.onReady  (sctx) => void   回调被调用 = 服务就绪
 */
export function mount(ctx, handlers) {
  const h = handlers || {};
  try {
    ctx.inject(["systemPrompt"], function (sctx) {
      try {
        if (typeof h.onReady === "function") h.onReady(sctx);
      } catch (error) {
        /* 2026-12-15（audit-main P2）：原来这里空 catch —— 其余 4 个服务都有 warn，只有它失败无痕迹。 */
        ctx.logger?.warn?.("[toolbox] systemPrompt onReady 业务异常（不影响插件加载）：" + String(error));
      }
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
