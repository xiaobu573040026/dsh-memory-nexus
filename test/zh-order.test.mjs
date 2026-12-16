/**
 * 中文思考段的位置契约（2026-12-15 加）。
 *
 * 事故：用户报「现在好像所有都是英文思考」。根因不是文案，是 order：
 *   · 本仓库自己的契约（test/section-order.test.mjs 首段）：
 *     「order 排在宿主段落之前 → recency 打折 → 规则被忽略，而且不会有任何报错」；
 *   · 中文思考段却一直用 order: 10（最前）。
 *   · 3.83 起「静态层覆盖则 pre-step 不再补短版」（去重本身对），静态层成了唯一通道。
 * 一条被 recency 冲淡的约束，成了唯一约束 —— 表现就是全英文思考。
 *
 * 这里把「必须在最后」写成断言，防止有人再为了「更靠前更醒目」把它挪回去。
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const { createHarness } = await import(pathToFileURL(path.join(ROOT, "test", "harness.mjs")).href);

test("中文思考段排在所有段落的最末（order 最大）", async () => {
  const h = await createHarness({});
  try {
    const zh = h.sections.find((s) => /:zh-thinking$/.test(s.name));
    assert.ok(zh, "中文思考段没注册");
    const others = h.sections.filter((s) => s !== zh);
    const maxOther = Math.max(...others.map((s) => Number(s.order) || 0));
    assert.ok(
      Number(zh.order) > maxOther,
      "中文思考段 order=" + zh.order + "，其它段最大 " + maxOther + " —— 必须排在最后（recency）",
    );
  } finally { await h.close(); }
});

test("probe 重启时清掉上一进程的 error / order（不再有僵尸错误）", async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, "lib", "host", "probe.js")).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "toolbox-probe-"));
  try {
    fs.writeFileSync(path.join(dir, "boot-probe.json"), JSON.stringify({
      error: "Cannot access 'streak' before initialization",
      order: 10,
      stage: "old",
    }), "utf8");
    const probe = mod.createProbe({ dataDir: dir, packageRoot: ROOT });
    probe.resetForBoot();
    const snap = probe.snapshot();
    assert.equal(snap.error, null, "error 必须被清（否则旧错误会被当成本次事实）");
    assert.equal(snap.order, null, "order 也必须被清");
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* noop */ }
  }
});

test("G13：面板与台账不再声称宿主不提供 llm/stream（v1.24.0 订正）", function () {
  const panel = fs.readFileSync(path.join(ROOT, "lib", "client", "11-page-settings.js"), "utf8");
  const hook = fs.readFileSync(path.join(ROOT, "lib", "host", "hooks", "llm-stream.js"), "utf8");
  assert.equal(panel.includes("不提供 llm/stream 钩子"), false, "面板仍有过期断言");
  assert.equal(panel.includes("永远不触发的闸门"), false, "面板仍有过期断言");
  assert.equal(hook.includes("当前宿主零触发"), false, "台账仍有过期断言");
});
