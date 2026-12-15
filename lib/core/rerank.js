/**
 * LLM 重排：对已召回的 top-N 做一次「按相关性重排 + 剔除不相关」。
 *
 * 为什么还需要它（对照 mem0 的 reranker/llm/）：
 *   我们的 recall 已经做了混合打分（BM25 + 向量 + 实体 + 时效 + 图扩散）。
 *   但那是**打分器的算术**，不是**读完内容后的判断**。
 *   典型错判：query「怎么让对话不卡」，而「上下文窗口改 1M」这条靠词面+向量拿高分，
 *   可它答的是「窗口多大」不是「卡住怎么办」——只有真读了才分得出来。
 *
 * 为什么默认关闭：
 *   一次 LLM 调用 1~3 秒 + 一次计费。toolbox_recall 在每轮 pre-step 里都可能被调，
 *   默认开等于给每轮加几秒。所以做成显式 opt-in（toolbox_recall rerank=llm）。
 *
 * 关键技巧（照 mem0 的做法）：**让模型用序号，不让它复述 id**。
 *   mem0 源码注释写得很白：`# Map UUIDs to integers (anti-hallucination)`。
 *   让模型输出 [3,1,5] 它不会编；让它输出 32 位 hex 它一定编。
 */

const RERANK_PROMPT_HEAD = [
  "你是检索重排器。给你一个查询和若干候选记忆，请按「与查询的真实相关性」重新排序。",
  "",
  "判据（按优先级）：",
  "1. 这条记忆能不能**直接回答**查询？能回答的排最前。",
  "2. 只是「话题相近」但答不上问题的，排后。",
  "3. 完全无关的，**不要放进结果**。",
  "",
].join("\n");

function buildPrompt(query, candidates) {
  const lines = [RERANK_PROMPT_HEAD];
  lines.push("## 查询");
  lines.push(String(query ?? "").slice(0, 600));
  lines.push("");
  lines.push("## 候选");
  candidates.forEach((c, i) => {
    lines.push("[" + (i + 1) + "] " + String(c.text ?? "").replace(/\s+/g, " ").slice(0, 240));
  });
  lines.push("");
  lines.push("## 输出（只输出 JSON，不要解释，不要 markdown 代码块）");
  lines.push('{"order":[3,1,5]}');
  lines.push("");
  lines.push("order 里填上面候选的**方括号数字**（不是记忆 id），从最相关到最不相关排列。");
  lines.push("只保留真正相关的；一条都不相关就输出 {\"order\":[]}。");
  return lines.join("\n");
}

function stripFence(s) {
  const t = String(s ?? "").trim();
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  return m ? m[1].trim() : t;
}

/**
 * @param {string} query
 * @param {Array<{id:string, text:string}>} candidates
 * @param {{base?:string, key?:string, model?:string, timeoutMs?:number}} opts
 * @returns {Promise<Array>} 重排后的候选（可能变短）；失败返回 null（调用方保留原序）
 */
export async function llmRerank(query, candidates, opts = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (list.length <= 1) return list;
  const base = String(opts.base ?? process.env.DSH_MODEL_BASE ?? "http://127.0.0.1:7863/v1").replace(/\/+$/, "");
  const key = String(opts.key ?? process.env.DSH_MODEL_KEY ?? "test_key");
  const model = String(opts.model ?? process.env.DSH_MODEL ?? "cn:deepseek-v4.1-flash");
  const timeoutMs = Math.max(5000, Number(opts.timeoutMs ?? 60000));

  try {
    const res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: buildPrompt(query, list) }],
        temperature: 0,
        max_tokens: 400,
        stream: false,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) return null;
    const parsed = JSON.parse(stripFence(text));
    const order = Array.isArray(parsed?.order) ? parsed.order : null;
    if (!order) return null;
    const out = [];
    const seen = new Set();
    for (const n of order) {
      const i = Number(n);
      if (!Number.isInteger(i) || i < 1 || i > list.length) continue;
      const item = list[i - 1];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  } catch {
    // 失败返回 null：调用方保留原序，绝不因为重排失败把结果清空
    return null;
  }
}