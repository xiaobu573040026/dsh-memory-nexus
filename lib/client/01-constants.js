    // ---------- 常量 ----------

    var PACKAGE = "dsh-toolbox";
    var DISPLAY_NAME = "DSH 插件工具箱";
    var DISPLAY_EN = "Memory Toolbox";
    var API = "/dsh-toolbox/api";
    var POLL_MS = 6000;
    var FETCH_TIMEOUT = 8000;

    var KINDS = ["fact", "preference", "rule", "procedure", "decision", "entity", "note"];
    var KIND_ZH = { fact: "事实", preference: "偏好", rule: "规则", procedure: "流程", decision: "决策", entity: "实体", note: "笔记", scene: "场景", profile: "画像" };
    var TRUSTS = ["verified", "stated", "inferred", "stale"];
    var TRUST_ZH = { verified: "有证据", stated: "用户明说", inferred: "推断", stale: "可能过期" };
    var TRUST_MARK = { verified: "✓", stated: "•", inferred: "~", stale: "!" };
    var ROLE_ZH = { system: "系统", user: "用户", assistant: "助手", tool: "工具" };
