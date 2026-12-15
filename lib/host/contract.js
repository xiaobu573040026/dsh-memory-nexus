/**
 * 宿主事件契约（DSH 0.3.0-rc.1）。
 *
 * 数据来源：2026-12-14 从 232 MB 宿主 app.asar 提取的 API 目录。
 * 提取方式：original-fs 绕过 Electron 的 asar 拦截，读原始字节后正则提取
 *   { name: "<event>", mode: "waterfall" | "emit" | "serial" }
 *
 * 为什么要把这张表固化进仓库：
 *   ① 升级前能 diff（新版本多了/少了哪些事件，一眼看出）
 *   ② 插件注册钩子前能自检（名字写错立刻发现，而不是静默永不触发）
 *   ③ 面板能如实告诉用户「这个能力依赖的事件在你这个宿主版本上不存在」
 *
 * 收录口径：API 目录声明的 102 条 + 源码确认但未声明的（目前 1 条：agent/request）。
 *
 * 注意：**声明存在 ≠ 会被触发**。`llm/stream` 就在表里，但 0.3.0-rc.1 全 asar
 * 搜 waterfall("llm/stream" 零命中 —— 属于「接口声明了但没接线」。
 * 所以这张表只回答「名字对不对」，不回答「会不会响」。后者靠运行时探针。
 */

/** 事件名 → 分发模式 */
export const HOST_EVENTS = {
  "agent-preset/selected": "emit",
  "agent/assistant-stream": "emit",
  "agent/created": "serial",
  "agent/disposed": "emit",
  "agent/error": "emit",
  "agent/pre-step": "waterfall",
  /*
   * 下面这条不在 API 目录的 102 条里，但**宿主源码确实在用它**：
   * @deepseek-ai/dsh-agent-loop 0.3.0-rc.1 的 lib/index.js:1005 有
   *   const proposedConfig = await this.dispatch.waterfall("agent/request", { turn, step, signal }, () => Promise.resolve(seedConfig));
   * 说明 API 目录只收录「公开声明」的事件，内部事件不在册。
   * 这类条目单独标注，避免以后误判成「名字写错」。
   */
  "agent/request": "waterfall",
  "agent/request-error": "waterfall",
  "agent/status": "emit",
  "agent/turn-stopping": "serial",
  "api-session/activity": "emit",
  "api-session/added": "emit",
  "api-session/error": "emit",
  "api-session/removed": "emit",
  "api-session/status": "emit",
  "app-boot/config-reload": "emit",
  "approval/request": "waterfall",
  "authorization/settled": "emit",
  "commands/change": "emit",
  "compaction/summary-error": "waterfall",
  "connection/request": "waterfall",
  "connection/reset": "emit",
  "cordis/dynamic-package": "emit",
  "cordis/dynamic-retract": "emit",
  "cordis/inspect-query": "emit",
  "cordis/inspect-query-resolved": "emit",
  "cordis/request-run": "emit",
  "cordis/request-run-resolved": "emit",
  "credentials/record-updated": "emit",
  "credentials/reference-updated": "emit",
  "cua/operation-submit": "emit",
  "deepseek-account/model-sign-in-required": "emit",
  "deepseek-account/session-expired": "emit",
  "deepseek-account/signed-out": "emit",
  "domain/changed": "emit",
  "exec-hosts/change": "emit",
  "fs/delete-intent": "waterfall",
  "fs/edit-intent": "waterfall",
  "fs/observed": "emit",
  "fs/write-intent": "waterfall",
  "goal/activation-changed": "emit",
  "goal/changed": "emit",
  "hmr/change": "emit",
  "hmr/reload": "emit",
  "im/activity": "emit",
  "im/before-send": "waterfall",
  "im/button": "emit",
  "im/check": "emit",
  "im/message": "waterfall",
  "im/reaction": "emit",
  "im/select": "emit",
  "im/stored": "emit",
  "llm-pi-ai/request-headers": "waterfall",
  "llm/adapters-updated": "emit",
  "llm/models-updated": "emit",
  "llm/stream": "waterfall",
  "locale/change": "emit",
  "permission-presets/catalog-changed": "emit",
  "plugin-manager/changed": "emit",
  "plugin-manager/install-log": "emit",
  "plugin-manager/install-state": "emit",
  "plugin-manager/update-state": "emit",
  "plugin-market/changed": "emit",
  "ptc-runtime/state-lost": "emit",
  "schedule/changed": "emit",
  "schedule/resolve-agent": "waterfall",
  "session-telemetry/record": "waterfall",
  "session/created": "emit",
  "session/disposed": "emit",
  "session/event": "emit",
  "settings/document-updated": "emit",
  "skills/change": "emit",
  "slots/changed": "emit",
  "subagent/end": "emit",
  "subagent/provider-added": "emit",
  "subagent/provider-removed": "emit",
  "subagent/start": "emit",
  "system-prompt/assemble": "waterfall",
  "system-prompt/change": "emit",
  "theme/change": "emit",
  "timeline/installation": "emit",
  "timeline/priority": "emit",
  "tools/change": "emit",
  "tools/execute": "waterfall",
  "tools/post-execute": "waterfall",
  "tools/pre-execute": "waterfall",
  "tools/ptc-dispatch-log": "waterfall",
  "tools/result": "emit",
  "user-questions/request": "waterfall",
  "web/providers-changed": "emit",
  "webserver/entry-url": "emit",
  "webserver/index-inject": "emit",
  "webserver/request": "waterfall",
  "webserver/upgrade": "waterfall",
  "workflow/agent-end": "emit",
  "workflow/agent-start": "emit",
  "workflow/end": "emit",
  "workflow/log": "emit",
  "workflow/phase": "emit",
  "workflow/start": "emit",
  "working-directory/access": "waterfall",
  "workspace/session-activity": "waterfall",
  "worktree/cleanup": "emit",
};

/** 宿主服务名（ctx.inject 的目标）。 */
export const HOST_SERVICES = [
  "systemPrompt", "tools", "commands", "sessionController", "webServer", "llm", "slots",
];

/** 事件是否存在。用于注册前自检。 */
export function hasEvent(name) {
  return Object.prototype.hasOwnProperty.call(HOST_EVENTS, name);
}

/** 取分发模式；不存在返回 null。 */
export function modeOf(name) {
  return hasEvent(name) ? HOST_EVENTS[name] : null;
}

/** 按前缀取一组事件（例：eventsByPrefix("agent/")）。 */
export function eventsByPrefix(prefix) {
  const out = {};
  for (const [k, v] of Object.entries(HOST_EVENTS)) {
    if (k.startsWith(prefix)) out[k] = v;
  }
  return out;
}

/** 全部事件名（用于 diff 两个宿主版本）。 */
export function allEventNames() {
  return Object.keys(HOST_EVENTS).sort();
}

/**
 * 与另一份契约对比，给出新增/移除/改模式。
 * 升级 DSH 时把它指向新版本提取的表，就能知道要不要改插件。
 */
export function diffContract(other) {
  const added = [], removed = [], changed = [];
  for (const [k, v] of Object.entries(other || {})) {
    if (!hasEvent(k)) added.push({ event: k, mode: v });
    else if (HOST_EVENTS[k] !== v) changed.push({ event: k, from: HOST_EVENTS[k], to: v });
  }
  for (const k of Object.keys(HOST_EVENTS)) {
    if (!Object.prototype.hasOwnProperty.call(other || {}, k)) removed.push({ event: k, mode: HOST_EVENTS[k] });
  }
  return { added, removed, changed };
}

/**
 * 「同一钩子被多个模块挂」的检测。
 *
 * 为什么需要：台账的 conflicts 只在 claim() 被调用时才报，而钩子注册散在各个
 * host/hooks/*.js 里（每个文件只允许出现自己的事件名字符串）。升级/加模块时，
 * 很容易出现「两个适配器挂了同一个事件」—— 对 emit 是重复回调，对 waterfall 是
 * 多次包装（顺序还依赖注册先后）。这份纯函数把「谁声明了哪个钩子」当输入，
 * 与台账、门禁、启动自检都能对接，不依赖任何运行时状态。
 *
 * 可接受的输入：
 *   ① 台账声明行数组：[{ owner, kind: "hook", id: "agent/pre-step" }, ...]
 *      （kind 不是 hook 的行会被忽略）
 *   ② 台账对象本身：带 list() 的（直接传 createClaimLedger() 的返回值）
 *   ③ 手工清单数组：[{ module: "host/hooks/pre-step.js", event: "agent/pre-step" },
 *      { module, hooks: ["a", "b"] }, "agent/pre-step"]
 *   ④ 映射：{ "host/hooks/pre-step.js": ["agent/pre-step"] }
 *
 * 返回 { ok, total, events, duplicates: [{ event, modules, distinct, count }] }。
 *   ok=false 当且仅当某事件被登记了不止一次；duplicates[].modules 按发现顺序保留
 *   每一次登记（含同 owner 重复登记），distinct 是去重后的模块名单。
 */
export function findDuplicateHookOwners(input) {
  /** event -> [每次登记的模块名] */
  const byEvent = new Map();
  function add(moduleName, event) {
    const ev = String(event == null ? "" : event).trim();
    if (!ev) return;
    if (!byEvent.has(ev)) byEvent.set(ev, []);
    byEvent.get(ev).push(String(moduleName == null || moduleName === "" ? "unknown" : moduleName));
  }

  const source = input && typeof input.list === "function" ? input.list() : input;
  if (Array.isArray(source)) {
    for (const row of source) {
      if (!row) continue;
      if (typeof row === "string") { add("unknown", row); continue; }
      if (typeof row !== "object") continue;
      /* 台账行：kind !== hook 的整个跳过（prompt-section / tool / route / data-file）。 */
      if (row.kind != null && row.kind !== "hook") continue;
      if (Array.isArray(row.hooks)) {
        for (const ev of row.hooks) add(row.module != null ? row.module : row.owner, ev);
        continue;
      }
      if (row.event != null) { add(row.module != null ? row.module : row.owner, row.event); continue; }
      if (row.id != null) { add(row.owner != null ? row.owner : row.module, row.id); continue; }
    }
  } else if (source && typeof source === "object") {
    for (const [moduleName, events] of Object.entries(source)) {
      if (Array.isArray(events)) { for (const ev of events) add(moduleName, ev); }
      else if (typeof events === "string") add(moduleName, events);
    }
  }

  const duplicates = [];
  let total = 0;
  for (const [event, modules] of byEvent.entries()) {
    total += modules.length;
    if (modules.length > 1) {
      duplicates.push({ event: event, modules: modules.slice(), distinct: Array.from(new Set(modules)), count: modules.length });
    }
  }
  return { ok: duplicates.length === 0, total: total, events: byEvent.size, duplicates: duplicates };
}

