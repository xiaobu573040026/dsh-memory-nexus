/* 审计链工具入口（v1.33.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createMetaTools } from "../lib/tools/meta.js";
import { buildToolDefinitions } from "../lib/tools/index.js";
import { recordAudit } from "../lib/core/audit.js";

function auditTool(dir) {
  return createMetaTools({ dataDir: dir, getConfig: () => ({}), getContextCache: () => null }).find((t) => t.name === "toolbox_audit");
}
function textOf(r) { return String(r == null ? "" : r); } // execute() 返回纯字符串，output.render 才包成 content

test("toolbox_audit verify=true：返回链完整性状态（健康链）", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-tool-ok-"));
  recordAudit(dir, { action: "save", target: "a" });
  recordAudit(dir, { action: "update", target: "b" });
  const t = auditTool(dir);
  assert.ok(t.parameters.properties.verify, "工具应声明 verify 参数");
  const r = await t.execute({ verify: true });
  const s = textOf(r);
  assert.match(s, /完整|ok|通过/i, "健康链应报完整: " + s);
  assert.match(s, /2/, "应报条数");
});

test("toolbox_audit verify=true：篡改后报断裂", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-tool-bad-"));
  recordAudit(dir, { action: "save" });
  recordAudit(dir, { action: "update" });
  const file = path.join(dir, "audit.jsonl");
  const rows = fs.readFileSync(file, "utf8").trim().split("\n").map(JSON.parse);
  rows[1].action = "TAMPER";
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
  const r = await auditTool(dir).execute({ verify: true });
  assert.match(textOf(r), /断裂|不完整|失败|hash/i, "应报链断裂");
});

test("装配层：buildToolDefinitions 后 toolbox_audit.verify 仍可达（非死代码）", async function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-audit-tool-e2e-"));
  recordAudit(dir, { action: "save" });
  const defs = buildToolDefinitions({
    store: null, dataDir: dir, getConfig: () => ({}), getContextCache: () => null,
  });
  const t = defs.find((x) => x.name === "toolbox_audit");
  assert.ok(t && t.output && typeof t.output.render === "function");
  assert.ok(t.parameters.properties.verify);
  const value = await t.execute({ verify: true });
  const rendered = t.output.render({ verify: true }, value);
  assert.match(rendered.map((c) => c.text).join("\n"), /完整/);
});
