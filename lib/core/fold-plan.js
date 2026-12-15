/**
 * 历史折叠候选的只读预演（2026-12-16 · v1.4.0）。
 *
 * 宿主 dsh-session（v1.3.1 起我们已经能拿 session 句柄）的真实接口：
 *   session.snapshotEvents()  → 事件数组（seq 从 0 起，数组下标 == seq）
 *   session.surface.nodes     → 当前模型可见 surface 的 seq 列表（模型可见顺序）
 *   session.surface.replaceGeneration / contentGeneration
 *   session.append(type, data, { surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs })
 *     —— sourceEventSeqs 必须包含被替换区间的每个 surface node（types.ts 的注释 + surface.ts 的断言）
 *
 * 本模块只做「读」：从 surface.nodes 里挑出 tool/result（按 data.message 的 JSON 长度降序），
 * 返回 {seq, chars} 的候选表 —— 给 probe 与后续真折叠当输入。不写任何东西。
 */

/**
 * @param {readonly any[]} events       session.snapshotEvents() 的返回值
 * @param {readonly number[]} surfaceNodes  session.surface.nodes
 * @param {number} [limit]              返回多少个候选（默认 10）
 * @returns {{seq:number, chars:number}[]}
 */
export function pickFoldCandidates(events, surfaceNodes, limit = 10) {
  const bySeq = new Map();
  for (const e of Array.from(events || [])) {
    if (e && typeof e.seq === "number") bySeq.set(e.seq, e);
  }
  const out = [];
  for (const seq of Array.from(surfaceNodes || [])) {
    const e = bySeq.get(seq);
    if (!e || e.type !== "tool/result") continue;
    let chars = 0;
    try {
      const message = e.data && e.data.message;
      if (message !== undefined) chars = JSON.stringify(message).length;
    } catch { chars = 0; }
    out.push({ seq: seq, chars: chars });
  }
  out.sort(function (a, b) { return b.chars - a.chars || a.seq - b.seq; });
  const n = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 10;
  return out.slice(0, n);
}
