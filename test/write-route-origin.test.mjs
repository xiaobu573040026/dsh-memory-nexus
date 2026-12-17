/*
 * 写路由的 sameOrigin 守卫审计（2026-12-17，v1.66.0）。
 *
 * 26 条路由扫描：唯一带写语义却缺 sameOrigin 检查的是 /perf/audit（POST force 重扫、写 perf-audit.json 缓存）。
 * GET 路由（/perf /armor /health …）跨源只读是有意为之（面板在 DSH web 内跨端口取数），写路由必须挡。
 * 修法：/perf/audit 开头补 if (!sameOrigin(req)) return json(res, 403, ...)，与 /fold、/memory 同形。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { createHarness } from './harness.mjs';
import { HTTP_PREFIX } from '../lib/core/config.js';

const P = HTTP_PREFIX;

test('/perf/audit 段包含 sameOrigin 守卫', () => {
  const src = fs.readFileSync(new URL('../lib/http/routes.js', import.meta.url), 'utf8');
  const i = src.indexOf('path: P + "/perf/audit"');
  assert.ok(i > 0);
  const seg = src.slice(i, i + 700);
  assert.ok(/sameOrigin\(req\)/.test(seg), '/perf/audit 必须有 sameOrigin 检查');
});

test('跨源 POST /perf/audit 返回 403', async () => {
  const h = await createHarness();
  try {
    const r = await h.call(P + '/perf/audit', { method: 'POST', body: { force: true }, headers: { origin: 'https://evil.example' } });
    assert.equal(r.status, 403, '跨源应 403，实际 ' + r.status);
  } finally { await h.close(); }
});

test('同源 POST /perf/audit 正常返回 200', async () => {
  const h = await createHarness();
  try {
    const r = await h.call(P + '/perf/audit', { method: 'POST', body: { force: true } });
    assert.equal(r.status, 200, '同源应正常，实际 ' + r.status);
    assert.ok(r.json && typeof r.json.ok === 'boolean', '应返回对象');
  } finally { await h.close(); }
});
