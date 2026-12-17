/*
 * λ-prevalence 防护（lambda prevalence guard，2026-12-17，v1.59.0）。
 *
 * 文献：arXiv 2609.33013 Phase 2 发现的失败模式「lambda-prevalence coupling」——
 * decay 阈值会随「流行度」漂移：新话题流行起来，旧话题被系统性误判成遗忘候选。
 * 落地：findDecayCandidates 对候选做流行度防护——
 *   记忆的 tag 在库内出现次数 ≤ minPrevalence（默认 1：孤儿 tag）
 *   且 ageDays >= lowPrevalenceMinAge（默认 30 天）
 *   → 从候选中剔除（threshold 放宽），计入 stats.skippedLowPrevalence。
 * 只做过滤 + 计数，不改任何字段；minPrevalence=0 关闭。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { findDecayCandidates } from "../lib/core/decay.js";

function mk() { return new MemoryStore(fs.mkdtempSync(path.join(os.tmpdir(), "nx-lp-"))); }
const DAY = 86400000;
const OLD = new Date(Date.now() - 45 * DAY).toISOString();
const YOUNG = new Date(Date.now() - 10 * DAY).toISOString();

test("低流行度（孤儿 tag）+ 老 → 从候选中剔除并计数", () => {
  const s = mk();
  const a = s.save({ text: "冷门主题的旧记忆 abcdef", kind: "note", trust: "inferred", createdAt: OLD, tags: ["rare-topic"] }).memory;
  const r = findDecayCandidates(s, { minAgeDays: 7 });
  assert.equal(r.candidates.some((c) => c.id === a.id), false, "低流行度老记忆不该进候选");
  assert.ok(r.stats.skippedLowPrevalence >= 1, "stats 应计数，实际 " + JSON.stringify(r.stats));
});

test("同一 tag 出现多次（流行）→ 仍进候选", () => {
  const s = mk();
  for (let i = 0; i < 3; i += 1) s.save({ text: "热门主题的旧记忆 " + i, kind: "note", trust: "inferred", createdAt: OLD, tags: ["hot-topic"] });
  const r = findDecayCandidates(s, { minAgeDays: 7 });
  assert.ok(r.candidates.length >= 1, "流行 tag 的旧记忆应进候选");
  assert.equal(r.stats.skippedLowPrevalence || 0, 0, "不应有 low-prevalence 跳过");
});

test("低流行度但不够老（< lowPrevalenceMinAge）→ 仍进候选", () => {
  const s = mk();
  const a = s.save({ text: "冷门主题的新记忆 xyz", kind: "note", trust: "inferred", createdAt: YOUNG, tags: ["rare-topic"] }).memory;
  const r = findDecayCandidates(s, { minAgeDays: 7 });
  assert.ok(r.candidates.some((c) => c.id === a.id), "不够老的低流行度记忆仍应进候选");
});

test("minPrevalence 可调：0 → 关闭防护（老记忆仍进候选）", () => {
  const s = mk();
  const a = s.save({ text: "冷门主题的旧记忆 abcdef", kind: "note", trust: "inferred", createdAt: OLD, tags: ["rare-topic"] }).memory;
  const r = findDecayCandidates(s, { minAgeDays: 7, minPrevalence: 0 });
  assert.ok(r.candidates.some((c) => c.id === a.id), "minPrevalence=0 应关闭防护");
});
