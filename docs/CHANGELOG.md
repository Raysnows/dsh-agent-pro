# 更新记录（dsh-agent-pro）

> 最后更新：2026-12-31。从 README 迁出，内容按原样保留；主说明见 [README](../README.md)。

## 0.7.1（2026-12-31）

- **提示缓存稳定：负责人协议拆成静态规则 + 动态尾部上下文**。`agiep-2048:team-lead` 系统提示段现在只放规则（团队名、建 goal、派活、验收、群聊与隔离规则），不再包含成员负载/看板计数；每次派活、验收、暂停成员会变的那两行改由 `ctx.systemPrompt.context({ name: "agiep-2048:team-lead-state", order: PLUGIN_CLIS + 1, interpolate: false })` 挂到宿主尾部上下文，内容变化时才由宿主追加一条替换快照，system prompt 前缀保持不变，不打断缓存。
- `router.js` 新增 `leadProtocolStaticFor` / `leadProtocolStateFor`，原 `leadProtocolFor` 保持拼合输出不变（兼容旧调用）；旧宿主没有 `systemPrompt.context` 时系统提示段自动回退为完整协议。
- 回归：`tests/team-lead-protocol.mjs` 扩展到 14 项（静态段不含成员负载/看板计数、动态上下文按会话返回且对成员/队外为空、任务变动后静态文本逐字不变而动态状态更新）。

## 0.7.0（2026-12-31）

- **左侧会话列表支持按团队堆叠**：同一团队的成员会话默认收进负责人那一行，列表里只显示负责人；负责人行前新增 `▸N` / `▾` 堆叠开关（N = 被收起的成员会话数），点一下展开成员、再点收起；点击开关不会打开会话。本机用 `localStorage.agiep-expanded-teams` 记住展开过的团队。团队只有负责人或负责人行不在当前列表时，成员保留显示，避免团队在侧栏消失。
- 团队标识数据（`loadTeamTags`）补齐 `teamId` / `teamName`；侧栏 DOM 观察器继续兼容热重载，注入的成员隐藏规则为 `[data-agiep-stacked-member="1"]{display:none !important}`。
- 回归：新增 `tests/sidebar-stack.mjs` 13 项（默认折叠、展开记录读写与损坏/隐私模式降级、隐藏判定、负责人行开关与样式契约）；用无头 Edge 实跑 `plugin/client.js` 验证默认只显示负责人、点击展开/收起、点击开关不触发会话行点击。

## 0.6.9（2026-12-31）


- **记忆面板读取失败时不再清空列表、也不再只显示笼统提示**：`/memstat` 失败时回传 `statError` 且不缓存失败结果（避免 60 秒内一直显示「可见 ?」）；前端新增安全 JSON 读取（显示后端真实 `error` 或 HTTP 状态/网络原因），列表加载失败保留旧数据，错误行带「重试」按钮并同时重试库统计。
- **删除记忆更可靠**：删除成功后先在本地移除该条再刷新列表（刷新失败也不会把剩余条目清空成「还没有记忆」）；删除失败显示后端真实原因，可重试。
- 背景：用户截图时桌面端外网连接在 16:17–16:21 连续失败（见 `~/.dsh/logs/ds-harness-remote/desktop.log`），云端记忆查询超时/失败导致列表与删除都报错；实测云端记忆仍有 **156** 条未被删空。
- 回归：新增 `tests/memory-error-resilience.mjs` 4 项（memstat 失败带 statError 且不缓存、/mem 失败返回 JSON 原因）；`tests/source-contract/client-logic.mjs` 增补真实错误/重试/本地移除断言（192 项通过）。

## 0.6.8（2026-12-31）

- **修复点击删除记忆把整个浮窗关掉、删不掉**：删除确认弹层 `.agiep-pc` 通过 portal 挂在 `body` 上，不在 `.agiep-float-win` 内；浮窗捕获阶段的全局 `pointerdown` 外点关闭没有放行它，所以点到「删除」/「取消」会先把面板关掉，删除请求来不及发。现外点关闭忽略 `.agiep-pc`。
- **团队负责人支持自定义名字**：建队表单「负责人」区新增「名字」输入（默认「负责人」，可填 队长 / 主编 等）；提交 payload 与 `team_create` 工具新增可选 `leadRole`（兼容 `leadName`）；`createTeam` 将负责人成员的角色名、独立负责人会话标题、失败提示都改用该名字，留空/空白仍默认「负责人」。
- 回归：新增 `tests/team-lead-name.mjs` 9 项（selfLead/独立负责人自定义名字与会话标题、默认与空白回退、`team_create` schema 与工具调用路径、表单与摘要契约）；`tests/source-contract/client-logic.mjs` 增加浮窗外点关闭放行 `.agiep-pc` 的断言。

## 0.6.7（2026-12-31）

- **排版要求加强并去掉预设内的反向约束**：用户反馈改完提示后回答排版仍无变化。原因是前一版只写「多个要点/步骤或对比时可用」，仍允许「短回答用自然段」，且渊声/浅语 persona 里「不套固定小标题」「输出只留结论…」被模型当成禁标题；现在 `jargonPrompt` 改成强制规则：只有一两句能说完才用自然段，**回答有 2 个及以上主题/部分时必须用 ## / ### 小标题分节**（不要只用粗体行代替标题），每部分有多条要点用短列表、对比用表格，关键结论和数字加粗，命令/代码/路径/字段名用行内代码或代码块，禁止把多个主题挤成一团同字号同长度的纯段落。简练档也明确「简练不等于不分层」。两档预设 persona 同步改成「需要层次时按内容用 Markdown 标题、列表、表格、加粗和代码格式分层」，闲聊不列点的规则保留。
- 更新 `tests/tone-format.mjs` 10 项：新增强制小标题/列表/表格/加粗/代码格式检查、禁止用粗体行代替标题、简练不等于不分层，以及两档预设 persona 不再与排版要求打架。

## 0.6.6（2026-12-31）

- **说话风格提示词补排版规则**：此前 `jargonPrompt` 只讲结论优先/通俗/长度，简练档还写「不铺清单，除非项数 ≥3」，加上「不套上次回答的格式」后所有回答容易变成同一种纯段落、没有层次；现在明确要求 Markdown 排版跟着内容走：短回答用自然段；多个要点/步骤/对比时用小标题、短列表或表格；关键结论/数字加粗，命令/代码/路径/字段名用行内代码或代码块；禁止整篇同字号同长度的纯段落与固定模板，并保留各预设/模式原有口吻，不把不同模式写成同一腔调。简练档改成「并列项或步骤该分点就分点，别为了短把所有内容压成一段」。
- 新增 `tests/tone-format.mjs` 8 项：`prompttext` 返回排版/加粗/代码格式/禁止纯段落模板/保留预设口吻/旧事实分层规则/简练档不压清单、跟随宿主时不注入文本。

## 0.6.5（2026-12-31）

- **修复用户主动要求建队也建不成**：`team_create` 在普通对话里原先只在开了团队模式/已在团队时可见（`teamWhen` 的 auto 条件），且执行时还会调用宿主 `approval.request` 做二次确认——审批关闭（`policy: never`）或无审批回答者时宿主直接 `rejected`（或提示没有 approval 服务），于是用户明确要求建队也被拦住。现 `team_create` 在 `teamTools ≠ never` 的全部会话可见，并移除对宿主 approval 的二次申请；是否建队由对话把关：用户明确要求时直接调用，模型自己提议时先在对话说明短队名 + 成员职务分工、等用户同意再调。队员不能建队的硬规则保留。
- 新增普通会话常驻提示段 `agiep-2048:team-create`（已进团队或 `teamTools=never` 返回空串），以及 `team_create` 描述、负责人建队提示同步改写；`leadProtocolFor`/建队提示不再要求先走宿主审批。
- 新增 `tests/team-create-standalone.mjs` 13 项：非团队会话 auto 模式可见、`teamTools=never` 尊重配置不可见、有/无 approval 服务均能直接建队且不调用 `approval.request`、落盘与负责人登记、队员建队仍被拒、工具描述与提示词口径、`index.js` 提示段接入。

## 0.6.4（2026-12-31）

- **记忆新增项目层（学 sage-mem / dsh-mnemon 的分层）**：此前只有公共/团队两类，非团队会话修改某个插件的局部细节也默认写公共（实测云端 156 条里 152 条全是公共）。现在 `scope.js` 新增 `project:<hash>`（按 `session.header.cwd` 归一化计算，不存路径本身）；`experience_learn` 不传 scope 时单团队仍写本团队、其余默认写当前项目（只在同项目会话互通）；公共必须显式 `scope:"global"` 才写，只收跨项目通用的方法/工具坑/用户偏好。常驻提示同步补「先定归属再写」「改某个插件/项目里的入口、版本、路径、布局等局部细节写项目或团队，绝不写公共」「改一个插件不等于要记一条」，要求把结论抽象成可迁移的「触发条件 + 做法 + 依据」。
- **检索/面板同步**：`experience_search` / `experience_recall` / `experience_manage` 与 `/mem`、`/memstat` 的可见范围变为「公共 + 当前项目 + 所属团队（含继承）」；面板归属筛选与「改 → 归属」加入「项目（当前工作区）」，条目标签显示公共/项目/团队；`experience_manage` 改归属只能在公共/当前项目/本队之间移动，不能挪进别的项目。`experience_learn` 对未知 scope、无工作目录写项目、写别的项目都直接拒绝，不再静默落公共。
- 回归：新增 `tests/memory-project-scope.mjs` 21 项（项目 key 归一化、默认写项目、同项目可见/跨项目不可见、显式公共跨项目可见、团队优先、无目录/别的项目/乱 scope 被拒、面板与整理改归属、提示词）；更新 `memory-team-scope` 与 `source-contract/client-logic` 旧口径断言；全部测试、`panel-lint`、`boot-check`、`sync-plugin` 通过。

## 0.6.3（2026-12-30）

- **团队面板按最近活跃排序 + 记住上次打开的团队**：`teamView` 新增 `lastActiveAt`（团队更新、任务、成员、汇报、成员会话最后活动 `session.lastAt`、团队群聊文件时间取最大值），前端队伍芯片和「全部团队」列表按它降序排列，当前团队只高亮不再强行排第一；默认预览也取最近活跃的队。
- **恢复上次打开的团队**：浏览/切换过的当前团队写入 `localStorage.agiep-last-team`，下次打开团队面板（或刷新后）自动恢复到该队；团队已删除则清掉旧记录。
- **「共用目录」含义**：浮窗顶部的环境芯片改名为「共用工作目录」（tooltip 说明：成员共用同一个工作目录、未开启一任务一环境；开启后显示「一任务一环境」），不再容易和团队芯片混淆；同时在 `teamView` 补回 `task` 和 `updatedAt` 字段（之前芯片 title 里拿不到团队总任务）。
- 回归：新增 `tests/team-order-lastview.mjs`（7 项：lastActiveAt 取最大时间、task/updatedAt 字段、排序/默认预览/本地记忆/芯片文案契约）；全套 36 套测试通过，另用无头 Edge 验证排序与刷新恢复。

## 0.6.2（2026-12-30）

- **待审议主动催负责人验收**：成员 `team_report` 交摘要（自动把名下进行中任务转待审议并补 `submittedAt`）或 `team_board_update submit` 时，会给负责人会话投递队列通知（列出待审议数量、任务 id，要求先看详情再逐条 `approve`/`reject`，清完再派新活）；负责人自己触发或没有待审议时不通知。启动后 4 秒对存量待审议补一次提醒，按待审议任务集合 hash 记入 `team.reviewNotice` 去重（同一批不重复吵，有新提交才再提醒）。负责人常驻协议与建队 leadBrief 明确「待审议优先、本轮逐条验收、清完再派新活」，并提示团队工具不在当前工具列表时先按环境方式（如 `tool_search`）加载团队分组。
- **渊声预设对齐 0.4.0-alpha.1 内置 `ptc`**：补 `tool-cua`（`exposedTool: cua`）插件行，`tool-plugin-market` 的 `disabled` 改为内置同款 `!!js "!ctx.get('profileContext')"`；`tests/preset-alignment.mjs` 恢复 10/10 通过，`check-preset` 声明 32 个插件全部挂载。
- 回归：新增 `tests/team-review-notify.mjs`（11 项：自动转待审议并补 `submittedAt`、通知文本、`team_report` / `team_board_update submit` 两条工具路径、负责人不自通知、无待审议不通知、启动补提醒去重、负责人协议）；全套 35 套测试（`tests/*.mjs`，跳过 `calibrate-checks.mjs`）通过。

## 0.6.1（2026-12-30）

- **经验库改为主动沉淀**（用户反馈「记忆几乎不主动记、不会自我迭代归纳」）：本机旧库仅 7 条、最后写入停在 2026-12-01。`agiep-2048:team-memory` 常驻提示新增「主动写与归纳」——不等用户说「记一下」，任务/排查收尾前自检一次，有可复用结论就立刻 `experience_learn`；列明触发点（验证过的做法/工具坑/环境或项目事实、用户偏好/需求/雷区、判断错了并找到真因、多轮排查才定位的根因与验证方式），不记临时进度/猜测/流水账/隐私；写前先用 `experience_search` 查同类，重复不新增、碎片/过时/写错的用 `experience_manage` 合并整理；同步更新工具说明与两档预设 persona，并写清 PTC 调用签名。
- 工具加载页默认安装源更新到扩展 `dsh-ondemand-tools@1.3.0`（surface 首轮恒定声明核心+经验库+`tool_search`，配合本插件的经验库提示，模型不再看不到经验库工具）。
- 文档与版本基线合并远端 0.6.0；`tg-split-rt.mjs` 联动测试不再硬编码扩展版本号。

## 0.6.0（2026-12-29）

本版汇总 0.5.0 之后的全部改动：

- 建队：表单和工具新增「本次任务」；建队与 `session_spawn` 默认工作目录跟随队长当前会话，取不到才回落 `defaultCwd`；团队浮窗顶部改为队伍快捷芯片。
- 群聊：负责人先回应用户再派活、完成后简短汇报；空闲队员可顺手看群聊，忙碌或暂停时不打扰；修复 `team_say` / `team_chat` 注册位置导致工具不存在的问题。
- 提示：工具失败恢复段对所有预设统一注入，去掉两档预设里重复的内嵌规则。

**参考文献**
- DeepSeek Harness 官方仓库（会话工作目录、工具注册与系统提示词接口）— https://github.com/deepseek-ai/deepseek-harness
- 本仓库详细变更记录 — https://github.com/Raysnows/dsh-agent-pro/blob/main/docs/CHANGELOG.md

### 建队「本次任务」、浮窗一排队伍快捷切换与群聊更像人（2026-12-29）

- 建队表单新增「本次任务」多行输入框：随 `create` payload 提交，后端存 `team.task`（`team_create` 工具也新增可选 `task` 参数）；负责人首句带上 `【这次要完成的任务】`，成员首句带上 `【团队任务】`，把团队总任务与成员各自任务分开说清。
- 浮窗团队面板顶部改为**一排队伍快捷芯片**：当前查看的队排最前并高亮，点别的芯片立即切换；按浮窗宽度实测能放几个就显示几个，超出的隐藏并收进右侧「全部团队 ›」列表；浮窗宽度变化（拖拽缩放）时自动重算。
- 群聊：用户发话（未点名）时负责人收到的提示会要求**先用 `team_say` 回用户一句（说人话、说清怎么安排）再派活/动手，全部做完后再用 `team_say` 简短汇报结果**；负责人常驻协议同步补上这条。
- 群聊常驻规范新增 `agiep-2048:team-chat` 系统提示段（对所有团队成员生效）：说人话、短句直奔重点、不要报告体/编号清单/流水账；成员回复用 `team_say` 而不是只在自己的会话里回。
- 空闲队员顺手看群聊：用户没点名发话时，除负责人外，未在跑且未暂停的队员也会收到一条可选提示（“空闲顺手看群聊，有能接的话就用 `team_say` 回一句，没有要说的不用回，也不要做别的”）；在忙/暂停的不打扰；点名（`@角色` / `@all`）保持原规则。顺带修 `team_say` 工具以成员 id 发言时识别不到自身、负责人发言被误投回自己的问题。
- 群聊规范收紧（2026-12-29 修复）：**只有空闲时**（手头任务做完、交回结果、等下一步安排）才查看群聊；执行任务途中不查、不要每一步都查。`team_chat` 若不在当前可用工具里就别直接调（需要时先 `tool_search` 载入对应分组，避免 `tools.team_chat is not a function`）；空闲队员收到的群聊提示也写明“这条消息已转给你，干活过程中不用每步都查”。
- 修复 `team_say` / `team_chat` 注册位置：上一版误嵌进 `team_collect` 的 `execute` 体内，导致两者在真实宿主里根本没注册（`tool_search` 也搜不到，模型一调就 `TypeError`、连带会话报错停轮）；现已移到 `registerRouterTools` 顶层，并加回归断言（25 个路由工具、顶层含两者、无重名）。

- 测试：`tests/team-role-title.mjs` 增补 `task` 存储/写入负责人与成员提示、`team_create` schema、建队表单与浮窗快捷条契约断言；`tests/team-chat.mjs` 补空闲队员可选提示、暂停不打扰、成员 id 发言、群聊规范等断言；`tests/team-lead-protocol.mjs` 补 `agiep-2048:team-chat` 段断言。

### 团队工作目录默认跟随队长（2026-12-28）

- 建队（面板 / `team_create` 工具）与 `session_spawn` 不显式给 `cwd` 时，默认取发起会话（队长）的当前工作目录：工具调用读 `exec.agent.session.header.cwd`，面板建队按 `sessionId` 从宿主 `sessions` 服务取实时会话的 `session.header.cwd`；显式传的 `cwd` 仍优先，取不到队长目录才回落插件配置 `defaultCwd` → 当前用户主目录。
- 负责人成员的团队存档补记 `cwd`（worktree 等按队长目录回落时不再只认 `defaultCwd`）；面板「成员默认工作目录」输入框说明改为「留空 = 跟随队长（当前会话）的工作目录；取不到用当前用户主目录（支持 ~ 开头）」，Config schema 说明同步。
- 回归测试 `tests/first-contact.mjs` 增补：队长目录优先于 `defaultCwd`、显式 `cwd` 优先、无队长会话回落 `defaultCwd`、工具传入的队长目录生效。

### 工具失败恢复提示改为全部预设通用（2026-12-25）

- 按用户要求「不光官方预设」：`agiep-2048:tool-recovery` 系统提示段改为**无条件对所有预设注入**——官方 `standard` / `ptc`、渊声/浅语、第三方与自定义预设、子代理会话、拿不到预设信息时一律返回同一段规则（885 字符）；删除原先按 `presetId` 分流（`yuansheng`/`qianyu` 返回空串）的逻辑，避免第三方/自定义预设因识别不到而漏掉。
- 单一来源：移除上一提交复制进渊声/浅语 persona 的「工具与失败恢复」8 条 /「查资料与工具排错」5 条（两档改为通过插件段拿到同样规则，不再重复占 token；用户可见 `description` 与原有人格段落未动）。插件段补上旧工具名示例（`pwsh7_*` / `ops_*` / `test_drive`）。
- 回归测试 `tests/tool-recovery-prompt.mjs` 更新为 13 项断言：官方 / 第三方自定义 / 渊声 / 浅语 / 空上下文一律同一段；persona 不再重复内嵌。

### 两档预设与 Pro 插件的工具失败恢复优化（2026-12-25）

- 排查依据：近 14 天 160 个会话（只读日志统计，`run_code` 25,413 次调用 / 786 次失败，3.09%）。失败大头不是“旧 pwsh7 插件失效”本身——近期会话里旧工具名调用极少；`dsh-win-pwsh7` 0.3.3、`dsh-test-drive` 0.3.40 因 `engines.dsh <0.4.0-0` 不兼容本机 0.4.0-alpha.1 而未挂载行，`ops_*` 工具已不在（`dsh-stall-guard` 0.1.9 仍加载）。真正的失败集中在模型用法：
  - `run_code` JS 语法/解析错 207 次（如 `Expected ',', got 'ident'`、括号引号不配对）、执行超时 135 次（120 秒上限占绝大多数）；`require is not defined` / `fs is not defined` 共 18 次。
  - pwsh 返回 `tool result must be losslessly JSON-serializable` 43 次（样本为 `git clone` 等外部程序输出经 `2>&1 | Out-String`）。
  - 参数名记错：`web_search` 缺 `queries` 36 次（传了 `query`）；`job_output` 缺 `job_id` 27 次；`read` 的 `limit` 超 2000 共 10 次。
  - `edit` 相关 95 次（其中 `old_string` 与 `new_string` 相同 29 次、找不到/多处匹配占多数）；`apply_patch` 被拒 27 次；`grep` 相关 36 次（正则语法错 14 次、拿 `app.asar` 虚拟路径或不存在的路径直接搜若干）。
- 渊声（`yuansheng`）persona 在“工具与 PTC 工作法”之后新增“工具与失败恢复”8 条；浅语（`qianyu`）在“干活”之后新增“查资料与工具排错”5 条：工具名以当前可用为准（不调已不存在的 `pwsh7_*` / `ops_*` / `test_drive`）、按 schema 传参（`queries` 数组、`job_id` + `wait_ms`）、`run_code` 无 `require` 且小单元格编写降低语法错与 120 秒超时、pwsh 外部程序输出前设 UTF-8 或落盘再读、`read`/`edit`/`apply_patch`/`grep` 的实操要点。两档的用户可见 `description` 不动。
- Pro 插件新增系统提示段 `agiep-2048:tool-recovery`（order 860）：只对非 `yuansheng` / `qianyu` 的宿主预设（`standard`、`ptc` 等）返回一段紧凑的兜底规则；两档自身返回空串，不重复占 token（宿主没交预设信息时默认返回兜底，不漏）。
- 新增回归测试 `tests/tool-recovery-prompt.mjs`（19 项断言：提示段注册与 order、按预设分流、空上下文兜底、`session.header.agentPreset` 形状识别、两档 persona 规则齐备）。
- 顺带修复 `presetIdsOf`：真实宿主 `assembleContextFor(agent)` 传 `{ agent, session, scope }`，预设 id 在 `session.header.agentPreset` 上，旧代码只看 `session.agentPreset` / 顶层，真实宿主里永远识别不到（`scopeSeen` 恒 false）。现一并读 `header`，`agiep-2048:tool-recovery` 能按预设分流，`tonePresets` 的按预设作用域也随之真正生效。

### 预设用户可见文案改成人话（2026-12-25）

- 渊声、浅语的 `description`（模式选择器里用户看到的说明）参考官方内置预设文案风格（见 `dsh-client-ui-agent-preset/src/client/locales.ts`：`presetStandardDescription` / `presetPtcDescription`）重写：保留「按 PTC 优化」说明，用官方式通俗表述（批量调用工具、结果筛选汇总后再推进 / 优化查资料方式），只去掉 `run_code`、`Promise.all` 这类实现标识符；同步更新 `package.json` 与 README。

### 更名 dsh-agent-pro 与预设文案 PTC 优化（2026-12-25）

- npm 包名、loader 行 `id`、插件 `export const name` 与前端模块 id 由 `dsh-agi-exp2048` 统一更名为 `dsh-agent-pro`（首次公开发布包名；内部服务/HTTP `/api/agiep-2048/*` 路由与 `$DSH_HOME/agi-explore` 数据目录保持不变，经验库与配置不丢）。设置页副标题包名同步更新为 `dsh-agent-pro`。
- 渊声（`yuansheng`）预设介绍与 persona 文案按 PTC（程序化工具调用）优化：明确说明工具直接在 `run_code` 中以 `await tools.<名字>(参数)` 调用（不绕 `tool_call`），独立只读查询用 `Promise.all` 并发、多步有依赖任务在同一程序内串接并用代码过滤聚合、只 `inspect` 必要摘要；浅语（`qianyu`）介绍与 persona 文案同步润色，理顺「先说话再动手」与「不播报过程」的表述冲突，补一句轻量 PTC 查资料规则。

### 按需加载扩展：修复同名分组重复 + 新装插件即时入组（2026-12-25）

- 主插件 `toolstate` 联动优先调用扩展 `refresh()`（不存在时回退 `panelState()`），主插件「工具加载」页点刷新或进入页面立即重扫工具表与来源，无需等待心跳。
- 扩展侧修复按 `_` 前缀碎片切桶却套包名标签导致的同名重复行（如十几个 `dsh-free-search`）：未命中命名组的工具改为按来源包归入 `pkg:<包名>`（同包合并、跨包同前缀不混组），未找到来源包的动态 `mcp` 工具归入 `MCP 工具（动态）`，标签全局唯一。
- 验证：扩展单测 17/17 通过；新增 `tools/test-live-plugin-install.mjs` 在 Electron Node 下 `runProfile` 启动真实宿主临时 profile，用 `pluginManager.installBundle` 真在线安装两个本地测试插件（`install=applied`、无需重启），立即 `refresh()` 即各自成组（A 的 3 个不同前缀合 1 组 size 3，B 的 `alpha_z9` 与 A 的 `alpha_x1` 同前缀却各归各包），标签与 id 无重复，`removeBundle`（`applied`）后分组立即消失（9/9 通过）。

### 设置页显示名改为「智能体Pro」（2026-12-25）

- 主插件已更名 `dsh-agent-pro`，设置页入口/页头/提示与文档里的旧界面名「AGI 探索 2048」全部替换为「智能体Pro」；底层 `SECTION_ID`（`agi-exp2048`）与 HTTP 路由不变，已有跳转不受影响。
- 独立扩展 `dsh-ondemand-tools`：来源索引改认 `dsh-agent-pro`（`tool_`/`experience_`/`dialectic_`/`jargon_`/`team_` 不再指向 `dsh-agi-exp2048`），默认 `agi` 组显示名改为「智能体Pro」，老配置里的「AGI 探索」组名自动迁移；README 与设置页提示同步新名。

### 团队会话标题改用职位名 + 空任务按职位分工（2026-12-29）

- 新建的成员会话与独立负责人会话：在发首句 prompt 之前调用宿主 `sessionTitle.rename(session, 职位名)`（user 来源固定标题），侧栏不再显示从首句自动截的「你是团队…」「【团队上下文】…」。取不到 `sessions`/`sessionTitle` 服务时静默退回自动标题，不挡建队；已有对话当负责人（selfLead）不重命名用户的会话。
- 成员任务留空不再「先待命」：`clean` 阶段把空 `brief` 设为职位名并标记 `auto`，首句 prompt 写成「按你的职位「X」负责这项工作…」，存档 `brief` 与任务板自动任务都按职位名落一条；负责人 roster 显示「：按职位负责」。表单说明同步改为「任务留空按职位名分工」。

### 新会话右上角恢复「团队」入口（2026-12-28）

- `plugin/client.js`：把 2026-12-14 撤下的 `conversation.hero.options` 注册重新挂上（`TeamEntry` 从 git 历史恢复）：新会话行右侧出现「团队 ▾」，下拉列出团队与「+ 新建团队」表单，可直接在新对话里建队。撤下是因为当时 DSH 0.3 自带 agent-team 菜单项会重复；实测 DSH 0.4.0-alpha.1 该槽只有宿主的 worktree-ui 注册，不再重复。
- 建队表单新增「工作区」选择（2026-12-28）：默认「跟随当前对话的工作区」，下拉列出宿主已登记工作区（新只读 op `workspaces` 读 `workspaceRegistry.list()` + `environments.mainDirectory()`，取不到服务返回空表）。选了目录就作为显式 `cwd` 传 `createTeam`，成员会话建在该目录（当前对话本身不动）。
- `TeamEntry` 弹层放大并夹紧边界：宽度最多 760px（两列表单），四边留 12px 且上下左右都夹在视口内，不再被窗口底边截断；弹层内新建团队表单中段滚动高度放宽到 `min(58vh,460px)`。
- 工作区快捷选择：宿主新会话行的文件夹下拉（截图里的 `Agi ▾`，`conversation.hero.workspace` 的 WorkspaceChip）就是快捷选工作区的按钮；选好后建队的成员跟随当前会话目录，插件不再另设按钮；`成员默认工作目录` 留空只作兜底。

### 「工具加载」页去冗余提示与计数修正（2026-12-25）

- 已连接状态不再放大段说明 Callout，页头说明收成一行；控制行只留总开关、内联小字「已连接扩展 v…」与右侧「刷新」；统计行改为直观短口径「下发 X 个 · 收起 Y 个 · Z 组」，底部保护名单压成一行。安装引导卡同步删去重复解释段落。
- 扩展 `panelState` 计数修正：原 `visible` 误用全量目录数 `catalog.length`（显示成「常驻可见 151」）且优先拿第一个会话（可能是让位会话），现 `visible = catalog - hidden`（真实下发数），多会话优先取未让位会话；真让位（`deferred`）时只在状态行下方显示一行原因（`tool_search` 被另一门控占用，重启后接管）。

### 独立扩展定名 dsh-ondemand-tools（2026-12-25，发布前命名去重）

- 用户要求确认名字不与人重复。一手解包核查发现：候选 `dsh-toolgate` 虽 npm 裸包名未被注册（404），但已有人发布 `@jidekaixin2dian/dsh-toolgate`（loader 行 `id: dsh-toolgate` 与插件 `name` 完全撞名），且 npm 另有同类包 `dsh-tool-gate`（差一个连字符易装错）、GitHub 有两个同名仓库。
- 选定全网干净的新名 **`dsh-ondemand-tools`**（npm 404 未占用、GitHub `in:name` 搜索为 0）。同步统一所有内部标识：loader 行 `id: dsh-ondemand-tools`、插件 `name`、Cordis 服务名 **`dshOndemandTools`**（替代临时名 `dshToolgate`）、HTTP `/api/dsh-ondemand-tools/state` 与 `/act`、设置页 `settings.section` id `dsh-ondemand-tools`、配置文件 `$DSH_HOME/dsh-ondemand-tools.json`（首次启动依次继承旧 `dsh-toolgate.json` 或 `agi-toolgate.json`，旧文件不动）、提示段名 `dsh-ondemand-tools:prompt`。
- 主插件 `toolstate`/`toolset`/`toolgroup`/`gateinstall` 与「工具加载」页全部指向新服务名与新包名；独立仓库从 `E:\dsh-toolgate` 移到 **`E:\dsh-ondemand-tools`**（保留 `.git` 提交历史），本机 profile 先用宿主 `remove_bundle` 移除旧 `dsh-toolgate` 再安装新包。

### 拆分工具按需加载为独立扩展 dsh-toolgate（2026-12-25，v0.5.0，历史记录）

- 按需加载拆分为独立插件 **`dsh-toolgate`**（npm 包名 `dsh-toolgate` 已查无占用；独立 git 仓库 `E:\dsh-toolgate`）：自带 `index.js`（`createToolGate` + `ctx.provide('dshToolgate')` 服务 + `/api/dsh-toolgate/state`、`/act` HTTP 接口）、独立 `client.js`（注册 `settings.section`「工具按需加载」与图标，零主插件依赖）、`README`/`LICENSE`/`cordis.patch.yml`/`icon.svg`/`package.json`（`dsh.bundle.patch`）。
- 配置继承：独立插件默认写 `$DSH_HOME/dsh-toolgate.json`；首次启动若无新文件但存在旧 `agi-toolgate.json`，一次性完整继承旧配置（旧文件原样保留）。
- 主插件瘦身与去内置：`index.js` 移除 `createToolGate` 调用与 `toolgate.js` 引用，`package.json` `files` 移除 `toolgate.js` / `sdkfold.js` / `catalogdelta.js`，对应源码与 13 套门控测试迁移到独立仓库（主仓库旧文件经回收站安全移除）。
- **单向联动**：主插件保留设置页「工具加载」页签与 `toolstate` / `toolset` / `toolgroup` 三个 op，但全部经 `ctx.get('dshToolgate')` 代理到独立扩展服务；检测不到扩展时 `toolstate` 返回 `{ ok: true, extensionMissing: true }`，前端渲染安装引导卡（安装源输入框默认 `dsh-toolgate`、支持本地路径/git URL + 「下载 / 安装扩展」按钮 + 手动安装说明）；装好后渲染原分组开关面板并标明扩展版本。移除主插件旧 `gatepeek`/`execprobe` 危险诊断口。
- 新增 `gateinstall` op：校验 `spec` 防 `-` 参数注入与控制字符后，直接调宿主 `pluginManager.installBundle(spec, { enabled: true })`（复用宿主的锁、pnpm 回滚与兼容性检查），失败返回可读错误与手动安装指引。
- 测试与安装验证：
  - 独立仓库 `npm test` 16 套测试全绿；主仓库新增 `tests/toolgate-bridge.mjs`（验证无扩展时不挂门控、装扩展时只读扩展服务不双挂、`gateinstall` 参数校验与代理调用）并更新 `static-wiring` / `http-routes-smoke` / `release-portability`，主仓库 32 套独立测试与 `boot-check` 全绿。
  - 新增可复跑的集成测试脚本 `tools/test-toolgate-split.mjs`（配 `tools/tg-split-rt.mjs`）：在一次性临时 `DSH_HOME` / 临时 profile 里真跑 `pnpm add` + `dump-config` 安装三种组合（只装扩展 / 只装主插件 / 两者同装），并动态 import 已安装的包做运行时联动验证——**12/12 PASS**（只装扩展独立工作、只装主插件 0 门控钩子不建配置、主插件先启动扩展后热挂载无需重启即连上、主插件改配置与扩展 HTTP 同步同一份状态、卸载扩展回安装引导、启动顺序无关、扩展反查主插件服务会报错陷阱全程未触发）。
  - 本机真实 `desktop` profile 通过宿主 `plugin_manager install_bundle`（内部即 `pluginManager.installBundle`）安装 `file:E:/dsh-toolgate`：返回 `application: "applied"`（当场生效）、启用成功；宿主自动生成 `$DSH_HOME/dsh-toolgate.json` 并完整继承旧 `agi-toolgate.json`（实测 `seam=surface`、`dropOutputTypes=true`、`yuansheng=[]` 一致）。无头 Edge 渲染核对主插件未安装引导卡与已连接分组面板、扩展独立设置页三种界面均无报错且结构正确。

### 发布前通用性排查、渊声性能与 DSH 0.4 适配（2026-12-25，v0.4.0）

- **跨用户 / 跨平台硬编码清理**：
  - 删掉界面占位里的作者机器路径（`E:/Agi/.zilliz/secrets.json`、`D:/codex/tools/embed/models`），改为中性默认提示；工具参数举例从特定渠道名改为通用供应商描述，渠道标签补 DeepSeek / SiliconFlow / OpenRouter / Google / Ollama / 火山 等常见 provider。
  - 路径统一支持 `~` 展开（`expandHome`）：`dataDir` / `secretsPath` / `builtinDir` / 建队与 `session_spawn` 的 `cwd` 都先展开 `~` 再转绝对路径；`localembed` 默认目录改用 `os.homedir()` 而非只认 Windows `USERPROFILE`。
  - 修复 `dataDir` 留空时 `harness.js` 把 `harness.json` 读写进宿主进程 `cwd` 的 bug（现在统一由 `resolveDataDir` 落到 `$DSH_HOME/agi-explore`）；`dataDir` 提示文案与真实用途对齐。
  - `defaultPreset` 从仅允许 `qianyu`/`yuansheng` 放开为任意合法预设 id 字符串（默认仍为 `yuansheng`）；建队默认值面板预设下拉改为读宿主预设注册表（`usePresets`），不再写死两项；`defaultCwd` / `leadModelAllowlist` 允许留空恢复默认。
  - 预设回退 `buildPresetResolver`：建队 / `session_spawn` / 手册探针在目标预设未注册或 DSH 0.4 `agentPresets.list()` 标了 `broken` 时，依次回退 `defaultPreset` → 宿主 `defaultId` → `yuansheng` → `standard`/`ptc`（一次建队只拉一次 `list()`）。`team_harness_refine` 提案会话原来写死 `qianyu`，现也走可用性回退。
- **浅语 / 渊声标签去括号**：`PRESET_LABEL` / `PRESET_FALLBACK` 中 `渊声（干活）`、`浅语（聊天）` 统一改为 `渊声`、`浅语`；`jargonLevel` 描述里的「渊声（干活档）」同步改为「渊声」。预设自身 `name` 本来就是 `浅语` / `渊声`。
- **记忆默认关闭时的预设自洽**：浅语 / 渊声 persona 中对 `experience_learn`、经验库检索/写回的要求改为「若环境提供经验库工具则…；没有则不调用不存在的工具」，避免新装用户默认 `memoryEnabled:false` 时模型去调不存在的 `experience_*`。两档 `check-preset` 真机 `dump-config` 挂载验证通过，`preset-alignment` 10/10 通过。
- **性能优化（渊声 / 全模式受益）**：
  - 实测 `agi-teams.json` 达 1.2MB 时，未缓存的三个常驻提示段（负责人协议、记忆归属、作战手册）每模型步要同步读+解析 3 次 JSON，实测 **18.45ms/步**；守卫 `memberTeamOf` 每次调用 **6.13ms**。新增按 `mtime+size` 失效的只读缓存 `readTeamsCached` / `readHarnessCached`（写路径仍走新鲜读 `readTeams` 不共享引用，`writeTeams` 后刷新缓存），实测降到 **0.0285ms/步**（约 647 倍）与 **0.0079ms/次**（约 778 倍）。
  - `toolgate` 出厂默认 `presetGroups.yuansheng` 从 `["*"]` 改为 `[]`：旧默认把 138+ 工具约 14.6 万字符声明常驻进渊声每步 `tools:sdk`；现改为核心常驻 + `tool_search` 按需查（`surface` 接缝下工具直接可调，无需点亮），新装用户不再被吃掉约 4 万 tokens 上下文；旧用户若文件里存的是 `["*"]` 不强制覆盖，可自行改回。
  - `sdkfold.stripOutputTypes` 扩展支持 DSH 0.4 签名格式：除删旧 `ToolOutputMap` 外，把 `tools.<name>: (args:…) => Promise<{…}>` 的返回值类型收成 `Promise<any>`（参数类型与注释逐字节不动；已用 DSH 0.4 同款 `stripTypeScriptTypes` 验证 25/25 签名可正常剥类型解析）。`dropOutputTypes` 默认开启，实测 25 工具段 25,481 → 20,899 字符（省 18%）。
- **内置 ONNX 模型开箱可用与跨地区下载**：`HF_BASES` 双源（尊重 `HF_ENDPOINT` → `huggingface.co` → `hf-mirror.com`），`downloadModelFileFromMirrors` 建连 12s 快超时 + 断流 45s 检测 + `.part` 原子落盘与字节核对，自动切换下一个源；`resolveOrt` 兼容模型目录与插件自身 `node_modules` 查找 `onnxruntime-node`；生产首次点「下载内置模型」自动把 `onnxruntime-node` 装进模型目录（继承 `npmRegistry` / `downloadProxy`），装失败保留权重并给出可复制的安装命令提示。
- **npm 发布包瘦身与文档闭环**：`package.json` 版本升 `0.4.0`，`files` 中 `assets/` 收窄为实际使用的 `assets/icons/`（不再把未引用的旧版 `assets/icon-1024.png` 等打进包，单张省约 386KB），补上 README 引用的 `docs/FEATURES.md` / `docs/CHANGELOG.md` 与 `secrets.example.json`，加 `publishConfig.access: public`；README 安装说明改为官方核实的命令与桌面端路径。新增 `tests/release-portability.mjs` 并纳入 `boot-check.mjs`。

### 设置页整合 + 记忆功能总开关默认关闭（2026-12-24）

- 顶栏页签从 7 个减到 3 个：`基础与记忆`（基础设置[原显示]、检索与记忆、向量库、向量模型、下载与网络 5 个独立折叠子块 + 左侧竖排吸顶快速索引/全部展开收起）+ `说话风格` + `工具加载`；页头（标题/保存按钮）与页签栏包在 `sticky top:0` 锁定层里，往下滚不再消失，左侧索引吸附在锁定页头下方并按其真实高度计算跳转偏移。旧页签 id 自动映射并在刷新后定位到对应子块。
- `tests/source-contract/client-logic.mjs` 读源码统一把 `\r\n` 归一成 `\n`，避免 Windows `core.autocrlf=true` 工作区下按 `\n` 查子串的断言误报。
- 快速索引改**秒切零动画**（`layoutEffect` 在绘制前一次设 `scrollTop`）：去掉 rAF 缓动，关闭滚动容器 `overflow-anchor` 并给右栏底部加动态补白（最后一块也能滚到吸顶页头下方，不会再停在倒数第二块）；`msg` 提示行移出锁定页头、TOC 按钮 `mousedown` 阻止默认聚焦滚动，左侧索引位置与选中项都不再上下横跳。
- 新增 `memoryEnabled` 记忆功能总开关：首次安装默认 `false`——不注册 4 个 `experience_*` 工具、不注入【记忆归属】提示词，并在 `tools.guard` 兜底硬拒；旧记忆数据保留、气泡记忆面板仍可查/清理。本机既有 profile 已显式补 `memoryEnabled: true` 保持原行为。
- 验证：新增 `tests/memory-switch.mjs`，更新 `settings-contract` / `static-wiring` / `client-logic` / `settings-cfgset` 及相关记忆测试，`boot-check`、`panel-lint` 全绿；无头 Edge 夹具截图验证折叠/快速索引跳转/总开关切换/旧页签恢复。

### 趴边统一靠上 + 眯眼不眨眼（2026-12-24）

- 输入框 / 浮窗两种趴法统一用 `rect.top - bh + 2`（原来都是 +8）：气泡底边只压住上沿 2px，爪子仍垂在边上；`.agiep-float-ball` 的 `transform-origin` 改成 `center bottom`，上下缩放时底边始终贴住边沿，两种趴法视觉一致、位置整体上移 6px。
- 眯眼状态 `live` / `doing` / `perch` 不再叠加 `blinkOnce` 眨眼循环；睁眼状态（idle / review / cheer）保留眨眼。契约测试 `client-logic` 172 PASS，全套 42 个测试文件通过。

### 浮窗盖住气泡时挪到浮窗上沿（2026-12-24）

- 之前只抬了 `z-index`，气泡还停在浮窗内容上；现在浮窗打开或拖动到盖住气泡时，按气泡原 x 坐标把它挪到浮窗上沿（底边压 8px，沿用 `is-perched` 小爪子），浮窗拖动时跟着走、浮窗关闭或移开后回原位置；气泡层级仍高于浮窗（`z-index:2` vs `1`）。

### 气泡压在浮窗上面（2026-12-24）

- 给 `.agiep-float-ball` 加 `z-index:2`、`.agiep-float-win` 设 `z-index:1`：打开面板或把浮窗拖到气泡身上时，气泡仍显示在窗口上面、可点击，不再被浮窗遮住半截。

### 气泡点开只轻微放大（2026-12-24）

- 点开面板不再切到 `mood-open`（弯眼大笑 + 蓝色描边），也不再改背景/阴影/不透明度；`.is-open` 只把默认 scale .88 轻微放大到 .96，表情和配色原样复用。

### 气泡嘴随眼动 + DSH 0.4 提示词满载修复（2026-12-24）

- 气泡：`.agiep-face`（嘴 + 腮红）移入随视线移动的 `.agiep-eyes` 层，和眼睛一起在 ±3px / ±2px 内移动；`cheer` 的嘴形从张嘴笑改成平线 `M5 5.5 H11`（打字时球身仍不晃动）。
- 工具加载：DSH 0.4 把 `tools:sdk` 段从 `interface ToolArgsMap` 改成 138 个 `Available \`run_code\` tool \`name\`:` 块；toolgate 的语言探测和 `sdkfold.parseSdkEntries` 只认旧格式，导致整段 146,017 字符全量声明直接进系统提示（实测会话峰值 116K+ 系统提示词）。现在识别新格式并按标题整块过滤，preamble 与保留条目逐字节不变；新增回归 `tests/toolgate-dsh04.mjs`（已加入 `boot-check`）。
- 验证：全套 42 个测试文件 0 失败（`client-logic` 167 PASS），`panel-lint`、`boot-check` 通过；无头 Edge 实测视线左移 -2.6px 时嘴中心同步到 -2.5px、右移 +2.7px 时同步到 +2.6px。

### 气泡趴在输入框上与互动表情（2026-12-24）

- 后续修正：夜间配色从暗 navy 改为品牌蓝 `#4176e6`（`rgba(65,118,230,.95)`）+ 白眼睛白嘴巴；打字 `cheer` 去掉球身循环位移（球不动，只换眼睛/嘴形）；新增 11 种独立嘴形、腮红和大眼睛高光。契约测试 166 项通过，全套 41 个测试文件 0 失败；无头 Edge 实测连续打字 760ms 球 top 恒为 740.9px。

- 气泡可拖到对话输入框（宿主 `[data-composer-card]`）上沿自动吸附趴着：底边压住上沿 8px、小尾巴收起并露出两只小爪子；位置随输入框尺寸 / 窗口变化重算，落点比例存在 localStorage `agiep-float-perch`，刷新后仍恢复；拖离输入框自动解除。
- 新增三种表情 / 互动：`perch`（趴着：半睁眼慢眨 + 呼吸起伏）、`pat`（按住气泡 420ms 不动：眯眼笑 + 蹦一下，松手不误触打开面板）、`cheer`（趴着时在输入框里打字：睁大眼轻弹 850ms）。
- 测试：`tests/source-contract/client-logic.mjs` 更新 10 种情绪断言并加吸附纯函数行为断言；无头 Edge fixture（`C:\Users\dell\.dsh\cache\scratch\float-ui\preview5.mjs`）实测趴上、打字、摸摸、输入框位移跟随、刷新恢复、拖走解除；全套 41 个测试文件通过、`panel-lint` 全绿。

### 兼容 DSH 0.4.0-alpha.1（2026-12-24）

- 插件版本 **0.3.2**，`engines.dsh` 改为 `^0.4.0-alpha.1`（0.4.0-alpha.1 实测；旧 0.3 宿主不再声明支持）。
- 工作区 API：0.4 的 `Workspace.path` 已移除，主目录改从 `ctx.workspaceRegistry.environments.mainDirectory(ws.defaultEnvironmentId)` 读；`attachToWorkspace` 返回值与 `team` 的 `session_spawn` 找同目录工作区都跟着改，旧宿主仍退回 `ws.path`。回归 `tests/dsh04-compat.mjs`。
- 预设对齐：内置 `ptc` 预设把三个子代理行从 `delegation` 组提到顶层、新增 `progress-updates`。渊声同步提到顶层，**不启用 `progress-updates`**（渊声 persona 要求不播报过程、做完一次报结果）；`tests/preset-alignment.mjs` 同步允许这一项缺失。浅语不变。
- 验证：全套 40 个测试文件 + 新增兼容测试通过，`boot-check`、`selfcheck.ps1` 通过，真实宿主下 `team_list` / `experience_search` 可调，`plugin_manager` 显示插件与两档预设均 active。未做真机 GUI 验证。

### 气泡齿轮直达插件设置页（2026-12-23）

上一版为避开 `settings.notice` 单槽冲突，把齿轮退化成只弹提示。现在不再抢槽：宿主设置壳（`dsh-client-ui-settings-general`）把设置面板状态挂在 `sidebar.settings` 槽条目的 shell store 上（`open/close/select/openSection`），插件在 `apply()` 里读 `ctx.slots.entriesOfSlot('sidebar.settings')`，经 `slots.hostFace().storeOf(entry, undefined)`（失败再试 `slots.resolveStore(entry.store, undefined)`）拿到 store 后调 `actions.openSection('agi-exp2048')`，直接打开「设置 → AGI 探索 2048」。拿不到 store/actions 时才退回原提示文案；仍不注册 `settings.notice`。回归：`tests/source-contract/client-logic.mjs` 新增 6 条（两条 store 解析路径、缺槽/缺 actions/抛异常返回 false、齿轮优先调宿主）；无头 Edge 实测点齿轮 `__hostOpened === 'agi-exp2048'`、无 toast、气泡已关。

### 修复设置槽冲突（2026-12-22）

宿主 0.3 的 `settings.notice` 是单槽（`kind: 'single'`，priority 0 已被内置账号通知 `AccountNotices` 占用）；第三方在同优先级注册会抛 `single slot "settings.notice" already has a registration at priority 0`，导致整份插件同步失败。删除本插件的 `settings.notice` 注册和 `SettingsBridge`（不再依赖 `openSettings` 回调）；气泡齿轮改为关闭气泡并提示从宿主左下角入口打开「设置 → AGI 探索 2048」。

### 兼容 DSH 0.3（2026-12-14，对 0.3.0-rc.1 实测）

- 插件版本 **0.3.1**，`package.json` 增加 `engines.dsh: ^0.3.0-rc.1`（0.2 宿主不再安装）。
- DSH 0.3 把 `ctx.tools.view(agent)` 改成 `ctx.tools.visible(agent)`（只回 Map）：toolgate 加了适配层，旧宿主仍走 `view`。
- 0.3 移除了 `ctx.tools.schemas/definitions`：`seam=surface` 先试「从 `ctx.tools.visible(agent)` 投影 schema 重渲染 `tools:sdk`」，**重渲染失败就改为在宿主原文上按条目删块**（`sdkfold.js` 的 `parseSdkEntries` / `filterSdkTools`，不重渲染、天然逐字节保真）；只有宿主连 `visible` 也没有时才退回 `restrict` 并告警。
  为什么不默认退回 restrict：0.3 的 PTC 根注册表按自己的 bindings 渲染声明、不认 `ctx.tools.restrict`——藏了工具但声明还在，系统提示反而更大。
  为什么加「按条目过滤」这条：0.3 的 `renderToolsSdk(schemas, programFormat)` 签名没变，但宿主声明集和 `visible(agent)` 不一致，逐字节复现过不了，于是每次都 fail-open 把 110 条全量发出去（实测：同一次提示词里既有「其余 23 组已藏」又有全量声明，自相矛盾）。按条目过滤后，同一份 187,043 字符的提示词降到 42,965（省 77%，约 58.4k → 13.4k tokens）。
- 可选瘦身（默认关，`agi-toolgate.json` 里 `dropOutputTypes` / `trimDescriptions`）：去掉 `ToolOutputMap`（−50,832 字符，参数表逐字节不变）、把工具注释压到第一句（31–33 条「描述即规格」的工具自动跳过）。
- 工具分组已补齐当前宿主全部工具：`apply_patch`/`run_tests`/`verify_exemption`/`read_image` 入核心，`read_url*` 入网络，`plugin_manager`/`ui_design` 入工具、`test_drive`/`drive_report`/`pwsh7_*` 入运维（12-16 拆），`remotion_*`/`mg_*`/`shotcraft_*` 入音视频，`weknora_*` 入记忆，`cua` 入桌面，内置 `subagent*`/`team_task_*` 入内置代理（12-16 起，不再归 AGI）。`tests/toolgate-groups.mjs` 断言不再出现「未登记来源」分组。
- 预设里的宿主包改名：`@deepseek-ai/dsh-tool-executor-ptc` → `dsh-tool-registry-ptc`，`dsh-tool-office` → `dsh-tool-document`；工具名 `office_*` → `document_*`，toolgate 的分组/别名与 cfgVersion 12 迁移跟着改（老配置自动补 `document_` 前缀）。
- `tests/toolgate-dsh03.mjs` 覆盖 0.3 宿主（没有 `view` / `schemas`）：visible 适配、surface 从 visible 投影 schema 重渲染、两者都没有时才回退 restrict、office 迁移。
- `tests/toolsdk-compress.mjs`（17 项）：压缩与过滤的纯函数断言——`ToolArgsMap` 逐字节不变、保留条目逐字节不变、花括号配平、工具条数不变、「描述即规格」的工具不被压。
- `tests/toolgate-compress.mjs`：压缩接缝的集成测试——开关打开后 `restrict` 调用 0 次、可见工具集合不变、不可压条目保留、两次渲染结果一致。
- **Client 侧 React 19**：0.3 的 `react-dom` 主入口不再导出 `createRoot`（实测 `client.react-dom.js` 里 0 次出现），悬浮球的 React 根改从 `react-dom/client` 取，主入口只留 `createPortal`；取不到就退回主入口旧字段。
- **未验证**：真机重启后两个预设能否正常挂载（本轮只做了模块导入、语法与隔离 host 测试）。

### 会话级账本（2026-12-14，修「系统提示词 474K / 上下文 56%」）

现象：模型目录下几个会话的上下文用量条显示「系统提示词 ~474K」，一问就爆上下文。查日志发现同一会话里堆了 14 份 `system/message`、合计 189 万字符（≈47 万 tokens），相邻两份长度在 10.5 万与 16 万字符之间来回跳。

根因：toolgate 的加载账本（`activated` / `usage` / `dropped` / `turn` / `presetSet` / `presetAll`）挂在按 **agent 对象**登记的 state 上，而同一个会话里除主循环 agent 外还有标题/压缩/视觉路由这类派生 agent——不同对象、同一个 `session.id`。于是同一会话有了两本账，宿主每步装配 `tools:sdk` 时落到哪本就用哪本，声明一大一小交替，宿主每步都判「系统提示变了」，各追加一份。实测 `session-2ad2e7c4` turn 185 的 16 步里交替 11 次。

修法：这六个字段改成按会话共享（`sessionLedgers`，state 上用访问器转过去，所有读写点不变）；轮次计数只由本会话第一个登记的 agent 加（派生 agent 也收 `agent/pre-step`，否则一轮算两轮、冷却提前）；认不出预设名时回同会话已登记的 agent 上问一次。回归测试 `tests/toolgate-session-identity.mjs`（在未修复版本上会 FAIL：76 vs 42 字符）。

**已验证**：隔离 host 测试下两个 agent 的声明逐字节一致；全套测试除 `calibrate-checks.mjs`（它在修复前就退出 2，属独立问题）全过。**未验证**：真机上这几个历史会话的旧 `system/message` 不会消失——它们是已落盘的日志，修复只保证之后不再追加。

**工具声明的成本策略**（2026-12-14 测算，模型：前缀缓存命中按 0.1 倍计价、30 轮会话、每轮新增历史 2k tokens）：中途点亮一组 = 系统提示变化 = **整个前缀（含历史）缓存作废、全价重读**，所以点亮越晚越亏；一个 3000 tokens 的组在第 20 轮点亮比首轮常驻贵约 4 万全价等效 tokens；**中途点亮 4 组以上就比一开始全量常驻还贵**。结论：常用组首轮常驻，罕见组「只调用、不点亮」（surface 下未加载工具仍可直接 `await tools.<名字>()` 执行，只是看不到参数表）。本机 `agi-toolgate.json` 按 17 个历史会话的真实 `usage` 统计，把 `network`（8 个会话用过）、`jobs`（7 个）、`auto:read`（5 个）设为 ptc 常驻，qianyu 常驻 `network`/`auto:read`；渊声仍全组常驻。


### 工具声明瘦身（2026-12-16，修「随便加载一点工具就 44K」）

现象：`agi插件修复` 会话（session-b89b…）上下文 289K/1M，面板显示「系统提示词 ~44.4K / 工具定义 ~1.2K」。解压该会话 turn 38 的 system/message 量出来：全文 56,215 字符，其中 `interface ToolArgsMap` 40,937 + `interface ToolOutputMap` 13,612 = 54,549 字符（97%）都是 PTC 的 `tools:sdk` 声明；当时声明了 62 个工具 = 核心 18 + AGI 探索 32 + 工具 6 + 会话 4 + tool_search/tool_call。不是算错，是声明本身太长。

查明四件事（逐项对齐会话日志）：

1. **保护名单把 20 个本插件 AGI 工具钉成常驻**：`CORE_PROTECT` 与 `agi-toolgate.json.protect` 里有 experience_/dialectic_/jargon_/team_* → `isResident()` 永远 true，按需加载不生效。turn 1 没加载任何组就已经 36 个工具、32,661 字符（其中 AGI 19 个工具 8,437 字符，占 SDK 30.7%），与注释「常驻只放内置核心、插件工具不再常驻」矛盾。已从 `CORE_PROTECT` 删掉；cfgVersion 13 迁移把老配置 protect 里这类名字也清掉。
2. **surface 模式下 tool_search 仍在整组 activate**：提示段自己写着「surface 没有加载这一步、查到名字直接 await tools.<名字>()」，但 execute() 的 query/names/group 三支仍调 `activate(state, gid, true)` → 整组声明进 system prompt 并持久化（decayTurns=0）。这是「随便加载一点就 44k」的放大器。已改成 surface 不 activate、不改声明（restrict 模式保持原样，那边必须先点亮才能执行）。
3. **AGI 探索组吞了 10 个系统工具**：DSH 0.3 自带 `@deepseek-ai/dsh-tool-agent-team`（team_task_create/list/get/update，走 ctx.agentTeams）+ subagent 系列 6 个，被本插件 `team_` / `subagent` 前缀归进 AGI 组。面板「AGI 探索 32 个 / dsh-agi-exp2048」里有 10 个不是本插件；载入 AGI 组多出来的 12 个里 10 个是系统的（另两个是 team_context/team_resume）。它们现独立成「内置代理」组（match 分数高、排在 agi 前），AGI 组只剩本插件 22 个。**重叠也确认了**：DSH 自带 team_task_* 与我们的 team_board_* 是两套任务板，同一份提示词里并存；session_* 4 个与本插件团队绑定，和 DSH 的 session_send_message/session_search 也有概念重叠。退不退一套是产品决定，这次没删任何功能。
4. **工具组把 5 个重运维工具整组带进来**：6 个工具 11,642 字符（占 21.3%）——test_drive 3,772、drive_report 2,801、plugin_manager 2,197、ui_design 1,510、pwsh7_install 954 等。已拆出「运维」组（test_drive / drive_report / pwsh7_*）= 7,935 字符；「工具」组只留 plugin_manager + ui_design = 3,707 字符。

同一份 62 工具提示的实测拆分（字符，Args+Output）：核心 18 = 21,121；门控 2 = 1,386；旧 AGI 32 = 18,862（其中内置 10 = 8,500、本插件 22 = 10,362）；旧工具 6 = 11,642（运维 4 = 7,935）；会话 4 = 1,323；非 SDK 文本 1,881。

修后：迁移清 surface 的 `activated`/`usage` 旧账（旧会话继续挂着 44K 就是它）→ 首轮只剩核心 18 + 门控 2，声明 22,507 字符，整段约 24,388 字符（−57%）；手动加载 AGI 组只多本插件 22 个 ≈10.4K；再加载工具组只多 3.7K；运维组 7.9K 只在点名时出现。回归：`tests/toolgate-cost.mjs`（新）、`tests/toolgate-dsh03.mjs`（cfgVersion 期望 13）；全套测试过（`calibrate-checks.mjs` 需带 id，按惯例没跑）。**未验证**：需 `sync-plugin` + 重启桌面端后才对真实宿主生效。

仍开着但没动的开关：`dropOutputTypes`（本机 false）在这份 62 工具提示里可去掉整个 `ToolOutputMap` 13,612 字符（SDK 的 25%）；`trimDescriptions` 亦可压描述。它们已经是配置项，没替你改。

### 重启后首轮系统提示 185,729 字符：SDK 渲染器冷启动竞态（2026-12-18）

现象：Theta/模型优化会话（`2ad2e7c4…`）12-18 11:38:24 turn 257 step 1 的 system/message 是 **185,729 字符**（声明 151 个工具——30 个剪映 MCP、20 个安卓、18 个音视频、cua/exit_plan_mode/remote 等全都在内）；10 秒后 step 2 掉回 **20,903 字符 / 19 个工具**（核心 17 + tool_search + tool_call）。之后压缩完的完整系统提示是 49,361 字符（约 12.4K tokens），截图 58.8K ↔ 12.4K 的差正是这一步。工具加载设置里确实没加载任何组：`agi-toolgate.json` mtime 还是 12-16 14:04（`cfgVersion 13`、`seam=surface`、`activated` 未动）。

根因（插件底层问题）：`ensureSdkRenderers()` 用 fire-and-forget 动态 `import('@deepseek-ai/dsh-tool-registry-ptc')`，`applySdkSection()` 同步检查 `if (!sdkRenderers) return assembly` —— 宿主 11:34:16 重启，到 11:38:24 没有别的会话装配过提示词（扫了 11:30–11:40 全部会话日志），第一次装配触发 import 时渲染器还是 null，于是原样放行全量 `tools:sdk`；下一步（10s 后）import 完成才恢复过滤。185,729 那条只有 `tools:sdk` 一个 section 变化，`工具按需加载：…其余 19 组` 那段和上一轮逐字相同，说明 state 在、不是 scope 没配上，就是渲染器冷启动没等。

修法：`ensureSdkRenderers()` 改成缓存 `sdkRendererPromise`，`system-prompt/assemble` 钩子里先 `await ensureSdkRenderers()` 再 `applySdkSection()`（`opts.loadSdk` 可注入延迟加载供测试）；同时 TS 的首选「按条目删」不再依赖 renderer，import 慢或失败也照样能过滤。回归：`tests/toolgate-coldstart.mjs`（延迟 25ms 的 loadSdk，第一次装配就必须是过滤后的子集）。**未验证**：需 `sync-plugin` + 重启桌面端后看真机首轮。

**同一症状的第二个入口：热重载后 state 丢失（2026-12-18 14:22 实测）。** 13:55 `sync-plugin`（c19f4c0）后进程没重启（仍是 12:11:46 起），14:22:24 本会话 turn 8 step 1 的 system/message 又变 **185,157 字符 / 152 个工具**，并且 `agiep-toolgate` 也退化成常量提示（没有组表）。原因：DSH 热重载插件后新实例的 `states` 是空的，而老会话不会再发 `agent/created`；`stateForSub` / `stateForScope` 都返回 null → 两个段都按「找不到 state」放全量。修法：装配的 section 回调与 `applySdkSection` 发现 state 缺失时，拿 `context.agent`（或 `scope`）就地 `ensure(agent)` 补装（已加载账本从 `agi-toolgate.json` 恢复）；回归 `tests/toolgate-hotreload.mjs`（不触发 agent/created，section 与 assemble 两条入口都必须补装并过滤）。

### 技能目录重发改为增量（2026-12-18）

现象：审计会话（`2fbadf34…`）里技能/插件在长任务中途被反复添加、删除、改描述；DSH 宿主 `dsh-tool-skill` 每个 `agent/pre-step` 比对 `ctx.skills.snapshot()` 的目录 digest，一变就把整份 `<available_skills>`（8–13k 字符）作为新的 system-reminder user message 再发一遍。初始 10,313 + 13 次更新；我按日志逐条重算 13 条更新正文合计 **129,505** 字符（旧说法 131,842 含的来源没找到；量级一致）。不是读取 `skill` 工具触发，也不是 toolgate 造成的。

改法（`plugin/catalogdelta.js` + toolgate 的 `agent/pre-step` **prepend** 外层钩子）：宿主的目录更新消息（`source.update === true`）返回后，若模型可见面里还留着一份完整目录（含 `<available_skills>`），把它改写成增量消息：新增/修改列出宿主已渲染的行，移除列名字，并附当前全部技能名；`source.entries` 原样不动（宿主还要用它算 digest / `catalogHistory`）。增量不比原文短 20% 以上、目录不完整、刚压缩过没有可见完整目录时一律返回原文，让宿主自己发全量；下一次宿主 pre-step 会按自己的 digest 逻辑继续判断。可以把 `agi-toolgate.json` 的 `skillCatalogDelta` 设为 `false` 关闭（默认 true，无 UI 开关）。

按真实日志重放 13 次更新：12 次可压，129,505 → 28,008 字符（−78.4%）；1 次保持原文。模型拿到的技能信息等价（未变条目沿用上下文里上一份完整目录；新增/修改有完整行；当前名字全列），只是不再重复 10k 的目录正文。回归：`tests/skill-catalog-delta.mjs`；`tests/toolgate-hook.mjs` 的 pre-step 模拟改成走完整 waterfall（原来只调 `step[0]`，加了外层钩子后会漏算轮次）。

**真机验证（2026-12-18 15:08，进程 15:06:29 重启后载入 5cf8464）：** 新建临时技能 `~/.agents/skills/delta-probe-1218/SKILL.md` → 下一步的 `skill-catalog` 消息 seq 3150 是增量（540 字符、19 条、不含 `<available_skills>`，`source.entries` 仍 19 条）；对照同目录 18 条时宿主全量是 5,239 字符。再用 `recycle.mjs` 回收临时技能 → seq 3172 是删除增量（514 字符、18 条）；之后连续多步 `skill-catalog` 消息数稳定在 6 条、无重复全量重发（digest 没被我们的文本改写破坏）。临时技能已回收（`~/.dsh/recycle-bin/delta-probe-skill-test-20261218-150853`），profile hash 与工作区一致。

**压缩后的回退（2026-12-18 15:10 实测）：** `compact`（seq 3211）把 10–3204 共 662 条 shadow 掉（含 seq 2150 的完整目录和 seq 3150/3172 两条增量；`shadowedRange` 实查）；压缩后 turn 11 step 1 的 `skill-catalog` 是宿主全量（seq 3225，5,239 字符、18 条、含 `<available_skills>`，未被 shadow）。此时模型可见面里没有完整目录，钩子按设计原样保留宿主全量、没有硬压成增量。随后再加临时技能 `delta-probe-1218b` → seq 3376 是增量（546 字符、19 条）；回收 → seq 3395 是删除增量（515 字符、18 条）：一次全量刷新后又恢复增量。临时技能已回收（`~/.dsh/recycle-bin/delta-probe-skill-test-b-20261218-151224`），工作区 clean。

### 两档预设与 0.3.0-rc.4 内置预设对齐（2026-12-18）

用户问「模式里重复的部分有没有跟上新版本」——把 `plugin/presets/{yuansheng,qianyu}.patch.yml` 与安装包 `dsh-web-app/presets/{ptc,chat}.patch.yml` 按插件行逐项比对（对比脚本见 `tests/preset-alignment.mjs`）。结论：**有一部分旧继承的配置落后了，已同步**；其余是当初有意保留的差异。

**已同步（新版本真的变了）**：

| 项 | 旧值（我们） | 0.3.0-rc.4 内置 | 说明 |
|---|---|---|---|
| `skill-filesystem` | 无 `config` | 挂 `customSkillDirs` → `@deepseek-ai/dsh-agent-preset/skills` | 不带它就没有宿主自带的 `dsh-doc` 等技能；两档都补了 |
| `tool-fs` | `applyPatch: false` | 不写，默认取 `edit`（=开） | 新版内置默认带 `apply_patch`；我们旧配置显式关掉了，两档都删掉该行 |
| `agent-instructions.maxBytes` | 32768 | 65536 | 渊声同步 65536（每条指令链预算） |
| `tool-plugin-manager` / `tool-plugin-market` | 早先整行删掉（旧版是 `disabled: true`） | 前者 `disabled: !!js "!ctx.get('profileContext')"`，后者 `disabled: true` | 渊声补回两行；有 profile 上下文时 `plugin_manager` 可用，市场工具默认关 |
| `optional-working-directory-context` / `latest-reminder` | 浅语没有 | 内置 `chat` 新增（cwd 上下文 required:false；日期/平台/语言提醒） | 浅语补上两行 |

**确认过没变、保持原样**：`plan-mode` 的英文 section 与旧版逐字相同（我们的中文精简版是有意改写，不是漏同步）。`delegation` 的 `modelSelection/modelDiscovery/workflow-ptc/tool-workflow` 上游也没变（我们仍按 035a9c1 的意图关掉模型选择、删掉两条 disabled 行）。

**有意保留的差异**（不算漏更新）：

- `persona`：两档都是自定义人设（上游是通用占位）。
- 渊声：保留 `tool-cordis`（上游 ptc/standard 不用它，但 cordis 预设仍用；我们的创造能力靠它）；`time-context.refreshIntervalMs: 3600000`（为缓存稳，上游默认 10 分钟）；`delegation` 关掉模型选择（团队里子代理本就被禁，减少工具声明）；`planning` 中文精简版。
- 浅语：保留 PTC 单入口 `tool-registry-ptc`（上游 `chat` 改成了 `tool-registry-native` + 只放行 web_search/web_fetch）；工具面保留 fs/web/skill 的轻量组合；`compaction` 额外开 `tool-result-pruner`。

**校验**：`node tools/check-preset.mjs plugin/presets/yuansheng.patch.yml` → `OK 声明 32 个插件，全部已挂载`；浅语 → `OK 声明 14 个插件，全部已挂载`。新增 `tests/preset-alignment.mjs`（直接读取本机 app.asar 的内置 ptc/chat 与我们的预设比对；若以后内置又加/改共享行，该测试会 FAIL 提示）。全套 36 个测试通过。

**边界**：比对的是本机安装的 DSH 0.3.0-rc.4（`app.asar` 内 `dsh-web-app`）。`dsh-sdk-preset` 的四个内置与 web-app 内容一致（只差生成注释）。没有改 profile patch；用户若在 Web 编辑器里单独改过某个 preset 的插件行，会按 id 覆盖我们的定义，需要以 profile 为准。
### 负责人不爱派活 / 不主动建目标（2026-12-18）

用户反馈：团队负责人老要人催才调队友分工，也不主动 `create_goal`。查了代码与真实团队数据（两队都是 `selfLead:true`，负责人就是当前对话 `2ad2e7c4`，可直接对话），根因不是工具坏了：

- 建队时只投一次 `leadBrief`（`sc.prompt` 排队），聊久了会被压缩/忽略；而且旧 `leadBrief` 压根没提 goal / create_goal。
- 负责人每一步看不到「哪个成员空闲、谁手上还有几条」，自然想不到派给谁。
- 当前两队 `leadGuard` 未设置（面板显示「负责人隔离 关」），负责人能直接用 write/edit/pwsh 自己做完，更缺少派活的约束。

**修法**：

1. `router.js` 新增 `leadProtocolFor(sessionId)`：只对「当前会话是某队负责人且队里有非负责人成员」返回一段常驻协议；带实时成员负载（`空闲，可派活` / `手上有 N 条未完成` / `已暂停`）与看板计数（待办/进行中/待审议/未完成）。
2. `index.js` 在 `ctx.systemPrompt.section` 注册 `agiep-2048:team-lead`（order 880）：每步都把这段协议放进系统提示，聊多长都在；成员/队外会话返回空串，不占上下文。
3. 协议要求：先 `get_goal`；没目标（或上一条已 complete）立刻 `create_goal`（用户没明说也要建）；已有 active 用 `update_goal(edit)`；paused/blocked 别硬建。随后立刻拆解并 `team_assign`，首轮至少派一条，不许只回计划/先自己动手；每轮先 `team_list`/`team_board_list` 看谁空闲、谁交活，再验收补派。
4. `leadBrief` 同步加「铁律 · 先做这两件事，不要等用户提醒」；`selfLead` 的负责人可直接 `create_goal`。**独立负责人会话**（建队时 `lead:true` 开的）没有直接人类回合，宿主 `requireDirectHuman` 会拒绝 `create_goal`——协议会明确让它请用户在主对话建目标，不反复撞权限。

**实测**：新增 `tests/team-lead-protocol.mjs` 14 条；用真实 `agi-teams.json` 只读调用 `leadProtocolFor('session-2ad2e7c4…')` 返回 cpm教师组协议：成员「教师」手上有 1 条未完成，看板 待办 3 · 进行中 0 · 待审议 1 · 未完成 4，并含 get_goal/create_goal/team_assign 要求。全套 35 个测试通过。已 sync，**需重启桌面端生效**。

**要硬约束**：在团队面板顶栏把「负责人隔离」打开（现有两队默认是关）——之后负责人的 write/edit/pwsh/job_kill 等动手类工具在 harness 边界直接被拒，只剩派活/审议/读/建目标；`run_code` 不在拦截名单里（PTC 下所有工具走 run_code）。不打开时仍只是提示词约束。
### 审计、修复与极限压缩实验（2026-12-22）

**起因**：用户要求「检查插件的 bug 和问题，以第一次接触这个插件的角度严苛刨析，并进行极限优化测试，在代码压缩到只用 10%~20% 极限的情况下还能保住功能完好」。

**这次修掉的 bug（都已验证）**：
- `embeddingProvider` 的 schema 默认是 `api`、`secretsPath` 默认 `E:/Agi/.zilliz/secrets.json`、`defaultCwd` 默认 `E:\Agi`，运行时 DEFAULTS 还把 `builtinDir` 写死成 `D:/codex/tools/embed/models` —— 换个用户/机器首装就要改路径、还会因缺 key 报错；仓库自带的 `cordis.patch.yml` 也带着 `E:/Agi` 凭据路径。改为：默认 `vectorMode=local` + `embeddingProvider=none`（真正的零配置）、`builtinDir/secretsPath/defaultCwd` 默认空（分别落 `$DSH_HOME/embed`、`$DSH_HOME/agi-explore/secrets.json`、当前用户主目录），`cordis.patch.yml` 去掉机器路径；本机 profile 里显式写的配置不受影响。回归：`tests/first-contact.mjs`。
- `teamSay` 投递给成员时用裸 `sidOf(m)`，而宿主 `sessionController.prompt` 要 `session-` 前缀（`refOf`）；`session_send` 同样把去掉前缀的 id 裸传。已在两条路径补前缀，`tests/team-chat.mjs` 的假 sc 期望同步改成带前缀（之前测试用裸 id 所以永远绿，掩盖了真宿主差异）。
- `inflight` 配额只增不减、且 createTeam 存带前缀 id 而其他路径存裸 id：停成员/收工/删队都不减，正常用到 8 个会话后建队/派会话永久被拒。现在统一按裸 id 记，`stopMember` 取消成功、`deleteTeam` 都会释放；`session_status` 读 turn/end 的释放才有意义（key 对上了）。
- 本地模式编辑记忆只改正文不重算向量（云端分支算了），且云端编辑用 prompt_name `document`、写入用 `docs`，同一文本两套向量。现在本地改正文会用 `docs` 重算并写回，只改标签不无谓重算；回归：`tests/backend-fixes.mjs`。
- 本地经验库 `store.js save()` 直接覆盖写 → 崩溃可能留半截 JSON，读回坏文件按空库继续后下一次写会把整库覆盖；改成 tmp + rename 原子写。
- 自带模型下载边下边写目标文件，失败留半截 >1KB 的 onnx，下次重试当已完成跳过；改成先写 `.part`，校验 content-length 后 rename，残缺删 `.part`。
- 召回缓存 key 不含可见范围（`allowedScopes`）：同 sid 同查询在成员/归属变化后 10 分钟内仍命中旧可见集；已把 scope 指纹拼进 key。`recallRecent` / `MEM_STAT_CACHE` 加 200 条上限（慢泄漏止血；`agi-memory-mode.json` 的 sessions 仍只增不裁，见「剩余已知问题」）。
- 探针超时只停等待没取消子会话；现在 `harnessProbe`/`harnessPropose` 超时或中止都会 cancel 会话（此前 mock 测试没覆盖超时分支）。
- `deleteTeam` 的探针会话回收和 `recycleProbeSessions` 用 `os.homedir()/.dsh` 而不是 `dshHome()`，`DSH_HOME` 覆盖时搬错/搬空；已统一走 `dshHome()`，`tests/first-contact.mjs` 验证。
- 删死代码：`client.js` 里 5 个已无引用的函数（旧 `AgiepSettingsForm`、旧 `TeamEntry`、`tagsOfLocal`、`nameOfModel`、`StatusDot`）与相关常量/过期注释共 **约 330 行**（client 约 6%）；顺手更新 4 条因死代码消失而失真的 `tests/client-logic.mjs` 断言（它们原来在数死代码里的字符串，例如期待 `notifyTeamsChanged()` 出现 ≥4 次）。

修复后全套 **40** 个测试文件（`tests/*.mjs`，不含 `calibrate-checks.mjs`）逐条通过（本轮新增 `tests/first-contact.mjs` 7 条、`tests/backend-fixes.mjs` 8 条，`tools/boot-check.mjs` 也纳入这两份）；`panel-lint`、`import-check`、`selfcheck` 通过；已 sync。

**极限压缩实验（实测，不是估计）**：
- 现状（清理死代码后）：plugin 的 JS 源码 19 个文件，UTF-8 字符 **816,751**（工作区 CRLF 字节约 956KB）。用 Babel 只去空白/注释：**682,502（83.6%）**。
- 用 terser 5（`compress passes:2, mangle, module:true`，仅装入 scratch，不是插件依赖）：**466,101 字符 = 57.1%**；再 gzip = **167,926 字节 = 原始字符的 20.6%**；再 brotli = **138,981 字节 = 17.0%**。原样 gzip 36.5%、brotli 29.0%。（清理死代码前为 832,593 字符 / terser 55.9% / gzip-min 20.1% / brotli-min 16.7%。）
- 结论：**10%~20% 只有「压缩传输/归档体积」能做到（brotli 17.0%、gzip-min 20.6% 边缘），可执行源码压缩后仍是 57.1%**；要源码再降到 10%~20% 只能砍掉 60%+ 的现有功能/UI/测试，做不到「功能完好」，所以没有把压缩产物替换进仓库。
- 极小化产物功能测试：把 terser 产物套进 scratch 副本、复制测试并把硬编码路径指过去跑全套 38 个测试文件 → **29 通过 / 9 失败**。9 个失败全是「源码字符串/正则断言」（例如 client-logic 找 `evsAsc` 字面量、guard-scope 找 `const HANDS_ON = new Set([`、http-routes-smoke 正则解析 `PAGE_EDITABLE` 字面量、memory-ui/recall-cache-key/settings-*/toolgate-compress/toolgate-groups 读源码判模式）；行为测试（memory-retrieval、memory-scope、memory-team-scope、team-harness、team-views、recall-quality 等）全部通过。这暴露的是测试脆弱性，不是极小化行为回归；但**极小化后的前端未在真实 GUI / 真实宿主验证**，只做了 Node 侧 mock 测试。
- 顺带量化：死函数/死变量删除能省的不是 80% 而是个位数百分比；后端可删的重构候选（toolgate 7 段迁移 115 行、Config/DEFAULTS/PAGE_EDITABLE 三份真相 ~150 行、旧 HTTP 重复入口 ~70 行等）估计 550–700 行，仍需谨慎重构；本轮只删了完全无引用的前端函数和过期注释。

**以首次接触视角的严苛问题（未全修，按严重度）**：
1. 文档首屏无法上手：`plugin/README.md` 约 450 行/70KB，先是一屏 2026-12 的修复史，安装命令是作者路径（已改通用写法），没有「先跑这三步」的 Quickstart、模块地图、卸载/重置数据指引。设置页叫「AGI 探索 2048」、插件包叫 `dsh-agi-exp2048`，和「团队」这个主功能对不上。
2. 入口与默认视图反直觉：首装是两个入口（顶部「团队」tab + 右上角带眼睛的悬浮球，后者默认打开「记忆」页而不是团队），且默认开启气泡/团队 tab；不读 README 不知道眼睛/气泡是什么、数据落在哪些 `$DSH_HOME` 文件。
3. 配置与实现耦合太重：47 项配置、3 份重复定义（Config/DEFAULTS/PAGE_EDITABLE）、toolgate 的 7 段 cfgVersion 迁移（115 行，当前 v13 下全是历史分支）、新旧 HTTP 双入口、诊断探针入口默认常驻注册 —— 新维护者改一个默认值要在 3 处确认，也容易像这次一样漂移。
4. 测试大量断言源码字符串而非行为：这次删死代码就推翻 4 条 client-logic 断言、极小化让 9/38 测试失败，但行为测试全绿；fixture 用裸 sessionId 还掩盖了真宿主前缀 bug。单测的「全绿」对可维护性/真机兼容性给的信心过高。
5. 运行时隐性上限/泄漏：`agi-memory-mode.json` 的 sessions 只增不裁；`readAllowlistFile/writeAllowlistFile` 固定 `.tmp` 名并发写可能互覆盖；deleteTeam 对每个 probeId 重复扫 sessions 目录；这些在本轮未改（低概率/需单独设计）。另：`team_harness_refine` 仍只有 mock 验证、无真机模型探针验证（按用户要求不跑以省成本）。

### 团队作战手册：Harness² 式自进化（2026-12-22）

**起因**：用户反馈「插件能力还不够强，去参考他人的插件进行强化，比如最近出的 harness 平方」。调研了当前公开的两个 DSH 移植：[Asiu-x/dsh-harness2](https://github.com/Asiu-x/dsh-harness2) 与 [Bear0117/dsh-plugin-recursive-harness](https://github.com/Bear0117/dsh-plugin-recursive-harness)，以及方法来源 [Harness²: Recursive Agent Harnessing for an Open World（arXiv:2610.14224）](https://arxiv.org/abs/2610.14224)。这里按方法独立实现了一个**团队级**精简版（没有引入对方依赖、没有拷贝代码）。

**做了什么**：

- 新增 [harness.js](harness.js)（纯逻辑/存储：版本快照、追加式候选校验、提案 JSON 解析、探针排序与“严格优于基线才采用”的规则、经验条目与提示词生成）与 [tests/team-harness.mjs](tests/team-harness.mjs)。数据落在 `<dataDir>/harness.json`（每队一份：current/history/library/runs），不动向量库与外部依赖。
- 三个团队工具（`team_` 前缀，自动归 toolgate 的 AGI 组；只在团队模式/团队成员会话里出现）：
  - `team_harness_status`：任何成员可看当前版本、四个组件（`system` 角色与流程 / `guardrails` 常驻护栏 / `toolGuidance` 工具指引 / `memory` 已验证的领域事实）、经验（cue→lesson、置信度、证据）、历史版本、最近一次运行。多团队必须给 `teamId`。
  - `team_harness_edit`（仅负责人）：`set` 改组件全文（旧版本先存快照，生成新版本；空串=清空；单组件 ≤6000 字、总计 ≤12000 字）；`rollback` 回滚到历史版本（生成新版本号，不抹历史）；`forget` 把一条经验标为撤回（不再注入提示，存档仍保留）。
  - `team_harness_refine`（仅负责人）：一轮 **Propose→Probe→Compose→Reflect**。`task` 是代表任务；`check` 可选（在探针副本里跑的客观验收命令，退出码 0=通过，超时 120s）；没给 `check` 就看是否交付、工具错误数、步数。先跑基线探针（当前手册在隔离工作区副本里真跑一次）；提案会话（浅语，只看基线摘要/当前手册/最近经验，产出 INV/DOM 两个候选 JSON：INV 可追加到 `system/guardrails/toolGuidance`，DOM 只能追加到 `memory`，只追加不改写已有内容）；每个候选在同一任务的独立副本里真跑；**有 check 时只有通过 check 且交付的候选才有资格**，无 check 时要求交付且工具错误严格少于基线（步数只作候选间并列时的排序）；两个单候选都赢时再跑一次合并候选（两个都追加），合并严格不差于最佳单候选才采用合并。赢家写入新版本并把经验（cue/lesson/置信度/证据：runId、任务、基线与赢家的分数差）存进团队经验库；没有赢家就保持原版本并记下原因。探针会话用配置的 `defaultPreset`（默认渊声），提案用浅语；每次探针（含提案）超时默认 240s、可设 30–600s。
- 常驻提示新增 `agiep-2048:team-harness`（order 865，[index.js](index.js)）：只对属于该队的会话、且手册或经验非空时注入当前版本四个组件 + 最近 3 条 active 经验（按时间倒序），并告知负责人可用 `team_harness_refine/status/edit`；对别的队/普通会话返回空串。改了手册后，团队成员的下一个模型步就能看到（包括刚跑完 `refine` 的负责人）。
- 探针隔离与清理：每个探针一个 `os.tmpdir()/agiep-harness-*` 下的工作区副本；复制时跳过 `.git / node_modules / .venv / venv / __pycache__ / .pytest_cache / .mypy_cache / .cache / .next / .nuxt / dist / build / target / .dsh`，上限 **60MB / 5000 文件**（超限直接报错，不会静默截断）；原件工作区不被改写（测试断言候选写入的 fixed.flag 没出现在原件）；探针/提案会话日志跑完搬进 `$DSH_HOME/recycle-bin/harness-probes-*`，临时工作区删除。探针没有硬 OS 沙箱，子会话仍继承当前 profile 的工具与权限——和 DSH 里的普通会话同等权限，敏感仓库先审权限或换小 `cwd`。
- 与 Harness² 原方法的差异（如实列出，别把没做的说成做了）：只实现 `k=1` 顺序单步（没有 k>1 与 parallel 模式）；没有匿名 LLM selector 比较交付物，采用规则改成客观 check/行为指标（更保守，也避免再多一次裁判调用）；Composer 不是独立模型，而是“合并两个已胜出的单候选并再探针验证”；提案会话不是看完整轨迹而是看基线摘要（最终输出节选、工具错误/步数/耗时/check、改动文件）；不执行候选中间件/技能/脚本（我们的手册只有四个文本组件）；没有模型权重/commit 级评测。超时或没交付的探针不采用。

**验证**：`node tests/team-harness.mjs` → **63 条通过**（纯逻辑 18 条 + 工具权限/状态/版本/回滚/撤回/提示注入 + 3 个探针场景：带 check 的单候选采用、无候选严格更优时保持、两候选都赢→合并采用；用 mock `sessionController` 写真实 zstd 日志文件，走真实 `logPathFor/decodeLog` 与工作区复制/清理；不是真实模型探针）。全套 40 个测试文件（`tests/*.mjs`，不含 `calibrate-checks.mjs`）逐条通过；`boot-check`（现已含 `tests/team-harness.mjs`）、`panel-lint`、`import-check` 通过；已 sync（37 个文件）。**未做真机模型探针验证**（真跑一次 refine 会花多次模型调用/数分钟），桌面端重启后生效；第一次用建议在小任务/小目录上跑，并先配好 `check`。

### 记忆可由模型自己整理 + 新团队继承旧队记忆（2026-12-21）

**用户反馈**：负责人交接时报告「当前工具只有 experience_search/recall/learn，没有删除或编辑记忆的接口；新团队不会自动继承旧 team-5a3f4bd6 的团队记忆；公共层旧条目仍在，需在经验库面板清理」→ 用户说「记忆机制不太行」。

**改法**：

- 新增工具 `experience_manage`（`action: list | edit | delete`）：模型能列当前会话可见条目（公共 + 所属团队 + 继承来的旧队）、按 id 改正文/标签/归属（`global` / `team`，多团队要 `teamId`）、删条目。**公共条目不因来源受保护**：模型对话写进公共的旧记忆（含团队写进公共的、别的队写进公共的），过时/重复/无用可直接删，错放公共可改归属挪回团队；普通对话也能删公共条目。只不允许动看不到的别的队私有记忆；不能挪进自己不在的队；继承来的旧队条目可保持原归属编辑/删除/挪公共，但不能写进旧队。与面板 HTTP `/mem` 的编辑/删除共用 `memApplyEdit` / `memApplyDelete`（清 `MEM_STAT_CACHE`、`CAT_CACHE`、`recallCache`）；`/mem?op=del` 补上可见性校验（面板删除请求带 sid/teamId）。
- 新团队自动继承发起会话当前所在团队（含其继承来源）的团队记忆：`createTeam` 在团队存档写 `memoryFrom: [旧 teamId…]`；`scopeCtx` 把 `teamIds`（自己的队，可写/可改归属）和 `readTeamIds`（读范围 = 自己 + memoryFrom）分开。继承只用于读；新写入仍归本队；旧队删掉后继承仍生效；显式 `memoryFrom: []` 不继承、`memoryFrom: [别的队]` 可指定。面板建队表单提示自动继承；`/mem` 返回的 `teams[]` 带 `inherited` 标出继承队（面板归属选项显示「继承来的」）；`teamView` 也吐 `memoryFrom`。
- 常驻提示、工具说明与 `experience_learn` 说明：多团队会话的项目/本队结论要显式 `scope:"team"` + `teamId`，别因为默认公共就把项目细节留在公共；用 `experience_manage` 清理过期/重复/无用条目（**公共旧条目也能直接删**）、把值得跨队复用的挪进公共。

**验证**：`tests/memory-team-scope.mjs` 从 48 条增到 92 条（manage 的 list/edit/delete/越权/多团队/缓存失效 + 公共旧条目可删/可跨会话删 + 新队继承、新写归本队、旧队删除后仍可读、显式 memoryFrom、面板 inherited 标记）；全套 37 个测试文件通过。已 sync，**需重启桌面端生效**（重启前负责人进程还没有 `experience_manage`，也没有新的提示）。

### 记忆改为「公共 / 团队」两类 + 修本轮回归（2026-12-18 晚）

**用户反馈**：截图里记忆面板「已加载 42」「当前可见 145」，选「团队」为空。用户明确：**非团队记忆一般放公共，不按对话区分（去除对话区分）**；也不是什么都进记忆，主要为了以后项目运行更快、加深对用户需求的理解，**不记隐私内容**。

**两个直接 bug**：

1. **memstat 缓存串会话**：`MEM_STAT_CACHE` 原来是单个对象，不按 sid 分键；一个无 sid 请求把全库 145 条缓存 60 秒后，带 sid 的面板也读到旧数字；无 sid 时 `count` 还是全库数，和列表只回公共条数对不上。改为 `Map` 按 sid 分键；无 sid 返回公共可见数，与 `/mem?op=list` 同一口径；编辑/删除/改归属/写入（`upsert`）都清缓存。
2. **浮窗拿不到 sessionId**：`window.__agiepSid` 原来只在 TeamPanel 挂载时写；气泡默认直接打开记忆页，TeamPanel 没挂 → sid 为空 → 列表只回 42 条公共、团队筛不出来。新增 `SessionReporter` 注册在 `conversation.input.dock`（session 作用域，宿主注入 `sessionId`）常驻发布 sid；浮窗再加 1.5 秒轮询兜底，TeamPanel 仍会发布。

**归属模型（只有两种）**：

- `scope.js`：只有 `global`（公共）和 `team:<id>`（团队）。`scopesFor` 不再把 sid 加进可见范围 = 公共 + 所属团队（多个队都算）；旧 `session:<sid>` 数据/参数读取兼容为公共。`scopeFromArg` 不传 scope：单团队 → 本团队；普通对话/多团队 → 公共；显式 `team` 多团队仍必须带 `teamId`，不在团队写 team 直接拒。面板 `targetScope` 同样不再接受 session 目标，旧值归公共。
- 工具/提示：`experience_learn` 的 enum 去掉 session；描述、`teamMemoryFor`、`memoryScopeFor` 都写明：只记能加快以后项目的方法/工具坑/项目事实，以及用户偏好、需求与雷区；**不记密码/密钥/私人联系方式等隐私，不记临时进度、猜测、流水账**。公共只收值得跨项目/跨团队复用的；只在某个队内成立的结论留本团队。
- 面板：每条显示公共/团队；点「改」只可在公共/团队之间切换；归属筛选只有全部/公共/团队（当前对话不在团队时不显示「团队」项）；计数改成「已加载 X / 可见 Y」，与状态条数同一口径；顶部团队区块列出所属的所有队（负责人多队不再只显示第一个）。团队页右栏「记忆」标签把正在看的队作为 `teamId` 传给 `/mem` 与 `/memstat`，看哪个队就显示/维护哪个队的记忆（不跟当前对话所属走）；浮窗记忆页不带 `teamId`，只显示公共 + 当前对话所属团队。

**数据归并（已执行，可回退）**：

- 88 条 session 归属里 84 条并入公共；删 4 条：
  - `1796283220081001`（`[probe] probe`，垃圾测试条目）；
  - `1797020347639007`、`1797246599020002`（team board bug 重复条目；要点合并进 `1797021144029008`）；
  - `1797001268708010`（theta 版本重复条目；「版本别凭记忆/摘要写，用 python -c 打印确认」合并进 `1797001145366008`）。
- 上一轮迁去团队的 5 条通用经验移回公共：`80,81,1796807864840001,1796891277458011,1796960954330004`；「浅语」id 6 随 session 归入公共。团队只保留 `team-5a3f4bd6` 的 10 条。
- **当前真实云端只读核对**：总 **141** = 公共 **131** + 团队 **10** + 会话 **0**；负责人 `2ad2e7c4…` 与推进组成员 `d0df87ef…` 可见 **141**；普通对话 / 不带 sid 可见 **131**；`memstat` 无 sid=131、带 sid=141，与列表一致。`scopes.json` 只剩 10 个 team 键。
- 备份：`~/.dsh/recycle-bin/memory-public-fold-20261218105214/`（`scopes.before.json`、`all-entries.before.json`、`plan.json`、`final-verified.json`）。

**回归**：`tests/memory-scope.mjs` 27 条、`tests/memory-team-scope.mjs` 48 条（含团队页只看不绑的 `teamId` 列表/状态/维护）、`tests/client-logic.mjs` 138 条；全套测试与部署核验见本轮收尾。

### 团队页头部串队 + 公共记忆只收值得的（2026-12-18）

> 注：当晚用户进一步明确「非团队记忆放公共、去除对话区分」；本节里的 session 归属部分已被上一节取代，保留作变更记录。

**用户报**：① 团队页左上角显示「cpm 教师组 2 人」，但当前选中的是 cpm 推进组；② 只有值得进入公共记忆的才引入公共记忆。

**① 头部串队（根因：`teams[0]` 当成了当前查看的队）**：`TeamFloat` 里 `const team = teams[0]` 同时给球状态和浮窗头部用，所以头部永远显示第一个队（教师组）。现在：

- 球状态按本会话所属团队算，只有不属于任何团队时才退回第一个队；头部另用 `shown` 状态。
- `TeamPanel` 每次切换查看对象都回调 `onTeamView`（team / list / none）；头部标题、人数、在跑数、颜色跟正在看的队走；「全部团队」页显示「全部团队 · N 个团队」。
- 记忆页顶部团队区块改用本会话所属团队；未归属时明说「当前对话未归属团队 · 本机 N 个团队」，不再显示第一个队。
- `tests/client-logic.mjs` 新增 3 条静态回归（回调接线、头部跟 viewTeam、记忆区块用 memTeam）。

**② 公共只收值得的**：

- 文案统一叫「公共」（之前工具返回/筛选叫「全局」，和「公共记忆」对不上）。
- `experience_learn` 工具说明 + 系统提示（团队版 `teamMemoryFor` / 普通会话版 `memoryScopeFor`）都写明公共准入：只收跨队、跨会话都成立且验证过的通用方法 / 工具坑 / 判断准则；项目私事、临时进度、待确认猜测、只对某项目有用的留团队或本会话，拿不准就不放公共。普通会话也常驻这条。
- 记忆面板每条都显示归属（公共 / 团队 / 本会话）；点「改」可把归属改成公共 / 团队 / 本会话，选项只列当前会话归属得到的范围。`/mem?op=scope` 与 `op=edit` 支持改归属；后端校验：只能改当前会话看得见的条目，不能挪进自己不在的队或别人的会话。删除条目时同时清 `CAT_CACHE`（否则 60 秒内 `totalAll` 还是旧数）。
- **历史 57 条公共条目逐条审**（由只读子代理先给出 57 条去留建议，主代理复核后执行）：
  - 删 9 条重复/近重复：`2,5,10,30,40,50,60,61,91`（保留更完整的一条，例如保留 20 不保留 2，保留 90 不保留 61）。
  - 5 条绑项目 / 环境 / 团队工作方式的移到 `team:team-5a3f4bd6`：`80,81,1796807864840001,1796891277458011,1796960954330004`。
  - 1 条人设「浅语是聊天档…」移到 `session:2ad2e7c4…`。
  - 保留 42 条通用经验在公共。
  - 备份：`~/.dsh/recycle-bin/memory-public-curate-20261218103325/`（`scopes.before.json`、`all-visible-lead.before.json`、`plan.json`、`after.json`、`final-verified.json`；其中 `after.json` 的 `totalAll` 是删完当场的旧缓存值 154，以 `final-verified.json` 的 145 为准）。`plan.json` 记录每条的动作；删除的 9 条正文在 `all-visible-lead.before.json`。
- **审计后真实云端只读核对**：总 145 条 = 公共 42 + 团队 15 + 会话 88（负责人会话 56 + 其它 6 个会话 32）。负责人 `2ad2e7c4…` 可见 113（公共 42 + 团队 15 + 本会话 56）；推进组成员 `d0df87ef…` 可见 57（公共 42 + 团队 15）；不带来源只回 42；`totalAll=145`。

**回归**：`tests/memory-team-scope.mjs` 35 条（新增 scope 编辑 / 越权 / 选项 / 列表标签）、`tests/memory-scope.mjs` 25 条、`tests/client-logic.mjs` 135 条全过；详见本轮收尾记录。


### 团队记忆与公共记忆分开（2026-12-18）

用户报：团队记忆没做区分，全都写进了公共记忆；之前的模型对话记忆也全在公共。

**根因**：

1. `experience_learn` 不传 `scope` 时，`scopeFromArg()` 一律返回 `global`；工具描述也写着「global=默认」——团队成员不传就写公共库。
2. 写入去重不看归属：本地比全库余弦、云端只取 top1，跨队/跨会话相似文本会把别人的条目当「已存在」刷新，新教训反而不落盘。
3. `scopeCtx()` 用 `teamMemberBySession()` 只取第一个队：负责人 `2ad2e7c4` 同时在两个队时看不到第二个队的记忆；`search()` 又先取 top32、后按归属过滤，团队条目很可能被其他归属挤掉。
4. 旧数据：154 条里 149 条 global（`scopes.json` 只有 5 条 team），先前写入没带 scope 的都在公共。

**改法**：

- `scope.js`：不传 scope 时，单团队成员默认 `team:<id>`；普通对话/多团队会话默认 `session:<sid>`；拿不到会话才 `global`。只有显式 `scope:"global"` 才写公共。`scopesFor` 支持多团队。
- `experience_learn`：新增可选 `teamId`；多团队会话传 `scope:"team"` 必须同时给 `teamId`，否则拒（不猜队）；`teamId` 不是自己所在队也拒。工具描述同步改成「默认不再写公共」。返回值 `defaulted:true` 标出未显式传 scope 的写入。
- `scopeCtx`：把会话所属的全部团队（成员或 origin）都算进可见范围；`experience_search`/`experience_recall` 把 allowed/map 传进 `search()`，本地在 rank 前过滤，云端先取 200 再过滤、后打分；去重只在同归属内比较（本地按 scope map 跳过异归属；云端取 20 条候选里找同归属第一条）。
- 系统提示新增 `agiep-2048:team-memory`（order 870，所有团队成员）：写经验默认本团队/本会话，除非用户明确要公开否则别传 `scope:"global"`；多团队要写团队记忆必须带 `teamId`。
- 记忆面板底部说明改成「记忆按归属隔离：当前可见 N 条 = 全局 + 你所在的团队（多个队都算）+ 本会话」。

**历史数据迁移（2026-12-18，已执行，可回退）**：

- 扫描 152 个会话日志（解压 `session.v4.jsonl.zstd`）里的 `tool/ptc-dispatch` 写入事件，按写入时的会话与会话所属团队回填 `scopes.json`：
  - 97 条当前条目能对上来源；其中原有 5 条 team 保留，另迁移 92 条：
    - `team:team-5a3f4bd6` +5（成员 `d0df87ef` 4 条、`5f205531` 1 条，均为单团队成员、写入晚于建队）
    - `session:2ad2e7c4-c5e7-4119-bca7-4730261fa9da` +55（该会话同时在两个队，无法判定写哪个队，按本会话处理；其中有个人训练/调研笔记，也有团队阶段笔记）
    - 其它 6 个非团队会话共 +32，归各自 `session:<完整 uuid>`
  - 57 条最早的种子/公共经验（id 1..、无会话写入记录）当时保持 global，没瞎归；随后按「只有值得进公共的才留公共」复核，见上一节（2026-12-18 晚）。
- 备份在 `~/.dsh/recycle-bin/memory-scope-migrate-20261218101749/`（scopes.json + plan.json）与 `memory-scope-fix-session-20261218101826/`（修正短会话 id 为完整 UUID 前的快照）。

**实测（只读云端数据）**：迁移后负责人会话 `2ad2e7c4…` 可见 122 条（global 57 + team 10 + 本会话 55）；推进组成员 `d0df87ef…` 可见 67 条（global 57 + team 10）；不带来路请求只回 global 57；totalAll 仍 154。

**回归**：新增 `tests/memory-team-scope.mjs` 21 条（默认归属、显式 global、多团队 teamId 校验、读写隔离、多队可见、跨队去重不互吞、系统提示段）；`tests/memory-scope.mjs` 更新默认断言；全套 37 个测试通过。

**未验证**：桌面端仍未重启（新默认/新提示未真机生效）；旧 57 条 global 需人工决定是否改归属（面板暂不改 scope，只能看筛选）。
### 气泡记忆页 + 模型目录兼容 DSH 0.3.0-rc.4（2026-12-18）

用户反馈四条（都在气泡里）：① 模型菜单 /「负责人可换的模型」点开是空的；② 点「记忆」会被强行跳回团队页；③ 记忆页标题显示的是队名，团队像整页而不是区块，且列表不能按时间排序/筛选；④ 记忆旁边齿轮打开的是旧的「记忆设置」小页，不是配置整个插件的设置页。

**① 模型目录（`plugin/modelcatalog.js`）**：DSH 0.3.0-rc.4 移除了 `sessionController.modelCatalog()`（宿主 `dsh-api-settings-controller` 改用自己的 `ctx.llm.listProviders()/listModels()/resolveModelInfo()` 现算，`dsh-api-session-controller` 的源码里已搜不到 `modelCatalog`）。插件 `/models` 还在问旧接口 → 503；前端 `loadModels` 静默重试 3 次后仍 `groups=[]`，所以所有模型菜单都是空白，看起来像「添加模型页面是空的」。修法：`readModelCatalog(ctx)` 先试旧 `sessionController.modelCatalog`（兼容 rc.1），再用 `ctx.llm` 现算（`agentDefaultModel.currentSelection()` 取默认，单个 provider 失败/空目录跳过）；`handleModels` 与 `team_list probe:'models'` / 成员模型名回填共用。前端模型菜单空目录时也会显示一句可读提示，不再纯空白。

**② 记忆页被顶回团队**：`TeamFloat` 里有 `useEffect(() => { if (teams && teams.length) setView('auto') }, [teams])`；teams 15 秒轮询每次 `setTeams(arr)` 都是新数组，于是用户点记忆后最多 15 秒就被 `auto`（有团队→团队页）顶走。现在默认 `view='memory'`，删掉这个副作用（`auto` 旧值兼容为 memory）。

**③ 记忆页标题与团队区块**：气泡默认就是「记忆」页；头部标题在记忆视图固定为「记忆」（不再被队名盖住），团队放在正文顶部的一个区块（队名 · N 人 +「去团队面板」；没团队则是「本机还没有团队」+ 新建）；完整团队面板仍可从区块进入。记忆列表默认按更新时间倒序（新→旧，搜索时默认保持后端相关度）；新增时间范围（全部 / 最近 7 天 / 最近 30 天 / 30 天前 / 时间未知）、归属（全部 / 全局 / 团队 / 本会话）、排序（默认 / 最新 / 最早 / 相关度）下拉，分类筛选保留；筛选后计数显示「命中 N / 已加载 M」。没有 `at` 的历史条目无法凭空造时间：仍显示「时间未知」，排在最后（按 id 新→旧兜底）。实测云端 154 条里 87 条有原生 `at`，另 27 条按 id 反推得到时间（共 114 条有时间）；40 条是 1..67 的老条目没有时间字段。

**④ 齿轮跳插件设置**：删掉气泡里旧的 `SettingsPane`「记忆设置」小页。宿主设置壳的 `settings.notice` 槽会收到 `openSettings(sectionId)`（`dsh-client-ui-settings-general` 源码里的 `renderSlot('settings.notice', { openSettings })`）；新增 `SettingsBridge` 只接回调、返回 null，齿轮点击时关气泡并 `openSettings('agi-exp2048')`，直达「设置 → AGI 探索 2048」。拿不到回调时弹提示告诉用户去左下角设置里点，不假装打开。

**回归**：新增 `tests/model-catalog.mjs`（8 条：隐藏 `sessionController.modelCatalog` 时仍能读出目录、失败 provider 不拖垮、老接口兼容、`/models` 200 等）；`tests/client-logic.mjs` 更新旧的气泡断言并新增 10 条记忆页/设置跳转断言（132 PASS）。全套 34 个测试文件通过；`pack-files` 已把 `modelcatalog.js` 加进 `files`。

**未在真机刷新后验证**：本轮改完已 `sync-plugin`（5+1 个文件）且 `boot-check` 通过，但当前桌面端进程仍跑旧版 client（页面刷新后气泡仍显示旧的队名标题，需要重启桌面端才载入新前端）；上面的界面结论来自源码 + 用户截图 + 后台假 ctx 实测。
### 经验库写入 `embed failed: 400` 的真因（2026-12-16）

现象：模型调 `experience_learn` 写教训，报 `embed failed: 400（api）`，看起来像 embedding 服务挂了。实测直接调 SiliconFlow `BAAI/bge-m3` 用正常文本是 200；把 `input` 写成 `[null]` 才复现 400（`{"code":20015,"message":"The parameter is invalid"}`）。

根因：模型把参数名写成了 `lesson`，schema 要的是 `text`（`tool_search` 的返回里已带完整参数表与 `required:["text"]`）；PTC 运行时不会替工具校验 required，于是 `args.text` 是 `undefined` → `JSON.stringify({input:[undefined]})` 变成 `[null]` → 400。不是工具没加载（`experience_learn` 通过 `run_code` 已成功调到并进了 embedding 请求），也不是 API 挂。

修法：`experience_learn` 先校验 `text`（非空字符串），缺了返回可读错误且不调用 embedding；`lesson` 作为兼容别名接受；`upsert()` 与 `embed()` 都加空文本兜底，避免任何调用方再把 `[null]` 发出去。回归：`tests/experience-learn-args.mjs`。

### 全量自检与修复（2026-12-16，四路子代理并行 + 主代理）

做法：把插件按文件切成四块（面板 / 任务板 / 记忆 / 工具门控）并行排查，每块只能改自己那几个文件；主代理负责入口配置（`index.js`）、路由与联调。所有修复都先复现、再改、再补回归，最后统一跑全套。

**入口与 HTTP 路由（`index.js`，本轮新抓）**

| 症状 | 根因 | 修法 |
|---|---|---|
| 面板「换成员模型」一点就 500 | `/team/model` 路由注册时少传一个 `cfg`，参数位整体错开（`cfg`=req、`req`=res、`res`=undefined），`res.writeHead` 直接 TypeError | 补上 `cfg`；新增 `tests/http-routes-smoke.mjs` 守住「每条路由都不许抛/不许 500」 |
| 面板「补话默认方式」「恢复成员」两个按钮必 500 | `index.js` 漏 import `setTeamSayMode` / `resumeMember` | 补 import；同上的路由自检会把 43 个 `act` op 全扫一遍 |
| 设置页改了重排/融合/衰减参数，效果不变 | 召回缓存 key 只含 `vectorMode/collection/fusion/tags/k/query`，配置变了仍命中 10 分钟前的旧结果 | 新增 `retrievalSig(cfg)`（20 个影响召回的键算指纹）并接进 cacheKey；`tests/recall-cache-key.mjs` 守住「该敏感的敏感、无关的不许变」 |
| 删记忆条目回 `ok:true` 但条目还在 | `del` 不校验 id：`'abc'` → 本地删 0 条、云端 `id in [NaN]`，两条路都回成功 | id 必须是有限数字；本地删 0 条回 404 |
| 白名单保存回 `ok:true` 但名单没变 | `models` 非数组时静默跳过 | 明确 400「models 必须是数组」 |
| 设置页关掉缓存却在命中 / 脏值进 patch | `recallCache` 收字符串 `'false'` 时 `!== false` 判真；`rerankTrigger`/`rerankCosTop1`/`recallCacheTtlSec`/`rerankMinHits`/`rerankPool` 在白名单里却完全没类型兜底 | 补布尔/枚举/0–1 比例/正整数四类兜底；`tests/settings-cfgset.mjs` 守住「白名单每个字段都必须有兜底」 |

**任务板（`router.js`）**：`findMember` 省略 `teamId` 时取存档里最后一个队，跨队时 `team_assign/team_send/team_resume` 会找错队 → 改按 `memberId` 反查；`team_board_list` / `team_board_get` 给不存在的 `teamId` 时静默回落「自己队」还回 `ok:true` → 改报错；`team_assign(taskId)` 对 `done`/`review` 的任务不拉回 `doing`（派了活板上还显示完成）→ 四态一律转 `doing`；`tests/team-board-fixes.mjs:117` 那条 lossless-JSON 断言带 `|| true` 且正则写成 `/s+/`，永远 PASS，是假测试 → 修。

**面板（`client.js` + `tools/panel-lint.mjs`）**：右栏默认页签名存实亡——`useState('chat')` 但切会话的 effect 挂载即 `setPaneTab('board')`，首帧后被顶成任务板 → 收成单一真源 `PANE_DEFAULT`；删掉遗留死状态 `[tab,setTab]`；`panel-lint` 把 class 方法、浏览器全局、另一作用域里的同名重声明误判成「未声明/块外引用」（常年 FAIL 等于闸门失效）→ 修 lint 工具本身，四类真故障的合成样本仍能抓到；页签 `aria-label` 覆盖四个页签、折叠头像 `cursor:pointer`。

**记忆（`recall.js` / `store.js`）**：`RecallCache.set` 重复写同一个键不刷新淘汰顺序，刚用过的反而先被淘汰 → 先删再插；`mmrSelect` 不传 lambda 时 `Number(undefined)=NaN`，MMR 目标值全 NaN、只返回 1 条 → 默认 0.7；`localPrune` 用 id 集合摊平，id 重复时压不住 `maxEntries`（3 条 cap=2 仍剩 3）→ 按条数保留；`store.load` 遇坏 JSON 静默当空库，下一次写入把整库覆盖 → 坏文件先改名 `.corrupt-*` 备份再返回空库；另给会话缓存桶加 LRU 上限（`maxBuckets=64`，长期运行不再只增不减）。

**工具门控（`toolgate.js` / `sdkfold.js`）**：`resync()` 用 restrict 之后的 `view.visible` 重建目录，第二拍同步后所有未加载组从目录里消失、`tool_search` 列不出也加载不回 → 记 `knownDefs` 全集、目录以 `restrictableNames` 为准；`activate()` 不校验组存在性，拼错组名/空组会把幽灵键永久写进 `agi-toolgate.json` 的 `activated` → 加守卫；`trimToolDescriptions` 只认 `[。.]\s`，中文句号后没空格 → 首句永远切不中、24 条中文描述被腰斩 → 改 `/[。！？]|\.\s/`。

**闸门变化**：`tools/selfcheck.ps1` 的「路由冒烟」原来只有 `route-sweep.ps1`（要宿主 token，拿不到就 9 条全 401 → 常年 FAIL）。现在先跑 `tests/http-routes-smoke.mjs`（假 ctx、进程内、无需 token，35 条断言：16 条路由 + 43 个 act op + 脏参数 + 前后端契约），拿不到 token 的 `route-sweep` 降为 WARN。`panel-lint` 本轮起恢复 exit 0。

**新增测试**：`tests/http-routes-smoke.mjs`、`tests/settings-cfgset.mjs`、`tests/recall-cache-key.mjs`；另扩 `team-board-fixes`（+4）、`recall-cache`（+4）、`client-logic`（+8）、`toolgate-cache`（+3 组）。**全套 28 个测试文件全过**（`calibrate-checks.mjs` 需带 id 参数，属独立入口）。

**未验证 / 遗留**：① 真机重启后的实跑（需 `sync-plugin` + 重启桌面端）；② toolgate 第 1 条只在 `restrict` 接缝下触发，本机生产配置是 `seam=surface`，改用忠实 mock 复现（宿主实现与之不一致时要复核）；③ 面板未做真实浏览器截图（未部署，只给源码行号与计数证据）；④ `team_board_update` 的 `assign` 仍只改 owner 不投递（描述已写明改用 `team_assign(taskId)`）。
### 设置页保存的类型兜底（2026-12-16）

现象：设置页把开关关掉，检索侧却照旧命中缓存；改了重排门槛没有任何效果。

根因：`/act?op=cfgset` 只按 `PAGE_EDITABLE` 白名单挑字段，类型兜底是一个个手写分支。后来加字段只加了白名单、没加分支——`recallCache` 收到字符串 `'false'` 原样写进 profile patch，检索侧 `cfg.recallCache !== false` 判真（字符串是 truthy），开关等于失效；`rerankTrigger` / `rerankCosTop1` / `recallCacheTtlSec` / `rerankMinHits` / `rerankPool` 同样没校验，脏值进 patch 后下一次 schema 校验要么报错要么按默认值静默回落。

修法：补上四类兜底——布尔（`recallLog` / `recallCache`，只认 `true` 或 `'true'`）、三档枚举（`rerankTrigger`）、0–1 比例（`rerankCosTop1` 夹到区间）、正整数（`recallCacheTtlSec` 抬到 30 秒起、`rerankMinHits` / `rerankPool` 四舍五入）。

**实测（`tests/settings-cfgset.mjs`，假 ctx 直接打 `/act?op=cfgset`）**：修前 `{recallCache:'false', rerankTrigger:'bogus', rerankCosTop1:'9', recallCacheTtlSec:'-5'}` → 原样写入 `{"recallCache":"false","rerankTrigger":"bogus","rerankCosTop1":"9","recallCacheTtlSec":"-5"}`；修后 → `{"recallCache":false,"rerankCosTop1":1}`，非法枚举与负 TTL 直接丢弃。同一份测试还守住一条契约：`PAGE_EDITABLE` 里每个字段都必须在 cfgset 里出现过，下次加字段忘了兜底会直接 FAIL。
### 任务板 8 项修复（2026-12-15）

用户报的 8 条（最后一条“团队内禁用子代理”是有意设计，未动）：

| # | 症状 | 根因 | 修法 |
|---|---|---|---|
| 1 | `team_board_add` / `team_board_update` 显式 `teamId` 被忽略 | 两个函数都是 `roleOf()` 取第一个命中的队，有结果就丢掉 `input.teamId`；而 `team_board_list` 是显式优先 → 读写信道规则不一致。同一会话同时是两个队的负责人（真实存档里 `2ad2e7c4`）时只能改数组里排第一的那个队 | 新增 `pickTeam(data, teamId, sessionId)`：显式 `teamId` 优先、按它校验成员身份，省略才回落 `roleOf`；面板无会话 id 时走 `findTeam` |
| 2 | 没有“把活派到已有看板任务”的路径 | `teamAssign` 无条件 `tasks.push` 新建一条 `doing`；`boardUpdate` 的 `assign` 只改 `owner` 不投递 | `team_assign` 新增可选 `taskId`：改 `owner`、`pending/rejected/done/review` 一律拉回 `doing`、`rev++`、按原任务正文投递，返回 `linked:true`；不带 `taskId` 仍是新建。依赖未完成时同样拦 |
| 3 | 失败响应把 `teamId` 抹成 `null` | “找不到任务”分支不带 `teamId`，工具包装再 `|| null` | 所有失败分支都带 `teamId`（含任务里写明“（团队 team-x）”）；包装层回落到 `args.teamId` |
| 4 | 只读接口返回体过大且重复 | `team_list` 原样回整份 `teamView`；`team_board_list` 同时回 `tasks` + `lines` 两份同一批任务 | 模型侧走精简视图 `teamViewForModel` / `briefTaskForModel`：去 `file/modeFile/modeOn/rev`、空字段不出现、description 截 120 字、成员汇报留最近 2 条各截 160 字；`team_board_list` 去掉重复 `lines`。新增 `team_board_get` 按 taskId 取全文。**面板 HTTP 仍用完整 `teamView`（`rev`/`modeOn` 不能砍）** |
| 5 | approve 后自动暂停成员、紧接着派活必失败，描述没提 | `reapDoneMembers` 是既有行为（合理），但三个工具的 description 都没写这层连带 | `team_board_update` / `team_assign` / `team_resume` 描述写明：成功更新后若某成员名下任务全 done 会被停会话置 paused（返回 `reaped`），之后派活要先 `team_resume` 或 `resume:true` |
| 6 | 给已暂停成员新建任务状态自相矛盾 | `taskView` 返回 `status:'doing'` 却把 `statusLabel` 改成「已暂停」 | `statusLabel` 回归真实状态（进行中），暂停单独给 `paused:true` + `displayStatus:'paused'`；面板按 `displayStatus`/`paused` 显示灰标；`boardLines` 文本写「进行中·成员已暂停」 |
| 7 | `team_assign` 返回的 `tasks` 实为派活消息条数 | 字段名与看板任务数混淆 | 改名 `dispatched`（消息条数）+ `boardTotal`（看板任务数），另加 `linked`、`warnings` |
| 8 | `team_list` 暴露宿主内部字段 | 直接把 `teamView` 回给模型 | 模型侧去掉 `file`（agi-teams.json 路径）/ `modeFile` / `rev` / `modeOn`；面板仍拿完整视图 |

**实测（真实存档 `agi-teams.json` 只读副本，临时 DSH_HOME）**：2 队 77 任务，`team_list` 输出 159,343 B → **26.7 KB**（−83%）；`team_board_list(推进组)` 98,920 B → **45.3 KB**（−54%，去掉重复 `lines` 后 77 条只剩一份结构）。`teamView` 本体不变（193,608 B），面板 ETag/304 与团队工具芯片不受影响。

**回归测试**：`tests/team-board-fixes.mjs`（46 条，临时 DSH_HOME 造两个队共用一个负责人会话）。覆盖显式 `teamId` 读写、越权拒绝、失败带 `teamId`、`taskId` 派活不新增、approve→reap→派活被拦→`resume:true` 恢复、暂停态一致性、瘦身后字段与体积、`team_board_get` 全文。全套 25 个测试（`calibrate-checks.mjs` 需带 id 参数，独立问题）全过。

**已知未做**：`boardUpdate` 的 `assign` 仍然只改 `owner` 不投递（现在描述里写明“要投递用 `team_assign(taskId)`”），是否直接合流留给下一轮；面板任务板行没有「改派」按钮（手动加任务 `BoardAdd` 早就有）。
