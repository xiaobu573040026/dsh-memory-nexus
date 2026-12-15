/* 实机验收脚本的纯函数测试（2026-12-15）。 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { summarizeLive, checkLive, verGte } from "../scripts/verify-live.mjs";

test("verify-live：summarizeLive 读 boot-probe/zh-monitor/zh-events/config", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "3.105.1", bootCount: 153, at: "2026-12-15T04:00:00.000Z" }));
  fs.writeFileSync(path.join(dir, "zh-monitor.json"), JSON.stringify({ version: "3.105.1", pid: 1, verdict: "working", frames: 1000, unknownChunks: 100, events: 20, verdicts: { cjk: 3 } }));
  fs.writeFileSync(path.join(dir, "zh-events.jsonl"), JSON.stringify({ kind: "retry", verdict: "latin-tail" }) + "\n");
  fs.writeFileSync(path.join(dir, "armor-events.jsonl"), "{}\n");
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ zhThinking: { maxAttempts: 3, remindEveryTurn: false }, distill: { auto: true }, armor: { prefill: true } }));
  const s = summarizeLive(dir);
  assert.equal(s.version, "3.105.1");
  assert.equal(s.zhMonitor.unknownPct, 10);
  assert.equal(s.zhEvents.total, 1);
  assert.equal(s.config.distillAuto, true);
  const checks = checkLive(s);
  assert.ok(checks.some((c) => c.name.indexOf("version") >= 0 && c.ok === true), "版本检查应通过");
  assert.ok(checks.some((c) => c.name.indexOf("unknownChunks") >= 0 && c.ok === true), "10% 应通过");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("verify-live：unknown 44% 与旧版本会被判为不通过", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live2-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "3.104.3" }));
  fs.writeFileSync(path.join(dir, "zh-monitor.json"), JSON.stringify({ version: "3.104.3", pid: 1, verdict: "working", frames: 620670, unknownChunks: 275878, verdicts: { cjk: 1 } }));
  const checks = checkLive(summarizeLive(dir));
  assert.equal(checks.find((c) => c.name.indexOf("version") >= 0).ok, false);
  assert.equal(checks.find((c) => c.name.indexOf("unknownChunks") >= 0).ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("verify-live：verGte 版本比较", function () {
  assert.equal(verGte("3.105.1", "3.105.1"), true);
  assert.equal(verGte("3.106.0", "3.105.1"), true);
  assert.equal(verGte("3.104.9", "3.105.1"), false);
  assert.equal(verGte("", "3.105.1"), false);
});

test("verify-live：zh-monitor 版本与 boot 不一致 → 判定有旧实例在写", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live3-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "3.107.1" }));
  fs.writeFileSync(path.join(dir, "zh-monitor.json"), JSON.stringify({ version: "3.95.1", verdict: "working", frames: 10, unknownChunks: 1 }));
  const checks = checkLive(summarizeLive(dir));
  const c = checks.find((x) => x.name.indexOf("版本一致") >= 0);
  assert.ok(c && c.ok === false, "版本不一致应判不通过");
  fs.rmSync(dir, { recursive: true, force: true });
});
