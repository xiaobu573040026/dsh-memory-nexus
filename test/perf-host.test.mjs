/* 性能宿主探针的纯函数回归（2026-12-15，audit-perf P0 配套）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHostState, noteEvent, refreshEventRate, sampleMemory, snapshotHost } from "../lib/core/perf/host.js";
import { createPerf } from "../lib/core/perf.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("perf host：noteEvent 计数 + refreshEventRate 60 秒窗口", function () {
  const st = createHostState();
  noteEvent(st, "session/event", { type: "message" });
  noteEvent(st, "session/created", {});
  assert.equal(st.events.total, 2);
  refreshEventRate(st, Date.now());
  const snap = snapshotHost(st);
  assert.equal(snap.events.total, 2);
  assert.equal(snap.events.perMinute, 2);
});

test("perf host：sampleMemory 写入 mem 与 memSeries", function () {
  const st = createHostState();
  sampleMemory(st);
  const snap = snapshotHost(st);
  assert.ok(snap.mem && typeof snap.mem.rss === "number" && snap.mem.rss > 0);
  assert.ok(Array.isArray(snap.memSeries) && snap.memSeries.length === 1);
  assert.equal(snap.installed.memory, true);
});

test("perf：recentEvents 尾读 —— 超 256KB 的文件也能拿到最后 n 条", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-perf-"));
  const file = path.join(dir, "perf-events.jsonl");
  const rows = [];
  for (let i = 0; i < 5000; i += 1) rows.push(JSON.stringify({ t: "2026-12-15T00:00:00.000Z", i }));
  fs.writeFileSync(file, rows.join("\n") + "\n");
  const perf = createPerf({ dataDir: dir, getConfig: function () { return { perf: { log: true } }; }, logger: { warn: function () {} } });
  const got = perf.recentEvents(3);
  assert.equal(got.length, 3);
  assert.equal(got[got.length - 1].i, 4999);
  assert.equal(got[0].i, 4997);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("perf：snapshot({light:true}) 不含 memSeries（/state 每 6s 轮询瘦身）", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-perf-l-"));
  const perf = createPerf({ dataDir: dir, getConfig: function () { return { perf: { log: true } }; }, logger: { warn: function () {} } });
  perf.sampleMemory();
  const lightSnap = perf.snapshot({ light: true });
  assert.ok(!(lightSnap.host && lightSnap.host.memSeries), "light 不应带 memSeries");
  const fullSnap = perf.snapshot();
  assert.ok(Array.isArray(fullSnap.host.memSeries), "完整 snapshot 仍应带 memSeries");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("perf 渲染侧：client bundle 带 PerformanceObserver 采集（longtask/event/LCP）", function () {
  const bundle = fs.readFileSync(new URL("../lib/client.js", import.meta.url), "utf8");
  assert.ok(bundle.includes("__nxRender"), "bundle 应含渲染观测对象");
  assert.ok(bundle.includes("longtask") && bundle.includes("largest-contentful-paint"), "应注册 longtask 与 LCP 观测");
});
