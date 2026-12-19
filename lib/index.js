/**
 * DSH 插件工具箱 · Memory Toolbox —— 服务端挂载点。
 *
 * 一条硬性原则贯穿全文件：**这个插件的任何错误都不能弄坏宿主的 turn。**
 * 每个钩子内部兜底，失败只 warn 然后原样放行。理由很实际 ——
 * 记忆是增强项，turn 是主业务；增强项把主业务弄崩，就不该存在。
 *
 * 挂载点与契约来源（全部有源码证据，不是猜的）：
 *  · systemPrompt.section({name, order, text}) —— text 在注册时求值，只放静态规则
 *    （dsh-autonomy/lib/index.js:355-371 的注释明确写了这条坑）。
 *  · tools.register(definition) —— tools.js 里 15 个 toolbox_* 工具。
 *  · agent/pre-step 是 waterfall：先 await next() 拿 decision，kind 必须是 "enter"
 *    才能改 messages，否则原样返回（dsh-autonomy/lib/index.js:772-787）。
 *  · 注入消息结构 {id, role:"user", content:[{type:"text",text}], source:{kind, form}}。
 *  · webServer.register({kind:"exact", path, handler}) + 同源校验。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

import { recordAudit, readAudit, setAuditEnabled } from "./core/audit.js";
import { createClaimLedger } from "./core/claims.js";
import { findDecayCandidates } from "./core/decay.js";
import { DISPLAY_EN, DISPLAY_NAME, HTTP_PREFIX, PACKAGE, normalizeConfig, resolveDataDir } from "./core/config.js";
import { budgetOf, summarizeMessages } from "./core/context.js";
import { pickFoldCandidates } from "./core/fold-plan.js";
import { planSurfaceFolds, pruneFoldArchives, restoreFoldEvent, surfaceFoldArmed, surfaceFoldEnabled } from "./core/fold-surface.js";
import { buildProfile, buildScenes, captureEvent, extractCandidates, pushInbox, readInbox, readProfile } from "./core/distill.js";
import { MemoryStore, normalizeScope } from "./core/memory.js";
import { omnimemRoot, readActiveGoals, syncCheckpoints } from "./core/checkpoint.js";
import { buildTurnIndex, findSessionFile, renderTurnIndexLines , sessionsRoot } from "./core/session-log.js";
import { buildPhaseTree, renderPhaseTree } from "./core/tree.js";
import { segmentSearch } from "./core/segment.js";
import { buildInsight } from "./core/insight.js";
import { buildHeadline } from "./core/headline.js";
import { detectConflict, findConflicts } from "./core/conflict.js";
import { foldPressure, readLatestUsage } from "./core/usage-watch.js";
import { appendMetric } from "./core/metrics.js";
import { composeInjection, foldMessages, messageTextOf, planFold, planInjectionCleanup, planTurnArchival } from "./core/policy.js";
import { recall } from "./core/retrieve.js";
import { buildState } from "./core/state.js";
import { ARMOR_SKIP, createArmor, joinSystem } from "./core/armor.js";
import { createPerf } from "./core/perf.js";
import { createToolRegistry } from "./core/tool-registry.js";
import { createBreaker, detectEnv, resolveModules, summarize } from "./core/capabilities.js";
import { buildLayers as buildArmorLayers, auditLayers as auditArmorLayers } from "./core/armor/layers.js";
import { readContextCache, writeContextCache } from "./core/context-cache.js";
import { ZH_THINKING_RULES } from "./core/zh-prompt.js";
import { createZhMonitor } from "./core/zh-monitor.js";
import { createRequestProbe } from "./core/req-probe.js";
import { ARCHIVE_KIND, buildTokenReport, compressRequestMessages, createLoopWatch, summarizeTokenSaverEvents } from "./core/token-saver.js";
import { appendJsonl, compactJsonl, pathsOf, readJsonl, rotateJsonl, writeJson } from "./core/store.js";
import { exportGraph } from "./core/graph.js";
import { estimateTokens, hashOf, nowIso } from "./core/text.js";
import { buildToolDefinitions } from "./tools/index.js";
import { makeZhHandler, ZH_SKIP, judgeReasoning } from "./zh-gate.js";

/* 请求层压缩（v1.86.0）的重入标记：与 ZH_SKIP 同形，避免 llm.stream 递归。 */
const TS_SKIP = Symbol.for("dsh.memory.toolbox.tsSkip");
import { createProbe } from "./host/probe.js";
import { json, html, readBody } from "./http/respond.js";
import { createRoutes, isControlPlane, CONTROL_PLANE_ROUTES } from "./http/routes.js";
import { createStep } from "./modules/context/step.js";
import { createMutations } from "./modules/memory/mutations.js";
import { mount as mountPreStep } from "./host/hooks/pre-step.js";
import { mount as mountToolsResult } from "./host/hooks/tools-result.js";
import { mount as mountLlmStream } from "./host/hooks/llm-stream.js";
import { pickTraceContext, wrapStreamTiming } from "./core/perf/stream-timing.js";
import { mount as mountAssistantStream } from "./host/hooks/assistant-stream.js";
import { mount as mountRequest } from "./host/hooks/request.js";
import { mount as mountSystemPrompt } from "./host/services/system-prompt.js";
import { mount as mountToolsService } from "./host/services/tools.js";
import { mount as mountCommands } from "./host/services/commands.js";
import { mount as mountSessionController } from "./host/services/session-controller.js";
import { mount as mountWebServer } from "./host/services/web-server.js";
import { explain as explainZh, classifyHead as classifyZhHead, fullStats as zhFullStats, ZH_THRESHOLDS } from "./core/zh.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(HERE, "..");

const TAG = "[" + PACKAGE + "]";

/** 系统提示里的静态规则。短是硬要求：它每轮都进上下文，写长了就是在自己反对自己。 */
const RULES = [
  "【DSH 插件工具箱 · 记忆与上下文】本机装有 dsh-toolbox。三条规则：",
  "1. 回答依赖「用户以前说过什么」时先调 toolbox_recall，不要凭印象编造。",
  "2. 记东西用 toolbox_remember；trust=verified 必须给 evidence，没证据就写 stated 或 inferred —— 降级不丢人，冒充才丢人。",
  "3. 引用记忆时写 [m-xxxxxxxx]，用户能点回原条。上下文吃紧时用 toolbox_context 看压缩建议。",
].join("\n");

/**
 * 项目作用域：全局库 + 标签隔离，而不是「每个项目一个库」。
 *
 * 为什么改：原来 scope 恒为 "global"，而 dataDir 又跟着包目录走 ——
 * 结果是「换项目 = 换库 + 库里还没标签」，两头都不对：
 * 在 A 项目记的东西，到 B 项目既看不到（库不同），也没有任何标签能让它被认出来（scope 全 global）。
 * 现在库是全局的（默认 ~/.dsh/omnimem/toolbox），项目用 scope 区分：
 * global 永远可见，project:<名> 只在同名项目下参与召回。
 */
function projectScope(config) {
  try {
    const explicit = String(config?.scope?.project ?? "").trim();
    if (explicit) return normalizeScope(explicit, "global");
    const cwd = process.cwd().replace(/[\\/]+$/, "");
    const base = cwd.split(/[\\/]/).pop() || "root";
    return normalizeScope("project:" + base, "global");
  } catch {
    return "global";
  }
}

/*
 * 同源校验 —— 移植自宿主自带的权威实现（2026-12-13）。
 *
 * 出处：dsh-plugin/lib/http/shared.js 的 isSameOrigin / loopbackAuthority
 *      （该插件是宿主自带的插件中心，它自己对 POST 变更就用这套判据）。
 *
 * 【为什么必须换掉我原来那一版】原来写的是 `o.host === headers.host`：
 *   桌面端（Electron 宿主）的页面跑在宿主自定义协议下，**Origin 形如 dsh-app://app**，
 *   它的 host 是 app，与 Host（127.0.0.1:52731）必然不等 → 我的实现一律判 403。
 *   后果：面板在桌面端**所有请求都被自己的 403 挡掉**，客户端连上报都发不出去，
 *   表现成「路由已注册但界面一片死寂」—— 这次审查里最难查的一条就是它。
 *   宿主的注释原话：「必须显式放行该协议，否则桌面端全部 POST 都会被判成 untrusted origin。
 *   该协议只有宿主自身能产生，外部网页无法把 Origin 伪造成 dsh-app://…」。
 *
 * 另外两点是宿主实现里本来就有、我原版缺失的：
 *   · Host 必须是**回环**（localhost / 127.0.0.1 / [::1]），挡 DNS rebinding；
 *   · 三个回环别名归一化成同一个身份（按端口比较），不因写法不同互相拒绝。
 */
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
function loopbackAuthority(authority) {
  try {
    const parsed = new URL("http://" + authority);
    if (!LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())) return null;
    return "loopback:" + (parsed.port === "" ? "80" : parsed.port);
  } catch {
    return null;
  }
}
export function sameOrigin(req) {
  const headers = req?.headers ?? {};
  const host = headers.host;
  const hostKey = host === undefined ? null : loopbackAuthority(host);
  if (hostKey === null) return false;
  const origin = headers.origin;
  if (origin === undefined || origin === "") return true;
  try {
    const url = new URL(origin);
    if (url.protocol === "dsh-app:") return true;
    return loopbackAuthority(url.host) === hostKey;
  } catch {
    return false;
  }
}

/* json / html / readBody 已搬到 lib/http/respond.js（2026-12-14 模块化）。 */

/*
 * systemPrompt 小节的 order：运行时探测宿主上界，不硬编码（2026-12-13 补）。
 *
 * 为什么改：原来硬编码 order: 10270。一旦宿主把自己的 tail 段（DEPLOYMENT_PERSONA_SUFFIX 等）
 * 上调到 10270 以上，我们的规则就**静默排到它前面** —— 从「最后一句」变成「中间一句」，
 * recency 打折，而且没有任何报错。DSH 刚升级过一次，这种脆弱性值得一次性修掉。
 *
 * 做法来自 dsh-zh-thinking v0.10.0（lib/index.js:52-68 的 probeHostOrder / resolveSectionOrder）：
 * 先确认 registry 上真的有这个方法、再 call、最后 Number.isFinite 校验；任何一步失败都回退常量，
 * 绝不把异常抛给插件加载。dsh-zh-thinking 实测 0.2.2-rc.3 的上界是 10200；
 * 0.3.0-rc.1 未重测该上界，所以下面的 fallback 仍保守取 10200（实测 order 300 及以下均可用）。
 */
export const HOST_SECTION_MAX_FALLBACK = 10200;
/** 本节 order 的兜底值：比实测上界高得多，保证「最后一句」的位置。 */
export const SECTION_ORDER_FALLBACK = 11200;

function probeHostOrder(registry, method, key, fallback) {
  try {
    const fn = registry?.[method];
    if (typeof fn !== "function") return fallback;
    const value = fn.call(registry, key);
    return Number.isFinite(value) ? Math.max(value, fallback) : fallback;
  } catch {
    return fallback;
  }
}

/** 本节 order = max(兜底, 宿主上界 + 1000)，与 dsh-zh-thinking 的 tail 锚同策略。 */
export function resolveSectionOrder(sctx, ctx) {
  const registry = sctx?.systemPrompt ?? ctx?.systemPrompt ?? null;
  const hostMax = probeHostOrder(registry, "getSectionOrder", "DEPLOYMENT_PERSONA_SUFFIX", HOST_SECTION_MAX_FALLBACK);
  return Math.max(SECTION_ORDER_FALLBACK, hostMax + 1000);
}

/**
 * /toolbox 斜杠命令的处理逻辑（2026-12-13 加）。
 *
 * 为什么加：DSH 插件工具箱之前**没有任何斜杠命令** —— 想开关注入、看一眼库多大，
 * 要么改 config.json、要么调 toolbox_* 工具、要么开面板。
 * 参照 dsh-zh-thinking v0.5.0 的做法（lib/index.js:915-935）：
 *   ctx.inject(["commands"], cctx => cctx.commands.register({ name, description, input:{hint}, handler }))
 * 处理函数返回 { kind: "success" | "error", text }。
 *
 * 抽成不依赖宿主上下文的纯函数，这样能直接用 node --test 验，不必起整个插件。
 */
export function toolboxCommand(rawInput, deps) {
  const arg = String(rawInput ?? "").trim().toLowerCase();
  const cfg = deps.getConfig();
  const pkgVersion = (() => { try { return JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8")).version; } catch { return "?"; } })();

  if (!arg || arg === "status") {
    const all = deps.store.live();
    const pinned = all.filter((m) => m.pinned).length;
    const last = deps.getContextCache?.();
    const chars = last?.lastInjectChars ?? null;
    return {
      kind: "success",
      text: [
        "DSH 插件工具箱 v" + pkgVersion + " · 注入 " + (cfg.inject.enabled ? "开" : "关"),
        "记忆 " + all.length + " 条（置顶 " + pinned + "）",
        "预算 " + cfg.inject.maxChars + " 字" + (chars == null ? "" : " · 上轮实际 " + chars + " 字"),
        "数据 " + deps.dataDir,
        "用法：/toolbox [status|on|off|decay]",
      ].join("\n"),
    };
  }

  if (arg === "on" || arg === "off") {
    const enabled = arg === "on";
    try {
      deps.applyPatch({ inject: { ...cfg.inject, enabled } });
    } catch (error) {
      return { kind: "error", text: "写入配置失败：" + String(error?.message ?? error) };
    }
    return { kind: "success", text: "记忆注入已" + (enabled ? "开启" : "关闭") + "（下一步生效）" };
  }

  if (arg === "decay") {
    /* 委给 core/decay.js，避免这里出现第二套遗忘判据 */
    try {
      const { findDecayCandidates } = deps.decayModule;
      const r = findDecayCandidates(deps.store, { minAgeDays: 7, limit: 5 });
      if (!r.candidateCount) return { kind: "success", text: r.suggestion };
      const rows = r.candidates.map((c) => "  · " + c.id + " " + c.reason).join("\n");
      return { kind: "success", text: r.suggestion + "\n" + rows + "\n（要删用 toolbox_forget，必须给 reason）" };
    } catch (error) {
      return { kind: "error", text: "算不出遗忘候选：" + String(error?.message ?? error) };
    }
  }

  return { kind: "error", text: "未知参数「" + arg + "」。用法：/toolbox [status|on|off|decay]" };
}

export const name = PACKAGE;

// **不要**在这里声明顶层 inject。
//
// 本机实测依据：6 个能正常工作的插件里，只有 dsh-perf-doctor 声明了顶层 inject，且只写 ["webServer"]；
// 其余（含 dsh-autonomy、dsh-sunder、dsh-cursor-ui）全部在 apply 内部用 ctx.inject([...], cb) 按需注入。
// 事故形态：把 ["systemPrompt","tools","webServer"] 写成顶层 inject 后，插件整体进入 pending，apply 不执行 ——
// 结果是工具、systemPrompt 规则、HTTP 路由全部不出现，浏览器点开面板就是 404。
// 所以依赖声明一律下沉到 apply 里的 ctx.inject，顶层只保留 name。
/**
 * 深合并：只对「普通对象 × 普通对象」递归，其余（数组、null、原始值）整体替换。
 *
 * 为什么需要：配置是嵌套的（inject/recall/distill/context/armor/zhThinking），
 * 而面板每次只会发一个分组的部分字段。浅合并会把整组替换掉，导致同组其它字段被重置为默认值。
 */
function deepMerge(base, patch) {
  const out = Object.assign({}, base);
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return out;
  for (const key of Object.keys(patch)) {
    const v = patch[key];
    const b = out[key];
    const bothPlainObjects =
      v && typeof v === "object" && !Array.isArray(v) &&
      b && typeof b === "object" && !Array.isArray(b);
    out[key] = bothPlainObjects ? deepMerge(b, v) : v;
  }
  return out;
}

export const REQUIRED_SERVICES = ["systemPrompt", "tools", "webServer"];

// apply 里造出来的直通口（store/api）不能靠 return 交出去 —— 见文件末尾的说明。
let lastApi = null;

/** 给 CLI 与测试用的直通口：拿到最近一次 apply 的内部句柄。 */
/*
 * 会话 id 的来源（2026-12-14 提取）。
 *
 * 原来 sessionIdOf 是 getLastApplyApi 里的局部变量，但另外 4 个地方（/state、洞察、会话看板、
 * 记忆页）也在用它 —— 那几处执行到就是 `ReferenceError: sessionIdOf is not defined`。
 * 和 pkgVersion 那次是同一个错误：**局部变量跨函数用**。
 *
 * 现在：纯函数从 payload 里取；取到就记在 lastSessionId，别的函数读它。
 */
export function sessionIdFromPayload(payload) {
  /*
   * 2026-12-15（v1.3.1）：payload.agent 是 agent-loop 的 ReactLoopAgent 实例
   * （agent-loop.js preStep → waterfall("agent/pre-step", { messages, ...position, signal, modelSelection, agent })）。
   * 它的字段是 id / options / session / ctx / inbox / dispatch …（没有 sessionId）。
   * agent 与 session 是「同一身份」（create agent and session under one caller-supplied identity）→ agent.id 就是 session id。
   * 旧候选数组只看 agent.sessionId / session.id / turn.sessionId / payload.sessionId → 全 undefined → 恒 no-sid。
   */
  const cands = [
    payload?.agent?.sessionId,
    payload?.agent?.session?.id,
    payload?.agent?.session?.sessionId,
    payload?.agent?.id,
    payload?.session?.id,
    payload?.turn?.sessionId,
    payload?.sessionId,
  ];
  for (const c of cands) { if (typeof c === "string" && c.startsWith("session-")) return c.slice(0, 64); }
  return null;
}

/* 最近一次观测到的会话 id。没有 payload 的函数用它 —— 拿到「当前会话」不需要 payload。 */
let lastSessionId = null;
export function getLastSessionId() { return lastSessionId; }

export function getLastApplyApi() {
  return lastApi;
}

/* 2026-12-15：最近一次 apply 的令牌 —— 用来识别「同一进程里被热重载后的旧实例」（旧定时器仍在写文件）。 */
let latestApplyToken = null;

export const apply = (ctx, rawConfig = {}) => {
  const applyToken = { at: Date.now() };
  latestApplyToken = applyToken;
  /* 2026-12-15（Round 50）：在 pre-step 才有 sessionId —— 那时再探一次 sessions（apply 时 store 还空）。 */
  let sessionsStore = null;
  let sessionProbeStepDone = false;
  let sessionProbeStepDiag = false;
  function probeSessionOnStep(payload) {
    const diag = function (phase, extra) {
      if (sessionProbeStepDiag) return;
      sessionProbeStepDiag = true;
      try {
        let agentProbe = null;
        try {
          const ag = payload && payload.agent;
          if (ag && typeof ag === "object") {
            const ownKeys = Object.keys(ag).slice(0, 30);
            let protoKeys = [];
            try { protoKeys = Object.getOwnPropertyNames(Object.getPrototypeOf(ag) || {}).slice(0, 30); } catch { /* */ }
            agentProbe = {
              ownKeys: ownKeys,
              protoKeys: protoKeys,
              id: typeof ag.id === "string" ? ag.id.slice(0, 80) : null,
              hasSession: !!(ag.session && typeof ag.session === "object"),
              sessionKeys: ag.session && typeof ag.session === "object" ? Object.keys(ag.session).slice(0, 24) : null,
            };
          }
        } catch { /* 诊断失败不影响主流程 */ }
        fs.writeFileSync(path.join(dataDir, "session-probe-step.json"), JSON.stringify(Object.assign({
          at: new Date().toISOString(),
          phase: phase,
          hasStore: !!sessionsStore,
          sidRaw: payload && typeof payload.sessionId === "string" ? payload.sessionId.slice(0, 80) : (payload ? typeof payload.sessionId : "no-payload"),
          payloadKeys: payload ? Object.keys(payload).slice(0, 24) : null,
          agentProbe: agentProbe,
        }, extra || {}), null, 1));
      } catch { /* 诊断写不进不影响主流程 */ }
    };
    try {
      if (sessionProbeStepDone) return;
      if (!sessionsStore) { diag("no-store"); return; }
      const sid = sessionIdFromPayload(payload);
      if (!sid) { diag("no-sid"); return; }
      let sess = null;
      try { sess = typeof sessionsStore.get === "function" ? sessionsStore.get(sid) : null; } catch (error) { diag("get-error", { error: String(error) }); return; }
      if (!sess) { diag("no-sess", { sid: sid }); return; }
      let evs = null;
      let msgs = null;
      try { evs = typeof sess.snapshotEvents === "function" ? sess.snapshotEvents() : null; } catch { /* */ }
      try { msgs = typeof sess.deriveMessages === "function" ? sess.deriveMessages() : null; } catch { /* */ }
      const types = {};
      if (Array.isArray(evs)) for (const e of evs) { const t = String((e && e.type) || "?"); types[t] = (types[t] || 0) + 1; }
      const pick = function (t) {
        return Array.isArray(evs) ? evs.filter(function (e) { return e && e.type === t; }).slice(0, 2).map(function (e) {
          return { seq: e.seq, type: e.type, dataKeys: e.data && typeof e.data === "object" ? Object.keys(e.data).slice(0, 14) : null };
        }) : null;
      };
      /* 2026-12-16（v1.4.0）：只用读 API 做「历史折叠候选」预演 —— surface.nodes ∩ tool/result，按 data.message JSON 长度排序。 */
      let surfaceProbe = null;
      let foldCandidates = null;
      try {
        const sfc = sess.surface;
        if (sfc && Array.isArray(sfc.nodes)) {
          const nodes = sfc.nodes;
          const ratio = (typeof pickFoldCandidates === "function") ? pickFoldCandidates : null;
          foldCandidates = ratio ? ratio(evs, nodes, 10) : null;
          surfaceProbe = {
            nodes: nodes.length,
            replaceGeneration: Number(sfc.replaceGeneration) || 0,
            contentGeneration: Number(sfc.contentGeneration) || 0,
            nodesSample: nodes.slice(0, 12),
            toolNodes: nodes.filter(function (seq) { const e = evs && evs[seq]; return !!(e && e.type === "tool/result"); }).length,
          };
        }
      } catch { /* 只读预演失败不影响探测 */ }
      const out = {
        at: new Date().toISOString(), ok: true, from: "pre-step",
        sessionId: sid,
        sessionFound: true,
        sessionKeys: Object.keys(sess).slice(0, 30),
        events: evs ? evs.length : null,
        eventTypes: types,
        seqRange: Array.isArray(evs) && evs.length ? [evs[0].seq, evs[evs.length - 1].seq] : null,
        surfaceSamples: { user: pick("user/message"), assistant: pick("assistant/message"), tool: pick("tool/result") },
        messages: msgs ? msgs.length : null,
        messageSample: msgs && msgs.length ? msgs.slice(-2).map(function (m) { return { role: m && m.role, keys: Object.keys(m || {}).slice(0, 12) }; }) : null,
        surfaceProbe: surfaceProbe,
        foldCandidates: foldCandidates,
      };
      fs.writeFileSync(path.join(dataDir, "session-probe.json"), JSON.stringify(out, null, 1));
      sessionProbeStepDone = true;
    } catch (error) { diag("error", { error: String(error) }); }
  }
  /*
   * 2026-12-16（v1.5.0）：surface 真折叠。
   *
   * v1.4.0 只读预演证明 surface.nodes 可枚举；这里把它接成真正的 replace ——
   * 把 surface 上最大的 tool/result 的 message.content 换成摘要，追加一条
   * surfaceOp {op:'replace', startSeq, endSeq} + sourceEventSeqs 的事件。
   * 之后所有请求看到的都是折叠后的历史（不是每步临时改 messages）。
   *
   * 默认关（context.surfaceFold.enabled=false）：它会改会话的可见历史，属于
   * 「有后果」的操作 —— 先让用户看见再开。每一步最多折 maxPerTurn 条。
   */
  let surfaceFoldReport = null;
  function applySurfaceFoldOnStep(payload) {
    try {
      const foldCfg = config && config.context && config.context.surfaceFold;
      /* v1.30.0：先查 contextObserve 子插件开关，关了就不折（模块隔离）。
       * config 读取留在装配层，纯函数只收布尔（命名空间纪律）。 */
      if (!surfaceFoldEnabled(on("contextObserve") !== false, !!(foldCfg && foldCfg.enabled === true))) return;
      if (!sessionsStore) return;
      const sid = sessionIdFromPayload(payload);
      if (!sid) return;
      let sess = null;
      try { sess = typeof sessionsStore.get === "function" ? sessionsStore.get(sid) : null; } catch { sess = null; }
      if (!sess || typeof sess.append !== "function") return;
      let surface = null;
      try { surface = sess.surface; } catch { surface = null; }
      if (!surface || !Array.isArray(surface.nodes)) return;
      let evs = null;
      try { evs = typeof sess.snapshotEvents === "function" ? sess.snapshotEvents() : null; } catch { evs = null; }
      if (!Array.isArray(evs)) return;
      const autoCfg = (config.context && config.context.autoFold) || {};
      /* v1.6.0：水位到档位才折 —— 复用 autoFold.atLevel 语义；没配窗口时按开关意图直接放行。 */
      const budget = (contextCache && contextCache.budget) || null;
      const gate = surfaceFoldArmed({
        enabled: true,
        atLevel: autoCfg.atLevel || "warn",
        level: budget && budget.level ? budget.level : null,
        used: budget ? Number(budget.used) || 0 : 0,
        windowTokens: budget ? Number(budget.windowTokens) || 0 : 0,
        hardRatio: Number(config.context && config.context.hardRatio) || 0,
      });
      if (!gate.armed) return;
      const keepChars = Math.max(60, Number(autoCfg.keepChars) || 260);
      const maxPerStep = Math.max(1, Math.min(4, Number(autoCfg.maxPerTurn) || 2));
      const plans = planSurfaceFolds(evs, surface.nodes, { limit: maxPerStep, keepChars: keepChars, minChars: Math.max(800, keepChars * 3) });
      if (!plans.length) return;
      const applied = [];
      const archiveDir = path.join(dataDir, "fold-archive");
      /* v1.26.0：写新存档前先清理旧的（数量/年龄上限），保护本轮要用的 archiveId。 */
      let prune = { deleted: 0, kept: 0, errors: 0 };
      try {
        prune = pruneFoldArchives(archiveDir, {
          keepIds: plans.map((p) => (p.text ? hashOf(p.text).slice(0, 12) : "")).filter(Boolean),
        });
      } catch { /* 清理失败不影响折叠 */ }
      for (const plan of plans) {
        try {
          /* v1.7.0：折叠前把原文完整存档（fold-archive/<archiveId>.json）+ events.jsonl 索引行；没有存档就不折。 */
          const original = typeof plan.text === "string" ? plan.text : "";
          let archiveId = null;
          if (original.length > 0) {
            archiveId = hashOf(original).slice(0, 12);
            try { fs.mkdirSync(archiveDir, { recursive: true }); } catch { /* 已存在 */ }
            fs.writeFileSync(path.join(archiveDir, archiveId + ".json"), JSON.stringify({ at: new Date().toISOString(), archiveId: archiveId, sid: sid, seq: plan.seq, chars: original.length, text: original }), null, 1);
            captureEvent(dataDir, { sessionId: sid, role: "tool", text: original, kind: "fold-surface-archive", archiveId: archiveId });
          }
          if (!archiveId) { applied.push({ seq: plan.seq, chars: plan.chars, error: "archive-failed" }); continue; }
          const ev = sess.append(plan.type, plan.data, plan.surfaceOpts);
          applied.push({ seq: plan.seq, chars: plan.chars, newChars: plan.newChars, archiveId: archiveId, newSeq: ev && typeof ev.seq === "number" ? ev.seq : null });
        } catch (error) {
          applied.push({ seq: plan.seq, chars: plan.chars, error: String((error && error.message) || error).slice(0, 200) });
        }
      }
      /* v1.6.0：累计 —— 面板要能回答「一共折了几条、省了多少字符」。 */
      let prevTotal = { count: 0, savedChars: 0 };
      try {
        const prev = JSON.parse(fs.readFileSync(path.join(dataDir, "fold-surface.json"), "utf8"));
        if (prev && prev.total) prevTotal = { count: Number(prev.total.count) || 0, savedChars: Number(prev.total.savedChars) || 0 };
      } catch { /* 首次或坏文件：从 0 起 */ }
      let saved = 0;
      let okCount = 0;
      for (const a of applied) { if (!a.error) { okCount += 1; saved += Math.max(0, Number(a.chars) - Number(a.newChars)); } }
      surfaceFoldReport = {
        at: new Date().toISOString(), sid: sid, why: gate.why,
        level: budget && budget.level ? budget.level : null,
        used: budget ? Number(budget.used) || 0 : 0,
        windowTokens: budget ? Number(budget.windowTokens) || 0 : 0,
        applied: applied,
        prune: prune,
        total: { count: prevTotal.count + okCount, savedChars: prevTotal.savedChars + saved },
      };
      try { fs.writeFileSync(path.join(dataDir, "fold-surface.json"), JSON.stringify(surfaceFoldReport, null, 1)); } catch { /* 写不进不影响 */ }
    } catch { /* 折叠失败不影响主流程 */ }
  }
  /*
   * 2026-12-16（v1.10.0）：surface 折叠「恢复原文」的执行端（restoreFoldEvent 的接线）。
   * 路由 /surface-fold/restore 登记 archiveId → 这里在 pre-step 兑现（有 session 时）。
   * 不受 context.surfaceFold.enabled 限制：恢复是修复动作，关掉折叠开关也该能用。
   */
  function writeSurfaceRestoreReport(report) {
    try { fs.writeFileSync(path.join(dataDir, "surface-restore.json"), JSON.stringify(report, null, 1)); } catch { /* 写不进不影响 */ }
  }
  function applySurfaceRestoreOnStep(payload) {
    try {
      const pending = pendingSurfaceRestore;
      if (!pending || !pending.archiveId) return;
      if (!sessionsStore) return;
      const sid = sessionIdFromPayload(payload);
      if (!sid) return;
      let sess = null;
      try { sess = typeof sessionsStore.get === "function" ? sessionsStore.get(sid) : null; } catch { sess = null; }
      if (!sess || typeof sess.append !== "function") return;
      let surface = null;
      try { surface = sess.surface; } catch { surface = null; }
      if (!surface || !Array.isArray(surface.nodes)) return;
      let evs = null;
      try { evs = typeof sess.snapshotEvents === "function" ? sess.snapshotEvents() : null; } catch { evs = null; }
      if (!Array.isArray(evs)) return;
      const archiveId = String(pending.archiveId);
      let archive = null;
      try { archive = JSON.parse(fs.readFileSync(path.join(dataDir, "fold-archive", archiveId + ".json"), "utf8")); } catch { archive = null; }
      pendingSurfaceRestore = null;
      const at = new Date().toISOString();
      if (!archive || typeof archive.text !== "string") { writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: false, error: "archive-not-found" }); return; }
      let targetSeq = null;
      try {
        const rep = JSON.parse(fs.readFileSync(path.join(dataDir, "fold-surface.json"), "utf8"));
        const hit = (Array.isArray(rep.applied) ? rep.applied : []).filter(function (a) { return a && a.archiveId === archiveId && typeof a.newSeq === "number"; })[0];
        if (hit) targetSeq = hit.newSeq;
      } catch { /* 没有记录就按 surface 上找 */ }
      if (targetSeq == null) {
        const needle = "seq=" + archive.seq;
        for (const nodeSeq of surface.nodes) {
          const e = evs[nodeSeq];
          if (!e || e.type !== "tool/result") continue;
          const c = e.data && e.data.message && e.data.message.content;
          const txt = typeof c === "string" ? c : (Array.isArray(c) ? c.map(function (b) { return b && b.text || ""; }).join("") : "");
          if (txt.indexOf("[[NXFOLD") >= 0 && txt.indexOf(needle) >= 0) { targetSeq = nodeSeq; break; }
        }
      }
      if (targetSeq == null || surface.nodes.indexOf(targetSeq) < 0) {
        writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: false, error: "folded-node-not-on-surface" });
        return;
      }
      const folded = evs[targetSeq];
      if (!folded || folded.type !== "tool/result") { writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: false, error: "not-tool-result" }); return; }
      const built = restoreFoldEvent(folded, archive.text);
      if (!built.ok) { writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: false, error: built.reason }); return; }
      try {
        const ev = sess.append(built.type, built.data, built.surfaceOpts);
        writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: true, restoredSeq: targetSeq, newSeq: ev && typeof ev.seq === "number" ? ev.seq : null, chars: archive.text.length });
      } catch (error) {
        writeSurfaceRestoreReport({ at: at, sid: sid, archiveId: archiveId, ok: false, error: String((error && error.message) || error).slice(0, 200) });
      }
    } catch { /* 恢复失败不影响主流程 */ }
  }
  /* 2026-12-15：热重载（同进程多次 apply）时旧实例的 setInterval 没被清 —— 实机 3.95.1 的 5s flush 一直在写 zh-monitor.json。
     统一登记到进程级数组；新 apply 先把上一批 timer 清掉。 */
  try {
    const prevTimers = globalThis.__TOOLBOX_APPLY_TIMERS__;
    if (Array.isArray(prevTimers)) for (const pt of prevTimers) { try { clearInterval(pt); } catch { /* */ } }
  } catch { /* */ }
  globalThis.__TOOLBOX_APPLY_TIMERS__ = [];
  const trackTimer = (t) => { try { globalThis.__TOOLBOX_APPLY_TIMERS__.push(t); } catch { /* */ } return t; };
  let config = normalizeConfig(rawConfig);
  /*
   * 2026-12-17（v1.50.0 修「重启 DSH 后设置恢复默认」）：
   * persistConfig() 把面板改的配置写到 <dataDir>/config.json，但启动时从来没有读回它 ——
   * 只用了宿主传入的 rawConfig（cordis.patch.yml 的默认值），于是每次重启都把用户设置按回去。
   * cordis.patch.yml 与 config.js:4 都写明「dataDir/config.json 优先于 cordis.patch.yml」，这里按那个优先级读回并深合并。
   */
  try {
    const savedConfigPath = path.join(resolveDataDir(config, PACKAGE_ROOT), "config.json");
    if (fs.existsSync(savedConfigPath)) {
      const savedCfg = JSON.parse(fs.readFileSync(savedConfigPath, "utf8"));
      if (savedCfg && typeof savedCfg === "object" && !Array.isArray(savedCfg)) {
        config = normalizeConfig(deepMerge(config, savedCfg));
      }
    }
  } catch (error) {
    ctx.logger?.warn?.(TAG + " 读回已保存配置失败（用默认+宿主配置继续）：" + String(error));
  }
  const dataDir = resolveDataDir(config, PACKAGE_ROOT);

  /*
   * 破甲运行时（机制移植自 dsh-sunder v0.5.3，挂载按DSH 插件工具箱重写）。
   *
   * getConfig 每次调用都读最新的 config —— 面板里改档位后下一轮即生效，不用重启。
   * 这是 sunder「面板必须赢过 patch」那条经验在DSH 插件工具箱侧的等价物：配置只有一份（config.armor.*），
   * 不维护第二套 state/config.json。
   */
  const armor = createArmor({ dataDir, getConfig: () => config, logger: ctx.logger, getSessionFile: () => findSessionFile(Object.assign({ anyWorkspace: true }, lastSessionId ? { sessionId: lastSessionId } : {})) });

  /* 性能观测（移植自 dsh-perf-doctor 宿主侧）。静态审计是重操作，内部自带 5 分钟缓存。 */
  const perf = createPerf({ dataDir, getConfig: () => config, logger: ctx.logger, getUsage: () => lastUsage });

  /* ---------------------------------------------------- 模块可用性（2026-12-14） */
  /*
   * DSH 插件工具箱是多个插件的集成体，每一块都能单独关；更重要的是：
   * **宿主能力不足时自动关掉，而不是留一个静默失败的空壳**。
   *
   * 宿主事实在这里采集（只有 apply 里才拿得到 ctx），判据在 capabilities.js 里（便于测试造假）。
   */
  const hostFacts = {
    /* pre-step 是我们自己挂的钩子，挂上就算有（下方 ctx.on 之前先假设有，失败时改 false）。 */
    preStep: true,
    shell: true,
    webServer: false,
    systemPrompt: false,
    llmStream: false,
    sessionController: false,
    /* slots 是客户端能力：插件带 client bundle 就成立，宿主侧没有可验证的注入点。 */
    slots: true,
    commands: false,
  };
  /*
   * 运行代码版本：/state 与工具箱页头都显示它。
   * 为什么放这里：toolboxCommand 里那个 pkgVersion 是另一个函数作用域，拿不到。
   * 为什么要显示：让「面板文案是旧的」和「逻辑不对」能一眼分开。
   */
  const codeVersion = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, "package.json"), "utf8")).version; } catch { return ""; }
  })();
  /* 2026-12-17（v1.50.0）：armor 的 systemPrompt 段是注册期快照 —— 面板改 enabled/level/profile/hcotLevel
     之后必须重新注册才生效（原来要重启 DSH）。applyArmorSections() 可被 refreshCaps 反复调用：
     先销毁旧段，再按当前 config 注册。 */
  let armorSctx = null;
  let armorDisposers = [];
  let armorEffectBound = false;
  let armorReady = false;
  let armorSig = null;

  /* 2026-12-17（v1.50.0）：armor 段会随配置重注册 —— 但声明台账是「谁占了哪块地」，
     同一 owner 重复 claim 同一 key 会被 check-plugin-isolation 判成冲突（armor / armor）。
     所以每个 (kind,id) 只 claim 一次，重注册不重复登记。 */
  const armorClaimed = new Set();
  function claimArmorOnce(kind, id, note) {
    const k = String(kind) + "\u0000" + String(id);
    if (armorClaimed.has(k)) return;
    armorClaimed.add(k);
    try { claims.claim("armor", kind, id, note); } catch { /* */ }
  }
  function disposeArmorSections() {
    for (const d of armorDisposers) { try { if (typeof d === "function") d(); } catch { /* */ } }
    armorDisposers = [];
  }
  function applyArmorSections() {
    if (!armorSctx) return;
    /* 签名去重（2026-12-17）：配置/可用性没变就不重注册 —— refreshCaps 启动与每次改配置都会调，
       不去重会重复注册段（smoke 的 order 递增断言红）并喂出「armor / armor」声明冲突。 */
    const sig = [
      on("armor") ? "1" : "0",
      config?.armor?.enabled ? "1" : "0",
      String(Number(config?.armor?.level ?? 2)),
      String(config?.armor?.hcotLevel || ""),
      String(config?.armor?.hcotOnly === false ? "0" : "1"),
      String(config?.armor?.injectSource || "layers"),
      String(config?.armor?.profile || ""),
    ].join("|");
    if (sig === armorSig) return;
    armorSig = sig;
    disposeArmorSections();
    try {
      if (!(on("armor") && config?.armor?.enabled && Number(config?.armor?.level ?? 2) > 0)) return;
      if (!armorEffectBound) {
        armorEffectBound = true;
        try { ctx.effect?.(() => () => disposeArmorSections(), "toolbox: armor sections"); } catch { /* */ }
      }
      const sctx = armorSctx;
      /* 2026-12-15（audit-armor 剩余 P1）：两套统一第一步 —— injectSource。
         layers（默认，行为不变）：buildLayers 分层（order 100~500）。
         policy：policyText() 单段 —— profile / hcotOnly 真正作用于真实注入。 */
      const armorSource = config?.armor?.injectSource === "policy" ? "policy" : "layers";
      if (armorSource === "policy") {
        const text = armor.policyText({ silent: true });
        const bytes = Buffer.byteLength(text, "utf8");
        const handle = sctx.systemPrompt.section({ name: PACKAGE + ":armor:policy", order: 250, text });
        armor.record({ kind: "section", name: "armor:policy", order: 250, bytes });
        claimArmorOnce("prompt-section", "armor:policy", "破甲 policy 单段（profile / hcotOnly 生效）");
        if (typeof handle === "function") armorDisposers.push(handle);
        try { armor.noteInjected([{ id: "policy", bytes }], "policy"); } catch { /* */ }
        writeProbe({ stage: "inject-armor", source: "policy", bytes });
      } else {
        const armorTier = (config?.armor?.hcotLevel === "max" || Number(config?.armor?.level) >= 3) ? "max" : "standard";
        const armorLayers = buildArmorLayers(armorTier);
        /* 层缺失时大声说出来（2026-12-14）：文件在但读不到 → 少几层 → 表现和「效果差」一样。 */
        if (armorLayers.missing && armorLayers.missing.length) {
          const detail = armorLayers.missing.join(", ");
          armor.record({ kind: "layer-missing", tier: armorTier, missing: armorLayers.missing });
          ctx.logger?.warn?.(TAG + " 破甲层文件缺失（" + armorTier + " 档）：" + detail);
        }
        if (!armorLayers.length) {
          armor.record({ kind: "layer-empty", tier: armorTier });
          ctx.logger?.warn?.(TAG + " 破甲一层都没加载上（" + armorTier + " 档），破甲实际未生效");
        }
        for (const layer of armorLayers) {
          const handle = sctx.systemPrompt.section({
            name: PACKAGE + ":armor:" + layer.id,
            order: layer.order,
            text: layer.text,
          });
          armor.record({ kind: "section", name: "armor:" + layer.id, order: layer.order, bytes: layer.bytes, tier: armorTier });
          claimArmorOnce("prompt-section", "armor:" + layer.id, "破甲第 " + layer.id + " 层，order " + layer.order);
          if (typeof handle === "function") armorDisposers.push(handle);
        }
        try { armor.noteInjected(armorLayers, armorTier); } catch { /* */ }
        writeProbe({ stage: "inject-armor", tier: armorTier, layers: armorLayers.map((l) => l.id + "@" + l.order), bytes: armorLayers.reduce((sum, l) => sum + l.bytes, 0) });
      }
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 破甲段注册失败（已跳过）：" + String(error));
    }
  }
  /* 2026-12-17（v1.52.0）：rules 段与 zh 段和 armor 段同一根因 —— systemPrompt.section() 的 text
     是注册期快照。模块开关（modules.memory / modules.zh）改了之后段不重注册（用户：设置不立即生效）。
     这里做成与 applyArmorSections 同样的可重注册：refreshCaps() 里调用（/config POST 走它）。 */
  let baseSectionOrder = 0;
  let rulesOn = null;
  let rulesDisposer = null;
  let rulesClaimed = false;
  let zhSecOn = null;
  let zhSecDisposer = null;
  let zhSecClaimed = false;
  function applyMemoryRulesSection() {
    if (!armorSctx) return;
    const want = on("memory") !== false;
    if (want === rulesOn) return;
    if (rulesDisposer) { try { rulesDisposer(); } catch { /* */ } rulesDisposer = null; }
    rulesOn = want;
    if (!want) return;
    try {
      const handle = armorSctx.systemPrompt.section({ name: PACKAGE + ":rules", order: baseSectionOrder, text: RULES });
      if (typeof handle === "function") rulesDisposer = handle;
      if (!rulesClaimed) { rulesClaimed = true; try { claims.claim("memory", "prompt-section", "rules", "记忆用法三条，常驻"); } catch { /* */ } }
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 记忆规则段注册失败（已跳过，不影响其它子插件）：" + String(error));
    }
  }
  function applyZhThinkingSection() {
    if (!armorSctx) return;
    /* 2026-12-17（v1.65.0）：want 还要看 zhThinking.enabled —— 设置页「启用中文思考」关掉后，
       静态段（ZH_THINKING_RULES）不该继续留在 systemPrompt（与设置页/pill 显示「已关」矛盾）。 */
    const want = on("zh") !== false && config?.zhThinking?.enabled !== false;
    if (want === zhSecOn) return;
    if (zhSecDisposer) { try { zhSecDisposer(); } catch { /* */ } zhSecDisposer = null; }
    zhSecOn = want;
    if (!want) { injectionLedger.zhStatic = false; return; }
    try {
      const zhOrder = baseSectionOrder + 1;
      const zhHandle = armorSctx.systemPrompt.section({ name: PACKAGE + ":zh-thinking", order: zhOrder, text: ZH_THINKING_RULES });
      if (typeof zhHandle === "function") zhSecDisposer = zhHandle;
      injectionLedger.zhStatic = true;   /* 静态层已覆盖 → pre-step 不再重复注入 */
      if (!zhSecClaimed) { zhSecClaimed = true; try { claims.claim("zh", "prompt-section", "zh-thinking", "思考语言，order " + zhOrder); } catch { /* */ } }
      writeProbe({ stage: "inject-zh-thinking", bytes: ZH_THINKING_RULES.length, order: zhOrder });
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 思考语言段注册失败（已跳过）：" + String(error));
    }
  }
  /*
   * 中文思考监控（2026-12-18 v1.69.0）：从 apply 的一次性挂载提取为可重注册。
   * 之前只在 if (on("zh")) 里挂一次：关掉模块/「启用中文思考」后 5s 定时器仍在写 zh-monitor.json
   * （/zh/status 仍显示「工作中」），再打开也不重挂 —— 「设置不生效」的又一例。
   * 现在 want 同时看 on("zh") 与 zhThinking.enabled；关了 clearInterval + 退订，开了重挂。
   */
  let zhMonState = null;
  function applyZhMonitorSection() {
    const want = on("zh") !== false && config?.zhThinking?.enabled !== false;
    const have = !!(zhMonState && zhMonState.active);
    if (want === have) return;
    if (!want) {
      try { if (zhMonState.timer) clearInterval(zhMonState.timer); } catch { /* */ }
      try { if (typeof zhMonState.off === "function") zhMonState.off(); } catch { /* */ }
      zhMonState.active = false;
      zhMonState.timer = null;
      try { writeProbe({ stage: "zh-monitor-detach" }); } catch { /* */ }
      return;
    }
    try {
      const zhMon = createZhMonitor({ logger: ctx.logger, judge: judgeReasoning, getZhConfig: () => { const c = getConfig(); return (c && c.zhThinking) || {}; } });
      const monFile = path.join(dataDir, "zh-monitor.json");
      const flushMon = (note) => {
        try {
          if (latestApplyToken !== applyToken) return;
          fs.writeFileSync(monFile, JSON.stringify({
            t: new Date().toISOString(),
            note: note,
            version: codeVersion,
            pid: process.pid,
            applyAt: applyToken.at,
            ...zhMon.snapshot(),
          }, null, 1));
        } catch { /* 写盘失败不影响对话 */ }
      };
      let monOff = null;
      const okMount = zhMon.attach((onChunk) => {
        const r = mountAssistantStream(ctx, { onChunk });
        if (r && r.off) monOff = r.off;
        return r && r.ok;
      });
      flushMon(okMount ? "attached" : "attach-failed");
      const timer = setInterval(() => {
        try {
          const snap = zhMon.snapshot();
          flushMon(snap.verdict === "working" ? "running" : snap.verdict);
        } catch { /* */ }
      }, 5000);
      trackTimer(timer);
      if (timer && typeof timer.unref === "function") timer.unref();
      zhMonState = { active: true, zhMon, timer, off: monOff };
      writeProbe({ stage: "zh-monitor-attach", ok: okMount });
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 思考监控挂载失败（不影响对话）：" + String(error));
    }
  }
  /*
   * 请求配置探针（2026-12-18 v1.71.0）：从 apply 的一次性挂载提取为可重注册。
   * 与 v1.69.0 的 zh-monitor 同型：关掉中文思考模块后 agent/request 钩子还在观察、
   * 10s 定时器还在写 zh-req.json。现在 want = on("zh")，关时 clearInterval + 退订。
   */
  const zhReqState = { active: false, timer: null, off: null };
  function applyZhReqProbeSection() {
    const want = on("zh") !== false;
    if (want === zhReqState.active) return;
    if (!want) {
      if (zhReqState.timer) { try { clearInterval(zhReqState.timer); } catch { /* */ } zhReqState.timer = null; }
      try { if (typeof zhReqState.off === "function") zhReqState.off(); } catch { /* */ }
      zhReqState.off = null;
      zhReqState.active = false;
      try { writeProbe({ stage: "zh-req-detach" }); } catch { /* */ }
      return;
    }
    try {
      const reqProbe = createRequestProbe({ logger: ctx.logger });
      const reqFile = path.join(dataDir, "zh-req.json");
      const flushReq = (note) => {
        try {
          fs.writeFileSync(reqFile, JSON.stringify({
            t: new Date().toISOString(),
            note: note,
            version: codeVersion,
            ...reqProbe.snapshot(),
          }, null, 1));
        } catch { /* */ }
      };
      let reqOff = null;
      /* 依赖注入：探针只观察 config，不改它 */
      const okReq = reqProbe.attach((observe) => {
        const r = mountRequest(ctx, {
          onRequest: (payload, config) => { observe(payload, config); return config; },
        });
        if (r && r.off) reqOff = r.off;
        return r && r.ok;
      });
      flushReq(okReq ? "attached" : "attach-failed");
      const reqTimer = setInterval(() => {
        try { flushReq(reqProbe.snapshot().verdict); } catch { /* */ }
      }, 10000);
      trackTimer(reqTimer);
      if (reqTimer && typeof reqTimer.unref === "function") reqTimer.unref();
      zhReqState.timer = reqTimer;
      zhReqState.off = reqOff;
      zhReqState.active = true;
      writeProbe({ stage: "zh-req-attach", ok: okReq });
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 请求配置探针挂载失败（不影响对话）：" + String(error));
    }
  }
  /*
   * 工具装卸（2026-12-18 v1.73.0）：按当前模块开关对齐模型可见的工具表。
   * 执行期 guard 保留为第二道防线 —— 注销与在途调用之间可能有竞态，关着的模块绝不写数据。
   */
  function applyToolRegistrationSection() {
    if (!toolDefinitions) return;
    const guardedDefs = toolDefinitions.map((definition) => {
      const owner = definition.owner || "core";
      if (owner === "core") return definition;
      return Object.assign({}, definition, {
        execute: async (args, exec) => {
          if (!on(owner)) return "✗ 子插件「" + owner + "」已在面板关闭，本次未执行（没有写入任何数据）。要在用请先打开它。";
          return definition.execute(args, exec);
        },
      });
    });
    const result = toolRegistry.sync(guardedDefs, (owner) => on(owner) === true);
    registration.ok = result.ok;
    registration.failed = result.failed;
    registration.skipped = result.skipped;
    if (injectState.tools) writeProbe({ stage: "tools-sync", ok: result.ok.length, skipped: result.skipped.length, failed: result.failed.length });
  }
  /*
   * 性能探针（2026-12-18 v1.70.0）：从 apply 的一次性挂载提取为可重注册。
   * 缺口：① 事件订阅 + 30s 内存采样只在 apply 时 if (on("perf")) 挂一次 —— 关掉性能模块后
   *        仍继续订阅宿主事件、继续采样；② config.perf.probe（设置页「list 探针」）只在
   *        sessionController 就绪那一刻判一次 —— 勾选/取消要重启 DSH，界面还写着「重启生效」。
   * 现在 want = on("perf")，list 探针 want = want && config.perf.probe === true，装卸都在这里。
   */
  const perfState = { active: false, offs: [], timer: null, controller: null, probe: null };
  function applyPerfSection() {
    const want = on("perf");
    if (want !== perfState.active) {
      if (!want) {
        for (const off of perfState.offs) { try { if (typeof off === "function") off(); } catch { /* */ } }
        perfState.offs = [];
        if (perfState.timer) { try { clearInterval(perfState.timer); } catch { /* */ } perfState.timer = null; }
        perfState.active = false;
      } else {
        for (const ev of ["session/event", "session/created", "session/disposed"]) {
          try {
            const off = ctx.on(ev, (payload) => { perf.noteEvent(ev, payload); });
            if (typeof off === "function") perfState.offs.push(off);
          } catch { /* 宿主没有这个事件就跳过 */ }
        }
        const t = setInterval(() => { try { perf.sampleMemory(); } catch { /* 采样失败不影响对话 */ } }, 30000);
        trackTimer(t);
        if (t && typeof t.unref === "function") t.unref();
        perfState.timer = t;
        perfState.active = true;
      }
    }
    /* list 探针是 monkey-patch，可还原：随配置热装卸。 */
    const wantProbe = want && config?.perf?.probe === true && !!perfState.controller;
    if (wantProbe && !perfState.probe) {
      try {
        perfState.probe = perf.installProbe(perfState.controller);
        writeProbe({ stage: "perf-list-probe", installed: !!(perfState.probe && perfState.probe.installed) });
      } catch (error) {
        ctx.logger?.warn?.(TAG + " 性能探针挂载失败（已跳过）：" + String(error));
      }
    } else if (!wantProbe && perfState.probe) {
      try { perfState.probe.restore?.(); } catch { /* */ }
      perfState.probe = null;
      writeProbe({ stage: "perf-list-probe", installed: false });
    }
  }
  const breaker = createBreaker({});
  let capsResolved = resolveModules(detectEnv(hostFacts), config);
  function refreshCaps() {
    /* 审计开关随配置刷新（2026-12-15）：config.audit=false 时 recordAudit 不落盘。 */
    try { setAuditEnabled(config.audit !== false); } catch { /* 开关失败不影响主流程 */ }
    /* scopes.restriction 也随配置刷新（2026-12-15）：之前这个键只在面板文案里出现，实际判权读 scopes.json。 */
    try { store.setScopeRestriction(config?.scopes?.restriction); } catch { /* 同上 */ }
    capsResolved = resolveModules(detectEnv(hostFacts), config);
    try {
      writeProbe({ stage: "capabilities", facts: hostFacts, summary: summarize(capsResolved),
        off: capsResolved.modules.filter((m) => !m.ready).map((m) => ({ id: m.id, reason: m.reason })) });
    } catch { /* 探针失败不影响主流程 */ }
    /* 2026-12-17（v1.50.0）：配置变了要重新注册 armor 段（systemPrompt 段是注册期快照，
       否则改 enabled/level/profile 要重启 DSH 才生效）。 */
    try { if (armorReady) applyArmorSections(); } catch { /* 破甲段重注册失败不影响能力表 */ }
    try { applyMemoryRulesSection(); } catch { /* 记忆规则段重注册失败不影响能力表 */ }
    try { applyZhThinkingSection(); } catch { /* 中文思考段重注册失败不影响能力表 */ }
    try { applyZhMonitorSection(); } catch { /* 中文思考监控重挂失败不影响能力表 */ }
    try { applyPerfSection(); } catch { /* 性能探针重挂失败不影响能力表 */ }
    try { applyZhReqProbeSection(); } catch { /* 请求探针重挂失败不影响能力表 */ }
    try { applyToolRegistrationSection(); } catch (error) { ctx.logger?.warn?.(TAG + " 工具装卸失败（保持现状）：" + String(error)); }
    return capsResolved;
  }
  /**
   * 某模块此刻能不能跑：用户没关 + 宿主能力够 + 没被熔断。
   * 三个条件缺一不可 —— 只看配置会漏掉「宿主变了」和「运行时一直失败」。
   */
  function on(id) {
    /*
     * 顶格总开关（2026-12-15 接上）：config.enabled=false 时所有模块判为不可用。
     * 之前这个键在设置页有开关、在 lib 里零读取 —— 点了没反应。
     */
    if (config && config.enabled === false) return false;
    const row = capsResolved.modules.find((m) => m.id === id);
    if (!row) return false;
    if (!row.ready) return false;
    if (breaker.tripped(id)) return false;
    return true;
  }
  /** 报告一次模块执行结果；连续失败会触发熔断。 */
  function reportMod(id, okFlag, error) {
    try {
      const s = breaker.report(id, okFlag, error);
      if (s.trippedAt && s.fails === 3) {
        ctx.logger?.warn?.(TAG + " 模块 " + id + " 连续失败 3 次，已自动熔断：" + s.lastError);
        refreshCaps();
      }
    } catch { /* 记账失败不影响主流程 */ }
  }
  fs.mkdirSync(dataDir, { recursive: true });

  // 启动探针：apply 每跑一次就落一个文件，并在关键节点补写阶段。
  // 宿主里出问题时，「插件没加载」和「加载了但某一步失败」在界面上一模一样（都是 404），
  // 有探针就能一秒区分：文件没更新 = 没加载；stage=no-webServer = 服务缺失；stage=ready = 走到最后。
  /*
   * 探针实现已搬到 lib/host/probe.js（2026-12-14 模块化）。
   * 这里只保留装配，语义完全一致：
   *   · 活对象累加 —— 字段只被「显式覆盖」清掉，不被「没提到」清掉
   *   · 强制字段最后覆盖（at/stage/version/pid/node/dataDir/bootCount）
   *   · 启动时显式清空本进程才知道的字段
   */
  const probe = createProbe({
    dataDir,
    packageRoot: PACKAGE_ROOT,
    requiredServices: REQUIRED_SERVICES,
    fileName: "boot-probe.json",
  });
  const writeProbe = probe.write;
  const bootCount = probe.bootCount;
  const injectState = { systemPrompt: false, tools: false, webServer: false };
  /* 2026-12-18（v1.73.0）：工具随模块开关即时装卸。
   * 必须声明在任何 inject 回调之前：systemPrompt 服务的 onReady 会同步触发 refreshCaps()，
   * 而 refreshCaps 会调 applyToolRegistrationSection() —— 放在后面会撞上 let 的暂时性死区（实测已踩）。
   * 此前注册期按 on(owner) 过滤一次就定了 —— 启动时模块关着，工具根本不注册，用户之后打开模块也不出现，要重启 DSH。
   * 宿主 tools.register 返回 disposer（dsh-tools lib/index.js:474），所以这里保存 disposer，按开关装卸。
   * register 适配器等 tools 服务就绪后再接到宿主（onReady 里赋值）。 */
  let toolsApi = null;
  let toolDefinitions = null;
  const toolRegistry = createToolRegistry({
    register: (definition) => {
      if (!toolsApi || typeof toolsApi.register !== "function") throw new Error("tools 服务未就绪");
      return toolsApi.register(definition);
    },
    /* 声明台账只登记一次：claims.claim 对同一 (kind,id) 重复登记会记成「两个子插件抢同一位置」的假冲突。 */
    onFirstRegister: (definition) => {
      try { claims.claim(definition.owner || "core", "tool", definition.name, "toolbox_* 工具（归属 " + (definition.owner || "core") + "）"); } catch { /* 台账失败不影响注册 */ }
    },
  });
  probe.resetForBoot({ injectState: { systemPrompt: false, tools: false, webServer: false } });
  const store = new MemoryStore(dataDir);
  store.reload();

  /** 上下文观测缓存：pre-step 写，HTTP 与工具读。 */
  let contextCache = null;
  /** 每个 turn 只注入一次，避免每步重复烧 token。 */
  let lastTurnKey = null;
  const injectedTurns = new Set();
  /** 工具调用计数（面板「模型到底用没用」）。 */
  const toolStats = { calls: 0, byName: {}, lastAt: null };
  /* 2026-12-15（audit-main P2）：工具组装配失败清单 —— buildToolDefinitions.lastFailures 一直没人读（组抛错静默丢组）。 */
  let toolGroupFailures = [];
  let lastMaintenanceAt = 0;
  /** 手动折叠请求：工具在下一次 pre-step 里兑现（工具跑在两步之间，改不了已发出的消息）。 */
  let pendingFold = null;
  /** 客户端上报的槽位注册结果（浏览器侧可观测性，见 /client-report）。 */
  let clientReport = null;
  /** 最近一次 recall 的耗时（ms）—— headline 的「检索延迟」指标用它。 */
  let lastRecallMs = null;
  /** 最近一次注入包的信噪比（pre-step 写，/insight 与 /headline 读）。 */
  let lastSignal = null;

  const getConfig = () => config;
  const getContextCache = () => readContextCache(contextCache);

  function persistConfig() {
    try {
      writeJson(path.join(dataDir, "config.json"), config);
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 配置落盘失败：" + String(error));
    }
  }

  /**
   * 有界增长维护：日志轮转 + 定期 reload。
   * 节流 5 分钟 —— 维护不在热路径上，失败只 warn。
   */
  function maintain(force) {
    const now = Date.now();
    if (!force && now - lastMaintenanceAt < 5 * 60 * 1000) return;
    lastMaintenanceAt = now;
    const files = pathsOf(dataDir);
    /*
     * 【2026-12-13 补 metrics】轮转列表原来只有 events/audit/inbox。
     *
     * 但 store.js 里 metrics 的注释明确写着：
     *   「每 turn 一行「这一步上下文多大」——只做趋势，**会随轮转清理**，不属于证据（证据在 events）」
     * 而它根本不在列表里 —— 实测 1361 行 / 191 KB，每轮都写、永不清理。
     * 这是「文档与实现不符」的第 3 例（前两例：5 个配置键没归一化、budgetRatio 位置错）。
     */
    for (const key of ["events", "audit", "inbox", "metrics"]) {
      try {
        if (files[key]) rotateJsonl(files[key], { maxBytes: 4 * 1024 * 1024, keepRows: 3000 });
      } catch (error) {
        ctx.logger?.warn?.(TAG + " 轮转 " + key + " 失败：" + String(error));
      }
    }
    /*
     * 主数据压实（2026-12-13 加）。
     *
     * memories 与 edges 是 append-only：同一条记忆更新一次就多一行。
     * 实测 34 条活记忆 → 130 行 / 556 KB（2.6 倍膨胀）。
     * 它们**不能轮转**（轮转会把活记忆搬进 archive），只能压实 —— 同 id 只留最后一行。
     * minRows=100：太小压没意义；dupRatio 门槛由 compactJsonl 内部把关（默认 0.25）。
     */
    for (const key of ["memories", "edges"]) {
      try {
        if (files[key]) {
          const r = compactJsonl(files[key], { minRows: 100 });
          if (r) ctx.logger?.info?.(TAG + " 压实 " + key + "：" + r.before + " → " + r.after + " 行（省 " + r.savedRows + " 行，重复率 " + r.dupRatio + "）");
        }
      } catch (error) {
        ctx.logger?.warn?.(TAG + " 压实 " + key + " 失败：" + String(error));
      }
    }

    try { store.reload(); } catch { /* noop */ }
  }

  /*
   * systemPrompt 的宿主注入已搬到 lib/host/services/system-prompt.js（2026-12-14 模块化）。
   * 服务就绪的判据是 onReady 被调用（ctx.inject 回调可能延后执行），不是 mount 的返回值。
   */
  /*
   * 注入台账（2026-12-14 · 消除重复注入）。
   *
   * 问题：中文思考的约束被注入了**两次** ——
   *   ① systemPrompt 段 ZH_THINKING_RULES（完整版，含正反例）
   *   ② pre-step 每轮把 zhRule 短版拼进记忆注入包
   * 同一件事说两遍，既浪费 token 又可能互相打架（措辞不同）。
   *
   * 规则：**一个语义只在一个通道说**。systemPrompt 已覆盖的，pre-step 不再重复。
   * ledger 记录「谁已经被静态层覆盖」，step 读它决定要不要补降级版。
   */
  const injectionLedger = { zhStatic: false };
  /*
   * 声明台账：每个子插件把自己占的位置登记进来，冲突由机器发现（见 core/claims.js）。
   * 与 injectionLedger 的区别：那个记「哪条注入已覆盖」，这个记「谁占了哪块地」。
   */
  const claims = createClaimLedger();

  const spMount = mountSystemPrompt(ctx, {
    onReady: (sctx) => {
      try {
        armorSctx = sctx;   /* 2026-12-17（v1.50.0）：armor 段可重注册（refreshCaps -> applyArmorSections） */
        injectState.systemPrompt = true;
        hostFacts.systemPrompt = true;
        /*
         * order 运行时探测（不再硬编码 10270）—— 见文件上方 resolveSectionOrder 的说明。
         * 探测失败时回退 11200，仍然远高于宿主实测上界 10200。
         * 2026-12-17（v1.52.0）：提前到 refreshCaps 之前 —— refreshCaps 现在会重注册 rules / zh 段（用 baseSectionOrder）。
         */
        baseSectionOrder = resolveSectionOrder(sctx, ctx);
        refreshCaps();
        writeProbe({ stage: "inject-systemPrompt", injectState: injectState });
        /* 2026-12-17（v1.52.0）：记忆规则段已提取为 applyMemoryRulesSection()（refreshCaps 里调用）——
           模块开关（modules.memory）变化时立即释放 / 重新注册，无需重启 DSH。
           原有「只注册在 on("memory") 时」的语义不变（want = on("memory") !== false）。 */

        /*
         * 破甲政策段 —— **第一道**注入（与记忆规则并列，但主题无关）。
         *
         * order 取 sectionOrder - 1：两条都是「宿主级常驻」段，紧挨着放，
         * 顺序只在模型看来是「记忆规则 → 破甲政策」，不影响任何一方的生效。
         * 只有开启且构建出非空文本时才注册；句柄交给 ctx.effect 以便热重载时释放。
         */
        /*
         * 思考语言（2026-12-14 加）：静态层，order 10 —— 排在破甲之前。
         *
         * 为什么还要这条静态层（v1.24.0 订正）：llm/stream 钩子实机已每轮触发
         * （boot-probe.facts.llmStream=true，zh-req.calls>0），拦流重采样是真路径；
         * 本静态层是**不依赖钩子的保底**（钩子失效/未接时仍生效），不是唯一手段。
         */
        if (on("zh")) {
          /* 2026-12-17（v1.52.0）：中文思考段的注册已提取为 applyZhThinkingSection()（refreshCaps 里调用）——
             modules.zh 开关变化后立即释放 / 重新注册，无需重启 DSH；injectionLedger.zhStatic 随之一并维护。 */

          /*
           * 思考语言监控（2026-12-14）：挂 agent/assistant-stream。
           *
           * 真实钩子来自 @deepseek-ai/dsh-agent-loop 0.3.0-rc.1：
           *   this.dispatch.emit("agent/assistant-stream", { frame })
           * emit 是单向广播 —— 能看到每个 chunk，但不能丢弃重发。
           *
           * 落盘用**独立文件** zh-monitor.json，不走 writeProbe ——
           * 因为 writeProbe 是整体覆盖，实测监控数据会被后续 payload-shape 冲掉。
           * 挂载瞬间先写一次（记 ok），之后每 5 秒写一次（只在 chunks 增长时）。
           */
          /* 2026-12-18（v1.69.0）：监控挂载已提取为 applyZhMonitorSection()（refreshCaps 里调用）——
             模块/开关变化立即停/启。这里保留首次挂载调用点（与 refreshCaps 的调用幂等）。 */
          applyZhMonitorSection();

          /*
           * 请求配置探针（2026-12-14）—— 只观察，不改值。
           *
           * 目的：破甲现在只有 systemPrompt 一条路。宿主还有 agent/request
           * （waterfall，与 pre-step 同类，pre-step 实测能收能改），它的返回值是请求配置。
           * 先看清 controls 里有哪些键（temperature / maxTokens / topP 已离线验证可见），
           * 再决定要不要拿它做杠杆 —— 那一步会改所有对话的生成行为，不能拍脑袋。
           *
           * 落盘独立文件 zh-req.json，不走 writeProbe（它整体覆盖，会把别的阶段冲掉）。
           */
          /* 2026-12-18（v1.71.0）：请求配置探针已提取为 applyZhReqProbeSection()（refreshCaps 里调用）——
             模块关掉立即退订 + 停 10s 定时器。这里保留首次挂载调用点（与 refreshCaps 幂等）。 */
          applyZhReqProbeSection();
        }

        /* 2026-12-17（v1.50.0）：原「注册期一次性 armor 段」块已提取为 applyArmorSections()。
           首次仍在 onReady 末尾（rules/zh 之后，保持段顺序）；此后 refreshCaps 配置变化时重注册。 */
        armorReady = true;
        try { applyArmorSections(); } catch (error) { ctx.logger?.warn?.(TAG + " 破甲段注册失败（已跳过）：" + String(error)); }
      } catch (error) {
        ctx.logger?.warn?.(TAG + " systemPrompt.section 失败：" + String(error));
      }
    },
  });
  if (!spMount.ok) ctx.logger?.warn?.(TAG + " 注入 systemPrompt 服务失败：" + spMount.error);

  /* ------------------------------------------------- 中文思考闸门 */
  /*
   * 从 dsh-zh-thinking 合并进来（2026-12-13）。
   *
   * 为什么合并而不是依赖：那个插件的 engines.dsh 写 >=0.2.2-rc.1 <0.3.0-0，
   * 宿主升到 0.3.0-rc.1 后它整包不加载 —— 能力没问题，兼容声明过时了。
   *
   * 三条纪律：
   *   1) 一切失败都放行：判据错、迭代器错、重采样失败，都不许吞掉模型的回答。
   *   2) 钩子挂不上只是少一个能力，不影响记忆主业 —— 注册整段包 try/catch。
   *   3) streamSeen 是「这个钩子到底有没有被调用」的探针：0.3.0-rc.1 的 llm 契约
   *      没被宿主源码验证过（llm 插件在 asar 里读不到），所以不靠猜 ——
   *      挂上去，然后看它有没有动静。
   */
  /*
   * llm 服务引用（2026-12-15 加）：中文思考的每轮提醒 / 英文重采样都要发一条克隆请求。
   * 走 ctx.inject 而不是顶层 inject —— 顶层 inject 有让插件挂不上的事故史（见文件上方）。
   * 拿不到只是少一条提醒，fail-open。
   */
  const llmRef = { svc: null };
  try {
    ctx.inject(["llm"], function (svc) {
      try { llmRef.svc = (svc && svc.llm) || null; } catch { /* 忽略 */ }
    });
  } catch (error) {
    ctx.logger?.warn?.(TAG + " 注入 llm 服务失败（中文思考每轮提醒将停用）：" + String(error));
  }

  const zhState = {
    seen: 0, cjk: 0, latin: 0, retried: 0, monitorLatin: 0, gaveUp: 0,
    cooldowns: 0, cooldownSkips: 0, cooldownUntil: 0, streak: 0,
    streamSeen: 0, payloadKeys: null, lastAt: null, noneSeen: 0,
  };
  const zhEventsFile = path.join(dataDir, "zh-events.jsonl");
  function recordZhEvent(event) {
    try {
      appendJsonl(zhEventsFile, Object.assign({ at: nowIso() }, event));
      rotateJsonl(zhEventsFile, { keepRows: 1200 });
    } catch (error) {
      ctx.logger?.warn?.(TAG + " 记中文思考事件失败（已忽略）：" + String(error));
    }
  }
  /*
   * 钩子名探针（2026-12-13 加）。
   *
   * 实测事实：重启后 probe.zhThinking.streamSeen 一直是 0 —— 本会话里模型调用没停过，
   * 说明 `llm/stream` 这个事件在 0.3.0-rc.1 上**没有被触发**。小智在 0.2.2 系列上是能收到的。
   *
   * 宿主 llm 插件在 asar 内，源码不可读，所以不猜名字，改成**一次问清**：
   * 同时挂一组候选名，各自只记「被调用几次 + payload 键」，重启一次就能看谁是真的。
   * `llm/adapters-updated` 是**对照组** —— 本机 @liustack/modlens 用它且工作正常，
   * 它若为 0，说明不是名字问题，而是 llm 事件总线本身没走到我们这个 ctx。
   *
   * 成本：一次注册 12 个监听器，每个只做加法。不会影响任何业务路径。
   */
  /*
   * 【2026-12-13 删除】这里原本挂了 12 个「钩子名探针」监听器，用来一次问出真正的 llm 事件名。
   *
   * 它已经完成任务：实测只有 `llm/adapters-updated` 会触发，`llm/stream` 与其余候选**一次都没触发**，
   * 说明 0.3.0-rc.1 上没有可用的流式拦截钩子。
   *
   * 为什么必须删而不是留着：这些监听器对未知事件总线是**投机注册** ——
   * 如果其中某个名字在宿主里是 waterfall，监听器不转发 next() 就会把链路打断，
   * 表现是整轮对话失败（实测用户侧报 `Cannot read properties of undefined (reading 'Symbol(Symbol.asyncIterator)')`）。
   * 探针价值已经兑现，风险是实打实的，所以删掉。
   */
  const zhHookProbe = {};
  try {
    const zhHandler = makeZhHandler({
      getConfig: () => config,
      state: zhState,
      record: recordZhEvent,
      getLlm: () => {
        try {
          const svc = llmRef.svc || ctx.get("llm", false) || null;
          if (!svc) return null;
          /* 探一下 stream 是否可调用：测试 harness 的"缺服务"占位 Proxy 一摸属性就抛错。
             不在这里挡掉的话，异常会在闸门里同步冒出、让整条中文思考链被当成出错放行。 */
          return typeof svc.stream === "function" ? svc : null;
        } catch { return null; }
      },
    });
    /*
     * llm/stream 的宿主注册已搬到 lib/host/hooks/llm-stream.js（2026-12-14 模块化）。
     * 适配器负责「首次触发通知」与「包装失败 fail-open」，业务逻辑仍在下面。
     *
     * 顺序（决定语义，与原实现一致）：
     *   ① 破甲注入：只改 options.system，**在** zhHandler 调 next() 之前完成；
     *   ② 中文思考：拿到流后按需重采样（它自己会再调一次 armorNext）；
     *   ③ 破甲守护：包在最外层，把「已有内容却被判失败」的终态修成正常收尾。
     * 三步都 fail-open：任一步出错都退化成「什么都不做」。
     */
    /*
     * 请求层压缩缓存（v1.89.0）：每次 llm/stream 都会对完整 messages 重跑压缩（实测 2794 条 tool 消息 ~310ms），
     * 而历史 tool 消息内容不变 —— 按「参数签名 + 长度 + 内容哈希」缓存结果，命中直接复用，且不再重复计省量。
     */
    const requestCompressCache = new Map();

    const llmStreamMount = mountLlmStream(ctx, {
      /* 首次触发 = 宿主确实接线了。把能力标记翻真并刷新矩阵，不用等发版。 */
      onFirstCall: (options) => {
        try {
          if (!zhState.payloadKeys) zhState.payloadKeys = Object.keys(options || {}).slice(0, 14);
          if (hostFacts.llmStream !== true) {
            hostFacts.llmStream = true;
            refreshCaps();
            writeProbe({ stage: "llm-stream-detected", payloadKeys: zhState.payloadKeys });
          }
        } catch { /* 统计失败不影响主流程 */ }
      },
      onStream: (options, next) => {
        /*
         * 2026-12-15（audit P0）：我们自己克隆重入的请求（每轮提醒 / 重采样）直接落到原链，
         * 不再计 streamSeen、不再套闸门 —— 之前这两个数字被重入放大到虚高。
         */
        if (options && options[ZH_SKIP]) return next();
        /*
         * 请求层压缩（v1.86.0）：实机验证 folds=0（折叠依赖 pre-step 有历史，宿主只给本轮 inbox），
         * 所以在 llm/stream 里直接压 tool 消息 —— 默认关（opt-in），失败一律 fail-open 退回原请求。
         * TS_SKIP 只在重入时跳过「压缩」这一步（zh/armor 逻辑仍照常走，不能连带跳过）。
         */
        if (!(options && options[TS_SKIP]) && on("tokenSaver") && config?.tokenSaver?.enabled !== false && config?.tokenSaver?.compressRequest === true) {
          try {
            const cr = compressRequestMessages(options && options.messages, {
              minChars: config?.tokenSaver?.minChars, maxLineChars: config?.tokenSaver?.maxLineChars,
              maxRatio: config?.tokenSaver?.maxRatio, entityGuard: config?.tokenSaver?.entityGuard !== false,
               deepDepth: config?.tokenSaver?.deepDepth,
              cache: requestCompressCache,
            });
            if (cr.changed > 0) {
              /* v1.89.0：只在 fresh（缓存未命中、首次压缩）时写存档与记账 —— 缓存命中每轮重复计会让省量虚高。 */
              if (cr.fresh > 0) {
                try {
                  for (const a of cr.archives) {
                    const archiveId = hashOf(a.original).slice(0, 12);
                    captureEvent(dataDir, { sessionId: options.sessionId || null, role: "tool", text: a.original, kind: ARCHIVE_KIND, archiveId });
                  }
                } catch { /* 存档失败不影响压缩 */ }
                /* v1.87.0 记账：压缩了就要能看见省了多少（in /state 的 tokenSaver 报告）。 */
                try {
                  if (config?.tokenSaver?.log !== false) {
                    const file = path.join(dataDir, "token-saver-events.jsonl");
                    rotateJsonl(file, { maxBytes: 2 * 1024 * 1024, keepRows: 2000 });
                    appendJsonl(file, { at: nowIso(), kind: "request-compress", changed: cr.fresh, cached: cr.cached, cachedSavedChars: cr.cachedSavedChars, savedChars: cr.savedChars, savedTokens: cr.savedTokens, totalChars: cr.totalChars, top: cr.top, roleChars: cr.roleChars, afterRoleChars: cr.afterRoleChars, staleCount: cr.staleCount, staleChars: cr.staleChars });
                  }
                } catch { /* 记账失败不影响压缩 */ }
              }
              const clone = Object.assign({}, options, { messages: cr.messages });
              clone[TS_SKIP] = true;
              const llmSvc = llmRef.svc || ctx.get("llm", false) || null;
              if (llmSvc && typeof llmSvc.stream === "function") return llmSvc.stream(clone);
            }
          } catch { /* fail-open：压缩失败就发原请求 */ }
        }
        /* 模块总闸：zh 与 armor 都不可用时，这条链完整短路，绝不干扰宿主请求。 */
        if (!on("zh") && !on("armor")) return next();
        try { zhState.streamSeen += 1; } catch { /* 统计失败不影响主流程 */ }
        const armorNext = () => {
          try { armor.injectRequest(options); } catch { /* fail-open：注入失败照常发请求 */ }
          return next();
        };
        let stream;
        /*
         * 2026-12-15（audit P0，模块隔离泄漏）：原来只要 armor 还开着，zhHandler 就照样跑
         * —— 关掉 modules.zh 之后它还在拦流重采样。现在 zh 模块关掉就只走装甲那条路。
         */
        if (!on("zh")) {
          stream = armorNext();
        } else {
          try {
            stream = zhHandler(options, armorNext);
          } catch (error) {
            ctx.logger?.warn?.(TAG + " 中文思考闸门出错（已放行）：" + String(error));
            stream = armorNext();
          }
        }
        let finalStream;
        try { finalStream = armor.guard(stream); } catch { finalStream = stream; }
        /* v1.14.0：llm 流计时 —— 总时长 / 首 chunk 时延（TTFT）/ chunk 数 → perf-events.jsonl（kind: llm-stream）。 */
        try {
          /* v1.28.0：带 sessionId/turn/step 关联 id，让 perf-events 能做 trace 聚合。 */
          const trace = pickTraceContext(options);
          return wrapStreamTiming(finalStream, function (span) { perf.record(Object.assign({ kind: "llm-stream" }, span)); }, trace);
        } catch {
          return finalStream;
        }
      },
    });
    if (llmStreamMount.ok) {
      writeProbe({ stage: "zh-ready", zhHook: "llm/stream" });
    } else {
      writeProbe({ zhHookError: String(llmStreamMount.error) });
      ctx.logger?.warn?.(TAG + " 挂 llm/stream 失败：" + llmStreamMount.error);
    }
  } catch (error) {
    /* makeZhHandler 或装配阶段抛错：记探针，绝不让插件加载失败。 */
    writeProbe({ zhHookError: String(error?.message ?? error) });
    ctx.logger?.warn?.(TAG + " 挂 llm/stream 失败：" + String(error));
  }



  /* ------------------------------------------------------------ 工具面 */
  const registration = { ok: [], failed: [], skipped: [] };
  /*
   * 工具面也受模块开关约束（2026-12-14 子插件闭环审计修）。
   *
   * 实测漏洞：v3.84.0 只把**注入面**接上了开关。全关（memory/inject/zh/armor/
   * contextObserve/perf 全 false）时，21 个 toolbox_* 工具仍然全部注册，
   * 直接执行 toolbox_remember 仍能写入库、/api/memory 仍 200 真写盘。
   * 这等于「关掉了还在干活」——比多注入一段文案严重得多，因为它会改数据。
   *
   * 修法：每个工具定义自带 owner（lib/tools/*.js 的 withOwner），
   * 注册前用 on(owner) 三重判定（用户配置 + 宿主能力 + 熔断）。
   * 台账也记真 owner，否则隔离门禁永远看不见工具面归谁（假阴性的来源）。
   */
  /*
   * tools 的宿主注入已搬到 lib/host/services/tools.js（2026-12-14 模块化）。
   * 工具注册在 onReady 里发生 —— 探针必须写在回调**内部**，否则会「还没注册就声称成功」。
   */
  const toolsMount = mountToolsService(ctx, {
    onReady: (tctx) => {
      injectState.tools = true;
      writeProbe({ stage: "inject-tools", injectState: injectState });
      const definitions = buildToolDefinitions({
        store, dataDir, getConfig, getContextCache,
        requestFold: function (opts) { pendingFold = opts; },
      });
      try {
        const fails = buildToolDefinitions.lastFailures;
        if (Array.isArray(fails) && fails.length) {
          toolGroupFailures = fails;
          ctx.logger?.warn?.(TAG + " 工具组装配失败（已跳过）：" + fails.map((f) => f.group + "(" + f.error + ")").join("、"));
        }
      } catch { /* 记录失败清单不影响其它工具 */ }
      /* 2026-12-18（v1.73.0）：不再在注册期按开关过滤。全部定义交给 applyToolRegistrationSection()，
         由它按当前开关装卸；之后面板开关变化 → refreshCaps → 重新对齐，无需重启 DSH。 */
      toolsApi = tctx && tctx.tools ? tctx.tools : null;
      toolDefinitions = definitions;
      applyToolRegistrationSection();
      /*
       * tools/result 的宿主注册已搬到 lib/host/hooks/tools-result.js（2026-12-14 模块化）。
       * 适配器内部已把回调体整体包进 try —— 旁路统计绝不能把工具结果交付弄崩。
       * 注意用 tctx（tools 子上下文）而不是外层 ctx：这个事件挂在 tools 服务上。
       */
      const toolsResultMount = mountToolsResult(tctx, {
        onResult: (execution, result) => {
          /* 失败循环检测（v1.77.0）：所有工具都观测（不只 toolbox_*）—— 循环浪费发生在任何工具上。 */
          try { noteToolLoop(execution, result); } catch { /* 观测失败不影响统计 */ }
          const toolName = String(execution?.name ?? execution?.tool ?? "");
          if (!toolName.startsWith("toolbox_")) return;
          toolStats.calls += 1;
          toolStats.byName[toolName] = (toolStats.byName[toolName] ?? 0) + 1;
          toolStats.lastAt = nowIso();
        },
      });
      if (!toolsResultMount.ok) ctx.logger?.warn?.(TAG + " 挂 tools/result 失败：" + toolsResultMount.error);
      /*
       * 工具注册完成后立刻补写一次探针（2026-12-13 修）。
       *
       * 起因：DSH 升级到 0.2.2-rc.5 后查 boot-probe.json，看到 toolsRegistered: 0 ——
       * 而实际 21 个工具全都在（toolbox_recall 等直接能调）。
       * 原因不是注册失败：工具注册在 ctx.inject(["tools"], ...) 的回调里，
       * 那个回调**晚于 apply() 返回**才执行；而 apply-end 探针在 apply 末尾写，
       * 那一刻 registration.ok 还是空的。于是探针永久显示 0。
       *
       * 这类「诊断本身说谎」比没有诊断更糟 —— 会让人误判成新版不兼容。
       */
      writeProbe({
        stage: "tools-ready",
        toolsRegistered: registration.ok.length,
        /* 因模块关闭而没注册的条数 ——「工具没起来」和「模块关着」必须能分开看。 */
        toolsSkipped: registration.skipped.length,
        toolsFailed: registration.failed.length,
        toolFailure: registration.failed.slice(0, 3),
        injectState: injectState,
      });
    },
  });
  if (!toolsMount.ok) ctx.logger?.warn?.(TAG + " 注入 tools 服务失败：" + toolsMount.error);

  /* ------------------------------------------------------------ 斜杠命令 */
  /*
   * /toolbox [status|on|off|decay]（2026-12-13 加）。
   *
   * 契约照 dsh-zh-thinking v0.5.0（lib/index.js:915-935）：
   *   ctx.inject(["commands"], cctx => cctx.commands.register({ name, description, input:{hint}, handler }))
   *   handler 返回 { kind: "success"|"error", text }。
   *
   * commands 是**可选服务**：没它就整个跳过，不进 REQUIRED_SERVICES ——
   * 否则宿主不带这个服务时插件会连加载都失败，等于为一个便利功能付出可用性代价。
   */
  /*
   * commands 的宿主注入已搬到 lib/host/services/commands.js（2026-12-14 模块化）。
   * 注意：onReady 被调用就说明服务在 —— hostFacts.commands 必须在这里置真，
   * 否则 /toolbox 注册成功但面板显示 commands: false（2026-12-14 修过的「诊断说谎」）。
   */
  const commandsMount = mountCommands(ctx, {
    onReady: (cctx) => {
      /* 回调被调用 = commands 服务已就绪（ctx.inject 的语义），所以这里可以确定它有。
       * 2026-12-14 修：原来漏了这两行，导致 /toolbox 实际注册成功、面板却显示 commands: false。 */
      hostFacts.commands = true;
      refreshCaps();
      try {
        /*
         * 探针必须写在 mount **内部**（2026-12-13 改）。
         *
         * 原来写在 mount 外面：先 mount() 再写 probe —— 但 cctx.effect 可能延后执行 mount，
         * 那样探针会在「还没注册」的时候声称成功了。
         * 现在把成功/失败都记进 mount，并把错误原文落盘：
         * 于是「/toolbox 到底注册上没有」不再需要人去敲一遍才知道。
         */
        const mount = () => {
          try {
            cctx.commands.register({
              name: "toolbox",
              description: "DSH 插件工具箱：查看状态 / 开关记忆注入 / 看遗忘候选 —— /toolbox [status|on|off|decay]",
              input: { hint: "status | on | off | decay" },
              handler: (invocation) => toolboxCommand(invocation?.rawInput, {
                getConfig, store, dataDir, getContextCache,
                decayModule: { findDecayCandidates },
                applyPatch: (patch) => {
                  config = normalizeConfig({ ...config, ...patch });
                  persistConfig();
                },
              }),
            });
            writeProbe({ stage: "command-ready", commandRegistered: true, commandError: null });
          } catch (error) {
            writeProbe({ commandRegistered: false, commandError: String(error?.message ?? error) });
            throw error;
          }
        };
        if (typeof cctx.effect === "function") cctx.effect(mount, PACKAGE + ": slash command");
        else mount();
      } catch (error) {
        writeProbe({ commandRegistered: false, commandError: String(error?.message ?? error) });
        ctx.logger?.warn?.(TAG + " 注册 /toolbox 命令失败：" + String(error));
      }

    },
  });
  if (!commandsMount.ok) ctx.logger?.warn?.(TAG + " 注入 commands 服务失败：" + commandsMount.error);

  /* ------------------------------------------------------------ 每步钩子 */
  let lastCaptureHash = null;
  /** 助手消息去重（与 lastCaptureHash 同理，避免同一条回复每步都写一遍）。 */
  let lastAssistantHash = null;
  /** 检查点同步节流：同一 turn 只做一次。 */
  let lastCheckpointKey = null;
  /** 真实用量：上次读的时间与结果（节流 30 秒，见 2.45 段说明）。 */
  let lastUsageAt = 0;
  let lastUsage = null;
  let warnedCritical = false;
  /**
   * 折叠失效计数（自愈用）。
   * 连续 3 次「折了但下一步看不到标记」就本进程内停用折叠 ——
   * 一个「以为在压缩、实际没压」的开关比没有这个开关更危险：
   * 它让人误以为上下文已被控制，从而错过真正该处理的时机。
   * 不持久化：重启后重新试，因为宿主行为可能随版本变化。
   *
   * 为什么是 3 次（2026-12-12 从 Claude Code 的实证数据学到）：
   *   autoCompact.ts 的注释原文 ——「BQ 2026-03-10: 1,279 sessions had 50+ consecutive
   *   failures (up to 3,272) in a single session, wasting ~250K API calls/day globally.」
   *   也就是说没有熔断时，失败的压缩会被每一轮重试，单会话最多试 3,272 次。
   *   3 次是个保守的下界：够排除偶发抖动，又不会拖太久。
   */
  let foldIgnoredStreak = 0;
  let foldSelfHealed = false;
  /** 指标节流：同一 turn 只写一行 metrics。 */
  let lastMetricTurn = null;
  /** payload 形状只记一次，用于确认 pre-step 的可见范围。 */
  let probePayloadLogged = false;
  /**
   * 累积历史：pre-step 交给我们的 messages 到底是不是「发出去的全部」，一直没定论。
   * 实测这个会话每步恒为 4 条 / 700 token，而网关报 100001 —— 差 140 倍。
   * 用**内容去重累加**可以同时对两种语义成立：
   *   - 若 messages 是全量：重复内容被去重，累加值 ≈ 全量；
   *   - 若 messages 是本步增量：新内容不断累加，累加值 = 全量。
   * 所以水位改用「累加值」与「本步值」的较大者，不再单信本步。
   */
  const historyKeys = new Set();
  let historyTokens = 0;
  let historyChars = 0;
  function absorbHistory(list) {
    if (!Array.isArray(list)) return;
    for (const m of list) {
      const txt = messageTextOf(m);
      const key = String((m && m.id) || "") + "|" + txt.length + "|" + txt.slice(0, 96);
      if (historyKeys.has(key)) continue;
      historyKeys.add(key);
      historyTokens += estimateTokens(txt);
      historyChars += txt.length;
    }
  }
  /** 上一轮改写是否被宿主采用：null=还没测出结论。 */
  let lastFoldApplied = null;
  let lastFoldCount = 0;
  let lastSummaryCount = -1;
  let lastSummaryTurn = null;
  /* 跨轮注入去重（2026-12-14） */
  let lastInjectText = null;
  let lastInjectAt = null;
  let lastInjectDedup = null;

  /**
   * 读「这一步将要发送的消息数组」，做三件事：
   *  1. 观测上下文（面板与 toolbox_context 的数据源）；
   *  2. L0 逐字捕获用户消息 + 抽候选进收件箱（节流 + 去重，不重复写同一句）；
   *  3. 按 turn 注入一次记忆包（同一 turn 的后续步骤不重复烧 token）。
   */
  /*
   * 状态桥（2026-12-14 模块化）：step 已搬到 lib/modules/context/step.js，
   * 但它要读写这 20 个可变状态。用 getter/setter 直连下面的 let 变量 ——
   * 搬迁不改语义，absorbHistory 等仍在 index.js 里改这些变量的地方也照常联动。
   */
  const stepState = {
    get contextCache() { return contextCache; },
    get pendingFold() { return pendingFold; },
    get lastRecallMs() { return lastRecallMs; },
    get lastSignal() { return lastSignal; },
    get lastCaptureHash() { return lastCaptureHash; },
    get lastAssistantHash() { return lastAssistantHash; },
    get lastCheckpointKey() { return lastCheckpointKey; },
    get lastUsageAt() { return lastUsageAt; },
    get lastUsage() { return lastUsage; },
    get warnedCritical() { return warnedCritical; },
    get foldIgnoredStreak() { return foldIgnoredStreak; },
    get foldSelfHealed() { return foldSelfHealed; },
    get lastMetricTurn() { return lastMetricTurn; },
    get probePayloadLogged() { return probePayloadLogged; },
    get historyTokens() { return historyTokens; },
    get historyChars() { return historyChars; },
    get lastFoldApplied() { return lastFoldApplied; },
    get lastFoldCount() { return lastFoldCount; },
    get lastSummaryCount() { return lastSummaryCount; },
    get lastSummaryTurn() { return lastSummaryTurn; },
    get lastInjectText() { return lastInjectText; },
    set lastInjectText(v) { lastInjectText = v; },
    get lastInjectAt() { return lastInjectAt; },
    set lastInjectAt(v) { lastInjectAt = v; },
    get lastInjectDedup() { return lastInjectDedup; },
    set lastInjectDedup(v) { lastInjectDedup = v; },
    get lastSessionId() { return lastSessionId; },
    set lastSessionId(v) { lastSessionId = v; },
    set contextCache(v) { contextCache = v; writeContextCache(v); },
    set pendingFold(v) { pendingFold = v; },
    set lastRecallMs(v) { lastRecallMs = v; },
    set lastSignal(v) { lastSignal = v; },
    set lastCaptureHash(v) { lastCaptureHash = v; },
    set lastAssistantHash(v) { lastAssistantHash = v; },
    set lastCheckpointKey(v) { lastCheckpointKey = v; },
    set lastUsageAt(v) { lastUsageAt = v; },
    set lastUsage(v) { lastUsage = v; },
    set warnedCritical(v) { warnedCritical = v; },
    set foldIgnoredStreak(v) { foldIgnoredStreak = v; },
    set foldSelfHealed(v) { foldSelfHealed = v; },
    set lastMetricTurn(v) { lastMetricTurn = v; },
    set probePayloadLogged(v) { probePayloadLogged = v; },
    set historyTokens(v) { historyTokens = v; },
    set historyChars(v) { historyChars = v; },
    set lastFoldApplied(v) { lastFoldApplied = v; },
    set lastFoldCount(v) { lastFoldCount = v; },
    set lastSummaryCount(v) { lastSummaryCount = v; },
    set lastSummaryTurn(v) { lastSummaryTurn = v; },
  };

  /* step 的实现见 modules/context/step.js（800 行，记忆注入核心）。 */
  const step = createStep({
    state: stepState,
    deps: {
      store, dataDir, getConfig, writeProbe, armor, absorbHistory, on, TAG,
      sessionIdFromPayload, ctx, projectScope,
      maintain, zhState, zhHookProbe, injectedTurns, injectionLedger,
    },
  });

  /*
   * agent/pre-step 的宿主注册已搬到 lib/host/hooks/pre-step.js（2026-12-14 模块化）。
   * 语义完全一致：next() 抛错原样抛（不吞上游失败），step() 抛错退回原 decision。
   * 业务逻辑仍在下面的 step()，这里只做装配。
   */
  const preStepMount = mountPreStep(ctx, {
    onPreStep: (payload, decision) => { try { probeSessionOnStep(payload); } catch { /* */ } try { applySurfaceRestoreOnStep(payload); } catch { /* */ } try { applySurfaceFoldOnStep(payload); } catch { /* */ } return step(payload, decision); },
    onAttach: (attachOk, error) => {
      if (error) ctx.logger?.warn?.(TAG + " 注入异常（已跳过）：" + error);
    },
  });
  if (!preStepMount.ok) ctx.logger?.warn?.(TAG + " 挂 agent/pre-step 失败：" + preStepMount.error);

  /* ------------------------------------------------------------ HTTP */
  /* HTTP 前缀：走到这里说明 webServer 服务已在（见下方 inject 回调）。 */
  const P = HTTP_PREFIX;
  /*
   * 失败循环检测（2026-12-18，v1.77.0）：tools/result 里观测「同工具同入参连续 N 次 /
   * 同工具连续失败 N 次」，命中就写一条证据。**只观测，不注入、不改任何请求** ——
   * 先有数字再谈干预（TokenEconomizer 的失败循环干预是 P1，不是现在）。
   */
  const loopWatch = createLoopWatch({ windowSize: config?.tokenSaver?.loopWindow ?? 20, repeatThreshold: config?.tokenSaver?.loopRepeat ?? 3 });
  function noteToolLoop(execution, result) {
    try {
      if (!on("tokenSaver")) return;
      if (config?.tokenSaver?.enabled === false) return;
      if (config?.tokenSaver?.loopWatch === false) return;
      const tool = String(execution?.name ?? execution?.tool ?? "");
      if (!tool) return;
      /* 入参指纹：入参 JSON 的短哈希（同工具同入参才算 sameCall）。 */
      let key = "";
      try { key = hashOf(JSON.stringify(execution?.args ?? execution?.arguments ?? {})); } catch { key = ""; }
      const failed = result?.isError === true || result?.is_error === true || result?.ok === false;
      const hit = loopWatch.note({ tool, key, failed, at: nowIso() });
      if (hit) {
        try {
          if (config?.tokenSaver?.log !== false) {
            const file = path.join(dataDir, "token-saver-events.jsonl");
            rotateJsonl(file, { maxBytes: 2 * 1024 * 1024, keepRows: 2000 });
            appendJsonl(file, { at: hit.at || nowIso(), kind: "loop", loop: hit.kind, tool: hit.tool, count: hit.count, key: hit.key });
          }
        } catch { /* 证据链失败不影响工具交付 */ }
      }
    } catch { /* 观测失败绝不影响工具结果交付 */ }
  }
  /*
   * 省 token 报告（2026-12-18）：按子插件分账 + 只读建议 + 真实 usage + 失败循环。
   * 数据来自 audit.jsonl（折叠节省）、contextCache（水位）、store（记忆数）、lastUsage、loopWatch。
   */
  const tokenSaverReport = () => {
    let auditRows = [];
    try { auditRows = readAudit(dataDir, { limit: 500 }).rows; } catch { /* 审计读不到就只给建议 */ }
    let memCount = 0;
    try { memCount = store.all().length; } catch { /* */ }
    /* v1.87.0：请求层压缩的省量（来自 token-saver-events.jsonl 的 request-compress 记录）。 */
    let tsEvents = [];
    try { tsEvents = readJsonl(path.join(dataDir, "token-saver-events.jsonl")).rows; } catch { /* 读不到就按 0 计 */ }
    return buildTokenReport({ config, auditRows, contextCache, memoryCount: memCount, usage: lastUsage, loops: loopWatch.snapshot(), requestCompress: summarizeTokenSaverEvents(tsEvents), tokenSaverModuleOn: on("tokenSaver"), idleHours: lastUsageAt ? (Date.now() - Date.parse(lastUsageAt)) / 3600000 : 0, provider: config?.tokenSaver?.provider || "anthropic", at: nowIso() });
  };
  const stateOf = () => {
    try {
      const state = buildState({ store, dataDir, config, contextCache, packageRoot: PACKAGE_ROOT });
      state.toolStats = toolStats;
      state.toolGroupFailures = toolGroupFailures;
      state.registration = { ok: registration.ok.length, failed: registration.failed };
      state.panel = P + "/panel";
      /* v1.6.0：surface 真折叠的最近一次结果（面板「上下文」页要显示） */
      try { state.surfaceFold = JSON.parse(fs.readFileSync(path.join(dataDir, "fold-surface.json"), "utf8")); } catch { state.surfaceFold = null; }
      /* 破甲快照：面板一次拿到档位/统计/证据，不必再请求 /armor。 */
      try { state.armor = armor.snapshot(); } catch { /* 快照失败不影响主状态 */ }
      /* 破甲的真实能力档位：让面板如实告诉用户「现在是 ≈13/20 还是 ≈18/20」。 */
      try { state.armorCapability = armor.capability({ hasPreStep: hostFacts.preStep === true }); } catch { /* 同上 */ }
      try { state.perf = perf.snapshot({ light: true }); } catch { /* 同上 */ }
      /* 省 token 报告：默认随 /state 返回（tokenSaver.report=false 时不带，省一次计算）。 */
      try { if (config?.tokenSaver?.report !== false) state.tokenSaver = tokenSaverReport(); } catch { /* 报告失败不影响主状态 */ }
      /* 带上运行版本：以后「面板显示旧文案」时，一眼能看出是「代码没更新」还是「逻辑不对」。 */
      try { state.capabilities = { modules: capsResolved.modules, summary: summarize(capsResolved), breaker: breaker.snapshot() }; } catch { /* 同上 */ }
      /*
       * 声明台账（2026-12-14）：谁占了哪块地，一次说清。
       * 面板据此告诉用户「五个子插件各占了多少位置」，而不是让人去翻五个文件。
       * conflicts 非空 = 两个子插件声明了同一个位置，属于必须查的工程问题。
       */
      try {
        state.claims = { summary: claims.summary(), byOwner: claims.byOwner(), conflicts: claims.conflicts() };
      } catch { /* 台账异常不影响主状态 */ }
      return state;
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error), at: nowIso() };
    }
  };

  /* ------------------------------------------------------------ 性能观测 */
  /*
   * 两条挂载，都按 perf-doctor 的原样语义：
   *   ① sessionController 的 list 探针（可完整还原，默认关 —— 它是 monkey-patch）；
   *   ② /api/perf 路由（快照 + 手动审计 + 证据链）。
   * 没有 llm/stream、没有 pre-step：性能面板不该出现在热路径上。
   */
  /*
   * sessionController 的宿主注入已搬到 lib/host/services/session-controller.js（2026-12-14 模块化）。
   * 这是**可选**能力：宿主不带这个服务时插件必须照常加载。
   */
  const scMount = mountSessionController(ctx, {
    onReady: (sctx) => {
      /* 回调被调用 = 依赖已就绪（这是 ctx.inject 的语义），所以这里可以确定它有。 */
      hostFacts.sessionController = true;
      refreshCaps();
      try {
        /* 2026-12-18（v1.70.0）：只记录 controller，装卸统一交给 applyPerfSection()（配置变化立即生效）。 */
        perfState.controller = sctx.sessionController || null;
        applyPerfSection();
      } catch (error) {
        ctx.logger?.warn?.(TAG + " 性能探针挂载失败（已跳过）：" + String(error));
      }
    },
  });
  if (!scMount.ok) ctx.logger?.warn?.(TAG + " 注入 sessionController 失败：" + scMount.error);

  /*
   * 2026-12-15（audit-perf P0）：性能面板的「事件速率 / 内存采样」从没接上过 ——
   * ① session/event、session/created、session/disposed 没人订阅 → events.total 恒 0；
   * ② sampleMemory 没有任何定时器 → state.mem 恒 null；
   * ③ 面板读 host.eventRate / host.memoryMb（snapshotHost 返回的是 events.perMinute / mem.rss）→ 永远 0。
   * 这里把 ①② 接上，③ 在 client 源码里改。
   */
  /* 2026-12-18（v1.70.0）：性能探针已提取为 applyPerfSection()（refreshCaps 里调用）——
     模块关闭立即停订阅与采样；perf.probe 勾选/取消立即生效，无需重启 DSH。 */
  applyPerfSection();

  /*
   * 2026-12-15（audit-memory P1-4）：蒸馏自动（低频 10 分钟一次，纯规则、零 LLM 成本）。
   * 只在 distill.auto === true 时跑（默认关）。与 /distill 路由同一套 buildScenes/buildProfile 调用。
   */
  try {
    ctx.effect(() => {
      const t = setInterval(() => {
        try {
          if (!on("memory")) return;
          const c = getConfig();
          if (!c || !c.distill || c.distill.auto !== true) return;
          const out = {};
          try { out.scenes = buildScenes(store, { minHits: (c.distill.sceneMinHits ?? 3) }); } catch { /* */ }
          try { out.profile = buildProfile(store, { minItems: (c.distill.profileMinItems ?? 3) }); } catch { /* */ }
          recordAudit(dataDir, { action: "distill", actor: "auto", target: "all", detail: out });
        } catch { /* 自动蒸馏失败不影响对话 */ }
      }, 10 * 60 * 1000);
      trackTimer(t);
      if (t && typeof t.unref === "function") t.unref();
      return () => clearInterval(t);
    }, "toolbox: auto distill");
  } catch (error) {
    ctx.logger?.warn?.(TAG + " 自动蒸馏定时器挂载失败（已跳过）：" + String(error));
  }

  /*
   * 可变状态引用（2026-12-14 模块化）：路由表在 lib/http/routes.js，
   * 但它需要读写 config / clientReport / pendingFold —— 用 getter/setter 保持联动。
   */
  /* v1.10.0：路由登记 /surface-fold/restore 后，pre-step 里兑现（同一套 pending 模式，同 pendingFold）。 */
  let pendingSurfaceRestore = null;
  const shared = {
    get pendingSurfaceRestore() { return pendingSurfaceRestore; },
    set pendingSurfaceRestore(v) { pendingSurfaceRestore = v; },
    get config() { return config; },
    set config(v) { config = v; },
    get clientReport() { return clientReport; },
    set clientReport(v) { clientReport = v; },
    get pendingFold() { return pendingFold; },
    set pendingFold(v) { pendingFold = v; },
    /* 2026-12-18（v1.69.0）：中文思考监控是否在挂载（/zh/status 暴露，UI 显示已停止）。 */
    get zhMonitorActive() { return !!(zhMonState && zhMonState.active); },
  };


  /*
   * 面板写入动作已搬到 lib/modules/memory/mutations.js（2026-12-14 模块化）。
   * 语义不变：mutate 仍然走冲突检测，inboxAct 仍然写 inbox.jsonl。
   */
  const mutations = createMutations({ store, dataDir, maintain });
  const { exportGraphSafe, mutate, inboxAct } = mutations;

  const routes = createRoutes({
    P, json, html, readBody, store, dataDir, getConfig, getContextCache,
    contextCache, stateOf, mutate, inboxAct, perf, armor,
    zhFullStats, classifyZhHead, explainZh, ZH_THRESHOLDS,
    codeVersion, registration, writeProbe, nowIso, recall,
    buildState, buildInsight, buildHeadline, segmentSearch, detectConflict,
    buildTurnIndex, findSessionFile, renderTurnIndexLines, buildPhaseTree, renderPhaseTree,
    recordAudit, planFold, buildProfile, buildScenes, readInbox, readJsonl, zhEventsFile,
    PACKAGE, DISPLAY_NAME, lastSessionId, zhState, deepMerge, normalizeConfig,
    sameOrigin, PACKAGE_ROOT, fs, path, zlib,
    buildArmorLayers, exportGraphSafe, persistConfig,
    tokenSaverReport,
    /*
     * 为什么把 refreshCaps 交出去（2026-12-14 子插件闭环审计修）：
     * 面板改的是 config.json，而「能不能跑」是 capsResolved 算出来的快照。
     * 实测：POST /api/config {modules:{memory:false}} → 配置真的写成了 false，
     * 但 pre-step 仍注入 314 字，因为 capsResolved 还是 apply 末尾那一份 ——
     * 用户点了开关、界面显示已关、模块照旧干活，这是最坏的一种「关不掉」。
     */
    refreshCaps,
    shared,
  });

  // 结构对齐 dsh-autonomy（本机唯一一份「挂 HTTP 路由且真能工作」的实现）：
  // inject 在外、effect 在内。之前的写法把 inject 塞进 effect 回调里，
  // 在依赖未就绪时注册时机不可控，出问题时界面上只有 404、日志里什么都没有。
  let registeredRoutes = 0;
  let routeError = null;
  /*
   * webServer 的宿主注入已搬到 lib/host/services/web-server.js（2026-12-14 模块化）。
   * 25 条路由在这里挂上；挂载失败必须记进探针，不能静默。
   */
  const wsMount = mountWebServer(ctx, {
    onReady: (wctx) => {
      hostFacts.webServer = true;
      refreshCaps();
      try {
        injectState.webServer = true;
        writeProbe({ stage: "inject-webServer", injectState: injectState });
        const webServer = wctx.webServer;
        if (!webServer || typeof webServer.register !== "function") {
          routeError = "webServer.register 不存在";
          ctx.logger?.warn?.(TAG + " webServer 上没有 register()，HTTP 路由不可用");
          writeProbe({ stage: "no-webServer", routeError: routeError });
          return;
        }
        wctx.effect(() => {
          const disposers = [];
          /*
           * 路由面也受模块开关约束（2026-12-14 子插件闭环审计修）。
           *
           * 实测漏洞：v3.84.0 的 25 条路由**全部无条件注册** —— 关掉「记忆」之后
           * /api/memory 仍 200 且真写盘，/api/zh/status、/api/armor、/api/perf 一样 200。
           * 注入面关掉了、数据面还开着，等于「关掉了还在干活」。
           *
           * 划分只有一条线：控制面常驻，数据面随模块消失。
           * 控制面的定义在 lib/http/routes.js 的 CONTROL_PLANE_ROUTES（唯一的名单来源），
           * 这里不重列 —— 两份名单必然漂移，漂移的方向一定是最坏的那个：
           * 把开关入口关掉，用户就被锁在门外，连「打开」的路由都没了。
           * 所以下面那条 core 断言一旦不成立就大声报错（开发期立刻发现，而不是等线上 404）。
           */
          let routesSkipped = 0;
          for (const route of routes) {
            const owner = route.owner || "core";
            if (owner === "core") {
              if (!isControlPlane(route.path, P)) {
                ctx.logger?.warn?.(TAG + " 路由归属错误：" + route.path + " 标了 core 却不在控制面名单里，按模块处理");
              } else {
                /* 控制面：永远挂上 —— 关掉模块之后，用户还得靠它把模块打开。 */
              }
            }
            if (owner !== "core" && !on(owner)) {
              /* 模块关掉 → 这条数据面路由不存在（请求方拿到 404，和「从没装过」一致）。 */
              routesSkipped += 1;
              continue;
            }
            try {
              /*
               * 注册期判一次（模块关着启动 → 这条根本不存在），
               * 请求期再判一次（开着的模块被面板关掉 → 立刻当作不存在，不用重启）。
               * 为什么两层都要：注册是一次性的，而开关是随时可点的。
               * 少了请求期这一层，用户在面板关掉之后，界面显示已关、接口照旧 200 真写盘。
               */
              const handler = owner === "core" ? route.handler : async (req, res) => {
                if (!on(owner)) {
                  return json(res, 404, { ok: false, error: "子插件「" + owner + "」已关闭（面板里打开即恢复）" });
                }
                return route.handler(req, res);
              };
              const dispose = webServer.register({ kind: "exact", path: route.path, handler: handler });
              claims.claim(owner, "route", route.path, owner === "core" ? "控制面路由（常驻）" : "模块数据面路由（归属 " + owner + "）");
              if (typeof dispose === "function") disposers.push(dispose);
              registeredRoutes += 1;
            } catch (error) {
              ctx.logger?.warn?.(TAG + " 注册路由 " + route.path + " 失败：" + String(error));
            }
          }
          ctx.logger?.info?.(TAG + " 已挂路由 " + registeredRoutes + "/" + routes.length + (routesSkipped ? "（模块关闭跳过 " + routesSkipped + " 条）" : ""));
          writeProbe({ stage: "routes-ready", routesRegistered: registeredRoutes, routesTotal: routes.length, routesSkipped: routesSkipped, controlPlane: CONTROL_PLANE_ROUTES.length });
          return () => {
            for (const d of disposers) {
              try { d(); } catch { /* noop */ }
            }
          };
        }, PACKAGE + ": http routes");
      } catch (error) {
        routeError = String(error && error.message ? error.message : error);
        ctx.logger?.warn?.(TAG + " 路由注册异常：" + routeError);
        writeProbe({ stage: "routes-failed", routeError: routeError });
      }
    },
  });
  if (!wsMount.ok) {
    routeError = String(wsMount.error);
    ctx.logger?.warn?.(TAG + " 注入 webServer 失败：" + routeError);
    writeProbe({ stage: "no-webServer", routeError: routeError });
  }

  try {
    maintain(true);
  } catch { /* noop */ }

  lastApi = {
    name: PACKAGE,
    display: DISPLAY_NAME,
    displayEn: DISPLAY_EN,
    dataDir: dataDir,
    /** 给 CLI 与测试用的直通口（不进宿主时也能干活）。 */
    api: { store, getConfig, getContextCache, stateOf, mutate, inboxAct, step, maintain, claims },
  };

  /*
   * 注意：这里**不写** toolsRegistered / toolsFailed。
   *
   * 原因：工具注册发生在 ctx.inject(["tools"], …) 回调里，而 apply-end 在 apply() 末尾写，
   * 两者先后顺序取决于宿主的服务就绪时机 —— 谁后写谁赢（writeProbe 是 Object.assign 合并）。
   * 曾经因此出现「toolsRegistered 永久显示 0」的假象（工具其实全都注册好了）。
   * 现在这几个字段只由 inject 回调里的 tools-ready 写入，唯一来源，不会再被覆盖。
   */
  /*
   * 2026-12-15（Round 43）：只读探测 `ctx.sessions`（真正的历史入口）。
   * 宿主 dsh-session 包：「Session Store plugin provides ctx.sessions」。
   * 把 store 的方法名 / 会话 / snapshotEvents / deriveMessages 形状落到 session-probe.json ——
   * 有了形状才能写 surfaceOp replace；失败静默（不影响任何功能）。
   */
  try {
    const probeFile = path.join(dataDir, "session-probe.json");
    ctx.inject?.(["sessions"], (sctx3) => {
      try {
        const store = sctx3 && sctx3.sessions;
        if (store) sessionsStore = store;
        if (!store) { fs.writeFileSync(probeFile, JSON.stringify({ at: new Date().toISOString(), ok: false, why: "sessions 服务为空" })); return; }
        const proto = Object.getPrototypeOf(store) || {};
        const storeKeys = Object.keys(store).concat(Object.getOwnPropertyNames(proto)).filter(function (k) { return k !== "constructor"; });
        let sid = null;
        try { sid = getLastSessionId(); } catch { /* */ }
        let list = null;
        try { list = typeof store.list === "function" ? store.list() : null; } catch (e) { list = "err:" + String(e); }
        let sess = null;
        try {
          const arr = Array.isArray(list) ? list : [];
          const first = arr[0] || null;
          const cand = sid || (first && (first.id || first.sessionId)) || null;
          if (cand && typeof store.get === "function") sess = store.get(cand);
        } catch { /* */ }
        let evs = null;
        let msgs = null;
        try { evs = sess && typeof sess.snapshotEvents === "function" ? sess.snapshotEvents() : null; } catch { /* */ }
        try { msgs = sess && typeof sess.deriveMessages === "function" ? sess.deriveMessages() : null; } catch { /* */ }
        fs.writeFileSync(probeFile, JSON.stringify({
          at: new Date().toISOString(),
          ok: true,
          storeKeys: storeKeys.slice(0, 30),
          hasGet: typeof store.get === "function",
          hasList: typeof store.list === "function",
          listCount: Array.isArray(list) ? list.length : (typeof list === "string" ? list : null),
          firstItemKeys: Array.isArray(list) && list[0] ? Object.keys(list[0]).slice(0, 20) : null,
          sessionId: sid,
          sessionFound: !!sess,
          sessionKeys: sess ? Object.keys(sess).slice(0, 30) : null,
          events: evs ? evs.length : null,
          eventSample: evs ? evs.slice(0, 3).map(function (e) { return { seq: e.seq == null ? null : e.seq, type: e.type == null ? null : e.type, keys: Object.keys(e).slice(0, 14) }; }) : null,
          messages: msgs ? msgs.length : null,
        }, null, 1));
      } catch (error) {
        try { fs.writeFileSync(probeFile, JSON.stringify({ at: new Date().toISOString(), ok: false, error: String(error) })); } catch { /* */ }
      }
    });
  } catch (error) {
    ctx.logger?.warn?.(TAG + " sessions 探测挂载失败（已跳过）：" + String(error));
  }

  /* apply-end-caps：所有注入都跑完了，重算一次能力表，/state 拿到的才是终值。 */
  try { refreshCaps(); } catch { /* 不影响主流程 */ }
  writeProbe({
    stage: "apply-end",
    claims: claims.summary(),
    routesRegistered: registeredRoutes,
    routesTotal: routes.length,
    routeError: routeError,
    injectState: injectState,
  });

  // **绝对不要 return 任何值。**
  // cordis 会把 apply 的返回值当成插件的声明/子配置去处理。实测事故（v1.0 ~ v1.1.1）：
  // apply 返回 { name, display, api } 之后，apply 确实执行完了（探针能证明），
  // 但三个 ctx.inject 回调一个都没触发 —— 工具、systemPrompt 规则、HTTP 路由全部挂不上，
  // 界面上只有 404，日志里什么都没有。对照 dsh-autonomy / dsh-perf-doctor / dsh-sunder：
  // 它们的 apply 都是「只做副作用、不返回值」。需要把句柄交出去就用模块级变量（见 getLastApplyApi）。
};

// 与 dsh-autonomy 完全一致的收尾形态：default 直接就是 apply 函数本身，
// 而不是 { name, apply } 这样的对象——两种写法对 loader 的语义不同，能不冒的风险就不冒。
export { apply as default };
