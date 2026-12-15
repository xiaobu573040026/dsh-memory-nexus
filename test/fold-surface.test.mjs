/* fold-surface：surface replace 折叠载荷构造（v1.5.0，2026-12-16）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { FOLD_MARK, foldToolResultEvent, planSurfaceFolds, restoreFoldEvent, surfaceFoldArmed, toolContentText } from "../lib/core/fold-surface.js";

function mkToolResult(seq, content) {
  return { seq: seq, type: "tool/result", data: { message: { role: "tool", toolCallId: "call-" + seq, content: content } } };
}

test("foldToolResultEvent：只改 message.content，其余字段与 surfaceOpts 完全符合宿主约束", function () {
  const ev = mkToolResult(7, "x".repeat(2000));
  const built = foldToolResultEvent(ev, { keepChars: 100, minChars: 800 });
  assert.equal(built.ok, true);
  assert.equal(built.type, "tool/result");
  assert.equal(built.seq, 7);
  assert.equal(built.chars, 2000);
  assert.ok(built.newChars < built.chars, "折叠后应更短");
  assert.ok(String(built.data.message.content).startsWith(FOLD_MARK), "摘要要带可搜标记");
  assert.deepEqual(built.surfaceOpts.sourceEventSeqs, [7]);
  assert.deepEqual(built.surfaceOpts.surfaceOp, { op: "replace", startSeq: 7, endSeq: 7 });
  // 宿主 assertToolResultRewrite 的核心：content 以外必须一模一样
  const a = { ...ev.data, message: { ...ev.data.message, content: null } };
  const b = { ...built.data, message: { ...built.data.message, content: null } };
  assert.deepEqual(b, a);
  assert.equal(ev.data.message.content, "x".repeat(2000), "原事件不得被改动");
});

test("foldToolResultEvent：block 数组 content 保持数组类型 / 太短不折 / 非 tool-result 拒收", function () {
  const blocks = mkToolResult(3, [{ type: "text", text: "y".repeat(1500) }]);
  const built = foldToolResultEvent(blocks, { keepChars: 50, minChars: 800 });
  assert.equal(built.ok, true);
  assert.ok(Array.isArray(built.data.message.content), "content 仍应是数组");
  assert.equal(built.data.message.content.length, 1);
  assert.ok(built.data.message.content[0].text.startsWith(FOLD_MARK));
  assert.equal(foldToolResultEvent(mkToolResult(4, "short"), {}).reason, "too-small");
  assert.equal(foldToolResultEvent({ seq: 1, type: "user/message", data: {} }, {}).reason, "not-tool-result");
  assert.equal(foldToolResultEvent({ seq: 1, type: "tool/result", data: { message: { content: 42 } } }, {}).reason, "unsupported-content");
  assert.equal(foldToolResultEvent(null, {}).ok, false);
  assert.equal(toolContentText(mkToolResult(5, "hello")), "hello");
});

test("planSurfaceFolds：只在 surface 上挑、按体积降序、limit 生效、忽略已折/太小", function () {
  const evs = [
    mkToolResult(1, "a".repeat(3000)),
    mkToolResult(2, "b".repeat(20)),
    mkToolResult(3, "c".repeat(1500)),
    mkToolResult(4, "d".repeat(9000)),   // 不在 surface 上 → 不应出现
    { seq: 5, type: "assistant/message", data: { message: "e".repeat(9000) } },
  ];
  const nodes = [1, 2, 3, 5];
  const plans = planSurfaceFolds(evs, nodes, { limit: 1, keepChars: 50, minChars: 800 });
  assert.equal(plans.length, 1, "limit 1 只返回 1 条");
  assert.equal(plans[0].seq, 1, "应挑最大的在 surface 的 tool/result");
  const all = planSurfaceFolds(evs, nodes, { limit: 5, keepChars: 50, minChars: 800 });
  assert.deepEqual(all.map((p) => p.seq), [1, 3], "太短的 2 跳过；非 surface 的 4 不出现");
  assert.deepEqual(planSurfaceFolds([], [], {}), []);
  assert.doesNotThrow(() => planSurfaceFolds(null, null, {}));
});

test("surfaceFoldArmed：水位不到不折、到档位才折、硬阈值优先、没配窗口按开关放行", function () {
  assert.equal(surfaceFoldArmed({ enabled: false }).armed, false);
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "warn", level: "ok", used: 10, windowTokens: 100 }).armed, false);
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "warn", level: "warn", used: 70, windowTokens: 100 }).armed, true);
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "critical", level: "warn", used: 70, windowTokens: 100 }).armed, false);
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "critical", level: "critical", used: 90, windowTokens: 100 }).armed, true);
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "critical", level: "ok", used: 95, windowTokens: 100, hardRatio: 0.94 }).why, "hard");
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "warn", level: null, windowTokens: 0 }).why, "no-budget");
  assert.equal(surfaceFoldArmed({ enabled: true, atLevel: "warn", level: "ok", windowTokens: 100 }).why, "below-warn");
  assert.equal(surfaceFoldArmed({}).armed, false);
  assert.doesNotThrow(() => surfaceFoldArmed(null));
});

test("restoreFoldEvent：取消折叠 —— 把折叠节点换回原文，仍只改 content、surfaceOpts 指回自己", function () {
  const original = "z".repeat(4000);
  const built = foldToolResultEvent(mkToolResult(7, original), { keepChars: 100, minChars: 800 });
  assert.equal(built.ok, true);
  assert.equal(built.text, original);
  const foldedEvent = { seq: 99, type: "tool/result", data: built.data };
  const back = restoreFoldEvent(foldedEvent, original);
  assert.equal(back.ok, true);
  assert.equal(back.seq, 99);
  assert.equal(back.data.message.content, original);
  assert.deepEqual(back.surfaceOpts, { surfaceOp: { op: "replace", startSeq: 99, endSeq: 99 }, sourceEventSeqs: [99] });
  const a = { ...foldedEvent.data, message: { ...foldedEvent.data.message, content: null } };
  const b = { ...back.data, message: { ...back.data.message, content: null } };
  assert.deepEqual(b, a);
  const arrFolded = { seq: 5, type: "tool/result", data: { message: { role: "tool", content: [{ type: "text", text: "folded" }] } } };
  const arrBack = restoreFoldEvent(arrFolded, "orig");
  assert.equal(arrBack.ok, true);
  assert.ok(Array.isArray(arrBack.data.message.content));
  assert.equal(arrBack.data.message.content[0].text, "orig");
  assert.equal(restoreFoldEvent(arrFolded, "").reason, "no-original");
  assert.equal(restoreFoldEvent({ seq: 1, type: "user/message", data: {} }, "x").reason, "not-tool-result");
  assert.equal(restoreFoldEvent(null, "x").ok, false);
});
