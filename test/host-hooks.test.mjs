import { test } from "node:test";
import assert from "node:assert/strict";
import { mount as mountPreStep } from "../lib/host/hooks/pre-step.js";
import { mount as mountRequest } from "../lib/host/hooks/request.js";
import { mount as mountStream } from "../lib/host/hooks/assistant-stream.js";
import { mount as mountToolsResult } from "../lib/host/hooks/tools-result.js";
import { mount as mountLlmStream } from "../lib/host/hooks/llm-stream.js";

function mkCtx() {
  const handlers = new Map();
  return {
    on(name, fn) { if (handlers.has(name)) throw new Error("duplicate: " + name); handlers.set(name, fn); },
    handlers,
  };
}

test("pre-step：next 抛错必须原样抛（不能吞）", async function () {
  const ctx = mkCtx();
  mountPreStep(ctx, { onPreStep: () => ({ kind: "enter", messages: [] }) });
  const hook = ctx.handlers.get("agent/pre-step");
  await assert.rejects(() => hook({}, async () => { throw new Error("upstream"); }), /upstream/);
});

test("pre-step：业务回调抛错要退回原 decision", async function () {
  const ctx = mkCtx();
  const original = { kind: "enter", messages: [{ role: "user" }] };
  mountPreStep(ctx, { onPreStep: () => { throw new Error("business"); } });
  const hook = ctx.handlers.get("agent/pre-step");
  const out = await hook({}, async () => original);
  assert.equal(out, original, "必须退回宿主原始 decision");
});

test("pre-step：正常路径能改写 decision", async function () {
  const ctx = mkCtx();
  mountPreStep(ctx, { onPreStep: (payload, d) => ({ kind: "enter", messages: d.messages.concat([{ role: "user", text: "x" }]) }) });
  const hook = ctx.handlers.get("agent/pre-step");
  const out = await hook({}, async () => ({ kind: "enter", messages: [{ role: "user", text: "a" }] }));
  assert.equal(out.messages.length, 2);
});

test("request：业务返回 undefined 必须退回原 config（否则宿主拿不到配置）", async function () {
  const ctx = mkCtx();
  const seed = { provider: "p", model: "m", system: "s" };
  mountRequest(ctx, { onRequest: () => undefined });
  const hook = ctx.handlers.get("agent/request");
  const out = await hook({ turn: 1, step: 1 }, async () => seed);
  assert.equal(out, seed);
});

test("request：能修改 config.system 且保留其他字段", async function () {
  const ctx = mkCtx();
  mountRequest(ctx, { onRequest: (p, cfg) => Object.assign({}, cfg, { system: cfg.system + "+armor" }) });
  const hook = ctx.handlers.get("agent/request");
  const out = await hook({}, async () => ({ provider: "p", model: "m", system: "base" }));
  assert.equal(out.system, "base+armor");
  assert.equal(out.provider, "p");
});

test("assistant-stream：三参数取第三个（emit 真实签名）", function () {
  const ctx = mkCtx();
  const seen = [];
  mountStream(ctx, { onChunk: (p) => seen.push(p) });
  const hook = ctx.handlers.get("agent/assistant-stream");
  hook("carrier", "agent/assistant-stream", { delta: "hi" });
  assert.deepEqual(seen, [{ delta: "hi" }], "必须取第三个参数");
});

test("assistant-stream：单参数时退回第一个（测试 harness 兼容）", function () {
  const ctx = mkCtx();
  const seen = [];
  mountStream(ctx, { onChunk: (p) => seen.push(p) });
  const hook = ctx.handlers.get("agent/assistant-stream");
  hook({ delta: "solo" });
  assert.deepEqual(seen, [{ delta: "solo" }]);
});

test("assistant-stream：回调抛错不能影响流", function () {
  const ctx = mkCtx();
  mountStream(ctx, { onChunk: () => { throw new Error("boom"); } });
  const hook = ctx.handlers.get("agent/assistant-stream");
  assert.doesNotThrow(() => hook("c", "n", { delta: "x" }));
});

test("tools/result：回调抛错不能影响工具交付", function () {
  const ctx = mkCtx();
  mountToolsResult(ctx, { onResult: () => { throw new Error("boom"); } });
  const hook = ctx.handlers.get("tools/result");
  assert.doesNotThrow(() => hook({ name: "x" }, { ok: true }));
});

test("llm-stream：业务抛错要 fail-open 返回 next()", function () {
  const ctx = mkCtx();
  mountLlmStream(ctx, { onStream: () => { throw new Error("boom"); } });
  const hook = ctx.handlers.get("llm/stream");
  const sentinel = { marker: true };
  const out = hook({}, () => sentinel);
  assert.equal(out, sentinel, "必须放行原请求");
});

test("llm-stream：首次调用触发 onFirstCall（能力翻真用）", function () {
  const ctx = mkCtx();
  let first = 0;
  mountLlmStream(ctx, { onFirstCall: () => { first += 1; }, onStream: (o, next) => next() });
  const hook = ctx.handlers.get("llm/stream");
  hook({}, () => ({ s: 1 }));
  hook({}, () => ({ s: 2 }));
  assert.equal(first, 1, "只该通知一次");
});

test("注册失败（ctx.on 抛错）要返回 ok:false 而不是抛出", function () {
  const ctx = { on() { throw new Error("no bus"); } };
  const r = mountPreStep(ctx, {});
  assert.equal(r.ok, false);
  assert.match(r.error, /no bus/);
});
