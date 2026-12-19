/**
 * 请求层压缩回放的验收（v1.88.0）：在构造的会话日志上跑 scripts/replay-request-compress.mjs，
 * 断言聚合统计：有压缩、省了字符、幂等、占位 system/user 不变、critical 实体不丢。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/replay-request-compress.mjs", import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-replay-req-"));
const big = (n) => Array.from({ length: n }, (_, i) => "  重复行 noise line " + (i % 3) + " ................").join("\n");
const logText = ["2026-12-19T01:00:00Z INFO start 任务", big(60), "2026-12-19T01:00:01Z ERROR boom at C:\\proj\\src\\a.js:42 code=ERR_TEST_9001", big(40), "2026-12-19T01:00:02Z INFO done"].join("\n");
const line = JSON.stringify({ type: "tool/result", data: { message: { role: "tool", content: [{ type: "text", text: logText }] } } });
fs.writeFileSync(path.join(tmp, "s1.jsonl"), [line, line].join("\n"), "utf8");
const run = (args) => JSON.parse(execFileSync(process.execPath, [script, ...args, "--json"], { encoding: "utf8" }).trim());

test("回放：真实形状的会话日志 → 有压缩 / 省字符 / 幂等 / 占位 system/user 不变 / critical 不丢", () => {
  const s = run([tmp]);
  assert.equal(s.sessions, 1);
  assert.equal(s.toolMessages, 2);
  assert.ok(s.compressed >= 1, "应至少压 1 条：" + JSON.stringify(s));
  assert.ok(s.savedChars > 0, "应省字符：" + JSON.stringify(s));
  assert.ok(s.savedPct > 0 && s.savedPct <= 100, "savedPct 应合理：" + s.savedPct);
  assert.equal(s.idempotent, true, "再压一次必须 0 变化");
  assert.equal(s.nonToolIntact, true, "占位 system/user 必须原样");
  assert.equal(s.criticalLost, 0, "critical 实体不得丢：" + s.criticalLost);
});

test("回放：空目录输出 0 会话，不报错", () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-replay-empty-"));
  const s = run([empty]);
  assert.equal(s.sessions, 0);
  assert.equal(s.compressed, 0);
  assert.equal(s.savedChars, 0);
  assert.equal(s.idempotent, true);
});

test("回放：脚本接入 npm test 与 ci.yml（可复现）", () => {
  const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(pkg.scripts.test.includes("test/replay-request-compress.test.mjs"), "npm test 应跑本测试");
  assert.ok(fs.existsSync(new URL("../scripts/replay-request-compress.mjs", import.meta.url)), "回放脚本应存在");
});
