/*
 * /zh/config 保存后是否刷新能力表（2026-12-17，v1.62.0）。
 *
 * 发现：routes.js 里 /config POST 会调用 refreshCaps()（能力表 / 审计开关 / scope 限制），
 * 但 /zh/config POST 只 persistConfig() 不刷新 —— 同类入口行为不一致。
 * 修法：/zh/config POST 后补 d.refreshCaps()（try/catch 保护，失败不影响保存）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';

const SRC = fs.readFileSync(new URL('../lib/http/routes.js', import.meta.url), 'utf8');

test('/zh/config POST 路径调用 refreshCaps（与 /config 一致）', () => {
  const start = SRC.indexOf('/zh/config');
  const seg = SRC.slice(start, start + 2200);
  assert.ok(/refreshCaps/.test(seg), '/zh/config 保存后应调用 refreshCaps');
});

test('/zh/config 的 refreshCaps 有 try/catch 保护（失败不影响保存成功）', () => {
  const start = SRC.indexOf('/zh/config');
  const seg = SRC.slice(start, start + 2200);
  assert.ok(/try \{ if \(typeof d\.refreshCaps === "function"\) d\.refreshCaps\(\); \} catch/.test(seg), '应按 /config 同样的 try/catch 形式');
});
