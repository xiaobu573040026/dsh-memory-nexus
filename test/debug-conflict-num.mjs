import { detectConflict } from "../lib/core/conflict.js";

const a = "上下文窗口改成 100K";
const b = "上下文窗口应该是 1000000";
const r = detectConflict(a, b);
console.log("detectConflict: " + JSON.stringify(r));

// 复现 rawNumbers（复制源码逻辑）
function rawNumbers(text) {
  const cleaned = String(text ?? "")
    .replace(/\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T ]\d{1,2}:\d{1,2}(?::\d{1,2})?)?/g, " ")
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, " ")
    .replace(/[A-Za-z_][\w-]*\d+[\w-]*/g, " ")
    .replace(/\b[0-9a-f]{7,}\b/gi, " ")
    .replace(/\d+(?:\.\d+)?\/\d+(?:\.\d+)?/g, " ")
    .replace(/[A-Za-z]:\\[^\s]*/g, " ");
  const list = cleaned.match(/\d+(?:\.\d+)?/g) ?? [];
  return [...new Set(list)];
}
console.log("rawNumbers(a): " + JSON.stringify(rawNumbers(a)));
console.log("rawNumbers(b): " + JSON.stringify(rawNumbers(b)));
console.log("cleaned(a): " + JSON.stringify(rawNumbers("x") && String(a).replace(/[A-Za-z_][\w-]*\d+[\w-]*/g, " ")));