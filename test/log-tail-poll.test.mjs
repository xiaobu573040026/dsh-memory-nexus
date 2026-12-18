// v1.92.0 性能回归：/state 读文件走尾部窗口 + 客户端共享单例轮询 + perf 内置 root
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJsonl } from "../lib/core/store.js";
import { readMetrics } from "../lib/core/metrics.js";
import { packageRoots, resolvePackageDir } from "../lib/core/perf/scan.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("readJsonl(maxLines) 只读尾部：rows 取末 N 行、total 是整文件行数", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-tail-"));
  try {
    const file = path.join(dir, "x.jsonl");
    const rows = Array.from({ length: 10 }, (_, i) => JSON.stringify({ i }));
    fs.writeFileSync(file, rows.join("\n") + "\n", "utf8");
    const out = readJsonl(file, { maxLines: 3 });
    assert.deepEqual(out.rows.map((r) => r.i), [7, 8, 9]);
    assert.equal(out.total, 10);
    assert.equal(out.skipped, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readMetrics(limit) 走尾部读，total 不被 limit 封顶", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-metrics-"));
  try {
    const rows = Array.from({ length: 12 }, (_, i) => JSON.stringify({ at: "2026-12-19T00:00:00Z", turn: i }));
    fs.writeFileSync(path.join(dir, "metrics.jsonl"), rows.join("\n") + "\n", "utf8");
    const out = readMetrics(dir, { limit: 5 });
    assert.equal(out.rows.length, 5);
    assert.equal(out.rows[4].turn, 11);
    assert.equal(out.total, 12);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("perf scan 能解析 DSH 安装目录内置的 @deepseek-ai/* 包（0.3.0-rc.4 兼容）", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-builtin-"));
  const resources = path.join(tmp, "resources");
  const pkgDir = path.join(resources, "app.asar", "dsh", "node_modules", "@deepseek-ai", "dsh-base");
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: "@deepseek-ai/dsh-base", version: "0.0.0" }), "utf8");
  const old = process.resourcesPath;
  process.resourcesPath = resources;
  try {
    const profileDir = path.join(tmp, "profile");
    const roots = packageRoots(profileDir);
    assert.ok(roots.length >= 2, "应包含内置 root: " + roots.length);
    const dir = resolvePackageDir(profileDir, "@deepseek-ai/dsh-base");
    assert.ok(dir && dir.endsWith("dsh-base"), "内置包应能解析: " + dir);
  } finally {
    if (old === undefined) delete process.resourcesPath;
    else process.resourcesPath = old;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("客户端轮询是单例 + 数据引用不变时不重渲染 + 页面隐藏不轮询（v1.92.0）", () => {
  const src = fs.readFileSync(path.join(ROOT, "lib", "client", "03-fetch.js"), "utf8");
  assert.ok(src.includes("var SUBS = [];"));
  assert.ok(src.includes("var POLL_TIMER = null;"));
  assert.equal((src.match(/setInterval\(pollTick, POLL_MS\)/g) || []).length, 1, "只能有一个全局轮询定时器");
  assert.ok(src.includes("document.addEventListener(\"visibilitychange\""));
  assert.ok(src.includes("if (prev.kind === \"ready\" && prev.data === d) return prev;"));
  const bundle = fs.readFileSync(path.join(ROOT, "lib", "client.js"), "utf8");
  assert.ok(bundle.includes("var POLL_TIMER = null;"));
});
