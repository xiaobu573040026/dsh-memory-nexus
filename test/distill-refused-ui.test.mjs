/*
 * /distill 的 refused 暴露（2026-12-17，v1.63.0）。
 *
 * v1.57.0 的 buildScenes 质量门禁把 refused 挂在返回数组的属性上（created.refused），
 * 但 JSON 序列化会丢掉数组的非索引属性 —— /distill 路由返回 { ok, scenes, profile } 时 refused 消失，
 * 治理页只看 scenes.length，用户永远看不到「门禁拒绝了哪些 tag」。
 * 修法：路由里带 scenesRefused: scenes.refused || []；治理页 flash 显示门禁跳过信息。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

test('/distill 路由响应带 scenesRefused（不让数组属性在 JSON 中丢失）', () => {
  const src = fs.readFileSync(new URL('../lib/http/routes.js', import.meta.url), 'utf8');
  const i = src.indexOf('path: P + "/distill"');
  const seg = src.slice(i, i + 1800);
  assert.ok(/scenesRefused/.test(seg), '/distill 应返回 scenesRefused');
});

test('治理页 distill flash 显示门禁跳过信息', () => {
  const src = fs.readFileSync(new URL('../lib/client/10-page-governance.js', import.meta.url), 'utf8');
  assert.ok(/scenesRefused/.test(src), '治理页应读取 scenesRefused');
  assert.ok(/质量门禁|门禁/.test(src), '治理页应提示门禁跳过');
});
