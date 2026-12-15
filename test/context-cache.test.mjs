/* contextCache 跨实例共享槽（2026-12-15）。 */
import assert from "node:assert/strict";
import test from "node:test";
import { CONTEXT_CACHE_KEY, readContextCache, writeContextCache } from "../lib/core/context-cache.js";

test("contextCache 共享：写入后另一读方拿得到", function () {
  const saved = globalThis[CONTEXT_CACHE_KEY];
  try {
    const cache = { summary: { available: true }, at: "2026-12-15T00:00:00.000Z" };
    writeContextCache(cache);
    assert.equal(readContextCache(null), cache);
    const other = { summary: { available: true }, at: "later" };
    writeContextCache(other);
    assert.equal(readContextCache(null), other, "后写的应生效（最新实例胜）");
  } finally {
    if (saved === undefined) delete globalThis[CONTEXT_CACHE_KEY];
    else globalThis[CONTEXT_CACHE_KEY] = saved;
  }
});

test("contextCache 共享：槽未写时回退 fallback", function () {
  const saved = globalThis[CONTEXT_CACHE_KEY];
  try {
    delete globalThis[CONTEXT_CACHE_KEY];
    assert.equal(readContextCache(null), null);
    assert.equal(readContextCache("local"), "local");
  } finally {
    if (saved !== undefined) globalThis[CONTEXT_CACHE_KEY] = saved;
  }
});
