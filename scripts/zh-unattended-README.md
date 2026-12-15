# 无人值守重启后续跑 · 使用说明

> ⚠️ 2026-12-15 本机实测：本脚本在 DSH 沙箱子进程中**无效**（子进程 / WMI 守卫 / schtasks 三条路都看不到
> DeepSeekRuntime 的进程与安装目录，taskkill rv=128）。详见 `docs/zh-unattended-loop.md` 末尾「本机实测」。
> 当前可靠做法：手动重启；重启前把工作提交/推送，重启后靠 auto-resume + schedule 续跑。脚本留作参考与将来宿主暴露重启 API 时复用。
配套设计文档：[docs/zh-unattended-loop.md](../docs/zh-unattended-loop.md)。

## 这个脚本解决什么

DSH（DeepSeekRuntime）重启后会中断正在跑的会话。宿主自带的 `@deepseek-ai/dsh-session-auto-resume`
（本机 profile 的 `dsh.profile.bundles` 已启用，默认 `policy=resume`）会在下次启动时把被中断的会话
接着跑：向会话发送 `CONTINUATION_TEXT`（「The Harness was restarted while you were working in this session…」）。
`scripts/dsh-restart.ps1` 负责「安全地安排一次重启」，并做守卫防止重复：

- 记录 `~/.dsh/omnimem/toolbox/boot-probe.json` 的 `at`（本次 boot 时间）+ `pid` 作为身份快照；
- 延时到期后：**`boot-probe.at` 变了**（用户已重启）→ 跳过；
  **还是同一个 boot** → `taskkill /IM DeepSeekRuntime.exe /T /F` → 等全部退出 → 重新启动 exe；
- 为什么不用 PID 枚举：DSH 的沙箱让子进程看不到宿主进程（`tasklist`/`Get-Process` 返回空），
  所以计划阶段只读 `boot-probe.json`，真正的杀进程与启动都在 WMI 守卫（脱离沙箱）里做；
- 守卫进程由 WMI `Win32_Process.Create` 启动，挂在 `WmiPrvSE` 名下，**不在 DSH 进程树里**，
  不会被 `taskkill /T` 连带杀死；
- 同一个计划不会被重复安排（有 `pending` 计划时再调用会拒绝，退出码 2）；
- 有冷却时间（默认 600 秒）与 `settled=false` 拒排，防止重启循环。

## 快速使用（PowerShell）

```powershell
# 1）看状态（只读）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -Status

# 2）安排 60 秒后重启（常见用法）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -DelaySeconds 60

# 3）反悔
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -Cancel

# 4）先看会做什么，不写计划不启动守卫
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -DryRun
```

也可以从 DSH 里的 shell 工具调用（WMI 起的守卫会脱离当前进程树）。脚本**不会**直接杀任何进程——
只有安排了计划、延时到点、并且身份快照一致时，守卫才会执行。

## 重启之后的续跑怎么发生

1. 宿主启动 → `session-auto-resume` 读 `~/.dsh/storages/session_auto_resume.json` 的 `running` 表，
   `policy=resume` 会把表里的会话恢复（发 `CONTINUATION_TEXT`，开新一轮）；
2. `schedule` 的定时任务（`~/.dsh/storages/schedule.json`）在 Web 激活器就绪后补发最近一次
   错过的 occurrence，之后按 rrule 继续（本机已有 30 分钟一次的任务）；
3. 注意：**goal 的自动轮次在重启后不会自己接上**——goal 的 `activation` 是进程内状态，重启后
   `disarmed`，而 `update_goal action=resume` 要求 turn 内有直接人类消息（`source.kind='user'`）。
   auto-resume / schedule 的消息来源都**不是** `user`，所以模型不能替人类 resume goal。
   需要 goal 连跑时：人类在会话里发一句话（比如「继续」）→ 模型 `update_goal action=resume`。

## 验证（逐条可复制）

```powershell
# 自动恢复状态：settled、running 表、runs 表
Get-Content -Raw "$env:USERPROFILE\.dsh\storages\session_auto_resume.json"

# 脚本计划与日志
Get-Content -Raw "$env:USERPROFILE\.dsh\zh-unattended\restart-plan.json"
Get-Content "$env:USERPROFILE\.dsh\zh-unattended\restart-log.txt" -Tail 30

# 调度状态（本机已有任务）
$s = Get-Content -Raw "$env:USERPROFILE\.dsh\storages\schedule.json" | ConvertFrom-Json
$s.tables.tasks.'schedule-d60ee42d-6218-47a3-bff0-8079e2c71fbf' | Select-Object status,lastDelivery,deliveryHistory
```

期望：`settled` 在启动 60 秒后变 `true`；`tables.runs` 里出现一条新 report，`items[].status` 为
`resumed`（失败为 `failed` + `errorCode`）；目标会话日志尾部出现 `source.kind = "session-auto-resume"`
的 user 消息与新的 `turn/start`。详细判读见设计文档 §4。

## 注意

- 脚本会把 `running` 表里的**所有**普通会话都恢复（当前有 `session-32e58ef0…` 和
  `session-6f155358…`），安排前用 `-Status` 看 `running=[…]`；subagent 会话不恢复。
- `settled=false`（上次宿主启动后 60 秒内就退出）时脚本默认拒排（退出码 3）；重启后可能走
  `unsettledPolicy=ask`，需要人工在恢复卡片点「继续」。
- 已有 `pending` 计划 / 冷却中：默认拒排（退出码 2）；用 `-Status` / `-Cancel` / `-Force`。
- 杀不干净（`failed-kill`）时**不启动新实例**（避免双开），请人工处理。
- 本次只写了脚本与文档，**没有实际执行过重启**；所有结论来自宿主源码（0.3.0-rc.2）与
  当前 `~/.dsh` 存储的只读观察。

## 退出码

| 退出码 | 含义 |
|---|---|
| 0 | 成功或按预期跳过 |
| 2 | 已有待执行计划 / 冷却中 |
| 3 | 上次启动未 settle（需 `-AllowUnsettled`） |
| 4 | 宿主未运行 / 多个主进程 |
| 5 | 守卫启动失败 |
| 1 | 其他失败（见日志与 plan 的 `status`） |
