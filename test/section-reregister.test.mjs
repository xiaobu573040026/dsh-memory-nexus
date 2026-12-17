/*
 * rules / zh-thinking 段的「配置改动立即重注册」（2026-12-17，v1.52.0）。
 *
 * 与 v1.50.0 修复的 armor 段同一根因：systemPrompt.section() 的 text 是注册期快照，
 * 模块开关（modules.memory / modules.zh）改了之后段不重注册 —— 用户看到「设置不立即生效」。
 * 修复：提取 applyMemoryRulesSection / applyZhThinkingSection，refreshCaps 里调用。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHarness } from "./harness.mjs";
import { HTTP_PREFIX } from "../lib/core/config.js";

const P = HTTP_PREFIX;

test("关掉记忆模块后 rules 段立即释放；重开立即重新注册", async function () {
  const h = await createHarness();
  try {
    const countRules = () => h.sections.filter((s) => s.name === "dsh-toolbox:rules").length;
    assert.equal(countRules(), 1, "启动默认应有 1 个 rules 段");
    const off = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { memory: false } } } });
    assert.equal(off.status, 200);
    assert.ok(h.sectionDisposals.includes("dsh-toolbox:rules"), "关掉 memory 后旧 rules 段应被释放");
    const on = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { memory: true } } } });
    assert.equal(on.status, 200);
    assert.equal(countRules(), 2, "重开后应再次注册 rules 段");
  } finally { await h.close(); }
});

test("关掉中文思考模块后 zh-thinking 段立即释放；重开立即重新注册", async function () {
  const h = await createHarness();
  try {
    const countZh = () => h.sections.filter((s) => s.name === "dsh-toolbox:zh-thinking").length;
    assert.equal(countZh(), 1, "启动默认应有 1 个 zh-thinking 段");
    const off = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { zh: false } } } });
    assert.equal(off.status, 200);
    assert.ok(h.sectionDisposals.includes("dsh-toolbox:zh-thinking"), "关掉 zh 后旧 zh-thinking 段应被释放");
    const on = await h.call(P + "/config", { method: "POST", body: { patch: { modules: { zh: true } } } });
    assert.equal(on.status, 200);
    assert.equal(countZh(), 2, "重开后应再次注册 zh-thinking 段");
  } finally { await h.close(); }
});
