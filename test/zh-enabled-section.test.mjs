/*
 * 中文思考开关（zhThinking.enabled）应控制静态 zh-thinking 段（2026-12-17，v1.65.0）。
 *
 * 设置页有「启用中文思考」开关（zhThinking.enabled，描述：关掉后闸门不再介入）。
 * 但 applyZhThinkingSection 的 want 只看 on("zh")（模块开关），不看 zhThinking.enabled ——
 * 关掉开关后静态段（ZH_THINKING_RULES，要求思考用中文）仍在 systemPrompt 里，
 * 与设置页文案 / 头部 pill 的「已关」矛盾。
 * 修法：want = on("zh") !== false && config?.zhThinking?.enabled !== false。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8');

test('applyZhThinkingSection 的 want 读 zhThinking.enabled', () => {
  const i = SRC.indexOf('function applyZhThinkingSection');
  const seg = SRC.slice(i, i + 400);
  assert.ok(/zhThinking/.test(seg), 'applyZhThinkingSection 应读 zhThinking.enabled');
  assert.ok(/const want = .*zhThinking.*enabled.*false/.test(seg), 'want 应包含 zhThinking.enabled !== false: ' + seg.slice(0, 200));
});

test('回归：仍需 on(zh) 模块开关', () => {
  const i = SRC.indexOf('function applyZhThinkingSection');
  const seg = SRC.slice(i, i + 400);
  assert.ok(/on\("zh"\)/.test(seg), 'want 仍应包含 on("zh")');
});
