# 注入静态优先、动态兜底

**状态**：已采纳（2026-12-14）

## 背景

「思考必须用中文」这条约束有两个可注入的位置：`systemPrompt` 段（常驻）与 pre-step 每轮消息。
此前两处都注，同一件事说了两遍。

## 决策

静态层注册成功 → pre-step **不注**（`injectionLedger.zhStatic = true`）；
静态层不可用（宿主没有 `systemPrompt` 服务）→ pre-step 补一条降级版。

## 为什么不直接删掉 pre-step 那条

宿主可能没有 `systemPrompt` 服务（老版本/裁剪版）。直接删，那些环境里思考语言就彻底没人管了。

## 后果

- 正常环境：一条约束，一次，常驻
- 缺服务环境：自动降级，行为不缺失
- 代价：多一个布尔量要维护（`injectionLedger`），且必须由门禁保证「单份」

## 关联

`docs/injection-matrix.md` §三、§八。

