# 中文思考 A/B 基准（3.91.0）

> 目的：把 audit G6「省 token 不降智无证据」变成可复现的数字。

## 预注册（先写口径，再跑数据）

- **题集**：`docs/zh-ab-prompts.example.jsonl`（10 题示例，链路用）；正式评测用 MMLU / CMMLU / MATH-500 / MGSM 的固定种子抽样，题集文件与 commit 一起记。
- **两组**：A = 无系统提示（模型默认）；B = `ZH_THINKING_RULES`（本插件 system prompt 静态段，3.90 起每轮提醒默认关）。
- **指标**：accuracy%（`scoreAnswer`：完全一致 / 选项字母 / 包含；无 expected 不计分）、avg prompt / completion / reasoning tokens、avg ms、reasoning 或 answer 的汉字占比（`zhRatio`）。
- **判定**：B 组 accuracy 不低于 A（差值在抽样误差内）、且 reasoning token 或语言一致率有正向变化 → 认定「省 token 不降智」。否则如实记录并回退对应改动。

## 用法

```bash
# 只打印会发多少请求，不联网
node scripts/zh-ab-bench.mjs --dry-run --prompts docs/zh-ab-prompts.example.jsonl

# 真跑（OpenAI-compatible 端点；本机 workbuddy 网关在 127.0.0.1:7863/v1）
OPENAI_API_KEY=... node scripts/zh-ab-bench.mjs \
  --base-url http://127.0.0.1:7863/v1 --model cn:deepseek-v4.1-flash \
  --prompts docs/zh-ab-prompts.example.jsonl --out work/tmp/zh-ab.json
```

## 现状（2026-12-15）

- 脚手架 + 4 条单测已落地（`test/zh-ab-bench.test.mjs`）。
- 本机网关 `127.0.0.1:7863/v1/models` 返回 401（需要 `WORKBUDDY_CN_API_KEY`），而 `run_code` 环境没有该变量 → **尚未跑出真数据**，本文件不放结果。
- 拿到 key 后一条命令即可出表；把 `--out` 的 JSON 与 `toMarkdown(summary)` 写进 `docs/zh-thinking-ab-results.md`。
