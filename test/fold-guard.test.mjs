/* fold-surface：防重复折叠（compaction cascade）与压缩摘要保护（v1.22.0）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { FOLD_MARK, foldToolResultEvent, planSurfaceFolds, toolContentText } from "../lib/core/fold-surface.js";

function mkToolResult(seq, content) {
  return { seq: seq, type: "tool/result", data: { message: { role: "tool", toolCallId: "call-" + seq, content: content } } };
}

test("已折叠摘要（以 FOLD_MARK 开头）不得被再次折叠（compaction cascade）", function () {
  const already = FOLD_MARK + " 折叠 5000 → 300 字符] 原文在会话日志 seq=1（可随时读取）。\n" + "x".repeat(900);
  const ev = mkToolResult(1, already);
  const built = foldToolResultEvent(ev, { keepChars: 50, minChars: 800 });
  assert.equal(built.ok, false, "已折叠节点应拒绝再折，实际：" + JSON.stringify(built).slice(0, 120));
  assert.equal(built.reason, "already-folded");
});

test("已折叠节点不进入 planSurfaceFolds 候选（不占名额）", function () {
  const folded = mkToolResult(1, FOLD_MARK + " 折叠 5000 → 300 字符] 原文在会话日志 seq=1（可随时读取）。\n" + "x".repeat(900));
  const normal = mkToolResult(2, "y".repeat(2000));
  const plans = planSurfaceFolds([folded, normal], [1, 2], { limit: 2, keepChars: 50, minChars: 800 });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].seq, 2, "应只挑普通节点");
});

test("错误/失败特征的工具输出不折叠（error 保护）", function () {
  const errEv = mkToolResult(3, "Error: command failed with exit code 1\n" + "at foo (lib/x.js:1:1)\n".repeat(60));
  const built = foldToolResultEvent(errEv, { keepChars: 50, minChars: 800 });
  assert.equal(built.ok, false, "错误输出应默认不折（防丢诊断信息）");
  assert.equal(built.reason, "error-output");
});
