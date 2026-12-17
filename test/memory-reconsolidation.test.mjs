/*
 * 检索再巩固（reconsolidation upon retrieval）（2026-12-17，v1.53.0）。
 *
 * 文献：arXiv 2605.08538《Human-Inspired Memory Architecture for LLM Agents》——
 * 「reconsolidation upon retrieval」：被取回的记忆会被重新巩固（可及性提高）。
 * 落地：markUsed 时非 manual 的记忆 salience 微增 0.02（上限 0.85），salienceSource 记 "use"；
 * 不覆盖 manual（人的意志优先，与既有 salienceSource 仲裁一致）。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore, SALIENCE_SOURCES } from "../lib/core/memory.js";

function mk() { return new MemoryStore(fs.mkdtempSync(path.join(os.tmpdir(), "nx-rc-"))); }

test("SALIENCE_SOURCES 含 use", () => {
  assert.ok(SALIENCE_SOURCES.has("use"), "salienceSource 新来源 use 应在白名单");
});

test("markUsed 让非 manual 的 salience 微增，source 记 use", () => {
  const s = mk();
  const saved = s.save({ text: "再巩固测试记忆", kind: "fact", trust: "stated" });
  const id = saved.memory.id;
  const before = s.get(id).salience;
  s.markUsed([id]);
  const after = s.get(id);
  assert.ok(after.salience > before, "salience 应微增（" + before + " → " + after.salience + "）");
  assert.ok(after.salience <= 0.85, "不应超过上限 0.85");
  assert.equal(after.salienceSource, "use");
  assert.equal(after.useCount, 1);
});

test("manual 的 salience 不被 markUsed 覆盖", () => {
  const s = mk();
  const saved = s.save({ text: "manual 保护测试记忆", kind: "fact", trust: "stated" });
  const id = saved.memory.id;
  s.update(id, { salience: 0.3, salienceSource: "manual" });
  s.markUsed([id]);
  const after = s.get(id);
  assert.equal(after.salience, 0.3, "manual 的 salience 不该被再巩固改动");
  assert.equal(after.salienceSource, "manual", "source 应保持 manual");
  assert.equal(after.useCount, 1, "useCount 仍应 +1");
});

test("反复 markUsed 的 salience 不超过 0.85 上限", () => {
  const s = mk();
  const saved = s.save({ text: "上限测试记忆", kind: "fact", trust: "stated" });
  const id = saved.memory.id;
  for (let i = 0; i < 60; i += 1) s.markUsed([id]);
  const after = s.get(id);
  assert.ok(after.salience <= 0.85 + 1e-9, "salience=" + after.salience + " 超过 0.85 上限");
  assert.equal(after.useCount, 60);
});
