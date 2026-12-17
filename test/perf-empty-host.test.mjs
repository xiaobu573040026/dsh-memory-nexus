/*
 * 性能页空状态不吞宿主侧数据（2026-12-17，v1.68.0）。
 *
 * /perf 返回 { host, audit, probeInstalled }。PagePerf 在 !audit（还没体检过）时
 * 直接 return「还没有体检数据」一张卡，把 host（事件速率/内存 RSS/uptime，
 * 从插件启动就在采样）整体吞掉 —— 新装用户看到的性能页永远是静的，
 * 即「UI 没有动态」的又一处。修法：空分支也渲染宿主侧卡（抽 hostCard() 两处共用）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');

test('PagePerf 的 !audit 空分支也渲染宿主侧数据', () => {
  const i = SRC.indexOf('if (!audit) {');
  assert.ok(i > 0, '应有 !audit 分支');
  const seg = SRC.slice(i, i + 900);
  assert.ok(seg.includes('hostCard()'), '空分支应调用 hostCard()');
});

test('hostCard 定义一次、空/正常两分支各用一次', () => {
  const def = (SRC.match(/function hostCard\(\)/g) || []).length;
  const use = (SRC.match(/hostCard\(\)/g) || []).length;
  assert.equal(def, 1, 'hostCard 应恰好定义一次，实际 ' + def);
  assert.ok(use >= 3, 'hostCard 应有定义+两处调用，实际 ' + use);
});
