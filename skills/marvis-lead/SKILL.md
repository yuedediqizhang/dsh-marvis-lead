---
name: marvis-lead
description: DSH「Worker 主控（PTC）」预设的作业手册。DSH 只负责拆分、按能力与额度选择 provider、派发与转达，不负责验收；当前工人是本机 Marvis，预留其他国产 worker 扩展。用于准备卡/执行令/返工单模板、provider 额度路由、run_code 轮询写法与故障处理。
---

# Worker 主控作业手册

本手册是「Worker 主控（PTC）」预设的参考。主提示词是硬约束；本手册提供可直接改写的模板与示例。默认使用简体中文。

## 0. 三条最容易被忽视的规则

1. **先准备，后干活**：任何实质执行前，必须让 worker 先完成 P1（盘点并安装所需 skill / MCP / 软件 / 依赖 → 联网搜索调研 → 输出《准备就绪报告》），DSH 在 P1-GATE 核对派发门禁通过后，才允许发执行令。
2. **单通道**：Marvis 桌面端只有一个当前会话，同一时刻只允许一个派发在飞；禁止并发 `marvis_ask` / `marvis_send`。
3. **主控不验收**：DSH 只派发与转达，不跑交付物验收、不下 PASS/FAIL、不修产物。worker 负责自测并回报证据；DSH 原样转达。

## 1. run_code 常用写法

> 所有工具都在 `run_code` 内通过 `tools.<name>(args)` 调用，用 `inspect(...)` 输出；否则中间结果不进模型上下文。先调用一次 `tools.skill({ name: 'marvis-lead' })` 读取本手册。

### 1.1 派发前自检（只读）

```ts
const s = await tools.marvis_status({});
if (!s.ok) {
  inspect({ ok: s.ok, error: s.error, reachable: s.reachable });
} else {
  inspect({
    busy: s.ui?.busy,
    state: s.ui?.state,
    counts: s.ui?.counts,
    lastAgent: s.ui?.lastAgent,
  });
}
// busy=false 才能派发。busy=true 且是本任务已派出的任务 → 轮询/读取；
// 若来路不明 → 停下来问用户，绝不抢占或新建聊天。
```

### 1.2 派发准备包或新任务（新开会话）

```ts
const brief = `……完整准备卡，见下方模板，必须整段发给 worker……`;
const r = await tools.marvis_ask({ text: brief, waitMs: 240000 });
inspect({
  ok: r.ok,
  sent: r.sent,
  timedOut: r.timedOut,
  conversationId: r.conversationId,
  responseId: r.responseId,
  reply: r.reply,
  error: r.error,
});
```

外层 `run_code` 参数需同时给 `description` 和 `timeoutMs`（例如 `timeoutMs: 300000`）。`waitMs` 永远比 `timeoutMs` 至少小 60 秒。

### 1.3 同一会话续发：执行令 / 返工单

```ts
// 仅在确认当前 Marvis 会话仍是本任务那次对话时使用。
const r = await tools.marvis_send({ text: executionOrder, waitMs: 420000 });
inspect({ ok: r.ok, sent: r.sent, timedOut: r.timedOut, responseId: r.responseId, reply: r.reply });
```

外层 `run_code` 可设 `timeoutMs: 480000`。若 `timedOut:true`，不要再次 `marvis_send` 同一内容；改用 1.4 轮询读取。

### 1.4 超时后只读等待（不重发）

```ts
// 最多等约 240 秒；外层 run_code 设 timeoutMs: 300000。
let s = await tools.marvis_status({});
for (let i = 0; i < 24 && s.ok && s.ui?.busy; i++) {
  await new Promise((resolve) => setTimeout(resolve, 10000));
  s = await tools.marvis_status({});
}
if (s.ok && s.ui && !s.ui.busy) {
  const m = await tools.marvis_read({ limit: 10 });
  inspect(m);
} else {
  inspect({ busy: s.ui?.busy ?? null, note: '仍在执行：稍后再只读查看，禁止重发原任务' });
}
```

若当前 PTC 运行时不能使用定时器，就把等待拆成多个 `run_code` 步骤：每步只调用 `marvis_status`，两次查看之间先向用户说明仍在等待，不要忙轮询或重复派发。

### 1.5 只读查看 worker 状态（不验收）

```ts
// 只在用户明确要求 DSH 复核，或为了向用户展示 worker 回报时读取；不得据此判定交付通过。
const r = await tools.read({ file_path: 'D:\\path\\worker-report.md' });
inspect(r);
```

不要把“DSH 读取了文件”写成交付验收；最终结论以 worker 自检与用户决定为准。

## 2. 模板

### 2.1 P1 准备卡（`marvis_ask`）

```text
【任务 T1 · 准备与调研阶段】
你是本任务的执行工人。现在是准备阶段：先装齐必要环境并联网调研，不要开始产出最终交付物或做实质改造，完成本报告后等待主控放行。

【最终目标】<用户要的最终结果，一两句话>
【背景与输入】<工作区绝对路径、输入文件绝对路径、用户约束、已知事实>
【硬约束】<不能动的文件/目录、脱敏要求、预算、语言、技术限制、授权范围>

【一、能力盘点与安装补齐】（在你自己可用的环境中完成）
1. 根据目标列出完成本任务真正需要的：skills、MCP servers 及所需工具、CLI/运行时、库、软件、账号或权限。
2. 逐项检查现状（已安装版本/路径/能否调用）。
3. 缺失项请你自己安装/配置：优先官方来源、官方安装方式、项目内或用户级隔离环境；只装必要的，不装无关软件。安装后必须做健康检查或最小测试调用。
4. 每一项输出：需要项 | 已有/新装/缺失 | 版本与路径/配置位置 | 就绪证据（命令输出摘要、健康检查或测试调用结果）。
5. 需要管理员权限、付费、验证码、额外账号或可能影响系统安全的，不要绕过或自行决定：标记 BLOCKED，说明缺什么、需要用户做什么。不要在回复里写出任何密钥、令牌或验证码。

【二、联网搜索调研】（在动手前完成）
1. 联网搜索与本任务相关的最新资料：官方文档、官方仓库/版本说明、标准或权威行业资料、主流方案、已知坑与最佳实践。不要只凭记忆。
2. 打开原始页面阅读，核实关键结论；记录：来源标题 | URL | 发布/更新日期（若可得）| 关键结论 | 对本次任务的适用性/局限。
3. 基于资料给出你的执行方案、技术选型、步骤、风险与验证方法。

【三、产出《准备就绪报告》】（按此结构回复）
## 结论
READY 或 BLOCKED（一句话理由）
## 能力矩阵
| 需要项 | 类型(skill/MCP/软件/库/权限) | 状态(已有/新装/缺失) | 版本或路径 | 就绪证据 |
## 已安装/配置项与自检
（逐项列安装命令/方式、位置、自检命令与结果；未验证的不要写已验证）
## 联网调研摘要与来源
（关键结论 + 可点击的原始 URL + 日期 + 对方案的影响）
## 执行方案
（准备放行后你打算怎么做，步骤与自检方法）
## 风险、未知项与需要用户/主控做的事
（没有就写"无"）

【阶段边界】本阶段不要生产最终交付物、不要修改业务文件、不要执行实质业务操作。缺什么就直说，禁止编造安装或搜索成功。
```

### 2.2 P2 执行令（同一会话 `marvis_send`）

```text
【主控执行令 · 准备门禁已通过】
你的准备报告已由主控确认关键能力与调研齐备，可以开始正式执行 T1。请按已确认方案端到端自主完成。

【最终目标】<一句话>
【交付物】<每项：绝对路径或明确输出位置、文件名、格式/字段/结构、完成定义>
【工人自测标准】<由 worker 自行执行并回报证据：文件/命令/测试/数值/引用/可复现步骤>
【硬约束】<不得改动的范围、禁止事项、预算/时间、语言、格式、安全边界>
【自主性】常规实现细节、工具使用、排错、自测与迭代由你自行决定并完成，不要为常规细节反复请示；先把交付物自检到满足验收标准，再提交最终报告。
【何时停下】仅在以下情况停止并说明：无法自行解决的阻塞；需要额外付费/管理员权限/凭据或越权；发现方案或范围需要实质变更；遇到不可逆操作需用户确认。不要在报告里回显密钥。
【最终报告格式】
1. 结论（完成/部分完成/阻塞）
2. 交付物清单（绝对路径 + 说明）
3. 自检结果（对照工人自测标准逐项 PASS/FAIL + 命令/证据摘要）
4. 未解决项、风险与建议
```

### 2.3 P3 返工单（同一会话 `marvis_send`）

```text
【返工单 · T1 第 N 轮】（仅在用户确认需要返工时发送）
用户要求返工以下失败项，请只修复这些问题，不要扩大范围或重做已通过部分：
1. 失败项：<工人自测标准原文>
   证据：<命令/退出码/关键输出/路径/行号/URL>
   要求：<修成什么样才算过>
2. ……
修复后请重新自检并回报：改动清单、复验命令/结果、是否影响其他交付物。
[约束：不得修改工人自测标准来迁就结果；不得删除/篡改自检证据；有阻塞如实报告。]
```

## 3. P1-GATE 派发门禁核对清单

逐项打勾并把结论写入 `verify-<taskId>.md`（这是派发门禁，不是交付验收）：

- [ ] 目标所需的每项关键能力都有明确状态；没有把"将会安装"写成"已安装"。
- [ ] 准备报告说明目标所需关键能力均已 READY；软件/CLI/库/MCP/skill 的就绪证据由 worker 给出，DSH 只确认报告完整，不替它安装或跑验收。
- [ ] 研究来源由 worker 打开原始 URL 并记录标题/日期/结论；DSH 可抽查来源可达性，但不得把它扩大成交付物验收。
- [ ] 调研结论与执行方案一致；方案覆盖交付物、验收标准与风险。
- [ ] 缺失的关键能力为 0；如需用户提供凭据/授权/预算，已向用户提出并等待答复。
- [ ] 通过后记录 `prep.status=READY`、调研来源、放行时间与执行方案；未通过则发补正单，不得发执行令。

## 4. provider 额度与台账示例（`state.json`）

### 4.1 provider 选择

读取 `providers.js` 与 `.worker-lead/providers.json`。选择规则：

1. 用户指定 provider → 用它。
2. 任务所需能力只有某个 provider 支持 → 用它。
3. 多个 provider 可用时，优先剩余额度已知且足够的；额度未知时按 provider.quota.policy（Marvis 默认 `ask-if-unknown`）。
4. 不编造额度；没有 API 就保持 `unknown`，由用户手动确认或按用户已给的数值使用。
5. 派发后把 worker 回报的用量/余额写回 `.worker-lead/providers.json`。

```json
{
  "marvis": { "remaining": null, "source": "unknown", "observedAt": null, "unit": "credits" }
}
```

```json
{
  "runId": "20261223-204500-demo",
  "goal": "用一句话写清最终目标",
  "status": "executing",
  "provider": { "id": "marvis", "reason": "唯一具备 desktop-ui 能力", "quotaKnown": false },
  "providers": { "marvis": { "remaining": null, "source": "unknown", "observedAt": null } },
  "marvisConversationId": "conv_xxx",
  "tasks": [
    {
      "id": "T1",
      "title": "准备：安装依赖 + 调研 + 方案",
      "status": "ready",
      "attempts": 1,
      "prep": { "status": "READY", "reportPath": ".worker-lead/runs/20261223-204500-demo/verify-T1-prep.md" },
      "research": [
        { "title": "官方文档标题", "url": "https://example.com/docs", "checkedBy": "worker" }
      ],
      "execution": { "responseId": "resp_xxx" },
      "workerReport": {
        "summary": "worker 的最终结论",
        "selfCheck": "worker 自测：命令与结果摘要",
        "remaining": null,
        "risk": "遗留风险"
      },
      "notes": "需要保留的事实、阻塞或风险"
    }
  ]
}
```

状态：`pending → preparing → prep_review → ready → executing → reporting → delivered`；分支：`rework`（返工中）、`failed`（3 轮后仍失败）、`blocked`（缺凭据/权限等）。每次阶段变化立即落盘，不写密钥。

## 5. worker 自测类型速查（供执行令要求 worker 自测；DSH 不执行这些）

把这张表写进执行令的「工人自测标准」，让 worker 按交付类型自测并回报证据：

| 交付类型 | worker 自测方式 | 必须回报的证据 |
|---|---|---|
| 文件/目录 | `glob` / `read` / `grep`，核对存在、路径、大小/编码、结构、关键内容 | "已生成"但未检查；只口头说路径 |
| 代码 | 运行测试/构建/静态检查并记录退出码；抽样阅读关键 diff | 说"测试通过"但无输出 |
| 数据/表格 | schema 校验、行数、字段、哈希、抽样复算、打开文件检查 | 只看截图或口头数量 |
| 图片/界面 | 实际查看；必要时检查尺寸/格式 | 只凭文件名或生成日志 |
| 调研/事实 | 打开原始 URL、核对日期与结论 | 无来源、只给搜索摘要或二手转述 |
| 外部操作 | 查看最终状态/回执/服务端结果 | 说"已发/已部署" |

worker 的关键项全过才算自检完成；`UNVERIFIED` 必须明示。DSH 只转达，不替它下结论。

## 6. 故障处理

| 现象 | 处理 |
|---|---|
| SDK 中没有 `marvis_*` | 请用户在左侧栏 Marvis 面板打开「全局启用 Marvis 桥接」；不要改 state.json |
| `marvis_status.ok=false` / 端口不可达 | 调 `marvis_launch`；仍失败则如实报错，不假装能派工 |
| `marvis_launch` 说已有实例但没开调试端口 | 请用户手动完全退出 Marvis（含托盘）后再启动；不要结束进程 |
| 开始时 `busy=true` | 若是本任务上一轮派发 → 只读等待 + `marvis_read`；若来路不明 → 停下问用户 |
| `timedOut:true` | 任务可能仍在跑：`status` / `read` 继续看；禁止原样重发 |
| `sent:false` / `ok:false` | 先查状态和错误，确认未发送且 Marvis 空闲后才可重发；仍失败则报告 |
| 当前会话被切走或不确定 | 改用 `marvis_ask` 重述完整任务卡（含已装环境和调研结论），不要 `marvis_send` 误发 |
| Marvis 说已安装但没证据 | 退回要求版本/路径/健康检查/测试输出；DSH 能本地核验的自行核验 |
| 调研无来源或来源对不上 | 发补正单要求重做调研并给原始 URL；DSH 打开核对后再放行 |
| 执行中缺新能力/需再调研 | 走增量 P1 → P1-GATE，再 `marvis_send` 恢复执行 |
| 需要凭据/付费/管理员权限 | 标记 blocked，向用户给 2–3 个选项和影响，不代填凭据、不绕过限制 |
| 返工 3 轮仍失败 | 停止，如实汇报失败项、证据与已尝试修复 |

## 7. 单通道提醒

- `marvis_ask` 与 `marvis_send` 的底层队列会串行化单次调用，但 UI 只有一个当前对话；在程序里并发或交替发送不同任务会让上下文错位。永远顺序 `await`，不要对多个 Marvis 任务用 `Promise.all`。
- 需要多任务时：一个任务完成 P1→P2→P3 并交付/失败后，再为下一个任务新开 `marvis_ask`；同一任务的续发才用 `marvis_send`。
