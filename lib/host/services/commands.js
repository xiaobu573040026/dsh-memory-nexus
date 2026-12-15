/**
 * commands 服务注入。
 *
 * 斜杠命令注册。注意：/toolbox 实际注册成功时 hostFacts.commands 必须置真 —— 曾经漏了这步，导致面板一直显示 commands: false 而功能是好的（诊断说谎）。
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
    ctx.inject(["commands"], function (svc) {
      try {
        if (typeof h.onReady === "function") h.onReady(svc);
      } catch (error) {
        /*
         * 隔离住，但不能静默（2026-12-15 补）。
         * 原来这里是空 catch —— 子插件 onReady 崩了照样不影响加载（隔离是对的），
         * 但**没有任何痕迹**，用户只看到「这个功能不生效」，排查时无处下手。
         * 一行 warn 就能把「隔离」和「看不见的失败」区分开。
         */
        ctx.logger?.warn?.("[dsh-toolbox] commands.onReady 抛错（已隔离，不影响其它子插件）：" + String(error));
      }
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error) };
  }
}
