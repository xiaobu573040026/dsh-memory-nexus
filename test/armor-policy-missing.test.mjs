/*
 * /armor/policy 暴露 missing（层缺失）（2026-12-17，v1.64.0）。
 *
 * buildArmorLayers 在层文件缺失时把 missing 挂在返回数组上（layers.js:70 out.missing = missing），
 * /armor/policy 只返回 injectedBytes/injectedLayers（v1.47.0），missing 没带出 ——
 * 层文件缺失时 UI 看不到（与 v1.63.0 的 scenesRefused 同根因：数组属性不进 JSON）。
 * 修法：/armor/policy 加 missing: layered.missing || []；设置页展开政策段时显示。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

test('/armor/policy 返回 missing（数组属性挂载的层缺失列表）', () => {
  const src = fs.readFileSync(new URL('../lib/http/routes.js', import.meta.url), 'utf8');
  const i = src.indexOf('path: P + "/armor/policy"');
  const seg = src.slice(i, i + 1200);
  assert.ok(/missing\s*:/.test(seg), '/armor/policy 应返回 missing');
});

test('设置页显示层缺失时提示', () => {
  const src = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');
  assert.ok(/missing/.test(src) && /层缺失/.test(src), '设置页应显示「层缺失」提示');
});
