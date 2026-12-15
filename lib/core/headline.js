/**
 * Headline 层：仪表盘顶部那 3~5 个数字。
 *
 * 依据（2026-12-13）：《Building Dashboards for AI Agent Systems》
 * （autolearningagents.com，2026-05 更新）
 *
 *   三层架构：headline（≤5 个数字，带绿/黄/红状态）→ investigation（拆成组件）
 *   → detail（单条 trace 根因分析）。设计原则是 **progressive disclosure**：
 *   「a dashboard that tries to show everything shows nothing」。
 *
 *   **最关键的一条**：「每个 headline 数字都要带最近基线」——
 *   原文举例：「92% 的成功率在基线 98% 时报警，在 91% 时毫无意义」。
 *   没有对比，人就只能凭记忆判断「这个数算好还是坏」。
 *
 * 我们之前的问题：panel 有 7 页，但所有数字都是**绝对值**（「32 条记忆」），
 * 没有一个能回答「系统现在健不健康」。数字多 ≠ 能判断。
 *
 * 这五个指标是「本插件自己能不能正常工作」的直接代理，不是业务指标：
 *   ① 注入成功率 —— 每轮有没有真的把记忆注入进去（注不进去等于插件失效）
 *   ② 上下文水位 —— 真实 usage / 窗口（撞墙前唯一的预警）
 *   ③ 检索延迟 p50 —— 每轮都要跑，慢了拖慢交互
 *   ④ 水位告警比例 —— 最近多少轮处于 warn/critical（趋势比单点重要）
 *   ⑤ 每轮注入字符 —— 注入是否在膨胀（dilution 的体感指标）
 */
import { readMetrics } from "./metrics.js";

/** 取某个时间段的行。 */
function rowsBetween(rows, fromMs, toMs) {
  return rows.filter((r) => {
    const t = Date.parse(String(r.at || ""));
    return Number.isFinite(t) && t >= fromMs && t < toMs;
  });
}

function mean(nums) {
  const list = (nums ?? []).filter((n) => Number.isFinite(n));
  if (!list.length) return null;
  return list.reduce((a, b) => a + b, 0) / list.length;
}

function p50(nums) {
  const list = (nums ?? []).filter((n) => Number.isFinite(n)).slice().sort((a, b) => a - b);
  if (!list.length) return null;
  return list[Math.floor(list.length / 2)];
}

/** 变化率与方向。both null 时返回 null，避免「0%」冒充「没变化」。 */
function deltaOf(cur, base) {
  if (cur === null || base === null || base === 0) return null;
  const pct = ((cur - base) / Math.abs(base)) * 100;
  return { pct: Number(pct.toFixed(1)), dir: pct > 1 ? "up" : pct < -1 ? "down" : "flat" };
}

/**
 * 状态判定。阈值是「本插件自己的 SLO」，不是通用标准：
 *   good  = 无需关注
 *   warn  = 该看一眼
 *   bad   = 该处理
 *   unknown = 数据不足（不许当成 good）
 */
function grade(key, value) {
  if (value === null || !Number.isFinite(value)) return "unknown";
  switch (key) {
    case "injectRate":
      if (value >= 0.95) return "good";
      if (value >= 0.8) return "warn";
      return "bad";
    case "levelRatio":
      // 处于 warn/critical 的比例：越低越好
      if (value <= 0.1) return "good";
      if (value <= 0.35) return "warn";
      return "bad";
    case "charsPerTurn":
      /*
       * 【2026-12-13 调】原阈值 1200/2200 太严。
       *
       * 实测：pinned 3 条 + recall 3 条（maxItems=6）的正常组合约 2000 字，
       * 于是每次都在 warn 档 —— 指标一旦长期报警就失去意义（变成背景噪声）。
       * 改成 2500/4000：2500 以内是正常，2500~4000 说明注入在膨胀，
       * 超过 4000 才值得处理（那时 dilution 已经明显了）。
       */
      if (value <= 2500) return "good";
      if (value <= 4000) return "warn";
      return "bad";
    default:
      return "good";
  }
}

/**
 * 组装 headline。
 * @param {{dataDir:string, insight?:object, latencyMs?:number}} opts
 */
export function buildHeadline(dataDir, opts = {}) {
  const now = Date.now();
  const day = 86400000;
  const { rows } = readMetrics(dataDir, { limit: 5000 });

  // 最近 24 小时 vs 前 7~8 天（同长度窗口对比，避免「今天半天 vs 昨天整天」的偏差）
  const recent = rowsBetween(rows, now - day, now + 1);
  const baseline = rowsBetween(rows, now - 8 * day, now - 7 * day);

  const pick = (list, fn) => (list.length ? fn(list) : null);

  /*
   * 【2026-12-13 修】**按 turn 去重，不是按 step**。
   *
   * 第一版写成「messages>0 的行数 / 总行数」，实测只有 19.6% —— 看起来像注入大面积失败。
   * 但看原始数据才发现：同一 turn 会有多个 step（turn=9 出现 12 次），
   * 而 pre-step 用 injectedTurns 故意只在**该 turn 的第一步**注入（省 token）。
   * 所以 messages=0 的重复 step 是**正确行为**，不是失败。
   * 正确口径是：**每个 turn 有没有至少一次注入成功**。
   */
  const byTurn = (list) => {
    const m = new Map();
    for (const r of list) {
      const k = String(r.turn ?? "?");
      if (!m.has(k)) m.set(k, 0);
      if (Number(r.messages) > 0) m.set(k, m.get(k) + 1);
    }
    return [...m.values()];
  };
  const injectRateCur = pick(recent, (l) => {
    const per = byTurn(l);
    return per.length ? per.filter((n) => n > 0).length / per.length : null;
  });
  const injectRateBase = pick(baseline, (l) => {
    const per = byTurn(l);
    return per.length ? per.filter((n) => n > 0).length / per.length : null;
  });

  const levelRatioCur = pick(recent, (l) => l.filter((r) => r.level === "warn" || r.level === "critical").length / l.length);
  const levelRatioBase = pick(baseline, (l) => l.filter((r) => r.level === "warn" || r.level === "critical").length / l.length);

  /*
   * 每轮注入字符：用**最近 10 个真实注入的轮次**，不用 24 小时均值。
   *
   * 【2026-12-13 修】第一版用 24 小时均值，实测得出 2751 字并判成 bad —— 但同一次调试里
   * 真实 composeInjection 只有 1552 字（预算 1800 内，完全正常）。
   * 差在：metrics 里混着配置变更前的历史（那时 maxChars 更大），均值被拉高。
   * 指标要反映**现在**，所以取最近 N 轮而不是整天均值。
   */
  const charsOfTurns = (l) => l.filter((r) => Number(r.messages) > 0).map((r) => Number(r.chars));
  const lastN = (l, n) => l.slice(-n);
  const charsCur = pick(recent, (l) => mean(charsOfTurns(lastN(l, 20))));
  const charsBase = pick(baseline, (l) => mean(charsOfTurns(l)));

  // 水位与历史索引取最近一次（不是均值：水位是「此刻」的状态）
  const last = recent.length ? recent[recent.length - 1] : (rows.length ? rows[rows.length - 1] : null);
  const window = Number(last?.window) || 0;
  const tokens = Number(last?.tokens) || 0;
  const waterPct = window > 0 ? tokens / window : null;

  const ins = opts.insight ?? null;

  const items = [
    {
      key: "injectRate",
      label: "注入成功率",
      value: injectRateCur === null ? null : Number((injectRateCur * 100).toFixed(1)),
      unit: "%",
      status: grade("injectRate", injectRateCur),
      baseline: injectRateBase === null ? null : Number((injectRateBase * 100).toFixed(1)),
      delta: deltaOf(injectRateCur, injectRateBase),
      hint: "最近 24 小时的轮次里，有多少真的把记忆注入了",
    },
    {
      key: "waterPct",
      label: "上下文水位",
      value: waterPct === null ? null : Number((waterPct * 100).toFixed(1)),
      unit: "%",
      status: grade("waterPct", waterPct),
      baseline: ins && Number.isFinite(ins.used) && Number.isFinite(ins.window) && ins.window > 0 ? Number(((ins.used / ins.window) * 100).toFixed(1)) : null,
      delta: null,
      hint: "真实 usage / 窗口（不是估算）。撞墙前唯一的预警",
    },
    {
      key: "latency",
      label: "检索延迟 p50",
      value: Number.isFinite(opts.latencyMs) ? Number(opts.latencyMs.toFixed(1)) : null,
      unit: "ms",
      status: Number.isFinite(opts.latencyMs) ? (opts.latencyMs <= 50 ? "good" : opts.latencyMs <= 150 ? "warn" : "bad") : "unknown",
      baseline: null,
      delta: null,
      hint: "每轮都要跑；超过 150ms 会明显拖慢交互",
    },
    {
      key: "levelRatio",
      label: "水位告警比例",
      value: levelRatioCur === null ? null : Number((levelRatioCur * 100).toFixed(1)),
      unit: "%",
      status: grade("levelRatio", levelRatioCur),
      baseline: levelRatioBase === null ? null : Number((levelRatioBase * 100).toFixed(1)),
      delta: deltaOf(levelRatioCur, levelRatioBase),
      hint: "最近 24 小时处于 warn/critical 的轮次占比。趋势比单点重要",
    },
    {
      key: "charsPerTurn",
      label: "每轮注入字符",
      value: charsCur === null ? null : Math.round(charsCur),
      unit: "字",
      status: grade("charsPerTurn", charsCur),
      baseline: charsBase === null ? null : Math.round(charsBase),
      delta: deltaOf(charsCur, charsBase),
      hint: "注入是否在膨胀 —— dilution 的体感指标",
    },
  ];

  return {
    ok: true,
    at: new Date(now).toISOString(),
    windowSamples: { recent: recent.length, baseline: baseline.length },
    items,
    /** 一句话总结：给人看的第一行。 */
    verdict: (() => {
      const bad = items.filter((i) => i.status === "bad").length;
      const warn = items.filter((i) => i.status === "warn").length;
      const unknown = items.filter((i) => i.status === "unknown").length;
      const known = items.length - unknown;
      if (bad > 0) return "有 " + bad + " 项需要处理";
      if (warn > 0) return warn + " 项值得看一眼";
      /*
       * 【2026-12-13 修】原来写的是 `unknown === items.length` 才判数据不足，
       * 但 latency 这一项总是有值（它是调用方传进来的），所以 unknown 永远凑不满 ——
       * 于是「4 项 unknown + 1 项 good」会被误报成「一切正常」，
       * 而那 4 项其实**根本没有数据**。这是最糟的一种假阳性：
       * 用「某项恰好有值」冒充「系统健康」。
       * 改成：unknown 占比过半就判数据不足，不许当成 good。
       */
      if (known === 0) return "数据不足，先在真实会话里用几轮";
      if (unknown > items.length / 2) return "数据不足（" + unknown + "/" + items.length + " 项没有样本）";
      return "一切正常";
    })(),
  };
}