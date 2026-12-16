/*
 * 思考语言监控（2026-12-14 新建）—— 用户要的「监控模式 / 观察模式」。
 *
 * 历史（2026-12-14 之前）：曾以为宿主没有 llm/stream 钩子（probe streamSeen=0 被 payload-shape 覆盖）。
 * 3.87/3.88 实测：llm/stream 每轮触发、可拦流重采样（zh-gate 已接）。本监控走的是另一条只读通道。
 * 两个数字别混：zh-gate 的 streamSeen 来自 llm/stream（可比）；本文件的 frames 来自 agent/assistant-stream。
 *
 * 现在查到了真实钩子（来自 @deepseek-ai/dsh-agent-loop 0.3.0-rc.1 的 lib/index.js）：
 *
 *   this.dispatch.emit("agent/assistant-stream", { frame });     // emit = 只读广播
 *   frame.start  = { type, attemptId, revision, turn, step }
 *   frame.chunk  = { type, attemptId, revision, index, time, chunk }   ← token 级
 *   frame.end    = { type, attemptId, revision, index, outcome }
 *
 * 所以：**能看到模型的每个 chunk，但 emit 是单向的，不能丢弃重发**。
 * 结论（v1.24.0 订正）：**两个通道各司其职** —— agent/assistant-stream 这条 emit 只读，
 * 只能「监控 + 统计」；但 llm/stream waterfall（zh-gate 已接，实机每轮触发）能拦流重采样，
 * 即「当场纠正」是真路径。两个数字别混：本文件 frames 只读统计，zh-gate streamSeen/retried 是纠正计数。
 */

const CJK = /[\u4e00-\u9fff\u3040-\u30ff]/g;
const LATIN = /[A-Za-z]/g;

/*
 * v1.20.0：统计口径修正（audit G7）—— 技术噪音里的拉丁字母（路径 / URL / 标识符 /
 * 反引号代码）不该算「英文思考」。否则一段中文思考里提到 composeInjection、lib/core/policy.js
 * 和 GitHub 链接，就会被算成 42% 中文，读起来像「用英文想」。
 * 只剥离**结构性噪音**；纯英文句子（Let me think…）照常计入 latin。
 */
function stripLatinNoise(text) {
  return String(text ?? "")
    .replace(/`[^`]*`/g, " ")                          // 反引号代码
    .replace(/https?:\/\/[^\s，。；）)]+/gi, " ")     // URL
    .replace(/\b[\w.-]+\/[\w./-]+/g, " ")            // 路径 lib/core/x.js
    .replace(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g, " ")     // camelCase 标识符
    .replace(/\b[A-Za-z][\w-]*\.(?:js|mjs|json|md|ts|tsx|py)\b/gi, " ") // 带扩展名文件
    .replace(/\b[A-Z][A-Z0-9_]{2,}\b/g, " ");         // 全大写常量 API/URL/CI
}

/**
 * chunk 的形状不确定（StreamChunk 来自 @deepseek-ai/dsh-llm，我们没装那个包），
 * 所以用「宽进」策略：挨个试常见的文本位置，取第一个拿到的。
 * 拿不到就把原始形状记下来 —— 第一次真实运行就能看到它长什么样，不用猜。
 */
function textOfChunk(c) {
  if (!c || typeof c !== "object") return typeof c === "string" ? c : "";
  const cands = [c.delta && c.delta.text, c.text, c.content, c.delta];
  for (const v of cands) {
    if (typeof v === "string" && v) return v;
  }
  /* 有些实现把文本放在数组里 */
  if (Array.isArray(c.content)) {
    return c.content.filter((p) => p && typeof p.text === "string").map((p) => p.text).join("");
  }
  return "";
}

/** 判断这个 chunk 是不是 reasoning（思维链）。不同实现字段不同，全都认。 */
function isReasoningChunk(c) {
  const kind = String((c && (c.type || c.kind || c.channel || c.blockType)) || "");
  return /reason/i.test(kind);
}

export function createZhMonitor({ logger, judge, getZhConfig } = {}) {
  /* 2026-12-15（audit P1）：判定级统计 —— 按 attemptId 累积 reasoning 文本，end 帧时调注入的 judge。 */
  const pending = new Map();
  const s = {
    frames: 0,
    chunks: 0,
    unknown: 0,
    events: 0,
    reasoning: { cjk: 0, latin: 0 },
    answer: { cjk: 0, latin: 0 },
    lastSample: '',
    lastUnknownShape: '',
    attached: false,
    verdicts: Object.create(null),
    lastVerdict: '',
  };

  /** 处理一个 AssistantStreamFrame。 */
  function onFrame(frame) {
    if (!frame || typeof frame !== "object") return;
    /* 2026-12-15（audit P1）：按 reasoning block 的 judgeReasoning 结果计数。
       end 帧到达时用本 attempt 累积的 reasoning 文本做一次判定（judge 由 index.js 注入）。 */
    if (frame.type === "end") {
      try {
        const id = frame.attemptId == null ? "_" : String(frame.attemptId);
        const text = pending.get(id);
        pending.delete(id);
        if (text && typeof judge === "function") {
          let cfg = {};
          try { cfg = (typeof getZhConfig === "function" ? getZhConfig() : {}) || {}; } catch { cfg = {}; }
          const v = String(judge(text, cfg) || "unknown");
          s.verdicts[v] = (s.verdicts[v] || 0) + 1;
          s.lastVerdict = v;
        }
      } catch { /* 监控失败不影响对话 */ }
      return;
    }
    if (frame.type !== "chunk") return;
    s.frames += 1;
    const c = frame.chunk;
    const text = textOfChunk(c);
    if (!text) {
      /* 2026-12-15（audit P1）：0.3 的 chunk 流里混着大量控制帧（block-start / block-end 等），
         它们本来就没有文本，旧口径把 26.5% 的帧算成 unknownChunks —— 读起来像"采样失败"。
         现在把控制帧记进 events，只把真未知形状算 unknown。 */
      const kind = String((c && (c.type || c.kind)) || "");
      /* 2026-12-15（audit-zh P1）：tool-call-delta（argumentsDelta 在 chunk 里）原来被算成 unknownChunks（实测 43%）。归类为控制帧。 */
      /* 2026-12-15（实机 3.104.3 观测）：unknown 仍 44%（275878/620670），lastUnknownShape 是空 argumentsDelta 的 tool-call-delta。
         把常见的「无文本控制帧」全部归 events：text-delta（空文本块）/ usage / finish / stop / tool-call-*。 */
      if (/^(block|message|turn|attempt|reasoning|tool)-(start|end|done|finish)/i.test(kind) || /^tool[-_]?call/i.test(kind) || /^(text[-_]delta|usage|finish|stop|start|end)$/i.test(kind)) {
        s.events += 1;
        return;
      }
      s.unknown += 1;
      try {
        const shape = JSON.stringify(c).slice(0, 160);
        const list = s.lastUnknownShapes || (s.lastUnknownShapes = []);
        if (list.indexOf(shape) < 0) { list.push(shape); if (list.length > 3) list.shift(); }
        s.lastUnknownShape = shape;
      } catch { s.lastUnknownShape = "(无法序列化)"; }
      return;
    }
    s.chunks += 1;
    const counted = stripLatinNoise(text);
    const cjk = (counted.match(CJK) || []).length;
    const latin = (counted.match(LATIN) || []).length;
    const bucket = isReasoningChunk(c) ? s.reasoning : s.answer;
    bucket.cjk += cjk;
    bucket.latin += latin;
    /* 累积 reasoning 文本，供 end 帧判定（上限 20000 字，防无限膨胀） */
    if (isReasoningChunk(c)) {
      const id = frame.attemptId == null ? "_" : String(frame.attemptId);
      const cur = (pending.get(id) || "") + text;
      pending.set(id, cur.length > 20000 ? cur.slice(-20000) : cur);
    }
    /* 留一小段样本，用于人工核对「它到底在用什么语言想」 */
    /* 2026-12-15（audit-zh P2）：原来只在累计 <400 字符时更新 lastSample → 之后永远冻结在旧样本。现在每次滚动保留最后 400 字。 */
    s.lastSample = (s.lastSample + text).slice(-400);
  }

  /**
   * 挂载：兼容两种回调签名。
   *
   * 这是 2026-12-14 实测挖出来的坑。宿主 `dispatch.js` 的 emit 实现是：
   *
   *   emit(name, payload) {
   *     const args = [carrier, name, fused(payload)];
   *     const callbacks = ctx.events.dispatch('emit', args);
   *     for (const cb of callbacks) cb(...args);      ← 三个位置参数
   *   }
   *
   * 而 waterfall 走的是 ctx.waterfall(carrier, name, payload)，由 cordis 包装成 (payload, next)。
   *
   * 所以两类事件的回调签名**不一样**：
   *   waterfall（agent/pre-step）→ (payload, next)          ← 一直能用
   *   emit（agent/assistant-stream）→ (carrier, name, payload) ← 我按 (payload) 取，拿到的是 carrier
   *
   * 之前的错误结论「挂上了但宿主不投递」（verdict=no-delivery）其实是我的读参位置错了：
   * payload 是 carrier，`payload.frame` 恒 undefined，于是每个帧都被当成空帧丢掉。
   */
  /*
   * 2026-12-14 模块化：三参数适配（carrier/name/payload）已移到
   * lib/host/hooks/assistant-stream.js —— 本文件不再碰宿主签名。
   */
  /**
   * 挂载（依赖注入版，2026-12-14 模块化）。
   *
   * 原来直接收 ctx 并调 ctx.on —— 那是 core 层碰宿主 API，违反分层。
   * 现在只收一个 subscribe(onChunk) => boolean，由 index.js 传 host 适配器的 mount。
   */
  function attach(subscribe) {
    try {
      if (typeof subscribe !== "function") { s.attached = false; return false; }
      const ok = subscribe(function onChunkPayload(payload) {
        try { onFrame(payload && payload.frame); } catch { /* 监控自己出错绝不能影响对话 */ }
      });
      s.attached = ok !== false;
      return s.attached;
    } catch (error) {
      logger?.warn?.("[toolbox] 思考监控挂载失败（不影响对话）：" + String(error));
      s.attached = false;
      return false;
    }
  }
  /**
   * 挂载结论（2026-12-14 实测后加）。
   *
   * 为什么需要这个：订阅 agent/assistant-stream 会**成功返回**，
   * 但一轮完整的对话跑完，frames 仍然是 0 —— 说明挂上了、收不到。
   *
   * 实测证据（3.74.0 重启后）：
   *   note=attached, attached=true, frames=0, 文件 mtime 1 分 20 秒没变过，
   *   而同一时间对话确实生成了一整轮回答。
   *
   * 对比 `agent/pre-step`（同为 dispatch.waterfall）—— 那个能收能改，预填一直有记录。
   * 所以 emit 与插件的 ctx.on 不是同一条投递路径。
   */
  function verdict() {
    if (!s.attached) return "attach-failed";
    if (s.frames === 0) return "no-delivery";
    return "working";
  }

  /** 比率与判定 —— 面板与自检都读这个。 */
  function snapshot() {
    const ratio = (b) => {
      const total = b.cjk + b.latin;
      if (!total) return null;
      return Math.round((b.cjk / total) * 100);
    };
    return {
      attached: s.attached,
      frames: s.frames,
      chunks: s.chunks,
      unknownChunks: s.unknown,
      events: s.events,
      reasoning: { cjk: s.reasoning.cjk, latin: s.reasoning.latin, cjkPercent: ratio(s.reasoning) },
      answer: { cjk: s.answer.cjk, latin: s.answer.latin, cjkPercent: ratio(s.answer) },
      /* 2026-12-15（audit-zh 剩余 P2）：verdicts 只统计「放行流」—— end 帧时对该 attempt reasoning 的 judgeReasoning 结果；
         被重采样的 attempt 不在里面（拒收/重试计数在 zh-events 的 retry 记录）。命名相同但口径不同，必须标明。 */
      verdictsScope: "passed-only",
      /* v1.20.0：cjkPercent 口径 —— 剥离 URL/路径/标识符/代码后的字符比；纯英文句子仍计入 latin。 */
      countingScope: "chars-after-noise-strip: URL/path/camelCode/filename/UPPER_CONST excluded; plain English kept",
      verdicts: Object.assign({}, s.verdicts),
      lastVerdict: s.lastVerdict || '',
      lastSample: s.lastSample,
      lastUnknownShape: s.lastUnknownShape,
      lastUnknownShapes: (s.lastUnknownShapes || []).slice(),
      verdict: verdict(),
    };
  }

  function reset() {
    s.frames = 0; s.chunks = 0; s.unknown = 0; s.events = 0;
    s.reasoning = { cjk: 0, latin: 0 };
    s.answer = { cjk: 0, latin: 0 };
    s.lastSample = "";
    s.lastUnknownShapes = [];
    s.verdicts = Object.create(null);
    s.lastVerdict = "";
    pending.clear();
  }

  return { attach, onFrame, snapshot, reset };
}