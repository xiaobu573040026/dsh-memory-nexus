/*
 * 折叠收益判据（fold gain gate，2026-12-17，v1.58.0）。
 *
 * 依据 S7/S8（context compaction 何时划算）：「节省 token」要大于「摘要本身的开销」才划算。
 * 现状缺口：foldToolResultEvent 只用 minChars 挡「太小」，没挡「摘要后没省多少」。
 * keepChars 配得大时，摘要（FOLD_MARK + 头 + 原文片段）可能几乎和原文一样长甚至更长 ——
 * 这样折了等于白折，还丢细节 + 写 archive。
 * 落地：savedChars = text.length - summary.length；savedChars < minSaving（默认 200）→ { ok:false, reason:"low-gain" }。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { foldToolResultEvent } from "../lib/core/fold-surface.js";

function mkToolResult(seq, content) {
  return { seq: seq, type: "tool/result", data: { message: { role: "tool", toolCallId: "call-" + seq, content: content } } };
}

test("收益不足（摘要没省多少）→ low-gain 拒绝", () => {
  const ev = mkToolResult(1, "x".repeat(1200));
  const built = foldToolResultEvent(ev, { keepChars: 1000, minChars: 800 });
  assert.equal(built.ok, false, "应该拒绝折叠");
  assert.equal(built.reason, "low-gain", "reason 应为 low-gain，实际 " + built.reason);
});

test("正常收益（2000 字 keep 100）→ ok 且 newChars < chars", () => {
  const built = foldToolResultEvent(mkToolResult(2, "x".repeat(2000)), { keepChars: 100, minChars: 800 });
  assert.equal(built.ok, true);
  assert.ok(built.newChars < built.chars, "折叠后应更短");
});

test("minSaving 可调：0 → 放行（原行为）", () => {
  const built = foldToolResultEvent(mkToolResult(3, "x".repeat(1200)), { keepChars: 1000, minChars: 800, minSaving: 0 });
  assert.equal(built.ok, true, "minSaving=0 应放行");
});

test("minChars 仍然生效（太短先被挡）", () => {
  assert.equal(foldToolResultEvent(mkToolResult(4, "short"), {}).reason, "too-small");
});
