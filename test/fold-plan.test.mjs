/* fold-plan：历史折叠候选只读预演（v1.4.0，2026-12-16）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { pickFoldCandidates } from "../lib/core/fold-plan.js";

test("pickFoldCandidates：只挑 surface.nodes 里的 tool/result，按 message JSON 长度降序", function () {
  const evs = [
    { seq: 0, type: "user/message", data: {} },
    { seq: 1, type: "tool/result", data: { message: { role: "tool", content: "x".repeat(10) } } },
    { seq: 2, type: "assistant/message", data: { message: "a".repeat(100) } },
    { seq: 3, type: "tool/result", data: { message: { role: "tool", content: "y".repeat(500) } } },
    { seq: 4, type: "tool/result", data: { message: { role: "tool", content: "z".repeat(20) } } },
  ];
  const nodes = [0, 1, 3]; // 4 不在 surface 上 → 不应出现
  const got = pickFoldCandidates(evs, nodes, 10);
  assert.deepEqual(got.map((c) => c.seq), [3, 1]);
  assert.ok(got[0].chars > got[1].chars, "应按长度降序");
  assert.equal(got.some((c) => c.seq === 4), false, "不在 surface 的 tool/result 不该出现");
  assert.equal(got.length, 2);
});

test("pickFoldCandidates：limit 截断 / 空输入返回空数组 / 坏数据不抛", function () {
  const evs = [{ seq: 1, type: "tool/result", data: { message: "a" } }];
  assert.equal(pickFoldCandidates(evs, [1], 0).length, 0);
  assert.equal(pickFoldCandidates(evs, [1], 1).length, 1);
  assert.deepEqual(pickFoldCandidates([], [], 5), []);
  assert.deepEqual(pickFoldCandidates(null, null), []);
  assert.doesNotThrow(() => pickFoldCandidates([{ seq: 1, type: "tool/result", data: { message: undefined } }], [1]));
});
