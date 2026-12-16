#!/usr/bin/env node
/**
 * 字段链路完整性检查（2026-12-13）。
 *
 * 为什么需要：本项目反复出现「半接上」的缺口 —— 一个字段/配置只接了一半，两边都不报错。
 *
 * 已发生的 6 例：
 *   · 5 个配置键：DEFAULT_CONFIG 有，normalizeConfig 没带出来
 *   · budgetRatio：代码有，算在裁剪之后
 *   · metrics 轮转：注释说会轮转，不在轮转列表
 *   · decisionCritical：save 传了，schema 没声明
 *   · expiresAt：字段有，toolbox_remember 没有入口
 *   · /memories：数据有，接口不返回 5 个字段
 *
 * 共同点：**测试用的入口恰好是接上的那半，所以测试永远绿**。
 *
 * 这个脚本对每个记忆字段检查三段链路：
 *   ① 写入默认值 —— makeMemory(input.X) 有对应行
 *   ② 工具入口 —— lib/tools/ 里出现 args?.X（模型能传）
 *   ③ 接口出口 —— index.js 的 /memories 返回里有 X
 *
 * 只报告「有默认值但缺入口或缺出口」的字段 —— 那是真正会让人「想用但用不上」的情况。
 * 纯内部字段（id/hash/deleted 等）不要求工具入口，跳过。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

/**
 * 三段链路的字段分类（第一版没分，报了 9 个里 4 个是误报）：
 *
 *   INTERNAL  —— 纯内部：不要工具入口（createdAt 虽然 makeMemory 收，但**不该让模型伪造创建时间**）
  *                —— 接口出口仍由 /memories 提供（已补）
 *   OUTPUT    —— **只读输出**：由系统写入（useCount / 计数器 / 反馈日志），
 *                模型不该也不能直接传，所以**不要求工具入口**，但**要求接口出口**
 *   （其余）  —— 输入字段：三段都要（默认值 / 工具入口 / 接口出口）
 */
const INTERNAL = new Set(["id", "hash", "deleted", "createdAt", "updatedAt", "source", "palace", "lastUsedAt", "supersededBy", "supersedes"]);
/* v1.17.0：salienceSource 归 OUTPUT —— 它是三写入方（manual/feedback/decay）的溯源标记，
 * 模型不该伪造（伪造 manual 会绕过 decay 保护），但接口必须出口让人看见。 */
const OUTPUT = new Set(["useCount", "usefulCount", "unusefulCount", "lastFeedbackAt", "feedbackLog", "layer", "salienceSource"]);

const memSrc = fs.readFileSync(path.join(ROOT, "lib", "core", "memory.js"), "utf8");
/* 2026-12-14 模块化：工具定义拆到 lib/tools/ 目录，拼接后统一检查。 */
const toolSrc = (function () {
  const dir = path.join(ROOT, "lib", "tools");
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
})();
/*
 * 2026-12-15（audit-main P0）：/memories 路由已搬到 lib/http/routes.js ——
 * 原来读 lib/index.js 切不到这段，memApi 恒空 → 16/16 字段全报「缺接口出口」（纯假红）。
 */
const routeSrc = fs.readFileSync(path.join(ROOT, "lib", "http", "routes.js"), "utf8");

// ① 从 makeMemory 的 return 里抽字段名
const makeStart = memSrc.indexOf("function makeMemory(");
const makeEnd = memSrc.indexOf("\n}", makeStart);
const makeBody = memSrc.slice(makeStart, makeEnd > makeStart ? makeEnd : makeStart + 4000);
const fields = [...new Set([...makeBody.matchAll(/^\s{4}([a-zA-Z][\w]*):/gm)].map((m) => m[1]))].filter((f) => !INTERNAL.has(f));

// ② /memories 的返回块
const memStart = routeSrc.indexOf('path: P + "/memories"');
const memNext = routeSrc.indexOf("path: P +", memStart + 10);
const memApi = memStart >= 0 ? routeSrc.slice(memStart, memNext > memStart ? memNext : memStart + 4000) : "";

const rows = [];
for (const f of fields) {
  const hasDefault = new RegExp("\\b" + f + "\\s*:").test(makeBody);
  const hasToolEntry = OUTPUT.has(f) ? true : new RegExp("args\\??\\." + f + "\\b").test(toolSrc);
  const hasApiOut = new RegExp("\\b" + f + ":").test(memApi);
  rows.push({ field: f, hasDefault, hasToolEntry, hasApiOut });
}

// 只报「有默认值但缺入口或缺出口」
const broken = rows.filter((r) => r.hasDefault && (!r.hasToolEntry || !r.hasApiOut));

if (!broken.length) {
  console.log("✓ 字段链路检查通过（" + fields.length + " 个字段，默认值/工具入口/接口出口三段齐全或合理缺失）");
  process.exit(0);
}

console.log("! 字段链路不完整 " + broken.length + "/" + fields.length + " 个（不阻断，但要意识到）：");
for (const b of broken) {
  const miss = [!b.hasToolEntry ? "工具入口" : null, !b.hasApiOut ? "接口出口" : null].filter(Boolean).join(" + ");
  console.log("  " + b.field.padEnd(20) + "缺 " + miss);
}
console.log("");
console.log("这类缺口两边都不报错，测试也抓不到（测试用的入口恰好是接上的那半）。");
// 只提醒不阻断：有些字段是「只读展示」或「只写不读」，不一定都要三段齐
process.exit(0);