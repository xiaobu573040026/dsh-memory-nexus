#!/usr/bin/env node
/*
 * 子插件隔离审计（2026-12-14 建，同日扩到工具面与路由面）。
 *
 * 用户的要求：五个子插件「各做各的事」，关掉一个不该影响别人，更不该留下痕迹。
 *
 * 两个门禁分工：
 *   check-injection-matrix.mjs  —— 同一件事别说两遍（重复注入）
 *   本脚本                      —— 模块关了，它的东西还在不在（残留）
 *
 * 【v3.84.0 抓到 2 处，v3.85.0 又抓到 2 处】**都是真的**：
 *   ① 关掉中文思考 → pre-step 仍注入「【思考语言】必须用中文」
 *      原因：守卫只看 injectionLedger.zhStatic，模块关掉后静态段不注册 →
 *            被误判成「宿主没有 systemPrompt」→ 补了降级版。
 *   ② 关掉记忆 → systemPrompt 仍在教模型「用 toolbox_recall / toolbox_remember」
 *      原因：rules 段无条件注册。
 *   ③ 关掉记忆 → 21 个 toolbox_* 工具仍全部注册，toolbox_remember 仍能写进库
 *      原因：index.js 工具注册区没有 on(owner) 判断，台账还一律记成 core。
 *   ④ 全关 → 25 条 HTTP 路由仍全部注册，/api/memory POST 仍 200 并真写盘
 *      原因：路由注册区同样没有判断，台账同样记 core。
 *
 * ③④ 为什么特别严重：①② 是「多说了一句话」，③④ 是**改了用户的数据**。
 * 而且因为台账全记 core，本脚本在 v3.84.0 对它们**永远看不见**（假阴性）——
 * 所以这次同时修了台账归属，否则门禁绿着也没意义。
 *
 * 断言方式：起 9 组真 harness（逐个关 + 全关 + 全开），检查
 *   · systemPrompt 段名单 / pre-step 是否注入
 *   · 工具面：注册数量 + 关掉模块的工具名必须消失（反向：开着的必须还在）
 *   · 路由面：注册数量 + 关掉模块的数据面路由必须 404（控制面必须仍可用）
 *   · 声明台账：无冲突；关掉的模块 0 条声明；开着的模块有声明
 */

import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const { createHarness } = await import(pathToFileURL(path.join(ROOT, "test", "harness.mjs")).href);

const P = "/dsh-toolbox/api";
const userMsg = (text) => ({ role: "user", content: [{ type: "text", text }] });
const problems = [];
const facts = [];

/*
 * 【面清单】谁占了哪块地 —— 本脚本唯一的真相来源（2026-12-14）。
 *
 * 为什么要有这张表：只断言「数量对得上」太弱（把 17 个记忆工具错认成别家的也过关），
 * 只断言「名单对得上」太脆（加一个工具就要改三处）。
 * 所以：表里写清每个模块的工具名与数据面路由，门禁按表逐条判；
 * 数量由表算出来，不另写一遍数字 —— 两份数字必然漂移。
 *
 * 控制面不在表里：它在 lib/http/routes.js 的 CONTROL_PLANE_ROUTES，常驻，不属于任何模块。
 */
const SURFACE = {
  memory: {
    tools: [
      "toolbox_recall", "toolbox_remember", "toolbox_update", "toolbox_forget", "toolbox_link",
      "toolbox_scan_memories", "toolbox_profile", "toolbox_history", "toolbox_handoff", "toolbox_trace",
      "toolbox_feedback", "toolbox_inbox", "toolbox_distill", "toolbox_scope", "toolbox_audit",
      "toolbox_export", "toolbox_decay",
    ],
    routes: [
      "/insight", "/headline", "/sessions", "/history", "/memories", "/conflicts",
      "/memory", "/inbox", "/audit", "/distill", "/export",
    ],
  },
  contextObserve: { tools: ["toolbox_context", "toolbox_fold"], routes: ["/fold", "/surface-fold/restore"] },
  inject: { tools: ["toolbox_injection_preview"], routes: [] },
  graph: { tools: ["toolbox_graph"], routes: ["/graph"] },
  zh: { tools: [], routes: ["/zh/status", "/zh/config", "/zh/test"] },
  armor: { tools: [], routes: ["/armor", "/armor/policy"] },
  perf: { tools: [], routes: ["/perf", "/perf/audit"] },
  tokenSaver: { tools: ["toolbox_token_report"], routes: ["/token-saver"] },
  panel: { tools: [], routes: ["/panel"] },
};

const ALL_MODULES = ["memory", "inject", "contextObserve", "zh", "armor", "perf", "graph", "panel", "tokenSaver"];
const TOTAL_TOOLS = Object.keys(SURFACE).reduce((s, k) => s + SURFACE[k].tools.length, 0);
const TOTAL_ROUTES = Object.keys(SURFACE).reduce((s, k) => s + SURFACE[k].routes.length, 0);
/* 控制面条数从实现里读，不在这里写死 —— 名单只有一份。 */
const { CONTROL_PLANE_ROUTES } = await import(pathToFileURL(path.join(ROOT, "lib", "http", "routes.js")).href);

function offCfg(off) {
  const modules = {};
  for (const id of off) modules[id] = false;
  return { modules: modules };
}

/** 期望的工具数 = 全部 - 被关模块的工具数。 */
function expectTools(off) {
  let n = TOTAL_TOOLS;
  for (const id of off) n -= (SURFACE[id] ? SURFACE[id].tools.length : 0);
  return n;
}
/** 期望的路由数 = 控制面 + 开着模块的数据面。 */
function expectRoutes(off) {
  let n = CONTROL_PLANE_ROUTES.length + TOTAL_ROUTES;
  for (const id of off) n -= (SURFACE[id] ? SURFACE[id].routes.length : 0);
  return n;
}

async function probe(label, off) {
  const out = { label, off, sections: [], tools: [], routes: [], preStepMsgs: 0, injectedChars: 0, hasZhRule: false,
    claimSummary: null, claimOwners: [], claimCounts: {}, claimConflicts: [], claimError: null, http: {}, error: null };
  let h = null;
  try {
    h = await createHarness(offCfg(off));
    out.sections = h.sections.map((s) => s.name);
    out.tools = h.toolDefs.map((d) => d.name).sort();
    out.routes = Array.from(h.routes.keys()).sort();
    try {
      const ledger = h.core.api.claims;
      out.claimSummary = ledger.summary();
      out.claimOwners = Object.keys(ledger.byOwner()).sort();
      out.claimConflicts = ledger.conflicts();
      /*
       * 每个 owner 的条数自己数一遍（summary() 只按 kind 汇总，没有 byOwner 计数）。
       * 为什么不用 summary().byOwner：那个字段不存在 —— 写了就是「断言恒真」，
       * 属于「诊断本身说谎」的同类错误，本次审计顺手堵掉。
       */
      out.claimCounts = {};
      for (const row of ledger.list()) out.claimCounts[row.owner] = (out.claimCounts[row.owner] || 0) + 1;
    } catch (error) { out.claimError = String(error.message || error).slice(0, 120); }
    /*
     * 预置一条记忆 + 用能命中的 query。
     *
     * 为什么必须预置：不预置的话「关掉记忆」时注入本来就 0，断言等于没验。
     * 召回是 BM25 关键词匹配 —— query 里没有实词命中就不会召回（实测：
     *   「smoke」→ 注入 81 字；「帮我看下记忆里有什么」→ 0 字）。
     */
    const seed = await h.call(P + "/memory", { method: "POST",
      body: { action: "save", text: "明哥要求 UI 改动先跑 smoke 再交", kind: "rule", trust: "stated" } });
    out.seeded = !!(seed.json && seed.json.ok);
    const r = await h.preStep({ turn: { id: "iso-" + label }, step: 1 },
      { kind: "enter", messages: [userMsg("smoke")] });
    out.preStepMsgs = r.messages.length;
    const inj = (r.messages || []).find((m) => m && m.source && m.source.kind === "toolbox" && m.source.form !== "armor-prefill-anchor");
    const txt = inj && inj.content && inj.content[0] ? String(inj.content[0].text || "") : "";
    out.injectedChars = txt.length;
    out.hasZhRule = /【思考语言】/.test(txt);
    /*
     * 路由面：数据面关掉必须是 404，控制面任何情况都必须还能用。
     * 依据：module 关掉时那条路由根本没注册 —— 请求方看到的东西和「从没装过」一致。
     */
    for (const p of ["/panel", "/memory", "/memories", "/inbox", "/graph", "/fold", "/surface-fold/restore", "/distill", "/export",
      "/insight", "/headline", "/history", "/sessions", "/conflicts", "/audit",
      "/zh/status", "/zh/config", "/zh/test", "/armor", "/armor/policy", "/perf", "/perf/audit", "/token-saver"]) {
      const res = await h.call(P + p);
      out.http[p] = res.status;
    }
    for (const p of CONTROL_PLANE_ROUTES) {
      const res = await h.call(P + p);
      out.http[p] = res.status;
    }
  } catch (e) {
    out.error = String((e && e.message) || e).slice(0, 200);
  } finally {
    try { if (h) await h.close(); } catch { /* noop */ }
  }
  return out;
}

const CASES = [
  { off: [], zh: true, armor: true, rules: true, injects: true },
  { off: ["zh"], zh: false, armor: true, rules: true, injects: true },
  { off: ["armor"], zh: true, armor: false, rules: true, injects: true },
  { off: ["memory"], zh: true, armor: true, rules: false, injects: false },
  { off: ["contextObserve"], zh: true, armor: true, rules: true, injects: true },
  { off: ["inject"], zh: true, armor: true, rules: true, injects: false },
    /* 关 inject 但 rules 段仍在：段属于持久记忆，注入通道属于「每轮放不放」，两者独立 ——
       所以这条 false 是在测「注入通道关了真的不注」，不是测段消失。 */
  { off: ["graph"], zh: true, armor: true, rules: true, injects: true },
  { off: ["perf"], zh: true, armor: true, rules: true, injects: true },
  { off: ALL_MODULES, zh: false, armor: false, rules: false, injects: false, allOff: true },
];

/*
 * 全开数字写死（21 / 25 + 控制面）：这是「不许悄悄掉」的护栏。
 * 改工具或路由时先改 SURFACE 表，再跑这里 —— 表与实现不一致会立刻红。
 */
if (TOTAL_TOOLS !== 22) problems.push("SURFACE 表工具数与实现约定不符：表 " + TOTAL_TOOLS + "，约定 22");
if (TOTAL_ROUTES + CONTROL_PLANE_ROUTES.length !== 27) {
  problems.push("SURFACE 表 + 控制面 = " + (TOTAL_ROUTES + CONTROL_PLANE_ROUTES.length) + " 条路由，约定 27");
}

for (const c of CASES) {
  const label = c.off.length === 0 ? "全开" : (c.allOff ? "全关" : "关 " + c.off.join("+"));
  const r = await probe(label, c.off);
  const hasZh = r.sections.some((n) => /zh-thinking$/.test(n));
  const hasArmor = r.sections.some((n) => /:armor:/.test(n));
  const hasRules = r.sections.some((n) => /:rules$/.test(n));
  const disabled = c.off;
  const officialTools = expectTools(disabled);
  const officialRoutes = expectRoutes(disabled);

  if (r.error) { problems.push(label + ": 抛错 — " + r.error); continue; }
  if (hasZh !== c.zh) problems.push(label + ": 中文思考段应为 " + c.zh + "，实际 " + hasZh);
  if (hasArmor !== c.armor) problems.push(label + ": 破甲段应为 " + c.armor + "，实际 " + hasArmor);
  if (hasRules !== c.rules) problems.push(label + ": 记忆规则段应为 " + c.rules + "，实际 " + hasRules);

  /* ---- 注入面：关掉的模块不得再往 pre-step 注入任何东西 ---- */
  if (!c.injects && r.injectedChars > 0) {
    problems.push(label + ": 仍注入了 " + r.injectedChars + " 字" + (r.hasZhRule ? "（含【思考语言】）" : ""));
  }
  if (c.injects && r.injectedChars === 0) {
    problems.push(label + ": 记忆模块开着却没注入（预置一条记忆后应为 >0）—— 隔离断言会变成假阳性");
  }

  /* ---- 工具面：数量 + 逐名 ---- */
  if (r.tools.length !== officialTools) {
    problems.push(label + ": 工具数应为 " + officialTools + "，实际 " + r.tools.length + "：" + r.tools.join(","));
  }
  for (const id of disabled) {
    for (const name of (SURFACE[id] || {}).tools || []) {
      if (r.tools.indexOf(name) >= 0) problems.push(label + ": 模块 " + id + " 已关闭，工具 " + name + " 仍在注册");
    }
  }
  for (const id of Object.keys(SURFACE)) {
    if (disabled.indexOf(id) >= 0) continue;
    for (const name of SURFACE[id].tools) {
      if (r.tools.indexOf(name) < 0) problems.push(label + ": 模块 " + id + " 开着，工具 " + name + " 却不在（反向断言）");
    }
  }

  /* ---- 路由面：数量 + 逐条（404 = 不存在，其余 = 还在） ---- */
  if (r.routes.length !== officialRoutes) {
    problems.push(label + ": 路由数应为 " + officialRoutes + "，实际 " + r.routes.length);
  }
  for (const id of disabled) {
    for (const rel of (SURFACE[id] || {}).routes || []) {
      if (r.http[rel] !== 404) problems.push(label + ": 模块 " + id + " 已关闭，" + rel + " 仍返回 " + r.http[rel]);
    }
  }
  for (const id of Object.keys(SURFACE)) {
    if (disabled.indexOf(id) >= 0) continue;
    for (const rel of SURFACE[id].routes) {
      if (r.http[rel] === 404) problems.push(label + ": 模块 " + id + " 开着，" + rel + " 却 404（反向断言）");
    }
  }
  /*
   * 控制面：永远 404 不得。
   * 为什么这条比上面所有断言都重要：关掉模块之后，用户唯一的自救路径就是这些路由
   * （/state 看谁关着、/config 改开关、/panel 面板本体）。它们少一条，用户就被锁在门外。
   */
  for (const rel of CONTROL_PLANE_ROUTES) {
    if (r.http[rel] === 404 || r.http[rel] === undefined) {
      problems.push(label + ": 控制面路由 " + rel + " 不可用（" + r.http[rel] + "）—— 关掉模块后无法从面板重新打开");
    }
  }

  /* ---- 声明台账 ---- */
  if (r.claimError) problems.push(label + ": 台账读不到 — " + r.claimError);
  else {
    if ((r.claimConflicts || []).length) {
      for (const x of r.claimConflicts) problems.push(label + ": 声明冲突 " + x.kind + ":" + x.id + " ← " + x.owners.join(" / "));
    }
    if (!r.claimSummary || !(r.claimSummary.total > 0)) problems.push(label + ": 台账是空的（一个声明都没登记）");
    /* 关掉的模块必须 0 条声明：这是「关掉即无痕迹」唯一的机器可验证口径。 */
    for (const id of disabled) {
      const own = (r.claimCounts || {})[id];
      if (own) problems.push(label + ": 模块 " + id + " 已关闭，台账仍有 " + own + " 条声明");
      if (r.claimOwners.indexOf(id) >= 0) problems.push(label + ": 模块 " + id + " 已关闭，仍在台账 owner 名单里");
    }
    /* 反向：开着且有面的模块必须留下声明，否则「隔离通过」可能只是因为什么都登记不到。 */
    for (const id of Object.keys(SURFACE)) {
      if (disabled.indexOf(id) >= 0) continue;
      if (!SURFACE[id].tools.length && !SURFACE[id].routes.length) continue;
      if (r.claimOwners.indexOf(id) < 0) problems.push(label + ": 模块 " + id + " 开着，台账里却没有它的声明（反向断言）");
    }
  }

  facts.push(label.padEnd(16) +
    "tools=" + String(r.tools.length).padEnd(3) + " routes=" + String(r.routes.length).padEnd(3) +
    " inject=" + String(r.injectedChars).padEnd(4) + " zh=" + (hasZh ? "有" : "无") +
    " armor=" + (hasArmor ? "有" : "无") + " rules=" + (hasRules ? "有" : "无") +
    " claims=" + (r.claimSummary ? r.claimSummary.total : 0) + "/" + ((r.claimConflicts || []).length) + "conf" +
    " owners=" + (r.claimOwners || []).join(","));
}


/*
 * ---------------------------------------------------------------- 热开关（2026-12-14 加）
 *
 * 上面 9 组都是「启动时配置」。但用户是在**面板里随时点**的，那才是真实路径。
 * 实测抓到一个比「工具面没接开关」更难发现的问题：
 *   POST /api/config {modules:{memory:false}} → config.json 里确实写成 false，
 *   而 pre-step 仍注入 314 字（和关之前一字不差）。
 * 根因：on(id) 读的是 capsResolved，那是 apply 末尾算的一份快照，
 *       没有任何人因为「配置变了」去重算 —— 开关要等重启才生效。
 * 用户视角：点了关、界面显示已关、它还在干活。
 *
 * 修完之后这一组断言的就是「面板关掉当场生效、再打开当场恢复」，同时覆盖
 * 「关掉之后还能不能从面板把它打开」（否则等于把用户锁在门外）：
 *   ① 关 → 注入 0；② 关 → 数据面 404；③ 关 → 工具执行被拒且库行数不变；
 *   ④ 开 → 注入恢复 >0；⑤ 开 → 数据面 200。
 */
{
  const h = await createHarness({});
  const rowsOf = () => { try { return h.core.api.store.live().length; } catch { return -1; } };
  const injectOf = async (turn) => {
    const r = await h.preStep({ turn: { id: turn }, step: 1 }, { kind: "enter", messages: [userMsg("smoke")] });
    const inj = (r.messages || []).find((m) => m && m.source && m.source.kind === "toolbox" && m.source.form !== "armor-prefill-anchor");
    return inj && inj.content && inj.content[0] ? String(inj.content[0].text || "").length : 0;
  };
  try {
    /* 预置一条能命中的记忆（否则「关掉」前后都是 0，断言等于没验） */
    await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "明哥要求 UI 改动先跑 smoke 再交", kind: "rule", trust: "stated" } });
    const onInject = await injectOf("hot-1");
    const onRows = rowsOf();
    const onSave = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "热开关探针 A", kind: "note" } });
    /* 关之前留一份工具定义引用：模拟「关闭前宿主已解析到旧定义」的在途调用（③ 用）。 */
    const rmBefore = h.toolDefs.find((d) => d.name === "toolbox_remember");
    if (!rmBefore) problems.push("热开关: 全开时 toolbox_remember 没注册（本组断言会变成假阳性）");
    if (!(onInject > 0)) problems.push("热开关: 全开时注入应 >0，实际 " + onInject + "（本组断言会变成假阳性）");
    if (!(onSave.status === 200)) problems.push("热开关: 全开时 /memory 应 200，实际 " + onSave.status);

    /* ① 面板关掉记忆 */
    const off = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { memory: false } } } });
    if (!(off.json && off.json.ok)) problems.push("热开关: 关不掉 — POST /config 返回 " + off.status);
    const offInject = await injectOf("hot-2");
    if (offInject !== 0) problems.push("热开关: 面板关掉记忆后仍注入 " + offInject + " 字（开关没生效，要等重启）");

    /* ② 数据面立刻 404 */
    const offSave = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "热开关探针 B", kind: "note" } });
    if (offSave.status !== 404) problems.push("热开关: 关掉后 /memory 应 404，实际 " + offSave.status);
    const offGraph = await h.call(P + "/graph");
    if (offGraph.status === 404) problems.push("热开关: graph 没关，/graph 却 404（误伤别的模块）");

    /*
     * ③ 工具面：关掉后壳应从工具表**消失**，且库里不多一行。
     *
     * 2026-12-18（v1.73.0）有意改了设计 —— 原断言是「注册是一次性的，关掉应只拒执行、不该反注册」，
     * 那是因为当时没有可靠的注销手段。现已核实宿主 tools.register 返回精确 disposer
     * （@deepseek-ai/dsh-tools lib/index.js:474），所以关掉即反注册：模型看不见也就不会去调，
     * 更符合本文件开头的纪律（关掉的子插件，其 toolbox_* 工具必须消失）。
     *
     * 但安全性质一点没放松，反而两条都断言：
     *   (a) 壳必须不在表里（留着 = 模型仍看得见、还会去调，白占上下文）；
     *   (b) 「在途调用」—— 关闭前宿主已解析到旧定义的那次执行 —— 必须仍被执行期 guard 拒绝，
     *       且不写库。反注册与在途调用之间有竞态窗口，guard 是这段时间里唯一的防线。
     */
    const before3 = rowsOf();
    const rmLive = h.toolDefs.find((d) => d.name === "toolbox_remember");
    if (rmLive) problems.push("热开关: 关掉后 toolbox_remember 仍在工具表里（应反注册，否则模型仍看得见、还会去调）");
    let refusal = "";
    if (!rmBefore) refusal = "（关闭前未取到定义引用，见前面的告警）";
    else { try { refusal = String(await rmBefore.execute({ text: "热开关探针 C", kind: "note" }, {})); } catch (e) { refusal = "ERR " + String(e.message || e); } }
    if (!/关闭/.test(refusal)) problems.push("热开关: 关掉后在途调用 toolbox_remember 没有被拒，返回：" + refusal.slice(0, 60));
    if (rowsOf() !== before3) problems.push("热开关: 工具被拒了却仍写进了库（" + before3 + " → " + rowsOf() + "）");

    /* ④⑤ 再打开 —— 面板必须能把它开回来，否则用户被锁在门外 */
    const back = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { memory: true } } } });
    if (!(back.json && back.json.ok)) problems.push("热开关: 开不回来 — POST /config 返回 " + back.status);
    const backInject = await injectOf("hot-3");
    if (!(backInject > 0)) problems.push("热开关: 重新打开后注入仍为 0（打开了不恢复）");
    const backSave = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "热开关探针 D", kind: "note" } });
    if (backSave.status !== 200) problems.push("热开关: 重新打开后 /memory 应 200，实际 " + backSave.status);

    facts.push("热开关           inject " + onInject + "→" + offInject + "→" + backInject +
      " · /memory " + onSave.status + "→" + offSave.status + "→" + backSave.status +
      " · 库行 " + onRows + "→" + before3 + "→" + rowsOf() + "（关掉后工具反注册，在途调用被拒且不写库）");
  } catch (e) {
    problems.push("热开关: 抛错 — " + String((e && e.message) || e).slice(0, 160));
  } finally {
    try { await h.close(); } catch { /* noop */ }
  }
}

if (problems.length) {
  console.error("✗ 子插件隔离有违规：");
  for (const p of problems) console.error("  · " + p);
  console.error("");
  console.error("纪律：关掉一个子插件，它的 systemPrompt 段、pre-step 注入、toolbox_* 工具、数据面 HTTP 路由");
  console.error("必须同时消失，且控制面（/state /config /panel /health /client-report）仍然可用 ——");
  console.error("否则用户关掉之后连把它打开的路都没有。");
  process.exit(1);
}

console.log("✓ 子插件隔离通过（" + CASES.length + " 组开关组合；" + TOTAL_TOOLS + " 工具 × " + (TOTAL_ROUTES + CONTROL_PLANE_ROUTES.length) + " 路由逐名/逐条核对）");
for (const f of facts) console.log("  " + f);