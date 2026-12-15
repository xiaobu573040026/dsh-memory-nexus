/*
 * 性能观测用例（2026-12-14 从 dsh-perf-doctor 集成时加）。
 *
 * 只测宿主侧契约，不测具体分数（分数随插件版本变）：
 *   ① 审计能跑通并返回可用的结构；
 *   ② 快照在**没跑过审计**时不能崩，且必须如实说 cached=null；
 *   ③ 快照里的聚合口径正确（worst 取 ranked[0]，不是取一个不存在的顶层 score）。
 *
 * 第三条是真实踩过的坑：我第一版写 auditCache.score，而 scanProfile 的返回里
 * 根本没有顶层 score（分数在每个 bundle 上），面板会永远显示 undefined。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPerf } from "../lib/core/perf.js";
import { defaultProfileDir } from "../lib/core/perf/scan.js";

function makePerf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbox-perf-"));
  const cfg = { perf: { enabled: true, probe: false, profileDir: "", log: false } };
  const perf = createPerf({ dataDir: dir, getConfig: () => cfg, logger: { warn() {} } });
  return { dir, perf, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("静态审计能跑通并返回结构", function () {
  const h = makePerf();
  try {
    const r = h.perf.audit(true);
    assert.equal(r.ok, true, "审计应成功：" + JSON.stringify(r).slice(0, 200));
    assert.ok(Array.isArray(r.bundles), "bundles 应是数组");
    assert.ok(r.totals && typeof r.totals.clientBytes === "number", "totals 缺 clientBytes");
    assert.ok(typeof r.ms === "number" && r.ms >= 0, "应返回耗时");
  } finally { h.cleanup(); }
});

test("没跑过审计时快照不崩，且 cached 字段诚实为 null", function () {
  const h = makePerf();
  try {
    const s = h.perf.snapshot();
    assert.ok(s && typeof s === "object");
    assert.equal(s.audit, null, "没跑过审计时 audit 必须是 null，不能是空对象伪装成有数据");
    assert.equal(typeof s.probeInstalled, "boolean");
  } finally { h.cleanup(); }
});

test("快照的聚合口径：worst 来自 ranked[0]，不取不存在的顶层 score", function () {
  const h = makePerf();
  try {
    const audit = h.perf.audit(true);
    const ranked = audit.ranked || audit.bundles || [];
    const s = h.perf.snapshot();
    if (ranked.length === 0) {
      assert.equal(s.audit.worstScore, null, "没有 bundle 时 worstScore 应为 null");
      return;
    }
    assert.equal(s.audit.worstId, ranked[0].id, "worstId 应等于 ranked[0].id");
    assert.equal(s.audit.worstScore, ranked[0].score, "worstScore 应等于 ranked[0].score");
    assert.ok(s.audit.worstScore !== undefined, "worstScore 不能是 undefined（那是旧 bug）");
  } finally { h.cleanup(); }
});

test("defaultProfileDir 指向一个真实存在的 profiles 目录或返回空串", function () {
  const dir = defaultProfileDir();
  if (!dir) return; // 没有安装 profile 的环境允许为空
  assert.ok(typeof dir === "string");
  assert.ok(fs.existsSync(dir), "默认 profile 目录应存在：" + dir);
});
