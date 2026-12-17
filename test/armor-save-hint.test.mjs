/*
 * 破甲保存提示文案（2026-12-17，v1.61.0）。
 *
 * v1.50.0 起 armor 段已是可重注册（refreshCaps -> applyArmorSections），改完立即生效 ——
 * 但设置页的 flash 仍写「已保存（下一轮生效）」、note 仍写「改完下一轮生效」，
 * 让用户以为要等下一轮 / 要重启。这是控制页面的体验 bug（与 v1.52.0 同类）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');
const BUILT = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

test('armor 保存后提示「立即生效」，不再说「下一轮生效」', () => {
  assert.ok(!SRC.includes('已保存（下一轮生效）'), '源码不应再有「下一轮生效」的保存提示');
  assert.ok(/已保存，立即生效/.test(SRC), '应改成「已保存，立即生效」');
  assert.ok(!BUILT.includes('已保存（下一轮生效）'), 'bundle 也应同步（需 build-client）');
});

test('armor 设置页 note 不再写「改完下一轮生效」', () => {
  assert.ok(!SRC.includes('改完下一轮生效'), 'note 应去掉过时的「下一轮生效」');
});

test('其它确实需要重启的地方仍保留「重启」提示（perf 探针）', () => {
  assert.ok(/重启生效/.test(SRC), 'perf 探针确实要重启，不能误删');
});
