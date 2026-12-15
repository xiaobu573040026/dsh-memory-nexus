
import fs from "node:fs";
import zlib from "node:zlib";
import { findSessionFile } from "../lib/core/session-log.js";

const f = findSessionFile({ cwd: "C:\\Users\\SGY666\\Desktop\\Note11Tpro" });
const buf = fs.readFileSync(f.file);
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const offs = [];
for (let i = 0; i + 4 <= buf.length; i += 1) {
  if (buf[i] === MAGIC[0] && buf[i+1] === MAGIC[1] && buf[i+2] === MAGIC[2] && buf[i+3] === MAGIC[3]) offs.push(i);
}
let text = "";
for (let k = 0; k < offs.length; k += 1) {
  const s = offs[k], e = k + 1 < offs.length ? offs[k + 1] : buf.length;
  try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { /* 坏帧跳过：帧被截断时解压会抛，跳过继续解下一帧 */ }
}
const rows = text.split("\n").filter((l) => l.trim().startsWith("{")).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

const am = rows.filter((r) => r.type === "assistant/message");
console.log("assistant/message 条数:", am.length);
if (am.length) {
  const d = am[am.length - 1].data;
  console.log("data 键:", Object.keys(d).join(", "));
  console.log("usage =", JSON.stringify(d.usage));
  console.log("stream =", JSON.stringify(d.stream).slice(0, 160));
}
const rc = rows.filter((r) => r.type === "request/context");
console.log("\nrequest/context 条数:", rc.length, "| 最后:", JSON.stringify(rc[rc.length-1]?.data));
const rh = rows.filter((r) => r.type === "request/header");
if (rh.length) {
  const h = rh[rh.length-1].data;
  console.log("\nrequest/header 键:", Object.keys(h).join(", "));
  console.log("config:", JSON.stringify(h.header?.config));
  console.log("tools 数:", Array.isArray(h.header?.tools) ? h.header.tools.length : "?");
  console.log("reason:", h.reason);
}
const tr = rows.filter((r) => r.type === "tool/result");
if (tr.length) {
  const d = tr[tr.length-1].data ?? {};
  console.log("\ntool/result 键:", Object.keys(d).join(", "));
  console.log("样例:", JSON.stringify(d).slice(0, 260));
}
const tm = rows.filter((r) => r.type === "turn/start");
console.log("\nturn/start 条数:", tm.length);
