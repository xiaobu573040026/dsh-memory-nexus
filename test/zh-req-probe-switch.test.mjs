/*
 * 请求配置探针随开关热生效（2026-12-18，v1.71.0）。
 *
 * v1.69.0 修了 zh-monitor 的一次性挂载，但同一段 if (on("zh")) 里的
 * **请求配置探针**（agent/request 观察 + 10s 定时写 zh-req.json）仍是 apply 一次性挂载：
 * 关掉中文思考模块后钩子还在跑、定时器还在写盘。这是同型缺口的最后一块。
 * 修法：host/hooks/request.js 的 mount 返回 off；index.js 新增 applyZhReqProbeSection()
 * （refreshCaps 调用），关时 clearInterval + 退订，开时重挂。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');

test('applyZhReqProbeSection 存在且被 refreshCaps 调用', () => {
  assert.ok(/function applyZhReqProbeSection\(\)/.test(SRC), '应有 applyZhReqProbeSection');
  const i = SRC.indexOf('function refreshCaps()');
  const seg = SRC.slice(i, i + 1800);
  assert.ok(/applyZhReqProbeSection\(\)/.test(seg), 'refreshCaps 应调用 applyZhReqProbeSection');
});

test('关闭分支 clearInterval + off()', () => {
  const i = SRC.indexOf('function applyZhReqProbeSection()');
  assert.ok(i > 0);
  const seg = SRC.slice(i, i + 2200);
  assert.ok(/clearInterval/.test(seg), '关闭分支应 clearInterval');
  assert.ok(/\.off\(/.test(seg) || /typeof zhReqState\.off === "function"/.test(seg), '关闭分支应调用 off');
});

test('agent/request 的 mount 返回 off disposer', () => {
  const s = fs.readFileSync(new URL('../lib/host/hooks/request.js', import.meta.url), 'utf8');
  assert.ok(/return \{ ok: true, off \}/.test(s), 'mount 应返回 off');
});

test('原一次性块的清理写法（ctx.effect + reqTimer）已不存在', () => {
  /* 判据用「一次性清理写法」而不是「reqProbe.attach」字样 —— 新函数里本来就该有 attach。 */
  assert.ok(!/clearInterval\(reqTimer\)/.test(SRC), '不应再有 apply 内一次性 clearInterval(reqTimer)');
  assert.ok((SRC.match(/applyZhReqProbeSection\(\)/g) || []).length >= 2, '应有定义调用点：refreshCaps + apply 主体');
});
