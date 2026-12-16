/* 上下文折叠子插件隔离门控（v1.30.0）。 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { surfaceFoldEnabled } from "../lib/core/fold-surface.js";

test("surfaceFoldEnabled：contextObserve 关闭时一律不折，即使 surfaceFold.enabled=true", function () {
  assert.equal(surfaceFoldEnabled(false, true), false, "子插件关了就不折");
  assert.equal(surfaceFoldEnabled(true, true), true, "子插件开且配置开才折");
  assert.equal(surfaceFoldEnabled(true, false), false, "配置关了不折");
  assert.equal(surfaceFoldEnabled(false, false), false);
});

test("surfaceFoldEnabled 已接入 applySurfaceFoldOnStep（源码断言）", function () {
  const root = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const src = fs.readFileSync(path.join(root, "lib", "index.js"), "utf8");
  assert.ok(src.includes("surfaceFoldEnabled(on(\"contextObserve\") !== false,"), "index.js 未把 on 传给折叠门控");
});
