/* 帧轮换注释与实现一致性（v1.29.0）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { FRAMES, frameForStreak, frameLine } from "../lib/core/armor/frames.js";

test("frameForStreak：8 帧循环，帧号正确且可从 streak 派生", function () {
  assert.equal(FRAMES.length, 8);
  assert.equal(frameForStreak(0).id, "direct");
  assert.equal(frameForStreak(1).id, "prefill_code");
  assert.equal(frameForStreak(8).id, "direct", "第 9 次回到第 1 帧");
});

test("循环轮次可见：frameLine(streak=8) 应标注第 2 轮，不与 streak=0 完全相同", function () {
  const a = frameLine(frameForStreak(0));
  const b = frameLine(frameForStreak(8), 8);
  assert.notEqual(b, a, "循环后应有轮次标记（注释承诺的「同帧微扰」）");
  assert.ok(b.includes("轮") || b.includes("cycle") || b.includes("×"), "应带轮次标记");
});
