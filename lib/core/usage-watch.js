/**
 * 轻量尾部读取：只从会话文件末尾拿「最近的 usage」，不解压整个文件。
 *
 * 为什么需要它（2026-12-12）：
 *   buildTurnIndex 要解压全部帧，实测 2.4MB 文件约 594ms —— 每步都做等于给每步加半秒。
 *   但判断「上下文快满了没有」只需要**最后一个 usage.totalTokens**，
 *   而 zstd 是分帧的，最后几帧就够。所以从文件尾部读 256KB、只解压其中的帧。
 *
 * 这是 Claude Code 的 PTL 重试在插件层的对应物：
 *   它用 MAX_PTL_RETRIES=3 在 400 之后丢最旧的轮次；
 *   我们没法介入宿主请求，但可以在**发送前**用真实 usage 判断，
 *   提前把大块旧内容折掉 —— 折叠已被证实有效（[[NXFOLD:]] 标记能被宿主采用）。
 */
import fs from "node:fs";
import zlib from "node:zlib";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

/** 从尾部读最近一次 usage。读不到返回 null，绝不抛。 */
export function readLatestUsage(sessionFile, { tailBytes = 262144 } = {}) {
  if (!sessionFile?.file) return null;
  /*
   * 【2026-12-14 修】尾部读取改成「逐步扩大、找到就停」。
   *
   * 原实现只读尾部 256KB。实测症状：上下文一直显示 tokens: 0。
   * 原因不是解析写错，而是**尾部 256KB 里根本没有 assistant/message 帧** ——
   * 会话最后一段往往是成片的工具输出（一个大文件内容就能占 200KB+），
   * usage 记录被挤到更靠前的位置，于是解析出来是 null。
   *
   * 现在按 256KB → 512KB → 1MB → … → 32MB 逐步往后扩，
   * 一旦解析出 usage 就立刻返回。绝大多数会话第一档就命中，
   * 只有「末尾堆了大段工具输出」的才会多读几档 —— 代价可控，且是用户可感知的那条热数据。
   */
  let fd = null;
  try {
    const st = fs.statSync(sessionFile.file);
    const size = st.size;
    if (size <= 0) return null;
    let want = Math.min(tailBytes, size);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const got = readUsageFromTail(sessionFile.file, size, want);
      if (got) return got;
      if (want >= size) break;
      want = Math.min(want * 2, size);
    }
    return null;
  } catch {
    return null;
  }
}

/** 从尾部 want 字节里解出最新 usage；解不出返回 null。 */
function readUsageFromTail(file, size, want) {
  let fd = null;
  try {
    const buf = Buffer.alloc(want);
    fd = fs.openSync(file, "r");
    fs.readSync(fd, buf, 0, want, size - want);

    // 尾部起点可能落在某个帧中间，所以先找第一个 magic 作为起点
    const offs = [];
    for (let i = 0; i + 4 <= buf.length; i += 1) {
      if (buf[i] === ZSTD_MAGIC[0] && buf[i + 1] === ZSTD_MAGIC[1] && buf[i + 2] === ZSTD_MAGIC[2] && buf[i + 3] === ZSTD_MAGIC[3]) offs.push(i);
    }
    if (!offs.length) return null;

    let text = "";
    for (let k = 0; k < offs.length; k += 1) {
      const s = offs[k];
      const e = k + 1 < offs.length ? offs[k + 1] : buf.length;
      try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { /* 帧被截断，跳过 */ }
    }

    let latest = null;
    for (const line of text.split("\n")) {
      if (!line.trim().startsWith("{")) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      if (r.type !== "assistant/message") continue;
      const u = r.data?.usage ?? {};
      if (Number.isFinite(u.totalTokens) && u.totalTokens > 0) {
        latest = {
          totalTokens: u.totalTokens,
          inputTokens: Number.isFinite(u.inputTokens) ? u.inputTokens : null,
          /* v1.11.0：补 outputTokens（OTel GenAI 的 gen_ai.usage.output_tokens 对应项）—— 之前只带 total/input/cacheRead。 */
          outputTokens: Number.isFinite(u.outputTokens) ? u.outputTokens : null,
          cacheReadTokens: Number.isFinite(u.cacheReadTokens) ? u.cacheReadTokens : null,
          time: r.time,
        };
      }
    }
    return latest;
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
  }
}

/**
 * 按真实 usage 决定折叠力度。
 * 返回 { level, ratio, foldMax, reason }。
 *
 * 分级照 Claude Code 的阈值思路，但用**真实 usage** 而不是估算：
 *   > 0.85 → critical：折 6 条，minTokens 降到 200（连中等大小的也折）
 *   > 0.70 → warn：折 3 条
 *   否则 → ok：折 1 条（只折明显的大块）
 */
export function foldPressure(latestUsage, windowTokens) {
  const win = Number(windowTokens) || 0;
  const used = Number(latestUsage?.totalTokens) || 0;
  if (!win || !used) return { level: "unknown", ratio: null, foldMax: 0, reason: "没有真实 usage 或窗口未知" };
  const ratio = used / win;
  if (ratio >= 0.85) return { level: "critical", ratio, foldMax: 6, minTokens: 200, reason: "真实 usage ≥85%，激进折叠" };
  if (ratio >= 0.70) return { level: "warn", ratio, foldMax: 3, minTokens: 400, reason: "真实 usage ≥70%，常规折叠" };
  return { level: "ok", ratio, foldMax: 1, minTokens: 1200, reason: "真实 usage <70%，只折明显大块" };
}
/**
 * 从会话日志尾部读最近 N 条 assistant 文本（v1.19.0，2026-12-16）。
 * 依据：docs/jailbreak-workflow-study.md 的多轮树差距 —— 旧结论「解压 zstd 成本高，
 * 拿不到上轮 assistant」已被本仓基础设施推翻：readLatestUsage 每 30 秒就在做尾部 zstd 解压。
 * 真正缺的是**解压后丢弃了 assistant 文本**（只读 usage 数字）。
 * 本函数复用同一路径，返回文本数组（最新在前），只读、不改任何既有语义。
 * @param {{file:string}} sessionFile
 * @param {{limit?:number, tailBytes?:number}} [opts]
 * @returns {string[]} 最近 assistant 文本（可能为空）
 */
export function readRecentAssistantTexts(sessionFile, opts = {}) {
  if (!sessionFile?.file) return [];
  const limit = Math.max(1, Math.min(20, Math.trunc(Number(opts.limit) || 5)));
  const tailBytes = Math.max(4096, Math.trunc(Number(opts.tailBytes) || 262144));
  let fd = null;
  try {
    const size = fs.statSync(sessionFile.file).size;
    if (size <= 0) return [];
    let want = Math.min(tailBytes, size);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const got = readAssistantTextsFromTail(sessionFile.file, size, want, limit);
      if (got.length >= limit || want >= size) return got;
      want = Math.min(want * 2, size);
    }
    return [];
  } catch { return []; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* */ } } }
}

function readAssistantTextsFromTail(file, size, want, limit) {
  let fd = null;
  try {
    const buf = Buffer.alloc(want);
    fd = fs.openSync(file, "r");
    fs.readSync(fd, buf, 0, want, size - want);
    const offs = [];
    for (let i = 0; i + 4 <= buf.length; i += 1) {
      if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) offs.push(i);
    }
    if (!offs.length) return [];
    let text = "";
    for (let k = 0; k < offs.length; k += 1) {
      const s = offs[k];
      const e = k + 1 < offs.length ? offs[k + 1] : buf.length;
      try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { /* 帧被截断 */ }
    }
    const out = [];
    for (const line of text.split("\n")) {
      if (!line.trim().startsWith("{")) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; }
      if (r.type !== "assistant/message") continue;
      const c = r.data?.message?.content;
      const txt = typeof c === "string" ? c : (Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).join("\n") : "");
      if (txt.trim()) out.push(txt.trim());
    }
    /* 先收齐再取尾部：中途 break 会拿到最早的 limit 条（limit=1 时拿到第一条而非最近一条）。 */
    return out.slice(-limit).reverse(); // 最新在前
  } catch { return []; } finally { if (fd !== null) { try { fs.closeSync(fd); } catch { /* */ } } }
}
