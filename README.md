# dsh-agent-pro

DSH 多 Agent 协作与记忆增强插件（设置页显示名「智能体Pro」）。

> 最后更新：2026-12-31

DeepSeek Harness（DSH）插件，主打**多样配合**的多 Agent 团队协作与经验记忆：编队面板、任务板、群聊、负责人派活与审议、团队作战手册（Harness² 自进化）、公共/团队记忆、两个 Agent 预设（浅语 / 渊声）、模型标签与备注。

**可选扩展（不随主插件自动启用）**：工具按需加载已拆分为独立插件 `dsh-ondemand-tools`（独立包 / 独立仓库）。需要时在本插件设置页的「工具加载」页签里点「下载 / 安装扩展」手动安装，或在宿主插件管理里安装 `dsh-ondemand-tools`。未安装时该页显示安装引导、主插件不挂载任何门控；安装后该页直接联动扩展的配置与状态（单向联动：主插件 → 扩展，扩展本身不依赖主插件，单独安装也可独立工作与配置）。

详细功能与界面见 [docs/FEATURES.md](docs/FEATURES.md)；按日期记录的修复与验证见 [docs/CHANGELOG.md](docs/CHANGELOG.md)。

## 三步上手

1. **安装**：桌面端在「设置 → 插件管理」从 GitHub 仓库地址安装：`https://github.com/Raysnows/dsh-agent-pro`；或从 [Release v0.7.0](https://github.com/Raysnows/dsh-agent-pro/releases/tag/v0.7.0) 下载预打包 `.tgz` 后本地安装（或直接把 `.tgz` 的 Release 下载链接填进安装框）。CLI profile（如 `web`）可执行 `dsh plugin --profile web add https://github.com/Raysnows/dsh-agent-pro`（纯源码无编译步骤；也可指定 Release 附件 `.tgz` 地址或本机 `.tgz` 绝对路径）。

2. 重启桌面端。新会话那一行右侧有「团队」入口（下拉列出团队 +「+ 新建团队」）；打开任一对话后，会话顶部出现「团队」tab；右上角悬浮球常驻（默认打开**记忆页**，点头部「记忆 / 团队」分段切到团队页）。团队是对话组成员时「团队」tab 自动显示该队；没有团队的对话可直接在面板里「+ 新建团队」。

3. 在对话里让负责人建队/派活（工具 `team_create`、`team_assign`），或在面板里点「+ 新建团队」；普通对话里用户明确要求建队时可直接用 `team_create`，不必依赖宿主审批。负责人会按常驻协议先 `get_goal` 再派活；成员在独立会话里干活，右侧看群聊、任务板、日志、记忆。 新建团队时可在「本次任务」里写整个团队这次要完成什么；浮窗团队面板顶部有一排队伍芯片，按最近活跃的团队排序，会记住上次打开的团队；点一下即可切换。群聊里负责人会先回你一句再安排，做完再汇报；空闲队员也会顺手看群聊、偶尔接话。左侧会话列表会把同一团队的成员对话默认堆叠到负责人行，只显示负责人；点负责人行前的 `▸N` / `▾` 可展开或收起。

本仓库源码即插件本体（纯 ESM JavaScript，无编译步骤）。开发者直接 clone 后用 `pnpm install --prod` 安装运行时依赖，再以 `file:` 或 git 地址加入 profile。

## 入口地图

| 入口 | 位置 | 说明 |
|---|---|---|
| 设置页 | 宿主「设置 → 智能体Pro」 | 三组页签：**基础与记忆**（内含可独立折叠的 5 个子块：基础设置[显示入口]、检索与记忆[记忆功能总开关]、向量库、向量模型、下载与网络，左侧带吸顶竖排「快速索引」，页头与页签栏吸顶锁定）、说话风格、工具加载[扩展入口]；48 个可改字段，可改清单由服务端 `/config` 的 `editable` 下发。记忆功能 `memoryEnabled` **首次安装默认关闭**（开启并重载后才注册 `experience_*` 工具并注入记忆归属提示词，避免与其他记忆插件冲突） |
| 团队 tab | 会话顶部「团队」 | 左栏成员卡，右栏四个视图：群聊 / 任务板 / 日志 / 记忆（默认群聊） |
| 悬浮球 | 会话右上角 | 常驻入口；默认记忆页，可切换到团队面板；可拖动/缩放；球的表情随团队状态变化 |
| 团队默认值 | 悬浮球团队面板「全部团队」页 | 默认预设 / 工作目录 / 并发上限 / worktree / 合并冲突 / 负责人可换模型名单 |
| 模型标签 | 模型下拉列表每行尾部编辑 | 预设标签、A/B/C 等级、备注、智能翻新 |
| 预设 | 模式选择 | `qianyu`（浅语）/ `yuansheng`（渊声）；随插件 bundle 的 patch 注册，预设缺失或加载损坏时建队/派活会自动回退到宿主可用预设 |

## 两个内置预设（参考官方文案风格，按 PTC 优化）

- **渊声（干活档）**：按 PTC 优化：处理代码、文件和资料，批量调用工具并把结果筛选汇总后再推进；不套话不播报，先做完再把结果和依据讲清楚。
- **浅语（聊天与文案档）**：聊天与文案档，按 PTC 优化了查资料方式：说话自然不端着，日常问答、理思路、写文案都合适，需要查资料时顺手查好直接给结论。

  底层做法是官方「PTC 模式」同一套思路（通过程序调用工具：批量并行发起、结果先筛选去重汇总再交回模型），但不写进给用户的介绍里让人看不懂；两档的用户介绍只说适合干什么、办事什么风格。

- **工具用法与失败恢复**：Pro 插件注册 `agiep-2048:tool-recovery` 系统提示段（order 860），**对所有预设无条件生效**——官方预设（`standard` / `ptc` 等）、渊声/浅语、第三方与自定义预设、子代理会话都拿到同一段规则（不调已不存在的旧工具、按 schema 传参、`run_code` 无 `require` 且小段编写防超时、外部程序输出编码、`read`/`edit`/`grep` 要点）。规则只在插件段一处，两档 persona 不再重复粘贴。

## 模块地图

| 文件 | 职责 |
|---|---|
| `index.js` | 插件入口 `apply()`：`Config` schema、HTTP 路由与 `/act` 写入口、工具注册、经验库检索/写入/整理、记忆缓存、系统提示段、内置模型下载 |
| `router.js` | 团队核心：团队/成员/任务板/群聊/派活/审议/交付/worktree/作战手册运行；会话 spawn/status/send、会话扫描快照、模型标签、负责人/团队协议提示词 |
| `client.js` | 唯一前端文件：设置页、团队 tab、侧栏标识、悬浮球与浮窗、记忆面板；纯逻辑回归见 `tests/source-contract/client-logic.mjs` |
| `store.js` | 本地经验库 `experience.json`、归属 `scopes.json`、原子写 |
| `scope.js` | 归属解析（公共 / 团队）与可见范围计算 |
| `recall.js` | 检索排序：BM25、语义/加权或 RRF、MMR、时间衰减 |
| `localembed.js` | 本机/自带 embedding 与内置模型下载 |
| 独立扩展 `dsh-ondemand-tools`（不随本包分发） | 工具按组按需加载（已拆分为独立插件，本页「工具加载」经 `dshOndemandTools` 服务单向联动） |
| `harness.js` | 团队作战手册的纯逻辑：提案解析、候选构造、基线比较 |
| `plugin/presets/*.patch.yml` | 浅语 / 渊声两档预设 |
| `modelcatalog.js`、`jargon.js`、`dialectic.js`、`tokens.js`、`cache-key.js`、`stallwatch.js` | 模型目录兼容、表达风格、自检工具、token/缓存键、卡死自愈等支撑模块（原 `toolgate.js` / `sdkfold.js` / `catalogdelta.js` 已迁至独立插件 `dsh-ondemand-tools`） |

## 工具总览

- **团队**：`team_create` / `team_list` / `team_assign` / `team_send` / `team_report` / `team_stop` / `team_set_model`，以及任务板 `team_board_*`、交付 `team_worktree` / `team_collect` / `team_merge`。
- **作战手册**：`team_harness_status` / `team_harness_edit` / `team_harness_refine`（负责人提案→隔离探针→合并/采用→经验入库；真机模型探针未验证）。
- **会话**：`session_spawn` / `session_list` / `session_status` / `session_send`。
- **记忆**：`experience_search` / `experience_recall` / `experience_learn` / `experience_manage`（受 `memoryEnabled` 总开关控制，**首次安装默认关闭**，开启并保存重载后才注册）；归属分三层：**项目 `project:<hash>`（按会话工作目录，只在同项目会话互通）、团队 `team:<id>`、公共 `global`**。不传 `scope` 时单团队默认本团队、其余默认当前项目；公共只收跨项目通用的结论，要显式 `scope:"global"` 才写，改插件/项目的局部细节留在项目或团队，别塞公共。多团队要写某个队须显式 `scope:"team"` + `teamId`。旧 `session:<sid>` 数据/参数读取时兼容为公共。
- **自检**：`dialectic_check` / `dialectic_verify` / `jargon_check`；完整表格见 [docs/FEATURES.md](docs/FEATURES.md)。

## 数据文件（`$DSH_HOME` 默认 `~/.dsh`）

路径配置（`dataDir` / `defaultCwd` / `builtinDir` / `secretsPath`）均支持 `~` 开头展开到当前用户主目录；`dataDir` 留空统一为 `$DSH_HOME/agi-explore`（作战手册 `harness.json` 也落在这里，不写进宿主启动目录）。
建队 / `session_spawn` 不显式给 `cwd` 时，默认跟随队长（发起会话）的当前工作目录；取不到队长目录才用 `defaultCwd`，再取不到用当前用户主目录。
内置 ONNX 向量模型首次点「下载内置模型」会自动下载权重与 `onnxruntime-node` 运行库（HuggingFace 官方站与镜像自动切换，自建镜像可用环境变量 `HF_ENDPOINT` 指定）；也可直接用 `none`（关键词检索，零依赖）或 Ollama / 云端 API。

| 文件 | 内容 |
|---|---|
| `agi-teams.json` | 团队、成员、任务板、汇报、交付记录 |
| `agi-team-chat-<teamId>.jsonl` | 群聊历史（追加写，重启不丢） |
| `agi-team-mode.json` | 哪些会话开了团队模式 |
| `agi-model-tags.json` | 模型标签、等级、备注 |
| `agi-lead-models.json` | 负责人可换模型名单（面板保存的副本） |
| `agi-memory-mode.json` | 会话级记忆开关（最多保留最近 500 个会话） |
| 扩展自管的 `dsh-ondemand-tools.json`（首次启动继承旧 `agi-toolgate.json`） | 工具按需加载扩展的分组/状态（由独立插件 `dsh-ondemand-tools` 管理，主插件不写它） |
| `agi-explore/experience.json`、`scopes.json` | 本地经验库与归属 |
| `agi-explore/harness.json` | 每队作战手册版本/经验库/运行摘要 |
| `agi-explore/recall.jsonl`、`approvals.jsonl`、`stall-watch.jsonl` | 召回日志、代审流水、卡死自愈日志（按配置产生） |
| `agi-explore/secrets.json` | 可选：向量/rerank 凭据（不随仓库分发；也可在插件配置指定路径） |
| 云端向量库集合 `agi_experience` | `vectorMode:'cloud'` 时的经验条目；归属仍在本地 `scopes.json` |
| profile 的 `cordis.patch.yml` | 插件配置 patch；运行期保存设置会写在这里 |

## 卸载 / 重置数据

- **停用/卸载**：在宿主插件管理里停用或卸载；或关闭桌面端后，从 profile 的 `cordis.patch.yml` 删除 `- id: dsh-agent-pro` 及对应 patch 项，再重启。`node_modules` 下的副本只是安装产物，改它不会代替 profile 配置。
- **只重置某个团队/记忆**：优先在面板或工具里删改；整文件重置前先关闭桌面端并备份。
- **全部重置**：备份后把上表 `$DSH_HOME` 下的 `agi-*.json`、`agi-team-chat-*.jsonl`、`agi-explore/` 移走或删除；重启后按默认重新生成（团队/任务/本地经验/归属都会清空；云端集合需另行处理）。
- **仅清插件配置**：关闭桌面端，备份 profile `cordis.patch.yml`，删除其中 `dsh-agent-pro` 的配置项（保留插件行则回到默认配置）。

## 自检（仅源码仓库交付前必跑，npm 包不含 `tools/`）

```bash
pwsh -NoProfile -File tools/selfcheck.ps1
node tools/boot-check.mjs
```

`selfcheck` 依次跑语法检查、panel-lint、import-check、进程内路由冒烟、真实宿主 route-sweep（拿不到 token 只 WARN）、部署一致性。`boot-check` 另跑关键测试并检查 profile 副本是否同步。逐个测试用 `node tests/<name>.mjs`；`tests/calibrate-checks.mjs` 需带 id，不参与常规自检。

## 许可

MIT。参考与致谢见 [docs/FEATURES.md](docs/FEATURES.md#许可)（Harness² 方法等）。
