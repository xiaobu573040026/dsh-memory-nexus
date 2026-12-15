// CLI 回归：不启动宿主，直接跑 bin/toolbox.mjs。
// 用 process.execPath 而不是 "node"，保证跑的是当前这个 Node。
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const CLI = path.join(ROOT, "bin", "toolbox.mjs");
const DATA = path.join(HERE, ".tmp-cli-test");

function run(args) {
  const r = spawnSync(process.execPath, [CLI].concat(args), { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  return { code: r.status, out: String(r.stdout || ""), err: String(r.stderr || "") };
}

test("help 打印用法，且不依赖数据目录", () => {
  const r = run(["help"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /用法/);
  assert.match(r.out, /status/);
  assert.match(r.out, /--dir/);
});

test("version 打印包名与版本", () => {
  const r = run(["version"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /dsh-toolbox/);
  assert.match(r.out, /\d+\.\d+\.\d+/);
});

test("remember 落盘，list 能读到，status 计数对得上", () => {
  fs.rmSync(DATA, { recursive: true, force: true });
  const a = run(["--dir", DATA, "remember", "cli smoke memory alpha", "--kind", "fact", "--trust", "stated"]);
  assert.equal(a.code, 0, a.err);
  assert.match(a.out, /已记下/);
  const b = run(["--dir", DATA, "remember", "cli smoke memory beta", "--kind", "rule"]);
  assert.equal(b.code, 0, b.err);
  const list = run(["--dir", DATA, "list", "--json"]);
  assert.equal(list.code, 0, list.err);
  const parsed = JSON.parse(list.out);
  assert.equal(parsed.total, 2);
  const st = run(["--dir", DATA, "status"]);
  assert.equal(st.code, 0, st.err);
  assert.match(st.out, /2 条/);
});

test("remember 拒绝 verified 无证据（按可信度纪律）", () => {
  const r = run(["--dir", DATA, "remember", "verified without evidence", "--trust", "verified"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /evidence/);
});

test("forget 无 reason 被拒，有 reason 才删", () => {
  const list = run(["--dir", DATA, "list", "--json"]);
  const first = JSON.parse(list.out).shown[0];
  const bad = run(["--dir", DATA, "forget", first.id]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /reason/);
  const good = run(["--dir", DATA, "forget", first.id, "--reason", "smoke test cleanup"]);
  assert.equal(good.code, 0, good.err);
  assert.match(good.out, /软删/);
  const after = JSON.parse(run(["--dir", DATA, "list", "--json"]).out);
  assert.equal(after.total, 1);
});

test("link + graph + export 三步串起来", () => {
  fs.rmSync(DATA, { recursive: true, force: true });
  run(["--dir", DATA, "remember", "alpha node", "--kind", "fact"]);
  run(["--dir", DATA, "remember", "beta node", "--kind", "fact"]);
  const list = JSON.parse(run(["--dir", DATA, "list", "--json"]).out);
  const ids = list.shown.map((m) => m.id);
  const link = run(["--dir", DATA, "link", ids[0], ids[1], "--rel", "related", "--weight", "0.5"]);
  assert.equal(link.code, 0, link.err);
  assert.match(link.out, /已建边/);
  const g = run(["--dir", DATA, "graph", "--json"]);
  const graph = JSON.parse(g.out);
  assert.equal(graph.stats.nodes, 2);
  assert.equal(graph.stats.edges, 1);
  const out = path.join(DATA, "export.md");
  const ex = run(["--dir", DATA, "export", "--format", "markdown", "--out", out]);
  assert.equal(ex.code, 0, ex.err);
  const body = fs.readFileSync(out, "utf8");
  assert.match(body, /Memory Toolbox export/);
  assert.match(body, /alpha node/);
});

test("未知命令给出用法并以 1 退出", () => {
  const r = run(["nonsense-command"]);
  assert.equal(r.code, 1);
  assert.match(r.out, /没有这个命令/);
  assert.match(r.out, /用法/);
});
