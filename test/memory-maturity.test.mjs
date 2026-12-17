/*
 * 记忆成熟度（engram maturation，2026-12-17，v1.55.0）。
 *
 * 文献：arXiv 2605.08538（Human-Inspired Memory Architecture for LLM Agents）的「engram maturation」。
 * 实现：纯派生函数 maturityOf(mem, now) —— 不改存储字段（无需迁移）：
 *   new    useCount === 0
 *   used   useCount >= 1（但未达 mature 条件）
 *   mature useCount >= 3 且 createdAt 满 7 天
 * 接入：/state 的 memories 映射 + 记忆页显示。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { maturityOf } from "../lib/core/memory.js";

const DAY = 86400000;
const NOW = Date.parse("2026-12-17T00:00:00.000Z");

test("maturityOf：三档边界", () => {
  assert.equal(maturityOf({ useCount: 0 }, NOW), "new");
  assert.equal(maturityOf({ useCount: 1, createdAt: new Date(NOW).toISOString() }, NOW), "used");
  assert.equal(maturityOf({ useCount: 2, createdAt: new Date(NOW - 30 * DAY).toISOString() }, NOW), "used", "useCount<3 不算 mature");
  assert.equal(maturityOf({ useCount: 3, createdAt: new Date(NOW - 8 * DAY).toISOString() }, NOW), "mature");
  assert.equal(maturityOf({ useCount: 3, createdAt: new Date(NOW - 1 * DAY).toISOString() }, NOW), "used", "年龄不足 7 天不算 mature");
  assert.equal(maturityOf(null, NOW), "new", "defensive: null → new");
});

test("state.js 的 memories 映射带 maturity", () => {
  const s = fs.readFileSync(new URL("../lib/core/state.js", import.meta.url), "utf8");
  assert.ok(/maturityOf/.test(s), "state.js 应 import/调用 maturityOf");
  assert.ok(/maturity:\s*maturityOf\(m\)/.test(s), "memories 映射应带 maturity: maturityOf(m)");
});

test("记忆页显示成熟度", () => {
  const s = fs.readFileSync(new URL("../lib/client/07-page-memories.js", import.meta.url), "utf8");
  assert.ok(/成熟度/.test(s), "记忆页应显示成熟度");
});
