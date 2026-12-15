/**
 * 向量层：调上游 embeddings + 磁盘缓存 + 余弦相似度。
 *
 * 为什么需要它（这是 mem0 真正比我们强的那一项）：
 *   toolbox 原来只有词面 BM25。它抓不到「意思相近但用词不同」——
 *   用户记了「部署目标是阿里云」，三个月后问「服务器在哪」，BM25 一个词都不命中。
 *   实测：查「上下文无限」时，库里「上下文应接近无限并支持跨项目」那条要 3 个词命中 2 个才进结果，
 *   而「会话太长了怎么办」这种换个说法的问法，覆盖率 0，直接 0 条。
 *
 * 本机的 embedding 从哪来：
 *   网关 wb2api 的 /v1/embeddings 端点。默认关闭（features.embeddings_enabled=false），
 *   2026-12-12 打开后可用，上游只支持 bge-m3（多语言，1024 维，中文效果好）。
 *   这是「本地优先」的折中：模型在网关上跑，不是下载 300MB 到本机；
 *   但网关就在 127.0.0.1，没有外网依赖。
 *
 * 三条纪律：
 *   1. **失败必须降级**，不能因为 embedding 挂了就召回不了。调用方拿到 null 就走 BM25。
 *   2. **缓存按内容哈希**，不按 id —— 记忆改了正文，哈希变，自动重算。
 *   3. **批量优先**：bge-m3 支持 input 数组，一次请求算一批，比逐条快一个量级。
 */
import fs from "node:fs";
import path from "node:path";
import { hashOf } from "./text.js";
import { appendJsonl, readJsonl } from "./store.js";

export const DEFAULT_EMBED_BASE = "http://127.0.0.1:7863/v1";
export const DEFAULT_EMBED_MODEL = "bge-m3";

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = Number(a[i]) || 0;
    const y = Number(b[i]) || 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** 向量缓存：dataDir/embeddings.jsonl，每行 {hash, model, vec}。追加式，读时取最后一版。 */
export function vectorCacheFile(dataDir) {
  return path.join(dataDir, "embeddings.jsonl");
}

/*
 * 内存缓存：按 (文件路径, mtime, model) 键。
 *
 * 为什么必须加（2026-12-13 实测）：200 条记忆的 embeddings.jsonl 约 2 MB，
 * 每次 loadVectorCache 都要读全文件 + 逐行 JSON.parse —— 单次 306ms。
 * 而 buildVectorScores 每次检索都要调它一次，等于每次检索先交 300ms 过路费。
 * 加上内存缓存后，同一份文件只在 mtime 变化时重读一次。
 */
const FILE_CACHE = new Map();

export function loadVectorCache(dataDir, model = DEFAULT_EMBED_MODEL) {
  const file = vectorCacheFile(dataDir);
  let size = 0;
  let exists = true;
  try { size = fs.statSync(file).size; } catch { exists = false; }
  /*
   * 文件还不存在时也要建立缓存条目（size=0）——
   * 否则第一次 load 提前 return、saveVector 里 FILE_CACHE.get 拿不到条目、
   * 于是「自己写进去的向量」永远不会进内存，第二次仍然全量重读。
   * 实测症状：200 条时第二次调用仍 300ms（全量重读 2MB JSONL）。
   */
  if (!exists) {
    const k0 = file + "|" + model;
    if (!FILE_CACHE.has(k0)) FILE_CACHE.set(k0, { map: new Map(), size: 0 });
    return FILE_CACHE.get(k0).map;
  }
  /*
   * 键用 (file, model)，命中判据是「文件字节数没变」。
   *
   * 为什么不用 mtime（2026-12-13 的第二次修正）：
   *   第一版用 mtime 做键，但 saveVector 每写一条就清缓存，
   *   于是「加载→算→写→清→再加载」形成循环，第二次调用仍然 467ms。
   *   改成「自己写入时直接更新内存 Map 并把 size 同步到最新」之后，
   *   本进程的写入不会再导致缓存失效；只有**别的进程**写入（size 变了但本进程不知道）才重读。
   */
  const key = file + "|" + model;
  const entry = FILE_CACHE.get(key);
  if (entry && entry.size === size) return entry.map;

  const { rows } = readJsonl(file);
  const map = new Map();
  for (const row of rows) {
    if (!row || row.model !== model || !Array.isArray(row.vec)) continue;
    map.set(row.hash, row.vec);
  }
  if (FILE_CACHE.size > 4) FILE_CACHE.clear();
  FILE_CACHE.set(key, { map, size });
  return map;
}

/** 写入后清掉内存缓存，让下一次读到新数据。 */
export function invalidateVectorCache(dataDir) {
  const file = vectorCacheFile(dataDir);
  for (const k of [...FILE_CACHE.keys()]) {
    if (k.startsWith(file + "|")) FILE_CACHE.delete(k);
  }
}

export function saveVector(dataDir, hash, vec, model = DEFAULT_EMBED_MODEL) {
  const file = vectorCacheFile(dataDir);
  const row = { at: new Date().toISOString(), hash, model, dim: vec.length, vec };
  const line = JSON.stringify(row) + "\n";
  try { fs.appendFileSync(file, line, "utf8"); } catch { return; }
  /*
   * 直接把新向量塞进内存缓存，并用**累加字节数**更新 size —— 不清缓存、不 statSync。
   *
   * 为什么不 statSync（2026-12-13 第三次修正）：
   *   原来每条写完后 `entry.size = fs.statSync(file).size`，
   *   而 ensureVectors 一次要写 200 条 → 200 次 statSync。
   *   实测 statSync 约 0.5ms/次，光这一项就是 100ms（占总耗时的一半）。
   *   我们自己知道写了多少字节，累加即可，不需要问文件系统。
   */
  const key = file + "|" + model;
  let entry = FILE_CACHE.get(key);
  if (!entry) {
    entry = { map: new Map(), size: 0 };
    FILE_CACHE.set(key, entry);
  }
  entry.map.set(hash, vec);
  entry.size += Buffer.byteLength(line, "utf8");
}

/** 一次 HTTP 调用算一批。失败返回 null（调用方降级），不抛。 */
async function requestEmbeddings(texts, { base, key, model, timeoutMs }) {
  try {
    const res = await fetch(String(base).replace(/\/+$/, "") + "/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ model, input: texts }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, error: "HTTP " + res.status + " " + (await res.text()).slice(0, 200) };
    const json = await res.json();
    const data = Array.isArray(json?.data) ? json.data : [];
    if (data.length !== texts.length) return { ok: false, error: "返回条数不符：要 " + texts.length + " 得 " + data.length };
    return { ok: true, vectors: data.map((d) => d?.embedding ?? null) };
  } catch (e) {
    // 降级而不是抛：embedding 是增强项，挂了不该让召回整个失败
    return { ok: false, error: String(e?.message ?? e).slice(0, 200) };
  }
}

/**
 * 确保这些文本都有向量：命中缓存的不再请求，缺的一次批量补齐。
 * @returns {{map: Map<string, number[]>, computed: number, cached: number, error: string|null}}
 */
export async function ensureVectors(dataDir, texts, opts = {}) {
  const model = String(opts.model ?? DEFAULT_EMBED_MODEL);
  const base = String(opts.base ?? process.env.DSH_EMBED_BASE ?? DEFAULT_EMBED_BASE);
  const key = String(opts.key ?? process.env.DSH_EMBED_KEY ?? process.env.DSH_MODEL_KEY ?? "test_key");
  const timeoutMs = Math.max(2000, Number(opts.timeoutMs ?? 20000));
  const batchSize = Math.max(1, Math.min(64, Number(opts.batchSize ?? 32)));

  const cache = loadVectorCache(dataDir, model);
  const need = [];
  const seen = new Set();
  for (const raw of texts) {
    const t = String(raw ?? "").trim();
    if (!t) continue;
    const h = hashOf(t);
    if (seen.has(h)) continue;
    seen.add(h);
    if (!cache.has(h)) need.push({ h, t });
  }

  let error = null;
  let computed = 0;
  for (let i = 0; i < need.length; i += batchSize) {
    const chunk = need.slice(i, i + batchSize);
    const r = await requestEmbeddings(chunk.map((x) => x.t), { base, key, model, timeoutMs });
    if (!r.ok) { error = r.error; break; }
    for (let k = 0; k < chunk.length; k += 1) {
      const vec = r.vectors[k];
      if (!Array.isArray(vec) || !vec.length) continue;
      cache.set(chunk[k].h, vec);
      saveVector(dataDir, chunk[k].h, vec, model);
      computed += 1;
    }
  }

  return { map: cache, computed, cached: cache.size - computed, error };
}

/**
 * 一次算好「query 对每条记忆」的余弦相似度，给 recall 用。
 *
 * 为什么不散在调用方算：一次 ensureVectors 会把 query 和所有记忆文本一起批量送出去，
 * 缓存命中的不再请求。散着算会让「4 条记忆 + 1 条 query」变成 5 次 HTTP。
 *
 * @returns {{scores: Map<string, number>|null, error: string|null, computed: number}}
 */
export async function buildVectorScores(dataDir, query, memories, opts = {}) {
  // opts.limit：只对前 N 条算向量（2026-12-13 加）。
  // 用途：调用方先用词面检索拿到候选，再只对候选算语义分 ——
  // 1000 条全算要 29 秒，只算 top-200 是 5.7 秒，只算 top-50 是 1.4 秒。
  // 不传则算全部（保持旧行为）。
  const q = String(query ?? "").trim();
  if (!q || !Array.isArray(memories) || !memories.length) return { scores: null, error: "empty", computed: 0 };
  const lim = Number(opts.limit) > 0 ? Math.min(memories.length, Math.trunc(Number(opts.limit))) : memories.length;
  const subset = memories.slice(0, lim);
  const texts = [q, ...subset.map((m) => String(m?.text ?? ""))];
  const r = await ensureVectors(dataDir, texts, opts);
  if (r.error) return { scores: null, error: r.error, computed: r.computed };
  const qv = r.map.get(hashOf(q));
  if (!qv) return { scores: null, error: "query 向量缺失", computed: r.computed };
  const scores = new Map();
  for (const m of subset) {
    const t = String(m?.text ?? "").trim();
    if (!t) continue;
    const v = r.map.get(hashOf(t));
    if (Array.isArray(v)) scores.set(m.id, cosine(qv, v));
  }
  return { scores, error: null, computed: r.computed };
}

/** 单条文本的向量（给 query 用）。失败返回 null。 */
export async function embedOne(dataDir, text, opts = {}) {
  const r = await ensureVectors(dataDir, [text], opts);
  if (r.error) return null;
  return r.map.get(hashOf(String(text ?? "").trim())) ?? null;
}