/*
 * 能力注册表用例（2026-12-14）。
 *
 * 这个机制的价值全在「宿主能力不够时自动关掉」这一点上，所以测的是**判据**：
 *   ① 完整宿主 → 8 块全 ready；
 *   ② 缺 systemPrompt → 破甲自动关，其余不受牵连；
 *   ③ 缺 webServer → 面板关；
 *   ④ optional 缺失 → 仍 ready 但标记降级（不能因为可选项缺失就整块关掉）；
 *   ⑤ 用户手动关 → ready=false，且不算「宿主不支持」；
 *   ⑥ 熔断：连续 3 次失败才 trip，成功一次就清零（只针对「连续」）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { MODULES, detectEnv, resolveModules, createBreaker, summarize, BREAK_THRESHOLD } from "../lib/core/capabilities.js";

const FULL = { systemPrompt: true, llmStream: true, sessionController: true, webServer: true, commands: true, slots: true, preStep: true, shell: true };

test("完整宿主上八块全部 ready", function () {
  const r = resolveModules(detectEnv(FULL), {});
  assert.equal(r.modules.length, MODULES.length);
  const s = summarize(r);
  assert.equal(s.ready, MODULES.length, "应有全部模块 ready，实际 " + JSON.stringify(s));
  assert.equal(s.off, 0);
});

test("缺 systemPrompt → 破甲自动关，其余不受牵连", function () {
  const env = detectEnv(Object.assign({}, FULL, { systemPrompt: false }));
  const r = resolveModules(env, {});
  const armor = r.modules.find((m) => m.id === "armor");
  assert.equal(armor.available, false);
  assert.equal(armor.ready, false);
  assert.ok(armor.reason.includes("systemPrompt"), "原因应点名缺的能力：" + armor.reason);
  assert.ok(r.disabledByHost.includes("armor"));
  assert.ok(r.modules.find((m) => m.id === "memory").ready, "本体不该被牵连");
});

test("缺 webServer → 面板关", function () {
  const r = resolveModules(detectEnv(Object.assign({}, FULL, { webServer: false })), {});
  const panel = r.modules.find((m) => m.id === "panel");
  assert.equal(panel.ready, false);
  assert.ok(panel.reason.includes("webServer"));
});

test("llmStream 缺失只是「工作模式」变化，不算降级、不关整块", function () {
  /*
   * 【2026-12-14 改】原来它挂在 optional 上，会让 zh/armor 永远显示「降级运行」。
   * 现在挪到 notes —— 主体仍在工作（注入约束照常生效），只是少了强制干预这个增强。
   */
  const env = detectEnv(Object.assign({}, FULL, { llmStream: false }));
  const r = resolveModules(env, {});
  const zh = r.modules.find((m) => m.id === "zh");
  const armor = r.modules.find((m) => m.id === "armor");
  assert.equal(zh.ready, true, "zh 必须仍然 ready");
  assert.equal(armor.ready, true, "armor 必须仍然 ready");
  assert.deepEqual(zh.optionalMissing, [], "llmStream 不该进 optionalMissing（那不是降级）");
  assert.deepEqual(zh.notesMissing, ["llmStream"], "应记在 notesMissing 里");
  assert.ok(/工作模式/.test(zh.reason), "应显示为工作模式而非降级：" + zh.reason);
  assert.ok(!/降级/.test(zh.reason), "不该出现「降级」字样：" + zh.reason);
});

test("用户手动关闭 → ready=false 但仍算宿主支持", function () {
  const r = resolveModules(detectEnv(FULL), { modules: { perf: false } });
  const perf = r.modules.find((m) => m.id === "perf");
  assert.equal(perf.userEnabled, false);
  assert.equal(perf.ready, false);
  assert.equal(perf.available, true, "手动关闭不该被当成宿主不支持");
  assert.ok(!r.disabledByHost.includes("perf"));
});

test("熔断：连续 3 次失败才 trip，中途成功即清零", function () {
  const b = createBreaker({});
  b.report("armor", false, "boom1");
  b.report("armor", false, "boom2");
  assert.equal(b.tripped("armor"), false, "两次不该 trip");
  b.report("armor", true);
  b.report("armor", false, "boom3");
  assert.equal(b.tripped("armor"), false, "成功一次应清零，再失败一次不该 trip");
  b.report("armor", false, "boom4");
  b.report("armor", false, "boom5");
  assert.equal(b.tripped("armor"), true, "连续 " + BREAK_THRESHOLD + " 次应 trip");
  assert.equal(b.snapshot().armor.tripped, true);
  b.reset("armor");
  assert.equal(b.tripped("armor"), false, "reset 后应恢复");
});

test("每个模块都有 id/name/desc，且 fallback 合法", function () {
  for (const m of MODULES) {
    assert.ok(m.id && m.name && m.desc, "模块缺字段：" + JSON.stringify(m));
    assert.ok(["off", "partial", "degrade"].includes(m.fallback), m.id + " 的 fallback 非法：" + m.fallback);
  }
});