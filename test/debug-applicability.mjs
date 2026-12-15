import { applicabilityScore } from "../lib/core/applicability.js";

const aw = { topic: ["代码"], target: ["源码文件"] };
for (const q of ["这段代码怎么优化", "改源码文件时应该注意什么", "今天天气怎么样"]) {
  const a = applicabilityScore(aw, q);
  console.log(JSON.stringify({ q, total: a.total, matched: a.matched, score: a.score }));
}