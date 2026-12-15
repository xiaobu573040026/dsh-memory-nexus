/* provenance：记忆来源标记（v1.12.0，2026-12-16）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { originClass, originPenalty, provenanceMark } from "../lib/core/provenance.js";
import { MemoryStore } from "../lib/core/memory.js";
import { composeInjection } from "../lib/core/policy.js";

test("provenanceMark / originClass：有 source.kind 才加「· 源:」标记", function () {
  assert.equal(provenanceMark({ source: { kind: "tool" } }), " · 源:tool");
  assert.equal(provenanceMark({ source: { kind: "ui" } }), " · 源:ui");
  assert.equal(provenanceMark({ source: { kind: "inbox", inboxId: "i-1" } }), " · 源:inbox");
  assert.equal(provenanceMark({}), "");
  assert.equal(provenanceMark(null), "");
  assert.equal(originClass({ source: { kind: "autonomy-sync" } }), "autonomy-sync");
  assert.equal(originClass({}), "unknown");
  assert.equal(originClass({ source: { kind: "  " } }), "unknown");
});

test("composeInjection：带 source.kind 的记忆注入行有源标记", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-provenance-"));
  const store = new MemoryStore(dir);
  const a = store.save({ text: "用简体中文回答", kind: "preference", scope: "global", trust: "stated", source: { kind: "tool", tool: "toolbox_remember" } });
  const fakeRecall = { query: "", hits: [{ id: a.memory.id, score: 1, text: "" }], candidates: 1 };
  const out = await composeInjection({ recallResult: fakeRecall, store, config: { inject: { enabled: true, maxChars: 1800 } }, query: "任意" });
  assert.ok(String(out.text).includes("· 源:tool"), "注入行应带源标记");
  assert.ok(String(out.text).includes("用简体中文回答"), "原文仍在");
});

test("originPenalty：inbox/autonomy-sync 降权，ui/tool/unknown 不降权", function () {
  assert.equal(originPenalty({ source: { kind: "inbox" } }), 4);
  assert.equal(originPenalty({ source: { kind: "autonomy-sync" } }), 8);
  assert.equal(originPenalty({ source: { kind: "ui" } }), 0);
  assert.equal(originPenalty({ source: { kind: "tool" } }), 0);
  assert.equal(originPenalty({}), 0);
});

test("composeInjection pinned 名额：同 kind/trust 时默认来源优先于 inbox 来源", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-origin-rank-"));
  const store = new MemoryStore(dir);
  const inboxMem = store.save({ text: "inbox 来源的固定记忆", kind: "fact", scope: "global", trust: "stated", pinned: true, source: { kind: "inbox" } });
  const plainMem = store.save({ text: "用户写的固定记忆", kind: "fact", scope: "global", trust: "stated", pinned: true });
  const out = await composeInjection({ recallResult: { hits: [] }, store, config: { inject: { enabled: true, maxChars: 1800, maxPinnedItems: 1, alwaysPinned: true } }, query: "任意" });
  assert.equal(out.items.length, 1, "maxPinnedItems=1 只给一个名额");
  assert.equal(out.items[0].id, plainMem.memory.id, "默认来源优先于 inbox 来源");
  assert.notEqual(out.items[0].id, inboxMem.memory.id);
});
