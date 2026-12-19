/*
 * 省 Token 子插件用例（2026-12-18，v1.76.0 首版）。
 *
 * 测的是「判据」不是「实现细节」：
 *   ① 分类确定性（JSON / diff / test / log / file / text）；
 *   ② 压缩保留关键行（错误/堆栈/失败用例）—— 这是「不降智」的硬约束；
 *   ③ 压缩不省时不返回假结果（ok:false）；
 *   ④ 可逆：archiveId 能回读原文；
 *   ⑤ 分账与建议只读（不改配置、不改行为）；
 *   ⑥ 子插件独立：模块注册 + 配置子树 + 开关。
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  classifyToolOutput, compressToolOutput, readFoldArchive, buildTokenReport, suggestionsFor, createLoopWatch, extractEntities, verifyEntities, ttlAdvice, cacheOrderAdvice, compactionAdvice, compressRequestMessages, summarizeTokenSaverEvents, TS_MARK, DEEP_MARK, ARCHIVE_KIND,
} from "../lib/core/token-saver.js";

const SAMPLE_TEST = [
  "$ node --test",
  "",
  "✔ 解析参数 (1.2ms)",
  "✔ 读配置 (0.4ms)",
  "✖ 校验边界 (3.1ms)",
  "  AssertionError [ERR_ASSERTION]: expected 2 to equal 3",
  "      at TestContext.<anonymous> (test/foo.test.mjs:42:10)",
  "      at process.processTicksAndRejections (node:internal/process/task_queues:95:5)",
  "",
  "ℹ tests 12",
  "ℹ pass 11",
  "ℹ fail 1",
  "",
].join("\n") + Array.from({ length: 60 }, (_, i) => "  · 重复日志行").join("\n");

test("分类：JSON / diff / test / log / text", () => {
  assert.equal(classifyToolOutput('{"a":1}').type, "json");
  assert.equal(classifyToolOutput("diff --git a/x b/x\n@@ -1,1 +1,1 @@\n-a\n+b").type, "diff");
  assert.equal(classifyToolOutput(SAMPLE_TEST).type, "test");
  assert.equal(classifyToolOutput("2026-12-18T10:00:00 INFO started\n2026-12-18T10:00:01 ERROR boom").type, "log");
  assert.equal(classifyToolOutput("hello world").type, "text");
});

test("压缩：测试输出保留失败用例与堆栈，去掉重复行，确实省", () => {
  const r = compressToolOutput(SAMPLE_TEST, { minChars: 100 });
  assert.equal(r.ok, true, "应该能省：" + r.reason);
  assert.ok(r.savedChars > 0);
  assert.ok(r.text.includes("AssertionError"), "必须保留错误行");
  assert.ok(r.text.includes("test/foo.test.mjs:42:10"), "必须保留堆栈");
  assert.ok(r.text.includes("ℹ fail 1"), "必须保留失败汇总");
  assert.ok(r.text.startsWith(TS_MARK), "应带压缩标记");
  assert.ok(r.keptKey >= 3, "关键行计数应 ≥3，实际 " + r.keptKey);
});

test("压缩：JSON 不动（保住可解析性）", () => {
  const big = JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => ({ i, s: "x".repeat(20) })) }, null, 2);
  const r = compressToolOutput(big, { minChars: 100 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "json-untouched");
  assert.equal(r.text, big);
  assert.doesNotThrow(() => JSON.parse(r.text));
});

test("压缩：太小或省不了就返回原文（ok:false）", () => {
  const small = "hello\nworld";
  const r = compressToolOutput(small, { minChars: 800 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "too-small");
  assert.equal(r.text, small);
  const noGain = compressToolOutput("a\nb\nc\n", { minChars: 1, maxLineChars: 999 });
  assert.equal(noGain.ok, false);
  assert.equal(noGain.text, "a\nb\nc\n");
});

test("压缩：diff 保留 hunk 与变更行", () => {
  const diff = ["diff --git a/x.js b/x.js", "index 111..222 100644", "--- a/x.js", "+++ b/x.js", "@@ -1,3 +1,3 @@", " context", "-old line", "+new line", " context2"].join("\n") + "\n" + Array.from({ length: 50 }, () => " ctx filler").join("\n");
  const r = compressToolOutput(diff, { minChars: 100 });
  assert.equal(r.ok, true, r.reason);
  assert.ok(r.text.includes("-old line") && r.text.includes("+new line"), "必须保留变更行");
  assert.ok(r.text.includes("@@ -1,3 +1,3 @@"), "必须保留 hunk 头");
});

test("可逆：archiveId 能回读原文", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-"));
  const row = { at: new Date().toISOString(), kind: ARCHIVE_KIND, role: "tool", chars: 5, archiveId: "abc123", text: "原文内容" };
  fs.writeFileSync(path.join(dir, "events.jsonl"), JSON.stringify(row) + "\n", "utf8");
  const hit = readFoldArchive(dir, "abc123");
  assert.equal(hit.ok, true);
  assert.equal(hit.text, "原文内容");
  const miss = readFoldArchive(dir, "nope");
  assert.equal(miss.ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("建议：只读、按 owner 给、基于配置事实", () => {
  const mem = suggestionsFor("memory", { config: { inject: { maxChars: 4000, maxItems: 12 } } });
  assert.ok(mem.length >= 1, "memory 应有建议");
  assert.ok(mem.every((s) => s.owner === "memory"));
  const quiet = suggestionsFor("memory", { config: { inject: { maxChars: 1800, maxItems: 6 } } });
  assert.equal(quiet.length, 0, "配置正常时不该乱提建议：" + JSON.stringify(quiet));
  const armor = suggestionsFor("armor", { config: { armor: { level: 2 } } });
  assert.ok(armor.some((s) => s.id === "armor.level"));
  assert.equal(suggestionsFor("armor", { config: { armor: { level: 1 } } }).length, 0);
});

test("报告：按 owner 分账累加审计 saving", () => {
  const auditRows = [
    { action: "fold", detail: { saving: 300 } },
    { action: "fold", detail: { saving: 200 } },
    { action: "cleanup-injections", detail: { saving: 120 } },
    { action: "archive-turns", detail: { saving: 80 } },
  ];
  const rep = buildTokenReport({ config: { tokenSaver: { enabled: true, compressRequest: true } }, auditRows, contextCache: { budget: { used: 1000, windowTokens: 100000, level: "ok" } }, memoryCount: 5 });
  assert.equal(rep.ok, true);
  assert.equal(rep.totals.foldSaving, 500);
  assert.equal(rep.totals.cleanupSaving, 120);
  assert.equal(rep.totals.archiveSaving, 80);
  assert.equal(rep.totals.saving, 700);
  const ctx = rep.byOwner.find((o) => o.owner === "contextObserve");
  assert.equal(ctx.saving, 580);
  assert.ok(Array.isArray(rep.suggestions), "suggestions 必须是数组");
  /* 配置全正常时不该硬凑建议（只读建议不是骚扰）。 */
  assert.equal(rep.suggestions.length, 0, "配置全正常时应无建议：" + JSON.stringify(rep.suggestions));
  const noisy = buildTokenReport({ config: { inject: { maxChars: 4000 }, armor: { level: 2 } }, auditRows: [] });
  assert.ok(noisy.suggestions.length >= 2, "配置偏大时应给建议");
});

test("能力注册表：含 tokenSaver 模块", async () => {
  const { MODULES } = await import("../lib/core/capabilities.js");
  const m = MODULES.find((x) => x.id === "tokenSaver");
  assert.ok(m, "MODULES 应含 tokenSaver");
  assert.equal(m.requires.length, 0, "省 token 不应依赖宿主能力（纯本地计算）");
});

test("配置：tokenSaver 子树 + modules.tokenSaver + normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.ok(DEFAULT_CONFIG.tokenSaver, "DEFAULT_CONFIG 应有 tokenSaver");
  assert.equal(typeof DEFAULT_CONFIG.tokenSaver.enabled, "boolean");
  assert.equal(DEFAULT_CONFIG.modules.tokenSaver, true, "模块默认开");
  const n = normalizeConfig({ tokenSaver: { enabled: true, minChars: 1200, maxLineChars: 600 } });
  assert.equal(n.tokenSaver.enabled, true);
  assert.equal(n.tokenSaver.minChars, 1200);
  assert.equal(n.tokenSaver.maxLineChars, 600);
  assert.equal(n.tokenSaver.log, true, "未给的键应回落到默认");
  assert.equal(n.modules.tokenSaver, true);
});

/* ===== 独立性：关掉本子插件不影响别人，关掉别人也不影响本子插件（2026-12-18） ===== */
test("独立：关掉 tokenSaver → 工具与路由消失，其它照常", async () => {
  const { createHarness } = await import("./harness.mjs");
  const { HTTP_PREFIX } = await import("../lib/core/config.js");
  const h = await createHarness({ modules: { tokenSaver: false } });
  try {
    const names = h.toolDefs.map((d) => d.name);
    assert.ok(!names.includes("toolbox_token_report"), "关掉后工具必须消失");
    assert.ok(names.includes("toolbox_context"), "其它子插件的工具不受影响");
    assert.ok(!h.routes.has(HTTP_PREFIX + "/token-saver"), "关掉后数据面路由必须 404（不存在）");
    const res = await h.call(HTTP_PREFIX + "/token-saver");
    assert.equal(res.status, 404, "关掉后请求应 404，实际 " + res.status);
  } finally { await h.close(); }
});

test("独立：关掉 memory → tokenSaver 的工具与路由仍在", async () => {
  const { createHarness } = await import("./harness.mjs");
  const { HTTP_PREFIX } = await import("../lib/core/config.js");
  const h = await createHarness({ modules: { memory: false } });
  try {
    const names = h.toolDefs.map((d) => d.name);
    assert.ok(names.includes("toolbox_token_report"), "关 memory 不该牵连 tokenSaver");
    assert.ok(h.routes.has(HTTP_PREFIX + "/token-saver"), "tokenSaver 路由应仍在");
    const res = await h.call(HTTP_PREFIX + "/token-saver");
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.ok(res.json.totals && typeof res.json.totals.saving === "number");
  } finally { await h.close(); }
});

test("只读：buildTokenReport 不修改传入的 config（建议不是改配置）", () => {
  const cfg = { inject: { maxChars: 4000, maxItems: 12, alwaysProfile: true }, armor: { level: 3 }, zhThinking: { remindEveryTurn: true }, context: { autoFold: { enabled: false } }, tokenSaver: { enabled: true } };
  const before = JSON.stringify(cfg);
  const rep = buildTokenReport({ config: cfg, auditRows: [], memoryCount: 3 });
  assert.equal(JSON.stringify(cfg), before, "config 不得被报告修改");
  assert.ok(rep.suggestions.length >= 4, "这些偏大的配置应给出建议：" + rep.suggestions.length);
});

/* ===== 接入：折叠摘要用类型感知压缩（step.js + foldMessages） ===== */
test("接入：step.js 折叠时用 compressToolOutput，且带模块开关守卫", () => {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(/import \{ compressToolOutput \}/.test(src), "step.js 应导入 compressToolOutput");
  const i = src.indexOf("compressToolOutput(original");
  assert.ok(i > 0, "step.js 应调用 compressToolOutput(original, ...)");
  const seg = src.slice(Math.max(0, i - 500), i + 300);
  assert.ok(/on\("tokenSaver"\)/.test(seg), "调用处应有 on(\"tokenSaver\") 守卫");
  assert.ok(/pick\.summary\s*=/.test(seg), "应把压缩结果写进 pick.summary");
});

test("接入：foldMessages 优先用 target.summary", async () => {
  const { foldMessages } = await import("../lib/core/policy.js");
  const msgs = [{ role: "tool", content: [{ type: "text", text: "原始输出" }] }];
  const res = foldMessages(msgs, [{ index: 0, archiveId: "a1", summary: "[[NXTS 压缩 test]] 摘要正文" }], { keepChars: 40 });
  const out = res.messages[0].content[0].text;
  assert.ok(out.includes("摘要正文"), "应使用 target.summary：" + out.slice(0, 200));
});

/* ===== 真实 usage + 缓存命中率（2026-12-18 文献结论 P0：没有 usage 面板就不算省） ===== */
test("报告：真实 usage 与缓存命中率（无 usage 时为 null，不编造）", () => {
  const none = buildTokenReport({ config: {}, auditRows: [] });
  assert.equal(none.usage, null, "没有 usage 时应为 null");
  const rep = buildTokenReport({ config: {}, auditRows: [], usage: { totalTokens: 42000, inputTokens: 40000, outputTokens: 2000, cacheReadTokens: 30000, time: "2026-12-18T12:00:00Z" } });
  assert.ok(rep.usage, "应带 usage");
  assert.equal(rep.usage.totalTokens, 42000);
  assert.equal(rep.usage.cacheReadTokens, 30000);
  assert.equal(rep.usage.cacheHitRatio, 0.75, "命中率 = 30000/40000");
  const noInput = buildTokenReport({ config: {}, auditRows: [], usage: { totalTokens: 100, inputTokens: 0, cacheReadTokens: 0 } });
  assert.equal(noInput.usage.cacheHitRatio, null, "输入为 0 时命中率应为 null，不除零");
});

test("接入：/state 报告带 usage（tokenSaverReport 传给 buildTokenReport）", () => {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(/buildTokenReport\(\{[^}]*usage: lastUsage/.test(src), "index.js 应把 lastUsage 传进报告");
});

/* ===== 关键行永不截断（实体白名单：报错码/位置/断言值不能丢） ===== */
test("压缩：超长关键行完整保留（不被 maxLineChars 截断）", () => {
  const longErr = "AssertionError [ERR_ASSERTION]: expected value 123456 to equal 654321 at /app/src/very/long/path/module.js:987:654 —— " + "x".repeat(600);
  const text = ["$ node --test", longErr, "    at TestContext.<anonymous> (test/long.test.mjs:42:10)", ...Array.from({ length: 80 }, (_, i) => "  · filler line " + i)].join("\n");
  const r = compressToolOutput(text, { minChars: 100, maxLineChars: 200 });
  assert.equal(r.ok, true, "应能压：" + r.reason);
  assert.ok(r.text.includes(longErr), "超长错误行必须完整保留（含行尾断言值）");
  assert.ok(r.text.includes("test/long.test.mjs:42:10"), "堆栈必须保留");
});

/* ===== 失败循环检测（v1.77.0，TokenEconomizer 第三机制；只观测不改注入） ===== */
test("循环检测：同工具同入参连续 N 次 → 只在达到阈值那一次计 loop", () => {
  const w = createLoopWatch({ windowSize: 20, repeatThreshold: 3 });
  assert.equal(w.note({ tool: "toolbox_context", key: "abc", failed: false }), null, "第 1 次不算循环");
  assert.equal(w.note({ tool: "toolbox_context", key: "abc", failed: false }), null, "第 2 次不算循环");
  const hit = w.note({ tool: "toolbox_context", key: "abc", failed: false });
  assert.ok(hit, "第 3 次应判为 sameCall 循环");
  assert.equal(hit.kind, "sameCall");
  assert.equal(hit.count, 3);
  assert.equal(w.note({ tool: "toolbox_context", key: "abc", failed: false }), null, "第 4 次不应再计一次（避免统计虚高）");
  const s = w.snapshot();
  assert.equal(s.loops, 1, "loops 应恰好 1");
  assert.equal(s.byKind.sameCall, 1);
});

test("循环检测：同工具连续失败 N 次 → sameFailure", () => {
  const w = createLoopWatch({ repeatThreshold: 3 });
  w.note({ tool: "toolbox_recall", key: "q1", failed: true });
  w.note({ tool: "toolbox_recall", key: "q2", failed: true });
  const hit = w.note({ tool: "toolbox_recall", key: "q3", failed: true });
  assert.ok(hit, "连续 3 次失败应判循环");
  assert.equal(hit.kind, "sameFailure");
  assert.equal(hit.count, 3);
  assert.equal(w.snapshot().byKind.sameFailure, 1);
});

test("循环检测：不同工具/不同入参不混计；成功会打断失败链", () => {
  const w = createLoopWatch({ repeatThreshold: 3 });
  w.note({ tool: "a", key: "1", failed: true });
  w.note({ tool: "b", key: "1", failed: true });
  w.note({ tool: "a", key: "1", failed: true });
  assert.equal(w.note({ tool: "a", key: "2", failed: false }), null, "不同入参不算 sameCall");
  assert.equal(w.snapshot().loops, 0, "交错工具不该误报循环");
  /* 失败链：同工具连续 failed，但每次入参不同（否则会先命中 sameCall 判据）。 */
  const w2 = createLoopWatch({ repeatThreshold: 3 });
  w2.note({ tool: "x", key: "k1", failed: true });
  w2.note({ tool: "x", key: "k2", failed: true });
  w2.note({ tool: "x", key: "k3", failed: false });
  assert.equal(w2.snapshot().loops, 0, "中间成功一次应打断失败链");
});

test("配置：loopWatch / loopRepeat / loopWindow 存在且 normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.equal(typeof DEFAULT_CONFIG.tokenSaver.loopWatch, "boolean");
  assert.equal(DEFAULT_CONFIG.tokenSaver.loopRepeat, 3);
  assert.equal(DEFAULT_CONFIG.tokenSaver.loopWindow, 20);
  const n = normalizeConfig({ tokenSaver: { loopWatch: false, loopRepeat: 5, loopWindow: 40 } });
  assert.equal(n.tokenSaver.loopWatch, false);
  assert.equal(n.tokenSaver.loopRepeat, 5);
  assert.equal(n.tokenSaver.loopWindow, 40);
});

test("接入：tools/result 回调接 loopWatch，且带 on(tokenSaver) 守卫", () => {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(/createLoopWatch/.test(src), "index.js 应导入/创建 loopWatch");
  assert.ok(/loopWatch\.note\(/.test(src), "index.js 应调 loopWatch.note");
  const i = src.indexOf("loopWatch.note(");
  const seg = src.slice(Math.max(0, i - 600), i + 300);
  assert.ok(/on\("tokenSaver"\)/.test(seg), "调用处应有 on(\"tokenSaver\") 守卫");
});

/* ===== 集成：tools/result 事件真的驱动循环检测并写证据链 ===== */
test("集成：同工具同入参 3 次 → 证据链出现 loop 行，报告 loops=1", async () => {
  const { createHarness } = await import("./harness.mjs");
  const { HTTP_PREFIX } = await import("../lib/core/config.js");
  const h = await createHarness({});
  try {
    const hook = h.handlers.get("tools/result");
    assert.ok(typeof hook === "function", "应挂上 tools/result 钩子");
    const execution = { name: "toolbox_context", args: { detail: "summary" } };
    hook(execution, { ok: true });
    hook(execution, { ok: true });
    hook(execution, { ok: true });
    const file = path.join(h.dataDir, "token-saver-events.jsonl");
    assert.ok(fs.existsSync(file), "应写出 token-saver-events.jsonl");
    const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const loop = rows.find((r) => r.kind === "loop");
    assert.ok(loop, "应有 kind=loop 的行：" + JSON.stringify(rows).slice(0, 300));
    assert.equal(loop.loop, "sameCall");
    assert.equal(loop.tool, "toolbox_context");
    assert.equal(loop.count, 3);
    const res = await h.call(HTTP_PREFIX + "/token-saver");
    assert.equal(res.status, 200);
    assert.equal(res.json.loops.byKind.sameCall, 1, "报告应带 loops.byKind.sameCall=1");
    assert.equal(res.json.loops.lastLoop.tool, "toolbox_context");
  } finally { await h.close(); }
});

test("独立：关掉 tokenSaver → 循环检测不写证据链", async () => {
  const { createHarness } = await import("./harness.mjs");
  const h = await createHarness({ modules: { tokenSaver: false } });
  try {
    const hook = h.handlers.get("tools/result");
    assert.ok(typeof hook === "function");
    const execution = { name: "toolbox_context", args: { detail: "summary" } };
    hook(execution, { ok: true }); hook(execution, { ok: true }); hook(execution, { ok: true });
    assert.ok(!fs.existsSync(path.join(h.dataDir, "token-saver-events.jsonl")), "关掉后不该写证据链");
  } finally { await h.close(); }
});

/* ===== 压缩比上限护栏（v1.77.1；文献：默认安全区 2–5x，10x 仅作上限实验） ===== */
test("压缩比上限：maxRatio 生效（超限就少丢行，比率不超上限）", () => {
  const log = Array.from({ length: 400 }, (_, i) => (i % 53 === 0 ? "ERROR upstream timeout retry " + i : "INFO heartbeat ok seq=" + i)).join("\n");
  const loose = compressToolOutput(log, { minChars: 400, maxLineChars: 300, maxRatio: 0 });
  assert.equal(loose.ok, true, "不限比率时应能压：" + loose.reason);
  const looseRatio = loose.original / loose.compressed;
  assert.ok(looseRatio > 3, "不限比率时应压得很狠（比率 >3），实际 " + looseRatio.toFixed(1));
  const capped = compressToolOutput(log, { minChars: 400, maxLineChars: 300, maxRatio: 3 });
  assert.equal(capped.ok, true, "有上限时仍应能压：" + capped.reason);
  const capRatio = capped.original / capped.compressed;
  assert.ok(capRatio <= 3.05, "比率不应超过上限 3（实际 " + capRatio.toFixed(2) + "）");
  assert.ok(capped.text.includes("ERROR upstream timeout"), "关键行仍要保留");
  assert.ok(capped.compressed > loose.compressed, "有上限时应比不限时留更多");
});

test("压缩比上限：默认 maxRatio=10，极端小文本不会被压没", () => {
  const log = Array.from({ length: 600 }, (_, i) => (i % 97 === 0 ? "ERROR boom " + i : "INFO line " + i)).join("\n");
  const r = compressToolOutput(log, { minChars: 400, maxLineChars: 300 });
  assert.equal(r.ok, true, r.reason);
  const ratio = r.original / r.compressed;
  assert.ok(ratio <= 10.05, "默认上限 10，实际 " + ratio.toFixed(2));
  assert.ok(r.text.includes("ERROR boom"), "关键行必须保留");
});

test("配置：tokenSaver.maxRatio 存在且 normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.equal(DEFAULT_CONFIG.tokenSaver.maxRatio, 10);
  const n = normalizeConfig({ tokenSaver: { maxRatio: 5 } });
  assert.equal(n.tokenSaver.maxRatio, 5);
  assert.equal(normalizeConfig({ tokenSaver: { maxRatio: 0 } }).tokenSaver.maxRatio, 0, "0 = 不限");
});

/* ===== 实体白名单（文献安全策略第 2 条：压缩不得删数值/ID/路径/报错/命令/断言/日期） ===== */
test("extractEntities：抽出路径 / 行号 / 错误码 / 日期 / UUID / 命令", () => {
  const s = [
    "2026-12-18T12:00:00 ERROR upstream timeout",
    "    at fetchState (/app/src/lib/routes.js:123:45)",
    "AssertionError [ERR_ASSERTION]: expected 2 to equal 3",
    "config from C:\\\\app\\\\config.yaml uuid=550e8400-e29b-41d4-a716-446655440000",
    "$ npm test -- --filter=foo",
  ].join("\n");
  const e = extractEntities(s);
  assert.ok(e.includes("2026-12-18T12:00:00"), "应抽日期：" + JSON.stringify(e));
  assert.ok(e.includes("/app/src/lib/routes.js:123:45"), "应抽路径行号");
  assert.ok(e.includes("ERR_ASSERTION"), "应抽错误码");
  assert.ok(e.includes("550e8400-e29b-41d4-a716-446655440000"), "应抽 UUID");
  assert.ok(e.includes("npm test"), "应抽命令");
});

test("verifyEntities：原文实体全部保留 → ok=true，missing 为空", () => {
  const src = "2026-12-18T12:00:00 ERROR boom at /app/x.js:9:2\n" + Array.from({ length: 100 }, (_, i) => "INFO filler " + i).join("\n");
  const r = compressToolOutput(src, { minChars: 200, maxLineChars: 300 });
  assert.equal(r.ok, true, r.reason);
  const v = verifyEntities(src, r.text);
  assert.equal(v.ok, true, "实体应全保留：" + JSON.stringify(v.missing));
  assert.equal(v.missing.length, 0);
  assert.ok(v.total > 0 && v.kept === v.total);
  assert.ok(r.verify, "压缩结果应带 verify 字段");
  assert.equal(r.verify.ok, true);
});

test("实体白名单：含路径/日期的非 ERROR 行也被保留（压缩后仍能回读配置来源）", () => {
  const entityLine = "INFO config loaded from /etc/app/config.yaml at 2026-12-18T08:30:00Z";
  const src = ["$ node server", entityLine, ...Array.from({ length: 120 }, (_, i) => "INFO heartbeat seq=" + i)].join("\n");
  const r = compressToolOutput(src, { minChars: 200, maxLineChars: 300 });
  assert.equal(r.ok, true, r.reason);
  assert.ok(r.text.includes("/etc/app/config.yaml"), "配置路径必须保留");
  assert.ok(r.text.includes("2026-12-18T08:30:00Z"), "日期必须保留");
  const v = verifyEntities(src, r.text);
  assert.equal(v.ok, true, "实体应全保留：" + JSON.stringify(v.missing));
});

test("entityGuard=false 时允许实体随行丢弃（显式实验开关）", () => {
  const entityLine = "INFO config from /etc/app/config.yaml at 2026-12-18T08:30:00Z";
  /* 实体行放中间（不在 keepHead=3 / keepTail=8 内），关掉白名单后可被丢。 */
  const src = [...Array.from({ length: 20 }, (_, i) => "INFO head " + i), entityLine, ...Array.from({ length: 120 }, (_, i) => "INFO filler " + i)].join("\n");
  const r = compressToolOutput(src, { minChars: 200, maxLineChars: 300, entityGuard: false });
  assert.equal(r.ok, true, r.reason);
  assert.ok(!r.text.includes("/etc/app/config.yaml"), "关掉白名单后该行可被丢");
});

test("配置：tokenSaver.entityGuard 存在且 normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.equal(DEFAULT_CONFIG.tokenSaver.entityGuard, true);
  assert.equal(normalizeConfig({ tokenSaver: { entityGuard: false } }).tokenSaver.entityGuard, false);
});

test("接入：step.js 折叠传 entityGuard", () => {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(/entityGuard: config\?\.tokenSaver\?\.entityGuard/.test(src), "step.js 应传 entityGuard");
});

/* ===== 分账诚实性：压缩生效时 saving 用实际压缩量，审计归 tokenSaver ===== */
test("step.js：压缩生效时更新 pick.saving 为 cr.savedTokens（不用 planFold 估算）", () => {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  const i = src.indexOf("if (cr.ok)");
  assert.ok(i > 0, "应找到压缩成功分支");
  const seg = src.slice(i, i + 420);
  assert.ok(/pick\.saving\s*=/.test(seg) && /cr\.savedTokens/.test(seg), "压缩后应把 saving 更新为实际省下的 token：" + seg.slice(0, 240));
});

test("step.js：审计 detail 记 by=tokenSaver（压缩生效时）", () => {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(/by:\s*[\"']?tokenSaver/.test(src) || /foldBy\s*=\s*[^;]*tokenSaver/.test(src), "审计应能按 tokenSaver 归账");
});

/* ===== P2 分账告警：top-N token 大户 + 可配置阈值告警（文献 P2：对标 Claude Code /usage Share 行） ===== */
test("topConsumers：按 saving 排序出 top-3，给出可执行建议", () => {
  const auditRows = [
    { action: "fold", detail: { saving: 300, by: "tokenSaver" } },
    { action: "fold", detail: { saving: 200, by: "auto" } },
    { action: "cleanup-injections", detail: { saving: 120 } },
  ];
  const rep = buildTokenReport({ config: { tokenSaver: { enabled: true } }, auditRows, memoryCount: 5 });
  assert.ok(Array.isArray(rep.topConsumers), "应有 topConsumers");
  assert.ok(rep.topConsumers.length <= 3 && rep.topConsumers.length > 0);
  assert.equal(rep.topConsumers[0].saving, 300, "首位应是省最多的");
  assert.ok(rep.topConsumers[0].advice, "每个大户应有可执行建议");
});

test("alerts：saving 超阈值才告警，阈值可配置（默认 1000）", () => {
  const rows = [{ action: "fold", detail: { saving: 1500, by: "tokenSaver" } }];
  const rep = buildTokenReport({ config: { tokenSaver: { enabled: true } }, auditRows: rows });
  assert.ok(Array.isArray(rep.alerts), "应有 alerts");
  assert.ok(rep.alerts.length >= 1, "1500 > 默认 1000 应告警");
  assert.ok(rep.alerts[0].owner === "tokenSaver");
  const quiet = buildTokenReport({ config: { tokenSaver: { enabled: true, alertThreshold: 5000 } }, auditRows: rows });
  assert.equal(quiet.alerts.length, 0, "阈值 5000 时 1500 不该告警");
});

test("alerts：top 大户若其 owner 关闭也给「未启用」提示（可执行）", () => {
  const cfg = { tokenSaver: { enabled: false }, modules: { tokenSaver: false } };
  const rows = [{ action: "fold", detail: { saving: 300, by: "tokenSaver" } }];
  const rep = buildTokenReport({ config: cfg, auditRows: rows, tokenSaverModuleOn: false });
  const a = rep.alerts.find((x) => x.owner === "tokenSaver");
  assert.ok(a && /未启用|关闭|disabled/i.test(a.advice), "应提示该子插件未启用：" + JSON.stringify(a));
});

test("配置：tokenSaver.alertThreshold 存在且 normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.equal(DEFAULT_CONFIG.tokenSaver.alertThreshold, 1000);
  assert.equal(normalizeConfig({ tokenSaver: { alertThreshold: 500 } }).tokenSaver.alertThreshold, 500);
});

/* ===== TTL/成本感知（文献 P2：5min 写 1.25x / 1h 写 2x / 读 0.1x；只读建议不改请求） ===== */
test("ttlAdvice：短停顿（<1h）推荐默认 5min，不推荐 1h", () => {
  const r = ttlAdvice({ inputTokens: 40000, cacheReadTokens: 30000, idleHours: 0.02, provider: "anthropic" });
  assert.equal(r.shortTtlMinutes, 5);
  assert.equal(r.longTtlHours, 1);
  assert.equal(r.recommend, "short", "短停顿应推荐 5min TTL：" + JSON.stringify(r));
  assert.ok(/0\.1/.test(r.reason) || /读/.test(r.reason), "应说明读 0.1x 的依据");
});

test("ttlAdvice：长停顿（>=1h）推荐 1h TTL（避免 5min 反复重写）", () => {
  const r = ttlAdvice({ inputTokens: 40000, cacheReadTokens: 30000, idleHours: 0.5, provider: "anthropic" });
  assert.equal(r.recommend, "long", "长停顿应推荐 1h TTL：" + JSON.stringify(r));
  assert.ok(r.netCost.long < r.netCost.short, "1h 净成本应低于 5min：" + JSON.stringify(r.netCost));
});

test("ttlAdvice：净成本模型随命中率变化（命中高更省钱）", () => {
  const low = ttlAdvice({ inputTokens: 100000, cacheReadTokens: 1000, idleHours: 0.02 });
  const high = ttlAdvice({ inputTokens: 100000, cacheReadTokens: 90000, idleHours: 0.02 });
  assert.ok(high.netCost.short < low.netCost.short, "高命中率净成本应更低");
  assert.ok(high.cacheHitRatio > low.cacheHitRatio);
});

test("ttlAdvice：无 usage 时返回 null（不编造），且 OpenAI 默认 30min", () => {
  assert.equal(ttlAdvice({}), null, "无 inputTokens 应返回 null");
  const oa = ttlAdvice({ inputTokens: 40000, cacheReadTokens: 30000, idleHours: 0.2, provider: "openai" });
  assert.equal(oa.shortTtlMinutes, 30, "OpenAI 默认 30min");
  assert.equal(oa.recommend, "short");
});

/* ===== 报告接入：usage 带 time + idleHours 时在报告里出 ttl 建议 ===== */
test("报告：带 usage + idleHours 时出 ttl 字段", () => {
  const rep = buildTokenReport({
    config: { tokenSaver: { enabled: true } }, auditRows: [],
    usage: { inputTokens: 40000, cacheReadTokens: 30000, totalTokens: 42000, time: "2026-12-18T12:00:00Z" },
    idleHours: 0.5,
  });
  assert.ok(rep.ttl, "报告应带 ttl 建议：" + JSON.stringify(rep.ttl));
  assert.ok(["short", "long"].includes(rep.ttl.recommend));
  assert.ok(rep.ttl.reason);
  assert.ok(rep.ttl.note.includes("不改请求"), "必须声明只读不干预");
});

test("报告：无 usage 时 ttl=null（不编造）", () => {
  const rep = buildTokenReport({ config: {}, auditRows: [] });
  assert.equal(rep.ttl, null);
});

/* ===== 缓存友好排序建议（文献 P0 最后一项：稳定前缀在前、动态在后；只读不改请求） ===== */
test("cacheOrderAdvice：稳定内容在前、动态在后，含失效层级与断点约束", () => {
  const a = cacheOrderAdvice({});
  assert.ok(a.stableFirst.length > 0 && a.dynamicLast.length > 0);
  assert.ok(a.stableFirst[0].includes("tools"), "tools 定义应排在稳定首位：" + a.stableFirst[0]);
  assert.ok(a.dynamicLast.some((x) => /recall|工具/.test(x)), "动态 recall/工具输出应排后面");
  assert.ok(/tools.*system.*messages/.test(a.invalidation), "应说明 tools→system→messages 失效层级");
  assert.ok(/4/.test(a.breakpoints), "应说明断点上限 4");
  assert.ok(a.note.includes("不改") || a.note.includes("宿主"), "必须声明只读不改写请求");
});

test("cacheOrderAdvice：给出可落地检查项（保持 tools 顺序/schema 不变）", () => {
  const a = cacheOrderAdvice({});
  assert.ok(Array.isArray(a.checks) && a.checks.length >= 3);
  assert.ok(a.checks.some((c) => /schema|顺序/.test(c)), "应含 tools 顺序/schema 检查：" + JSON.stringify(a.checks));
});

test("报告：始终带 cacheOrder 建议（只读，不依赖 usage）", () => {
  const rep = buildTokenReport({ config: {}, auditRows: [] });
  assert.ok(rep.cacheOrder, "报告应带 cacheOrder：" + JSON.stringify(rep.cacheOrder));
  assert.ok(rep.cacheOrder.stableFirst.length > 0);
});

/* ===== 压缩边界与成本诚实建议（2026-11/12 新调研；只读不降智） ===== */
test("compactionAdvice：exchange 边界切分规则（不拆 tool-call/result 配对）", () => {
  const a = compactionAdvice();
  assert.ok(/tool-call/i.test(a.exchangeBoundary.rule) && /tool-result/i.test(a.exchangeBoundary.rule));
  assert.ok(/slice\(-n\)/.test(a.exchangeBoundary.why), "应指出盲切风险：" + a.exchangeBoundary.why);
  assert.ok(a.exchangeBoundary.check.length > 0);
});

test("compactionAdvice：摘要幂等（重复压缩不叠加）", () => {
  const a = compactionAdvice();
  assert.ok(/幂等|不叠加|重复/.test(a.summaryIdempotence.rule + a.summaryIdempotence.why));
  assert.ok(a.summaryIdempotence.check.length > 0);
});

test("compactionAdvice：成本诚实（token 少 ≠ 更快/更便宜，不把压缩率当省钱率）", () => {
  const a = compactionAdvice();
  assert.ok(/20.?80%|慢/.test(a.costHonesty.why), "应引用实测反例：" + a.costHonesty.why);
  assert.ok(/不.*等于|不.*必然|别把/.test(a.costHonesty.rule));
  assert.ok(a.costHonesty.sources.length >= 1, "必须带来源");
});

test("报告：始终带 compaction 只读建议，且不改请求/不降智", () => {
  const rep = buildTokenReport({ config: {}, auditRows: [] });
  assert.ok(rep.compaction, "报告应带 compaction：" + JSON.stringify(rep.compaction));
  assert.ok(/不改|只读/.test(rep.compaction.note), "必须声明只读不干预");
});

/* ===== 保真度验收门禁：独立脚本 + 证伪自检，接入 npm test/CI ===== */
test("验收脚本：verify-compression-fidelity.mjs 存在、有证伪自检、已接入 npm test/CI", () => {
  const src = fs.readFileSync(new URL("../scripts/verify-compression-fidelity.mjs", import.meta.url), "utf8");
  assert.ok(/verifyEntities/.test(src), "应校验 critical 实体");
  assert.ok(/反自我确认|自检/.test(src), "必须有证伪自检（防止门禁永远绿）");
  assert.ok(/readFoldArchive/.test(src), "应验收可逆回读");
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.ok(String(pkg.scripts.test).includes("verify-compression-fidelity.mjs"), "须接入 npm test");
  const ci = fs.readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.ok(ci.includes("scripts/verify-compression-fidelity.mjs"), "须接入 CI");
});

/* ===== 真实样本离线回放脚本：存在、只读、无样本优雅退出 ===== */
test("回放脚本：replay-token-saver.mjs 存在且只读（不改会话、有 verifyEntities）", () => {
  const src = fs.readFileSync(new URL("../scripts/replay-token-saver.mjs", import.meta.url), "utf8");
  assert.ok(/verifyEntities/.test(src), "应校验 critical 实体");
  assert.ok(/process\.exit\(0\)/.test(src), "无样本时应优雅退出 0");
  assert.ok(!/writeFileSync|appendFileSync|rmSync/.test(src), "回放脚本必须只读、不写会话");
});

/* ===== 请求层压缩（v1.86.0）：真机 folds=0 的补位，默认关、opt-in ===== */
const bigLog = Array.from({ length: 60 }, (_, i) => "step " + i + " loading chunk " + i + " ... ok (cache warm)")
  .concat(["2026-12-18T10:00:00Z ERROR ERR_CONN_REFUSED at /srv/app.js:42:7", "    at Handler.run (/srv/app.js:42:7)"])
  .join("\n");
test("compressRequestMessages：压缩 tool 消息（string 与 array content），跳过非 tool", () => {
  const msgs = [
    { role: "user", content: bigLog },
    { role: "tool", content: bigLog },
    { role: "tool", content: [{ type: "text", text: bigLog }] },
    { role: "assistant", content: [{ type: "text", text: bigLog }] },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.equal(r.changed, 2, "两条 tool 消息应被压缩：" + r.changed);
  assert.ok(r.savedChars > 0);
  assert.ok(r.messages[0].content === bigLog, "user 消息不动");
  assert.ok(r.messages[3].content[0].text === bigLog, "assistant 消息不动");
  assert.ok(String(r.messages[1].content).includes(TS_MARK), "tool string 应被压成带标记的摘要");
  assert.ok(r.messages[2].content[0].text.includes(TS_MARK), "tool array 应被压");
  assert.ok(r.archives.length === 2 && r.archives[0].original === bigLog, "应返回可回读的原文");
  assert.equal(msgs[1].content, bigLog, "纯函数：不改原数组/原消息");
});

test("compressRequestMessages：已压缩（含 TS_MARK）的 tool 消息跳过（幂等）", () => {
  const once = compressRequestMessages([{ role: "tool", content: bigLog }], { minChars: 400 });
  const twice = compressRequestMessages(once.messages, { minChars: 400 });
  assert.equal(twice.changed, 0, "已压缩的不能再压（防重复压/摘要套摘要）");
  assert.equal(twice.savedChars, 0);
});

test("compressRequestMessages：小消息不压（minChars）", () => {
  const small = "ok";
  const r = compressRequestMessages([{ role: "tool", content: small }], { minChars: 400 });
  assert.equal(r.changed, 0);
});

test("配置：tokenSaver.compressRequest 默认 false（opt-in），normalizeConfig 带出", async () => {
  const { DEFAULT_CONFIG, normalizeConfig } = await import("../lib/core/config.js");
  assert.equal(DEFAULT_CONFIG.tokenSaver.compressRequest, false);
  assert.equal(normalizeConfig({ tokenSaver: { compressRequest: true } }).tokenSaver.compressRequest, true);
});

test("接入：index.js onStream 有 TS_SKIP 守卫 + compressRequestMessages 调用（默认关）", () => {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(/compressRequestMessages/.test(src), "index.js 应 import 并调用 compressRequestMessages");
  assert.ok(/TS_SKIP/.test(src), "应有重入标记（避免 llm.stream 递归）");
  assert.ok(/compressRequest === true/.test(src), "必须 opt-in（默认关，不改变现有行为）");
});

/* ===== 请求层压缩记账（v1.87.0）：压缩了就要能看见省了多少 ===== */
test("summarizeTokenSaverEvents：汇总 request-compress（忽略 loop 等其它 kind）", () => {
  const rows = [
    { kind: "loop", loop: "sameFailure" },
    { kind: "request-compress", changed: 2, savedChars: 900, savedTokens: 300 },
    { kind: "request-compress", changed: 1, savedChars: 300, savedTokens: 100 },
  ];
  const s = summarizeTokenSaverEvents(rows);
  assert.equal(s.events, 2);
  assert.equal(s.changed, 3);
  assert.equal(s.savedChars, 1200);
  assert.equal(s.savedTokens, 400);
  const none = summarizeTokenSaverEvents([{ kind: "loop" }]);
  assert.equal(none.events, 0);
  assert.equal(none.savedTokens, 0);
});

test("报告：请求层压缩计入 tokenSaver 分账与 totals.saving（不传则不变）", () => {
  const base = buildTokenReport({ config: {}, auditRows: [] });
  assert.equal(base.totals.saving, 0);
  assert.equal(base.totals.requestSaving, 0);
  assert.equal(base.byOwner.find((o) => o.owner === "tokenSaver").saving, 0);
  const rep = buildTokenReport({ config: {}, auditRows: [], requestCompress: { events: 2, changed: 3, savedChars: 1200, savedTokens: 400 } });
  assert.equal(rep.totals.requestSaving, 400);
  assert.equal(rep.totals.saving, 400, "总省应包含请求层压缩：" + rep.totals.saving);
  const tsOwner = rep.byOwner.find((o) => o.owner === "tokenSaver");
  assert.equal(tsOwner.saving, 400);
  assert.ok(rep.requestCompress && rep.requestCompress.savedTokens === 400);
});

test("接入：index.js 记 request-compress 并读回传给报告（/state 可见）", () => {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(/request-compress/.test(src), "应写 request-compress 事件");
  assert.ok(/summarizeTokenSaverEvents/.test(src), "应汇总事件传给报告");
  assert.ok(/requestCompress/.test(src), "报告调用应带 requestCompress");
});

/* ===== 请求层压缩缓存（v1.89.0）：每请求重跑 ~310ms + 每轮重复记账（同一批历史 tool 被反复计为省） ===== */
test("compressRequestMessages：带 cache 第二次命中，不重复计省量", () => {
  const cache = new Map();
  const m = [{ role: "tool", content: bigLog }];
  const a = compressRequestMessages(m, { minChars: 400, cache });
  assert.equal(a.changed, 1);
  assert.ok(a.savedChars > 0);
  assert.equal(a.fresh, 1, "首次是 fresh");
  assert.equal(a.cached, 0);
  const b = compressRequestMessages(m, { minChars: 400, cache });
  assert.equal(b.changed, 1, "消息仍被改写（返回压缩文本）");
  assert.equal(b.savedChars, 0, "缓存命中不重复计省量");
  assert.equal(b.savedTokens, 0);
  assert.equal(b.fresh, 0);
  assert.equal(b.cached, 1);
  assert.equal(b.messages[0].content, a.messages[0].content, "缓存命中结果应与首次一致");
  assert.equal(b.archives.length, 0, "缓存命中不重复写 archive");
});
test("compressRequestMessages：opts 变了不复用缓存（避免用错参数的结果）", () => {
  const cache = new Map();
  compressRequestMessages([{ role: "tool", content: bigLog }], { minChars: 400, cache });
  const r = compressRequestMessages([{ role: "tool", content: bigLog }], { minChars: 400, maxLineChars: 120, cache });
  assert.equal(r.fresh, 1, "参数不同应重新压缩");
});
test("compressRequestMessages：缓存有界（cacheMax 不无限长）", () => {
  const cache = new Map();
  for (let i = 0; i < 6; i += 1) compressRequestMessages([{ role: "tool", content: bigLog + "\n" + i }], { minChars: 400, cache, cacheMax: 100 });
  assert.ok(cache.size <= 100, "缓存不应超 cacheMax：" + cache.size);
});
test("接入：index.js 给压缩传 cache，并按 fresh 记账（不重复累计）", () => {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(/requestCompressCache/.test(src), "index.js 应持有请求层压缩缓存");
  assert.ok(/cache: requestCompressCache/.test(src), "调用应传 cache");
  assert.ok(/cr\.fresh/.test(src), "记账应看 fresh（缓存命中不重复计）");
});

test("compressRequestMessages：缓存达上限淘汰一半（不全清）", () => {
  const cache = new Map();
  for (let i = 0; i < 120; i += 1) compressRequestMessages([{ role: "tool", content: bigLog + "\n" + i }], { minChars: 400, cache, cacheMax: 100 });
  assert.ok(cache.size <= 100, "缓存有界：" + cache.size);
  assert.ok(cache.size >= 50, "淘汰一半后仍保留：" + cache.size);
});

/* ===== 请求层压缩占比与最大消息（v1.91.0）：报告里能看出「省了多少比例、哪条最占 token」 ===== */
test("summarizeTokenSaverEvents：totalChars / savedPct / top（top 取最新一条）", () => {
  const s = summarizeTokenSaverEvents([
    { kind: "request-compress", changed: 1, savedChars: 100, savedTokens: 30, totalChars: 1000, top: [{ before: 500, after: 200, head: "x" }] },
    { kind: "request-compress", changed: 1, savedChars: 100, savedTokens: 30, totalChars: 1000, top: [{ before: 600, after: 100, head: "y" }] },
  ]);
  assert.equal(s.totalChars, 2000);
  assert.equal(s.savedPct, 10, "200/2000 = 10%：" + s.savedPct);
  assert.ok(Array.isArray(s.top) && s.top.length === 1);
  assert.equal(s.top[0].before, 600, "top 取最新一条");
});

test("compressRequestMessages：返回 totalChars 与 top（最大 tool 消息降序、首行 ≤60）", () => {
  const big2 = bigLog + "\n" + bigLog;
  const r = compressRequestMessages([{ role: "user", content: "hi" }, { role: "tool", content: bigLog }, { role: "tool", content: big2 }], { minChars: 400 });
  assert.ok(r.totalChars >= bigLog.length + big2.length, "总字符应含全部消息：" + r.totalChars);
  assert.equal(r.top.length, 2);
  assert.equal(r.top[0].before, big2.length, "最大的排第一");
  assert.ok(r.top[0].before >= r.top[1].before);
  assert.ok(typeof r.top[0].head === "string" && r.top[0].head.length <= 60, "首行线索 ≤60");
  assert.ok(r.top[0].after < r.top[0].before, "压缩后字符应更小");
});

test("报告：requestCompress 透传 totalChars / savedPct / top", () => {
  const rep = buildTokenReport({ config: {}, auditRows: [], requestCompress: { events: 1, changed: 1, savedChars: 200, savedTokens: 60, totalChars: 1000, savedPct: 20, top: [{ before: 500, after: 100, head: "x" }] } });
  assert.equal(rep.requestCompress.savedPct, 20);
  assert.equal(rep.requestCompress.totalChars, 1000);
  assert.ok(Array.isArray(rep.requestCompress.top) && rep.requestCompress.top.length === 1);
  const base = buildTokenReport({ config: {}, auditRows: [] });
  assert.equal(base.requestCompress.savedPct, 0);
  assert.ok(Array.isArray(base.requestCompress.top) && base.requestCompress.top.length === 0);
});

/* ===== v1.93.0：请求字符构成的角色分桶（system/user/assistant/tool） ===== */
test("roleChars：按角色分桶 + summarize 累加 + report 透传", () => {
  const out = compressRequestMessages([
    { role: "system", content: "sys" },
    { role: "user", content: "hello" },
    { role: "assistant", content: "ok!" },
    { role: "tool", content: bigLog },
  ], { minChars: 400 });
  assert.equal(out.roleChars.system, 3);
  assert.equal(out.roleChars.user, 5);
  assert.equal(out.roleChars.assistant, 3);
  assert.ok(out.roleChars.tool > 400);
  const sumAll = out.roleChars.system + out.roleChars.user + out.roleChars.assistant + out.roleChars.tool + out.roleChars.other;
  assert.equal(sumAll, out.totalChars, "各角色之和应等于 totalChars");
  const sum = summarizeTokenSaverEvents([
    { kind: "request-compress", totalChars: 100, roleChars: { system: 10, user: 20, assistant: 30, tool: 40, other: 0 } },
    { kind: "request-compress", totalChars: 50, roleChars: { system: 5, user: 5, assistant: 10, tool: 30, other: 0 } },
    { kind: "loop", totalChars: 999, roleChars: { system: 999, user: 0, assistant: 0, tool: 0, other: 0 } },
  ]);
  assert.equal(sum.roleChars.system, 15);
  assert.equal(sum.roleChars.user, 25);
  assert.equal(sum.roleChars.assistant, 40);
  assert.equal(sum.roleChars.tool, 70);
  const rep = buildTokenReport({ config: {}, auditRows: [], requestCompress: sum });
  assert.equal(rep.requestCompress.roleChars.tool, 70);
  assert.equal(rep.requestCompress.roleChars.system, 15);
  const base = buildTokenReport({ config: {}, auditRows: [] });
  assert.equal(base.requestCompress.roleChars.tool, 0);
  assert.equal(base.requestCompress.roleChars.other, 0);
});

/* ===== v1.94.0：roleChars 大头 → 建议；savedPct 低 → 饱和提醒 ===== */
test("v1.94.0：roleChars 大头 → tokenSaver.role-top 建议；savedPct<2 → 饱和建议", () => {
  const rep = buildTokenReport({
    config: { tokenSaver: { enabled: true } },
    auditRows: [],
    requestCompress: {
      events: 3, changed: 2, savedChars: 100, savedTokens: 30,
      totalChars: 1000, savedPct: 0.4,
      roleChars: { system: 100, user: 50, assistant: 150, tool: 650, other: 50 },
      top: [],
    },
  });
  const ids = rep.suggestions.map((x) => x.id);
  assert.ok(ids.includes("tokenSaver.role-top"), "应有 role-top 建议：" + ids.join(","));
  assert.ok(ids.includes("tokenSaver.saturated"), "应有 saturated 建议");
  const rt = rep.suggestions.find((x) => x.id === "tokenSaver.role-top");
  assert.ok(rt.title.includes("tool") && rt.title.includes("65%"), "标题应含 tool 65%：" + rt.title);
  const rep2 = buildTokenReport({
    config: { tokenSaver: { enabled: true } },
    auditRows: [],
    requestCompress: { events: 3, changed: 2, savedChars: 500, savedTokens: 150, totalChars: 5000, savedPct: 10, roleChars: { system: 5000, user: 0, assistant: 0, tool: 0, other: 0 }, top: [] },
  });
  const ids2 = rep2.suggestions.map((x) => x.id);
  assert.ok(ids2.includes("tokenSaver.role-top"));
  assert.ok(!ids2.includes("tokenSaver.saturated"), "savedPct 10 不应报饱和");
  const rep3 = buildTokenReport({ config: { tokenSaver: { enabled: true } }, auditRows: [] });
  assert.ok(!rep3.suggestions.map((x) => x.id).includes("tokenSaver.role-top"), "没有 requestCompress 不应有 role-top");
});

/* ===== v1.95.0：top 覆盖所有角色并带 role 字段 ===== */
test("v1.95.0：top 覆盖所有角色（≥200 字符）并带 role", () => {
  const big = Array.from({ length: 60 }, (_, i) => "step " + i + " loading chunk " + i + " ... ok (cache warm)").join("\n");
  const r = compressRequestMessages([
    { role: "system", content: big },
    { role: "assistant", content: big },
    { role: "user", content: "small" },
    { role: "tool", content: big },
  ], { minChars: 400 });
  assert.equal(r.top.length, 3, "small 被过滤，system/assistant/tool 应入榜：" + r.top.length);
  assert.deepEqual(r.top.map((x) => x.role).sort(), ["assistant", "system", "tool"]);
  assert.ok(r.top.every((x) => x.before >= 200));
});

/* ===== v1.96.0：deepDepth 对老 tool 消息二级深压 ===== */
test("v1.96.0：deepDepth 深压老 tool 消息（只留头尾、archives 回读、幂等）", () => {
  const big = Array.from({ length: 80 }, (_, i) => "line " + i + " data " + "x".repeat(30)).join("\n");
  const msgs = [
    { role: "tool", content: big },
    { role: "user", content: "u" },
    { role: "assistant", content: "a" },
    { role: "tool", content: "recent tool" },
  ];
  const r = compressRequestMessages(msgs, { deepDepth: 1, minChars: 999999 });
  assert.equal(r.changed, 1);
  assert.ok(r.messages[0].content.startsWith(DEEP_MARK), "老 tool 应深压");
  assert.ok(r.messages[0].content.includes("省略"));
  assert.equal(r.messages[3].content, "recent tool", "最后 deepDepth 条不深压");
  assert.ok(r.archives.some((a) => a.original === big), "原文应进 archives");
  assert.ok(r.savedChars > 0);
  const r2 = compressRequestMessages(r.messages, { deepDepth: 1, minChars: 999999 });
  assert.equal(r2.changed, 0, "深压后再跑应幂等");
});

/* ===== v1.97.0：过期 system instructions 只保留最新一条 ===== */
test("v1.97.0：过期 system instructions 只保留最新一条（标记、可回读、幂等）", () => {
  const stale1 = "The following replaces the earlier instructions from tools:sdk.\n## Writing code for run_code\n" + "x".repeat(2000);
  const stale2 = "The earlier instructions supplied by MCP server \"windows\" no longer apply.\n### MCP server: windows\n" + "y".repeat(2000);
  const latest = "The following replaces the earlier instructions from tools:sdk.\n## Writing code for run_code\n" + "z".repeat(1500);
  const msgs = [
    { role: "system", content: [{ type: "text", text: stale1 }] },
    { role: "system", content: stale2 },
    { role: "user", content: "hi" },
    { role: "system", content: latest },
    { role: "tool", content: "small" },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  const textOf = (m) => Array.isArray(m.content) ? m.content.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("") : String(m.content);
  assert.ok(Array.isArray(r.messages[0].content), "数组 content 必须保持数组形状（DSH 宿主会调 content.some）");
  assert.ok(textOf(r.messages[0]).startsWith(TS_MARK), "第一条 system 应被标记");
  assert.equal(typeof r.messages[1].content, "string", "字符串 content 保持字符串");
  assert.ok(textOf(r.messages[1]).startsWith(TS_MARK), "第二条 system 应被标记");
  assert.equal(r.messages[3].content, latest, "最新一条 system 原样保留");
  assert.ok(r.savedChars > 3000, "savedChars 应 >3000：" + r.savedChars);
  assert.ok(r.archives.some((a) => a.original === stale2), "原文应进 archives");
  const r2 = compressRequestMessages(r.messages, { minChars: 400 });
  assert.equal(r2.changed, 0, "幂等");
  assert.equal(r.staleCount, 2, "两条过期 system 应记 staleCount");
  assert.equal(r.staleChars, r.savedChars, "本次只有 stale 节省");
  const sumStale = summarizeTokenSaverEvents([{ kind: "request-compress", totalChars: 100, staleCount: 2, staleChars: 500, roleChars: { system: 50 } }]);
  assert.equal(sumStale.staleCount, 2);
  assert.equal(sumStale.staleChars, 500);
  const repStale = buildTokenReport({ config: {}, auditRows: [], requestCompress: sumStale });
  assert.equal(repStale.requestCompress.staleCount, 2);
  assert.equal(repStale.requestCompress.staleChars, 500);
});

/* ===== v1.99.0（v1.101.1 补形状断言）：重复的 run_code 文档块只保留最新一份 ===== */
test("v1.101.1：数组 content 保持数组形状（content.some 修复）；重复 run_code 块仍只留最新一份", () => {
  const doc = "## Writing code for run_code\n" + "d".repeat(5000);
  const msgs = [
    { role: "system", content: [{ type: "text", text: "You are an AI agent. " + doc }] },
    { role: "user", content: "hi" },
    { role: "system", content: "You are another agent. " + doc },
    { role: "system", content: [{ type: "text", text: "The following replaces the earlier instructions from tools:sdk." }, { type: "text", text: doc }] },
  ];
  const textOf = (m) => Array.isArray(m.content) ? m.content.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("") : String(m.content);
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.ok(Array.isArray(r.messages[0].content), "数组 content 必须保持数组形状（DSH 会调 content.some）");
  assert.ok(!textOf(r.messages[0]).includes("## Writing code for run_code"), "数组那条的旧文档应被截掉");
  assert.equal(typeof r.messages[2].content, "string", "字符串 content 保持字符串");
  assert.ok(!textOf(r.messages[2]).includes("## Writing code for run_code"), "字符串那条的旧文档应被截掉");
  assert.ok(textOf(r.messages[2]).includes("重复块"));
  assert.ok(JSON.stringify(r.messages[3]).includes("## Writing code for run_code"), "最新的那份保留");
  assert.ok(r.savedChars > 6000);
  const r2 = compressRequestMessages(r.messages, { minChars: 400 });
  assert.equal(r2.changed, 0, "幂等");
});

/* ===== v1.100.0：system 占大头时建议提到两层去重 ===== */
test("v1.100.0：system 占大头时建议提到过期 instructions / run_code 去重", () => {
  const list = suggestionsFor("tokenSaver", {
    config: { tokenSaver: { enabled: true } },
    requestCompress: { events: 3, savedPct: 50, roleChars: { system: 800, user: 0, assistant: 0, tool: 200, other: 0 } },
  });
  const hit = list.find((x) => x.id === "tokenSaver.role-top");
  assert.ok(hit, "应有 role-top 建议");
  assert.ok(hit.title.includes("system") && hit.title.includes("80%"), "标题应含 system 80%：" + hit.title);
  assert.ok(hit.detail.includes("过期 instructions") && hit.detail.includes("run_code"), "详情应提到两层去重：" + hit.detail);
});

/* ===== v1.101.0：user/assistant 占大头时的建议 ===== */
test("v1.101.0：user 占大头 → 建议不压对话正文、改走新会话交接", () => {
  const list = suggestionsFor("tokenSaver", {
    config: { tokenSaver: { enabled: true } },
    requestCompress: { events: 3, savedPct: 50, roleChars: { system: 100, user: 800, assistant: 100, tool: 0, other: 0 } },
  });
  const hit = list.find((x) => x.id === "tokenSaver.role-top");
  assert.ok(hit && hit.title.includes("user") && hit.title.includes("80%"));
  assert.ok(hit.detail.includes("对话正文") && hit.detail.includes("toolbox_handoff"), hit.detail);
});

/* ===== v1.102.0：afterRoleChars（压缩后角色构成） ===== */
test("v1.102.0：afterRoleChars —— 压缩后 system 字符小于压缩前，透传 summarize/report", () => {
  const doc = "## Writing code for run_code\n" + "d".repeat(5000);
  const msgs = [
    { role: "system", content: [{ type: "text", text: "You are an AI agent. " + doc }] },
    { role: "user", content: "hi" },
    { role: "system", content: [{ type: "text", text: "The following replaces the earlier instructions from tools:sdk." }, { type: "text", text: doc }] },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.ok(r.roleChars.system > r.afterRoleChars.system, "压缩后 system 应更小");
  assert.equal(r.afterRoleChars.user, 2, "user 不变");
  assert.ok(r.afterRoleChars.system > 0);
  const sum = summarizeTokenSaverEvents([{ kind: "request-compress", totalChars: 100, roleChars: { system: 50 }, afterRoleChars: { system: 20 } }]);
  assert.equal(sum.afterRoleChars.system, 20);
  const rep = buildTokenReport({ config: {}, auditRows: [], requestCompress: sum });
  assert.equal(rep.requestCompress.afterRoleChars.system, 20);
});

/* ===== v1.104.0：role-top 优先按 afterRoleChars（压缩后构成） ===== */
test("v1.104.0：有 afterRoleChars 时 role-top 按压缩后构成算", () => {
  const list = suggestionsFor("tokenSaver", {
    config: { tokenSaver: { enabled: true } },
    requestCompress: { events: 3, savedPct: 50, roleChars: { system: 800, user: 200, assistant: 0, tool: 0, other: 0 }, afterRoleChars: { system: 200, user: 800, assistant: 0, tool: 0, other: 0 } },
  });
  const hit = list.find((x) => x.id === "tokenSaver.role-top");
  assert.ok(hit, "应有 role-top");
  assert.ok(hit.title.includes("压缩后字符构成里") && hit.title.includes("user") && hit.title.includes("80%"), "应按 after 算：" + hit.title);
  assert.ok(hit.detail.includes("对话正文"), hit.detail);
});

/* ===== v1.106.0：deepDepth 未开且 tool 占比大 → 提示开深压 ===== */
test("v1.106.0：deepDepth 未开且 tool 占比 ≥10% → tokenSaver.deep-depth 建议", () => {
  const a = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true } }, requestCompress: { events: 2, savedPct: 20, roleChars: { system: 100, user: 100, assistant: 0, tool: 300, other: 0 } } });
  const hit = a.find((x) => x.id === "tokenSaver.deep-depth");
  assert.ok(hit, "应有 deep-depth 建议：" + a.map((x) => x.id).join(","));
  assert.ok(hit.detail.includes("deepDepth") && hit.detail.includes("24"), hit.detail);
  assert.ok(hit.detail.includes("72.9%") && hit.detail.includes("67.5%"), "应带扫描数据：" + hit.detail);
  const b = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true, deepDepth: 24 } }, requestCompress: { events: 2, savedPct: 20, roleChars: { system: 100, user: 100, assistant: 0, tool: 300, other: 0 } } });
  assert.ok(!b.some((x) => x.id === "tokenSaver.deep-depth"), "已开 deepDepth 不再建议");
  const c = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true } }, requestCompress: { events: 2, savedPct: 20, roleChars: { system: 900, user: 50, assistant: 0, tool: 50, other: 0 } } });
  assert.ok(!c.some((x) => x.id === "tokenSaver.deep-depth"), "tool 占比 <10% 不报");
});

/* ===== v1.107.0：suggestions 按 estSaving 降序 ===== */
test("v1.107.0：buildTokenReport.suggestions 按 estSaving 降序", () => {
  const rep = buildTokenReport({
    config: { inject: { maxChars: 5000 }, tokenSaver: { enabled: true } },
    auditRows: [],
    requestCompress: { events: 3, savedPct: 10, roleChars: { system: 100, user: 100, assistant: 0, tool: 800, other: 0 } },
  });
  assert.ok(rep.suggestions.length >= 2, "应有 ≥2 条建议：" + rep.suggestions.length);
  const sv = rep.suggestions.map((x) => Number(x.estSaving) || 0);
  for (let i = 1; i < sv.length; i += 1) assert.ok(sv[i - 1] >= sv[i], "应按 estSaving 降序：" + sv.join(","));
});

/* ===== v1.109.0：role-top 阈值 50% → 40% ===== */
test("v1.109.0：role-top 阈值降到 40% —— 45% 也提示，30% 不提示", () => {
  const list = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true } }, requestCompress: { events: 2, savedPct: 30, roleChars: { system: 100, user: 450, assistant: 100, tool: 350, other: 0 } } });
  const hit = list.find((x) => x.id === "tokenSaver.role-top");
  assert.ok(hit && hit.title.includes("user") && hit.title.includes("45%"), "45% 应报：" + (hit && hit.title));
  const none = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true } }, requestCompress: { events: 2, savedPct: 30, roleChars: { system: 300, user: 300, assistant: 200, tool: 200, other: 0 } } });
  assert.ok(!none.some((x) => x.id === "tokenSaver.role-top"), "30% 不报");
});

/* ===== v1.110.0：user 跨消息重复长行只保留最后一份 ===== */
test("v1.110.0：user 消息里跨消息重复的长行只保留最后一份（标记 / 形状 / 幂等）", () => {
  const line = "Continue working toward the objective in this same session. Treat the current workspace, tool results, and durable session state as authoritative; inspect them instead of assuming earlier narration is still current.";
  const msgs = [
    { role: "user", content: "第一轮开头\n" + line + "\n第一轮结尾" },
    { role: "assistant", content: "ok" },
    { role: "user", content: [{ type: "text", text: "第二轮开头\n" + line + "\n第二轮结尾" }] },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.ok(!String(r.messages[0].content).includes("Continue working toward"), "旧的那份应被替换");
  assert.ok(String(r.messages[0].content).includes("重复行"), "应带重复行标记");
  assert.ok(Array.isArray(r.messages[2].content), "数组 content 保持数组形状");
  const t2 = Array.isArray(r.messages[2].content) ? r.messages[2].content[0].text : r.messages[2].content;
  assert.ok(t2.includes("Continue working toward"), "最后一份保留");
  assert.ok(r.savedChars >= line.length - 60, "savedChars 应计入");
  const r2 = compressRequestMessages(r.messages, { minChars: 400 });
  assert.equal(r2.changed, 0, "幂等");
});

/* ===== v1.111.0：compressRequest 未开 → tokenSaver.compress-off ===== */
test("v1.111.0：enabled=true 但 compressRequest 未开 → tokenSaver.compress-off；已开或未启用不报", () => {
  const a = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true } } });
  assert.ok(a.some((x) => x.id === "tokenSaver.compress-off"), "未开 compressRequest 应报：" + a.map((x) => x.id).join(","));
  const b = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: true, compressRequest: true } } });
  assert.ok(!b.some((x) => x.id === "tokenSaver.compress-off"), "已开不报");
  const c = suggestionsFor("tokenSaver", { config: { tokenSaver: { enabled: false } } });
  assert.ok(!c.some((x) => x.id === "tokenSaver.compress-off"), "enabled=false 只报 enable");
});

/* ===== v1.118.0：DUP_MIN 60 → 40 ===== */
test("v1.118.0：DUP_MIN 降到 40 —— 40~60 字符的重复行也去重", () => {
  const line = "重复短行：" + "a".repeat(40);
  assert.ok(line.length >= 40 && line.length < 60, "行长度应在 40~59：" + line.length);
  const msgs = [
    { role: "user", content: "开头\n" + line + "\n结尾1" },
    { role: "user", content: "第二轮\n" + line + "\n结尾2" },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.ok(!String(r.messages[0].content).includes(line), "第一条里的短行应被替换");
  assert.ok(String(r.messages[0].content).includes("重复行"), "应带重复行标记");
  assert.ok(String(r.messages[1].content).includes(line), "最后一份保留");
  const r2 = compressRequestMessages(r.messages, { minChars: 400 });
  assert.equal(r2.changed, 0, "幂等");
});

/* ===== v1.120.0：bench-request-compress 脚本 ===== */
test("v1.120.0：bench-request-compress 可跑（合成 ~1.3M 字符，avgMs 有值）", () => {
  const p = fileURLToPath(new URL("../scripts/bench-request-compress.mjs", import.meta.url));
  const out = JSON.parse(execFileSync(process.execPath, [p, "--json"], { encoding: "utf8" }));
  assert.equal(out.ok, true);
  assert.ok(out.chars > 1000000, "chars " + out.chars);
  assert.ok(out.avgMs > 0, "avgMs " + out.avgMs);
  assert.ok(out.savedChars > 0, "savedChars " + out.savedChars);
});

/* ===== v1.123.0：DUP_MIN 40 → 20 ===== */
test("v1.123.0：DUP_MIN 降到 20 —— 36 字符的重复行也去重（<40 旧阈值）", () => {
  const line = "短行重复测试：" + "b".repeat(30);
  assert.ok(line.length >= 36 && line.length < 40, "行长度应在 36~39：" + line.length);
  const msgs = [
    { role: "user", content: "开头\n" + line + "\n结尾1" },
    { role: "user", content: "第二轮\n" + line + "\n结尾2" },
  ];
  const r = compressRequestMessages(msgs, { minChars: 400 });
  assert.ok(!String(r.messages[0].content).includes(line), "第一条里的 36 字符行应被替换");
  assert.ok(String(r.messages[1].content).includes(line), "最后一份保留");
  assert.ok(r.savedChars > 0);
  const r2 = compressRequestMessages(r.messages, { minChars: 400 });
  assert.equal(r2.changed, 0, "幂等");
});

/* ===== v1.127.0：replay-user-dedup 按会话分组 ===== */
test("v1.127.0：replay-user-dedup 按会话分组（2 会话 → sessions 2 / savedChars > 0）", async () => {
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ts-user-dedup-"));
  const line = "重复行测试：" + "c".repeat(40);
  for (let k = 0; k < 2; k += 1) {
    const rows = [
      JSON.stringify({ type: "user/message", data: { content: "hello " + k + "\n" + line + "\n" + "x".repeat(500) } }),
      JSON.stringify({ type: "user/message", data: { content: "again " + k + "\n" + line + "\n" + "y".repeat(500) } }),
    ].join("\n") + "\n";
    fs.writeFileSync(path.join(dir, "s" + k + ".jsonl"), rows, "utf8");
  }
  const p = fileURLToPath(new URL("../scripts/replay-user-dedup.mjs", import.meta.url));
  const out = JSON.parse(execFileSync(process.execPath, [p, dir, "--json"], { encoding: "utf8" }));
  assert.equal(out.ok, true);
  assert.equal(out.sessions, 2);
  assert.ok(out.savedChars > 0, "savedChars " + out.savedChars);
  fs.rmSync(dir, { recursive: true, force: true });
});

/* ===== v1.128.0：system 跨消息重复大块去重 ===== */
test("v1.128.0：system 跨消息重复大块（≥200 字符）除最后一份外替换为标记", () => {
  const blk = "Windows-MCP 说明块：" + "x".repeat(200);
  const msgs = [
    { role: "system", content: "主 system\n\n" + blk + "\n\n尾巴 A" },
    { role: "system", content: "另一条 system\n\n" + blk + "\n\n尾巴 B" },
  ];
  const r = compressRequestMessages(msgs, { minChars: 800 });
  assert.ok(!String(r.messages[0].content).includes(blk), "第一条里的重复块应被替换");
  assert.ok(String(r.messages[0].content).includes("重复块"), "应带重复块标记");
  assert.ok(String(r.messages[1].content).includes(blk), "最后一份保留");
  assert.ok(r.savedChars > 0, "savedChars " + r.savedChars);
  const r2 = compressRequestMessages(r.messages, { minChars: 800 });
  assert.equal(r2.changed, 0, "幂等");
});
test("v1.128.0：只有一条 system 含块 → 不动", () => {
  const blk = "单条 system 的块：" + "y".repeat(200);
  const r = compressRequestMessages([{ role: "system", content: "system\n\n" + blk }], { minChars: 800 });
  assert.ok(String(r.messages[0].content).includes(blk));
  assert.equal(r.changed, 0);
});

/* ===== v1.131.0：缓存命中不计 savedChars ===== */
test("v1.131.0：缓存命中不计 savedChars（cached 字段）", () => {
  const cache = new Map();
  const big = Array.from({ length: 300 }, (_, i) => "line " + i + " payload " + "y".repeat(40)).join("\n");
  const msgs = [{ role: "tool", content: big, toolCallId: "c1" }];
  const r1 = compressRequestMessages(msgs, { minChars: 400, cache });
  assert.ok(r1.fresh >= 1, "fresh " + r1.fresh);
  assert.ok(r1.savedChars > 0, "savedChars " + r1.savedChars);
  const r2 = compressRequestMessages(msgs, { minChars: 400, cache });
  assert.ok(r2.cached >= 1, "cached " + r2.cached);
  assert.equal(r2.savedChars, 0, "缓存命中不计 savedChars");
  assert.equal(r2.cachedSavedChars, r1.savedChars, "cachedSavedChars 应等于首次省量");
});

/* ===== v1.137.0：summarizeTokenSaverEvents 的 perRequest ===== */
test("v1.137.0：summarizeTokenSaverEvents 返回 perRequest（Σ(total−after)/Σtotal）", () => {
  const rows = [
    { kind: "request-compress", changed: 1, savedChars: 600, savedTokens: 200, totalChars: 1000, staleCount: 0, staleChars: 0, afterRoleChars: { system: 200, user: 100, assistant: 50, tool: 50, other: 0 } },
    { kind: "request-compress", changed: 1, savedChars: 0, savedTokens: 0, totalChars: 500, staleCount: 0, staleChars: 0, afterRoleChars: { system: 100, user: 100, assistant: 50, tool: 50, other: 0 } },
  ];
  const s = summarizeTokenSaverEvents(rows);
  assert.equal(s.perRequest.n, 2);
  assert.equal(s.perRequest.total, 1500);
  assert.equal(s.perRequest.after, 700);
  assert.equal(s.perRequest.savedPct, Math.round((1 - 700 / 1500) * 1000) / 10);
});
