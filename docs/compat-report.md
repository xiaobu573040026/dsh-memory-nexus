# DSH 插件工具箱 · DSH 兼容审查报告

> 本文件由 scripts/gen-compat-report.mjs 自动生成，请勿手改 ——
> 手写版本曾在修复之后仍写着「工具注册 0」，成了一份额外误导人的文档。

生成时间: 2026-12-14 11:20:17 UTC
宿主版本: 未指定（建议加 --host-version）
插件版本: 3.77.0 · bootCount 109

## 一、兼容审查

```
[!] 宿主版本           读到 0.3.0-rc.1（来自 runtime.json(dsh-primary-runtime)，非人工指定）—— 该来源不可信，未做一致性判定；要判定请加 --host-version
[OK] HTTP 路由注册      25/25 条
[OK] 工具注册           21 个
[OK] 客户端槽位          成功 4 · 失败 0
[OK] 服务注入           systemPrompt / tools / webServer 全部拿到
[OK] 插件版本           3.77.0
[OK] 斜杠命令           /toolbox 已注册（宿主 commands 服务可用）
[OK] 探针新鲜度          最近一次写入 3 分钟前 —— 插件确实在跑
[OK] 客户端上报          最近一次 3 分钟前，宿主与客户端都在活动
[!] HTTP 可达性       没给 --port，跳过（可用 --port <dsh web 端口> 或 DSH_WEB_PORT）
[OK] 契约触点           7 个宿主 API 调用全部在源码里

[OK] 兼容审查通过（11 项检查，2 项需注意） · 宿主 0.3.0-rc.1（来自 runtime.json(dsh-primary-runtime)）
```

## 二、doctor：去真实请求里验证（不看自己的日志）

```
DSH 插件工具箱 doctor —— 检查「我们的东西有没有真的进到模型请求里」
特征串（从源码读）：规则 4 条 · 注入标记「【DSH 插件工具箱·用户画像（规则优先）】」

session-32e58ef0-390d-4097-afce-0a416c3a0c91/session.v4.jsonl.zstd  (20255 行 · 90 个 request/header)
  [OK] 系统提示小节  system/message 里找到 4 条规则特征串（真的进了请求）
  [OK] 记忆注入  消息里出现 24 次「【DSH 插件工具箱·用户画像（规则优先）】」
  [i]  工具调用   本会话共 2344 次（工具清单本身不落日志，故不做「到没到」的判定）

[OK] 系统提示小节与记忆注入都确认抵达真实请求
```

## 三、探针快照（判断「插件到底在不在跑」的唯一现场）

```json
{
  "at": "2026-12-14T11:17:05.604Z",
  "stage": "client-report",
  "version": "3.77.0",
  "pid": 113452,
  "bootCount": 109,
  "routesRegistered": 25,
  "routesTotal": 25,
  "toolsRegistered": 21,
  "commandRegistered": true,
  "injectState": {
    "systemPrompt": true,
    "tools": true,
    "webServer": true
  },
  "clientReport": {
    "at": "2026-12-14T11:17:05.604Z",
    "ok": [
      "sidebar.panellist",
      "main",
      "conversation.view",
      "conversation.input.dock"
    ],
    "failed": []
  }
}
```

## 四、读这份报告的三个要点

| 判据 | 含义 |
|---|---|
| /api/* 返回 404 | 路由没注册 —— 插件问题 |
| /api/* 返回 401 | 路由已注册，只是这次请求没有宿主身份 —— 平台鉴权 |
| 探针 at 很旧 | 这份探针不能当活证据 —— 插件可能没跑起来 |

> 一句话：先验证证据本身的时效，再相信证据说了什么。
