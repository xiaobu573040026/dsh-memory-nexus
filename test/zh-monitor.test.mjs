/* zh-monitor 统计口径：噪音拉丁（路径/标识符/URL）不应算「英文思考」（v1.20.0）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createZhMonitor } from "../lib/core/zh-monitor.js";

function feed(text, type = "text-delta") {
  const m = createZhMonitor({});
  m.onFrame({ type: "chunk", chunk: { type, text }, attemptId: 1 });
  return m.snapshot();
}

test("纯中文思考：cjkPercent=100", function () {
  const s = feed("我现在用中文思考，分析这个问题的实现方案。", "reasoning-delta");
  assert.equal(s.reasoning.cjkPercent, 100);
});

test("中英混合思考：纯英文单词算 latin（保留英文思考信号）", function () {
  const s = feed("Let me think about this carefully step by step.", "reasoning-delta");
  assert.equal(s.reasoning.latin > 0, true);
  assert.equal(s.reasoning.cjk, 0);
});

test("噪音口径：中文思考里夹代码/路径/URL 不该把 cjkPercent 压到 50 以下", function () {
  const noisy = "先看 lib/core/policy.js 里的 composeInjection 函数，再跑 npm test，参考 https://github.com/xiaobu573040026/dsh-toolbox 的实现，然后用中文总结思路：这三个模块要协同。";
  const s = feed(noisy, "reasoning-delta");
  assert.ok(s.reasoning.cjkPercent >= 80, "中文为主 + 技术噪音应判高中文比例，实际 " + s.reasoning.cjkPercent);
});

test("口径标注：snapshot 带 countingScope 说明拉丁计数规则", function () {
  const s = feed("混合 test 中文");
  assert.ok(typeof s.countingScope === "string" && s.countingScope.length > 0, "应标注计数口径");
});
