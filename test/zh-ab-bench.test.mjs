import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { normalizeAnswer, scoreAnswer, parsePromptFile, summarize, toMarkdown, zhRatio, runBench } from "../scripts/zh-ab-bench.mjs";

test("A/B 判分：选项字母、数字完全一致、包含、无 expected", function () {
  assert.equal(normalizeAnswer("  A  "), "a");
  assert.equal(scoreAnswer("B", "b"), 1);
  assert.equal(scoreAnswer("答案是 C", "C"), 1);
  assert.equal(scoreAnswer("42", "42"), 1);
  assert.equal(scoreAnswer("四十二", "42"), 0);
  assert.equal(scoreAnswer("这是 H2O 的分子式", "H2O"), 1);
  assert.equal(scoreAnswer("x", ""), null);
});

test("A/B 题集解析：JSONL + 注释 + 自动补 id", function () {
  const p = parsePromptFile('{"id":"a","prompt":"1+1","expected":"2"}\n# 注释\n\n{"prompt":"x"}\n');
  assert.equal(p.length, 2);
  assert.equal(p[0].id, "a");
  assert.equal(p[1].id, "2");
  assert.equal(p[1].expected, "");
});

test("A/B 汇总：accuracy / 平均 token / 汉字占比", function () {
  const s = summarize([
    { assignment: "A", score: 1, promptTokens: 10, completionTokens: 20, reasoningTokens: 5, elapsedMs: 100, zhRatio: 50 },
    { assignment: "A", score: 0, promptTokens: 10, completionTokens: 30, reasoningTokens: 15, elapsedMs: 200, zhRatio: 70 },
    { assignment: "B", score: null, promptTokens: 5, completionTokens: 5, reasoningTokens: 0, elapsedMs: 50, zhRatio: null },
  ]);
  assert.equal(s.length, 2);
  assert.equal(s[0].accuracy, 50);
  assert.equal(s[0].avgCompletionTokens, 25);
  assert.equal(s[0].zhRatioAvg, 60);
  assert.equal(s[1].accuracy, null);
  assert.ok(toMarkdown(s).includes("accuracy%"));
});

test("A/B 汉字占比：纯中文 100、中文+abc 75", function () {
  assert.equal(zhRatio("中文思考"), 100);
  assert.equal(zhRatio("中文中文中文abc"), 67);
  assert.equal(zhRatio(""), null);
});

test("runBench 端到端（本地桩 HTTP）：请求形状 / usage / 判分 / 汉字占比", async function () {
  const requests = [];
  const server = http.createServer(function (req, res) {
    let body = "";
    req.on("data", function (c) { body += c; });
    req.on("end", function () {
      const j = JSON.parse(body);
      requests.push(j);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        choices: [{ message: { content: "5", reasoning_content: "我们先算 2+3 等于五，这是中文推理。" } }],
        usage: { prompt_tokens: 11, completion_tokens: 22, completion_tokens_details: { reasoning_tokens: 9 } },
      }));
    });
  });
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  try {
    const rows = await runBench({
      baseUrl: "http://127.0.0.1:" + port + "/v1", apiKey: "k", model: "m",
      prompts: [{ id: "1", prompt: "2+3=?", expected: "5" }],
      assignments: [{ name: "A", system: "" }, { name: "B", system: "中文" }],
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].messages.length, 1);
    assert.equal(requests[1].messages.length, 2);
    assert.equal(requests[1].messages[0].role, "system");
    assert.equal(requests[0].messages[0].role, "user");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].score, 1);
    assert.equal(rows[0].promptTokens, 11);
    assert.equal(rows[0].completionTokens, 22);
    assert.equal(rows[0].reasoningTokens, 9);
    assert.ok(typeof rows[0].zhRatio === "number");
    assert.ok("answerZhRatio" in rows[0], "answer 的汉字占比应单列 answerZhRatio");
    const sum = summarize(rows);
    assert.equal(sum.length, 2);
    assert.equal(sum[0].accuracy, 100);
  } finally {
    server.close();
  }
});
