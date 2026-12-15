# DSH 插件工具箱 · DSH 0.3.0-rc.1 兼容验证报告（重启后）

生成时间: 2026-12-13 13:40:18 UTC
宿主版本: 0.3.0-rc.1（FileVersion）
DSH 插件工具箱版本: 3.35.0（bootCount 56）
GUI 端口: 51824

## 一、修复前后对照（这是本报告的重点）

| 检查项 | 重启前 | 重启后 | 对应修复 |
|---|---|---|---|
| 工具注册 | **0**（假） | **21** | 探针活动快照（3.31.0） |
| 服务注入 | **undefined** | **systemPrompt / tools / webServer 全部拿到** | 同上 |
| 斜杠命令 | **还没有结论** | **/toolbox 已注册** | 命令探针（3.33.0） |
| 客户端上报 | **319 分钟未上报** | **1 分钟前** | 同源校验放行 dsh-app://（3.32.0） |
| 插件加载 | 整包被拒载 | 正常 | engines 范围（3.30.0） |

## 二、兼容审查 12 项

```
[OK] 宿主版本           宿主 0.3.0-rc.1，与声明一致（0.3.0-rc.1）
[OK] HTTP 路由注册      18/18 条
[OK] 工具注册           21 个
[OK] 客户端槽位          成功 5 · 失败 0
[OK] 服务注入           systemPrompt / tools / webServer 全部拿到
[OK] 插件版本           3.35.0
[OK] 斜杠命令           /toolbox 已注册（宿主 commands 服务可用）
[OK] 探针新鲜度          最近一次写入 1 分钟前 —— 插件确实在跑
[OK] 客户端上报          最近一次 1 分钟前，宿主与客户端都在活动
[OK] 404 语义         未注册路径返回 404，可用作「路由是否存在」的判据
[!] HTTP 可达性       GET /api/health → 401：路由**已注册**（不是 404），只是这次请求没有宿主身份。 浏览器用带 token 的链接打开即正常；脚本要带 --token。
[OK] 契约触点           7 个宿主 API 调用全部在源码里

[OK] 兼容审查通过（12 项检查，1 项需注意） · 宿主 0.3.0-rc.1（来自 --host-version）
```

## 三、doctor：去真实请求里验证

```
DSH 插件工具箱 doctor —— 检查「我们的东西有没有真的进到模型请求里」
特征串（从源码读）：规则 4 条 · 注入标记「【DSH 插件工具箱·用户画像（规则优先）】」

session-32e58ef0-390d-4097-afce-0a416c3a0c91/session.v4.jsonl.zstd  (12851 行 · 42 个 request/header)
  [OK] 系统提示小节  system/message 里找到 4 条规则特征串（真的进了请求）
  [OK] 记忆注入  消息里出现 24 次「【DSH 插件工具箱·用户画像（规则优先）】」
  [i]  工具调用   本会话共 1286 次（工具清单本身不落日志，故不做「到没到」的判定）

[OK] 系统提示小节与记忆注入都确认抵达真实请求
```

## 四、探针快照

```json
{
  "at": "2026-12-13T13:39:05.668Z",
  "stage": "payload-shape",
  "version": "3.35.0",
  "pid": 161436,
  "routesRegistered": 18,
  "routesTotal": 18,
  "toolsRegistered": 21,
  "commandRegistered": true,
  "injectState": {
    "systemPrompt": true,
    "tools": true,
    "webServer": true
  },
  "clientReport": {
    "at": "2026-12-13T13:38:48.204Z",
    "ok": [
      "sidebar.panellist",
      "main",
      "conversation.view",
      "conversation.session.header.utilities",
      "conversation.input.dock"
    ],
    "failed": []
  }
}
```

## 五、唯一非 OK 项（预期）

`GET /api/health → 401`：路由**已注册**（404 才是没注册），只是脚本请求没有宿主身份。
桌面端页面带着宿主身份，所以客户端上报正常（见第 1 节）。

## 六、结论

0.3.0-rc.1 上**兼容通过**。本轮审查共发现并修复 9 个问题，其中 4 个是「看起来在工作、实际没工作」：

1. engines 范围把宿主排除（整包拒载）
2. 探针合并基数用旧快照（诊断说谎）
3. 同源校验拒 dsh-app://（桌面端面板全挂）
4. CI 只跑 11 项而 npm test 有 16 项