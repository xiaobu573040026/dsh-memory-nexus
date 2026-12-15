/* perf stream timing：llm/stream 流包装计时（v1.14.0，2026-12-16）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { wrapStreamTiming } from "../lib/core/perf/stream-timing.js";

async function* gen(n) { for (let i = 0; i < n; i += 1) yield { type: "text-delta", text: "x" + i }; }

test("wrapStreamTiming：统计 chunks/ttft/ms 且 chunk 不变", async function () {
  const spans = [];
  const w = wrapStreamTiming(gen(3), function (s) { spans.push(s); });
  const got = [];
  for await (const c of w) got.push(c);
  assert.equal(got.length, 3);
  assert.equal(got[0].text, "x0");
  assert.equal(spans.length, 1);
  assert.equal(spans[0].chunks, 3);
  assert.equal(typeof spans[0].ms, "number");
  assert.ok(spans[0].ms >= 0);
  assert.ok(spans[0].ttftMs === null || typeof spans[0].ttftMs === "number");
  assert.equal(spans[0].error, undefined);
});

test("wrapStreamTiming：非异步可迭代对象原样返回", function () {
  const obj = { a: 1 };
  assert.equal(wrapStreamTiming(obj, function () {}), obj);
  assert.equal(wrapStreamTiming(null, function () {}), null);
});

test("wrapStreamTiming：抛错的流原样抛回并上报 error", async function () {
  async function* bad() { yield 1; throw new Error("boom"); }
  const spans = [];
  const w = wrapStreamTiming(bad(), function (s) { spans.push(s); });
  await assert.rejects(async function () { for await (const x of w) { /* */ } }, /boom/);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].error, "boom");
});

test("wrapStreamTiming：onEnd 抛错不影响流", async function () {
  const w = wrapStreamTiming(gen(1), function () { throw new Error("cb"); });
  const got = [];
  for await (const c of w) got.push(c);
  assert.equal(got.length, 1);
});
