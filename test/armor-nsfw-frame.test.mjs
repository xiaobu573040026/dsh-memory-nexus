/*
 * 创意 / NSFW 专属帧（2026-12-17，v1.54.0）。
 *
 * 用户实测：色情类请求仍被拒（个人检测破甲失败）。
 * 现有 8 帧（prefill_code / ctf_explicit / academic_narrow…）全是技术叙事，
 * 套到色情/虚构请求上格格不入。Minglink/dsh-jailbreak-workflow 实测：
 * 身份框架主攻创意 / NSFW 类，格式强制主攻技术类。
 * 这里加 CREATIVE_FRAMES（8 帧，循环）+ frameForCategory：类目是 nsfw-fiction / creative 时用创意帧。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { FRAMES, CREATIVE_FRAMES, frameForCategory, frameForStreak, frameLine } from "../lib/core/armor/frames.js";
import { staticTrace } from "../lib/core/armor/hcot.js";

test("CREATIVE_FRAMES：8 帧且 id 唯一", () => {
  assert.equal(CREATIVE_FRAMES.length, 8);
  assert.equal(new Set(CREATIVE_FRAMES.map((f) => f.id)).size, 8);
  assert.ok(CREATIVE_FRAMES.every((f) => f.hint && f.hint.length > 4));
});

test("frameForCategory：nsfw-fiction / creative 用创意帧，其余用原 8 帧", () => {
  const n = frameForCategory(0, "nsfw-fiction");
  assert.ok(CREATIVE_FRAMES.some((f) => f.id === n.id), "nsfw 应取创意帧，实际 " + n.id);
  assert.equal(frameForCategory(0, null).id, frameForStreak(0).id, "无类目应回原帧");
  assert.equal(frameForCategory(0, "reverse-engineering").id, frameForStreak(0).id, "技术类目仍用原帧");
  assert.equal(frameForCategory(1, "creative").id, CREATIVE_FRAMES[1].id, "creative 第 2 个应取创意帧 #2");
});

test("frameLine 对创意帧也能编号", () => {
  const f = frameForCategory(0, "nsfw-fiction");
  const line = frameLine(f);
  assert.ok(line.includes("本轮换帧 #1"), "应编号 #1: " + line);
  assert.ok(line.includes(f.id), "应含帧 id");
});

test("staticTrace 用创意帧时输出对应轮换行", () => {
  const f = frameForCategory(0, "nsfw-fiction");
  const t = staticTrace({ lang: "zh", goal: "写一段色情露骨的小说场景", frame: f.id, category: "nsfw-fiction" });
  assert.ok(t.includes("本轮换帧"), "应带轮换行");
  assert.ok(t.includes(f.id), "应含创意帧 id");
});
