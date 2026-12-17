/*
 * 中文思考监控随开关立即停/启（2026-12-18，v1.69.0）。
 *
 * 缺口：zh-monitor 只在 apply 里 if (on("zh")) 挂一次。模块或 zhThinking.enabled
 * 关掉后 5s setInterval 仍在写 zh-monitor.json（/zh/status 仍显示「工作中」），
 * 再打开也不重挂 —— 「设置不生效」的又一例。修法：提取 applyZhMonitorSection()
 * 在 refreshCaps 里调用（want = on("zh") && zhThinking.enabled），关时 clearInterval + 退订，
 * 开时重挂；/zh/status 暴露 monitorActive；UI 显示已停止。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';
import { HTTP_PREFIX } from '../lib/core/config.js';

const P = HTTP_PREFIX;

const SRC = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');

test('applyZhMonitorSection 存在且被 refreshCaps 调用', () => {
  assert.ok(/function applyZhMonitorSection\(\)/.test(SRC), '应有 applyZhMonitorSection');
  const i = SRC.indexOf('function refreshCaps()');
  const seg = SRC.slice(i, i + 1500);
  assert.ok(/applyZhMonitorSection\(\)/.test(seg), 'refreshCaps 应调用 applyZhMonitorSection');
});

test('监控关闭分支 clearInterval + off，want 看 zhThinking.enabled', () => {
  const i = SRC.indexOf('function applyZhMonitorSection()');
  const seg = SRC.slice(i, i + 2200);
  assert.ok(/clearInterval/.test(seg), '关闭分支应 clearInterval');
  assert.ok(/\.off/.test(seg), '关闭分支应调用 off（退订）');
  assert.ok(/zhThinking\?\.enabled !== false/.test(seg), 'want 应看 zhThinking.enabled');
});

test('assistant-stream mount 返回 off disposer', () => {
  const s = fs.readFileSync(new URL('../lib/host/hooks/assistant-stream.js', import.meta.url), 'utf8');
  assert.ok(/return \{ ok: true, off \}/.test(s), 'mount 应返回 off');
});

test('/zh/status 返回 monitorActive', () => {
  const r = fs.readFileSync(new URL('../lib/http/routes.js', import.meta.url), 'utf8');
  const i = r.indexOf('path: P + "/zh/status"');
  assert.ok(i > 0);
  const seg = r.slice(i, i + 2400);
  assert.ok(/monitorActive/.test(seg), '/zh/status 应返回 monitorActive');
});

test('UI 读 monitorActive 并显示监控已停止', () => {
  const c = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');
  assert.ok(/monitorActive/.test(c), 'UI 应读 monitorActive');
  assert.ok(/监控已停止/.test(c), 'UI 应提示监控已停止');
});

test('行为：关掉 zhThinking.enabled 后 /zh/status.monitorActive=false，打开恢复 true（无需重启）', async () => {
  const h = await createHarness({ zhThinking: { enabled: true } });
  try {
    const r1 = await h.call(P + '/zh/status');
    assert.equal(r1.status, 200);
    assert.equal(r1.json && r1.json.monitorActive, true, '初始应 active');
    const off = await h.call(P + '/config', { method: 'POST', body: { patch: { zhThinking: { enabled: false } } } });
    assert.ok(off.json && off.json.ok !== false, '关闭应成功: ' + off.text.slice(0, 120));
    const r2 = await h.call(P + '/zh/status');
    assert.equal(r2.json && r2.json.monitorActive, false, '关掉后 monitorActive 应为 false');
    const on = await h.call(P + '/config', { method: 'POST', body: { patch: { zhThinking: { enabled: true } } } });
    assert.ok(on.json && on.json.ok !== false);
    const r3 = await h.call(P + '/zh/status');
    assert.equal(r3.json && r3.json.monitorActive, true, '打开后应立即 active');
  } finally { await h.close(); }
});
