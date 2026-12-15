
import { llmRerank } from "../lib/core/rerank.js";
import { estimateTokens } from "../lib/core/text.js";

const q = "对话卡住了怎么办";
const cands = [
  { id: "m1", text: "模型上下文被设成 100K，导致会话报 400 prompt_too_long" },
  { id: "m2", text: "用户要求 DSH 插件支持上下文无限化、上下文满后自动恢复" },
  { id: "m3", text: "bge-m3 返回 1024 维向量，缓存 embeddings.jsonl" },
  { id: "m4", text: "DSH 的 compaction 会失败：压缩请求本身也超限，于是卡死" },
  { id: "m5", text: "用户偏好中文回答，代码注释也要中文" },
];
console.log("查询:", q);
console.log("原始顺序:");
for (const c of cands) console.log("  " + c.id + "  " + c.text.slice(0, 44));

const t0 = Date.now();
const out = await llmRerank(q, cands);
const t1 = Date.now();
if (!out) { console.log("\n✗ rerank 不可用（LLM 调用失败）"); }
else {
  console.log("\n重排后（" + (t1 - t0) + "ms，剩 " + out.length + " 条）:");
  for (const c of out) console.log("  " + c.id + "  " + c.text.slice(0, 44));
}
