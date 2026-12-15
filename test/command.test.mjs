/**
 * /toolbox 斜杠命令的契约测试（2026-12-13）。
 *
 * 为什么抽成纯函数再测：命令处理里最容易错的是「开关没落到配置上」和
 * 「status 报的数字跟库里不一致」。这两类如果只靠在真宿主里敲 `/toolbox` 验，
 * 每次都要重启 —— 抽出来就能秒验。
 */
import assert from "node:assert/strict";
import { toolboxCommand } from "../lib/index.js";
import { findDecayCandidates } from "../lib/core/decay.js";

function makeDeps(over = {}) {
  const cfg = { inject: { enabled: true, maxChars: 1800 }, ...(over.inject ? { inject: { enabled: true, maxChars: 1800, ...over.inject } } : {}) };
  const patches = [];
  return {
    deps: {
      getConfig: () => cfg,
      store: { live: () => (over.memories ?? [{ id: "m-1", pinned: true }, { id: "m-2" }]) },
      dataDir: "C:/tmp/toolbox",
      /*
       * 注意 `over.cache !== undefined` 而不是 `over.cache ?? 默认`：
       * 后者会把显式传进来的 null 当成「没传」，于是「cache 为空」这个用例永远测不到
       * （第一版就是这么错的，测试通过得莫名其妙）。
       */
      getContextCache: () => (over.cache !== undefined ? over.cache : { lastInjectChars: 123 }),
      decayModule: { findDecayCandidates },
      applyPatch: (p) => { patches.push(p); Object.assign(cfg, p); },
    },
    patches,
  };
}

let pass = 0;
const fails = [];
function check(name, fn) {
  try { fn(); pass += 1; }
  catch (e) { fails.push({ name, msg: String(e && e.message ? e.message : e) }); }
}

check("status：报出记忆条数与置顶数", () => {
  const { deps } = makeDeps();
  const r = toolboxCommand("", deps);
  assert.equal(r.kind, "success");
  assert.ok(r.text.includes("记忆 2 条（置顶 1）"), "实际：" + r.text);
});

check("status：带上轮注入字数", () => {
  const { deps } = makeDeps();
  assert.ok(toolboxCommand("status", deps).text.includes("上轮实际 123 字"));
});

check("status：cache 为空时不报错、不显示字数", () => {
  const { deps } = makeDeps({ cache: null });
  const r = toolboxCommand("status", deps);
  assert.equal(r.kind, "success");
  assert.ok(!r.text.includes("上轮实际"), "不该凭空编一个数字");
});

check("off：真的把 inject.enabled 写成 false", () => {
  const { deps, patches } = makeDeps();
  const r = toolboxCommand("off", deps);
  assert.equal(r.kind, "success");
  assert.equal(patches.length, 1);
  assert.equal(deps.getConfig().inject.enabled, false);
});

check("on：再打开", () => {
  const { deps } = makeDeps({ inject: { enabled: false } });
  toolboxCommand("on", deps);
  assert.equal(deps.getConfig().inject.enabled, true);
});

check("applyPatch 抛错 → 返回 error 而不是崩溃", () => {
  const { deps } = makeDeps();
  deps.applyPatch = () => { throw new Error("磁盘满了"); };
  const r = toolboxCommand("off", deps);
  assert.equal(r.kind, "error");
  assert.ok(r.text.includes("磁盘满了"), "要带原始原因：" + r.text);
});

check("decay：空库时给出「库是空的」而不是崩", () => {
  const { deps } = makeDeps({ memories: [] });
  const r = toolboxCommand("decay", deps);
  assert.equal(r.kind, "success");
  assert.ok(r.text.length > 0);
});

check("未知参数 → 返回用法提示", () => {
  const { deps } = makeDeps();
  const r = toolboxCommand("whatever", deps);
  assert.equal(r.kind, "error");
  assert.ok(r.text.includes("用法"), "实际：" + r.text);
});

if (fails.length) {
  console.error("✗ /toolbox 命令失败 " + fails.length + "/" + (pass + fails.length));
  for (const f of fails) console.error("  · " + f.name + "\n    " + f.msg);
  process.exit(1);
}
console.log("✓ /toolbox 命令 " + pass + "/" + pass + " 全通过（status/on/off/decay/错误路径）");