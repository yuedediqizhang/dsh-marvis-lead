# Worker 主控（PTC）— DSH 只派发，本机 Marvis 干活

一个与 DSH 内置 **PTC 模式** 同构的 agent 预设：DSH 只拿到 `run_code` 入口，用 TypeScript 程序调用生成的工具 SDK。**DSH 只负责任务理解、拆分、provider 选择、额度判断、任务分发、进度跟踪和交付转达；不负责验收、不核对交付物、不修改工人产物。** 当前工人是本机 **Marvis 桌面端**，并预留 WorkBuddy、豆包、千问、zcode 等 provider 的扩展接口。

预设 id：`marvis-lead`；显示名：**Worker 主控（PTC）**；安装位置：`D:\本机游戏\dsh-marvis-lead`。主控插件与预设声明都在这一个插件包里：`cordis.patch.yml` 同时插入 `preset-marvis-lead` 和 Host 守卫 `marvis-lead-guard`。

## 角色边界

| 角色 | 是谁 | 负责 | 不负责 |
|---|---|---|---|
| 主控 | DSH（本预设） | 理解目标、拆任务、按能力与额度选 provider、写派工单、派发、跟踪状态、转达 worker 报告 | **不验收、不跑交付物测试、不修改产物、不替 worker 下 PASS/FAIL** |
| 工人 | 本机 Marvis（通过 `@local/dsh-marvis` 桥接） | 安装 skill/MCP/软件/依赖、联网调研、生产交付物、自测、自修、提交最终报告 | 不决定越权/付费/凭据边界 |

## 固定作业流程

```
P0 接单与拆分（DSH）
   ├─ 读取 providers.js / .worker-lead/providers.json
   ├─ 按能力 + 剩余额度选择 provider（额度未知按 policy，不编造）
   └─ 拆成可独立完成的子任务
      ↓ provider.ask（当前 marvis_ask）
P1 准备阶段（worker）
   ├─ 能力盘点：需要哪些 skill / MCP / 软件 / 库 / 权限
   ├─ 安装补齐 + 逐项健康检查/最小测试调用
   ├─ 联网搜索最新官方资料并打开阅读
   └─ 输出《准备就绪报告》：能力矩阵、安装证据、调研来源、执行方案、READY/BLOCKED
      ↓
P1-GATE 派发门禁（DSH）
   ├─ 确认准备报告完整、关键能力 READY、来源可打开、方案覆盖交付物
   ├─ 缺口发补正单；系统级修改/付费/凭据问用户
   └─ 通过后才允许发执行令
      ↓ provider.send（当前 marvis_send，同一会话）
P2 执行令（worker 自主干）
   └─ 端到端实现、排错、自测、迭代；只在阻塞/越权/付费/方案实质变更时停
      ↓ 最终回复
P3 转达与交付（DSH）
   └─ 原样整理 worker 的自检结果、交付物、遗留风险给用户；返工由用户决定
```

- **先准备，后干活**：任何实质执行前先让 worker 装齐必要环境并联网调研。
- **主控不验收**：worker 的自测报告是最终结论；DSH 只转达。若用户明确要求 DSH 复核，再做并标明“DSH 复核，非 worker 自检”。
- **不为了走流程装无关软件**：只装目标真正需要的能力。
- **超时 ≠ 失败**：`timedOut:true` 只表示等待超时，必须只读轮询 `marvis_status`/`marvis_read`，禁止立刻重发。
- **单通道**：Marvis 同一时刻只有一个当前会话，禁止并发 `marvis_ask`/`marvis_send`。

## Provider 扩展接口

`providers.js` 是唯一需要扩展的地方。每个 worker 适配器声明：

```js
{
  id: 'workbuddy',
  name: 'WorkBuddy',
  type: 'workbuddy',
  enabled: true,
  tools: { status: 'workbuddy_status', ask: 'workbuddy_ask', send: 'workbuddy_send', read: 'workbuddy_read' },
  capabilities: ['web-search', 'file-ops', 'code'],
  quota: { source: 'api', unit: 'tokens', remaining: null, total: null, observedAt: null, policy: 'auto' },
  sessionPolicy: { singleCurrentChat: true, concurrentDispatch: false, cancelSupported: false },
}
```

接入新 worker 的步骤：

1. 实现或安装对应的 DSH 插件，让它注册 `tools` 里的桥接工具。
2. 在 `providers.js` 增加上面的 provider 声明；`activeProviderToolNames()` 会自动把它纳入 Host 守卫的 allow-list。
3. 在 `.worker-lead/providers.json` 里维护该 provider 的剩余额度；没有 API 时写 `source: "unknown"`，不要编造数值。
4. 主控 persona 已按“用户指定 → 能力匹配 → 额度优先 → 默认 Marvis”自动选择。

Marvis 的额度来源当前是 `unknown`：桌面桥接没有暴露余额 API，主控会按默认 `ask-if-unknown` 向用户确认，或使用用户已提供的数值。未来接入豆包/千问等带 API 的 provider 时，把 `quota.source` 改成 `api` 并让 DSH 在派发后写回用量即可。

## 启用方法

1. 确认本机已安装 `@local/dsh-marvis` 插件，并在左侧栏 Marvis 面板开启「全局启用 Marvis 桥接」。
2. 安装本预设 bundle（已安装则跳过）：**Plugins** → 添加本地插件 → 选择 `D:\本机游戏\dsh-marvis-lead`，或调用 `plugin_manager` `install_bundle`。
3. 新建会话，在预设列表选择 **Worker 主控（PTC）**。
4. 直接给目标，例如：
   - 「调研 2026 年 Windows 本地语音转文字方案并输出对比表到 `D:\本机游戏\reports\asr.md`，按 Worker 主控流程执行。」
   - 「把 `D:\本机游戏\data\sales.csv` 清洗后按区域汇总，输出 Excel 和图表到 `D:\本机游戏\out\`。」
   - 「写一个抓取某公开 API 的脚本并测试，交付源码、README 和测试结果。需要什么环境先让 Marvis 装好。」

Marvis 未带调试端口运行时，主控会先调 `marvis_launch`；若已普通运行，需要手动从托盘完全退出后再启动。

## 文件

| 路径 | 作用 |
|---|---|
| `package.json` | bundle 清单（主控插件包） |
| `cordis.patch.yml` | 同时插入 `preset-marvis-lead` 预设与 `marvis-lead-guard` 守卫：persona、PTC 注册表、工具面、技能目录 |
| `guard.js` | Host 守卫：Marvis 插件工具只在「Worker 主控（PTC）」预设的 SDK 中可用；其他预设/普通 Agent 只 deny 这六个 Marvis 工具，其余工具保持正常 |
| `providers.js` | worker provider 注册表：能力、工具名、额度策略、provider 选择函数 |
| `skills\marvis-lead\SKILL.md` | 作业手册：准备卡/执行令/返工单、provider 额度路由、run_code 轮询、P1-GATE、故障处理 |
| `test\guard.test.mjs` | 守卫与 provider 选择离线测试（`node test/guard.test.mjs`） |
| `README.md` | 本说明 |

主控在当前工作区创建 `.worker-lead\runs\<runId>\` 存放 `state.json`、`brief-*.md`、`verify-*.md`、`final.md`；不写交付物。

## 行为约束摘要

- **不代工、不验收**：实质工作与最终自测都由 worker 完成；DSH 只派发与转达。
- **额度感知**：按能力与剩余额度选 provider；额度未知不编造，默认询问用户。
- **单通道**：Marvis UI 只有一个当前会话，禁止并发派发；同一任务续发用 `marvis_send`，新任务用 `marvis_ask`。
- **不抢占**：开始前 `marvis_status`；来历不明的 `busy` 停下来问用户。
- **安全闸门**：常规项目内/用户级必要安装和联网调研已授权；系统级修改、不可逆操作、付费、发消息/上线、凭据相关操作先问用户。
- **不自行修 Marvis 桥接状态**：SDK 缺工具只提示用户打开左侧开关，不改 `state.json`。

## 限制与已知问题

- Marvis 桥接没有取消工具：无法从 DSH 终止已运行任务；超时后只能只读等待或让用户手动停止。
- Marvis 额度没有 API，当前只能手动确认或由用户在提示里给出。
- DSH 无法直接读取 Marvis 内部 skill/MCP 状态；准备门禁依赖 worker 给出的可核查证据。
- `run_code` 单次超时上限 10 分钟；长任务需按手册分步等待。
- 预设技能目录写死为 `D:\本机游戏\dsh-marvis-lead\skills`；移动 bundle 后同步改 `cordis.patch.yml` 的 `customSkillDirs`。
- 守卫只对 `marvis-lead` 预设生效；修改 `guard.js`/`providers.js` 后需对 `include:marvis-lead-guard` 执行 enable false→true 重新加载。

## 验证记录

2026-12-24，DSH `0.3.0-rc.3`（Desktop），Marvis `1.60.3800.108`：

- `plugin_manager` 已安装并应用；`cordis_inspect` 可见 `include:preset-marvis-lead`、`include:marvis-lead-guard`。
- 守卫与 provider 注册表离线测试全部通过：既有/新建 Agent 过滤、非本预设不过滤、防重复、预设切换释放、开关关闭重试、能力/额度选择、额度合并不编造。
- 上一版自检会话曾实际确认 `run_code` SDK 中 6 个 `marvis_*` 可用、`tools.skill({ name: 'marvis-lead' })` 可加载。改为“Worker 主控（不验收）”后，带守卫的 SDK 二次实测待新会话执行。
- 真实「准备→调研→执行→转达」端到端未跑：测试时 Marvis 被其他会话占用，未抢占。首次实跑建议用低风险只读调研任务。
