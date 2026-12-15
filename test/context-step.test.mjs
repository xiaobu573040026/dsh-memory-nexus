/*
 * 上下文 step 的回归护栏（2026-12-15，audit-context P0）。
 *
 * 事故：createStep 返回 `function step(payload, decision)` —— 命名函数表达式的名字 `step`
 * 把宿主步号整个遮住了，`if (step <= 2)` 永远是「函数 <= 2」= false。
 * 结果「历史索引」「续跑点」两条分支从未执行，而且没有任何日志。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

test("context step：不得用 function step() 遮蔽宿主步号", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(!/return function step\s*\(/.test(src), "step.js 又出现 function step() 命名遮蔽");
  assert.ok(/return function runStep\s*\(/.test(src), "应该叫 runStep");
  assert.ok(/const step = Number\(payload\?\.step/.test(src), "步号应从 payload.step 读");
});

test("context session-log：buildTurnIndex 有 30 秒时间窗缓存（防每轮全量解压）", function () {
  const src = fs.readFileSync(new URL("../lib/core/session-log.js", import.meta.url), "utf8");
  assert.ok(/lastByFile/.test(src), "缺 lastByFile 时间窗缓存");
  assert.ok(/Date\.now\(\) - last\.at < 30000/.test(src), "时间窗应为 30s");
});

test("context：foldSelfHealed 不得连带关闭 hardArmed（防撞墙）", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  const ok = src.includes("|| hardArmed || !!manual");
  assert.ok(ok, "hardArmed 应独立于 foldSelfHealed 生效");
  assert.ok(!src.includes("!state.foldSelfHealed && (autoArmed || hardArmed"), "foldSelfHealed 又把 hardArmed 包回去了");
});

test("insight：readSessionFacts 有 mtime+size 缓存（防每次 HTTP 全量解压）", function () {
  const src = fs.readFileSync(new URL("../lib/core/insight.js", import.meta.url), "utf8");
  assert.ok(src.includes("factsCache.get(key)"), "缺 factsCache");
  assert.ok(src.includes("mtimeMs") && src.includes("st.size"), "缓存 key 应含 mtimeMs 与 size");
});

test("context：水位分母用真实 contextWindow（状态值 + budgetConfig 覆盖）", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(src.includes("realContextWindow"), "缺 state.realContextWindow 取值");
  assert.ok(src.includes("budgetConfig()"), "budgetOf 没走 budgetConfig()");
  const fpCall = "foldPressure" + "(state.lastUsage, effWindow())";
  assert.ok(src.includes(fpCall), "foldPressure 没用 effWindow");
});

test("step：pre-step 无 assistant 时不做历史折叠（foldArmed 守卫）", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(src.includes("const foldArmed = armed && hasHistory"), "应有 foldArmed 守卫");
  assert.ok(src.includes("foldSkippedNoHistory"), "应记录跳过计数");
});

test("step：preStepHasHistory 守卫覆盖注入清理/轮次归档/fold 三段", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(src.includes("preStepHasHistory"), "应有 preStepHasHistory");
  assert.ok(src.includes("preStepHasHistory && messages && state.contextCache"), "注入清理应被守卫");
  assert.ok(src.includes("preStepHasHistory && wantsArchive"), "轮次归档应被守卫");
});
