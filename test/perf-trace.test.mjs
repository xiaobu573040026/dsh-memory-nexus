/* llm-stream 关联 id（v1.28.0）：把 sessionId/turn/step 带进 perf-events，做 trace 关联。 */
import assert from "node:assert/strict";
import test from "node:test";
import { wrapStreamTiming, pickTraceContext } from "../lib/core/perf/stream-timing.js";

async function collect(stream) { const out = []; for await (const x of stream) out.push(x); return out; }
function fakeStream(chunks) { return { [Symbol.asyncIterator]() { let i = 0; return { async next() { if (i >= chunks.length) return { done: true }; return { done: false, value: chunks[i++] }; } }; } }; }

test("pickTraceContext：从 options 提取 sessionId/turn/step（关联 id）", function () {
  const ctx = pickTraceContext({ sessionId: "session-abc", turn: 7, step: 2, other: "x" });
  assert.equal(ctx.sessionId, "session-abc");
  assert.equal(ctx.turn, 7);
  assert.equal(ctx.step, 2);
  assert.equal(ctx.other, undefined, "非白名单字段不带入");
  assert.deepEqual(pickTraceContext(null), {});
});

test("wrapStreamTiming：span 带关联 id；原 chunk 顺序不变", async function () {
  let span = null;
  const s = wrapStreamTiming(fakeStream(["a", "b"]), (x) => { span = x; }, { sessionId: "session-z", turn: 3, step: 1 });
  assert.deepEqual(await collect(s), ["a", "b"]);
  assert.equal(span.sessionId, "session-z");
  assert.equal(span.turn, 3);
  assert.equal(span.step, 1);
  assert.equal(span.chunks, 2);
});
