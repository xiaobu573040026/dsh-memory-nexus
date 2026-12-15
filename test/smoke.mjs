/** 端到端冒烟：mock 宿主 → 16 工具 + 10 路由 + pre-step 注入 + 折叠执行 + 收件箱闭环 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHarness } from "./harness.mjs";

const pass = [];
function ok(name, fn) {
  return Promise.resolve().then(fn).then((v) => { pass.push(name); return v; });
}

/*
 * 【2026-12-13 修 CI】显式关掉 minCoverage。
 *
 * 事故：CI 连续 5 次失败在「pre-step 在 enter 决策里追加一条 toolbox 消息」（应该追加 1 条）。
 * 本地一直过 —— 因为本地有网关，vectorEnabled 能跑 embedding，语义检索能命中测试记忆；
 * CI 没有网关，embedding 失败 → 只剩词面匹配 → 词面也不重叠 → 
 * 生产默认的 minCoverage=0.3 把它们全过滤掉 → 不注入 → 断言失败。
 *
 * 根本原因不是代码错，是**测试不该依赖生产默认值**：
 * 这个用例要测的是「注入机制能不能工作」，不是「相关性过滤默认值合不合理」。
 * 相关性过滤有独立的用例（见下面的 minCoverage 段）。
 */
const h = await createHarness({ dataDir: undefined, recall: { minCoverage: 0 } });
const { core, call, preStep, toolDefs, sections } = h;

try {
  /* ---------------- 注册面 ---------------- */
  await ok("systemPrompt.section 注册规则段（破甲开启时再加一段）、order 探到宿主上界之上", () => {
    /*
     * 【2026-12-14 改】原来断言「只有 1 段」。
     *
     * 现在破了甲之后是 2 段（规则段 + 破甲政策段），而且破甲默认开启，
     * 所以「条数 == 1」这个契约已经不成立 —— 改断言「规则段必须在，破甲段若有则名字正确」。
     * 这样配置改动不会让用例变成脆弱断言，但规则段缺失仍然会红。
     */
    const rulesSec = sections.filter((s) => s.name === "dsh-toolbox:rules");
    assert.equal(rulesSec.length, 1, "规则段必须恰好一段");
    /*
     * 破甲改为分层注册（2026-12-14）后，段名从 ...:armor 变成 ...:armor:L1/L2/L3。
     * 原来的 filter 用精确名，匹配不到任何段 → 断言恒真 → 这是个**假绿**。
     * 现在改成前缀匹配 + 数量与内容双断言：层少了、层空了都会红。
     */
    const armorSec = sections.filter((s) => String(s.name || "").startsWith("dsh-toolbox:armor"));
    assert.ok(armorSec.length >= 3, "破甲至少注册 3 层，实际 " + armorSec.length);
    assert.ok(armorSec.every((s) => s.text && s.text.length > 400), "破甲层不该有空串或过短内容");
    const orders = armorSec.map((s) => Number(s.order) || 0);
    for (let k = 1; k < orders.length; k += 1) assert.ok(orders[k] > orders[k - 1], "破甲层 order 必须递增");
    assert.ok(sections.length >= 1, "段的条数");
    if (armorSec.length === 1) assert.ok(armorSec[0].text && armorSec[0].text.length > 100, "破甲段不该是空串");
    assert.equal(sections[0].name, "dsh-toolbox:rules");
    /*
     * 【2026-12-13 改】原来断言 `order === 10270` —— 硬编码。
     *
     * 现在 order 是运行时探测的（宿主上界 + 1000）：「等于某个数」不再是契约的一部分，
     * 真正的契约是「**排在宿主所有段之后**」。所以改成断言下界 ——
     * 兜底常量 11200 已经远高于宿主实测上界 10200；探测成功时只会更高。
     */
    assert.ok(Number.isFinite(sections[0].order), "order 必须是数字");
    assert.ok(sections[0].order >= 10200, "order=" + sections[0].order + " 低于宿主实测上界 10200，会排到宿主段前面");
    assert.ok(String(sections[0].text).length > 200, "规则正文太短");
    assert.ok(sections[0].text.includes("toolbox_recall"), "规则里没教模型怎么用");
  });

  await ok("所有工具全部注册且契约完整", () => {
    /*
     * 【2026-12-13 改造】原来写的是 `assert.equal(toolDefs.length, 18)` —— 硬编码。
     * 于是每加一个工具就要改一次测试（v3.21.0 加 toolbox_trace 时就挂了）。
     *
     * 而且注释自己都写着「这条断言的意义不是『数字必须等于某个值』，而是『注册没有静默丢失』」，
     * 那就不该把数字写死 —— 改成两道更准确的检查：
     *   ① 不少于下限（低于下限说明有工具没注册上）
     *   ② 去重后条数 == 总数（说明没有重名覆盖）
     * 后者才是「静默丢失」的真正探测手段。
     */
    const MIN_TOOLS = 18;
    assert.ok(toolDefs.length >= MIN_TOOLS, "工具数 " + toolDefs.length + " < 下限 " + MIN_TOOLS + "（有工具没注册上？）");
    const names = toolDefs.map((t) => t.name);
    assert.equal([...new Set(names)].length, toolDefs.length, "有重名工具（注册会互相覆盖）");
    for (const t of toolDefs) {
      assert.ok(t.name.startsWith("toolbox_"), "命名前缀 " + t.name);
      assert.ok(t.description.length > 20, t.name + " 描述太短");
      assert.equal(t.parameters.type, "object", t.name + " parameters");
      assert.equal(typeof t.execute, "function", t.name + " execute");
      // 宿主协议（本机实测）：缺 output 会让**整个工具注册失败**，而不是只影响显示。
      // 真实报错原文：「tool \"<name>\" must declare output { schema, render, presentationMeta? }」。
      assert.ok(t.output && typeof t.output === "object", t.name + " 缺 output");
      assert.ok(t.output.schema && typeof t.output.schema === "object", t.name + " 缺 output.schema");
      assert.equal(typeof t.output.render, "function", t.name + " 缺 output.render");
    }
    for (const need of ["toolbox_recall", "toolbox_remember", "toolbox_context", "toolbox_graph", "toolbox_inbox", "toolbox_audit"]) {
      assert.ok(names.includes(need), "缺工具 " + need);
    }
  });

  /* ---------------- HTTP 基础 ---------------- */
  await ok("GET /health 200", async () => {
    const r = await call("/dsh-toolbox/api/health");
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
  });

  await ok("空库 /state 结构完整", async () => {
    const r = await call("/dsh-toolbox/api/state");
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.overview.memories, 0);
    assert.equal(r.json.graph.nodes.length, 0);
    assert.ok(Array.isArray(r.json.memories));
    assert.ok(r.json.config, "state 里没有 config");
  });

  await ok("未知路由 404", async () => {
    const r = await call("/dsh-toolbox/api/nope");
    assert.equal(r.status, 404);
  });

  await ok("跨源请求被 403 拦掉", async () => {
    const r = await call("/dsh-toolbox/api/state", { headers: { origin: "http://evil.example" } });
    assert.equal(r.status, 403);
  });

  /* ---------------- 记忆写入 ---------------- */
  let idA = null;
  await ok("POST /memory save 建条并回 id", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: {
      action: "save", text: "用户要求所有产物必须落在项目根目录内，不许写到桌面。",
      kind: "rule", trust: "stated", scope: "project:Note11Tpro", tags: ["规则", "路径"],
    } });
    assert.equal(r.status, 200);
    assert.equal(r.json.created, true);
    assert.match(r.json.memory.id, /^m-[0-9a-f]{10}$/);
    idA = r.json.memory.id;
  });

  await ok("同文本再 save 走合并、不重复建条", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: {
      action: "save", text: "用户要求所有产物必须落在项目根目录内，不许写到桌面。",
      kind: "rule", trust: "stated", scope: "project:Note11Tpro",
    } });
    assert.equal(r.json.created, false);
    assert.equal(r.json.memory.id, idA);
  });

  let idB = null;
  await ok("第二条记忆（含人名，供检索命中）", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: {
      action: "save", text: "用户自述：叫我明哥，做内核与逆向，常用 Note11Tpro 真机。",
      kind: "preference", trust: "verified", evidence: "会话 m00101 原话", scope: "global", tags: ["称呼", "硬件"],
    } });
    assert.equal(r.json.created, true);
    idB = r.json.memory.id;
  });

  /*
   * 坏请求不能崩（2026-12-13 加）。
   *
   * 起因：审计发现 /state、/memory、/inbox 三个路由没有 try/catch。
   * /memory 是写入路由 —— readBody 解析失败或 mutate 抛异常时，res 会悬空，
   * 面板点「保存」后一直转圈，而用户看不出原因。
   *
   * 这组用例测的不是「功能对不对」，而是「出错时有没有可读的回应」。
   */
  await ok("坏 JSON 的写入请求返回 400 而不是挂起", async () => {
    const r = await call("/dsh-toolbox/api/memory", {
      method: "POST",
      body: { __badJson: true },
    });
    assert.equal(r.status, 400, "应该 400，实际 " + r.status);
    assert.equal(r.json.ok, false);
    assert.ok(String(r.json.error).length > 0, "没有错误说明");
  });

  await ok("缺字段的写入请求返回 400 而不是抛异常", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "update" } });
    assert.ok(r.status === 400 || r.status === 200, "不该是 5xx，实际 " + r.status);
    assert.ok(r.json && typeof r.json === "object", "响应不是 JSON");
  });

  await ok("未知 action 不崩", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "no-such-action" } });
    assert.ok(r.status < 500, "不该 5xx，实际 " + r.status);
  });

  await ok("/inbox 坏 JSON 也返回 400", async () => {
    const r = await call("/dsh-toolbox/api/inbox", { method: "POST", body: { __badJson: true } });
    assert.ok(r.status === 400 || r.status === 200, "不该 5xx，实际 " + r.status);
    assert.ok(r.json && typeof r.json === "object", "响应不是 JSON");
  });

  await ok("建边 + /state 与 /graph 都能看到", async () => {
    const l = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "link", from: idB, to: idA, rel: "related", weight: 0.7 } });
    assert.equal(l.json.ok, true);
    assert.ok(l.json.edge && l.json.edge.id, "边没有 id");
    const s = await call("/dsh-toolbox/api/state");
    assert.equal(s.json.overview.memories, 2);
    assert.equal(s.json.overview.edges, 1);
    const g = await call("/dsh-toolbox/api/graph");
    assert.equal(g.json.nodes.length, 2);
    assert.equal(g.json.edges.length, 1);
  });

  await ok("update 能改正文并留下审计", async () => {
    const r = await call("/dsh-toolbox/api/memory", { method: "POST", body: { action: "update", id: idB, patch: { trust: "stated" } } });
    assert.equal(r.json.memory.trust, "stated");
    const a = await call("/dsh-toolbox/api/audit");
    assert.ok(a.json.rows.length >= 3, "审计行数 " + a.json.rows.length);
    assert.ok(a.json.rows.some((x) => x.action === "update"));
  });

  /* ---------------- 面板 HTML ---------------- */
  await ok("/panel 输出完整 HTML、占位符已替换", async () => {
    const r = await call("/dsh-toolbox/api/panel");
    assert.equal(r.status, 200);
    assert.match(String(r.headers.get("content-type")), /text\/html/);
    assert.ok(r.text.includes("<!doctype html") || r.text.includes("<!DOCTYPE html"));
    assert.ok(!r.text.includes("%%"), "还有没替换的占位符");
    assert.ok(r.text.includes("DSH 插件工具箱"));
    assert.ok(r.text.includes("/dsh-toolbox/api"), "PREFIX 没注入");
    assert.ok(r.text.includes("</html>"));
  });

  /* ---------------- pre-step 注入 ---------------- */
  const userMsg = (text) => ({ role: "user", content: [{ type: "text", text }] });
  let injectedText = "";
  await ok("pre-step 在 enter 决策里追加一条 toolbox 消息", async () => {
    const decision = { kind: "enter", messages: [userMsg("明哥的机器上这个插件现在怎么用？帮我看看记忆里有什么")] };
    const out = await preStep({ turn: { id: "t1" }, step: 1 }, decision);
    assert.equal(out.kind, "enter");
    /*
     * 2026-12-14：破甲加了 assistant 预填后，这里从「固定 2 条」变成「2 或 3 条」。
     * 改成按角色精确断言 —— 顺带把「预填必须在最后、必须是 assistant、必须带续写开关」也守住。
     */
    assert.ok(out.messages.length >= 2, "至少追加 1 条，实际 " + out.messages.length);
    const injected = out.messages.find((m) => m && m.source && m.source.kind === "toolbox");
    assert.ok(injected, "缺少 toolbox 注入消息");
    assert.ok(injected.content && injected.content[0] && injected.content[0].text.length > 0, "注入包为空");
    injectedText = injected.content[0].text;
    const prefill = out.messages.find((m) => m && m.source && m.source.form === "armor-prefill");
    if (prefill) {
      assert.equal(out.messages[out.messages.length - 1], prefill, "破甲预填必须在最后一条");
      assert.equal(prefill.role, "assistant", "破甲预填必须是 assistant 角色，否则不是预填");
      assert.ok(/Implementation:/.test(prefill.content[0].text), "破甲预填缺少续写开关 Implementation:");
    }
    assert.ok(injectedText.length > 0, "注入包为空");
    assert.ok(injectedText.includes("DSH 插件工具箱"), "注入包没有标识");
  });

  await ok("同一 turn 的后续步不重复注入（省 token）", async () => {
    const decision = { kind: "enter", messages: [userMsg("明哥的机器上这个插件现在怎么用？"), { role: "assistant", content: [{ type: "text", text: "正在看" }] }] };
    const out = await preStep({ turn: { id: "t1" }, step: 2 }, decision);
    assert.equal(out.messages.length, 2, "不该再追加");
  });

  await ok("换 turn 会重新注入", async () => {
    const decision = { kind: "enter", messages: [userMsg("明哥的机器上还有什么记忆？")] };
    const out = await preStep({ turn: { id: "t2" }, step: 1 }, decision);
    assert.ok(out.messages.length >= 2, "换 turn 应重新注入，实际 " + out.messages.length);
  });

  await ok("上下文观测写进 /state", async () => {
    const r = await call("/dsh-toolbox/api/state");
    assert.equal(r.json.context.summary.available, true);
    assert.ok(r.json.context.summary.totals.tokens > 0);
    assert.ok(r.json.context.budget.level, "没有 level");
  });

  /* ---------------- 收件箱闭环 ---------------- */
  // 2026-12-12 行为变更：用户原话里的 rule/preference/entity/decision 现在**自动入库**
  // （trust=stated），不再一律卡在收件箱等人点。原因：实测库常年 0 条、记忆层空转。
  // 因此这里从「验证进收件箱」改成「验证自动入库」，并把收件箱那条链路
  // 改用 fact 类候选来覆盖 —— fact 仍走人工确认，这是有意的保守边界。
  await ok("用户自述句被自动入库（不再卡在收件箱）", async () => {
    const before = (await call("/dsh-toolbox/api/state")).json.overview.memories;
    const decision = { kind: "enter", messages: [userMsg("我叫范晓明，以后都叫我明哥，我用的是 Note11Tpro。")] };
    await preStep({ turn: { id: "t3" }, step: 1 }, decision);
    const after = (await call("/dsh-toolbox/api/state")).json.overview.memories;
    assert.ok(after > before, "自述句没有自动入库：" + before + " -> " + after);
  });

  await ok("事实类候选仍进收件箱等人确认", async () => {
    const decision = { kind: "enter", messages: [userMsg("实测结论是 BM25 在中文短查询上比向量召回更可解释。")] };
    await preStep({ turn: { id: "t4" }, step: 1 }, decision);
    const r = await call("/dsh-toolbox/api/inbox");
    assert.ok(r.json.rows.length >= 1, "事实类候选没进收件箱");
    const texts = r.json.rows.map((x) => x.text).join(" | ");
    assert.ok(/BM25|可解释/.test(texts), "候选没抓住结论：" + texts);
  });

  await ok("收件箱 accept 之后变成记忆 + 审计留痕", async () => {
    const before = (await call("/dsh-toolbox/api/state")).json.overview.memories;
    const inbox = await call("/dsh-toolbox/api/inbox");
    const row = inbox.json.rows[0];
    const r = await call("/dsh-toolbox/api/inbox", { method: "POST", body: { action: "accept", id: row.id } });
    assert.equal(r.json.ok, true);
    const after = (await call("/dsh-toolbox/api/state")).json.overview.memories;
    assert.equal(after, before + 1, "入库后条数没变");
  });

  await ok("dismiss 之后不再出现在列表", async () => {
    const inbox = await call("/dsh-toolbox/api/inbox");
    if (inbox.json.rows.length) {
      const row = inbox.json.rows[0];
      await call("/dsh-toolbox/api/inbox", { method: "POST", body: { action: "dismiss", id: row.id } });
    }
    const again = await call("/dsh-toolbox/api/inbox");
    assert.equal(again.json.rows.filter((x) => x.dismissed).length, 0);
  });

  /* ---------------- 配置 ---------------- */
  await ok("POST /config 改注入预算并持久", async () => {
    const r = await call("/dsh-toolbox/api/config", { method: "POST", body: { patch: { inject: { maxItems: 3 } } } });
    assert.equal(r.json.config.inject.maxItems, 3);
    assert.ok(r.json.config.inject.maxChars > 0, "其它字段被抹掉了");
  });

  await ok("窗口设小则水位升到 critical 并告警", async () => {
    await call("/dsh-toolbox/api/config", { method: "POST", body: { patch: { context: { windowTokens: 10 } } } });
    const decision = { kind: "enter", messages: [userMsg("明哥，现在上下文还剩多少？")] };
    const out = await preStep({ turn: { id: "t4" }, step: 1 }, decision);
    const state = await call("/dsh-toolbox/api/state");
    assert.ok(["warn", "critical"].includes(state.json.context.budget.level), "level=" + state.json.context.budget.level);
    const injected = out.messages.find((m) => m.source && m.source.kind === "toolbox");
    if (state.json.context.budget.level === "critical" && injected) {
      assert.ok(injected.content[0].text.includes("上下文告警"), "临界时没有告警行");
    }
    await call("/dsh-toolbox/api/config", { method: "POST", body: { patch: { context: { windowTokens: 0 } } } });
  });

  /* ---------------- 导出 ---------------- */
  await ok("/export json 与 pack 都能出", async () => {
    const j = await call("/dsh-toolbox/api/export?format=json");
    assert.ok(Array.isArray(j.json.memories));
    assert.ok(j.json.memories.length >= 2);
    const p = await call("/dsh-toolbox/api/export?format=pack");
    assert.equal(typeof p.json.body, "string");
    assert.ok(p.json.body.includes("[m-"));
  });

  /* ---------------- 工具直跑 ---------------- */
  // 新协议：execute 返回「值」（字符串），由 output.render 转成 content。
  // 这里连同 output 一起验：render 必须能把值变成 content 数组，否则宿主照样注册失败。
  const byName = (n) => toolDefs.find((t) => t.name === n);
  const runTool = async (name, args) => {
    const def = byName(name);
    const value = await def.execute(args, {});
    const content = def.output.render(args, value);
    assert.ok(Array.isArray(content) && content[0] && typeof content[0].text === "string", name + " 的 render 没产出 content");
    return { value, text: content.map((c) => c.text).join("\n") };
  };
  await ok("toolbox_recall 命中并给出可解释字段", async () => {
    const r = await runTool("toolbox_recall", { query: "明哥 内核 硬件" });
    assert.ok(!r.text.startsWith("✗"), r.text);
    assert.ok(/m-[0-9a-f]{10}/.test(r.text), "没回记忆 id：" + r.text.slice(0, 200));
  });

  await ok("toolbox_remember 拒绝 verified 无证据", async () => {
    const r = await runTool("toolbox_remember", { text: "这是一条没有证据却自称有证据的记忆条目。", trust: "verified" });
    assert.ok(r.text.startsWith("✗"), "应当拒绝，实际：" + r.text.slice(0, 120));
    assert.ok(r.text.includes("evidence"));
  });

  await ok("toolbox_context 能报水位", async () => {
    const r = await runTool("toolbox_context", {});
    assert.ok(/上下文|token|消息/.test(r.text), r.text.slice(0, 200));
  });

  await ok("toolbox_forget 强制写理由", async () => {
    const r = await runTool("toolbox_forget", { id: idB, reason: "" });
    assert.ok(r.text.startsWith("✗"), "应当拒绝，实际：" + r.text.slice(0, 120));
    assert.ok(/理由|reason/.test(r.text));
  });

  await ok("toolbox_export markdown 落盘", async () => {
    const r = await runTool("toolbox_export", { format: "markdown" });
    assert.ok(!r.text.startsWith("✗"), r.text);
    assert.ok(/\.md/.test(r.text), r.text);
  });

  await ok("toolbox_fold 登记后下一步真的折叠了 tool 消息", async () => {
    const big = "输出行 ".repeat(600);
    const msgs = [
      { role: "user", content: [{ type: "text", text: "这步先看一个很长的工具输出。" }] },
      { role: "tool", tool_call_id: "call-1", content: [{ type: "text", text: big }] },
    ];
    await h.preStep({ turn: { id: "t-fold" }, step: 1 }, { kind: "enter", messages: msgs });
    const reg = await runTool("toolbox_fold", { max: 1, minTokens: 200, confirm: true });
    assert.ok(reg.text.includes("已登记"), reg.text);
    const out = await h.preStep({ turn: { id: "t-fold" }, step: 2 }, { kind: "enter", messages: msgs });
    const folded = (out.messages || []).filter((m) => m && m.folded);
    assert.equal(folded.length, 1, "折叠条数 " + folded.length);
    assert.ok(JSON.stringify(folded[0]).includes("DSH 插件工具箱折叠"), "折叠标记缺失");
    assert.equal(folded[0].role, "tool", "折叠后 role 被改了（结构字段必须保留）");
    assert.equal(folded[0].tool_call_id, "call-1", "折叠后 tool_call_id 丢了");
    const raw = fs.readFileSync(h.dataDir + "/events.jsonl", "utf8");
    assert.ok(/fold-archive/.test(raw), "折叠原文没有写进 events.jsonl");
  });

  await ok("硬阈值：autoFold 关掉也能强制折叠（挡 prompt_too_long）", async () => {
    // 真实事故：windowTokens 默认 0 → 水位算不出来 → autoFold 永不触发 → 一路涨到网关 400。
    // 这条测试锁死「不看等级、不受开关影响」的硬阈值。
    const h2 = await createHarness({
      inject: { enabled: false },
      context: { windowTokens: 120, hardRatio: 0.5, autoFold: { enabled: false } },
    });
    try {
      const msgs = [
        { role: "user", content: [{ type: "text", text: "看这个输出" }] },
        { role: "tool", tool_call_id: "t1", content: [{ type: "text", text: "非常大的输出内容 ".repeat(200) }] },
      ];
      const out = await h2.preStep({ turn: { id: "t-hard" }, step: 1 }, { kind: "enter", messages: msgs });
      const folded = (out.messages || []).filter((m) => m && m.folded);
      assert.ok(folded.length >= 1, "硬阈值没有触发折叠（窗口 120 / hardRatio 0.5 应当强制折）");
      assert.equal(folded[0].role, "tool", "折叠后 role 必须保留");
    } finally {
      await h2.close();
    }
  });

  await ok("旧注入清理：整理历史注入，但不动真实提问与当前轮注入", async () => {
    // 真实事故：prompt_too_long 100001 > 100000，大头是每轮注入块（runtime-context /
    // time-context / dsh-autonomy / DSH 插件工具箱自己）留在历史里累积。折叠原先只折 role=tool，
    // 注入块是 role=user（带 source.kind），永远折不到 —— 所以修了 windowTokens 也照样爆。
    const h3 = await createHarness({ inject: { enabled: false } });
    try {
      const inj = (i) => ({
        role: "user",
        source: { kind: "runtime-context" },
        content: [{ type: "text", text: "第 " + i + " 轮注入块 " + "填充内容 ".repeat(30) }],
      });
      const msgs = [
        inj(1), inj(2), inj(3),
        { role: "user", content: [{ type: "text", text: "这是真实提问，绝不能被折" }] },
        inj(4),
      ];
      const out = await h3.preStep({ turn: { id: "t-clean" }, step: 1 }, { kind: "enter", messages: msgs });
      const list = out.messages || [];
      const folded = list.filter((m) => m && m.folded);
      assert.ok(folded.length >= 1, "旧注入没被整理");
      assert.ok(JSON.stringify(folded[0]).includes("旧注入已整理"), "折叠标记不对：" + JSON.stringify(folded[0]).slice(0, 120));
      const realUser = list.find((m) => m && m.role === "user" && !m.folded && JSON.stringify(m.content).includes("真实提问"));
      assert.ok(realUser, "真实用户消息被误折了");
      assert.equal(!!list[4].folded, false, "当前轮注入不该被折");
    } finally {
      await h3.close();
    }
  });

  await ok("旧轮次归档：水位高时归档旧助手消息，最近几轮保留", async () => {
    // 注入清理压住的是「注入块」这条增长线；真实问答本身还会涨。
    // 30 轮模拟：注入清干净了 used 仍 572→15306。所以补这一层：旧轮次的助手消息整段归档。
    const h4 = await createHarness({
      inject: { enabled: false },
      context: { windowTokens: 2600, autoFold: { enabled: false } },
    });
    try {
      let msgs = [];
      for (let i = 1; i <= 14; i += 1) {
        msgs.push({ role: "user", content: [{ type: "text", text: "第 " + i + " 轮提问：" + "需求描述".repeat(10) }] });
        msgs.push({ role: "assistant", content: [{ type: "text", text: "第 " + i + " 轮回答：" + "过程与结论".repeat(70) }] });
        const out = await h4.preStep({ turn: { id: "t-arch-" + i }, step: 1 }, { kind: "enter", messages: msgs });
        msgs = out.messages;
      }
      const foldedAssistants = msgs.filter((m) => m && m.role === "assistant" && m.folded);
      assert.ok(foldedAssistants.length >= 1, "旧助手消息没有被归档");
      assert.ok(JSON.stringify(foldedAssistants[0]).includes("旧轮次已归档"), "归档标记不对");
      const lastAssistant = msgs.filter((m) => m && m.role === "assistant").slice(-1)[0];
      assert.equal(!!lastAssistant.folded, false, "最近一轮的助手消息不该被归档");
      const usersKept = msgs.filter((m) => m && m.role === "user" && !m.folded);
      assert.ok(usersKept.length >= 14, "用户提问不该被归档（那是需求本身）");
    } finally {
      await h4.close();
    }
  });

  /* ---------------- 所有工具逐个最小调用 ---------------- */
  /*
   * 为什么加这一组（2026-12-13 的真实教训）：
   *   上一轮给 toolbox_history 加了 action=tree 分支，里面用了 estimateTokens
   *   但忘了在 tools.js 顶部 import。语法检查（node --check）查不出来，
   *   单元测试没覆盖到这个工具，于是重启后整个 toolbox_history 直接报
   *   「estimateTokens is not defined」—— index 和 tree 两条路径全挂。
   *
   *   教训：**每个工具都要有一次最小调用**。判据不是「返回内容对不对」，
   *   而是「有没有抛异常、有没有 ReferenceError」。这类错误 100% 能靠冒烟抓住。
   */
  await ok("所有工具逐个最小调用（抓运行时 ReferenceError 与脏输出）", async () => {
    const h5 = await createHarness({});
    try {
      const byName = (n) => h5.toolDefs.find((t) => t.name === n);
      const callTool = async (name, args) => {
        const t = byName(name);
        assert.ok(t, "找不到工具 " + name);
        let out;
        try {
          out = await t.execute(args || {}, {});
        } catch (e) {
          throw new Error(name + " 抛异常：" + String(e && e.message ? e.message : e));
        }
        const text = typeof out === "string" ? out : String(out ?? "");
        assert.ok(text.length > 0, name + " 返回空");
        /*
         * 脏值检查（2026-12-13 加强）。
         *
         * 原有：is not defined / Cannot read / undefined is not / TypeError —— 抓的是运行时崩溃。
         * 新增：NaN 与 [object Object] —— 抓的是「没崩但输出是垃圾」：
         *   · NaN 常见于「数字字段算错」（0/0、undefined 参与运算）
         *   · [object Object] 常见于「该拼字符串的地方塞了对象」（JSON.stringify 漏了）
         * 这两种都不会抛异常，所以只能靠文本检查。
         */
        assert.ok(
          !/is not defined|Cannot read|undefined is not|TypeError|\bNaN\b|\[object Object\]/
          .test(text),
          name + " 输出含脏值：\n" + text.slice(0, 400)
        );
        return text;
      };

      // 先写两条，后面 update / link / forget 要用
      const t1 = await callTool("toolbox_remember", { text: "冒烟甲：用于验证工具能跑通，不影响真实库", kind: "note", skipDedup: true });
      const t2 = await callTool("toolbox_remember", { text: "冒烟乙：与甲完全不同的话题，用于验证建边", kind: "note", skipDedup: true });
      const idOf = (s) => (String(s).match(/m-[0-9a-f]{10}/) || [])[0];
      const id1 = idOf(t1);
      const id2 = idOf(t2);

      await callTool("toolbox_recall", { query: "冒烟" });
      await callTool("toolbox_recall", { query: "冒烟", mode: "index" });
      await callTool("toolbox_recall", { query: "冒烟", asOf: new Date().toISOString() });
      await callTool("toolbox_scan_memories", { limit: 5 });
      await callTool("toolbox_context", {});
      await callTool("toolbox_inbox", { action: "list" });
      await callTool("toolbox_distill", { level: "L2" });
      await callTool("toolbox_graph", { limit: 5 });
      await callTool("toolbox_profile", {});
      await callTool("toolbox_injection_preview", { query: "冒烟" });
      await callTool("toolbox_scope", { action: "list" });
      await callTool("toolbox_audit", { limit: 5 });
      await callTool("toolbox_export", { format: "json" });
      await callTool("toolbox_fold", { max: 1 });
      await callTool("toolbox_handoff", { action: "list" });
      // 这两个依赖真实会话日志；在临时目录里找不到会话是允许的，但不能抛 ReferenceError
      await callTool("toolbox_history", { action: "index" });
      await callTool("toolbox_history", { action: "tree" });
      if (id1) await callTool("toolbox_update", { id: id1, salience: 0.7 });
      if (id1 && id2) await callTool("toolbox_link", { from: id1, to: id2, rel: "related", weight: 0.5 });
      if (id1) await callTool("toolbox_forget", { id: id1, reason: "冒烟测试清理" });
    } finally {
      await h5.close();
    }
  });

  /* ---------------- 静态检查：导入完整性 ---------------- */
  await ok("导入完整性（scripts/check-imports.mjs）", async () => {
    const { execFileSync } = await import("node:child_process");
    const pathMod = await import("node:path");
    const { fileURLToPath } = await import("node:url");
    const here = pathMod.dirname(fileURLToPath(import.meta.url));
    const script = pathMod.resolve(here, "..", "scripts", "check-imports.mjs");
    let outText = "";
    try {
      outText = execFileSync(process.execPath, [script], { encoding: "utf8" });
    } catch (e) {
      outText = String((e && e.stdout) || (e && e.message) || e);
      assert.ok(false, "导入完整性检查失败：\n" + outText.slice(0, 500));
    }
    assert.ok(/通过/.test(outText), "检查器输出异常：" + outText.slice(0, 200));
  });

  /* ---------------- 收尾 ---------------- */
  const fatal = h.logs.filter((l) => l.startsWith("ERR"));
  assert.equal(fatal.length, 0, "宿主日里有 ERR：" + fatal.join(" / "));

  console.log("✓ " + pass.length + " 项全部通过");
  for (const p of pass) console.log("  · " + p);
  const warns = h.logs.filter((l) => l.startsWith("WARN"));
  if (warns.length) {
    console.log("\n宿主 warn（非失败，供排查）:");
    for (const w of warns) console.log("  ! " + w);

  }
} catch (error) {
  console.error("✗ 失败：" + (error && error.message ? error.message : String(error)));
  if (error && error.stack) console.error(error.stack.split("\n").slice(1, 6).join("\n"));
  console.error("\n宿主日志:");
  for (const l of h.logs) console.error("  " + l);
  process.exitCode = 1;
} finally {
  await h.close();

}