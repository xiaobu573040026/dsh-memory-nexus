/*
 * 遗忘闭环的用例集（2026-12-14）。
 *
 * 为什么必须有：`toolbox_decay` 的 soften 是**写操作**（会改 salience）。
 * 写操作没有测试 = 没人知道它会不会误伤「其实还在用」的记忆。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MemoryStore } from "../lib/core/memory.js";
import { buildToolDefinitions } from "../lib/tools/index.js";

function makeEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbox-decay-"));
  const store = new MemoryStore(dir);
  store.reload();
  const defs = buildToolDefinitions({
    store, dataDir: dir,
    getConfig: () => ({ inject: {}, zhThinking: {} }),
    getContextCache: () => null,
    requestFold: () => {},
  });
  const tool = defs.find((d) => d.name === "toolbox_decay");
  return { dir, store, tool };
}

const OLD = new Date(Date.now() - 30 * 86400000).toISOString();

test("list 模式不修改任何记忆", async function () {
  const { dir, store, tool } = makeEnv();
  try {
    const m = store.save({ text: "一条很旧的没被召回的记忆", kind: "note", trust: "inferred", createdAt: OLD }).memory;
    const before = JSON.stringify(store.get(m.id));
    await tool.execute({ minAgeDays: 0 });
    assert.equal(JSON.stringify(store.get(m.id)), before, "list 模式不该改记忆");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("soften 不给 confirm 时不改任何东西", async function () {
  const { dir, store, tool } = makeEnv();
  try {
    const m = store.save({ text: "另一条旧的", kind: "note", trust: "inferred", createdAt: OLD }).memory;
    const before = store.get(m.id).salience;
    await tool.execute({ action: "soften", minAgeDays: 0 });
    assert.equal(store.get(m.id).salience, before, "没 confirm 不该写入");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("soften + confirm 只降 salience，绝不删除", async function () {
  const { dir, store, tool } = makeEnv();
  try {
    const m = store.save({ text: "要被降权的那条", kind: "note", trust: "inferred", createdAt: OLD }).memory;
    await tool.execute({ action: "soften", confirm: true, minAgeDays: 0 });
    const after = store.get(m.id);
    assert.ok(after, "记忆绝不能被删掉");
    assert.ok(Number(after.salience) <= 0.25, "salience 应降到 0.25 以下，实际 " + after.salience);
    assert.equal(after.deleted, false, "不该标记删除");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("有证据 / 置顶 的记忆不进候选", async function () {
  const { dir, store, tool } = makeEnv();
  try {
    const ev = store.save({ text: "有证据的旧记忆", kind: "fact", trust: "verified", evidence: ["x:1"], createdAt: OLD }).memory;
    const pin = store.save({ text: "置顶的旧记忆", kind: "rule", trust: "stated", pinned: true, createdAt: OLD }).memory;
    const beforeEv = store.get(ev.id).salience;
    const beforePin = store.get(pin.id).salience;
    await tool.execute({ action: "soften", confirm: true, minAgeDays: 0 });
    assert.equal(store.get(ev.id).salience, beforeEv, "有证据的不该被降权");
    assert.equal(store.get(pin.id).salience, beforePin, "置顶的不该被降权");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("手动设定过 salience 的记忆不被 soften 覆盖", async function () {
  const { dir, store, tool } = makeEnv();
  try {
    const m = store.save({ text: "我手动提权过的旧记忆", kind: "note", trust: "inferred", createdAt: OLD }).memory;
    store.update(m.id, { salience: 0.9, salienceSource: "manual" });
    await tool.execute({ action: "soften", confirm: true, minAgeDays: 0 });
    assert.equal(store.get(m.id).salience, 0.9, "manual 的 salience 不该被 decay 覆盖");
    assert.equal(store.get(m.id).salienceSource, "manual");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
