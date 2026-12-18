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
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "0.9.0" }));
  fs.writeFileSync(path.join(dir, "zh-monitor.json"), JSON.stringify({ version: "0.9.0", pid: 1, verdict: "working", frames: 620670, unknownChunks: 275878, verdicts: { cjk: 1 } }));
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

/* ===== tokenSaver 实机检查（v1.85.0）：证据链 / 模块开关 / 折叠记录 ===== */
test("verify-live：summarizeLive 读 token-saver 证据链与审计", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-ts-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "1.85.0" }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ modules: { tokenSaver: true } }));
  fs.writeFileSync(path.join(dir, "token-saver-events.jsonl"), JSON.stringify({ kind: "loop", loop: "sameFailure" }) + "\n" + JSON.stringify({ kind: "loop", loop: "sameCall" }) + "\n");
  fs.writeFileSync(path.join(dir, "audit.jsonl"), JSON.stringify({ action: "fold", detail: { by: "tokenSaver", saving: 500 } }) + "\n");
  fs.writeFileSync(path.join(dir, "events.jsonl"), JSON.stringify({ kind: "fold-archive", archiveId: "abc", text: "x" }) + "\n");
  const s = summarizeLive(dir);
  assert.equal(s.tokenSaver.events, 2);
  assert.equal(s.tokenSaver.loops, 2);
  assert.equal(s.tokenSaver.folds, 1);
  assert.equal(s.tokenSaver.foldArchives, 1);
  const checks = checkLive(s);
  assert.ok(checks.some((c) => /tokenSaver/.test(c.name) && c.ok === true), "tokenSaver 检查应通过：" + JSON.stringify(checks));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("verify-live：tokenSaver 被关时检查判不通过", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-ts2-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "1.85.0" }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ modules: { tokenSaver: false } }));
  const checks = checkLive(summarizeLive(dir));
  const c = checks.find((x) => /tokenSaver/.test(x.name));
  assert.ok(c && c.ok === false, "模块被关应判不通过：" + JSON.stringify(c));
  fs.rmSync(dir, { recursive: true, force: true });
});

test("verify-live：tokenSaver.enabled=false 也判不通过（缺省则通过）", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-ts3-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "1.85.0" }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ tokenSaver: { enabled: false } }));
  const checks = checkLive(summarizeLive(dir));
  const c = checks.find((x) => /tokenSaver/.test(x.name));
  assert.ok(c && c.ok === false, "enabled=false 应判不通过");
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-ts4-"));
  fs.writeFileSync(path.join(dir2, "boot-probe.json"), JSON.stringify({ version: "1.85.0" }));
  fs.writeFileSync(path.join(dir2, "config.json"), JSON.stringify({}));
  const c2 = checkLive(summarizeLive(dir2)).find((x) => /tokenSaver/.test(x.name));
  assert.ok(c2 && c2.ok === true, "缺省应通过（默认开启）");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("verify-live：请求层压缩开关开但没事件 → 判不通过；关 → 跳过不算失败", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-live-req-"));
  fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({ version: "1.90.0" }));
  fs.writeFileSync(path.join(dir, "zh-monitor.json"), JSON.stringify({ version: "1.90.0", pid: 1, verdict: "working", frames: 100, unknownChunks: 1, verdicts: { cjk: 1 } }));
  fs.writeFileSync(path.join(dir, "zh-events.jsonl"), "{}\n");
  fs.writeFileSync(path.join(dir, "armor-events.jsonl"), "{}\n");
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ tokenSaver: { compressRequest: true } }));
  const sOn = summarizeLive(dir);
  assert.equal(sOn.tokenSaver.compressRequestSwitch, true);
  const cOn = checkLive(sOn).find((c) => c.name.indexOf("请求层压缩开关") >= 0);
  assert.equal(cOn.ok, false, "开了没事件应判不通过：" + (cOn && cOn.detail));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ tokenSaver: { compressRequest: false } }));
  const sOff = summarizeLive(dir);
  const cOff = checkLive(sOff).find((c) => c.name.indexOf("请求层压缩开关") >= 0);
  assert.equal(cOff.ok, true, "没开不算失败");
  fs.rmSync(dir, { recursive: true, force: true });
});
