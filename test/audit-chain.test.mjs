/* 审计链完整性（v1.32.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { recordAudit, verifyAuditChain } from "../lib/core/audit.js";

test("审计链：每条带 seq/prev/hash，verify 通过", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-chain-"));
  recordAudit(dir, { action: "a", target: "x" });
  recordAudit(dir, { action: "b", target: "y" });
  const rows = JSON.parse("[" + fs.readFileSync(path.join(dir, "audit.jsonl"), "utf8").trim().replace(/\n/g, ",") + "]");
  assert.equal(rows[0].seq, 1);
  assert.equal(rows[1].seq, 2);
  assert.equal(rows[1].prev, rows[0].hash);
  assert.ok(rows[0].hash && rows[1].hash);
  const v = verifyAuditChain(dir);
  assert.equal(v.ok, true);
  assert.equal(v.count, 2);
});

test("审计链：篡改中间行 → verify 报错并定位 seq", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-tamper-"));
  recordAudit(dir, { action: "a" });
  recordAudit(dir, { action: "b" });
  recordAudit(dir, { action: "c" });
  const file = path.join(dir, "audit.jsonl");
  const rows = fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
  rows[1].action = "TAMPERED";
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  const v = verifyAuditChain(dir);
  assert.equal(v.ok, false);
  assert.ok(v.brokenAt >= 1 && v.brokenAt <= 3, "应定位到断裂 seq");
});

test("审计链：删中间行 → verify 报错（seq 不连续）", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-delete-"));
  recordAudit(dir, { action: "a" });
  recordAudit(dir, { action: "b" });
  recordAudit(dir, { action: "c" });
  const file = path.join(dir, "audit.jsonl");
  const rows = fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
  rows.splice(1, 1);
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  const v = verifyAuditChain(dir);
  assert.equal(v.ok, false);
});

test("审计链：兼容旧行（无 hash），新行从 legacy 后续接且 verify 通过", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-legacy-"));
  const file = path.join(dir, "audit.jsonl");
  // 模拟 v1.31 及以前的旧行（无 seq/prev/hash）
  fs.writeFileSync(file, JSON.stringify({ at: "old", action: "save", actor: "mcp" }) + "\n", "utf8");
  recordAudit(dir, { action: "update", target: "new" });
  const v = verifyAuditChain(dir);
  assert.equal(v.ok, true, "旧行不应导致 verify 失败");
  assert.equal(v.count, 2);
});
