/* perf usage：outputTokens + snapshot.usage（v1.11.0，2026-12-16）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import test from "node:test";
import { readLatestUsage } from "../lib/core/usage-watch.js";
import { createPerf } from "../lib/core/perf.js";

test("readLatestUsage 返回 outputTokens（zstd 帧）", function () {
  if (typeof zlib.zstdCompressSync !== "function") return; // 老 Node 跳过
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-usage-"));
  const file = path.join(dir, "s.zstd");
  const line = JSON.stringify({ type: "assistant/message", data: { usage: { totalTokens: 500, inputTokens: 400, outputTokens: 100, cacheReadTokens: 50 } }, time: "2026-12-16T00:00:00Z" }) + "\n";
  fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(line, "utf8")));
  const got = readLatestUsage({ file: file });
  assert.ok(got, "应读到 usage");
  assert.equal(got.totalTokens, 500);
  assert.equal(got.inputTokens, 400);
  assert.equal(got.outputTokens, 100);
  assert.equal(got.cacheReadTokens, 50);
});

test("perf.snapshot 带 usage（getUsage 注入）；未注入时为 null", function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-perf-usage-"));
  const perf = createPerf({ dataDir: dir, getConfig: () => ({}), logger: null, getUsage: () => ({ totalTokens: 123, inputTokens: 100, outputTokens: 23 }) });
  const s = perf.snapshot({ light: true });
  assert.equal(s.usage.totalTokens, 123);
  assert.equal(s.usage.outputTokens, 23);
  const perf2 = createPerf({ dataDir: dir, getConfig: () => ({}), logger: null });
  assert.equal(perf2.snapshot({ light: true }).usage, null);
});
