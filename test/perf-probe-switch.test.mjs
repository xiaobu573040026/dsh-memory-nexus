/*
 * 性能探针随开关热生效（2026-12-18，v1.70.0）。
 *
 * 缺口（与 v1.69.0 的 zh-monitor 同型）：
 *   ① perf 事件订阅 + 30s 内存采样只在 apply 时 if (on("perf")) 挂一次 ——
 *      关掉性能模块后仍继续订阅宿主事件、继续采样（设置关了但探针还在跑）。
 *   ② config.perf.probe（设置页「list 探针」）只在 sessionController 就绪那一刻判一次 ——
 *      勾选/取消必须重启 DSH 才生效，界面还写着「重启生效」。
 * 修法：提取 applyPerfSection()（refreshCaps 调用），want = on("perf")；
 *      list 探针 want = want && config.perf.probe === true，安装/还原都在同一函数里。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');

test('applyPerfSection 存在且被 refreshCaps 调用', () => {
  assert.ok(/function applyPerfSection\(\)/.test(SRC), '应有 applyPerfSection');
  const i = SRC.indexOf('function refreshCaps()');
  const seg = SRC.slice(i, i + 1700);
  assert.ok(/applyPerfSection\(\)/.test(seg), 'refreshCaps 应调用 applyPerfSection');
});

test('关闭分支 clearInterval + 退订，且 list 探针看 config.perf.probe', () => {
  const i = SRC.indexOf('function applyPerfSection()');
  assert.ok(i > 0);
  const seg = SRC.slice(i, i + 2600);
  assert.ok(/clearInterval/.test(seg), '关闭分支应 clearInterval');
  assert.ok(/\.offs/.test(seg), '关闭分支应遍历 offs 退订');
  assert.ok(/perf\?\.probe === true/.test(seg), 'list 探针应读 config.perf.probe（热生效）');
});

test('apply 主体不再保留一次性 perf 挂载块', () => {
  assert.ok(!/if \(on\("perf"\)\) \{\n\s*for \(const ev of \["session\/event"/.test(SRC), '原一次性块应已替换为 applyPerfSection()');
});

test('设置页探针文案改为立即生效', () => {
  const c = fs.readFileSync(new URL('../lib/client/11-page-settings.js', import.meta.url), 'utf8');
  assert.ok(!/打开「探针」后重启生效|opened「探针」后重启生效/.test(c), '不应再写「重启生效」');
  assert.ok(/打开「探针」后立即生效/.test(c), '应写「立即生效」');
});
