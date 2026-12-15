/**
 * llm/stream 流包装计时（v1.14.0，2026-12-16）。
 *
 * 依据：docs/perf-survey.md 的「未做」—— OTel GenAI 语义约定的时延维度
 * （gen_ai.client.operation.duration 一类）我们一直没有。这里只做最小观测：
 * 从拿到流到流结束的总时长（ms）、首 chunk 时延（ttftMs）、chunk 数（chunks）。
 *
 * 纪律：**透明包装** —— 读不出 asyncIterator 就原样返回（不包装）；
 * 只观测，不改 chunk、不吞错（next 的错误原样抛回）；onEnd 抛错也被吞。
 */

/**
 * @param {any} stream  llm/stream 返回的异步可迭代对象
 * @param {(span: {ms:number, ttftMs:number|null, chunks:number, error?:string}) => void} onEnd
 * @returns {any} 原 stream 或包装后的对象
 */
export function wrapStreamTiming(stream, onEnd) {
  if (!stream || typeof stream[Symbol.asyncIterator] !== "function") return stream;
  const t0 = Date.now();
  let ttft = null;
  let chunks = 0;
  let finished = false;
  function report(error) {
    try {
      if (typeof onEnd === "function") {
        onEnd({ ms: Date.now() - t0, ttftMs: ttft === null ? null : ttft - t0, chunks: chunks, error: error ? String((error && error.message) || error).slice(0, 120) : undefined });
      }
    } catch { /* 观测失败不影响流 */ }
  }
  return {
    [Symbol.asyncIterator]() {
      const it = stream[Symbol.asyncIterator]();
      return {
        async next() {
          try {
            const step = await it.next();
            if (step && step.done) { if (!finished) { finished = true; report(null); } }
            else { chunks += 1; if (ttft === null) ttft = Date.now(); }
            return step;
          } catch (error) {
            if (!finished) { finished = true; report(error); }
            throw error;
          }
        },
        async return() {
          try { if (typeof it.return === "function") await it.return(); } finally { if (!finished) { finished = true; report(null); } }
          return { done: true, value: undefined };
        },
        async throw(error) {
          if (typeof it.throw === "function") return it.throw(error);
          throw error;
        },
      };
    },
  };
}
