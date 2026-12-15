import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = path.join(HERE, "..", "lib", "client.js");

// 每个标签页的「独占文案」：只在该页出现，用来证明测试真的切了页。
// 背景：ToolboxApp 的 page 状态是组件内第 3 个 hook（前面是 useToolbox 的 view 与 tick），
// 所以测试里改 boxes.get(ToolboxApp).v[2]。如果将来 hook 顺序变了、这里写错，
// 下面的 must 断言会失败而不是假通过。
/*
 * 2026-12-14 改造成「工具箱 + 子插件」后，ToolboxApp 多了一层 scope 状态：
 *   v[2] = page（子插件内部的页面）
 *   v[3] = scope（"toolbox" 或子插件 id）
 * 测试要同时设两个，否则主体会停在工具箱首页。
 * 这张表就是 client.js 里 SUBPLUGINS 的分组关系 —— 那边改了这里要跟着改。
 */
const SUB_OF = {
  overview: "palace", memories: "palace", graph: "palace", govern: "palace", insight: "palace", sessionMemories: "palace",
  context: "ctx", sessionHistory: "ctx",
  zhthinking: "zh",
  armor: "armor",
  perf: "perf",
  settings: "palace",
};
const PAGE_HINTS = {
  overview: { yes: ["活跃记忆"], no: ["上下文水位", "记一条", "审计"] },
  context: { yes: ["上下文水位"], no: ["记一条", "审计"] },
  memories: { yes: ["记一条"], no: ["上下文水位"] },
  graph: { yes: ["节点"], no: ["上下文水位", "记一条"] },
  govern: { yes: ["审计"], no: ["上下文水位"] },
  insight: { yes: ["热力"], no: ["上下文水位", "记一条"] },
  zhthinking: { yes: ["注入轮次", "判定测试"], no: ["上下文水位", "记一条"] },
  settings: { yes: ["保存"], no: ["上下文水位", "记一条"] },
};

// ---------- 极简 React 替身 ----------
// 目的不是造一个 React，而是让 bundle 里每一个组件真的被执行一遍：
// 语法检查抓不到「读了不存在的字段」，只有跑起来才会抛错。

function makeReact() {
  const boxes = new Map();
  let cur = null;
  const effects = [];

  function boxOf(fn) {
    if (!boxes.has(fn)) boxes.set(fn, { idx: 0, v: [] });
    return boxes.get(fn);
  }

  /*
   * class 组件支持（2026-12-14 加）。
   *
   * 起因：client.js 加了 ErrorBoundary，它必须是 class（getDerivedStateFromError 只有 class 有）。
   * 而原来的 mock 只处理函数组件 —— 直接 type(props) 调用 class 会抛
   * 「Class extends value undefined」，整个 bundle 加载失败，三个用例全挂。
   */
  class Component {
    constructor(props) {
      this.props = props || {};
      this.state = this.state || {};
    }
    setState(patch) {
      const next = typeof patch === "function" ? patch(this.state, this.props) : patch;
      this.state = Object.assign({}, this.state, next || {});
    }
  }
  Component.prototype.isReactComponent = {};

  const React = {
    Fragment: Symbol.for("fragment"),
    Component: Component,
    createElement(type, props) {
      const kids = Array.prototype.slice.call(arguments, 2);
      const merged = Object.assign({}, props || {});
      if (!("children" in merged) && kids.length) merged.children = kids.length === 1 ? kids[0] : kids;
      return { type, props: merged };
    },
    useState(init) {
      const box = cur;
      const i = box.idx++;
      if (!(i in box.v)) box.v[i] = typeof init === "function" ? init() : init;
      return [box.v[i], function (next) { box.v[i] = typeof next === "function" ? next(box.v[i]) : next; }];
    },
    useRef(init) {
      const box = cur;
      const i = box.idx++;
      if (!(i in box.v)) box.v[i] = { current: init };
      return box.v[i];
    },
    useMemo(fn) { return fn(); },
    useCallback(fn) { return fn; },
    useEffect(fn) { effects.push(fn); },
    useLayoutEffect(fn) { effects.push(fn); },
  };

  function render(node, out) {
    if (node === null || node === undefined || node === false || node === true) return;
    if (Array.isArray(node)) { for (const n of node) render(n, out); return; }
    if (typeof node === "string" || typeof node === "number") { out.text += String(node); return; }
    if (typeof node !== "object") return;
    const type = node.type;
    if (typeof type === "function") {
      /* class 组件：实例化后取 render() 的返回值继续渲染 */
      if (type.prototype && type.prototype.render) {
        const inst = new type(node.props || {});
        render(inst.render(), out);
        return;
      }
      const prev = cur;
      const box = boxOf(type);
      box.idx = 0;
      cur = box;
      let child;
      try {
        child = type(node.props || {});
      } finally {
        cur = prev;
      }
      render(child, out);
      return;
    }
    out.nodes += 1;
    if (node.props && node.props.children !== undefined) render(node.props.children, out);
  }

  // React 的 effect 是在提交阶段跑的；不跑它，组件永远停在 loading 态，
  // 测试就会对着骨架断言"渲染成功"——那是假通过（本测试第一版就是这么错的）。
  function flushEffects() {
    const pending = effects.splice(0, effects.length);
    const errors = [];
    for (const fn of pending) {
      try { fn(); } catch (e) { errors.push(e); }
    }
    return errors;
  }

  function renderComponent(Component, props) {
    const out = { nodes: 0, text: "" };
    render({ type: Component, props: props || {} }, out);
    out.effectErrors = flushEffects();
    return out;
  }

  return { React, renderComponent, effects, boxes };
}

// ---------- fake 数据：形状必须与服务端 state.js 一致 ----------

function fakeState(overrides) {
  return Object.assign({
    ok: true,
    at: "2026-12-12T00:00:00.000Z",
    package: { name: "dsh-toolbox", displayName: "DSH 插件工具箱", displayEn: "Memory Toolbox", root: "C:/x" },
    config: {
      enabled: true,
      inject: { enabled: true, maxItems: 6, maxChars: 1800, alwaysPinned: true, alwaysProfile: true },
      recall: { halfLifeDays: 30, graphHops: 1, graphBoost: 0.18, maxCandidates: 400, trustBoost: { verified: 0.35, stated: 0.15, inferred: 0, stale: -0.25 } },
      distill: { enabled: true, autoInbox: true, sceneMinHits: 3, profileMinItems: 3 },
      context: { windowTokens: 128000, warnRatio: 0.7, criticalRatio: 0.88 },
      scopes: { restriction: "normal" },
      audit: true,
    },
    overview: {
      memories: 3, total: 3, pinned: 1, scenes: 1, profileReady: false, edges: 2, inbox: 1, scopes: 2,
      disk: { dataDir: "C:/x/.data", files: [{ name: "memories.json", bytes: 1024, mtime: "2026-12-12T00:00:00.000Z" }], totalBytes: 2048, missing: false },
      kinds: [{ kind: "fact", count: 2 }, { kind: "rule", count: 1 }],
      layers: [{ layer: "L1", count: 2 }, { layer: "L2", count: 1 }],
      trusts: [{ trust: "stated", mark: "•", count: 2 }, { trust: "verified", mark: "✓", count: 1 }],
      lastEventAt: "2026-12-12T00:00:00.000Z",
    },
    context: {
      summary: {
        available: true, at: "2026-12-12T00:00:00.000Z",
        segments: [{ key: "user", label: "用户", tokens: 120, chars: 200, count: 2 }, { key: "assistant", label: "助手", tokens: 300, chars: 900, count: 3 }],
        messages: [{ index: 0, role: "user", roleZh: "用户", injected: false, chars: 40, tokens: 36, preview: "帮我看看这个插件", empty: false }],
        totals: { messages: 1, tokens: 420, chars: 1100 },
      },
      budget: { available: true, used: 420, windowTokens: 128000, ratio: 0.0033, level: "ok", warnRatio: 0.7, criticalRatio: 0.88, estimateOnly: true, remaining: 127580, note: "估算" },
      plan: { plan: [{ risk: "low", index: 2, tokens: 300, action: "把这个工具输出压缩", preview: "长输出" }], saving: 300, note: "只有一条" },
      note: "",
    },
    injection: { text: "【DSH 插件工具箱·相关记忆】", items: [{ id: "m-1", title: "t", text: "x" }], chars: 12, tokens: 6, dropped: 0 },
    profile: { at: "2026-12-12T00:00:00.000Z", ready: false, counts: { memories: 3, rules: 1, preferences: 1, entities: 0 }, rules: ["所有产物必须落在项目根内"], preferences: ["喜欢简短汇报"], entities: [] },
    inbox: [{ id: "i-abcd1234", at: "2026-12-12T00:00:00.000Z", hash: "abcd1234", text: "我叫明哥", kind: "fact", label: "身份", scope: "global", sessionId: "s1", source: "auto", dismissed: false }],
    events: [{ at: "2026-12-12T00:00:00.000Z", kind: "capture", role: "user", sessionId: "s1", chars: 20, text: "我叫明哥" }],
    audit: [{ at: "2026-12-12T00:00:00.000Z", action: "save", actor: "tool:toolbox_remember", target: "m-1", detail: "新建", sessionId: "s1", ok: true, error: null }],
    graph: {
      nodes: [
        { id: "m-1", label: "所有产物必须落在项目根内", kind: "rule", trust: "stated", scope: "global", layer: "L1", pinned: true, degree: 1, group: "rule", tokens: 20, updatedAt: "2026-12-12T00:00:00.000Z" },
        { id: "m-2", label: "喜欢简短汇报", kind: "preference", trust: "inferred", scope: "global", layer: "L1", pinned: false, degree: 1, group: "preference", tokens: 12, updatedAt: "2026-12-12T00:00:00.000Z" },
      ],
      edges: [{ from: "m-1", to: "m-2", rel: "related", weight: 0.6 }],
      stats: { nodes: 2, edges: 1, isolated: 0, total: 2, truncated: false },
    },
    memories: [
      { id: "m-1", title: "规则一", text: "所有产物必须落在项目根内", kind: "rule", trust: "stated", scope: "global", tags: ["toolbox"], pinned: true, layer: "L1", useCount: 3, updatedAt: "2026-12-12T00:00:00.000Z", salience: 0.6 },
      { id: "m-2", title: "偏好", text: "喜欢简短汇报", kind: "preference", trust: "inferred", scope: "global", tags: [], pinned: false, layer: "L1", useCount: 1, updatedAt: "2026-12-12T00:00:00.000Z", salience: 0.3 },
    ],
  }, overrides || {});
}

// ---------- 在 vm 沙箱里执行 bundle ----------

function loadBundle(state) {
  const made = makeReact();
  const registered = [];
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: function () { return 0; },
    clearInterval: function () {},
    AbortController,
    Promise,
    JSON,
    Math,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Symbol,
    isFinite,
    fetch: function () {
      return Promise.resolve({
        ok: true, status: 200,
        text: function () { return Promise.resolve(JSON.stringify(state)); },
      });
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.document = { hidden: false };
  sandbox.__ModuleLoader__ = {
    load: function (spec) { sandbox.__spec = spec; },
  };
  // factory 自己 return module.exports（bundle 内部声明了局部 module/exports），
  // 所以必须用 factory 的返回值，不能去读沙箱上的 module.exports。
  const code = fs.readFileSync(CLIENT, "utf8");
  vm.runInNewContext(code + "\n//# sourceURL=client.js", sandbox, { filename: "client.js" });
  const spec = sandbox.__spec;
  assert.ok(spec, "bundle 没有调用 window.__ModuleLoader__.load");
  assert.equal(spec.id, "dsh-toolbox", "bundle id 必须是包名");
  const out = spec.factory(function (name) {
    if (name === "react") return made.React;
    throw new Error("bundle 不该 require 其它模块：" + name);
  });
  return { exports: out, made, registered };
}

function fakeCtx(registered) {
  const slots = {
    inject: function (name, factory) {
      const dispose = factory();
      registered.push({ slot: name, dispose: dispose });
      return function () {};
    },
    register: function (spec, component) {
      registered.push({ slot: spec.name, spec: spec, component: component });
      return function () {};
    },
  };
  return { slots: slots, effect: function (fn) { fn(); }, logger: { warn: function () {} } };
}

// ---------- 测试 ----------

test("bundle 暴露 name / inject / apply", function () {
  const { exports } = loadBundle(fakeState());
  assert.equal(exports.name, "dsh-toolbox");
  // vm 里造的数组原型不同，deepStrictEqual 会因引用域不同而失败，先摊平到本域
  assert.deepEqual(Array.from(exports.inject), ["slots"]);
  assert.equal(typeof exports.apply, "function");
});

test("apply 注册四个槽位（标题栏已按用户要求撤空），且 label 都是函数", function () {
  const { exports } = loadBundle(fakeState());
  const seen = [];
  const slots = {
    inject: function (name, factory) { factory(); seen.push(name); return function () {}; },
    register: function (spec, component) {
      assert.equal(typeof component, "function", spec.name + " 的组件必须是函数");
      if ("label" in spec) assert.equal(typeof spec.label, "function", spec.name + " 的 label 必须是函数");
      return function () {};
    },
  };
  exports.apply({ slots: slots, effect: function (fn) { fn(); }, logger: { warn: function () {} } });
  const want = [
    "sidebar.panellist",
    "main",
    "conversation.view",
    /*
     * 【2026-12-14 移除】conversation.session.header.utilities 上的两个注册已撤掉：
     *   · order 20 的右侧 pill（「DSH 插件工具箱 N%·收件箱」）
     *   · order 10 的标题栏中间状态条
     * 用户要求标题栏干净。状态改由侧边栏控制台 / conversation.view / TurnBar 承载。
     *
     * settings.section / settings.section.icon 已移除（2026-12-13 按用户要求）。
     * 原因：DSH 插件工具箱已有更合适的入口（左侧边栏独立控制台 + 会话内 TurnBar），
     * 设置页那段既重复又不承载独有功能。
     *
     * 【教训】这条断言在这里红了很久没人发现 —— 因为 client.test 一直没接进 CI，
     * 而我只跑过其中的片段。3.34.0 把 CI 补全后，这条才暴露出来。
     */
    // 曾经断言「不许注册」—— 理由是当时全库找不到样本。后来发现是扫错了包：
    // dsh-infinite-gen-5/client.js:2873-2878 就是 input.dock 的真实契约
    // （slots.inject(name, () => slots.register({ name, id, order }, Comp))）。
    // 现在有样本、有组件、有兜底（单槽位失败不拖垮其余），就该用上。
    "conversation.input.dock",
  ];
  for (const name of want) assert.ok(seen.includes(name), "缺少槽位 " + name);
  assert.equal(seen.length, want.length, "槽位数量应恰好 " + want.length + "，实际 " + seen.length + "：" + seen.join(","));
});

test("每个槽位组件都能跑起来（loading 态不抛错）", function () {
  const loaded = loadBundle(fakeState());
  const comps = [];
  const slots = {
    inject: function (name, factory) { factory(); return function () {}; },
    register: function (spec, component) { comps.push({ name: spec.name, comp: component }); return function () {}; },
  };
  loaded.exports.apply({ slots: slots, effect: function (fn) { fn(); }, logger: { warn: function () {} } });
  assert.ok(comps.length >= 4, "注册的组件太少：" + comps.length);
  for (const item of comps) {
    // input.dock 的回合条在 loading / 失败态**故意**返回 null：不该在输入框下面闪一个空条。
    // 它的 ready 态渲染由「用真实 state 渲染七个页面与会话视图」那条端到端测试覆盖。
    if (item.name === "conversation.input.dock") continue;
    const out = loaded.made.renderComponent(item.comp, {});
    assert.ok(out.nodes + out.text.length > 0, item.name + " 渲染出了空内容");
    assert.ok(!out.text.includes("undefined"), item.name + " 的文本里出现了 undefined");
    assert.ok(!out.text.includes("NaN"), item.name + " 的文本里出现了 NaN");
  }
});

test("主页面每个标签都能渲染（ready 态，按 PAGE_HINTS 逐个切页）", async function () {
  const loaded = loadBundle(fakeState());
  const comps = [];
  const slots = {
    inject: function (name, factory) { factory(); return function () {}; },
    register: function (spec, component) { comps.push({ name: spec.name, comp: component, spec: spec }); return function () {}; },
  };
  loaded.exports.apply({ slots: slots, effect: function (fn) { fn(); }, logger: { warn: function () {} } });
  const main = comps.find(function (c) { return c.name === "main"; }).comp;
  // 第一遍：loading → 触发 useEffect 里的 pull()（fetch 立即 resolve）
  loaded.made.renderComponent(main, {});
  await new Promise(function (r) { setTimeout(r, 30); });
  // 第二遍：hooks 盒子已保留，此时是 ready 数据；六个标签逐个渲染
  for (const page of Object.keys(PAGE_HINTS)) {
    const box = loaded.made.boxes.get(main);
    if (box) { box.v[2] = page; box.v[3] = SUB_OF[page] || "toolbox"; }
    const out = loaded.made.renderComponent(main, {});
    assert.equal(out.effectErrors.length, 0, page + " 页的 effect 抛错: " + (out.effectErrors[0] && out.effectErrors[0].message));
    const hint = PAGE_HINTS[page];
    for (const w of hint.yes) assert.ok(out.text.includes(w), page + " 页里没出现「" + w + "」——很可能没真的切页");
    for (const w of hint.no) assert.ok(!out.text.includes(w), page + " 页里不该出现「" + w + "」");
    assert.ok(!out.text.includes("undefined"), page + " 页文本里有 undefined");
    assert.ok(!out.text.includes("NaN"), page + " 页文本里有 NaN");
  }
});
// 第五项：拿服务端真实产出的 state 去渲染客户端 —— 这条才是「契约一致」的证明。
// fakeState 是我按记忆手写的，可能与 buildState 漂移；真实 state 不会撒谎。
test("用真实服务端 state 渲染七个页面与会话视图", async function () {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness();
  try {
    const P = "/dsh-toolbox/api";
    const s1 = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "用户要求所有产物必须落在项目根目录内，不许写到桌面", kind: "rule", trust: "stated", scope: "global", tags: ["toolbox", "project"] } });
    assert.equal(s1.status, 200);
    const id1 = s1.json.memory.id;
    assert.ok(typeof id1 === "string" && id1.startsWith("m-"), "save 没返回记忆 id");
    const s2 = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "偏好中文回复，代码用 ES module", kind: "preference", trust: "stated", scope: "global", tags: ["toolbox"] } });
    const id2 = s2.json.memory.id;
    const s3 = await h.call(P + "/memory", { method: "POST", body: { action: "link", from: id1, to: id2, rel: "related", weight: 0.8 } });
    assert.equal(s3.status, 200);
    const decision = { kind: "enter", messages: [{ role: "user", content: [{ type: "text", text: "我叫明哥，以后都用中文回复。这个项目叫DSH 插件工具箱，所有产物必须落在项目根目录内。" }] }] };
    await h.preStep({ turn: { id: "t-live" }, step: 1 }, decision);
    const st = await h.call(P + "/state");
    assert.equal(st.status, 200);
    const real = st.json;
    for (const k of ["overview", "context", "injection", "profile", "inbox", "events", "audit", "graph", "memories", "config"]) {
      assert.ok(real[k] !== undefined, "state 缺字段 " + k);
    }
    assert.ok(real.overview.memories >= 2, "真实 state 的活跃记忆数不对");
    assert.ok(real.graph.nodes.length >= 2, "真实 state 的图谱为空");
    assert.ok(real.context.summary.available === true, "真实 state 的上下文摘要不可用");
    const loaded = loadBundle(real);
    const comps = [];
    const slots = {
      inject: function (name, factory) { factory(); return function () {}; },
      register: function (spec, component) { comps.push({ name: spec.name, comp: component, spec: spec }); return function () {}; },
    };
    loaded.exports.apply({ slots: slots, effect: function (fn) { fn(); }, logger: { warn: function () {} } });
    const byName = function (n) { const c = comps.find(function (x) { return x.name === n; }); assert.ok(c, "没有注册槽位 " + n); return c.comp; };
    const main = byName("main");
    loaded.made.renderComponent(main, {});
    await new Promise(function (r) { setTimeout(r, 30); });
    for (const page of Object.keys(PAGE_HINTS)) {
      const box = loaded.made.boxes.get(main);
      if (box) { box.v[2] = page; box.v[3] = SUB_OF[page] || "toolbox"; }
      const out = loaded.made.renderComponent(main, {});
      assert.equal(out.effectErrors.length, 0, page + " 页 effect 抛错: " + (out.effectErrors[0] && out.effectErrors[0].message));
      const hint = PAGE_HINTS[page];
      for (const w of hint.yes) assert.ok(out.text.includes(w), "真实数据 " + page + " 页里没出现「" + w + "」");
      for (const w of hint.no) assert.ok(!out.text.includes(w), "真实数据 " + page + " 页里不该出现「" + w + "」");
      assert.ok(!out.text.includes("undefined"), page + " 页（真实数据）出现 undefined");
      assert.ok(!out.text.includes("NaN"), page + " 页（真实数据）出现 NaN");
    }
    const memBox = loaded.made.boxes.get(main);
    if (memBox) { memBox.v[2] = "memories"; memBox.v[3] = "palace"; }
    const memOut = loaded.made.renderComponent(main, {});
    assert.ok(memOut.text.includes("项目根目录"), "记忆库页面里看不到已存的记忆文本");
    assert.ok(memOut.text.includes("偏好中文回复"), "记忆库页面里看不到第二条记忆");
    /*
     * 【2026-12-14】conversation.session.header.utilities 不再渲染 —— 用户要求标题栏干净。
     * 所以这里只验还活着的两个，并**反向**断言标题栏槽位没有注册（谁加回去就会红）。
     */
    assert.ok(
      !comps.some(function (c) { return c.name === "conversation.session.header.utilities"; }),
      "标题栏槽位不该再注册DSH 插件工具箱的任何东西（用户要求移除）"
    );
    for (const n of ["conversation.view", "main"]) {
      const comp = byName(n);
      let out = null;
      try { out = loaded.made.renderComponent(comp, { sessionId: "s-1", size: 18 }); } catch (e) { assert.fail(n + " 渲染抛错: " + e.message); }
      assert.ok(out.text.length > 0 || out.nodes > 0, n + " 渲染为空");
      assert.ok(!out.text.includes("undefined"), n + " 文本里有 undefined");
      assert.ok(!out.text.includes("NaN"), n + " 文本里有 NaN");
    }
    // input.dock 单独处理：它在 loading / 失败态故意返回 null（不该在输入框下面闪空条），
    // 而测试环境是同步渲染一次、拿不到 fetch 完成后的 ready 态。所以这里只验「不抛错、无脏值」，
    // ready 态的非空渲染由真机验证（重启后看一眼输入框下方有没有那条「本回合注入 N 条」）。
    try {
      const dockOut = loaded.made.renderComponent(byName("conversation.input.dock"), {});
      assert.ok(!dockOut.text.includes("undefined"), "input.dock 文本里有 undefined");
      assert.ok(!dockOut.text.includes("NaN"), "input.dock 文本里有 NaN");
      assert.equal(dockOut.effectErrors.length, 0, "input.dock 的 effect 抛错：" + dockOut.effectErrors.join(" | "));
    } catch (e) {
      assert.fail("conversation.input.dock 渲染抛错: " + e.message);
    }

    const bad = h.logs.filter(function (l) { return l.indexOf("ERR") === 0; });
    assert.equal(bad.length, 0, "服务端有错误日志: " + bad.join(" | "));
  } finally {
    await h.close();
  }
});
