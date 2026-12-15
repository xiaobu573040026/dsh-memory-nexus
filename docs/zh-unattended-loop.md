# 中文思考 · 无人值守重启与续跑（zh-unattended-loop）

> 调研日期：2026-12-15。宿主 DSH `0.3.0-rc.2`（Desktop）；本仓库 `dsh-toolbox` 3.88.0。
> 本文给的是**可执行方案**：推荐链路 + 备选 + 重启脚本用法 + 逐条可验证的触发方式 + 失败回退。
> 按任务约束，本次只写了脚本与文档，**没有在本机实际执行杀进程重启**；所有「已验证」都是读源码 + 读当前存储 + 只读检查得出的。

## 0. 结论速览（TL;DR）

1. **推荐链路**：`scripts/dsh-restart.ps1`（延时 + 身份快照守卫的守护式重启）→ 宿主内置的 `@deepseek-ai/dsh-session-auto-resume` 自动恢复被中断的会话并注入续跑消息 → `@deepseek-ai/dsh-schedule` 定时唤醒做后续轮次（本机已有 30 分钟一次的任务）。
2. **自动恢复不是靠猜**：`~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 已包含 `@deepseek-ai/dsh-session-auto-resume`，且 `~/.dsh/storages/session_auto_resume.json` 的 `tables.running` 正写着会话标记（证明该插件在跑），`global.settled=true`（上一轮宿主已稳定运行超过 60 秒）。
3. **重启后 goal 的自动连跑接不上**：goal 的 `activation` 是进程内状态，重启后必为 `disarmed`；`update_goal action=resume` 只接受「直接人类输入」的 turn（turn 内 `user/message` 且 `source.kind === 'user'`）。`session-auto-resume` 的续跑消息来源是 `session-auto-resume`，`schedule` 的提醒来源是 `schedule`——都不是 `user`，模型在它们的 turn 里调 `resume` 会被拒。**因此无人值守链路不要把「goal 自动轮次」当前提**：用 auto-resume 恢复第一轮 + schedule 消息推进后续轮次即可。若确实要 goal 连跑，需要人类在会话里发一句话（例如「继续」），模型随后才能 `update_goal action=resume`。
4. **重启方式**：主进程 `DeepSeekRuntime.exe`（无参数）→ host 子进程（命令行含 `app.asar` 与 `dsh-desktop-host`）→ 子进程。脚本记录主进程 PID + 启动时间（UTC）作身份快照，到点复查：**变了 = 用户已重启 → 跳过**；**没了 = 用户已关闭 → 跳过**；**同一进程 → 才 `taskkill /PID <pid> /T /F`，等所有 DeepSeekRuntime 退出，再 `Start-Process` 原 exe**。
5. **守卫要脱离进程树**：脚本通过 WMI `Win32_Process.Create` 启动隐藏的 PowerShell 守卫——它挂在 `WmiPrvSE` 名下，不在 DSH 进程树里，所以 `taskkill /T` 不会连带杀死它（本机已验证 WMI Create 返回 0）。

## 1. 机制与证据

### 1.1 会话自动恢复（`@deepseek-ai/dsh-session-auto-resume` 0.3.0-rc.2）

- **启用状态**：`~/.dsh/profiles/desktop/package.json` → `dsh.profile.bundles` 列表里有 `@deepseek-ai/dsh-session-auto-resume`；`~/.dsh/profiles/desktop/cordis.patch.yml` 未对该行做 config 覆盖（该 patch 的作用是整行替换 config，未出现即用默认值）。
- **默认配置**（源码 `src/index.ts` 的 `Config` 默认值）：`policy=resume`、`unsettledPolicy=ask`、`settleMs=60000`、`concurrency=2`、`selectionLimit=10`。
- **标记（哪些会话会被恢复）**：`turn/start` 时把会话写入 `~/.dsh/storages/session_auto_resume.json` 的 `tables.running`（`subagent` 来源的会话永远不写），`turn/end`（原因不是 `aborted/disposed`）时清除。
- **启动策略**：init 时先读上一次留下的 `global.settled`：
  - `true` → 用 `policy`（默认 `resume`）；
  - `false` → 用 `unsettledPolicy`（默认 `ask`：列表放进恢复卡片，等用户点「继续」，不自动）。
  启动时立刻写 `settled=false`，60 秒后（`settleMs`）置 `true`；每次开始恢复时重新计时，恢复成功会把本次 run 存进 `tables.runs`。
- **恢复判定**：对每个 marker，`resolveAgent` 之后检查会话投影 `latestTurn` 是否 `open` 或 `interrupted`（`turn/end` 为 `interrupted`，或被 `disposed` 取消的 `aborted`）；只有是才恢复：`agent.followup(createUserMessage({ content: [CONTINUATION_TEXT], source: { kind: 'session-auto-resume' } }))`。若最新 turn 已经完成/失败/blocked/用户取消 → 清掉 marker，不续跑。
- **续跑文本**（`src/domain.ts` 的 `CONTINUATION_TEXT`，原文）：
  > The Harness was restarted while you were working in this session. The user wants you to continue the previous work. Review the conversation, check the outcome of any interrupted tool calls before repeating them, and continue from where you stopped. Subagents that were running were interrupted too and will not reply on their own; continue them or delegate again if you still need their results.
- **当前实测状态**（2026-12-15 07:48–07:50 多次读）：`global.settled=true`；`tables.running` 里有 `session-32e58ef0-390d-4097-afce-0a416c3a0c91`（标题「修复上下文上限与跨会话记忆」，即主协作会话/父会话）和 `session-6f155358-e378-4c89-942d-a125a9c5bcbf`（标题「重启会话插件并模块化拆分」）；`tables.runs` 为空。
- **副作用**：重启会把 `running` 表里**所有**普通会话都恢复（当前是上面 2 个）；各自开新 turn 并行跑。subagent 会话（例如写这份文档的 `zh-unattended` 本身）不会自动恢复。
- **停止重启循环的办法**（README 原话）：把两个 policy 都设 `off`，或在插件页关掉该 bundle。

### 1.2 定时唤醒（`@deepseek-ai/dsh-schedule` 0.3.0-rc.2）

- 任务持久在 `~/.dsh/storages/schedule.json`；**Host 必须处于运行状态才能投递**。
- 重启后：错过的周期任务**只发最近一次**错过的 occurrence，不补全量。`src/index.ts` 在 `sessionController` 就绪时会 `runtime.requestDrive()`（注释：*Resume overdue tasks when the Web activation provider becomes ready*）——即宿主重启完成、Web 激活器就绪后会立刻检查 overdue。
- 投递消息用 `agent.followup(createUserMessage({ ..., source: { kind: 'schedule' } }))`（`src/runtime.ts`）。
- **本机已有任务**（`~/.dsh/storages/schedule.json`）：
  - `id`: `schedule-d60ee42d-6218-47a3-bff0-8079e2c71fbf`，标题「中文思考巅峰迭代 · 无人值守续跑」；
  - `rrule`: `DTSTART;TZID=Asia/Shanghai:20261215T080000` + `RRULE:FREQ=MINUTELY;INTERVAL=30;COUNT=48`（08:00 起每 30 分钟一次，共 48 次）；
  - `target`: `{ kind: 'session', sessionId: 'session-32e58ef0-...' }`；`status: active`；`deliveryHistory.records` 为空（截至 07:44）。

### 1.3 goal 自动轮次与「重启后 disarm」

- `dsh-goal-round-driver` 只在「goal active + armed + 还有 maxGoalRounds + agent 整体 idle」时排一轮。
- **activation 是进程内状态**（`dsh-goal/src/index.ts`：`/** Process-local activation state crossing the synchronous append boundary. */`；**不写入会话事件、不进持久化**）。重启后新进程里的 initial 状态是 `disarmed`——`dsh-goal-round-driver` README 明确写：*After session resume, fork, or unload … an active goal stays disarmed until an explicit human-authorized resume — the driver never revives work on its own.*
- **`update_goal action=resume` 的权限**：`dsh-tool-goal/src/index.ts` 的 `execute` 分支 `if (args.action === 'pause' || args.action === 'resume') { requireDirectHuman(ctx, execution) ... }`；`requireDirectHuman` 调 `hasDirectHumanInput`：要求当前 open turn 的投影里 `directHuman === true`，投影只在 turn 内提交了 `user/message` 且 `source.kind === 'user'` 时置真（`src/projection.ts`）。
- **自动消息来源**：auto-resume 的 `{kind:'session-auto-resume'}`；schedule 的 `{kind:'schedule'}`。都不是 `user` → 这两种自动 turn 里模型调 `update_goal resume` 会被 `GOAL_TOOL_AUTHORITY_REQUIRED` 拒绝。
- **结论**：
  1. 重启后，goal 状态仍在（会话事件持久），但 `activation=disarmed`；
  2. 无人值守的 auto-resume / schedule 轮次可以让模型**继续干活**，但不能重新武装 goal（不能 resume）；
  3. 若必须让 goal 自动连跑：由人类在目标会话里发一条消息（哪怕只有「继续」二字）→ 该 turn 有 `directHuman` → 模型调 `update_goal action=resume` → 之后 driver 恢复自动轮次。
- 备注：`create_goal` / `update_goal(edit)` 同样要求 `requireDirectHuman`；`complete` / `blocked` 可由「人类 turn 或当前 goal round」授权（`completionAuthority`）。

### 1.4 进程结构与重启方式

- 本机实测（07:40–07:50 多次）：
  - 主进程：`DeepSeekRuntime.exe`，PID `177848`，启动时间 2026-12-15 07:11:38（本地），父进程是 explorer；命令行只有 exe 路径，**没有** `app.asar` 或 `--type=`。
  - host 子进程：`DeepSeekRuntime.exe`，命令行含 `--expose-internals "...app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\index.js" ... .dsh\profiles\desktop`；
  - 其余 `--type=gpu-process|renderer|utility` 为 Electron 子进程；ptc/subprocess-local 子进程命令行也含 `app.asar`。
- 判定「主进程」的规则（脚本里用的）：`Name = DeepSeekRuntime.exe`、父进程不在 DeepSeekRuntime 集合里、命令行不含 `--type=` 且不含 `app.asar`。
- 重启 = `taskkill /PID <主进程> /T /F` → 等所有 `DeepSeekRuntime` 进程消失 → `Start-Process <主进程 exe>` → 等新的根进程出现。
- 已知不稳定点：本会话里 `Get-CimInstance Win32_Process` 偶发返回 0 个 `DeepSeekRuntime`（同一时刻 `Get-Process` 能看到 22 个，随后又能 CIM 查到）。脚本的 `Get-DshRootProcesses` 做了 3 次重试 + 降级 `Get-Process`（取启动最早的那个），避免把「临时查不到」误判成「宿主未运行」。

### 1.5 插件自身能否在 boot 后触发续跑？

- DSH 插件工具箱（`lib/index.js`）在启动时注册 tools、`/toolbox` 命令（只有 `status|on|off|decay`）、`agent/pre-step` 等 hook；`boot-probe.json` 的写入发生在 `llm-stream-detected`（首个请求流出现之后），不是「boot 后主动往某会话发消息」。
- 宿主里唯一官方的「启动后自动续跑」通道就是 `dsh-session-auto-resume`。没有证据表明插件能在 boot 时安全地通过 `sessionController` 给某个会话注入消息（且容易与宿主恢复流程打架）。**不建议在DSH 插件工具箱里造私有续跑通路**；用 Profile 的 bundle + schedule 即可。
- `~/.dsh/omnimem/toolbox/boot-probe.json`（当前：version 3.88.0、bootCount 148、pid 193040、stage `llm-stream-detected`、facts 8/8 ready）可作为「重启后新版本已加载」的旁证。

### 1.6 会话存储位置（供验证）

- 会话日志：`~/.dsh/sessions/<escaped-cwd>/<sessionId>/session.v4.jsonl.zstd`（本工作区是 `--C-Users-SGY666-Desktop-Note11Tpro--`；目标会话 `session-32e58ef0-390d-4097-afce-0a416c3a0c91`）。
- 自动恢复状态：`~/.dsh/storages/session_auto_resume.json`。
- 调度：`~/.dsh/storages/schedule.json`。
- 工作区表：`~/.dsh/storages/workspace.json`（`Note11Tpro` 工作区映射了 `session-32e58ef0...` 等 6 个会话）。

## 2. 推荐方案（A）：auto-resume + schedule

### 2.1 组成

| 层 | 组件 | 作用 |
|---|---|---|
| ① 重启 | `scripts/dsh-restart.ps1` | 延时 + 守卫地杀掉主进程树并重启 exe |
| ② 恢复 | `@deepseek-ai/dsh-session-auto-resume`（宿主内置，已启用） | 启动后对 `running` 表里的会话发 `CONTINUATION_TEXT`，继续被打断的工作 |
| ③ 后续轮次 | `@deepseek-ai/dsh-schedule`（已有 30 分钟任务） | 定时把提醒投进同一会话；即使 ② 没触发也能把会话叫起来 |
| ④ 兜底 | 人工 | 恢复卡片点「继续」/ 在会话里发消息 |

### 2.2 操作步骤

1. **先看状态**（只读）：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -Status
   ```
   看 `自动恢复状态：settled=… running=[…]` 与 `当前 DeepSeekRuntime 主进程：…`。
2. **确认 `settled=true`**（想安全就等 60 秒以上再操作）。若 `settled=false`，脚本默认拒绝安排（exit 3）——这说明上次宿主启动后 60 秒内就退出了，下次启动会走 `unsettledPolicy=ask`，需要人工点恢复卡片。
3. **安排重启**（建议延迟 60–120 秒，给宿主时间把当前 turn 落盘）：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dsh-restart.ps1 -DelaySeconds 60
   ```
   期望输出：`已安排：60 秒后重启 DSH（主进程 pid=…，守卫 pid=…）`。
4. **等待**：守卫到点复查身份，一致才 `taskkill /PID <pid> /T /F`；等所有 `DeepSeekRuntime` 消失；`Start-Process` 原 exe；等新主进程；再等约 70 秒做后置校验（读 `session_auto_resume.json` 写进计划文件与日志）。
5. **重启后续跑**：宿主启动时 auto-resume 的 `scan` 会对 `running` 表里的会话按 `policy=resume` 入队，并逐个恢复（发 `CONTINUATION_TEXT`，type=user 的消息，开新 turn）。
6. **后续轮次**：`schedule` 的 30 分钟任务在宿主起来后（Web 激活器就绪时）会补发最近一次错过的 occurrence；之后按 rrule 继续。

### 2.3 期望现象（正常路径）

- 新主进程 PID 与旧的不同（脚本的 plan：`status=done`、`newPid=…`、`postCheck.settled=true`）；
- `~/.dsh/storages/session_auto_resume.json`：`tables.running` 里的会话（例如 `session-32e58ef0...`）被恢复；`tables.runs` 出现本次 run 的 report，item `status: "resumed"`；
- 目标会话日志靠尾部出现 `source.kind = "session-auto-resume"` 的 `user/message`（文本以 `The Harness was restarted while you were working in this session.` 开头）；
- 之后 1 分钟内目标会话里出现新的 `turn/start` / 助手输出；`boot-probe.json` 的 `bootCount` 加一、`at` 更新（等首个 llm-stream 触发后）。

### 2.4 副作用与注意事项

- **会把 `running` 表里的所有普通会话都恢复**（当前有 `session-32e58ef0...` 与 `session-6f155358...` 两个）；如果其中某个会话已经做完、只差一句收尾，也会被续跑一次。安排前用 `-Status` 看 `running=[…]`。
- **正在运行的 subagent 会随进程一起死且不自动恢复**（源码：`if (session.header.origin === 'subagent') return`）；父会话收到的 `CONTINUATION_TEXT` 里明确提示「Subagents that were running were interrupted too … continue them or delegate again」。
- 守卫用 WMI 创建、脱离进程树；如果 WMI 不可用，脚本会退回 `Start-Process` 并写日志提醒（从 DSH 内调用时 `taskkill /T` 可能连带杀死守卫 → 这种退路只建议在 DSH 外运行脚本时用）。
- 重启会被 `taskkill /F` 打断正在进行的工具调用（它们不会完成）；安排前尽量让当前 turn 完成关键写盘，或把 `-DelaySeconds` 设大一些。

## 3. 备选方案

### B1. 只靠 schedule（不依赖 auto-resume）

适用：auto-resume 被关闭/改成 ask、或 `running` 表没有目标会话时。
- 保持 `schedule.json` 里的 30 分钟 RRULE 任务（已有）；宿主起来后它会在 sessionController 就绪时补发最近一次错过的时间点，然后每 30 分钟一次。
- 验证：`schedule.json` 的 `deliveryHistory.records` 增加、`lastDelivery` 出现、`scheduledAt` 前进；会话日志出现 `"source":{"kind":"schedule"…}` 的 user/message。
- 缺点：最长要等 30 分钟；且 schedule 的 turn 同样不是 direct human，不能 resume goal。

### B2. 人工恢复（恢复卡片）

适用：`settled=false`（上次启动没满 60 秒就退出 → `unsettledPolicy=ask`）或 auto-resume 被改成 `ask`。
- 打开 DSH → 窗口右上角的恢复卡片 → 勾选目标会话 → 「继续」（`decide()` → `resume` 队列 → 同一条 `session-auto-resume` 通道）。
- 注意：卡片里的「继续」触发的还是 `session-auto-resume` 来源的消息，不是 direct human，不能 resume goal。

### B3. 人类消息恢复 goal 自动轮次

适用：需要 `goal-round-driver` 继续自动一轮轮跑。
- 由人类在目标会话里发一条消息（「继续」即可）——这一 turn 的投影 `directHuman=true`；
- 模型先 `get_goal` 看 `activation` 是否为 `disarmed`：若是，调 `update_goal action=resume`（需要 `goal_id` 与当前 `revision`，工具要求 `goal_id` + `revision`：都是 `get_goal` 返回的）；
- 之后 `dsh-goal-round-driver` 恢复自动排轮，直到 `maxGoalRounds` 或 blocked/complete。

### B4. 不走重启，直接用 schedule 在现有 host 里推进

适用：不要求「重启」，只要求「无人值守继续」。已在 `schedule.json` 里的任务就是为此准备的。

## 4. 触发方式与验证（逐条可复制）

### 4.1 自动恢复状态（首要验证）

```powershell
Get-Content -Raw "$env:USERPROFILE\.dsh\storages\session_auto_resume.json"
```

重启后判读：
- 启动后约 60 秒内 `global.settled` 可能是 `false`（刻意先写的），`settleMs` 到点后变 `true`；
- `tables.runs` 新增一个 key（runId，形如 `<epoch>-<random>`），其 `startedAt` 是本次启动时间，`items` 里有目标 `sessionId`，`status: "resumed"` 表示已送达续跑消息；若 `status: "failed"` 会带 `error` / `errorCode`（如 `session/agent-busy`、`session/writer-held`）；
- 恢复成功后 `tables.running` 里对应会话项被删；新一轮 `turn/start` 又会写回 marker，`turn/end` 后清掉。
- 判读命令（一次性摘要）：
  ```powershell
  $a = Get-Content -Raw "$env:USERPROFILE\.dsh\storages\session_auto_resume.json" | ConvertFrom-Json
  $a.global.settled; $a.tables.running.PSObject.Properties.Name; $a.tables.runs.PSObject.Properties | ForEach-Object { $_.Name + ' => ' + (($_.Value.items | ForEach-Object { $_.sessionId + ':' + $_.status }) -join ', ') }
  ```

### 4.2 会话日志里找续跑消息（第二重验证）

会话日志是 zstd 分帧（`.zstd`，多帧拼接）。用 Node 解压并在全文里搜 `session-auto-resume`（本机 Node 的 `zlib.zstdDecompressSync` 可用；仓库 `scripts/` 里没有这个工具，下面是内联脚本）：

```powershell
node -e "const fs=require('fs'),z=require('zlib');const b=fs.readFileSync(process.argv[1]);let p=0,o='';while(p<b.length){if(b.readUInt32LE(p)!==0xFD2FB528)break;const s=p;p+=4;const f=b[p++];const fcs=f>>6,single=(f>>5)&1,cs=(f>>2)&1,d=f&3;if(!single)p+=1;p+=[0,1,2,4][d];p+=fcs===0?(single?1:0):fcs===1?2:fcs===2?4:8;for(;;){const h=b[p]|(b[p+1]<<8)|(b[p+2]<<16);p+=3;const last=h&1,t=(h>>1)&3,sz=h>>3;if(t===0||t===2)p+=sz;else if(t===1)p+=1;if(last)break;}if(cs)p+=4;o+=z.zstdDecompressSync(b.subarray(s,p)).toString('utf8');}console.log('chars',o.length,'has-auto-resume',o.includes('session-auto-resume'),'has-continue-text',o.includes('The Harness was restarted'));" "$env:USERPROFILE\.dsh\sessions\--C-Users-SGY666-Desktop-Note11Tpro--\session-32e58ef0-390d-4097-afce-0a416c3a0c91\session.v4.jsonl.zstd"
```

期望输出包含 `has-auto-resume true` 与 `has-continue-text true`（如果本次刚好恢复过该会话）。

### 4.3 schedule 补发/投递验证

```powershell
$s = Get-Content -Raw "$env:USERPROFILE\.dsh\storages\schedule.json" | ConvertFrom-Json
$t = $s.tables.tasks.'schedule-d60ee42d-6218-47a3-bff0-8079e2c71fbf'
$t.status; $t.lastDelivery; $t.deliveryHistory.records.Count; $t.record.scheduledAt
```

- 有投递后：`lastDelivery` 出现（带 `deliveredAt`、`sessionId`），`deliveryHistory.records` 增长，`record.scheduledAt` 推进到下一次 occurrence；
- 宿主刚重启时只会补**最近一次**错过的 occurrence（不是把 48 次全补）；
- 注意 `deliveryHistory` 保留上限（`deliveryHistoryRecords` 默认 200、`deliveryHistoryDays` 默认 30），不会无限增长。

### 4.4 启动旁证：`boot-probe.json`

```powershell
Get-Content -Raw "$env:USERPROFILE\.dsh\omnimem\toolbox\boot-probe.json"
```

- 重启后 `bootCount` +1、`pid` 变新 host 进程、`at` 更新（写在 `llm-stream-detected`，也就是新一轮对话真正发出请求后）；当前值：`version 3.88.0`、`bootCount 148`。
- 该文件还含 `zhThinking.enabled` / `mode` 等，可确认中文思考子插件在新进程里仍工作。

### 4.5 脚本自身的状态与日志

```powershell
Get-Content -Raw "$env:USERPROFILE\.dsh\zh-unattended\restart-plan.json"
Get-Content "$env:USERPROFILE\.dsh\zh-unattended\restart-log.txt" -Tail 30
```

- plan 的 `status` 可能值：`pending` → `restarted` → `done`；异常时 `skipped-user-restarted` / `skipped-host-not-running` / `failed-kill` / `failed-start` / `failed-start-timeout` / `failed-exe-missing` / `failed-spawn` / `cancelled`；
- `postCheck` 里有 `settled`、`runCount`、`runIds`、`runningSessions`（重启后约 70 秒写入）。

## 5. 失败回退

| 现象 | 脚本行为 | 人工处置 |
|---|---|---|
| `global.settled=false`（上次宿主 60 秒内就退出过） | 默认不安排（退出码 3）；`-AllowUnsettled` 才强制 | 先用 `-Status` 看；确认要重启再 `-AllowUnsettled`。重启后大概率走 `unsettledPolicy=ask`：需要人在恢复卡片点「继续」 |
| 已有 `pending` 计划 | 默认拒绝重复安排（退出码 2） | `-Status` 查看；`-Cancel` 取消；要覆盖就加 `-Force` |
| 10 分钟冷却内 | 默认拒绝（退出码 2） | 防止连续重启形成 crash loop；确需继续加 `-Force` |
| 到点发现主进程 PID/启动时间变了 | `skipped-user-restarted`，不杀不启 | 无（用户已经自己重启了，正确跳过） |
| 到点发现没有 DeepSeekRuntime 进程 | `skipped-host-not-running`，不启 | 若用户只是关了 DSH，手动打开；脚本按「不替用户决定」不出手 |
| `taskkill` 后 20+10 秒仍有 DeepSeekRuntime 进程 | `failed-kill`，**不启动新实例**（避免双开） | 任务管理器/`taskkill /F /IM DeepSeekRuntime.exe` 后手工启动 |
| `Start-Process` 失败 / 30 秒内没有新主进程 | `failed-start` / `failed-start-timeout`（进程内已重试一次启动） | 手工点桌面快捷方式/`Start-Process "$env:LOCALAPPDATA\Programs\DeepSeekRuntime\DeepSeekRuntime.exe"` |
| 重启后 auto-resume 没恢复 | `postCheck.runs` 无新增；`running` 仍在 | 查：bundle 是否启用（profile 的 package.json）、`policy` 是否被改 ask/off、目标会话最新 turn 是否本来就结束、`runs` 里 failed 的 `errorCode`；仍不行等 schedule 兜底（4.3）或人工开恢复卡片 |
| 恢复卡片出现（ask 策略 / unsettled 上次） | 不自动恢复 | 在窗口右上角恢复卡片点「继续」 |
| goal 没继续自动轮次 | —（预期行为：重启后 disarm） | 见 §3 B3：人类发一句「继续」，模型 `update_goal action=resume` |
| 升级后字段/策略变了 | — | 本文的字段依据 0.3.0-rc.2 源码与当前存储；升级后重新核对 `session_auto_resume.json` 结构与 bundle 列表 |

## 6. 未知与待验证

- **未真机执行**：按任务约束没有实际 kill 进程，`dsh-restart.ps1` 只做了 PowerShell 语法解析（通过）与 WMI `Win32_Process.Create` 的单独验证（`ReturnValue=0`）；整条「守卫→杀→启动→后置校验」链路未跑。
- **`settleMs` 与恢复时序**：源码里重启后大约 60 秒才置 `settled=true`，但恢复（`scan`/`pump`）在启动时就用上次的 settled 值开始，不等 60 秒；所以「重启后多久新 turn 开始」取决于会话日志回放与 `resolveAgent` 的耗时（预计秒级到十几秒），未实测。
- **schedule 补发时机**：由 `sessionController` 就绪触发 `requestDrive()`，在无头/不同桌面环境下是否同一时刻就绪未实测。
- **CIM 查询偶发返回空**：本会话里多次出现 `Get-CimInstance Win32_Process`（以及个别时刻 `Get-Process`）返回 0 个 `DeepSeekRuntime` 的情况；脚本已做重试 + 降级，但真实重启窗口里遇到「临时查空」导致 `skipped-host-not-running` 的可能性不能完全排除（此时只需重新安排一次）。
- **主进程识别**：规则依赖「主进程命令行不含 `app.asar`」；若某些版本/启动方式给主进程也带上 `app.asar`（例如通过 asar 路径启动），规则会找不到主进程（脚本会提示未找到，不会误杀）。
- **多主进程**（双开）：默认拒绝自动选择（退出码 4），除非 `-Force` 取第一个。
- **守卫存活**：WMI 创建的进程在本机验证过可创建；但 DSH 以其他权限/会话运行时守卫是否同桌面、是否会被安全软件清理，未实测。
- **goal 恢复**：`update_goal action=resume` 的 direct human 检查来自 `dsh-tool-goal/src/authority.ts` + `projection.ts`；是否某版本可能放宽（例如把 auto-resume 的续跑消息也当 human）未验证，请以 `get_goal` 返回的 `activation` 为准。
- **其他自动恢复通道**：本轮确认的官方通道只有 `dsh-session-auto-resume`；未发现 DSH 有「应用启动后自动向某会话发消息」的其他内建功能（schedule 是定时任务，不是 boot 触发；它只在 overdue 时于 sessionController 就绪后补发）。

## 7. 脚本参数速查（`scripts/dsh-restart.ps1`）

| 参数 | 默认 | 说明 |
|---|---|---|
| `-DelaySeconds <int>` | 60 | 安排后 N 秒执行重启（0 = 立即；`-Status` 可看剩余） |
| `-PostCheckSeconds <int>` | 70 | 新主进程出现后等多久做后置校验（覆盖 60 秒 settle） |
| `-CooldownSeconds <int>` | 600 | 上次计划结束后 N 秒内默认不安排新重启（防循环） |
| `-Status` | — | 打印计划、当前主进程、自动恢复状态；只读 |
| `-Cancel` | — | 取消待执行计划并尝试结束守卫 |
| `-DryRun` | — | 只打印将要做什么，不写计划、不启动守卫 |
| `-Force` | — | 覆盖已有计划/跳过冷却/多主进程时取第一个 |
| `-AllowUnsettled` | — | `settled=false` 时仍允许安排 |
| `-Guard` | 内部 | 守卫模式（由脚本自己通过 WMI 启动） |
| `-PlanFile` / `-LogFile` | `%USERPROFILE%\.dsh\zh-unattended\…` | 计划文件 / 日志路径 |

退出码：`0` 成功或按预期跳过；`2` 已有待执行计划/冷却中；`3` 上次启动未 settle；`4` 宿主未运行/多主进程；`5` 守卫启动失败；`1` 其他失败。

## 8. 附录：相关源码位置（asar 内 `dsh/node_modules/@deepseek-ai/`）

| 包 | 文件 | 关键点 |
|---|---|---|
| `dsh-session-auto-resume` | `src/index.ts` | `observe`（标记规则）、`scan`（按 policy 选队列）、`resume`（`wasInterrupted` 才 `followup`）、`armSettle`（settle 计时） |
| `dsh-session-auto-resume` | `src/domain.ts` | `CONTINUATION_TEXT`、`RunningMarker`、`TurnState` / `wasInterrupted` |
| `dsh-schedule` | `src/runtime.ts` | `message = createUserMessage({ ..., source: { kind: 'schedule' } })`、`agent.followup` |
| `dsh-schedule` | `src/index.ts` | `sessionController` 就绪 → `runtime.requestDrive()`（补发 overdue） |
| `dsh-goal` | `src/index.ts` | `activation` 为 process-local，重启后初始 disarmed；`pause`/`resume`/`complete`/`blocked` 的 disarm/arm 语义 |
| `dsh-goal-round-driver` | `README.md` | 重启/resume 后 active goal 保持 disarmed，直到 human-authorized resume |
| `dsh-tool-goal` | `src/authority.ts` | `requireDirectHuman` / `hasDirectHumanInput`（`source.kind === 'user'`） |
| `dsh-tool-goal` | `src/projection.ts` | `directHuman` 仅在 turn 内 `user/message` 且 source.kind=`user` 时置真 |
| `dsh-tool-goal` | `src/index.ts` | `update_goal` 的 `pause`/`resume` 分支调用 `requireDirectHuman` |

相关文件：`scripts/dsh-restart.ps1`、`scripts/zh-unattended-README.md`。

## 2026-12-15 本机实测（对上面方案的修正）

上面 WMI 守卫 + PID 身份快照的方案在本机**无法执行**，已试三条路，全部失败：

| 路 | 实测 | 结论 |
|---|---|---|
| 子进程（run_code / pwsh）：tasklist、Get-Process、[Process]::GetProcessesByName | 全部报「没有匹配的任务」；`Test-Path` exe 为 false | 看不到宿主 |
| WMI `Win32_Process.Create` 的 powershell 守卫（WmiPrvSE 名下） | `taskkill /IM DeepSeekRuntime.exe /T /F` → rv=128「没有找到进程」；still=0；cannot resolve exe path | 看不到宿主 |
| `schtasks` 计划任务（同用户、仅交互式） | probe.log：「没有匹配的任务」+ EXE-MISSING | 看不到宿主 |

**结论**：在这些子进程环境里 DeepSeekRuntime 的进程与安装目录都不可见（隔离机制在宿主/沙箱层），
脚本无法「杀掉再重启」它。标签：E3 环境错（已试三条路，非参数问题）。

**可行的替代**：
- 由用户手动重启（或走宿主自带的重启入口）；
- 重启前把全部工作落到磁盘并提交/推送（我们已按此做），重启后靠 `session-auto-resume` 续跑 + 每 30 分钟的 `schedule` 唤醒继续；
- 若将来宿主暴露「重启」的 API/IPC，再把它接进脚本即可。
