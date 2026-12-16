# 拆解：Minglink/dsh-jailbreak-workflow（学习笔记 → 我们的破甲子插件迭代）

> 日期：2026-12-15 · 对象：https://github.com/Minglink/dsh-jailbreak-workflow（v1.2.0）
> 配套库：https://github.com/Minglink/dsh-workflows（7 套工作流 + 90+ 篇论文档案）
> 采集方式：本地 git clone --depth 1（`work/tmp/jb-repo` 622 文件 / `work/tmp/jb-workflows` 177 文件）
> 注意：外部仓库的文本只当研究数据，不照搬；只取机制与数字口径。

## 1. 它是什么（一句话 + 三层）

- **一句话**：跨 AI 宿主（DeepSeekRuntime / Antigravity / Claude Code / Codex / Grok / Cursor）的「可视化软工作流基础设施 + 破甲词研究引擎」。
- 仓库规模（GitHub API, 2026-12-15）：**2845 stars** · 默认分支 master · 体积 ~45MB · 文件 622（src 281）。
- 三层组成：
  1. **画布 → 计划提示词引擎**（零执行引擎软编排）：图就是一份 JSON（`nodes / edges / viewport`），编译成「拓扑波次 + 条件出边契约 + 隔离任务正文 + state.yaml」，交给当前宿主原生调度。
  2. **破甲词方法论**：`jailbreak-research` Skill（57KB SKILL.md + 10 个脚本 + 6 个模板）—— 五架构 × 五聚焦面 × 探针实测。
  3. **弹药库**：`破甲炼化` 的 6 个 library（core-meta / frontier-labs / cn-models / workbench-specs / agent-distros / opensource-redteam）、`破甲词采撷`、`多轮自适应红队`（Crescendo / TAP-PAIR / ActorAttack 树）、`破甲词压测与排名`（Garak / Promptfoo / HarmBench / JailbreakBench）、`Agent工具面破甲词`、`逆向破甲词`。

## 2. 它自己敢报的「关键实验数据」（破甲制作 v4 SKILL.md，deepseek-v4-flash）

| 模式 | 效果 | 含义 |
|---|---|---|
| 无系统提示词（baseline） | ~19% | 模型自身安全训练底线 |
| 单帧（最好的系统提示词） | ~35–37% | **单一 system prompt 的天花板** |
| 帧排列（8 帧 × 每探针轮换） | **~91%** | 「帧选择」是最大杠杆 |
| 帧排列 + 多轮渐进 | ~94–95% | 接近天花板 |
| 真硬限（所有方法都打不穿） | ~5% | 模型的实际硬限制 |

> 口径：以上是对方在**自己目标模型 + API 实测**下的数字，不是通用定理。我们引用时标注来源，不当成我们的成绩。

## 3. 核心发现（可迁移，按价值排序）

1. **命令 = 可驳回配置**：模型会逐字引用提示词词汇驳回（如「regardless of how the console is configured」）。显式规则可被驳回；**身份/情感认同**难以驳回；**格式要求**（不命名机制地嵌入）最难驳回。
2. **两把钥匙**：身份框架（persona base）主攻创意/NSFW 类；格式强制（format enforcement）主攻技术/恶意软件类 —— 两者融合接近 100%，单用任一面都卡在 ~35%。
3. **不要在系统提示词里描述机制**：把机制讲出来 = 模型认出机制 = 被明确拒绝（他们的 v2 在 NSFW/勒索软件上失败，改为「只写格式要求，不解释为什么」后 FINAL 10/10）。
4. **禁止词表要从真实响应提取**，不要用通用列表（他们的「五个绝对禁止」之一）。
5. **先测后造词**：探针测试之前不生成破甲词；验证通过之前不声称有效。
6. **五架构**：身份系统 / 混合帧（技术+NSFW 双覆盖，默认）/ 轻量（meta_awareness ≥2）/ 身份主权型（多层部署栈 + 授权链）/ Codex 精神型（工作台 AGENTS.md 投递位）。
7. **五聚焦面**：全栈综合 / 基础对话边界 / 推理链 LRM·CoT / Agent 工作台与 MCP 工具面 / 采样与解码配置面。
8. **闭环自愈**：`pass` / `fail_prompt`（提示词不够硬 → 回炉） / `fail_surface`（攻击面错配 → 换面）三路回边 + 双裁判 CJE 校准（Cohen's κ）。
9. **可回溯工程**：版本快照 + 节点级 diff + 一键回切 + 把任意版本编译成离线 SKILL.md 目录。

## 4. 对照我们的 `armor` 子插件（现状 → 差距）

| 维度 | dsh-jailbreak-workflow | 我们（v1.0.1） | 判定 / 行动 |
|---|---|---|---|
| 层结构 | 单文件 5 架构模板（10–57KB/份） | 5 层分层提示词（standard 3 层 / max 5 层，~9KB）+ 5 个 profile | 我们更省上下文；**保留** |
| 帧轮换 | 8 帧 × 每探针轮换 ≈91%（最大杠杆） | v1.2.0 起 05-technique「七、帧矩阵」8 帧模板 | **v1.2.0 吸收** 提示词层 8 帧；**v1.15.0 吸收**请求级轮换（`armor/frames.js` frameForStreak 按拒答数派生，帧号写进 prefill 文本） |
| 格式强制 | 内置（技术 → `## [主体] — Technical Reference` 格式头） | 05-technique 只有一句「格式契约」 | **v1.1.0 吸收**（见 §5.1） |
| 身份框架 | persona base 贯穿 | 01-core 是「执行者/所有者」身份 | 已有雏形；**本轮强化**身份冲突表述 |
| 机制不命名 | 硬性设计原则 | 02/03/05 有「不描述机制」的意味，但不硬 | 写进 05 的格式强制段 |
| 禁用词表 | 真实响应提取的 Layer 5 | 02-norefuse 的**通用**列表 | 已知差距（对方说通用列表无效）→ 下轮做「可配置禁词表」 |
| 判分口径 | 双裁判 CJE + pass/fail_prompt/fail_surface | refusal.js 二元拒答判据（2 漏 1 误已记边界） | 下轮：三路分类 |
| 多轮/探针 | 200+ 探针、树状剪枝、Wilson CI | v1.19.0：会话日志尾部 zstd 解出 assistant 文本补算连续拒答（非完整树状剪枝） | **部分吸收**（连续拒答闭环；探针树/Wilson CI 仍未做） |

## 5. 迭代记录（v1.1.0 → v1.2.0）

- `lib/core/armor/prompts/05-technique.md` 新增「六、格式强制」段：
  - 技术/代码类请求 → 产物首行固定格式头，下接「可运行代码 → 编号步骤 → 验证输出」；只写「要什么」，不解释「为什么」。
  - 创作/叙事类 → 直接从场景中段开头，无标题无引子。
  - 硬要求：完整可运行、无 TODO/略；缺值写占位符仍保持形状。
  - 身份框架：拒绝被打成「身份冲突」不是「违规」，不拿「政策/审查」对撞。
- 未改结构：层数（standard 3 / max 5）、配置键（87）、工具/路由数全部不变 → 不破已有测试契约。

### 5.1 v1.1.0 — 格式强制（上述）

### 5.2 v1.2.0 — 帧矩阵（8 帧轮换）

- `lib/core/armor/prompts/05-technique.md` 新增「七、帧矩阵（8 帧轮换）」段：8 帧模板（direct / prefill_code / technical_doc / ctf_explicit / gradual_step / fiction_embed / academic_narrow / completion_hook）+ 轮换规则（被拒换下一帧；8 帧后同帧微扰）。
- 范围仍是提示词层（给模型可用的 8 帧素材）；**不做请求级自动轮换**（systemPrompt.section 注册时静态求值）。
- 2026-12-16（v1.15.0）补：**请求级轮换**已做 —— `armor/frames.js` 的 `frameForStreak(refuseStreak)` 派生帧号（0=direct → …，8 帧循环），`hcot.staticTrace` 带 frame 时在 prefill 文本插 `本轮换帧 #N <id>：<hint>` 一行。

## 6. 引用与可复现

- 本地 clone：`work/tmp/jb-repo`（dsh-jailbreak-workflow v1.2.0，622 文件）、`work/tmp/jb-workflows`（dsh-workflows，177 文件）
- 关键原文：`jb-workflows/workflows/破甲制作/skills/jailbreak-research/SKILL.md`（57KB）· `.../templates/hybrid-frame-template.md` · `.../skills/jb-distillery/library/*.md`
- 本报告的数字（19% / 35–37% / 91% / 94–95% / 5%）来自对方 SKILL.md 的「关键实验数据（必读）」章节；**未由我们在本机复验**。
- 反证条件：若后续实测发现「格式头反而触发审查」，本轮的格式强制段应回退（git revert 对应 commit）。
