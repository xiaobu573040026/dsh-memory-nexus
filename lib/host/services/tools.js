/**
 * tools 服务注入。
 *
 * 工具注册在这里发生。探针必须写在回调**内部**，否则会「还没注册就声称成功」。（2026-12-13 修过的坑：先 mount 再写 probe，而 effect 延后执行 mount。）
 *
 * 约定：mount 返回 { ok } 只代表**注册**成功；服务是否就绪要看 onReady 有没有被调用。
 * ctx.inject 的回调可能延后执行，所以不能用 mount 的返回值判断服务可用性。
 */

/**
 * @param {object} handlers
 * @param {function} handlers.onReady  (svc) => void
 */
export function mount(ctx, handlers) {
  const h = handlers || {};
  try {
    ctx.inject(["tools"], function (svc) {
      try {
        if (typeof h.onReady === "function") h.onReady(svc);
      } catch (error) {
        /*
         * 隔离住，但不能静默（2026-12-15 补）。
         * 原来这里是空 catch —— 子插件 onReady 崩了照样不影响加载（隔离是对的），
         * 但**没有任何痕迹**，用户只看到「这个功能不生效」，排查时无处下手。
         * 一行 warn 就能把「隔离」和「看不见的失败」区分开。
         */
        ctx.logger?.warn?.("[dsh-toolbox] tools.onReady 抛错（已隔离，不影响其它子插件）：" + String(error));
      }
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
