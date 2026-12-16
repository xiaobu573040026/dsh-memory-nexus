/* origin 完整来源元数据出口（v1.27.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRoutes } from "../lib/http/routes.js";
const { createHarness } = await import("./harness.mjs");

/* 用纯函数级断言：source 摘要逻辑应与 /memories 出口一致。 */
import { sourceSummary } from "../lib/core/provenance.js";

test("sourceSummary：完整保留 sessionId/tool/inboxId/goalId/cwd", function () {
  const full = sourceSummary({ kind: "tool", tool: "toolbox_remember", sessionId: "session-abc" });
  assert.equal(full.kind, "tool");
  assert.equal(full.tool, "toolbox_remember");
  assert.equal(full.sessionId, "session-abc");
  const inbox = sourceSummary({ kind: "inbox", inboxId: "i-1", sessionId: "session-x" });
  assert.equal(inbox.inboxId, "i-1");
  const sync = sourceSummary({ kind: "autonomy-sync", goalId: "goal-1" });
  assert.equal(sync.goalId, "goal-1");
});

test("sourceSummary：无 source / 非对象 / 字段长度上限", function () {
  assert.equal(sourceSummary(null), null);
  assert.equal(sourceSummary(42), null);
  const s = sourceSummary({ kind: "tool", tool: "x".repeat(200), sessionId: "y".repeat(200) });
  assert.ok(s.tool.length <= 64, "tool 长度应被截断");
  assert.ok(s.sessionId.length <= 64, "sessionId 长度应被截断");
});

test("/memories 出口 sourceSummary：面板能读到完整来源链", async function () {
  const h = await createHarness({ recall: { minCoverage: 0 } });
  try {
    const P = "/dsh-toolbox/api";
    const s = await h.call(P + "/memory", { method: "POST", body: { action: "save", text: "来源审计测试记忆", kind: "fact", trust: "stated", scope: "global" } });
    assert.ok(s.json && s.json.ok);
    const r = await h.call(P + "/memories");
    const hit = ((r.json && r.json.memories) || []).find((m) => m.text === "来源审计测试记忆");
    assert.ok(hit && hit.sourceSummary, "应返回 sourceSummary");
    assert.equal(hit.sourceSummary.kind, "ui", "面板写入来源应是 ui");
  } finally { await h.close(); }
});
