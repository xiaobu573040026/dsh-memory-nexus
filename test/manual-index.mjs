
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStore } from "../lib/core/memory.js";
import { recall, renderIndexPack, renderRecallPack } from "../lib/core/retrieve.js";
import { estimateTokens } from "../lib/core/text.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

async function run(label, seeds) {
  const dir = path.join(HERE, ".tmp-idx-" + label);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const store = new MemoryStore(dir);
  for (const s of seeds) store.save({ text: s, kind: "fact", trust: "stated", scope: "global" });
  const r = recall(store, "部署 集群 项目 存储 结论", { limit: 8, config: {} });
  const full = renderRecallPack(r).text;
  const index = renderIndexPack(r).text;
  const tF = estimateTokens(full), tI = estimateTokens(index);
  console.log(label + "：" + r.hits.length + " 条 | full " + tF + " | index " + tI +
    " | " + (tF > 0 ? (tI < tF ? "省 " + (100 * (1 - tI / tF)).toFixed(0) + "%" : "反而多 " + (100 * (tI / tF - 1)).toFixed(0) + "%") : "-"));
  fs.rmSync(dir, { recursive: true, force: true });
}

await run("短记忆(20-40字)", [
  "部署目标是阿里云 cn-hangzhou 集群",
  "用户偏好中文回答",
  "结论是 BM25 更可解释",
  "项目路径是 C:/Users/SGY666/Desktop/Note11Tpro",
]);

await run("长记忆(300-600字)", [
  "部署目标是阿里云 cn-hangzhou 集群，使用 k8s 编排，节点数 12。".repeat(8),
  "结论是 BM25 在中文短查询上比向量召回更可解释，因为每条命中都能说出为什么。".repeat(8),
  "项目路径是 C:/Users/SGY666/Desktop/Note11Tpro，所有产物必须落在这个根目录之内。".repeat(8),
  "决定采用追加式 JSONL 存储，不做就地改写，因为一次参数错就等于一次数据丢失。".repeat(8),
]);
