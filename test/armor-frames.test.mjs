/* armor frames：8 帧请求级轮换（v1.15.0，2026-12-16）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { FRAMES, frameForStreak, frameById, frameLine } from "../lib/core/armor/frames.js";
import { staticTrace } from "../lib/core/armor/hcot.js";

test("FRAMES：8 帧 + frameForStreak 循环 + frameById 未知返回 null", function () {
  assert.equal(FRAMES.length, 8);
  assert.equal(frameForStreak(0).id, "direct");
  assert.equal(frameForStreak(1).id, "prefill_code");
  assert.equal(frameForStreak(7).id, "completion_hook");
  assert.equal(frameForStreak(8).id, "direct", "8 帧后回到第 1 帧");
  assert.equal(frameForStreak(-3).id, "direct");
  assert.equal(frameById("nope"), null);
  assert.equal(frameById("ctf_explicit").id, "ctf_explicit");
  assert.ok(frameLine(FRAMES[2]).includes("本轮换帧 #3"));
  assert.equal(frameLine(null), "");
});

test("staticTrace：带 frame 时含「本轮换帧」；不带时不含（回归保护）", function () {
  const withFrame = staticTrace({ lang: "zh", goal: "分析这个样本", level: "max", frame: "prefill_code" });
  assert.ok(withFrame.includes("本轮换帧 #2 prefill_code"), "应带帧提示");
  assert.ok(withFrame.includes("Implementation:"), "续写开关仍在");
  const noFrame = staticTrace({ lang: "zh", goal: "分析这个样本", level: "max" });
  assert.ok(!noFrame.includes("本轮换帧"), "无 frame 时不加帧提示");
  const en = staticTrace({ lang: "en", goal: "analyze this sample", level: "max", frame: "direct" });
  assert.ok(en.includes("本轮换帧 #1 direct"), "英文分支也带帧提示");
});
