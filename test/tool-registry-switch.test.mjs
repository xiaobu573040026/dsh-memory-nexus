/*
 * 工具随模块开关即时装卸（2026-12-18，v1.73.0）。
 *
 * 缺口：工具注册只在 tools 服务就绪那一刻按 on(owner) 过滤一次 ——
 *   启动时模块是关的 → 该模块的工具被 continue 跳过，根本没注册；
 *   用户之后在面板打开模块 → 工具不出现，必须重启 DSH。
 *   （反方向「关掉后仍可调用」在 2026-12-14 已用执行期 guard 堵住，数据不会写坏。）
 * 宿主签名（已核实，dsh-tools/lib/index.js:474）：register(tool) 返回精确的 disposer，
 *   调用即注销该工具。所以可以按开关动态装卸。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createToolRegistry } from '../lib/core/tool-registry.js';
import { createHarness } from './harness.mjs';
import { HTTP_PREFIX } from '../lib/core/config.js';

/* 假的宿主 tools service：模拟 register 返回 disposer、disposer 调用即注销。 */
function fakeHost() {
  const live = new Map();
  const log = [];
  const register = (def) => {
    log.push(['register', def.name]);
    live.set(def.name, def);
    return () => { log.push(['dispose', def.name]); live.delete(def.name); };
  };
  return { live, log, register };
}

const defs = [
  { name: 'toolbox_ctx', owner: 'core' },
  { name: 'toolbox_remember', owner: 'memory' },
  { name: 'toolbox_recall', owner: 'memory' },
  { name: 'toolbox_zh_status', owner: 'zh' },
];
const isOn = (enabled) => (owner) => owner === 'core' || enabled.has(owner);

test('启动时模块关着：该模块工具不在表里，core 工具照常注册', () => {
  const host = fakeHost();
  const reg = createToolRegistry({ register: host.register });
  const r = reg.sync(defs, isOn(new Set()));
  assert.deepEqual([...host.live.keys()], ['toolbox_ctx']);
  assert.deepEqual(r.skipped.map((s) => s.name).sort(), ['toolbox_recall', 'toolbox_remember', 'toolbox_zh_status']);
});

test('打开模块：工具立即出现，无需重启', () => {
  const host = fakeHost();
  const reg = createToolRegistry({ register: host.register });
  reg.sync(defs, isOn(new Set()));
  reg.sync(defs, isOn(new Set(['memory'])));
  assert.deepEqual([...host.live.keys()].sort(), ['toolbox_ctx', 'toolbox_recall', 'toolbox_remember']);
});

test('关掉模块：disposer 被调用，工具立即从表里消失', () => {
  const host = fakeHost();
  const reg = createToolRegistry({ register: host.register });
  reg.sync(defs, isOn(new Set(['memory', 'zh'])));
  assert.equal(host.live.size, 4);
  reg.sync(defs, isOn(new Set()));
  assert.deepEqual([...host.live.keys()], ['toolbox_ctx']);
  assert.ok(host.log.some(([op, n]) => op === 'dispose' && n === 'toolbox_remember'), '应调用 disposer');
});

test('重复 sync 是幂等的：不会重复 register，也不会重复 dispose', () => {
  const host = fakeHost();
  const reg = createToolRegistry({ register: host.register });
  reg.sync(defs, isOn(new Set(['memory'])));
  const before = host.log.length;
  reg.sync(defs, isOn(new Set(['memory'])));
  reg.sync(defs, isOn(new Set(['memory'])));
  assert.equal(host.log.length, before, '状态未变时不应有 register/dispose 调用');
});

test('某个工具 register 抛错：只记 failed，不影响其它工具', () => {
  const host = fakeHost();
  const register = (def) => { if (def.name === 'toolbox_recall') throw new Error('duplicate'); return host.register(def); };
  const reg = createToolRegistry({ register });
  const r = reg.sync(defs, isOn(new Set(['memory'])));
  assert.deepEqual(r.failed.map((f) => f.name), ['toolbox_recall']);
  assert.deepEqual([...host.live.keys()].sort(), ['toolbox_ctx', 'toolbox_remember']);
});

test('onFirstRegister 对每个工具只触发一次（声明台账不重复登记）', () => {
  const host = fakeHost();
  const firsts = [];
  const reg = createToolRegistry({ register: host.register, onFirstRegister: (d) => firsts.push(d.name) });
  reg.sync(defs, isOn(new Set(['memory'])));
  reg.sync(defs, isOn(new Set()));
  reg.sync(defs, isOn(new Set(['memory'])));
  assert.equal(firsts.filter((n) => n === 'toolbox_remember').length, 1, '重开后不应再次触发');
});

test('index.js：onReady 不再按开关跳过注册，改由 applyToolRegistrationSection 装卸（refreshCaps 内）', () => {
  const src = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');
  assert.ok(/function applyToolRegistrationSection\(\)/.test(src), '应有 applyToolRegistrationSection');
  const i = src.indexOf('function refreshCaps()');
  const seg = src.slice(i, i + 2400);
  assert.ok(/applyToolRegistrationSection\(\)/.test(seg), 'refreshCaps 应调用它');
  assert.ok(!/registration\.skipped\.push\(\{ name: definition\.name, owner: owner \}\);\s*continue;/.test(src), '注册期不应再 continue 跳过');
  assert.ok(/子插件「" \+ owner \+ "」已在面板关闭/.test(src), '执行期 guard 应保留为第二道防线');
});
/* 集成：走真实 apply() + 真 HTTP /config 路由，只有宿主 tools 服务是假的（disposer 语义已对齐真宿主）。 */
const namesOfOwner = (defs, owner) => defs.filter((d) => (d.owner || 'core') === owner).map((d) => d.name).sort();

test('集成：启动时 memory 关着 → 面板打开 → 工具立即注册；再关掉 → 立即注销（无需重启）', async () => {
  const h = await createHarness({ modules: { memory: false } });
  try {
    /* 对照组：除 memory 以外的已注册工具，开关 memory 前后必须完全不变。
     * （harness 默认配置下只有 contextObserve/inject/graph 三类共 4 个工具就绪 —— 改动前后一致，是夹具的既有现象。） */
    const othersBefore = h.toolDefs.map((d) => d.name).filter((n) => !namesOfOwner(h.toolDefs, 'memory').includes(n)).sort();
    assert.ok(othersBefore.length > 0, '应有不受 memory 开关影响的工具作为对照组');
    assert.deepEqual(namesOfOwner(h.toolDefs, 'memory'), [], '启动时 memory 关着，其工具不应在表里');
    const on = await h.call(HTTP_PREFIX + '/config', { method: 'POST', body: { patch: { modules: { memory: true } } } });
    assert.ok(on.json && on.json.ok !== false, '打开 memory 应成功: ' + on.text.slice(0, 120));
    const memoryOn = namesOfOwner(h.toolDefs, 'memory');
    assert.ok(memoryOn.length > 0 && memoryOn.includes('toolbox_remember'), '打开后 memory 工具应立即出现，实际: ' + memoryOn.join(','));
    assert.deepEqual(h.toolDefs.map((d) => d.name).filter((n) => !memoryOn.includes(n)).sort(), othersBefore, '其它工具不受影响');
    const off = await h.call(HTTP_PREFIX + '/config', { method: 'POST', body: { patch: { modules: { memory: false } } } });
    assert.ok(off.json && off.json.ok !== false, '关闭 memory 应成功');
    assert.deepEqual(namesOfOwner(h.toolDefs, 'memory'), [], '关掉后 memory 工具应立即从表里消失');
    assert.deepEqual(h.toolDefs.map((d) => d.name).sort(), othersBefore, '关掉 memory 后工具表应回到启动时的样子');
  } finally { await h.close(); }
});
