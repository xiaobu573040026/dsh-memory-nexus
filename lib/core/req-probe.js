/*
 * 请求配置探针（2026-12-14）—— 只观察，不改值。
 *
 * 为什么做这个：破甲现在只有 systemPrompt 一条路（注入）。
 * 但宿主还有 `agent/request`（dispatch.waterfall，与 pre-step 同类，
 * 而 pre-step 实测能收能改），它的返回值是「请求配置」——
 * 那里可能有 temperature / maxTokens 之类能影响生成行为的旋钮。
 *
 * 宿主源码（@deepseek-ai/dsh-agent-loop 0.3.0-rc.1）：
 *   const { provider, model, reasoningEffort, ...controls } = ...
 *   const seedConfig = deepFreeze(structuredClone({ ...controls, ...selection }))
 *   const proposed = await waterfall("agent/request", { turn, step, signal }, () => seedConfig)
 *   if (proposed.provider !== selection.provider || ...) throw   ← 这几个禁改
 *
 * 所以：**先看 `controls` 里到底有哪些键**，再决定改什么。
 * 这轮只记录，不返回任何改动 —— 零风险。
 */

export function createRequestProbe({ logger } = {}) {
  const s = {
    attached: false,
    calls: 0,
    lastKeys: [],
    lastKeysHistory: [],
    lastError: "",
    verdict: "not-attached",
  };

  /**
   * 挂载（依赖注入版，2026-12-14 模块化）。
   *
   * 原来直接收 ctx 并订阅 agent/request —— core 层碰宿主 API，违反分层。
   * 现在只收 subscribe(observer) => boolean，由 index.js 传 host/hooks/request.js 的 mount。
   *
   * observer(payload, config) 在**宿主 config 已就绪后**被调用：探针只观察，永不修改。
   */
  function attach(subscribe) {
    try {
      if (typeof subscribe !== "function") { s.attached = false; s.verdict = "attach-failed"; return false; }
      const ok = subscribe(function observe(payload, config) {
        try {
          s.calls += 1;
          if (config && typeof config === "object") {
            const keys = Object.keys(config).sort();
            s.lastKeys = keys;
            const sig = keys.join(",");
            if (s.lastKeysHistory.indexOf(sig) < 0) {
              s.lastKeysHistory = s.lastKeysHistory.concat([sig]).slice(-5);
            }
          }
          s.verdict = "working";
        } catch (error) {
          s.lastError = String(error && error.message || error).slice(0, 160);
        }
      });
      s.attached = ok !== false;
      s.verdict = s.attached ? "attached-no-call-yet" : "attach-failed";
      return s.attached;
    } catch (error) {
      logger?.warn?.("[toolbox] 请求配置探针挂载失败（不影响对话）：" + String(error));
      s.verdict = "attach-failed";
      s.lastError = String(error && error.message || error).slice(0, 160);
      return false;
    }
  }
  return {
    attach,
    snapshot: () => ({
      attached: s.attached,
      calls: s.calls,
      verdict: s.verdict,
      lastKeys: s.lastKeys,
      lastKeysHistory: s.lastKeysHistory,
      lastError: s.lastError,
    }),
  };
}