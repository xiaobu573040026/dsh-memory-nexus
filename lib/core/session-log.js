/**
 * 会话日志读取层：把 DSH 的 session.v4.jsonl.zstd 解析成「轮次索引」。
 *
 * 为什么这是「上下文索引化」的地基（2026-12-12 关键发现）：
 *   此前我验证过 agent/pre-step 只给「本步新增」的消息，看不到历史 —— 于是所有
 *   基于「改历史」的压缩方案都不成立。但 DSH 把完整对话写在磁盘上：
 *     ~/.dsh/sessions/<workspace>/<session>/session.v4.jsonl.zstd
 *   实测当前会话：907 个 zstd 帧、全部可解压、7.48 MB 文本、2520 行 JSONL。
 *   事件类型里有 user/message、assistant/message（带 usage token 数）、tool/call、
 *   tool/result、system/message、request/context（含真实 contextWindow）。
 *
 *   所以插件不需要 hook 也能拿到全量历史 —— 只是要**按需读**，不能每步都读。
 *   这正是 claude-mem 的三跳思路搬到 DSH 的会话历史上：
 *     索引行（几十 token/轮）→ 命中 → 取全文（按 turn/seq 精确取）
 *
 * 三条纪律：
 *   1. **按 mtime 缓存**：2 MB 的文件解压一次 ~100ms，每步都做等于给每步加 100ms。
 *   2. **只读不写**：这是 DSH 的文件，任何写入都可能破坏会话。
 *   3. **解压失败要跳过该帧**：帧边界靠 magic 切，个别帧损坏不该让整份日志不可读。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";

const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd];

/** 当前工作区在 ~/.dsh/sessions 下的目录名（DSH 把路径编码成 --C-Users-...-- 这种形式）。 */
export function workspaceDirName(cwd = process.cwd()) {
  const norm = String(cwd).replace(/\\/g, "-").replace(/:/g, "-").replace(/^-+/, "");
  return "--" + norm.replace(/[^A-Za-z0-9\u4e00-\u9fa5-]/g, "~") + "--";
}

export function sessionsRoot(homeDir) {
  /*
   * 【2026-12-14 修】不能只靠环境变量。
   *
   * 实测：同进程能读到 usage（203799），但插件的 metrics 里一直是 0 ——
   * 差别在于我验证时显式传了 homeDir，而插件里走 process.env.USERPROFILE。
   * **打包后的 Electron 应用 env 不完整**（这个进程里连 PATH 都取不到），
   * 于是 USERPROFILE 为空 → sessionsRoot 返回空 → findSessionFile 直接 null。
   *
   * os.homedir() 是 Node 标准 API，在 Electron 里可靠（它查的是系统账户，不是 env）。
   */
  let home = homeDir || process.env.USERPROFILE || process.env.HOME || "";
  if (!home) {
    try { home = os.homedir(); } catch { home = ""; }
  }
  return home ? path.join(home, ".dsh", "sessions") : "";
}

/** 找最近修改过的会话文件。不给 sessionId 就取最新的。 */
export function findSessionFile({ homeDir, cwd, sessionId, anyWorkspace = false } = {}) {
  const root = sessionsRoot(homeDir);
  if (!root) return null;

  /*
   * 【2026-12-14 修】不再依赖 process.cwd()。
   *
   * 起因：上下文页一直显示几百 token（真实是 73 万），查下来 readLatestUsage 返回 null ——
   * 因为 findSessionFile 用 process.cwd() 编码工作区名，而 DSH 是 Electron 进程，
   * 它的 cwd 不等于用户的工作区。实测：传真实工作区路径能找到
   * （session-32e58ef0…，totalTokens=736318），传插件目录找不到。
   *
   * 所以改成：**不给 cwd 就扫所有工作区**，按 mtime 取最新的主会话。
   * 代价只是一堆 stat（每个工作区目录 + 每个会话目录），比解压便宜得多。
   */
  let wsNames;
  try {
    wsNames = fs.readdirSync(root).filter((d) => {
      try { return fs.statSync(path.join(root, d)).isDirectory(); } catch { return false; }
    });
  } catch {
    return null;
  }
  if (!wsNames.length) return null;

  if (cwd) {
    // 指定了工作区：先精确编码名，再按路径尾段模糊匹配
    const guess = workspaceDirName(cwd);
    const tail = String(cwd || "").split(/[\\/]/).pop().toLowerCase();
    const picked = wsNames.includes(guess) ? [guess] : wsNames.filter((d) => d.toLowerCase().includes(tail));
    if (picked.length) wsNames = picked;
    /*
     * 指定了 cwd 却匹配不到 → 返回 null（保持原语义）。
     *
     * 【2026-12-14 修】我第一版这里没写 else，于是 cwd 不匹配时会**回退扫全部工作区** ——
     * 结果 toolbox_history 在测试环境里读到了用户的真实 12MB 会话，smoke 报「输出含脏值」。
     * 只有显式要求 anyWorkspace 时才允许「找不到就全局找」。
     */
    else if (!anyWorkspace) return null;
  }

  const rows = [];
  for (const wsName of wsNames) {
    const ws = path.join(root, wsName);
    let dirs = [];
    try {
      dirs = fs.readdirSync(ws).filter((d) => {
        try { return fs.statSync(path.join(ws, d)).isDirectory(); } catch { return false; }
      });
    } catch { continue; }
    for (const d of dirs) {
      const f = path.join(ws, d, "session.v4.jsonl.zstd");
      let mtime = 0;
      let size = 0;
      try { const st = fs.statSync(f); mtime = st.mtimeMs; size = st.size; } catch { /* 没有该文件 */ }
      if (size > 0) rows.push({ sessionId: d, file: f, mtime, size });
    }
  }
  if (sessionId) {
    const hit = rows.find((x) => x.sessionId.includes(sessionId));
    if (hit) return hit;
  }
  /*
   * 优先选主会话：子代理会话也在同一个 workspace 目录下，且往往是最新的。
   * 判断方式是读文件头几帧看有没有 subagent/descriptor（见 buildTurnIndex 的 isSubagent）。
   * 这里用轻量的做法：先按 mtime 排，取前几个各看一眼，跳过子代理。
   */
  /*
   * 【2026-12-14 补】多个会话同时活跃时（实测：主会话 12MB + 子代理 5MB 都在 0 秒前写入），
   * 只按 mtime 会取到较小的那个 —— 上下文数字就会差一倍。
   *
   * 判据：mtime 相差 60 秒以内的算「同时活跃」，其中**取文件最大的**（主会话历史更长）。
   * 这条不是猜的：实测 32e58ef0=12MB/73万token（主）vs aeaf5731=5MB/37万（子）。
   */
  rows.sort((a, b) => b.mtime - a.mtime);

  /*
   * 【2026-12-14 P0 修】不再用 buildTurnIndex 判断子代理 —— 它会把整个文件读进内存、
   * 全量解压、再逐行 JSON.parse，**没有早停**（maxTurns 只在返回时切片）。
   *
   * 事故经过：v3.44.0 为了让「会话查找不依赖 cwd」能工作，改成全局扫 7 个工作区 62 个文件，
   * 又保留了对前 6 个候选逐个 buildTurnIndex 的探测。实测最大会话 33MB（session-d7ab4149）——
   * 33MB zstd 解压成上百 MB 字符串再 split，一次几秒到几十秒。
   * 而 step() 是同步函数 → 阻塞事件循环 → **所有会话一起卡死**。
   *
   * 现在改用纯元数据启发式（mtime + size），零 IO 读取：
   *   ① sessionId 给了就精确匹配（调用方最清楚要哪个）；
   *   ② 否则取「最近活跃里的最大者」—— 主会话历史更长，这个判据实测成立
   *      （主 12MB vs 子代理 5MB，见 2026-12-14 的实测记录）；
   *   ③ 判断错的代价只是「读到的 usage 偏小」，而卡死的代价是「整个宿主不可用」。
   *
   * 需要**精确**判断子代理的场合（如 toolbox_history 的轮次索引）仍由 buildTurnIndex 自己判断，
   * 那是用户主动触发、可以慢；pre-step 这条热路径绝不能慢。
   */
  if (rows.length > 1 && rows[0].mtime - rows[1].mtime < 60000) {
    const active = rows.filter((r) => rows[0].mtime - r.mtime < 60000);
    active.sort((a, b) => b.size - a.size);
    if (active[0]) return active[0];
  }
  return rows[0] ?? null;
}

/** 按 zstd magic 切帧后逐帧解压。坏帧跳过，不中断整体。 */
export function decompressSession(buf) {
  const offs = [];
  for (let i = 0; i + 4 <= buf.length; i += 1) {
    if (buf[i] === ZSTD_MAGIC[0] && buf[i + 1] === ZSTD_MAGIC[1] && buf[i + 2] === ZSTD_MAGIC[2] && buf[i + 3] === ZSTD_MAGIC[3]) offs.push(i);
  }
  let text = "";
  let ok = 0;
  let bad = 0;
  for (let k = 0; k < offs.length; k += 1) {
    const s = offs[k];
    const e = k + 1 < offs.length ? offs[k + 1] : buf.length;
    try { text += zlib.zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); ok += 1; }
    catch { bad += 1; }
  }
  return { text, frames: offs.length, ok, bad };
}

/* 缓存：同一文件同一 mtime 只解析一次 */
const cache = new Map();
/* 2026-12-15（audit-context P0-2）：同一文件 30 秒内复用上一次结果，避免每轮全量解压。 */
const lastByFile = new Map();

function messageText(m) {
  const c = m?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).join("\n");
  return "";
}

/**
 * 解析成轮次索引。
 * 每轮：{ turn, time, userChars, userPreview, assistantChars, assistantPreview,
 *        tools:[{name, argsPreview}], promptTokens, completionTokens, seqRange:[from,to] }
 */
export function buildTurnIndex(sessionFile, { maxTurns = 500 } = {}) {
  if (!sessionFile?.file) return { turns: [], error: "no session file" };
  const key = sessionFile.file + "|" + sessionFile.mtime + "|" + sessionFile.size;
  /*
   * 缓存里存的是**完整**结果（allTurns），每次返回时按 maxTurns 重新切片。
   * 为什么不能直接返回缓存对象：findSessionFile 会用 {maxTurns:1} 探测子代理，
   * 那次调用会把「只留 1 轮」的结果写进缓存，之后主调用命中缓存就只剩 1 轮。
   * 实测症状：轮数 15、索引里保留 1。改成「缓存放全量、返回时切片」才对。
   */
  const hit = cache.get(key);
  if (hit) return { ...hit, turns: hit.allTurns.slice(-maxTurns) };

  /*
   * 2026-12-15（audit-context P0-2）：修好 step 遮蔽后本函数每轮都会被调用一次；
   * 真实会话 3.9MB → 全量 zstd 解压 + 解析要 605ms，每轮都做会卡住事件循环。
   * 这里加「同一文件 30 秒内复用上次结果」时间窗缓存：索引本来就是粗粒度（T 行 + 每轮 46 字预览），
   * 30 秒陈旧影响可忽略。
   */
  const last = lastByFile.get(sessionFile.file);
  if (last && Date.now() - last.at < 30000) {
    return { ...last.out, turns: last.out.allTurns.slice(-maxTurns) };
  }

  let buf;
  try { buf = fs.readFileSync(sessionFile.file); } catch (e) { return { turns: [], error: "read failed: " + String(e?.message ?? e) }; }
  const dec = decompressSession(buf);
  const rows = [];
  for (const line of dec.text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try { const r = JSON.parse(line); if (r && r.type) rows.push(r); } catch { /* 坏行跳过 */ }
  }

  const byTurn = new Map();
  const ensure = (t) => {
    if (!byTurn.has(t)) byTurn.set(t, { turn: t, time: 0, users: [], assistants: [], tools: [], inputTokens: 0, outputTokens: 0, totalTokens: 0, cacheReadTokens: 0, seqFrom: Infinity, seqTo: -1 });
    return byTurn.get(t);
  };

  /*
   * 分组规则（2026-12-12 修）：按 user/message 的出现切轮，**不用 data.turn**。
   * 实测 data.turn 恒为 1 —— DSH 的 turn 是「整个会话」这一级，不是「一问一答」。
   * 所以第一版用 d.turn 分组时，14 轮全被并成 1 轮，索引退化成「只有最后一轮」。
   * 正确做法：每遇到 user/message 就开新一轮，其后的 assistant/tool 都归当前轮。
   */
  let currentTurn = 0;
  for (const r of rows) {
    const d = r.data ?? {};
    if (r.type === "user/message") {
      /*
       * 只认「真人说的话」。实测这条会话里有 103 个 user/message，
       * 但其中大量是系统注入（进度节拍、DSH 插件工具箱记忆注入、Time sampled… 之类），
       * 它们的 source.kind 不是 "user"。全算成「轮」会让索引变成噪声，
       * 而且把真正的对话埋掉。
       */
      const src = d.source;
      const kind = src && typeof src === "object" ? String(src.kind ?? "") : "";
      if (kind && kind !== "user") continue;
      currentTurn += 1;
      const cur = ensure(currentTurn);
      const txt = messageText(d);
      cur.users.push(txt);
      cur.time = cur.time || Number(r.time) || 0;
      cur.seqFrom = Math.min(cur.seqFrom, Number(r.seq) || 0);
      cur.seqTo = Math.max(cur.seqTo, Number(r.seq) || 0);
    } else if (r.type === "turn/start") {
      if (currentTurn === 0) currentTurn = 1;
      const cur = ensure(currentTurn);
      cur.time = Number(r.time) || cur.time;
    } else if (r.type === "assistant/message") {
      if (currentTurn === 0) currentTurn = 1;
      const cur = ensure(currentTurn);
      cur.assistants.push(messageText(d.message));
      /*
       * usage 的真实键名（2026-12-12 实测）：
       *   {"inputTokens":3818,"outputTokens":1361,"totalTokens":67387,"cacheReadTokens":62208}
       * 注意 totalTokens 远大于 input+output —— 它是「输入+输出+缓存」的口径，
       * 而 DSH 界面的水位百分比用的是另一个分母（实测 totalTokens/1M = 6.7%，界面显示 49%）。
       * 所以这里同时保留三个数，让上层能自己算，不被单一百分比误导。
       */
      const u = d.usage ?? {};
      if (Number.isFinite(u.inputTokens)) cur.inputTokens = u.inputTokens;
      if (Number.isFinite(u.outputTokens)) cur.outputTokens += u.outputTokens;
      if (Number.isFinite(u.totalTokens)) cur.totalTokens = u.totalTokens;
      if (Number.isFinite(u.cacheReadTokens)) cur.cacheReadTokens = u.cacheReadTokens;
      cur.seqTo = Math.max(cur.seqTo, Number(r.seq) || 0);
    } else if (r.type === "tool/call") {
      if (currentTurn === 0) currentTurn = 1;
      const cur = ensure(currentTurn);
      let argsPreview = "";
      try { argsPreview = String(d.arguments ?? "").slice(0, 120); } catch { /* ignore */ }
      cur.tools.push({ name: String(d.name ?? "?"), argsPreview });
      cur.seqTo = Math.max(cur.seqTo, Number(r.seq) || 0);
    }
  }

  /*
   * 子代理会话里会出现 subagent/descriptor 事件，主会话没有 —— 据此区分。
   * 为什么必须区分：findSessionFile 取「最近修改的会话」时，子代理往往最新，
   * 实测就抓到过子代理会话，索引里全是「任务：拆解…」这种调度文本，
   * 而不是用户真正说的话。那会让「历史索引」变成噪声。
   */
  /*
   * 子代理判据（2026-12-12 修）：只看 subagent/descriptor 会漏。
   * 实测有一条子代理会话（survey-repomap）根本没有 descriptor 事件，
   * 它的身份写在 user/message 的 runtime-context 里：
   *   source.kind = "runtime-context"
   *   source.sections 里有 { name: "subagent:identity",
   *                          text: "You are a subagent delegated by agent \"lead\"." }
   * 而且那条消息的 kind 还是 "user" —— 靠 source.kind 也区分不出来。
   * 所以两条判据都要查。
   */
function looksSubagent(list) {
  if (list.some((r) => r.type === "subagent/descriptor")) return true;
  for (const r of list) {
    if (r.type !== "user/message") continue;
    const src = r.data && typeof r.data.source === "object" ? r.data.source : null;
    if (!src || String(src.kind ?? "") !== "runtime-context") continue;
    const secs = Array.isArray(src.sections) ? src.sections : [];
    /*
     * 两条判据，缺一不可（2026-12-12 实测两次踩坑后的结论）：
     *
     * ① **不能只看 section 名**：主会话也有 subagent:identity ——
     *    实测主会话的 sections 是
     *      working-directory, sandbox, approval, subagent:identity, harness:source, app:web-surface
     *    和子代理的前几项一模一样。用 startsWith("subagent:") 判会把所有主会话都误杀
     *    （实测：改成那个判据后 106 个会话全被判成子代理，生成 0 份交接）。
     *
     * ② **看子代理独有的三项**：子代理的 sections 里额外有
     *      tool:subagent:depth / tool:subagent_fork:depth / subagent:delegation
     *    这三项主会话没有 —— 因为只有被委派的一方才有委派深度限制。
     *
     * ③ 兜底看 identity 的正文：子代理写的是
     *      "You are a subagent delegated by agent \"lead\". Your name is \"survey-repomap\"."
     *    主会话写的是 root agent。
     */
    if (secs.some((s) => String(s && s.name ? s.name : "") === "subagent:delegation")) return true;
    if (secs.some((s) => String(s && s.name ? s.name : "") === "tool:subagent:depth")) return true;
    const ident = secs.find((s) => String(s && s.name ? s.name : "") === "subagent:identity");
    const identText = String(ident && ident.text ? ident.text : "");
    if (/subagent delegated by agent/i.test(identText)) return true;
  }
  return false;
}
  const isSubagent = looksSubagent(rows);

  const oneLine = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const turns = [...byTurn.values()].sort((a, b) => a.turn - b.turn).map((t) => {
    const userText = t.users.join("\n");
    const asstText = t.assistants.join("\n");
    return {
      turn: t.turn,
      time: t.time,
      userChars: userText.length,
      userPreview: oneLine(userText, 120),
      assistantChars: asstText.length,
      assistantPreview: oneLine(asstText, 160),
      tools: t.tools,
      inputTokens: t.inputTokens ?? 0,
      outputTokens: t.outputTokens ?? 0,
      totalTokens: t.totalTokens ?? 0,
      cacheReadTokens: t.cacheReadTokens ?? 0,
      seqFrom: Number.isFinite(t.seqFrom) ? t.seqFrom : 0,
      seqTo: t.seqTo,
      fullUser: userText,
      fullAssistant: asstText,
    };
  });

  /*
   * 缓存「完整」结果，不按 maxTurns 截 —— 这是踩过的坑：
   * findSessionFile 会用 buildTurnIndex(cand, {maxTurns:1}) 探测是不是子代理，
   * 一旦把截断后的结果写进缓存，主调用拿到的就是「只有 1 轮」。
   * 实测症状：轮数 103、索引里保留 1。
   * 所以缓存放全量，maxTurns 只在返回时切片。
   */
  const out = {
    allTurns: turns,
    turns: turns.slice(-maxTurns),
    totalTurns: byTurn.size,
    frames: dec.frames,
    badFrames: dec.bad,
    chars: dec.text.length,
    file: sessionFile.file,
    sessionId: sessionFile.sessionId,
    isSubagent,
  };
  cache.set(key, { ...out, turns: undefined });
  lastByFile.set(sessionFile.file, { at: Date.now(), out: { ...out } });
  return { ...out, turns: out.allTurns.slice(-maxTurns) };
}

/** 轻量索引行：每轮一行，给注入用。约 40~60 token/轮。 */
export function renderTurnIndexLines(turns) {
  return turns.map((t) => {
    const d = t.time ? new Date(t.time).toISOString().slice(5, 16).replace("T", " ") : "--";
    const toolNames = t.tools.length ? " [" + t.tools.map((x) => x.name).slice(0, 4).join(",") + (t.tools.length > 4 ? "…" : "") + "]" : "";
    return "T" + t.turn + " " + d + " 问:" + t.userPreview.slice(0, 46) + toolNames;
  });
}