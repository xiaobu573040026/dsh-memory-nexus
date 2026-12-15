/**
 * 摘要树（阶段树）：把「很多轮」压成「少数几个阶段」。
 *
 * 为什么需要它（2026-12-12，对照 RAPTOR 的递归摘要树思想）：
 *   会话历史索引是扁平的 —— 每轮一行，约 30 token。
 *   但实测最大的会话有 94 轮，扁平索引就是 94 行 ≈ 3000 token。
 *   而 3000 token 只是「目录」，还没算正文。
 *
 *   RAPTOR 的做法是自底向上建树：叶子是原文块，中间层是聚类摘要，根是全局摘要。
 *   查询时走 collapsed tree（把所有层混在一起检索）或 tree traversal（逐层下钻）。
 *   我们不需要那么重 —— 会话天然有序，按「阶段」切分就够，不需要聚类。
 *
 * 我们的做法（比 RAPTOR 简单得多，但解决同一个问题）：
 *   ① 把轮次按「话题转折」或「均分」切成 N 段
 *   ② 每段压成一行：T<起>-<止> 主要要什么 → 得到了什么
 *   ③ 94 轮 → 10 段 = 10 行 ≈ 300 token，压缩 10 倍
 *   ④ 要看细节时按段号回到扁平索引或 toolbox_history turn=N
 *
 * 为什么切分用「均分」而不是「语义聚类」：
 *   语义聚类要 embedding + 聚类算法，成本高且结果不稳定。
 *   而会话本身有时间序，均分已经能表达「前期/中期/后期」的演进 ——
 *   这正是人读长会话的方式。需要更细的边界时，看每段的用户原话即可。
 */

function oneLine(s, n) {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
}

/**
 * 把轮次切成阶段。
 * @param {Array} turns buildTurnIndex 的 allTurns
 * @param {{maxPhases?:number, minTurnsPerPhase?:number}} opts
 * @returns {Array<{from,to,userAsks,keyResult,tools,errs}>}
 */
export function buildPhaseTree(turns, { maxPhases = 8, minTurnsPerPhase = 4 } = {}) {
  const list = Array.isArray(turns) ? turns.filter((t) => t && (t.userChars > 0 || t.assistantChars > 0)) : [];
  if (!list.length) return [];
  // 阶段数不能多到「一段只有 1~2 轮」—— 那样和扁平索引没区别，还多一层开销
  const maxByMin = Math.max(1, Math.floor(list.length / minTurnsPerPhase));
  const n = Math.max(1, Math.min(maxPhases, maxByMin));
  const size = Math.ceil(list.length / n);

  const phases = [];
  for (let i = 0; i < list.length; i += size) {
    const chunk = list.slice(i, i + size);
    if (!chunk.length) continue;
    const toolCount = new Map();
    const errs = [];
    for (const t of chunk) {
      for (const tl of t.tools ?? []) toolCount.set(tl.name, (toolCount.get(tl.name) ?? 0) + 1);
    }
    /*
     * 每段只留「一条需求 + 一句结论」，而且要短。
     *
     * 为什么收紧（2026-12-12 实测）：第一版取 2 条用户原话（各 120 字）+ 结果 180 字，
     * 一段就是 290 字。84 轮切 10 段 → 阶段树 2892 token，
     * 而扁平索引只有 2086 token —— **阶段树比扁平索引还大**，压缩比 0.7 倍，等于白做。
     *
     * 阶段树的价值只在「轮次很多时更紧凑」。所以每段必须比「该段的轮数 × 每轮索引长度」小：
     *   扁平：每轮约 25 token
     *   阶段（9 轮一段）：预算 ≤ 250 token ≈ 180 字
     * 所以需求 70 字 + 结论 90 字 = 160 字，刚好在预算内。
     */
    const asks = chunk
      .filter((t) => String(t.fullUser ?? "").trim().length > 0)
      .map((t) => ({ turn: t.turn, len: String(t.fullUser).length, text: String(t.fullUser) }))
      .sort((a, b) => b.len - a.len)
      .slice(0, 1)
      .map((x) => oneLine(x.text, 50));
    const lastAsst = [...chunk].reverse().find((t) => String(t.fullAssistant ?? "").trim().length > 0);
    phases.push({
      from: chunk[0].turn,
      to: chunk[chunk.length - 1].turn,
      turns: chunk.length,
      userAsks: asks,
      keyResult: lastAsst ? oneLine(lastAsst.fullAssistant, 70) : "",
      tools: [...toolCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => k + "×" + v),
      errs,
    });
  }
  return phases;
}

/** 渲染成注入/展示用的行（每段 2~3 行，约 30 token/段）。 */
export function renderPhaseTree(phases) {
  if (!Array.isArray(phases) || !phases.length) return [];
  const lines = [];
  for (const p of phases) {
    const range = p.from === p.to ? "T" + p.from : "T" + p.from + "-" + p.to;
    lines.push(range + " (" + p.turns + " 轮)" + (p.tools.length ? "  [" + p.tools.slice(0, 3).join(",") + "]" : ""));
    if (p.userAsks.length) lines.push("  要什么：" + p.userAsks.join(" ／ "));
    if (p.keyResult) lines.push("  结果：" + p.keyResult);
  }
  return lines;
}

/** 给定轮次号，找到它属于哪个阶段（用于「展开某一段」）。 */
export function phaseOf(phases, turn) {
  const t = Number(turn);
  if (!Number.isFinite(t) || !Array.isArray(phases)) return null;
  return phases.find((p) => t >= p.from && t <= p.to) ?? null;
}