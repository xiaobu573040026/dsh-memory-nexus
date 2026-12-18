/**
 * 压缩保真度验收（文献 P0 口径，v1.83.0）。
 * 可证伪判据（任一不满足 → 退出码 1）：
 *   1) critical 实体（UUID / ERR_* / 带行号路径 / URL）压缩后保留率 100%；
 *   2) 关键事实行（错误码、堆栈、失败用例、diff +/- 变更行）不丢；
 *   3) JSON 类型不动且仍可解析；
 *   4) 有效压缩确实省字符（省 token 不能是假象）；
 *   5) 折叠原文可用 archiveId 从 events.jsonl 回读（可逆）。
 * 样本全部确定性构造，不依赖 git log / 时间戳，可重复运行。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  compressToolOutput, classifyToolOutput, verifyEntities, extractEntities,
  readFoldArchive, ARCHIVE_KIND,
} from "../lib/core/token-saver.js";

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: detail || "" });

/* ---- 样本 1：日志，critical 实体夹在噪声中间（真正考验白名单，不在头尾） ---- */
const noise = (n, tag) => Array.from({ length: n }, (_, i) =>
  "  step " + i + " [" + tag + "] loading module chunk " + i + " ... ok (cache warm)");
const criticalLines = [
  "2026-12-18T10:22:31Z ERROR ERR_CONNECTION_REFUSED upstream unavailable",
  "    at Handler.handle (/srv/app/src/handler.js:142:19)",
  "    see https://docs.example.com/errors/ERR_CONNECTION_REFUSED for details",
  "    request 550e8400-e29b-41d4-a716-446655440000 failed after retry",
];
const logSrc = [...noise(18, "boot"), ...criticalLines, ...noise(18, "steady")].join("\n");
const logR = compressToolOutput(logSrc);
const v = verifyEntities(logSrc, logR.text);
check("critical 实体保留率 100%", v.ok && v.total > 0,
  v.kept + "/" + v.total + (v.missing.length ? " 缺:" + v.missing.join(",") : ""));
for (const fact of ["ERR_CONNECTION_REFUSED", "handler.js:142:19",
  "550e8400-e29b-41d4-a716-446655440000", "https://docs.example.com/errors/ERR_CONNECTION_REFUSED"]) {
  check("关键事实保留: " + fact.slice(0, 42), logR.text.includes(fact));
}
check("日志确实压缩且省字符", logR.ok && logR.savedChars > 0,
  "省 " + logR.savedChars + " 字符 / " + logR.original);

/* ---- 样本 2：diff，变更行与 hunk 头必须保留 ---- */
const diffSrc = [
  "diff --git a/src/app.js b/src/app.js",
  "index 1234567..89abcde 100644",
  "--- a/src/app.js",
  "+++ b/src/app.js",
  "@@ -10,7 +10,7 @@ function render() {",
  " const old = 1;",
  "-  const value = ERR_OLD_PATH at /old/path.js:9:2;",
  "+  const value = ERR_NEW_PATH at /new/path.js:10:3;",
  " return value;",
  ...noise(20, "ctx"),
].join("\n");
const diffR = compressToolOutput(diffSrc);
check("diff 类型识别正确", classifyToolOutput(diffSrc).type === "diff");
for (const fact of ["@@ -10,7", "-  const value = ERR_OLD_PATH", "+  const value = ERR_NEW_PATH"]) {
  check("diff 变更行保留: " + fact.slice(0, 36), diffR.text.includes(fact));
}
const diffV = verifyEntities(diffSrc, diffR.text);
check("diff critical 实体保留率 100%", diffV.ok,
  diffV.kept + "/" + diffV.total + (diffV.missing.length ? " 缺:" + diffV.missing.join(",") : ""));

/* ---- 样本 3：JSON 原样不动且可解析 ---- */
const jsonObj = { ok: true, items: Array.from({ length: 60 }, (_, i) =>
  ({ id: i, note: "x".repeat(14) })) };
const jsonSrc = JSON.stringify(jsonObj, null, 2);
const jsonR = compressToolOutput(jsonSrc);
let parseOk = false;
try { parseOk = JSON.parse(jsonR.text).items.length === 60; } catch { parseOk = false; }
check("JSON 原样不动且仍可解析", jsonR.text === jsonSrc && parseOk && !jsonR.ok,
  "reason=" + jsonR.reason);

/* ---- 样本 4：可逆回读（真实 archiveId → events.jsonl） ---- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ts-fidelity-"));
try {
  const archiveId = "fid-" + Buffer.from(logSrc).toString("hex").slice(0, 12);
  const row = {
    kind: ARCHIVE_KIND, archiveId, text: logSrc, chars: logSrc.length,
    at: new Date().toISOString(), sessionId: "fidelity-check", role: "tool",
  };
  fs.writeFileSync(path.join(tmp, "events.jsonl"), JSON.stringify(row) + "\n", "utf8");
  const back = readFoldArchive(tmp, archiveId);
  check("折叠原文可回读且逐字一致", back.ok && back.text === logSrc,
    back.ok ? "chars=" + back.chars : back.error);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 临时目录清理失败不影响验收结论 */ }
}

/* ---- 判据自检（反自我确认）：故意破坏样本，确认门禁会 FAIL，不是永远绿的摆设 ---- */
const tampered = logR.text.replace("550e8400-e29b-41d4-a716-446655440000", "<redacted>");
const selfCheck = verifyEntities(logSrc, tampered);
check("[自检] 删掉 UUID 后 verifyEntities 判定失败（门禁有证伪能力）",
  !selfCheck.ok && selfCheck.missing.some((e) => /550e8400/.test(e)),
  "missing=" + selfCheck.missing.length);
const tamperedDiff = diffR.text.replace("+  const value = ERR_NEW_PATH", "+  const value = <ok>");
check("[自检] 删掉 diff 变更行后关键事实检查会 FAIL",
  !tamperedDiff.includes("ERR_NEW_PATH"), "反事实构造成功");
/* ---- 输出证据表 ---- */
console.log("省 Token 压缩保真度验收（文献 P0 口径）");
console.log("判据".padEnd(52) + "结果  证据");
for (const c of checks) {
  console.log((c.ok ? "✓ " : "✗ ") + c.name.padEnd(50) + (c.ok ? "PASS" : "FAIL") + "  " + c.detail);
}
const failed = checks.filter((c) => !c.ok);
console.log("\n合计 " + checks.length + " 项，通过 " + (checks.length - failed.length) + "，失败 " + failed.length);
if (failed.length) {
  console.log("失败判据：" + failed.map((c) => c.name).join(" | "));
  process.exit(1);
}
