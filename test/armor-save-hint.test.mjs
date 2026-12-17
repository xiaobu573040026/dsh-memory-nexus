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

/*
 * 2026-12-18（v1.70.0）更新：原来这里断言「perf 探针确实要重启，不能误删」。
 * 那条断言的前提已不成立 —— perf 的 list 探针现在随 config.perf.probe 热装卸（applyPerfSection），
 * 设置页文案也改成了「立即生效」。留着旧断言等于把过期事实固化进 CI。
 * 新判据：设置页不应再出现任何「重启生效」类文案；将来若真有必须重启的项，
 * 该改这条测试并写明原因（有意的摩擦，防止过时文案回潮）。
 */
test('设置页不再出现「重启生效」类过时文案（需要重启的项已全部热生效）', () => {
  assert.ok(!/重启生效/.test(SRC), '设置页不应再有「重启生效」文案，实际仍有');
  assert.ok(!/重启 DSH 后/.test(SRC), '设置页不应再让用户「重启 DSH 后」等某功能');
});
