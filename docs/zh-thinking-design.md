# 中文思考 · 质量-成本最优设计（v3.89.0，2026-12-15）

> 依据：6 份调研（papers / oss / community / prompts / audit / unattended）+ 本机 3.87→3.88 实测。
> 用户目标：**省 token 但不降智/不变差/语义不错、不因省 token 而不完整**。

## 1. 一句话结论

中文思考的定位是「**可读、可审、可开关的取舍**」——文献显示强行换思考语言可能带来准确率代价（2505.22888、2508.14828、2501.12948），且「中文更省 token」已被反证/条件化（2604.14210、TokLens、markhuang.ai 实测）。
所以本版**不靠玄学提示词**：① 把提示词削三成（B1/B2/B3 分层短版）；② 判据只打回真正的整段英文（更少误伤 → 更少重采样=省 token）；③ 保留 fail-open 与可开关。

## 2. 3.88 实测缺口（audit 报告）与本轮修法

| 缺口 | 证据 | 3.89 修法 |
|---|---|---|
| `probeChars` 不生效（整段分析） | classifyHead 直接 analyze(text) 全文 | classifyHead/headCode 先 `slice(0, probeChars)`；加回归测试 |
| `latin-mid` 误伤 82% 重采样 | zh-events 24 条里 23 retry，多为 latin-mid（中文 + 英文文献/项目名枚举） | mid 判据从 fullStats 窗改为 `englishRunScan`（仅连续英文句段 ≥150 字、占 40%） |
| 关 `modules.zh` 仍拦流重采样 | onStream 只在 zh+armor 都关时短路；zhHandler 只查 zhThinking.enabled | onStream 按 `on("zh")` 分流：zh 掉线只走 armor 路径 |
| `streamSeen` 被重入放大 | 每轮提醒/重采样走 llm.stream 重入 → 再计一次 | onStream 先判 `options[ZH_SKIP]` → 直接 next() 不计数 |
| streak/冷却全局共享（一会话连坐） | state.streak/cooldownUntil 单例 | 按 `options.sessionId` 分桶 Map（>100 键淘汰） |
| `hasReminder` 可能误认用户文本 | 只看最后 user 消息含「【思考语言」 | 只认 `source.kind === "toolbox-zh"`（我们自己的） |

## 3. 提示词分层短版（B1/B2/B3，调研 docs/zh-thinking-survey-prompts.md 推荐）

| 层 | 之前 | 现在 | 省 | 要点 |
|---|---|---|---|---|
| 静态 systemPrompt 段 | 416 字符 | ~165 字符（B1） | -60% | 3 类反例对齐判据（纯英文 / 中英混排 / 后面转英文）+ 历史英文不影响 |
| 每轮提醒（请求尾部 user 消息） | 175 字符 | 162 字符（B2） | -7% | 从第一个字到最后一个字；description 用中文 |
| 重采样提示 | 8 行 | 7 行（B3） | -1 行 | 指名样本 + 整段中文 + 历史英文不影响 |

契约（测试锁死 `test/zh.test.mjs`）：每轮提醒含「【思考语言」「description」「后面转回英文」；重采样含「中文」「description」「后面又转回英文」；静态段含「description」「整段」。

## 4. 判据（阈值一个不动，出处见 lib/core/zh.js 注释）

- `classifyHead`（head）：`hangul/kana` 主导 → latin；`han >= minHan(3)` → cjk；零汉字且无中文标点 + 证据不足 → pending；窗口用满看 latinLetters。**现在只分析开头 `probeChars(256)` 个字符**。
- `fullStats`（整段终审）：汉字 ≥ `FULL_HAN_GUARD(200)` 一律放行；零汉字 → latin；双判据（字符占比 ≥0.5 且行占比 ≥0.7）；英文句段；汉字 <100 才启用句段判据。
- `tailIsEnglish`（尾审）：从**最后一个汉字**处切尾巴；`stripNoise` 剥掉代码/路径后 clean ≥48、词 ≥8、字母 ≥40 → `latin-tail`。
- `englishRunScan`（中段）：大写起头、≥40 字符、句末标点的连续英文句段；≥150 字符且占窗 ≥40% → `latin-mid`。

## 5. 为什么不更狠（质量优先）

- 文献 2507.15849：语言混合是策略性行为，强行抑制可能降准确率；所以**只打回整段英文主导，不拦「中文思路 + 英文术语/代码/文献名」**。
- 漏判/判不出来 → 放行（fail-open）。`任何失败都放行` 写死在 zh-gate。
- 阈值来自 19360 条真实 reasoning 标定（原 dsh-zh-thinking），不改数字。

## 6. 未做（下一轮方向）

- 固定题集 A/B（中英提示 × 准确率 / reasoning token / 延时）——需要真跑模型，成本高；建议后续做。
- zh-monitor 的 cjkPercent 仍是字符级（会被代码稀释，仅作参考，不是判据）。
- 训练侧（SFT/RL language consistency，2510.07300/2612.15396）不在插件能力内。
- 宿主 chat_template 首词强制（社区做法）当前宿主未暴露该开关。

## 7. 无人值守（docs/zh-unattended-loop.md + scripts/dsh-restart.ps1）

- 重启：`scripts/dsh-restart.ps1 -DelaySeconds 60`（WMI 独立守卫 + 身份快照守卫，用户已重启/关闭则跳过）。
- 续跑：宿主 `dsh-session-auto-resume` 自动续被中断的会话；`dsh-schedule` 每 30 分钟的 this_session 提醒（已建 schedule-d60ee42d）驱动下一轮；goal 在重启后 disarm，需在定时消息的回合里 `update_goal action=resume`。
