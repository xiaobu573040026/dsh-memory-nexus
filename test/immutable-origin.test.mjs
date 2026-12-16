/* 不可变来源：source / hash 不能被 update 覆盖（v1.18.0，2026-12-16）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MemoryStore } from "../lib/core/memory.js";

function mk() { return new MemoryStore(fs.mkdtempSync(path.join(os.tmpdir(), "nx-immutable-origin-"))); }

test("update 不能覆盖 source（来源不可伪造/不可改写）", function () {
  const store = mk();
  const m = store.save({ text: "来源测试", kind: "fact", scope: "global", trust: "verified", source: { kind: "ui", at: "2026-01-01" } }).memory;
  assert.equal(m.source.kind, "ui");
  const forged = store.update(m.id, { source: { kind: "tool", tool: "fake" }, text: "把文本也改了" });
  assert.deepEqual(forged.source, { kind: "ui", at: "2026-01-01" }, "source 应保持写入时的原值，不被 patch 覆盖");
  assert.equal(forged.text, "把文本也改了", "正常字段更新仍生效");
  assert.equal(store.get(m.id).source.kind, "ui", "落盘后读回仍是原来源");
});

test("update 不能覆盖 hash（内容哈希必须随 text 重算，不接受外部传入）", function () {
  const store = mk();
  const m = store.save({ text: "原文本", kind: "fact", scope: "global", trust: "stated" }).memory;
  const forged = store.update(m.id, { text: "新文本", hash: "deadbeef" });
  assert.notEqual(forged.hash, "deadbeef", "hash 应重算，不能用外部伪值");
  assert.equal(forged.hash, store.get(m.id).hash, "落盘 hash 一致");
});

test("update 仍保护 id / createdAt；合法字段（salience/salienceSource）照常更新", function () {
  const store = mk();
  const m = store.save({ text: "合法更新", kind: "fact", scope: "global", trust: "stated" }).memory;
  const next = store.update(m.id, { id: "fake-id", createdAt: "1999-01-01", salience: 0.9, salienceSource: "manual" });
  assert.equal(next.id, m.id, "id 不可改");
  assert.equal(next.createdAt, m.createdAt, "createdAt 不可改");
  assert.equal(next.salience, 0.9, "salience 可改");
  assert.equal(next.salienceSource, "manual", "salienceSource 可改");
});
