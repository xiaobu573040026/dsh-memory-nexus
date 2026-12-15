/*
 * 能力事实回填用例（2026-12-14 修假降级时加）。
 *
 * **这一条守的是一个真踩过的坑**：hostFacts 初始化全是 false，
 * 但我只在 systemPrompt 一处回填过，导致 webServer / sessionController / slots
 * 明明注入成功却永远是 false —— 面板上「面板」「性能体检」显示降级/不可用，
 * 用户以为是宿主不兼容，其实是我的账没记。
 *
 * 判据很朴素：**谁声明了「我一开始是 false」，谁就必须有地方把它置 true。**
 * 只有一个例外：真·本版本不存在的能力（llmStream）允许一直 false。
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = fs.existsSync(path.join(HERE, "..", "lib", "index.js")) ? path.join(HERE, "..") : process.cwd();
const SRC = fs.readFileSync(path.join(ROOT, "lib", "index.js"), "utf8");

/* 本版本 DSH 确实没有的能力：允许一直是 false，但必须有注释说明。 */
const KNOWN_ABSENT = new Set(["llmStream", "commands"]);

function declaredFacts() {
  const block = SRC.slice(SRC.indexOf("const hostFacts = {"), SRC.indexOf("};", SRC.indexOf("const hostFacts = {")));
  const out = {};
  for (const m of block.matchAll(/^\s{4}(\w+): (true|false),/gm)) out[m[1]] = m[2] === "true";
  return out;
}

test("hostFacts 每个声明为 false 的能力，都要有地方把它置 true（除非本版本确实没有）", function () {
  const facts = declaredFacts();
  const asserted = new Set([...SRC.matchAll(/hostFacts\.(\w+) = true/g)].map((m) => m[1]));
  const orphans = [];
  for (const [k, v] of Object.entries(facts)) {
    if (v) continue;
    if (KNOWN_ABSENT.has(k)) continue;
    if (!asserted.has(k)) orphans.push(k);
  }
  assert.deepEqual(orphans, [], "这些能力声明为 false 但从来没有被置 true（会显示成假降级）：" + orphans.join(", "));
});

test("注入成功的回调里必须回填对应事实", function () {
  /*
   * 2026-12-14 模块化后，注入点搬到了 lib/host/services/，回填仍在 index.js 的 onReady 回调里。
   * 这条测试同时守两件事：
   *   ① 架构约束 —— inject 只能出现在 host 层（modules/index 不许直接 inject）
   *   ② 事实回填 —— 每个 mount 的 onReady 里必须有 hostFacts.<field> = true
   */
  const SVC_DIR = path.join(ROOT, "lib", "host", "services");
  const svcSrc = fs.readdirSync(SVC_DIR)
    .filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(SVC_DIR, f), "utf8"))
    .join("\n");

  const pairs = [
    ["systemPrompt", "systemPrompt", "mountSystemPrompt"],
    ["sessionController", "sessionController", "mountSessionController"],
    ["webServer", "webServer", "mountWebServer"],
  ];
  for (const [svc, field, mountFn] of pairs) {
    /* ① 注入点必须在 host/services 层 */
    assert.ok(svcSrc.includes('ctx.inject(["' + svc + '"]'),
      svc + " 没有在 lib/host/services/ 里注入（架构约束：inject 只能出现在 host 层）");
    /* ② index.js 里不许再直接 inject 这个服务 */
    assert.equal(SRC.indexOf('ctx.inject(["' + svc + '"]'), -1,
      svc + " 仍在 index.js 里直接 inject（应改用 host/services 适配器）");
    /* ③ 事实回填必须在 mount 的 onReady 回调里 */
    const at = SRC.indexOf(mountFn + "(ctx");
    assert.ok(at > 0, "找不到 " + mountFn + " 的调用点");
    const window = SRC.slice(at, at + 900);
    assert.ok(window.includes("hostFacts." + field + " = true"),
      mountFn + " 的 onReady 里没有回填 hostFacts." + field + "（会导致假降级）");
  }
});
test("apply 末尾要再 refresh 一次，否则 /state 读到的是旧能力表", function () {
  assert.ok(/apply-end-caps/.test(SRC), "缺少 apply-end 的 refreshCaps 调用");
});

test("降级原因要说人话，不能只丢技术名", function () {
  const caps = fs.readFileSync(path.join(ROOT, "lib", "core", "capabilities.js"), "utf8");
  assert.ok(/OPTIONAL_NOTE/.test(caps), "缺少 OPTIONAL_NOTE 人话映射");
  for (const key of ["llmStream", "sessionController", "slots"]) {
    assert.ok(caps.indexOf(key + ":") > 0, key + " 没有对应的人话说明");
  }
});