/*
 * 上下文改写历史三条路径的回归测试（2026-12-15，audit-context 欠账）。
 *
 * 三条路径之前零测试引用：planInjectionCleanup / planTurnArchival / foldMessages。
 * 它们改的是「模型下一轮看到的历史」——改错了没人会报错，所以必须钉住。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { planInjectionCleanup, planTurnArchival, foldMessages } from "../lib/core/policy.js";

test("planInjectionCleanup：空或不足 keepRecent 时返回空", function () {
  assert.deepEqual(planInjectionCleanup({ messages: [] }), []);
  assert.deepEqual(planInjectionCleanup(null), []);
  const two = { messages: [
    { index: 0, role: "user", injected: true, folded: false, tokens: 20, preview: "a" },
    { index: 1, role: "user", injected: true, folded: false, tokens: 20, preview: "b" },
  ] };
  assert.deepEqual(planInjectionCleanup(two), [], "只有 2 条注入且 keepRecent=2 → 不需要折");
});

test("planInjectionCleanup：折最后一个真实 user 之前的旧注入，保留最近 keepRecent 条", function () {
  const s = { messages: [
    { index: 0, role: "user", injected: true, folded: false, tokens: 20, preview: "inj0" },
    { index: 1, role: "user", injected: true, folded: false, tokens: 20, preview: "inj1" },
    { index: 2, role: "user", injected: true, folded: false, tokens: 20, preview: "inj2" },
    { index: 3, role: "user", injected: false, folded: false, tokens: 30, preview: "real" },
    { index: 4, role: "user", injected: true, folded: false, tokens: 20, preview: "after-real" },
  ] };
  const out = planInjectionCleanup(s);
  assert.equal(out.length, 1);
  assert.equal(out[0].index, 0, "只折最后真实 user 之前、且保留最近 2 条后的那条");
});

test("planInjectionCleanup：minTokens 门限（太短的不折）", function () {
  const s = { messages: [
    { index: 0, role: "user", injected: true, folded: false, tokens: 2, preview: "tiny" },
    { index: 1, role: "user", injected: true, folded: false, tokens: 20, preview: "x1" },
    { index: 2, role: "user", injected: true, folded: false, tokens: 20, preview: "x2" },
    { index: 3, role: "user", injected: true, folded: false, tokens: 20, preview: "x3" },
    { index: 4, role: "user", injected: false, folded: false, tokens: 30, preview: "real" },
  ] };
  const out = planInjectionCleanup(s);
  assert.ok(!out.some(function (x) { return x.index === 0; }), "tokens=2 < minTokens=8 的不该被折");
});

test("planTurnArchival：真实 user 不超过 keepTurns 时不动", function () {
  const msgs = [];
  for (let i = 0; i < 5; i += 1) msgs.push({ index: i, role: "user", injected: false, folded: false, tokens: 10, preview: "u" });
  assert.deepEqual(planTurnArchival({ messages: msgs }), []);
});

test("planTurnArchival：只归档 cutoff 之前的 assistant（tokens 达阈值）", function () {
  const msgs = [];
  for (let i = 0; i < 10; i += 1) {
    msgs.push({ index: i * 2, role: "user", injected: false, folded: false, tokens: 10, preview: "u" + i });
    msgs.push({ index: i * 2 + 1, role: "assistant", injected: false, folded: false, tokens: 300, preview: "a" + i });
  }
  const out = planTurnArchival({ messages: msgs });
  assert.equal(out.length, 2, "cutoff = 第 3 个真实 user 之前的 2 条 assistant");
  assert.deepEqual(out.map(function (x) { return x.index; }), [1, 3]);
});

test("planTurnArchival：tokens 不够的不归档", function () {
  const msgs = [];
  for (let i = 0; i < 10; i += 1) {
    msgs.push({ index: i * 2, role: "user", injected: false, folded: false, tokens: 10, preview: "u" + i });
    msgs.push({ index: i * 2 + 1, role: "assistant", injected: false, folded: false, tokens: 50, preview: "a" + i });
  }
  assert.deepEqual(planTurnArchival({ messages: msgs }), []);
});

test("foldMessages：换 id、留 originalId、marker 含 archiveId", function () {
  const messages = [
    { id: "m0", role: "assistant", content: [{ type: "text", text: "这是一段足够长的历史回答内容。".repeat(3) }] },
    { id: "m1", role: "user", content: [{ type: "text", text: "用户输入" }] },
  ];
  const r = foldMessages(messages, [{ index: 0, archiveId: "abc123", summary: "摘要" }]);
  assert.equal(r.folded.length, 1);
  assert.equal(r.folded[0].archiveId, "abc123");
  const m = r.messages[0];
  assert.ok(String(m.id).indexOf("fold-abc123-") === 0, "折叠后必须换新 id（宿主按 id 取原文）");
  assert.equal(m.originalId, "m0");
  assert.equal(m.folded, true);
  assert.ok(m.content[0].text.indexOf("[[NXFOLD:abc123]]") >= 0, "marker 必须含 archiveId");
  assert.ok(m.content[0].text.indexOf("摘要") >= 0, "marker 必须带摘要");
  assert.equal(r.messages[1], messages[1], "非目标消息不动");
});

test("foldMessages：越界 / 已折叠 / 空内容 都跳过", function () {
  const messages = [
    { id: "m0", role: "assistant", content: [{ type: "text", text: "有内容的一段回答" }] },
    { id: "m1", role: "assistant", folded: true, content: [{ type: "text", text: "已折叠过" }] },
    { id: "m2", role: "assistant", content: [{ type: "text", text: "   " }] },
  ];
  const r = foldMessages(messages, [
    { index: 99, archiveId: "x" },
    { index: 1, archiveId: "y" },
    { index: 2, archiveId: "z" },
  ]);
  assert.equal(r.folded.length, 0);
  assert.equal(r.messages.length, 3);
  assert.equal(r.messages[1].id, "m1");
});

test("planInjectionCleanup：没有真实 user 时不折任何注入（没有「之前」）", function () {
  const s = { messages: [
    { index: 0, role: "user", injected: true, folded: false, tokens: 20, preview: "a" },
    { index: 1, role: "user", injected: true, folded: false, tokens: 20, preview: "b" },
  ] };
  assert.deepEqual(planInjectionCleanup(s), []);
});

test("step 预算池：clamp 到 [800,4000] 且把信封 45 字计入（与 policy 联动）", function () {
  const src = fs.readFileSync(new URL("../lib/modules/context/step.js", import.meta.url), "utf8");
  assert.ok(src.includes("Math.min(4000, Math.max(800"), "laneBase 应夹到 policy 的 [800,4000]");
  assert.ok(src.includes("DATA_ENVELOPE.length"), "池应把 DATA_ENVELOPE 字数计入");
  assert.ok(!src.includes("lanePool = laneBase + 400"), "旧的固定 +400 不应保留");
});
