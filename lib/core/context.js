/**
 * 上下文：把「模型这一步会收到什么」量出来，并给出可执行的压缩建议。
 *
 * 数据来源要诚实：我们能拿到的只有宿主在 agent/pre-step 里交给我们的 decision.messages
 * （也就是**这一步将要发送的消息数组**）。所以：
 *   - 面板显示的是「上一次 pre-step 观测到的那份上下文」，标注观测时间；
 *   - 拿不到时显示「—」，绝不显示 0（0 会让人以为上下文是空的）。
 *
 * token 全是 estimateTokens 的估算，不冒充分词器输出。
 */
import { estimateTokens, oneLine } from "./text.js";

const ROLE_ZH = { system: "系统", user: "用户", assistant: "助手", tool: "工具", developer: "系统" };

function textOfMessage(msg) {
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const part of msg.content) {
      if (typeof part === "string") parts.push(part);
      else if (part && typeof part === "object") {
        if (typeof part.text === "string") parts.push(part.text);
        else if (part.type) parts.push("[" + part.type + "]");
      }
    }
    return parts.join("\n");
  }
  if (typeof msg.text === "string") return msg.text;
  return "";
}

/** 注入消息识别：宿主给插件消息打的 source.kind 与我们自己的 form 前缀都算。 */
function isInjected(msg) {
  const src = msg?.source;
  if (src && typeof src === "object") {
    const kind = String(src.kind ?? "");
    if (kind && kind !== "user" && kind !== "assistant") return true;
  }
  const text = textOfMessage(msg);
  return /^【DSH 插件工具箱|^\[toolbox-/.test(text);
}

/**
 * @returns {{available: boolean, at: string|null, segments: Array, messages: Array, totals: object}}
 */
export function summarizeMessages(messages, { at = null, maxPreview = 160 } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return { available: false, at, segments: [], messages: [], totals: { tokens: 0, chars: 0, count: 0 } };
  }
  const buckets = new Map();
  const rows = [];
  let totalTokens = 0;
  let totalChars = 0;
  messages.forEach((msg, index) => {
    const text = textOfMessage(msg);
    const tokens = estimateTokens(text);
    const role = String(msg?.role ?? "unknown");
    const injected = isInjected(msg);
    const bucketKey = injected ? "injected" : role;
    totalTokens += tokens;
    totalChars += text.length;
    rows.push({
      index,
      role,
      roleZh: injected ? "注入" : (ROLE_ZH[role] ?? role),
      injected,
      chars: text.length,
      tokens,
      preview: oneLine(text, maxPreview),
      empty: text.trim().length === 0,
    });
    const bucket = buckets.get(bucketKey) ?? { key: bucketKey, label: bucketKey === "injected" ? "注入" : (ROLE_ZH[bucketKey] ?? bucketKey), tokens: 0, chars: 0, count: 0 };
    bucket.tokens += tokens;
    bucket.chars += text.length;
    bucket.count += 1;
    buckets.set(bucketKey, bucket);
  });
  const segments = [...buckets.values()].sort((a, b) => b.tokens - a.tokens);
  return {
    available: true,
    at,
    segments,
    messages: rows,
    totals: { tokens: totalTokens, chars: totalChars, count: messages.length },
  };
}

/**
 * 水位与压缩建议。
 *
 * 建议只给「可以做什么」，不替用户做。每条都带预计收益，
 * 因为「折叠一条 8000 token 的工具输出」和「删一条 30 token 的问候」是两件事。
 */
export function budgetOf(summary, config = {}) {
  const cfg = config?.context ?? {};
  const windowTokens = Math.max(0, Math.trunc(Number(cfg.windowTokens ?? 0) || 0));
  const warnRatio = Number(cfg.warnRatio ?? 0.7);
  const criticalRatio = Number(cfg.criticalRatio ?? 0.88);
  const used = summary?.totals?.tokens ?? 0;
  /* 2026-12-15（audit-context P2）：原来恒 true —— 明明 totals.source 已标 usage，面板还写「估算」。 */
  const estimateOnly = !(summary && summary.totals && summary.totals.source === "usage");
  if (!windowTokens) {
    return {
      available: false,
      used,
      windowTokens: 0,
      ratio: null,
      level: used > 0 ? "unknown" : "empty",
      warnRatio,
      criticalRatio,
      estimateOnly,
      note: "未设置上下文窗口大小（设置 → DSH 插件工具箱 → 上下文窗口），所以只显示占用绝对值，不显示百分比 —— 没有分子的百分比是假精度。",
      suggestions: suggestionsOf(summary),
    };
  }
  /*
   * 有效窗口 = 声明窗口 − 输出预留 − 压缩缓冲。
   *
   * 为什么必须扣（2026-12-12 补）：原来直接 used/windowTokens，等于假设「输出不占窗口」。
   * 但上游对 cn:deepseek-v4.1-flash 声明 limit.output = 128000，
   * 而网关的 max_allowed_size 也把输入+输出算在一起 —— 不扣就等于把阈值定高了，
   * 结果是「面板显示 70% 还很安全，实际已经撞墙」。
   *
   * 公式照 Claude Code 的实测做法：contextWindow − min(maxOutput, 20000) − 13000 缓冲。
   * 小窗口时按比例收缩，避免 effective 被扣成 1 而让水位永远 100%。
   */
  const maxOutputTokens = Math.max(0, Math.trunc(Number(cfg.maxOutputTokens ?? 0) || 0));
  const compactBuffer = Math.max(0, Math.trunc(Number(cfg.compactBuffer ?? 0) || 0));
  const reserveOutput = Math.min(maxOutputTokens, 20000, Math.floor(windowTokens * 0.2));
  const buffer = Math.min(compactBuffer, Math.floor(windowTokens * 0.1));
  const effectiveWindow = Math.max(1, windowTokens - reserveOutput - buffer);
  const ratio = Math.min(1.5, used / effectiveWindow);
  const level = ratio >= criticalRatio ? "critical" : ratio >= warnRatio ? "warn" : "ok";
  return {
    available: true,
    used,
    windowTokens,
    ratio: Number(ratio.toFixed(3)),
    level,
    warnRatio,
    criticalRatio,
    estimateOnly,
    remaining: Math.max(0, windowTokens - used),
    suggestions: suggestionsOf(summary),
  };
}

/** 按 token 从大到小给「值得动的地方」。工具输出排在前面：它们是纯消耗品。 */
export function suggestionsOf(summary) {
  if (!summary?.available) return [];
  const rows = [...summary.messages].filter((m) => m.tokens > 0);
  const out = [];
  const tools = rows.filter((m) => m.role === "tool").sort((a, b) => b.tokens - a.tokens);
  if (tools.length) {
    const top = tools[0];
    out.push({
      kind: "fold-tool",
      index: top.index,
      tokens: top.tokens,
      label: "折叠最大的工具输出",
      detail: "第 " + (top.index + 1) + " 条（" + top.tokens + " token 估算）：" + top.preview,
      saving: Math.max(0, top.tokens - 60),
    });
  }
  const injected = rows.filter((m) => m.injected).sort((a, b) => b.tokens - a.tokens);
  if (injected.length) {
    out.push({
      kind: "trim-inject",
      index: injected[0].index,
      tokens: injected[0].tokens,
      label: "压缩插件注入块",
      detail: "注入块共 " + injected.length + " 条 / " + injected.reduce((s, m) => s + m.tokens, 0) + " token 估算；调整DSH 插件工具箱的「每步注入条数」与「注入字符预算」最直接。",
      saving: Math.max(0, injected.reduce((s, m) => s + m.tokens, 0) - 400),
    });
  }
  const big = rows.filter((m) => m.role === "user" && m.tokens > 500).sort((a, b) => b.tokens - a.tokens)[0];
  if (big) {
    out.push({
      kind: "summarize-user",
      index: big.index,
      tokens: big.tokens,
      label: "把长需求收成结论",
      detail: "第 " + (big.index + 1) + " 条用户消息 " + big.tokens + " token 估算：" + big.preview,
      saving: Math.max(0, Math.floor(big.tokens * 0.6)),
    });
  }
  return out;
}
