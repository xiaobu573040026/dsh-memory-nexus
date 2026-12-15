/*
 * systemPrompt.section() 的句柄语义（2026-12-15，audit-main P2-9）。
 *
 * 宿主源码（dsh-system-prompt/src/index.ts）的 section() 返回 Cordis disposer 函数。
 * ctx.effect(setup) 会立即调用 setup —— 直接把 disposer 当 setup 传 = 注册完马上释放。
 * 这个测试用 harness 的 sectionDisposals 抓「apply 期间就被 dispose」。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { createHarness } from "./harness.mjs";

test("systemPrompt.section 句柄：apply 期间不得被 ctx.effect 立即释放", async function () {
  const h = await createHarness({});
  try {
    assert.equal(h.sectionDisposals.length, 0, "注册后被立即 dispose 的段：" + h.sectionDisposals.join(","));
  } finally {
    await h.close();
  }
});

test("index.js：热重载时旧实例定时器被统一登记并在新 apply 清理", function () {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(src.includes("__TOOLBOX_APPLY_TIMERS__"), "应有进程级 timer 登记数组");
  assert.ok((src.match(/trackTimer\(/g) || []).length >= 4, "4 个 setInterval 都应 trackTimer");
});

test("index.js：有 ctx.sessions 只读探测（session-probe.json）", function () {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(src.includes("session-probe.json"), "缺 session-probe.json 探测");
  assert.ok(src.includes("snapshotEvents"), "应探测 snapshotEvents");
});

test("index.js：pre-step 时再探 sessions（probeSessionOnStep）", function () {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(src.includes("probeSessionOnStep"), "缺 probeSessionOnStep");
  assert.ok(src.includes("sessionsStore"), "应保存 sessionsStore");
});

test("index.js：session 探测带失败诊断 + 事件类型直方图", function () {
  const src = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
  assert.ok(src.includes("session-probe-step.json"), "缺诊断文件");
  assert.ok(src.includes("eventTypes"), "应统计 eventTypes");
  assert.ok(src.includes("surfaceSamples"), "应采样 surface 事件");
});
