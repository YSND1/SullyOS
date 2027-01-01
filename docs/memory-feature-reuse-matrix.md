# SullyOS Story Archive — 已有实现与开源复用总矩阵

> 审计日期：2026-12-26  
> 本轮外部产品对比的起始基线：`feat/memory-organizer`，PR #1，开始本轮源码复核时 HEAD `7aca3b11a8923555c500e5224fabd606ed642024`；后续最新文档提交与 CI 以 PR #1 当前 HEAD 为准。  
> 本文用于回答三个问题：SullyOS 已经做了什么；外部产品哪一部分更适配目标；下一步哪些应保留、移植、借鉴或停止重复开发。  
> **本轮先完成源码 / 文档审计，并已开始把可复用逻辑接入 SullyOS 原生 TypeScript / IndexedDB 管线。** 第三方项目仍需按具体模块逐项复用与适配，不以整体 runtime 是否能搬入代替模块审查；浏览器 / Android 实机验收按用户决定暂缓。

## 1. 结论先行

**不推翻 SullyOS，也不继续无差别扩张功能。** 当前的 Story / Generation / Branch 隔离、分支世界配置、事件图、人物图、Canon、双时间来源和混合检索已经有真实代码。最大缺口不是再做一个图或再接一套 RAG，而是：

1. 把“世界中发生的事实”与“每个角色知道、相信、亲历、听说、怀疑或遗忘的内容”变成可审计的数据层，并在检索排序和 Prompt 组装前执行权限过滤。
2. 为自动记忆提取增加 durable / transient 分类与入库前质量门，避免短时场景内容变成长效记忆。
3. 把生成、编辑、重试和重新生成对记忆 / 世界状态的副作用放进可回滚、受 Story / Branch 保护的事务。
4. 补齐故事时间锚点、异常识别、局部修复与分支共享前史保护。
5. 为消息级编辑 / 重试分支提供可视化树与 Canon 路径；它与现有世界线分支是两种不同层级。
6. 在已有实体数据模型之上统一工作台视图，而不是把 EventBox、人物档案、Canon 和 Knowledge 合并成一个表。

### 候选方案的适配优先级

| 需求 | 最适配来源 | 采用方式 | 原因 |
|---|---|---|---|
| 人物知情 / 信念 / 事实分离 | Kallamo + Kataki（行为基准）+ Gamentic（MIT witness ledger）+ Bragi（MIT gate）+ Serene Pub | Kallamo 定义数据契约；Gamentic 记录事件发生时的 witness / private recipient；Bragi 在召回前执行确定性 holder gate；Kataki 锁定无知识来源不得召回；Serene 补关系可见性 | 分成两个必要阶段：写入时确定谁有资格记住，检索时确定当前 speaker 是否有资格看到；共用一个 Epistemic contract，不建多套数据库 |
| 提取质量门 | Kallamo + Smart Memory（分类/UI 对照） | 优先复用 Kallamo taxonomy / quality gate 的成熟模块，必要时适配 SullyOS 数据结构 | 在写入前拦截场景噪声、低质量和无证据候选 |
| NPC 知识泄漏审查 | Gamentic + Bragi + Kataki | Gamentic 写入 witness / audience stamp；Bragi 在检索前执行确定性边界；Kataki 提供“缺少 knowledge row 即使语义命中也不得召回”的行为基准 | 写入和读取两阶段都要有保护，且权限 gate 必须早于 BM25 / vector top-k |
| 故事时间与记忆淡化 | Kataki + Aventuras | Kataki 作为多世记忆衰减 / 跨故事身份链接行为基准；Aventuras 作为可计算区间修复基准；继续拆分纯算法并评估直接复用 / TypeScript 适配 | 自然语言时间保持 opaque；只有明确可计算历法才允许区间协调 |
| 分支与回滚 | Kallamo + Aventuras + Noveler | Kallamo draft/promote/discard；Aventuras restore guard 行为；Noveler 的 MIT branch transaction/tree 做实现补充参考 | 生成 revision 的派生状态必须按 story / generation / branch 安全回滚 |
| 消息树 / Story Map | ChungusHub + Noveler | 优先移植 ChungusHub message-tree.ts / story-map-layout.ts 纯算法；按 TypeScript / React 适配；Noveler 提供 MIT 简单 BranchTree UI 对照 | 消息级 DAG 与世界线 Story Branch 是两个层级 |
| Lore / 人物知识 / History / Graph 整合工作台 | Serene Pub + Luker + Smart Memory | 借用多视图与五种认知状态的工作区设计，保留 SullyOS React / Cytoscape / Dagre | 不引入第二图库、第二检索引擎或新的持久化运行时 |
| 世界 / Campaign / Scene 生命周期 | Grimoire | 继续评估数据结构、hash manifest 和 accept/reject 模块的代码复用；不引入不适配 runtime | 实际产品已有 Chronicle / Scene / Relationship 存储；但根目录未发现许可证 |
| 分支世界创建、配置、导航 | SullyOS 原生 | 保留并调整信息架构，不移植第三方替代 | 已有世界索引、创建配置、权限、触发、进入 / 返回和回带审核 |
| 向量 / BM25 / RAG | SullyOS 原生 | 继续使用现有引擎，只补权限预过滤、质量和检索测试 | 再接 Kallamo / Serene / ChronicleDB 的检索引擎会造成重复 |

## 2. SullyOS 已经做好的部分：保留，不重写

### 2.1 世界线与造梦罗盘

已存在：
- `BranchWorldIndexPanel.tsx`：世界索引、搜索、分类 / 标签过滤、进入世界、返回主线、配置触发词。**界面审计发现：面板 props / 当前 UI 没有直接创建新世界的入口；新世界目前主要由主线聊天触发词触发 `CompassWizard`，故“创建世界的核心能力已存在”，但“在罗盘索引中直接发起创建”的一等入口尚未完成。**
- `CompassWizard.tsx`：创建和编辑世界；选择世界名称、世界观、时代、初始场景、规则的作者；设置每位参与者的身份、记忆、外貌、性格、性别；设置中途修改权限、世界编辑权、结束权和返回主线的回带规则。Wizard 能力本身已经相当完整，但当前入口是 session 中检测到触发词后弹出，或在世界分支中编辑；不是从世界索引页直接点击“创建世界”。
- `StoryTheaterSession.tsx`：触发词识别、创建 / 编辑 Wizard、创建独立分支、状态更新和返回上下文。
- `storyBranchWorld.ts`：世界类型、分类 / 标签、触发匹配、生成 Prompt、世界控制块、状态更新解析和回主线上下文。
- `storyTheaterBranches.ts`：从指定历史位置分叉，复制剧情前缀、归档、记忆、事件盒、关联和向量，重映射新分支来源。

**产品定义已纠正：造梦罗盘有两个同等重要的核心入口。当前代码已分别实现导航面板与创建向导，但尚未把创建向导作为索引页的一等直接入口。**
1. 导航现有世界：浏览、搜索、筛选、查看信息、选择、进入、返回。
2. 创建 / 配置新世界：填写世界观、身份、参与者、记忆规则、权限和结束 / 回带规则。

不能把创建配置降为“次要功能”或只留一个很隐蔽的辅助按钮；也不能把罗盘缩减成只有创建向导。下一轮应从 `BranchWorldIndexPanel` 增加明确的“创建新世界”主入口，并复用已有 `CompassWizard` 和 `createCompassBranch` 分支创建 / 权限配置逻辑，不能再写第二套创建流程。两个主任务都要在罗盘工作流中明确可达，创建配置可以进入独立步骤页面，但必须保留一等功能地位。

### 2.2 故事身份、分支与双时间

已存在：
- Story / Generation / Branch 是硬范围，不是普通标签。
- 召回会在向量 / BM25 候选排序之前做故事范围约束；祖先分支只在明确允许时可读，兄弟分支隔离。
- 现实记录时间 `recordedAt` 保持不变；故事时间作为独立标签保存，不从现实时间推算。
- `MemorySourceRef` 可保留原消息、原分支、来源批次、现实时间和故事时间。
- 分支创建保留共享前史来源指纹并重映射新分支楼层 ID。
- `MemoryStoryScope` 保留故事、世代、分支和确认状态。

不重复做：第二套故事标识、第二套时间字段、第二套向量库或第二套分支数据库。

### 2.3 事件图、人物图、Canon 与 Timeline

| 现有模块 | 已实现能力 | 当前边界 |
|---|---|---|
| `MemoryEventGraphPanel` + `eventGraph.ts` | EventBox / MemoryLink 图；关系编辑、移动 / 解绑预览、审计与撤销；复用 Cytoscape + Dagre | 不是完整通用数据工作台；事件盒合并 / 拆分和原文差异工作流仍有缺口 |
| `StoryPersonGraphPanel` + `storyPersonGraph.ts` | 稳定人物 ID、别名、关系方向 / 类型 / 状态、故事时间、来源、审核；跨世代身份映射；范围过滤 | 第一版主要手工维护；没有完整 AI 候选审核、逐条原文证据选择和角色知情状态 |
| `StoryCanonPanel` + `storyCanon.ts` | 正式设定 CRUD、审核、版本快照、supersedes、来源引用、Story / Generation / Branch 可见性；独立 Canon 向量索引 | Canon 是“世界中正式成立的设定”，不等于某个角色知道它；不能用 Canon 审核状态替代 Knowledge |
| `StoryTimelinePanel` | 故事内部日期 / 时间轴、分支切换、来源楼层和现实记录时间 | 还缺少经过审计的时间锚点、异常报告、区间修复、修改前后差异 |
| `StoryPlotSearchPanel` + `storyTextSearch.ts` | 多词匹配的原生共享搜索，可定位主线 / 分支原文 | 长剧情分页 / 索引和更细的范围选择仍待完善 |

人物图 / Canon / EventBox 必须保留独立 schema 与生命周期；可以由一个 Lens 展示，不能把它们强行变成同一种节点。

### 2.4 记忆召回与持久化

已存在：
- MemoryNode、EventBox、MemoryLink、MemoryVector 与 IndexedDB。
- Embedding、余弦相似度、BM25 倒排索引、混合召回、显式实体锚点、EventBox 轻量索引、日期候选、图谱一跳扩散和可选 rerank。
- Pinned facts（`pinnedUntil`）、Anticipation 生命周期、事件盒压缩 / 巩固和归档。
- Story / Generation / Branch 硬范围在候选生成与召回路径中受限。

因此**不移植另一个完整 RAG / 向量引擎**。需要增强的是：每个知识记录的持有者与可见性、提取质量门，以及检索前的认知权限过滤和漏召回 / 误召回基准。

### 2.5 Story Theater 的角色上下文并未形成确定性知情边界

本轮对 `StoryTheaterSession`、`ContextBuilder` 和 MemoryPalace pipeline 做了代码路径审查：
- `components/date/story/StoryTheaterSession.tsx` blob `a49259a37d0ec70a328035ca97b52f397b265c7a`：`buildActorContexts` 会遍历所有演员，为每人读取各自的聊天近况与可选向量记忆，再把多个角色上下文拼接成一个 `actorContext` 字符串，统一放入同一次 Story Theater 模型请求的 `slots.actors`。
- 同文件的 `selectedBooks` 从 `memoryActors` 的挂载世界书合并去重，然后一次性传给 `ContextBuilder.buildWorldbookRequest`；传入的 `charName` 是所有 actor 名称合并字符串。最终解析后的世界书块进入同一个生成 Prompt。
- `StoryBranchParticipantSetup.memoryMode` 只控制是否携带某参与者的角色既有记忆（retain / sealed）；它不表示该角色在当前剧情中对每条事实的知情状态。
- `utils/context.ts` blob `51c98a81d4ff0c78ca898448a1aa18f4f001ce62` 的 `buildWorldbookRequest` 通过角色名、用户名、消息历史和 worldbook 触发规则解析条目，没有人物级 Knowledge holder / knownBy 访问过滤。
- `retrieveMemories` 已能按 Story / Generation / Branch 过滤某个角色自己的 MemoryNode，但当前多演员组装会把各自候选结果拼到同一个模型请求中；没有独立的 per-actor epistemic eligibility / evidence gate。
- `StoryPersonGraph` 和 `StoryCanon` 有来源与审核状态，但一个关系 / Canon 被确认，不等于每个角色知道它。

**判断：** 目前已有角色个人档案和私人记忆容器，但同一模型请求会看到多个参演角色的个人上下文。提示词写“各角色只知道自己知道的事情”不能替代可验证的访问控制。需要建立逐人物 Knowledge / Belief / Observation / Awareness，并明确多角色生成时采用“角色独立上下文 + 发言者路由 / 输出审核”还是其他可测试架构。不能简单在 `StoryPersonGraph` 加一列 `knows` 就宣称完成。

### 2.6 重生成目前是消息原位替换，不是完整状态事务

已核实的代码与测试：
- `utils/storyTheaterReply.ts` blob `dc4f3835c61a7f27223663a503201b69d44265ce`：`replaceStoryTheaterReply` 验证旧中央消息和所有镜像仍未被用户改动，再以事务原位替换中央回复及各角色镜像，保留 message ID；这是正确的消息级并发保护。
- `utils/storyTheaterReply.test.ts` blob `c028ac188c6f14c50e73268cdae2880535886cea`：测试覆盖原位原子替换、镜像同步和并发编辑冲突回滚；**没有测试**已提交的长期记忆、角色知情、Story Canon 或分支状态是否随旧回复回滚 / 重建。
- `utils/memoryPalace/pipeline.ts` blob `43cff4a40d54cf476673fdc84792432c51ebc4cf`：日常记忆提取只处理消息 ID 大于 `getReliableMemoryPalaceHighWaterMark(charId)` 的缓冲区，成功入库后推进高水位。重生成是原位修改同一个消息 ID；若该 ID 已越过水位，替换后的内容不会因为消息正文变化而自然重新进入缓冲区。
- `types.ts` blob `614fb9aeb6ac01302bff8167c604ccf7c4d263bd` 的 `StoryBranchStatusTag` 记录 source user/ai，但没有 originating message / generation revision ID；`applyBranchStateUpdates` 对现有状态执行 add / resolve，没有按被替换 turn 撤销旧 AI 状态差异。
- 因此旧回复若已生成长期 MemoryNode 或 AI branch status，原位替换消息本身不足以证明这些派生状态也已撤销。对角色镜像的编辑 / 重生成同样需要检查与其来源关联的已提交记忆。

**判断：** 当前消息原子替换功能应保留；真正缺口是带 source message + revision identity 的派生状态事务。应采用 Kallamo turn draft / replacement draft 的隔离思路，并结合 Aventuras 的 story / branch restore guard：每轮提取产生 provisional delta；确认后 promote；reroll / delete 丢弃旧 revision 的未确认数据，并对已确认、可追溯的派生记录做受控 supersede / undo。不得盲目把全角色高水位倒回，否则会重跑其他聊天来源。

### 2.7 故事时间当前有锚点，但没有区间协调

- `utils/storyChronology.ts` blob `d3fbd190678e51b75ade3f1358e10397c49d13cd` 读取每条消息的 `theaterStoryDate` 字符串、分支 fork 的 storyDate / openingDate，以及显式 `theaterFollowingAnchor`；用于当前时间锚点和提示词，不推算固定流速。
- SullyOS story labels 可以是自然文本（如“兰历三十二年六月”“上元节前夜”“深夜”），不能强行转换为现实时间戳。
- 还没有审到等价于 Aventuras `reconcileRange` 的“锚点之间按 entry duration / gap 稳定分配区间、用户预览后再提交”的模块。

**采用边界：** 只有用户为某个 Story / Generation 声明了可计算的历法 / 时间单位，才能将 Aventuras 的纯区间加权算法放入 adapter；任意文本标签继续作为 opaque anchors，不由算法自动排序 / 插值。

### 2.8 消息级历史目前没有独立 DAG

- `types.ts` 当前 `Message` 主要字段是 id / charId / role / content / timestamp / metadata，另有可选 `replyTo` 显示引用；没有 parentMessageId、branch path 或 active leaf 契约。
- `replaceStoryTheaterReply` 原位替换当前消息；`forkStoryBranch` 创建的是整个 Story Theater 世界线分支并复制一个历史前缀。两者没有构成编辑 / 重试的兄弟消息 DAG。
- 因此 ChungusHub 的 message-tree + Story Map 仍是独立缺口，但必须作为消息级 revision tree 放在 Story Branch 之下，不可替换世界线导航树。

## 2.9 依赖边界与测试层级复核

本轮检查了候选模块的真实 imports 和测试启动条件，结论如下：

| 模块 | 导入依赖 | 测试层级 | 决策 |
|---|---|---|---|
| Kallamo `narrative-taxonomy.ts` | 纯 TypeScript，零 imports；AGPL-3.0 | 行为由 20 项 `narrative-quality.test.ts` 覆盖 | 技术上易隔离，但不直接复制 AGPL 源码；按规则独立实现 |
| Kallamo `narrative-quality.ts` | 只依赖 Kallamo contracts、taxonomy、memory-relevance 常量 | 纯单测覆盖 durable/transient、缺分类、场景状态、空值、自指、置信度、预算、拒绝原因 | 高价值规格；独立实现，预算重新校准 |
| Kallamo `story-timelines.ts` | 依赖 `@kallamo/umwelt` Timeline 与 NarrativeWorld | turn replacement 测试启动 SQLite migrations / EntitySystem / StateSystem | 只参考 draft/promote/discard 事务，不搬 Umwelt runtime |
| Bragi `knowledge_boundary.py` | 依赖 Bragi persistence DTO 与 mention matcher；核心筛选不调用模型 | 11 项纯服务逻辑单测，覆盖 present/mentioned、人物 allow/block、旧边优先级、fail-closed、来源可见性 | MIT；将核心算法适配为 SullyOS TypeScript 窄接口，可作为首个直接复用候选 |
| Bragi `npc_knowledge_audit_service.py` | Provider、request budget、model preference、SQLite repositories | 2 项服务级测试 | 不直接移植；只作为可选第二层审核 |
| Bragi `scenario_canon.py` | validator / hash 部分可纯化；compiler 依赖 provider、logger 和 DB 保存事务 | 16+ 测试覆盖 exact evidence quote、原子 claim、known_by 锚定、source hash 变化、并发写冲突 | MIT；可抽取纯 evidence validator / hash 机制并保留许可证 |
| Serene `characterLoreVisibility.ts` | 依赖 memberIdentity / resolveCharacterName；是编辑界面可见性说明 | 另有对应 UI 测试 | 不能当作真正的 Prompt access gate |
| Serene `characterLore.ts` | 依赖 BasePromptSession、inPlay、memberIdentity、card decorators、cast tags | 由 Prompt 管线相关测试覆盖 | 参考私有 Lore 只在人物视角出现；不整块移植 |
| Serene `relationshipVisibility.ts` | 数据库 enum 类型 + shared visibility vocabulary | 3 项纯测试锁定 secret / acknowledged / public 上限及作者 public 保留 | AGPL；只借鉴规则，独立实现 |
| Serene `judgeEntryKnowledge` | 在 40KB DB-heavy `entryKnowledge.ts` 内；整文件依赖 Drizzle、schema、branch line / story date | 纯 judge 函数自身有单测，覆盖 not-known / kept-from / fork date / line / hand tie 优先级 | 评估直接移植纯 judge 函数和适配层；Drizzle / schema runtime 不整体搬入 |
| Aventuras `reconcileRange` | StoryEntry / TimeTracker 类型与 minutes conversion；不依赖 DB / UI | 35+ 范围测试覆盖幂等、比例、反向区间、overlap、未知时长、user action、duration override | 继续评估纯函数直接移植 / TypeScript adapter；保留 README 许可证声明与未找到 LICENSE 的事实；opaque-label adapter 不转 Unix timestamp |
| ChungusHub `message-tree.ts` / `story-map-layout.ts` | 仅导入 Message / BranchLabel 类型；算法本身可纯化 | message-tree 有独立测试；布局须补 forest / long tree / active path / Canon path 性质测试 | 直接评估纯算法移植；保留上游来源与 NOTICE，不引入第二图库 |

**测试层级判断：** 候选项目有很多测试不等于其整套模块可独立移植。必须确认测试是否只跑纯函数，还是启动 DB / Provider / desktop runtime；不能将服务集成测试误写为算法单测。

## 2.10 SullyOS 原生 GroupChat Round-Robin 已有可复用的多角色独立上下文管线

**这是本轮最重要的“先用本体，不移植外部调度器”发现。** SullyOS 已有群聊轮询模式，已实现大部分“各角色只使用自己的私有视角生成，再由公共编排步骤整合”的技术形态。

源码 / 测试：
- docs/group-chat.md blob 7f7215a320f73b1a9157d35cb292380a6e2e5706
- apps/GroupChat.tsx blob c2b9266519cadccc898d3e1cd53e8ab8fba3d268
- utils/groupChat/requestPipeline.ts blob 770baf9da63e5eb93dde51ea3ad6aa6c38950318
- utils/groupChat/requestPipeline.test.ts blob 56dad0775a371478d72ac1ba804f89621a89d6d9
- utils/groupChat/orchestrate.ts blob b5485058087542eeddc05bf18712b076a95b05fd
- utils/groupChat/orchestrate.test.ts blob f43ac93ce9566716bc3a430a7c5ff16547afb319
- utils/groupChat/dispatch.ts blob 5f128e3cb73f91bbedb6b5f2ecb22e458fa34702

**已验证的隔离链路：**
1. triggerRoundRobin 为每个成员分别运行 prepareMember(member)。
2. 每个成员的 prompt 独立构建：buildGroupSystemHeader(..., [member], ...)、buildMemberBlock(member,...)、buildGroupMemberStableBlock、buildGroupMemberVolatileSection。私聊消息与向量记忆由 recallForGroupMember 按当前成员单独召回。
3. 共享舞台只去重真正共享的内容：ContextBuilder.buildGroupSharedScene 只把至少两个成员共同挂载的 Worldbook 视为 shared；仅一个角色挂载的 Worldbook 留在该角色自己的 block；worldview 只有在全部成员完全相同时才共享。
4. 草稿阶段并行，但每个模型请求的 members: [ctx.member] 只包含当前角色，不会把其他角色的个人私聊或私有档案一起发给该模型。
5. parseMemberDraft 把公开 lines 和 privateLines 分开；编排器的 buildOrchestratorTail 只拼公开 lines 和 wait state，privateLines 不进入编排输入。
6. 被点名角色收到 buildCallbackView 的过滤时间线：能看到自己的私密行和公共台词，看不到其他角色的 PRIVATE 行；私密块不占可见序号。
7. 编排器只负责按公开草稿整理时间线并写 NPC；最终 timelineToActions 再按顺序派发。编排失败时可以直接发出各成员自己的草稿，不会把其他成员私人上下文发给它。
8. 现有测试明确覆盖 per-member context、共享与独有 worldbook 归属、privateLine 对编排隐藏、其他角色回调视图剥除秘密、无私聊回执写入。

**与 Kallamo / Serene / Bragi 的关系：**
- Kallamo 提供“每位 holder 一套 knowledge/belief/memory”的数据契约和质量门；Bragi 提供 fail-closed 的确定性消息可见性规则；Serene 提供 lore / relationship visibility 的领域语义。
- GroupChat Round-Robin 已经给出 SullyOS 原生的**生成调度和隔离上下文模式**，不需要引入第二个 role scheduler，也不需要重建一套 ContextBuilder。
- 最适合的组合：保留 GroupChat 的 per-speaker generation / shared-scene dedupe / public-only orchestration；在它与 Story Theater 之间增加共享 Epistemic eligibility / evidence gate；让 Story Theater 使用类似的 per-actor context slice，而不是把 actorContext 拼成一个共享 prompt。

### 2.10.1 Story Theater 现状的进一步审查：世界书合并与镜像写入不是人物知情隔离

已读取 utils/storyTheater.ts 中的 storyTheaterMemoryRecipientIds 和 StoryTheaterSession.tsx 的 buildActorContexts / saveCentralAndMirrors。具体结论：
- storyTheaterMemoryRecipientIds(entry) 直接返回 entry.characterIds 全部演员，并在用户侧 mask.type === 'character' 时额外加入该角色。它没有检查某条消息中的 scene presence / witness / heard / reported。
- saveCentralAndMirrors 在 entry.writesToCharacterMemory 开启时，把同一条中央剧情 assistant 回复镜像给 memoryActors 中的所有收件角色；因此“这个角色是剧情演员”目前足以使整段正文进入其普通记忆流，不代表其亲历或知晓正文全部内容。
- buildActorContexts 为每位 actor 单独读取其近期消息与向量召回，这一块是良好的 per-actor 数据准备；但随后把所有 blocks join 成一个 actorContext 字符串，放入同一条 API 请求中。
- 更关键的是每个角色自己的 buildCoreContext 都传入 skipWorldbookIds: allBookIds，先把所有演员挂载的世界书从各自个人块中排除；后面 selectedBooks 又通过 dedupeTheaterWorldbooks(memoryActors) 汇总，再只调用一次 buildWorldbookRequest，并把所有演员名称 join 到 charName。这样原本只由某一个角色挂载的世界书也会进入同一次共享 prompt。
- 参与者 memoryMode=sealed 时只把个人记忆块降为 buildBareTheaterActorContext；全局 selectedBooks 仍会合并到统一 prompt。因此 sealed 不等于对该角色隐藏其他人的私有 Worldbook。
- buildStoryActorMemoryEnvelope 会在文本里标注“角色专属记忆”，但这属于 prompt 语义标记，不是模型可绕过不了的权限边界。

**因此 Story Theater 必须分两层修复：**
1. 写入层：剧情正文先保存为 Story Theater shared narrative；人物个人记忆只由该人物的 participant / witness / reported / inferred 证据生成，不能按 roster 全员镜像同一整段正文。现有 writesToCharacterMemory 行为要迁移为兼容选项或转成逐人物知识记忆，而不是静默把全篇灌给每个演员。
2. 读取层：各 actor 仅拿到自己的已确认 knowledge / belief / memory + 明确共享的 public scene / shared worldbook；一个 actor 独享的 Lorebook 不应在共同 prompt 中暴露给其他人。检索过滤必须在 BM25/vector Top-K 前执行。
3. Scene presence、witness、hearsay 要有独立证据；“actor 在 roster 内”不等于本幕出场，更不等于听见所有台词。
4. 现有中央消息和 mirror 的原子写入、source refs、高水位保护均要保留；重生成必须按 revision ID 只撤销旧回复派生的记忆与知识，不要倒退整个角色记忆水位。
5. 把 StoryPersonRecord.id 绑定到 CharacterProfile.id 必须通过用户确认的显式 binding。当前 StoryPersonRecord 只有 ID / name / aliases / role / identitySummary / scope / reviewStatus，没有 characterProfileId，也不能按名称自动匹配。

**边界 / 尚缺的保护：**
- 轮询草稿是各角色自己输出的公开候选发言；在进入公共时间线之前，尚没有证据表明存在结构化 knownBy 检验。角色仍可能在自己的 prompt 有误召回、模型幻觉或含混来源时说出其无权知道的事实。
- 共享编排器能看到所有**公开草稿台词**，因此它可排列和编写 NPC；它看不到 privateLines。如果未来增加角色的隐藏思考、私密知识摘要或非公开推理，必须继续保持不进入 orchestrator。
- 这套管线适合多角色对话 / 群聊型剧情，但 Story Theater 还支持第三人称长篇叙事和 narrator 预设；需先决定 narrator 的全知范围及角色发言是否走独立 speaker context。不能机械地把每种 Story Theater preset 都强制变成群聊。
- 角色档案 characterId 与 StoryPersonRecord.id 目前没有显式绑定。任何 per-actor knowledge 查询必须通过用户确认的稳定 ID 绑定，不可按角色姓名 / 别名猜测。
- Story Theater 现在会按参与者配置把回复镜像到多个角色记忆流；需与实际 presence / witness / reported acquisition 联动。镜像写入不能自动等于每个人亲历了全部正文。

**决定：** 将 GroupChat Round-Robin 定为 Story Theater 多角色生成的首选本体复用方案。先抽象共享的 per-actor context builder / public orchestration contract，或在 Story Theater 中复用现有 helper；禁止另写第二套 round-robin scheduler。下一步需要做一个架构 spike，比较：
- A. 每个 actor 独立草稿 + 公开台词编排（复用 Round-Robin）；
- B. narrator 单次生成，但严格以公共 facts + narrator 权限上下文为基础，角色说话由独立 POV 校验；
- C. 两者混合：Narrator 可知 Canon，所有角色对白必须有 holder-specific knowledge gate。
选择前要用同一组“角色缺席 / 秘密 / 听闻 / 误解 / 单向关系”测试夹具验证。

## 2.11 分支祖先可见性仍缺 fork-floor 截断 / fork-time snapshot 证据

本轮发现现有 PersonGraph / Canon 的 ancestor selectors 只检查 branch identity，不足以描述“在 fork 发生时，父分支哪些事实已经存在”。

已审代码：
- utils/storyPersonGraph.ts: selectVisibleStoryPeople / selectVisibleStoryRelationships 仅接收 visibleAncestorBranchIds；过滤条件是 Story / Generation + current / ancestor branch；没有 ancestorBranchId -> forkFloor 上限。
- utils/storyCanon.ts: canSeeStoryCanonRecord 对 branch scope 检查 current branch 或 inheritToDescendants + ancestorBranchIds；同样不接收子分支 forkFloor，也没有 child-specific inherited base version / content hash。
- types.ts: StoryPersonEvidenceRef / StoryCanonEvidenceRef 保存 branchId、originBranchId、messageId、originMessageId，但可见性 selector 没用这些字段去截断父分支 fork 之后的记录。
- StoryTheaterEntry.branch.forkFloor 存储子分支创建时的父分支楼层位置；forkStoryBranch 复制子分支的历史前缀并保留来源身份，但 PersonGraph / Canon 家族数据仍在 root archive 中共享。

**潜在风险（必须用回归测试验证）：**
如果子分支 A 在父分支 P 的第 5 层分叉，P 后续推进到第 10 层才新增人物 / 关系 / Canon；当前只按 ancestor branch ID 的选择器可能让 A 看到 P 的第 8 层事实。即使 record 标记 inheritToDescendants，也不代表这条事实在 A 的 fork 时间点已经存在。兄弟分支仍可保持隔离，但“父分支 fork 之后的未来内容泄漏给已有子分支”仍然可能发生。


**新增源码审计发现（2026-12-26）：** SullyOS 已有 `utils/memoryPalace/storyLineage.ts`，不需要从零设计 numeric ancestor cutoff：
- `getStoryFloorOrigin` / `storyFloorOriginKey` 为稳定 origin branch + origin message 建键；旧 branch 缺 markers 会返回 `legacy_fallback`。
- `findVerifiedStoryCommonPrefix(parent, child, parentRows, childRows)` 用真实 parent/child 消息顺序验证 copied prefix，输出 `VerifiedStoryPrefix.originKeys`。
- `sourceRefBelongsToVerifiedPrefix` 只接受 verified prefix 内稳定 origin source。
- `storyLineage.test.ts` 已覆盖 root→child、child→grandchild 稳定 origin 传播、相同 copied prefix 的 source batch id、原位编辑导致 batch id 变化，以及无 origin markers 的 legacy prefix 必须 quarantine。
- **实际缺口**：这些函数尚未接到 `canRecallMemoryStoryScope` / `filterMemoryVectorsForStoryRecallScope` / StoryPersonGraph selector / StoryCanon selector。当前 `allowedBranchIds` 仍只按分支 ID 匹配，故“父线 fork 后未来信息”风险未解决。

**优先实现方式：** 在 active child scope 构建时，计算它与直接 parent 的 verified common prefix；这个 prefix 的 originKeys 已包含保留原身份的 root / ancestor / parent floor keys（grandchild test 有证据）。再将 child 自己的 stable own-origin keys 组成允许集合。任何 ancestor MemoryNode / EventBox summary 只有在其全部 sourceRefs 均 stable 且属于允许集合时才能进入 child candidate set；sourceRef 缺失、legacy_fallback 或摘要混入 fork 后来源时 fail closed / stale-review。对 PersonGraph / Canon evidence ref 复用同一 origin key 概念，但没有稳定来源身份的历史条目必须标 legacy / review，不能根据名字或 branchId 猜测。

**决定：**
- 不能把 ancestor branch ID 列表本身当作完整继承规则。
- **优先复用 SullyOS 已有的稳定来源身份算法，不要另造 message-id / floor 数字比较器。** `utils/memoryPalace/storyLineage.ts` 已实现 `getStoryFloorOrigin`、`storyFloorOriginKey`、`findVerifiedStoryCommonPrefix` 与 `sourceRefBelongsToVerifiedPrefix`：通过 root/parent/child 实际消息序列和稳定 origin identity 校验继承前缀，`VerifiedStoryPrefix.originKeys` 已能表达跨多层 lineage 的允许来源集合（grandchild 测试证明 root-origin 与 parent-origin 都保留）。目前这套验证只用于 lineage / source batch 辅助流程，尚未接入 `canRecallMemoryStoryScope`、vector candidate filter、PersonGraph / Canon visibility selectors。后续先验证 child 对 parent 的 common prefix，再将 `originKeys` / own-branch keys 接入这些读取路径；祖先来源必须匹配 verified prefix，当前分支新来源可按 own stable key 允许。
- 对无来源的手工设置、没有创建时点 / revision 的 Canon，需要在 fork 时保存 child-specific base snapshot / hash，之后父分支更新不能静默进入子分支。 对有来源摘要 / MemoryNode，如任一 sourceRef 缺失 originBranchId、confidence 为 legacy_fallback、或引用不全，不能用“部分来源匹配”放行整条摘要；应排除、标 stale/review，或按可证明来源重建 child-specific summary。
- 对三方继承采取 base / parent-current / child-current 差异预览和逐条 accept / keep child；用户明确确认后才改变 child base。Grimoire 提供 hash manifest / accept-reject 模块候选；继续审查源码并按用户项目执行授权评估适配性，不引入不兼容 runtime。
- 加测试：parent forkFloor 之前记录可见；parent forkFloor 之后新增 / 更改记录在 child 隐藏；grandchild 逐级截断；同一 parent branch 不同 forkFloor 的两个子分支可见集合不同；兄弟分支始终不可见；手工无来源事实必须有 fork snapshot 或默认不继承。

## 2.12 原生记忆类型的精确边界与新增模型的最小范围

已读取的关键类型 / 持久化源码：
- `utils/memoryPalace/types.ts` blob `4dbbd341f2a801fcafe074ea41f5da3a9ec0f3c0`
- `types.ts` blob `614fb9aeb6ac01302bff8167c604ccf7c4d263bd`
- `utils/memoryPalace/storyProvenance.ts` blob `600a314297edab23f0a9016925c7101fceaac234`
- `utils/memoryPalace/storyScope.ts` blob `e08bd53eaba2f36c59baf64581ee43c7a3070fb7`
- `utils/storyPersonGraph.ts` blob `ffa1291e60afa8f4d1434688d083bd16f7cac46b`
- `utils/storyCanon.ts` blob `23328c0d117e88d87db8c510cf7672cdad9d7716`
- `utils/db.ts` blob `1679167b40c5200a0c0cdcd5d1f2185d860fb8d3`（IndexedDB version 82）
- `utils/memoryPalace/db.ts` blob `2167dfbf0a09b26c80093750290735790c373900`

### 现有类型负责什么

| 现有类型 / store | 已有职责 | 不能代表什么 |
|---|---|---|
| `MemoryNode` | 可被检索的个人 / 群聊 / Story Theater 记忆正文，标签、情绪、重要性、向量关联、`sourceRefs`、`storyScope`、EventBox | `charId` 是记录所在的聊天 / 存储线程；不代表这条记忆有明确 holder evidence。没有 per-record acquisition / witness / teller / audience / belief-vs-truth。 |
| `MemorySourceRef` | Story / Generation / Branch、来源 message ID、origin message / branch、现实 recordedAt、storyTime label、来源置信度 | 只证明来源位置 / 时间，不证明某人物参与、看见、听见、被告知或相信。 |
| `MemoryStoryScope` | 确认 Story / Generation / Branch 硬范围；召回可以显式列 allowedBranchIds | 没有 ancestor fork-floor cutoff 或 event-time audience。 |
| `StoryPersonGraph` | 稳定人物 ID、身份映射（same_person / reincarnation_of / parallel_version_of / same_name_only）、方向关系、审核状态、原文 evidence refs | 关系图不是人物认知图；relationship edge 不代表某方知道关系、相信传闻或目击事件。 |
| `StoryCanon` | 正式世界事实、分类、作用域、显式 inheritToDescendants、来源证据、revision snapshots、独立向量索引 | Canon 对读者 / 世界为真，不代表所有人物知道。 |
| `StoryTheaterEntry.branch` | parentId、rootId、forkFloor、storyDate、openingDate、world config | 当前 selector 多数只拿 ancestor branch IDs；没有用每一祖先的 forkFloor 截断可见来源。 |
| `story_theaters` / `memory_nodes` / `memory_vectors` / `event_boxes` / `story_canon_vectors` | 已存在 IndexedDB 分表与事务；Memory Palace `runMemoryTransaction` 明确禁止在事务内 await 网络 / LLM | 不需要另一个 SQLite / Postgres / 向量库；新增 epistemic data 可以评估同一 IndexedDB DB 的专用 store / indexes，但要先完成 schema / query plan，不能塞进 memory tags。 |

### 需要新增的最小概念，而不是重写现有数据

1. **Observation / Witness**：某事件在发生时，哪个稳定 person ID 以何种方式感知（participant / seen / heard / overheard / reported / inferred），来源消息和事件 revision 是什么。
2. **Knowledge / Disclosure**：某 holder 因何来源知道什么；被告知要保留 teller / source / recipient，秘密分享要建立新的 disclosure 记录，不扩大原 secret 的 audience。
3. **Belief**：持有者对命题的 attitude / polarity / confidence / relationToCanon；允许错误信念，不把 Canon truth 直接注入每个角色。
4. **Epistemic revision / provenance**：每条 AI-derived Observation / Knowledge / Belief / Memory 都绑定 logical turn + generation revision + Story / Generation / Branch；重生成只替换该 revision 派生数据。
5. **Visibility / audience**：至少区分 public-to-story、holder-only、explicit recipient group、narrator-only、inaccessible / suppressed；缺字段的旧记录默认 unknown / review，不默认 public。
6. **Fork lineage**：每条 ancestor branch 有独立 cutoff；有 message evidence 的记录按 origin source floor 判断；无 source evidence 的手工设定需要在 fork 时写入 child-specific base snapshot / hash。

### 具体避免重复与潜在风险

- 不另建第二套人物关系图：复用 `StoryPersonRecord` / `StoryPersonIdentityLink`。Epistemic record 只引用稳定 `personId` / `entityId`，不重存名字和关系档案。
- 不把新的 holder scope 塞进 `MemoryNode.charId`：它会混淆存储线程与人物身份，也会破坏 legacy memory / group memory / Story Theater mirror 的现有语义。
- 不把 `StoryCanon` 改为“角色记忆”：Canon 保持世界层事实；Knowledge / Belief 用 evidence ref 关联 Canon。
- `MemoryStoryRecallScope.sharedWorldlines` 是用户在 Story Theater Editor 明确选择的宽范围 Story continuity recall 开关；UI 文字明确允许同一 story continuity 下的其他分支和世代参与召回。它可以表达用户对故事层公共资料的明确共享意愿，但当前实现只按 `storyId` 放行，**没有检查每条个人记忆的 person identity link / audience**。因此该开关不能单独授权跨世私人亲历、秘密、个人记忆；这些仍必须按 user-confirmed same-person / reincarnation link + record type + audience 逐条放行。公开 Canon / 世界共享档案可由独立 visibility policy 决定，不能将角色个人记忆等同于公共资料。
- `selectVisibleStoryPeople` / `selectVisibleStoryRelationships` / Story Canon selector 现在接收 ancestorBranchIds，但没有验证来源是否属于 child 的真实继承前缀。`StoryTheaterSession.storyRecallScope.allowedBranchIds` 将 parent/root branch ID 全量放入集合；`canRecallMemoryStoryScope` 对 branch ID 匹配即放行，可能让 child fork 后才写入父分支的来源记录进入召回。**不要新增 `ancestorCutoffs: Record<branchId, floor>` 数字比较器**；SullyOS 已有 `findVerifiedStoryCommonPrefix` + `VerifiedStoryPrefix.originKeys`，应将它接入 source-aware selectors。
- `selectConfirmedPersonIdentityLinks` 目前返回 `user_confirmed` **或** `source_verified` 的链接；这只适合人物身份资料 / 关系呈现，不能直接作为跨世个人记忆授权。用户对苏予多世剧情要求严格区分身份：任何跨 Generation 的个人记忆 / 知情共享必须额外要求 `reviewStatus === 'user_confirmed'` 且 link type 为 `same_person` 或 `reincarnation_of`。`parallel_version_of` / `same_name_only` 不授权记忆共享；source_verified 不能替代用户确认。
- IndexedDB `runMemoryTransaction` 要求 body 所有请求在同一笔事务中完成；LLM / 网络调用必须在事务外。推荐调用前取 revision snapshot，模型返回后开启短 readwrite transaction，核对 snapshot 未变化后原子 promote，否则 discard / retry。

**存储结论（待 schema migration review）：** 当前 IndexedDB version 82 已有 `story_theaters` 与 `story_canon_vectors` 专用 store，Memory Palace 另有 nodes / vectors / links / event_boxes 等 store。若 epistemic records 规模上升，优先评估在同一数据库新增按 storyId / generationId / branchId / holderPersonId / sourceEventId / generationRevisionId 建索引的专用 object store；不要把大量 knowledge history 塞进 StoryTheaterEntry 根对象，更不能新增第二个数据库或向量引擎。正式决定前先完成 query-pattern / migration / backup / import-export 审计。

## 2.13 新增持久化数据的完整生命周期审核（不能只验本地读写）

IndexedDB 主库当前为 `DB_VERSION = 82`，用户空间通过 `spaceDatabaseName('AetherOS_Data', id)` 使用独立数据库；v82 已为 Story Canon 建立单独的 `story_canon_vectors` store。新增 Epistemic store 前必须列出完整改动清单：

1. **Schema / migration**：如确需独立 `story_epistemic_records`，升级到 v83；在 `onupgradeneeded` 幂等建表及索引，考虑老库版本并行迁移、打开期间 versionchange、索引重建和升级失败恢复。
2. **类型 / 索引**：补 `FullBackupData` 的稳定字段；索引至少需评估 `storyId`、`generationId`、`branchId`、`holderPersonId`、`sourceEventId`、`generationRevisionId`、`sourceMessageId` / `originBranchId`；具体索引按真实 query plans 选择，避免过度索引。
3. **导出 / 备份**：`exportFullData` 的 store Promise.all、分页 shard / manifest / format compatibility、backup mode 和隐私过滤必须包含新 store。大规模记忆数据不能简单无限制 `getAll()` 后放入一个 JSON 数组。
4. **导入 / 恢复**：`importFullData.availableStores`、清理旧记录、逐表 `runSection` / `clearAndAdd` / page writer、旧备份缺字段时的兼容行为都必须同步更新。导入后检查 source refs、holder IDs、branch IDs 和 revision references 的完整性，不得把丢失 evidence 的记录默认公开。
5. **删除 / 清理**：`deleteStoryTheater` 需在一个短 IDB transaction 中级联删除其 Epistemic records / Canon vectors / derived indexes；分支删除、Story family deletion、用户空间删除、全部本地数据清理也需列出级联范围，不能留下孤儿私人记忆。
6. **用户空间隔离**：每个 UserSpace 有独立 IndexedDB 数据库；新 store 应自然保持空间隔离，不得另放在全局 localStorage。跨空间备份导入不得让一个空间的秘密进入另一个空间。
7. **诊断 / 回滚**：schema upgrade 中止、备份写入失败、部分恢复失败和删除取消都要能报告并保证数据可恢复；失败时不能留下 message 已删除但 Epistemic rows 仍活着的半状态。
8. **测试 / 文档**：补 migration from v82、empty old backup、full backup round-trip、story deletion cascade、branch deletion、user-space isolation 和 large archive sharding 的自动化测试；同步 backup format docs / import UI / storage diagnostics。

相关现有代码：
- `utils/db.ts` blob `1679167b40c5200a0c0cdcd5d1f2185d860fb8d3`：DB_VERSION 82、STORE_STORY_THEATERS、STORE_STORY_CANON_VECTORS、onupgradeneeded、export / import / deleteStoryTheater。
- `types.ts` blob `614fb9aeb6ac01302bff8167c604ccf7c4d263bd`：`FullBackupData` 已有 `storyTheaters` / `storyCanonVectors` 字段，但还没有 Epistemic archives。
- `utils/backupFormat.ts` blob `0ba8ba14b98e92dbbe64d371e759212542ac9825`：当前完整备份格式 / 分片器，新增记录量应评估是否走分页。
- `utils/userSpaces.ts` blob `bd7d9a625b8c31ceafd47870256109451890819b`：每用户空间数据库名隔离。
- `utils/memoryPalace/db.ts` 的 `runMemoryTransaction` 只允许在 IDB transaction 中 await 同一事务请求；不能跨网络 / LLM await。

**决策：** 新 Epistemic store 仍只是待评估的最小持久化形态，不能先建表再补备份。先完成契约与查询矩阵，证明独立 store 比追加 StoryTheaterEntry 根对象更合适，再同步做 migration / full-backup / import / delete / per-space isolation，之后才允许进入产品代码实现。

## 3. 真实缺口：外部项目能提供什么

### 3.1 Kallamo — 事实 / Knowledge / Belief / Memory 分离与质量门（最高优先）

仓库：https://github.com/Kallamo/Kallamo  
已核实版本：v2.0.3；AGPL-3.0；审计主分支：main，commit `5bf4f66fa11f0a80458a407d224604f9e70e4d8c`。

实际审计文件：
- `src/narrative/contracts.ts`（blob `2bf2e541a710a9bade9b8630f0f58d5556dbad6d`）
- `src/narrative/narrative-taxonomy.ts`（`4a14270d6979185e1f152d58136dff1bf585383b`）
- `src/narrative/validation.ts`（`123a92c3a57bd0a812953d6d38d5da71b8c05f1e`）
- `src/main/features/narrative/narrative-quality.ts`（`b6dad7d44180dcc40959c0448637f9d36a2aa1bc`）
- `src/main/features/narrative/epistemic-resolver.ts`（`09b4f8340271a3dc608eae91f74453c69495b2ae`）
- `src/main/features/narrative/chat-context.ts`（`1ecbfe88f267e8d2a87d445a4db4ea1c67d8cea7`）
- `src/main/features/narrative/character-scene-memory.ts`（`8ab68a2e24acf900e339df9aa0d2f097d3e07bbd`）
- `src/main/features/narrative/umwelt/story-timelines.ts`（`124d53119146fffd90c7df2d0483a8034f1a5809`）
- `tests/narrative/memory-lifecycle.test.ts`（`633b05f4fda69d749e5ae5526d31b40acb7a55ed`）

适配判断：
- 核心模型最接近目标：NarrativeFact、Observation、Awareness、Knowledge、Belief、NarrativeMemory、RelationshipState 是不同类型；Knowledge / Belief 具有持有者、来源事件、获取方式、可访问性、状态和 supersedes。
- 获取方式区分亲历 / 目击 / 转述 / 推断；Belief 还区分相信与怀疑，且不把世界真相直接写成角色信念。
- Durable / transient 封闭 taxonomy 与入库前 Quality Gate 可直接对照 SullyOS extraction pipeline；分类与拒绝原因进入测试。
- 当前场景 perceived / heard 记忆不通过长期耐久性门，避免把即时状态都永久写入。
- StoryTimelines 使用 turn-specific draft / replacement draft，将尚未确认的状态放在草稿里；重生成 / 删除可丢弃草稿，确认操作再 promote。它不是 SullyOS 的世界线分支树，而是“单轮状态变更事务”的实现参考。

决定：**Kallamo 是最贴近目标的 Narrative State 数据契约、taxonomy、quality gate、epistemic resolver 和 turn-draft 来源；优先复用 / 移植这些窄 TypeScript 模块。** 接入 SullyOS 原生 Story / Generation / Branch / IndexedDB；不搬 Electron / SQLite / Umwelt / Prompt 整体 runtime。数值预算需通过 SullyOS 真实样本校准。

### 3.2 Bragi — 确定性人物知情边界 + NPC 知识泄漏审核（高优先，MIT）

仓库：https://github.com/chasepd/bragi  
许可证：MIT；当前审计 main SHA `4cf204bd98500cf786cd226033a9fff6b0545edf`（最近可核实主线提交 2026-09-06，版本活跃度低于 Kallamo / Aventuras）。

实际审计：
- `bragi/services/knowledge_boundary.py`（`f26edeb322e59b2bfd7e08e6581ffb5da8478afd`）
- `bragi/services/npc_knowledge_audit_service.py`（`60473997f664758c9520bc10cf2777b9c841e88f`）
- `bragi/persistence/models.py`（`d1db624e5869f55628e688cf8b77c5bc37424197`）
- `tests/unit/services/test_knowledge_boundary.py`（`9e09951e2843026a7adce53ee038cabd23a8db7e`）
- `tests/unit/services/test_npc_knowledge_audit_service.py`（`bb8469c235687d237dc7ee030e14e7ea67fd1f53`）

适配判断：
- 通过 SceneSnapshot 中的出场人物、最新消息点名人物、CharacterKnowledgeEdge 和 MessageVisibility 计算可用目标。
- 对每个角色分别做 allow / block，支持 knows / may_know / does_not_know；检查知识来源消息是否对该人物可见。
- 场景角色规模超限时 fail closed，而不是为了方便扩大可见范围。
- **重要调用约束**：`allowed_character_scoped_targets` 返回的是按目标聚合的 allow labels（如“角色 A knows”），并不是一个可直接注入公共 Prompt 的全局允许列表。只要至少一个角色可用，该目标就可能留在聚合结果中；调用方必须按当前发言者 / 当前角色把 scope labels 投影为个人上下文，再注入 Prompt。把聚合结果直接发给所有 cast actors 会重新制造知识泄漏。
- 该模块的 `character_scope_for_turn` 区分 present 和 mentioned；目前真正授予 scoped targets 的主要条件是角色处于 scene snapshot 的 present 集合，mention 不自动等于知情。其 `knowledge_edge_allows_prompt_use` 检查 knows 或达到阈值的 may_know；acquisition method 和 evidence quote 的真实性仍应由 SullyOS 自己的上游提取验证 / evidence validator 保障，不能把 Bragi 单函数当作完整 epistemic truth engine。
- 另有结构化 NPC knowledge leak audit，支持 soft-fail / hard-fail；把输入标为不可信证据，检测角色使用了证据不能证明其知道的事实。
- Bragi 的审计器适合作为第二道检查，不可取代确定性检索过滤，也不可在未基准测试时每轮强制调用。

决定：**优先适配纯知识边界规则和测试思路；可复用 MIT 许可下的独立算法，但 Python persistence / provider runtime 不进入 SullyOS。** 可选的漏泄审核先做低频 / 关键场景策略，不阻塞正常生成。

### 3.3 Serene Pub — Lore / Knowledge / Graph / History 的集成工作区（高优先）

仓库：https://github.com/doolijb/serene-pub  
许可证：AGPL-3.0；README 明确 Beta。当前 main 相对较旧；本轮实审活动开发分支 `develop` SHA `2ce65d4511117c83a17bfe5ab25394e457cbecc7`。GitHub 可见 release `v0.6.0-pr-10` 标记为 prerelease，不视作稳定正式版。

源码与测试：
- `src/lib/server/lorebooks/entryKnowledge.ts`（`3b7677e6ddd04f8d47190ffd8c1fe88f0c9be53c`）
- `src/lib/shared/utils/characterLoreVisibility.ts`（`b24fef9ea5357404cf44af4366814e937242332a`）
- `src/lib/server/utils/relationshipVisibility.ts`（`d62f825adade93a22e007dea1b58b5f65142863a`）
- `src/lib/server/sockets/narrativeGraph.relationships.ts`（`7d417315721f5e3a41ce630046cc73e0ebc9844f`）
- `src/lib/server/embedding/ragContext.ts`（`93833e0e284b74a8cd56bf4b47659c873a94c280`）
- `src/lib/server/scenes/historyEntryOfDate.ts`（`739cb0465c53850dd34af10b535ab020bb7b03f1`）
- `src/lib/server/lorebooks/entryKnowledge.test.ts`（`27aa420a3da23a49c8c401c1f16e33bd667687f8`）
- `src/lib/server/utils/relationshipVisibility.test.ts`（`c7deff76ee01f2fb3d85f7293c8db12b28ab9eeb`）
- 多个 `narrativeGraph.*.int.test.ts` 覆盖关系图构建、来源、冲突、review、合并与跨租户引用。

适配判断：
- Lore entry 可标记为非公共知识，并通过角色知识 ties 确定哪些人物可读；“kept from”可以隐藏某人物的内容。
- Character Lore 的角色绑定直接决定 Prompt 可见范围；无角色绑定的世界信息只进入 narrator 视角。
- 关系可见性 secret / acknowledged / public；推断不能将关系抬升为 public，且显式作者设定的 public 不应被后续自动扫描覆盖。
- RAG candidates 按当前 session / lorebook / character / history / graph source scope 先约束，再做排名；有来源截断诊断。
- History 按故事日期和分支归属；父分支 fork date 之前的共享日期由祖先拥有，子分支不能重复创作或覆盖。

决定：**参考其知识 gate、关系可见性、来源证据和工作区多视图；不搬 SvelteKit / 服务端 / 多租户 / Lorebook 数据库。** 与 Kallamo / Bragi 的重合部分必须归并进 SullyOS 单一 epistemic contract，而不是出现三个平行知识系统。

### 3.4 Aventuras — 故事时间修复、分支回滚与世界状态快照（高优先）

仓库：https://github.com/AventurasTeam/Aventuras  
README 声明 AGPL-3.0；当前 master tree SHA `b8d8e5e79e2f05e666dde00c708e7c3a7afcffeb`；**本轮递归检查 master tree 未发现根 `LICENSE` / `LICENSE.md` / `COPYING` / `NOTICE` 文件，GitHub SPDX 元数据也未提供可确认的许可证文本**。因此目前只能把 AGPL 作为 README 声明记录，许可证文件与具体范围仍待上游澄清；继续拆查纯模块和依赖边界，并按项目复用授权评估实际移植。

源码与测试：
- `src/lib/services/storyTime/reconcile.ts`（`7de34d9c1119c160e019925f882a4f080834affe`）
- `src/lib/services/storyTime/reconcile.test.ts`（`3656f2472903a34fb6ba19c32aabacdeed231c90`）
- `src/lib/services/storyTime/reconciliation.ts` 与 `reconciliation.test.ts`（文件见上游 master）
- `src/lib/services/generation/RetryService.ts`（`e79038c41fa3c2e72825e357d7327d5ab141d913`）
- `src/lib/services/generation/RetryService.test.ts`（`c2939c14871267fdfd5dc54ba16d48a3383d17c5`）
- `src/lib/utils/storyTime.ts`（`fd273dc6f8a4924303ce7061d55b68a579a8ae6c`）
- migrations：`013_branches.sql`、`015_branch_world_state.sql`、`026_cow_branches.sql`、`029_branch_entity_snapshots.sql`。

适配判断：
- `reconcileRange` 是纯计算模块：将剧情 entry duration 与相邻条目间隔交替作为权重，按用户时间锚点在一个区间内分配时间；明确处理未知时长、用户 action 即时点、重叠、倒退、零长度、缺失区间和区间边界。
- 测试验证重复应用结果稳定、比例保留、边界精确、用户 action 不占时长、异常区间需提供信息等。
- `planReconciliation` / `reconciliationStatements` 进一步更新章节跨度、checkpoint clocks、world-state snapshots，并用 preview fingerprint 防止用户确认后源数据发生变化。
- RetryService 在修改任何持久化状态前检查 storyId + branchId；拒绝跨故事 / 跨分支的快照恢复，并同时支持完整快照与 ID 级回滚。
- COW branch migration 给继承实体加 `overrides_id`；`snapshot_complete` 表示分支完成全量实体快照后不再依赖 lineage 查找。

决定：**优先直接移植 `reconcileRange`、RetryService guard 和 restore preview 的纯 TypeScript 适配逻辑**；上游 README 的 AGPL 声明和未找到 LICENSE 的事实继续记录。时间算法不能将任意自然语言 story date 强制转成 Year/Day/Minute；仅对明确采用可计算历法的部分建立 adapter。SullyOS 当前深拷贝分支已有隔离性，未证明有性能瓶颈前不改成 COW。

### 3.5 ChungusHub — 消息级 DAG 和 Story Map（高优先）

仓库：https://github.com/patcireamo/ChungusHub  
AGPL-3.0；正式 release `v1.1.1`；main SHA `2014f40c3b9346f190bdfea538e59099ac7ca747`。

源码：
- `src/lib/utils/message-tree.ts`（`ac9b4635fa02f533fbddba0dd3dd1f3eb6780313`）
- `src/lib/utils/message-tree.test.ts`（`14a3fa27a091b7c58a05148bb6090e8f43964007`）
- `src/lib/utils/story-map-layout.ts`（`5474db16b22e89244fe054bf6de1cdc6fb3ffbef`）
- `src/lib/components/storymap/StoryMapView.svelte`（`7b8cfc8dc11b15f2915c818d8f81f15408636962`）
- `src/lib/components/storymap/StoryMapInspector.svelte`（`5580ffb6d0a7c4d87affa637e02396f856178876`）
- `src/lib/memory/branching.ts`（`bd52aebb1bb3e6b228525cefe1bada584fcb89d3`）。

适配判断：
- `message-tree.ts` 提供 active path、siblings、subtree BFS、破坏操作影响半径和可安全 splice 检查。
- `story-map-layout.ts` 使用 Buchheim–Jünger–Leipert tidy-tree，支持多根 forest，节点标记 fork、活动路径与 Canon 路径；使用显式栈避免深剧情递归溢出。
- StoryMap Inspector 支持给分支路径命名、颜色、设 / 取消 Canon、分支比较。
- `memory/branching.ts` 让摘要覆盖按当前 message path 计算：其他路径上的摘要会 dormant，而不是删除；回到那条路径即可重新生效；消息编辑会使覆盖失效。

决定：**优先复用 / 移植纯 message-tree 与 story-map-layout 模块**，适配 SullyOS TypeScript / React；将消息 DAG 和现有 Story Branch tree 明确映射，但不混成同一身份层。消息级 edit / retry DAG 是对话轨迹，Story Branch 是世界线；一个 Story Branch 可以有自己的消息树。其 memory coverage 算法先作为后续候选，因 SullyOS 当前 fork 通过复制来源记忆保持分支独立，需先用测试证明需要 branch-aware summary coverage 才值得实现。

### 3.6 Luker — Graph / Table / Timeline Lens（中高优先）

仓库：https://github.com/funnycups/Luker；release SHA `cae26917d04c0ed053c02046579af0683fd68cb5`；AGPL-3.0。

候选：`graph-ops.js`、`lens/model.js`、`lens/schema/schema-model.js`、`lens/edit/edit-model.js`。它的图操作、编辑草稿和多视图很成熟；但 SullyOS 已经有 Cytoscape / Dagre、事件图、人物图、Canon 和 Timeline。应先建立一个共享 Lens 的 React 适配层，而非移植一套 DOM UI 或增加第二图库。

决定：**直接审计并复用 / 移植 Luker 的 graph-ops / model / editor 纯模块**；UI 逐个 React 适配，不搬 FloorState、WorldInfo、prompt hooks 和 Vector API。保留 Cytoscape / Dagre，不引入第二图库。

### 3.7 其他候选：保留边界，避免堆叠

| 项目 | 审计判断 | 决定 |
|---|---|---|
| Grimoire | World / Campaign / Scene / append-only Chronicle、定向感情与对称 bond 已有实现；`chronicle.py`、`relationships.py`、`scenes.py` 和测试可核实。World-to-Campaign 三方 hash / accept-reject 设计还不能写成已完全实装。根目录未发现 LICENSE | 继续审查 hash / accept-reject 纯模块与依赖，按项目复用授权评估移植；不搬不适配服务端 runtime |
| Saga | MIT beta；Loredeck/Knowledge gate 值得看，但与 Kallamo / Serene 的 epistemic 能力高度重合且依赖 SillyTavern | 暂不引入独立模型 |
| MemForks | immutable commit DAG 值得参考；README Apache badge 与 GitHub license metadata 不一致，须核实原 LICENSE | 继续审查 DAG / diff / merge resolver 纯模块；记录元数据差异，不引入不适配的链上 / Move / SDK runtime |
| Timeline Memory | 线性 chapter / ST floor marker；不符合多世、多分支故事时间模型 | 不采用其 runtime |
| Janus | SurrealDB 原生图、Timeline、记忆图与检索；另建图数据库会与 SullyOS IndexedDB/Cytoscape 重复 | 仅作 schema / UX 参考 |
| Evermind | 记忆摘要编辑、pin、重生成回滚和聊天分支值得参考；群像关系功能尚未形成完整模型 | 优先级低于 Kallamo / ChungusHub |
| ChronicleDB | ST 插件、graph + vector retrieval；尚无 LICENSE | 继续评估可移植的 schema / graph helper；不引入与 SullyOS 重复的第二套 RAG runtime |
| SillyTavern Timelines | MIT，聊天文件时间线 / branch / checkpoint 单项功能 | ChungusHub 覆盖更完整，暂不引入 |
| Living Storybook | 公开历史很少的原型 | 不进入核心方案 |

### 3.8 Kataki — 最强的角色知识硬门控与跨故事记忆候选（继续代码审查）

仓库：https://github.com/KatakiRPAI/kataki  
main tree SHA：`97361e36d3416739964ca0cc04ef51badbf7d194`。README 当前写明 Licence TBD / all rights reserved；本轮递归检查未发现 LICENSE / COPYING / NOTICE，项目处于 pre-alpha。继续拆查可移植代码和依赖边界；来源状态如实记录，不自动终止用户已要求的代码复用评估。

实际审计文件：
- `engine/src/kataki/models.py`（`d8daf6c0ba29a29d6b62e5d3bb7a2fdc6b45a7a7`）
- `engine/src/kataki/retrieve.py`（`5820cd49c1b0dfe53c1a17f8b028f33dcfaab81d`）
- `engine/src/kataki/mind.py`（`5ba9bbfc52508294781d72bf9b3d04f418414b9e`）
- `engine/src/kataki/clock.py`（`eab3eef7bd17f54bc44086bd9d220540deb85ac1`）
- `engine/tests/test_retrieve.py`（`5115595f2af56a47c917644a43f9cf21ca1195f0`）
- `engine/tests/test_mind.py`（`d6904c25cd6fe69a3ff8709f0505411624bf0e98`）
- `engine/tests/test_clock.py`（`646ee5deaecb94f7ed466f9054855889775386f3`）

最值得吸收的行为：
- 抽取时用稳定 ID handles（E/M/N）而不是名字引用；事件参与者支持 actor / target / witness / subject。
- 记忆有 `asserted_by`、`heard_by`、transcript line；Knowledge acquisition 明确区分 told / overheard / rumor / inferred，并保留 told_by。
- Recall 是零模型调用的检索流程：先找候选，再做硬知识门控。角色没有对应 knowledge row 或 common-knowledge 权限，就算用户问题逐字引用秘密，也必须返回空；语义相似度不能越权。
- 区分当前角色在消息中实际听到的内容、被告知的事实、自己推断的内容；附近、同场或同一群聊不自动成为 witness。
- 故事时间影响记忆清晰度：重要记忆保留更久，短时琐事先淡为 gist 再遗忘；回忆行为本身可被记录。
- 另有显式跨故事 link；同一角色的“过去的自己”可以跨故事回忆，但陌生角色不能通过链接读取；跨故事时按两故事故事时间差降低清晰度，不能将新故事发生的事反写成旧故事经历。
- 分支 abandoned path、未来记忆和当前逐字聊天窗口已经包含的信息会被排除，避免错误召回与重复注入。

对 SullyOS 的意义：
1. 将 Kataki 的 absent-character、verbatim-secret、told-by、same-person-cross-life、abandoned-branch、future-memory、story-time-fade 等场景加入自动化测试集。
2. 多世身份映射只能通过已确认 identity link 授权；不能因为角色同名或相似就建立跨世召回。
3. 将“发生事实”和“角色记忆”分开；跨世个人回忆是一种持有者 scoped 的知识来源，不是跨世复制 StoryCanon。
4. 不照抄它的遗忘公式、sqlite 数据库或检索实现；按苏予实际剧情设计可审计、可撤销的清晰度 / 回忆策略，先测再决定是否需要真正的遗忘衰减。

### 3.9 Smart Memory — 群像视角、五类认知状态与记忆工作区（AGPL，仅行为参考）

仓库：https://github.com/senjinthedragon/Smart-Memory  
main tree SHA：`a7f6c8e67efb0442921d060e048b40fab00caa07`；根 LICENSE 实际内容为 AGPL-3.0。

实际审计：
- `epistemic.js`（blob `7e7cf5dc59bc4a011062b6fbe8c3f091f72dc7e6`）
- `index.js`（`f378a282eb2f7c01fc059ea60bcb8ae5c29961be`）
- `memory-utils.js`（`87287fcc3b3276e0e630aa513d3d605224d5ff30`）
- README 中 Perspectives & Secrets、Read-only mode、checkpoint / branch 行为说明。

优点：
- 每个人物维护独立的 `knows / suspects / unaware / believes / hiding` 记录；当前回应角色只注入自己的视角。
- 场景结束时提取认知状态，并用 retire 指令替代旧条目；包含向量 / Jaccard 去重。
- 同时维护关系历史、session memory、scene history、open arcs、entity registry、state ledger、continuity checker 和记忆图 UI。
- Read-only mode 提供不写入长期记忆的安全实验方式。

关键限制：
- 认知条目用 character name 作为 subject / storage key，而不是 SullyOS 稳定 person ID + Story / Generation / Branch。
- README 明确说明长期记忆跨聊天共享；切换到较旧 checkpoint / branch 不会自动回滚长期记忆，因此建议开启 read-only mode。它不是事务性消息修订系统。
- “unaware” 是模型抽取的负面判断，不等于完整证据权限规则；需要再结合 source visibility / witness / disclosure 约束。
- 依赖 SillyTavern 的 extension settings、prompt injection、chat hooks 和自有 embedding；不直接接入 SullyOS。

决定：**继续评估 epistemic.js、group workspace 和状态模型的窄模块移植**；不引入第二套长期记忆 store，不保留 name-keyed 或不能回滚的实现路径。

### 3.10 Noveler — MIT 分支树与世界记忆事务（可选小型参考）

仓库：https://github.com/LizardLiang/noveler  
master tree SHA：`79d48fec6db0adde4089b715a69c0cd72656edb1`；根 LICENSE 实际为 MIT（blob `22edc0e9b0ed0f040696091fb551f73efb5405b7`）。

审计文件：
- `electron/main/services/BranchService.ts`（`540e8b6eb948e23e8bf41322ed3ed355d4fd9dee`）
- `electron/main/services/WorldMemoryService.ts`（`8088fbc37c85bdc1de2ac23ed74252c77d4d491b`）
- `src/components/sidebar/TimelineTree.tsx`（本轮读取到树形 UI；下一步如采用需再固定 blob SHA / 测试文件）。

优点：
- BranchService 以 parentBranchId / forkParagraphId 构建树；createBranch 将创建分支与复制 branch-scoped relationships / events 放在一个 transaction 内；失败时 rollback。
- WorldMemoryService 保存角色档案、按 branch 隔离的人物关系和事件；关系变化保留 before / after、storyTimestamp、sourceParagraphId。
- TimelineTree 支持递归显示、切换、重命名、设 main、删除与新建。
- 技术上是 MIT，可以在保留 LICENSE / copyright 的条件下评估窄模块复用。

限制：
- Character 表是 project-global；关系和事件按 branchId 分隔，不等同于每个角色对某事实的 knowledge / belief。
- 它不具备 SullyOS 的 Generation / identity-link / witness / evidence 权限体系。
- 当前 SullyOS 已有更强的 StoryTheaterBranch 深拷贝及来源映射；其树形 UI 可以作为轻量交互对照，不应再新建一套 world memory schema。

决定：**优先复用 MIT BranchService / TimelineTree 的窄模块**，适配 Story / Generation / Branch；不复制其 project-global world-memory 数据库模型。先检查原生导航重合，再选有增量收益的代码。

### 3.11 Quillgon、Lorekeeper 与 Pyre — 补充候选与边界

| 项目 | 许可证 / 实际能力 | 与 SullyOS 的关系 | 采用决定 |
|---|---|---|---|
| [Quillgon](https://github.com/JeremySNR/quillgon) | MIT；小说工作台。已审 `packages/core/src/quality/continuity.ts`，包含 unknown-fact、dead-acts、payoff-before-setup、time-backwards、location-jump 检查 | 可作为故事连续性自动审计测试的候选；不是群像角色扮演运行时。其 memory / knowledge 源文件需进一步复核 | 保留在辅助 continuity-audit 候选，不列为核心引擎 |
| [Lorekeeper](https://github.com/verdana/lorekeeper) | Source Available Non-Commercial custom license；`storyMemory.ts` 对 AI memory 提案要求 evidence quote 能在原章节文本中定位，记录来源 fingerprint 并标记 stale chapter memory；支持 suggested / confirmed / rejected | 很适合补强“来源证据必须能回到原文”和“原文编辑后旧记忆需要 stale review”的规则；但自定义非商用许可及衍生条款不是 MIT | 参考证据校验与 stale detection 的测试规则；不直接复制代码，除非许可范围另行确认 |
| [Pyre](https://github.com/devemberteam-ops/Pyre) | AGPL-3.0；README 将 1.2 描述为首个非 beta release；Android / Windows / Linux / Web 的 local-first roleplay client | `MemoryCheckpoint` 用 `pathHash` 校验消息路径、`contentHash` 校验覆盖文本 / 类型 / selected variant / visibility；reroll/edit 后旧 recap 保留为 orphan，不注入新路径；生成前快照 hash，in-flight change 让新 checkpoint 自动失效。Party Mode 仍在一个 joint prompt 里放入所有角色卡，非逐人物知识隔离 | 优先移植双指纹、orphan retention / path restore 和 async pre-await snapshot 算法；移除 Flutter / Dart runtime，并与 SullyOS 的 generation revision / IndexedDB CAS 适配。此算法只覆盖 checkpoint 有效性，不等同完整 Epistemic / derived-fact rollback |

### 3.12 Pyre — 双指纹 checkpoint 有效性、分支摘要 orphan 与内容新鲜度（行为规格）

仓库：https://github.com/devemberteam-ops/Pyre  
main tree SHA：`17148f5b60d13e1f2f7b901c99a57fa99cff866a`；根 `LICENSE` 实际为 AGPL-3.0。优先移植 pathHash / contentHash / orphan checkpoint / pre-await snapshot 的算法，改为 TypeScript / IndexedDB 并保留上游来源；不搬 Flutter / Dart 整体 runtime。

本轮实际审计的源码 / 测试：
- `lib/services/memory.dart` — blob `f4e1e4848dc8841cbec4dfcbfba23257e5622bb0`
- `lib/services/chat_fingerprint.dart` — blob `4023fa01fb6124d098aa15a966d7b857a45efd9d`
- `lib/models/models.dart` — blob `ea08db0ee034a7e544636e613e8bb0f473279c50`
- `test/memory_test.dart` — blob `5f6c1f4df4107cb363876c4b632cc0b28ea2a1cd`
- `test/checkpoint_rolling_recap_test.dart` — blob `b6d6acc01e51b684ad636adf198e8530b1ec8a01`
- `test/party_mode_test.dart` — blob `97c206f34522c226c10548e08025f2e5355a0f3b`
- `test/lorebook_scope_injection_test.dart` — blob `7f1b9079d64ec18953252d84cf209e8c5329a852`
- `test/group_lorebooks_dedupe_test.dart` — blob `007ebec820563f6e964786da49e445419b2fc1d9`

**确实值得复用为测试基准的设计：**
- `MemoryCheckpoint` 记录 anchor、`pathHash`、`contentHash`。`pathHash` 是消息 ID + selected variant 的路径指纹，回答“当前是否仍为创建摘要时的分支”；`contentHash` 是覆盖消息的 ID / kind / selected text / variant / greeting visibility 的链式 SHA-256，回答“摘要覆盖的内容是否仍保持不变”。
- `findValidCheckpoints` 只有在 anchor 仍有效、pathHash 匹配、contentHash 匹配时才将 checkpoint 注入当前上下文。旧版本空 contentHash 被视为迁移兼容 sentinel，不会升级后自动丢弃旧摘要。
- Reroll / variant 切换使旧 pathHash 不匹配：旧 checkpoint 不再属于新活动路径，但仍保留在存储里。回到原始消息路径时，指纹重新匹配，原 checkpoint 可重新有效。删除覆盖范围内的消息也会令 anchor 越界并 orphan。
- 对覆盖范围内消息做原位编辑 / Continue，即使消息 ID 和 selected variant 不变，contentHash 仍变化，旧 recap 不再作为当前事实注入。
- `generateCheckpoint` / `regenerateCheckpoint` 在任何 async LLM await 之前捕获 cutoff、pathHash、contentHash；如果等待期间发生 reroll / edit，生成出来的 checkpoint 与当前路径不匹配，随后的 validity check 会拒绝它。per-chat in-flight lock 避免自动和手动摘要并发创建重复 anchor。
- Chapter checkpoint 只覆盖上一个 anchor 后的新消息；prompt 只把旧章节作为 context，避免重复叙述。摘要注入有数量 / 字符预算并保留最近章节。
- Lorebook 的 CHARACTER / PERSONA / CHAT 是绑定范围，不等同角色在剧情中知道某个事实的 Epistemic scope。Party Mode 测试确认一个联合 Prompt 里包含所有角色卡；这本身没有避免角色私有知识互相暴露。

**适配边界：**
- 这套机制只证明摘要 checkpoint 对消息路径和覆盖文本有有效性校验；它不会自动回滚所有已派生的角色 Knowledge、Belief、关系、EventBox、Canon 或 AI 状态差异。
- SullyOS 不应把自己的整个 Story / Generation / Branch 历史简单压成 Pyre 的 linear message path。应对每个 turn revision 保存稳定消息来源、父 revision / generation ID 和 scope，并将摘要与个人认知记录作为不同类型的派生物。
- 不要照搬 Pyre 的旧空 hash 永久有效规则；SullyOS 应给 legacy 数据显式迁移状态 / unknown provenance，不允许无证据的旧摘要覆盖权威来源。
- Pyre 的 source hashing / branch behavior 可作为行为规格；SullyOS 实现可采用自己的 canonical serialization / Web Crypto / transaction API，并需测试 hash 的稳定性、边界和性能。

**决定：** 把双指纹和 orphan-retention 思路纳入 SullyOS 的消息 revision / 摘要有效性验收；保留原文和旧摘要，不因 reroll 删除历史。对事实 / Knowledge 等派生记录另建 source-linked revision transaction，不把摘要有效性误当作完整的回滚方案。继续评估 AGPL 来源的纯模块直接复用 / TypeScript 移植。

### 3.13 Gamentic — 事件发生时的 witness stamp 与人物独立记忆（新一轮 MIT 首要适配候选）

仓库：https://github.com/hec-ovi/gamentic  
main tree SHA：`c0f2ca20c73b714036364ea2a1abf32e621888ab`。根 `LICENSE` 实际为 MIT（blob `307ae2005042948c32528cc818837549559b9c61`，Copyright Hector Oviedo）。

实际审计源码 / 测试：
- `orchestrator/app/repo/beats.py` — blob `7243c93db4f63d8331b2aecce955aba7ff9ebdd6`
- `orchestrator/app/engine/turn.py` — blob `ed47b7bf7b0cb1e032af2ec3c0dfb8732926cd95`
- `orchestrator/app/prompts.py` — blob `4fd94008c8b71319a099ce6ed605cfe910f6bf0a`
- `orchestrator/tests/test_character_memory.py` — blob `5149236d01923b1b8e9473e67190defa51e575ee`
- `orchestrator/tests/test_private.py` — blob `43f3bd2c610dfacf6fca20ed7b3fc78dbd90b926`

**值得借鉴的机制（已从实现和测试核实）：**
- 每条 Beat 在 insert 时写入 `witnesses`，而不是在后来召回时根据当前地点猜测。私密 beat 用 `private_with` 指定对象；普通 beat 记录写入时处于该地点的活着角色。
- 每个角色的 verbatim scene memory 通过 `witnessed_beats_for_character` 读取；每个人物长期 recap 只折叠该人物见证过的 beat，独立保存 `memory_summary` / `summarized_through`，并只进入对应人物自己的 prompt。
- 测试明确验证：晚到角色不能记住到场前的对话；A 的 whisper 和 A 的回复不会进入 B 的上下文；私聊一轮不触发公共 narrator；checkpoint 导入时 witness ID 会随人物 ID 重映射。
- rolling recap 的 stale-write guard：摘要器读取源窗口后调用 LLM，再用第二个 DB connection 检查 `summarized_through` 是否已被其他任务推进；若 cursor 已变化，拒绝过期摘要覆盖较新的角色记忆。
- 混合 public + private segments 时，`turn.py` 避免直接把原始 `echo_text` 写成全场可见 echo beat；若存在 private conversations，就只回显公开 `echo_parts`。这是对“私密输入进入公共 witness beat”的显式防护。

**重要限制，不能照抄其默认规则：**
- Gamentic 对 public beat 的 witness 定义是“beat 写入时同一地点的所有存活角色”。这仍然过于粗糙：在同一房间不等于一定听见、看见或理解；SullyOS 应把 witness stamp 拆为 participant / seen / heard / overheard / reported，并要求来源事件提供对应证据。
- 对旧 `witnesses IS NULL` 的遗留记录，Gamentic 会 fallback 到角色当前地点的 location-match 规则以兼容旧存档。这可能让晚到角色被动继承旧数据；SullyOS 的迁移规则应 fail closed：legacy 无 witness provenance 的记录不能自动升级为 source_verified / known。
- Gamentic 的 private whisper 语义较明确，但关系信任、传闻、错误信念、跨世身份、Story / Generation / Branch 范围和任意消息 DAG 不等同 SullyOS 目标。
- 测试覆盖私聊与 witness，但本轮没有看到专门验证“同一用户提交混合 public + private segments 时公共 echo 不含私密原文”的独立回归测试；虽然实现里有注释和保护分支，SullyOS 应补一条自己的回归测试。
- 当前项目是 Python / SQLite 整体游戏引擎；不搬整套 engine / schema / DB。MIT 允许在保留 LICENSE / copyright 与依赖义务的前提下评估窄模块。
- Gamentic 的 `db.get_conn()` 在请求成功时 commit、失败时 rollback；`run_turn` 在尚无事务时 `BEGIN IMMEDIATE`，并在该 request 生命周期内跨模型调用持有 SQLite 写事务，以保证 turn / beat / state 一致。这个锁粒度不适合 SullyOS 的浏览器 IndexedDB + 网络 LLM：不要在 await 模型期间持有长期 IDB transaction；应采用调用前快照 generation/source revision、调用后短事务 compare-and-swap / abort 的方式。

**采用决定：** 将 Gamentic 列为**写入时事件感知 / witness stamping 的首要 MIT 代码适配候选**。下一步只评估纯 witness resolver / beat provenance 的最小 TypeScript 实现与测试映射；不搬 Python 引擎、不引入另一套 Beat 数据库，也不把 location presence 当成充分知情证据。它与 Bragi 互补：Gamentic 解决“事件发生时谁有资格记住”，Bragi 解决“检索时当前 speaker 是否有资格看到”。

### 3.14 Chronicler + YantrikDB — 可见性 ACL 与事实分层的 MIT 参考，但存在召回排序缺陷

仓库：
- [Chronicler](https://github.com/yantrikos/chronicler) — main tree SHA `10228065714cd2513328c438c92cacf0bde717b5`，根 LICENSE 实际 MIT（blob `09fc21fdb48b1860dc3c5ebaedf0b22de93167f5`）。
- [YantrikDB](https://github.com/yantrikos/yantrikdb) — main tree SHA `1138027af0637d431d904a0873db466c1ef683b9`，Apache-2.0 LICENSE（blob `d645695673349e3947e8e5ae42332d0ac3164cd7`）及 NOTICE（blob `5f1056e061f218fcb151dd0799074961373dc1c4`）。

源码证据：
- Chronicler `src/lib/yantrikdb/client.ts` blob `6fef6bf23f13a13067244762cc8a91fb824697c0`
- `src/lib/session/lifecycle.ts` blob `33353d794189bfd6786c588ce58f4d8b15abb519`
- `tests/secret-stays-private.test.ts` blob `01af7e083e43aead790b481c0436b44c9c8710bb`

优点：
- 有 `visible_to` ACL、speaker-aware recall、canon / heuristic / reflex tiers 和 private-scene audience stamping；测试覆盖 A 私下得知秘密后 B 不能读，直到该事实再次被分享才创建一条具有新 audience 的独立记录；不会修改原记录的可见范围。
- 测试思想值得加入 SullyOS：分享秘密应创建一条新的来源 / audience 记录，而非扩大原有 secret 的 ACL。

**源码发现的关键缺陷 / 风险：**
- `YantrikClient.recall()` 调用后端先取得 top-k，再在客户端 `parsed.results.filter(passesChroniclerFilters)` 执行 `visible_to` / tier / canonical_status 过滤。ACL 没有进入后端 candidate generation / ranking；未授权记录可能占满 top-k，让合法记忆漏召回。它在客户端返回前阻止 unauthorized rows，但不是检索前权限 gate。
- `passesChroniclerFilters` 只有在 metadata 存在 `visible_to` 时才判断 ACL；旧记录缺少 `visible_to` 会默认放行，属于 fail-open。
- `rememberAsCanon` / `rememberAsHeuristic` / `rememberAsReflex` 的部分默认设置是 `visible_to: ["*"]`。
- `endSession` 把 session summary 写为 `visible_to: ["*"]`；当前 defaultSummary 会取 session 开头和结尾 turn 作为摘要输入，没有证明对混合公私内容进行 audience segmentation。因此不能把该 recap 直接当公共 Canon 使用。
- Chronicler 的底层 YantrikDB 是完整 graph/vector recall engine，会与 SullyOS 的 IndexedDB / Embedding / BM25 重复；不引入第二套检索服务。

**采用决定：** 不直接复用其 ACL helper / recall client；把“新分享创建新可见记录”“speaker-aware permission”“ACL 必须进入 top-k 前过滤”“缺失 audience 默认 fail closed”“session recap 按 audience 分片”等转为行为规格与自动化测试。保留为 MIT 反例审计，不作为 SullyOS 默认召回架构。

### 3.15 Dunoon Daemon — persona 级并发写入 / stale job 防护参考

仓库：https://github.com/Sorvan76/DunoonDaemonApp  
main tree SHA `c276ae2efb85e63243325438faa02f90d509a82d`；v2.1.0；根 LICENSE 实际 MIT（blob `2fc6c89d1ea93ce8e75f3ed85397bf3b74cdddb7`）。

已审查的源文件：
- `memory_transactions.py` — blob `f45ba0906d080a4e8b3cfa272ac9bcbca4011d55`
- `memory_context.py` — blob `a637164d65186bea5095a16e7e1a7c561ba459d2`
- `memory_integrity.py` — blob `954a3403521f5251a451b4c7bb90f6a57cfde715`
- `memory_lifecycle.py` — blob `794f50156757a643639bee16d353b46b3f06c99f` (purge invalidates in-flight generation token)
- `memory_semantics.py` — blob `a6fb3885a8321fd7d5877ff6679f56f7e03c2964` (primary-model ranking / supersession; not a replacement for SullyOS native Embedding / BM25)
- `memory_transfer.py` — blob `083350ffaa3ffd4f06ee52065b71c072b1bca46c` (explicit opt-in cross-persona second-hand insight with provenance)

可借鉴：persona scoped lock、memory generation counter 使 stale background task 失效、原子 JSON 写入（temp → fsync → replace）、按语义保护长期事实并排除当前输入重复记忆。

适配限制：SullyOS 已用 IndexedDB transaction、session queue 和 operation locks；文件锁 / JSON replace 不能直接搬。除非发现具体 race 未被本体覆盖，否则只作为 concurrency invariant / stale job test 参考，不新增第二套 memory transaction framework。当前只审了主要实现片段，未完成该项目所有 lifecycle / transfer 分支审计。

### 3.16 LettuceAI — 已编辑记忆的撤销依赖检查与分支 revision（AGPL 行为规格）

仓库：https://github.com/LettuceAI/app  
main tree SHA `8766648c45e8ee4740c022b9a1f33850f0a4c4f8`；根 LICENSE 实际 AGPL-3.0。

源码 / 测试：
- `apps/ui/src/features/conversations/memory/cycle-restore.ts` — blob `3441e3ae9370f2330d17638d913c346e6c38c668`
- `apps/ui/src/features/conversations/branches/tree-model.ts`、测试
- `crates/lettuce-app/src/api/conversations/branches.rs`、`branches_tests.rs`
- `crates/lettuce-app/src/api/memory/control.rs`、`control_tests.rs`

行为机制：memory cycle restore 会拒绝在后续 cycle 已依赖、用户已手动编辑、cycle 已 revert / running / invalid 的情况下盲目恢复；分支创建有 expected_revision、client_operation_id 去重和事务 fork。适合补强 SullyOS“撤销前检查后续依赖和人工改动”的验收；不复制 AGPL 源码。

### 3.17 Vibe Tavern — 大型 SillyTavern 衍生产品留档

仓库：https://github.com/Noineri/vibe_tavern  
dev tree SHA `dbe453231fa1e30692d17b1dba3dc4096fbd5c63`；根 LICENSE 为 AGPL-3.0，NOTICE 明确有来自 SillyTavern 的改编代码。已发现 chat branch、experience、message rollback、lorebook script graph、persona、mobile 等测试。当前只完成仓库树 / README / LICENSE / NOTICE 审计，没有逐个打开其记忆实现；列入后续产品 UX 对照，不作为当前代码移植来源。

## 4. 反重复开发清单

以下工作暂时禁止另起实现：
- 第二套 Embedding / vector / BM25 / RAG 检索引擎。
- 第二套 IndexedDB store 或独立 SQLite persistence。
- 第二个图可视化依赖；继续使用已有 Cytoscape + Dagre。
- 第二套 Story / Generation / Branch identity。
- 第二个故事内部时间字段或把现实时间当故事时间。
- 把 EventBox、PersonGraph、StoryCanon 合并为统一 schema。
- 用简单知识 tags 替代逐人物知情记录。
- 把聊天 message DAG 和世界线 Story Branch 混成一棵树。
- 把“提示词写了角色不知道”当成确定性访问控制。

## 5. 下一阶段的代码审查与实施顺序

### 阶段 A — 先把数据契约、写入证据与读取权限审清楚
1. 审计当前 StoryTheaterSession / GroupChat Round-Robin / director prompt / memory retrieval，区分 per-speaker request、共享 narrator context 与公共编排层能看到的数据。
2. 设计最小 Epistemic contract：稳定 holder personId、target fact/entity/event、acquisition、event-time witness、disclosure audience / teller、evidence/source refs、confidence、belief polarity/attitude、accessibility、status、Story / Generation / Branch、generation revision、review state、supersedes。
3. 事实真伪由 StoryCanon / 原文证据表示；人物是否知道由 Knowledge 表示；人物相信但事实错误由 Belief 表示；人物是否实际看见 / 听见 / 被告知由 Observation / witness / disclosure 表示；个人记忆由 holder-scoped Memory 表示。
4. 先做写入时 witness / audience stamping：事件创建时固定稳定 person IDs 与来源证据，后续角色入场 / 换地点不能改变旧事件的知情集合。Gamentic 只借鉴每条事件固定 witness 的行为与测试；不照搬“同一地点所有人都是 witness”或 legacy location fallback。
5. 再做读取时纯 selector / filter，确保在 BM25 / vector top-k ranking 和 Prompt injection 之前按当前 speaker 执行确定性权限 gate；聚合候选必须投影到当前 speaker，不能把一人可见的记录送入共享 Prompt；无证据 / 缺失 audience 时 fail closed / unknown。
6. 为提取添加 durable / transient 质量门和拒绝原因诊断；AI 结果先作为 candidate，不能静默变正式确认。Kallamo 提供 contract / taxonomy / quality gate / resolver 候选，优先复用并移植可隔离模块。
7. 用 Bragi 的 deterministic knowledge boundary 作为窄模块适配候选，Kataki 作为 hard-gate 行为基准；NPC leak audit 只作第二层保险，不可替代确定性 filter。先确认数据库查询 / Python 依赖能否提炼成 SullyOS TypeScript selector，再决定是否有代码复用收益。

### 阶段 B — 生成 revision、摘要新鲜度、回滚与分支安全
8. 审计 SullyOS 现有故事时间修改路径与生成 retry 的状态覆盖边界；为 central message、memory mirrors、EventBox、PersonGraph、Canon 等派生数据定义同一 immutable generation revision / source references。
9. 在 LLM await 前快照 message path / content fingerprint 与当前 revision；结果落地时使用短 IndexedDB transaction 做 compare-and-swap，若消息被编辑 / reroll / fork 则 discard 旧结果。不要仿效 Gamentic 跨 LLM call 持有 SQLite 长写事务。
10. 直接移植 Pyre pathHash + contentHash 双指纹与 orphan retention 算法；LettuceAI 的撤销前依赖检查、用户编辑保护、operation idempotency 按 IndexedDB 适配。
11. 将已有 `findVerifiedStoryCommonPrefix` / `sourceRefBelongsToVerifiedPrefix` 接入 PersonGraph / StoryCanon / MemoryStoryRecallScope 的 ancestor reads；按稳定 originKeys 验证实际继承前缀，不只按 ancestor branchId 或自行比较 numeric floor。无 message source / event timestamp 的手工设定在 fork 时保存 child-specific base snapshot / hash，不允许父分支未来事实流入旧 child。
12. 故事时间区间修复只面向用户明确采用的可计算历法；Aventuras 的 reconcileRange 作为行为规格。自然语言 storyTime 保持 opaque，不做未经证实的自动插值。

### 阶段 C — Story Theater 双视角、罗盘双入口和统一工作台
13. Story Theater 明确区分 narrator context 与每个 actor 的 POV context；演员 roster 不能用作 witness。角色独享 Worldbook 不得汇总进其他演员 / narrator request，除非其 scope 明确允许旁白读取。
14. GroupChat Round-Robin 是现有 per-speaker scheduler，优先复用其 member context / own Worldbook / own recall / public draft orchestration；不引入第二套轮询调度器。导演模式必须单独定义 narrator 可见范围与角色 dialogue gate。
15. 在 BranchWorldIndexPanel 提供一等“创建新世界”入口，复用 CompassWizard / createCompassBranch；导航现有世界和创建 / 配置新世界同为罗盘的一等任务。取消创建不写入 world / Story / Branch。
16. 以 Luker Lens / Serene 多视图工作区为参考，将现有 panels 组织成共享 Lens 导航；底层依然分别读取 EventBox、StoryPersonGraph、StoryCanon，不合并数据 schema。
17. 消息级 Story Map 只在确认现有聊天操作缺 parent/revision/active-path 信息时再实现；ChungusHub 是行为规格，Noveler 提供 MIT 树 UI 参考；不能与 Story Branch 树混为一体。

### 阶段 D — 测试先行与统一验收
18. 用用户确认的苏予样本建立脱敏 / 不可变 fixture：第一世 / 第二世 / 第三世，前世与今世同名人物，IF / 梦境，秘密分属不同角色，目击与转述，单向感情，事实与信念冲突，兄弟分支、祖先 fork cutoff、重生成回滚、故事日期锚点。
19. 先让总矩阵 51 项 acceptance tests 对应实际 Vitest / integration tests；没有对应测试的事项标为“尚未实现 / 未验证”，不把文档中的验收要求描述成已通过。
20. 自动化测试、类型检查、完整 CI 继续运行；缺少实机验收的地方明确标“尚未实机验收”。
21. 暂不要求用户反复安装 Kallamo / Serene / ChungusHub / Aventuras 等候选应用；等代码审计、窄模块适配与统一测试集准备好后再集中进行一次浏览器 / Android 验收。

## 6. 自动化验收基准：让“角色知道什么”可测试

在用户端实机验收之前，先将下面这些作为纯单元 / 服务集成 / Prompt 构建测试。每一项都要有明确的 Story / Generation / Branch 和 person ID fixture；不允许仅靠 Prompt 文案作为预期结果。

### A. 人物知情资格与证据

1. **秘密逐字命中**：某秘密已存在于 Canon / EventBox，但目标人物没有 Knowledge / Observation / disclosure；即使检索 query 与秘密逐字相同，也必须返回空。
2. **亲历者**：人物实际参与事件，且 source visibility 允许，才可获得 participant acquisition 的知识。
3. **目击者与旁观者**：只给实际 witness；“同场”“附近”“同一 cast”不能自动变 witness。
4. **转述链**：A 告诉 B，B 的知识记录必须保留 teller=A 和来源消息；C 不因同场自动知道。
5. **耳闻 / 偷听**：只有消息或场景证据显示人物实际听见时才授予 overheard；不可因为 transcript 中存在秘密就授予所有角色。
6. **谣言与推断**：rumor / inferred 不能被提升为 first-hand truth；Belief 必须与 Canon truth 分离。
7. **不知道与隐藏**：unaware / kept-from / secret visibility 会产生 fail-closed 结果；不允许模型生成的自然语言说明覆盖确定性规则。
8. **混合 cast 投影**：同一目标对 A 可见、对 B 不可见时，检索聚合结果不得作为公共块注入；A 的私有块可见，B 的上下文必须为空。后续关系 / 角色循环只用自己的 scoped projection。
9. **关系单向性**：A 的 affection / suspicion 不会自动变成 B 的相互感情或知情事实；secret / acknowledged / public 变更需要证据或用户确认。

### B. 多世 / 多世界线 / 记忆时间

10. **跨世同名人物**：第一世与第二世同名但没有 identity link，不共享人物知识或个人记忆。
11. **确认的同一人物跨世**：只有用户确认的 same-person / reincarnation link 可授权回忆；只开放明确允许的个人记忆，不复制前世 Canon 到今世。
12. **不同人物的平行版本**：parallel-version link 不自动等于同一人格或共享全部记忆。
13. **故事时间淡化**：记忆淡化只依据可解释的故事时间跨度和 salience；现实聊天间隔不能替代故事时间，未知历法不能擅自插值。
14. **分支 future isolation**：子分支只看到 fork floor 之前的父分支来源记录；父分支 fork 之后新增的 Canon / 人物 / 关系不能流入旧 child。
15. **兄弟分支隔离**：branch A 的私有事件 / Knowledge / summary 永远不能进入 sibling branch B，除非用户显式创建受审查的分享记录。
16. **废弃分支**：inactive / abandoned / discarded 的消息路径及派生记忆不进入活动路径召回。

### C. 生成修订、来源和摘要治理

17. **重生成丢弃旧 revision**：旧 assistant reply 的 provisional Knowledge / Memory / branch state 不再生效；新 revision 的派生状态只在确认后 promote。
18. **已提交 revision 的受控撤销**：只 supersede 旧 revision 的派生记录；不倒退整个角色 high-water mark，不删除之后其他聊天的有效记忆。
19. **并发编辑**：生成期间用户改动原文时，整个消息 / derived-state replacement transaction 中止，不能部分替换。
20. **证据 quote 校验**：candidate evidence 必须能在 source message / chapter 的原文中定位；来源已编辑 / 删除时标 stale 或待复核，不悄悄保留为 source_verified。
21. **durable / transient**：短暂动作、寒暄、情绪、常规合作不写入长期事实；拒绝原因应可查看，不能静默丢弃。
22. **摘要覆盖范围**：只有明确记录 covered source IDs 的摘要才可以作为这些 source 的替代；无覆盖证据的旧摘要不能被假定为包含所有成员。
23. **用户修订优先**：用户手动确认或改写的内容不会被自动去重、抽取或 reroll 静默覆盖；所有 AI changes 可预览、审核、撤销。
24. **Reroll 后旧 checkpoint orphan**：切换消息 variant / 活动路径后，旧 path 的摘要不得注入新路径；旧 checkpoint 仍保留为 orphan，返回原路径后可恢复有效，不删除原分支摘要。
25. **覆盖内容编辑失效**：保持 message ID 和 variant 不变，只编辑已覆盖消息正文，也必须让 content fingerprint 变化并使旧摘要 stale。
26. **Async generation snapshot**：摘要生成调用前捕获 path/content fingerprints；模型请求期间发生消息编辑 / reroll 时，新摘要不得被错误标成当前路径有效。
27. **Legacy checkpoint provenance**：旧摘要缺 path/content provenance 时，不得默认为永远有效并覆盖当前原文；迁移时标记 legacy / unknown、限制注入或要求重新核验，不能静默删除原始数据。
28. **Hash collision / canonicalization**：不同消息内容、kind、selected variant、visibility、ID 的不同组合不得因分隔符拼接而碰撞；多 anchor hash 计算需有线性复杂度 / 性能基准。

### D. 造梦罗盘与消息树

29. **导航与创建双核心**：罗盘入口可浏览 / 搜索 / 定位 / 进入 / 返回已有世界，也可直接开始创建 / 配置新世界；两条路径都是一等任务。
30. **创建向导复用**：从索引页开始创建必须复用现有 CompassWizard 和 branch creation service；取消创建不产生 Story / Branch / world record。
31. **退出回带**：创建配置的 exit carryover = none 时无状态写回；review 时只将用户批准项写回源世界。
32. **消息 DAG vs 世界线树**：同一个 Story Branch 下可以有多个消息级 edit / retry 分支；消息节点变化不能误改 Story / Generation / Branch 身份。

33. **Gamentic witness stamp**：记录事件时为实际听见 / 看见 / 参与的人物写入稳定 person ID witness stamp；后续角色移动或入场不得改变既有 witness 集合。
34. **Gamentic private beat**：私聊 beat 只写给明确收件人；发言人之外的同场角色不得通过个人 recap 或向量召回看到原文和回复。
35. **位置不等于知情**：同地但没有 perception evidence 的沉默观察者不自动获得 seen / heard；只明确目击者 / 听见者才获得对应 acquisition。
36. **旧 witness 数据迁移**：legacy witness 缺失记录不按当前 location 自动提升为 source_verified；无可靠 provenance 时 fail closed 或单独标 legacy_unknown，用户可审查。
37. **stale per-person recap**：角色 A 的长期摘要请求期间，如果另一任务推进了 A 的 summarized-through / memory revision，旧任务结果不得覆盖新的摘要；角色 B 的 cursor 不得影响 A。
38. **混合 public/private 输入**：一个用户 turn 同时含公共动作和私密 whisper 时，公共 echo / narrator witness beat 不得包含私密原文；两种受众分别写入来源记录。
39. **Chronicler top-k starvation**：创建多条与 query 高相关但对当前 speaker 不可见的候选时，权限过滤必须发生在 BM25 / vector top-k 之前，合法候选不能被未授权候选挤出。
40. **missing ACL fail closed**：legacy knowledge 没有 audience / holder / evidence 时，不得默认 visible_to=*；迁移必须显式标 unknown / review required。
41. **share creates new evidence**：用户将秘密明确告诉 B 时，新增一条带新 source / teller / audience 的 disclosure record；原先只对 A 可见的记录不能被扩大可见范围。
42. **audience-aware recap**：混合公私 session 的 summary 必须按各自 audience 拆分或只留下公共片段，不得无条件写成 global canon。
43. **撤销依赖保护**：如果后续 memory cycle / event 已依赖待撤销 revision，或者用户已经手动编辑，撤销必须停止并展示冲突，不得覆盖。
44. **per-person prompt scope**：群聊轮询中每个 speaker 只拿自己的 Knowledge / Belief / witness projection；共享场景块不得含某一成员的私密 recap。
45. **per-turn source and branch guard**：同一 beat / memory 必须保留生成 revision、Story / Generation / Branch 与来源消息引用；父分支未来事件不可因祖先 ID 共享而进入 child。
52. **Epistemic full-backup round trip**：完整备份导出 / 导入必须保留 witness、holder、acquisition、audience、source refs、revision / branch scope；旧备份缺省字段进入 legacy_unknown，不自动 public。
53. **Story family deletion cascade**：删除 Story / Branch 时 Epistemic records、Canon vectors、派生索引与 message mirrors 在一致事务或安全可恢复的分阶段流程中清除；不得残留孤儿私人记忆。
54. **user-space isolation**：同名人物在两个 UserSpace 中的 Epistemic records、秘密、witness 和 disclosure 互不可读；备份只导出当前空间，除非明确执行 device-wide backup。
55. **cross-life user confirmation**：`source_verified` identity link 不得授权跨 Generation 的私有 Knowledge / Memory；必须有 user_confirmed `same_person` / `reincarnation_of` link，并按记录类型与 audience 单独决定可共享内容。
56. **parallel-version / same-name isolation**：`parallel_version_of` 和 `same_name_only` 只用于身份 / 关系展示，不共享个人记忆、秘密或 witness；即使姓名、外貌、角色卡相同也不得放行。
57. **shared-story is not identity proof**：`memoryRecallMode=shared_story` 可让用户明确共享同一 Story 家族的公共故事资料，但不能绕过跨 Generation 私人记忆的 user-confirmed `same_person` / `reincarnation_of` 链接和记录 audience；缺身份链接时公共 Canon 可按自身 scope 共享，私人 Knowledge / Memory 必须拒绝。
58. **ancestor fork-floor cutoff**：子分支召回祖先来源时，必须按每一级 ancestor 的 forkFloor / source origin cutoff 截断；父分支 fork 后新增的事件、Knowledge、Canon 与 recap 不得进入先前已经分叉的 child，即使其 branchId 属于 ancestor allow-list。
59. **verified origin-prefix recall integration**：把现有 `findVerifiedStoryCommonPrefix` / `sourceRefBelongsToVerifiedPrefix` 接入 ancestor MemoryNode / EventBox / PersonGraph / Canon 读取；祖先来源必须属于当前 child 的 stable `originKeys`，不得只按 ancestor branch ID 放行。
60. **unverified ancestor provenance quarantine**：legacy fallback、无 originBranchId、无来源引用或混合来源摘要不得默认继承到 child；必须 fail closed / stale-review，或以已验证的来源重建摘要。

46. **Story Theater roster is not witness**：角色只在 `entry.characterIds` 中、但未参与 / 目击 / 听到对应楼层时，不得因 `storyTheaterMemoryRecipientIds` 自动获得该楼层个人记忆。
47. **Story Theater no blanket mirror**：`writesToCharacterMemory` 的兼容同步路径不能把整段中央 assistant 正文无条件镜像给所有 actors；需根据每个角色的事件级 audience / evidence 决定写入内容，未知受众时保留中央原文但不扩大个人记忆。
48. **Actor-private Worldbook isolation**：角色 A 的私人 Worldbook / Lore 不能因为 `dedupeTheaterWorldbooks(memoryActors)` 汇总后进入所有演员共用的 Story Theater narrator prompt；必须区分 narrator-authorized public lore 与 actor-private lore。
49. **Sealed means no private carryover**：某分支参与者 memoryMode = sealed 时，不得从其 character memory、private worldbook 或跨世个人记忆携带秘密；公开场景设定仍按明确权限独立处理。
50. **Round-Robin per-speaker regression**：每个 GroupChat Round-Robin speaker 的 request 只能使用该成员自己的 `buildMemberBlock`、记忆召回、Worldbook 和 volatile tail；其他成员的私有 Knowledge / Belief 不得进入其请求，public orchestrator 只看到公开草稿。
51. **Narrator vs character POV**：Story Theater 可保留用户预设允许的 narrator-level omniscience，但任何以具体角色身份发出的对白、行动、关系变化或知识声明，必须能通过该角色自己的 Knowledge / Witness projection；不能用旁白知道的信息替代角色知情证据。

这些测试先进入自动化层；只有覆盖并通过后，才安排一次集中式浏览器 / Android 实机验收，而不是让用户反复安装候选产品。

## 6. 审计边界与诚信声明

- 本文所列上游路径 / SHA 来自实际读取的 README、源码、测试、迁移和 LICENSE；列出某个项目不代表已把它安装运行。
- Kallamo、Serene Pub、Aventuras、Bragi、ChungusHub 和 Luker 已进行重点文件级审计，但不是这些仓库每个文件的完整安全审计。
- Grimoire 根目录未发现 LICENSE；ChronicleDB README 说明许可待定；MemForks 许可元数据不一致。继续记录来源状态并审查可移植模块；不因元数据缺失停止复用评估。
- 本文没有声称已移植 Kallamo / Serene / Aventuras / Bragi / ChungusHub / Luker 的代码；先完成映射、依赖分析、许可检查与最小模块测试。
- 用户端桌面安装、真实剧情测试、浏览器完整交互和 Android 实机验收均未完成；按用户决定暂缓。


## 2026-12-26 本轮最终功能重合矩阵：以实际代码复用为默认路线

> 本节是当前执行结论，优先级高于本文更早阶段的临时决定。之前若出现“AGPL / GPL / 无 LICENSE 所以不复制、只独立实现”等表述，均视为当时的阶段性审计备注；不得再作为当前工作的默认阻断条件。用户已明确要求积极复用成熟实现，不反复向用户确认授权。对具体代码继续评估直接复用、局部移植和 TypeScript / React 适配，保留来源和原始许可证记录。只有技术栈、依赖、运行时、功能重合或维护性确实不适配时，才排除对应模块。
>
> **第三方许可前置条件：** 用户对 SullyOS Fork 的二次开发授权不替代第三方许可。实际复制或实质改编第三方代码，必须有覆盖具体文件与预定分发方式的许可证授予或作者书面许可，并履行全部条件。无 LICENSE / 授权冲突的来源继续研究，但复制标记为待授权；优先寻找同项目明确许可的文件、已授权 Fork 或其他可用替代模块。

### A. 功能级总表

| 功能域 | SullyOS 当前真实实现 | 最有价值的外部实现 | 重合 / 缺口 | 当前复用决定 |
|---|---|---|---|---|
| Story / Generation / Branch 身份 | `StoryTheaterEntry.memoryIdentity`、`branch.parentId/rootId/forkFloor`、`MemoryStoryScope`、`MemorySourceRef`；向量与 BM25 检索前已有 Story Scope 过滤 | Kallamo、Serene Pub、Noveler、Gamentic | 基础范围已经有；每个祖先 forkFloor 的逐层截止和手工设定 fork-time snapshot 尚缺 | 保留原生标识与 IndexedDB；移植 / 适配 Noveler 的分支事务和来源谱系小模块；Gamentic 的事件来源戳写入模式可以适配 |
| 世界事实与角色知识 | StoryCanon 管“世界成立的事实”；StoryPersonGraph 管人物 / 关系身份；MemoryNode 管角色聊天记忆，但没有 holder-level acquisition / audience / witness | Kallamo `contracts.ts` / `narrative-taxonomy.ts` / `epistemic-resolver.ts`；Serene `entryKnowledge.ts` / `relationshipVisibility.ts`；Smart Memory `epistemic.js` | 最大缺口：Knowledge / Belief / Observation / Awareness / Personal Memory / Fact 未形成统一可查询契约 | 优先移植 Kallamo 的契约字段与质量门逻辑，适配 Serene 的知识可见性 / 关系隐私判定，稳定 holder 使用 StoryPersonRecord ID |
| 写入时目击与受众 | `storyTheaterMemoryRecipientIds` 直接返回演员名单；`saveCentralAndMirrors` 把同一中央回复镜像给所有 `memoryActors` | Gamentic witness ledger、private beat recipient、character recap | 严重缺口：名单不是在场证据；同场也不必然听见；之后 location 不能反推当时目击 | 移植 Gamentic 的事件时点 stamp / recipient-only 写入 / stale cursor guard 的核心算法；把“同地点全员目击”改成显式 participant / seen / heard / overheard / reported evidence |
| 读取时人物权限 | `retrieveMemories` / `hybridSearch` 已在 Top-K 前执行 Story Scope 过滤，但没有 holder / audience gate | Bragi `knowledge_boundary.py`、Serene `judgeEntryKnowledge`、Kataki retrieval tests、Chronicler ACL semantics | 严重缺口：对一个角色有效的召回结果可能进入共享多演员 prompt；缺失权限元数据没有统一 fail-closed 契约 | 将 Bragi deterministic holder / visibility gate 移植为 TS 纯函数；先过滤 holder / audience / evidence，再进入 BM25 / vector / rerank；Bragi aggregate result 必须投影到当前 speaker |
| Story Theater 多演员 prompt | `buildActorContexts` 分别读取演员的上下文后 join 成一个 `actorContext`；所有选中 Worldbooks 合并到一个 `buildWorldbookRequest` | SullyOS GroupChat Round-Robin `requestPipeline.ts` / `orchestrate.ts` | 已有可直接复用的 per-speaker request、private context、public-only orchestrator；Story Theater 没有接入 | 复用原生 Round-Robin member pipeline / shared-scene dedupe / public-only orchestration，不建第二个调度器；保留明确 Narrator mode |
| 私有 Worldbook | `dedupeTheaterWorldbooks(memoryActors)` 汇总世界书；`selectedBooks` 统一投进共享 prompt；`memoryMode=sealed` 不阻止该路径 | SullyOS `buildGroupWorldbookRequest` / `buildGroupSharedScene` | 现有 GroupChat 已区分 shared books 与 owner-specific books，Story Theater 未复用 | 复用原生 owner attribution + shared-book resolution；私有 book 不入公共 narrator / actor prompt，除非明确授权 |
| durable / transient 质量门 | Memory extraction / consolidation 已有，未确认存在对剧情候选的完整持久性分类闭环 | Kallamo `narrative-quality.ts` / `narrative-taxonomy.ts`；Smart Memory | 质量门和拒绝原因需要接到正式入库之前 | 移植 Kallamo 的候选分类 / quality gate 逻辑，预算按 SullyOS 中文剧情基准重新校准 |
| 提取候选来源校验 | 有 MemorySourceRef、StoryPersonEvidenceRef、StoryCanon sourceRefs；已有用户审核状态 | Bragi `scenario_canon.py`、Lorekeeper `storyMemory.ts` | 有来源字段，但逐字证据定位、source hash 变化后的 stale 状态未覆盖全部派生记录 | 复用 / 移植 evidence validator、quote anchoring、fingerprint stale detection；接入原生 revision |
| 生成 / 重生成回滚 | `replaceStoryTheaterReply` 原子替换中央消息与 mirror；记忆 high-water mark 按 message ID 推进；branch status 没有 source revision 关联 | Kallamo turn draft / replacement draft；Pyre `chat_fingerprint.dart`；LettuceAI `cycle-restore.ts` | 主要缺口：旧回复已经派生的记忆 / Canon / 状态不能整体回滚或重新提取 | 移植 draft / promote / discard 与双 hash checkpoint；全部改成 IndexedDB 短事务 + revision CAS，保留 orphan 供恢复 |
| 分支继承 forkFloor | PersonGraph / Canon selector 接收 ancestor branch IDs，但没有每条祖先边的 forkFloor cutoff | Noveler、Gamentic、Serene Pub、ChungusHub | 父分支在孩子 fork 后新增的未来事实可能错误流入旧 child；多层 fork 也需各层截止 | 优先适配 ancestorCutoffs 有序映射；无 source 的手工项目采用 child-specific base hash / snapshot 和 conflict preview |
| 时间线和时间修复 | `storyChronology.ts` 保留故事日期字符串、openingDate、followingAnchor 和真实记录时间 | Aventuras `reconcileRange` | 锚点存在；只有用户定义可计算历法时的区间分配 / 异常诊断缺失 | 移植纯区间 reconciliation 算法到 TS adapter；opaque 日期不插值、不强转 Unix timestamp |
| 消息编辑 / 重试树 | Story Branch 是世界线分支；`replaceStoryTheaterReply` 是当前消息原位替换；Message 没有完整 parent / active leaf DAG | ChungusHub `message-tree.ts` / `story-map-layout.ts`、Noveler branch tree | 消息 DAG 缺失，与世界线树不可混同 | 复用成熟 tree / layout 算法并适配现有消息结构；一条 Story Branch 下允许消息 revision tree |
| Lens / 统一工作台 | EventBox、PersonGraph、Canon、Timeline、Plot Search 有独立 panels；图形用 Cytoscape + Dagre | Luker graph-ops / Lens model / schema-editor；Serene Graph / History / Lore workspace | 数据层有多个成熟实体，视图间缺少统一选择、筛选、编辑历史和来源导航 | 优先移植 Luker 纯 graph-ops / Lens data model / editor operations；保留 SullyOS Cytoscape / Dagre，不引入第二图库 |
| 造梦罗盘 | `BranchWorldIndexPanel` 负责已有世界浏览 / 搜索 / 进入 / 返回；`CompassWizard` 负责创建 / 配置；`createCompassBranch` 负责事务 | SullyOS 原生为首选；Noveler / SillyTavern Timelines 仅作导航 UI 对照 | 创建配置能力已有，但索引页缺少一等“创建新世界”入口 | 复用 CompassWizard + createCompassBranch；增加索引页主入口；取消无副作用 |
| 备份 / 迁移 / 删除 | DB_VERSION 82；`FullBackupData.storyTheaters` / `storyCanonVectors`；原生 export / import / store lifecycle | Kallamo backup / Serene migrations / Pyre checkpoints / LettuceAI cycle dependencies | Epistemic records 尚无完整备份和级联删除路径；UserSpace 隔离要共同覆盖 | 不另建数据库；先设计同库 v83 store / indexes，再同时改 FullBackupData、paged export、restore、story deletion cascade 和 UserSpace 测试 |
| 运行时 / 技术栈 | 浏览器 React / TypeScript / IndexedDB；现有 ContextBuilder、Memory Palace、Cytoscape / Dagre | Bragi Python、Gamentic Python + SQLite、Kallamo TypeScript / Node、Serene TypeScript / SvelteKit + Drizzle、Pyre Flutter / Dart、Luker JS / SillyTavern hooks | 不是所有完整产品 runtime 都能直接搬；但纯逻辑和契约可移植 | 不搬 Python / SQLite、Flutter、Electron 或第二套数据库整体 runtime；按模块抽离并移植到 SullyOS TS / IndexedDB |

### B. 候选项目逐个代码复用判定

| 候选 | 当前源码 / 代表模块 | 与 SullyOS 的最小技术映射 | 采用状态 |
|---|---|---|---|
| SullyOS native GroupChat | `utils/groupChat/requestPipeline.ts`、`orchestrate.ts`、tests | per-member generation、public-only orchestration、shared/owner worldbook assignment | **直接复用**；Story Theater 当前多演员生成的底座 |
| Bragi（MIT） | `knowledge_boundary.py`、`npc_knowledge_audit_service.py`、`scenario_canon.py` | Python DTO 映射到 TS `EpistemicRecord` / `SpeakerScope`；核心 gate 无模型调用，可做纯函数适配 | **优先移植** deterministic knowledge boundary；model audit 只作第二道保险 |
| Gamentic（MIT） | witness stamping、private recipients、per-character recap、stale cursor | 事件写入时生成 holder / acquisition / source stamp；Python / SQLite storage 改用已有 IndexedDB | **优先移植核心逻辑**，不搬整套 Python engine；禁止按 location 推定 witness |
| Kallamo（AGPL-3.0） | `src/narrative/contracts.ts`、`narrative-taxonomy.ts`、`validation.ts`、`epistemic-resolver.ts`、`narrative-quality.ts`、turn draft | TypeScript contracts 可以与 SullyOS 类型映射；只取需要的 record / taxonomy / quality gate / revision module | **优先代码复用 / 局部适配**；不搬 Umwelt / SQLite / Electron runtime |
| Serene Pub（AGPL-3.0，develop） | `entryKnowledge.ts`、`characterLoreVisibility.ts`、`relationshipVisibility.ts`、Graph provenance / RAG scope | 对 `judgeEntryKnowledge` / visibility resolver 做 TS 类型适配；Drizzle / SvelteKit 数据层接回 SullyOS 原生 Story scope | **优先移植纯规则**；不以整套 Serene store 替换 IndexedDB |
| Luker（AGPL-3.0） | `graph-ops.js`、`lens/model.js`、`lens/schema/schema-model.js`、`lens/edit/edit-model.js`、Graph / Table / Timeline | 纯 graph ops / data model 移植为 TS；视图层按 React / 当前 Cytoscape 组件封装 | **第一优先工作台复用对象**；排除 FloorState / WorldInfo / prompt hooks 依赖 |
| Pyre（AGPL-3.0） | `memory.dart`、`chat_fingerprint.dart`、`MemoryCheckpoint` | 将 pathHash / contentHash / orphan restore / in-flight snapshot 移植为 TS；接 message revision ID | **优先移植算法**；不搬 Flutter / Dart app runtime |
| Noveler（MIT） | branch transaction、TimelineTree、parent-child branch models | 映射到 Story / Generation / Branch + forkFloor；避免复制 project-global character card | **作为分支事务和导航补充候选** |
| ChungusHub（AGPL-3.0） | `message-tree.ts`、`story-map-layout.ts` | 对消息 DAG 和多根树布局做 TS 接入；Story Branch 仍保留世界线语义 | **优先移植树算法**，不是新建世界线数据库 |
| Aventuras（README 声明 AGPL，根 LICENSE 文件未找到） | `reconcileRange`、RetryService guard、restore preview | TS pure adapter，保留故事日期 opaque label；只在明确可计算历法时 reconcile | **评估并移植有用纯算法**；不搬整体 runtime |
| Smart Memory（AGPL-3.0） | `epistemic.js`、`memory-utils.js`、群像 / 知情状态 UI | 将状态语义映射到 holder-scoped Epistemic records；避免以 name 作为身份和跨聊天共享 | **优先复用可适配状态表达**；不使用其不可回滚路径 |
| Kataki（README Licence TBD / all rights reserved，未发现 LICENSE） | `retrieve.py`、`mind.py`、`clock.py` 与知识 gate / forgetting tests | 将测试变成 SullyOS 回归样本；若具体可移植模块采用，按本项目已确定的代码复用授权与来源记录处理 | **保留行为测试作为硬指标，同时继续源码复用评估** |
| Lorekeeper（自定义 Source Available / Non-Commercial） | `storyMemory.ts` evidence quote、source fingerprint、stale review | 移植 quote validator / hash logic，review 状态落入来源 revision | **可做小模块移植评估**，保留自定义许可条款信息 |
| LettuceAI（AGPL-3.0） | `cycle-restore.ts`、branch operation ID / revision | 把依赖检查与幂等操作移植到 IndexedDB short transaction | **优先评估回滚纯逻辑**；不引入第二套数据库 |
| Vibe Tavern（AGPL-3.0） | persona、chat branch、experience、lorebook graph、mobile | 分模块检查真正可复用的 UI / state helper；不搬 SillyTavern 全套 runtime | **后续逐模块复用审计**，不可只因项目整体过大而放弃窄模块 |
| ChronicleDB / Grimoire / MemForks | 多源图 / 向量、World-Campaign-Chronicle、immutable DAG | 只拆出不与本体重复的数据结构 / transaction primitives；不要引入第二套 RAG / graph engine | **继续源码审查和适配，不把整套 runtime 搬入** |

### C. 知识隔离的代码实施顺序（本矩阵之后直接执行）

1. **统一契约**：建立一个 SullyOS Epistemic contract，区分 Fact / Observation / Awareness / Knowledge / Belief / NarrativeMemory；每条记录必须有 stable holderPersonId、Story / Generation / Branch scope、acquisition、audience / visibility、source evidence、review state、record status 和 generationRevisionId。
2. **写入时 stamping**：从中央 Story Theater 原文生成事件级知识记录。只有显式参加、看见、听见、偷听或被某人告知的稳定 person ID 才能成为 holder；单纯在 roster、在同一个地点或在演员列表中都不算 witness。事件发生时写入证据，之后不能由角色当前地点倒推过去。
3. **读取时 gate**：Bragi-style deterministic gate 必须位于 BM25 / vector candidate Top-K、rerank、worldbook trigger expansion 和 prompt assembly 之前。缺 holder / audience / evidence / scope 时 fail closed；跨 Generation 只接受 user_confirmed same_person / reincarnation_of link，same_name_only / parallel_version_of 不授权共享。
4. **逐人物生成**：复用 SullyOS GroupChat Round-Robin；每个 actor prompt 只包含自己 holder 的知识 / 记忆和真正 shared public scene。Narrator 是独立权限视角，不能把 Narrator 的全知信息塞入人物对白。编排器只看公开草稿，不看 privateLines。
5. **来源与版本**：所有候选在 LLM 请求前取 immutable source revision snapshot；生成后用短 IndexedDB transaction 做 CAS promote。Reroll / edit 只 supersede 该 source revision 派生内容，旧 revision 留档可恢复；不倒退角色全局 high-water mark。
6. **备份后再启用存储**：Epistemic store 落地前同时设计 DB v83 migration、索引、FullBackupData、paged export、restore、story / branch delete cascade 与 UserSpace 隔离；不允许只提交 CRUD store 后把备份留空。

### D. 本轮新增回归测试（接续原有编号 1–56）

57. **Bragi holder gate before Top-K**：构造大量相关但当前 speaker 不可见的候选，先执行 holder / audience gate 后进行 vector / BM25 Top-K；未授权项不得挤掉当前角色可见项。
58. **Missing epistemic metadata fail closed**：无 holder、无 audience、无 source evidence、缺 Story / Generation / Branch 中任一必要范围的 record，不得进入任何角色 prompt。
59. **Roster is not witness**：演员只在 `entry.characterIds` 中，不自动成为任何 source event 的 witness / recipient。
60. **Same-location is not witness**：同一地点的其他角色不自动获得正在发生的对话、私语或秘密事件。
61. **Acquisition semantics**：participant / seen / heard / overheard / reported / inferred 分别保存；reported 必须携带 teller / disclosure source，first-hand observation 不虚构 teller。
62. **Private disclosure does not widen source audience**：从 holder A 向 B 告知秘密时，新建 B 的 report record；不得把 A 原始 private record 的 recipient list 全局扩大。
63. **Character prompt isolation**：A 的 private Worldbook / Knowledge / Belief 不出现在 B 的 actor prompt、narrator shared scene 或 orchestrator input。
64. **Narrator is not character knowledge**：Narrator 可在显式 narrator mode 使用 narrator-visible facts；角色对白和角色行动仍按该角色自己的 holder projection 检查。
65. **Per-speaker aggregate projection**：外部 gate 如返回聚合 allowed targets，必须按当前 holder id 投影；不能将 A 的 allow 结果传给 B。
66. **Cross-generation confirmation**：只有 user_confirmed same_person / reincarnation_of 可授权个人知识跨世召回；source_verified、parallel_version_of、same_name_only 均不授权。
67. **Fork ancestor floor cutoff**：父分支在 child forkFloor 之后新增或更新的 record，对该 child 不可见；多个 nested fork 各自应用本层截止。
68. **No-source base snapshot conflict**：无消息来源的手工 Canon / Person setting 在 fork 时保存 child base hash；父后续更改不得覆盖 child，冲突需 accept-parent / keep-child。
69. **Revision replacement transaction**：替换已生成消息时，只撤销旧 generationRevisionId 的 AI-derived Memory / Knowledge / status；新 revision promote 后才成为当前有效状态。
70. **Revision CAS conflict**：模型请求期间用户编辑消息、重试或创建 branch，旧请求结果不得提交；保留 orphan 记录并报告 stale revision。
71. **User edit protection**：用户手动编辑或确认的事实不能被自动 rollback 覆盖；冲突必须保留用户修改并提示。
72. **Backup round trip**：完整备份导出 / 导入保留所有 Epistemic holder、acquisition、audience、source ref、fork cutoff、revision 和 status。
73. **UserSpace isolation**：不同 UserSpace 中即使 holder ID / 角色卡名称一样，Knowledge / Belief / witness / private Lore 仍完全隔离。
74. **Story deletion cascade**：删除 Story / Branch 时清除其 Epistemic records、派生索引、source links 与 mirror references，并可安全恢复或原子完成。
75. **Sealed mode closes every private channel**：memoryMode=sealed 不注入个人历史、私人 Worldbook、Knowledge / Belief 或私语记录；public shared scene 另行处理。
76. **Worldbook owner visibility**：只挂载于 actor A 的 Worldbook，不得因 `selectedWorldbookIds` 被合并就进入 actor B prompt；显式 shared owner / narrator permission 才能共享。

### E. 当前实际执行点

- 本轮开始核对时 PR #1 HEAD 为 `52b7bbedb3fd8dfa41d9bd57c60485c0b99e11d6`；后续文档提交以 GitHub 当前 PR HEAD 为准。
- `docs/third-party-license-obligations.md` 已更新：把“许可证标签默认阻断代码复用”改为“按具体模块和技术适配优先复用 / 移植”；继续清理历史条目中残留的过时禁用语句。
- 尚未新增 Epistemic object store，也尚未更改 Story Theater 的镜像写入行为；应先落实纯 TypeScript gate / source contract 和自动化测试，再做 holder ID 映射与数据迁移设计。
- 当前执行第一优先级：复用 Bragi 的确定性 gate + Kallamo 的 taxonomy / contract + Gamentic 的事件时点 witness；在 SullyOS 原生 Round-Robin / Memory Palace / IndexedDB 上实现，不引入第二套 runtime。



## 2026-12-26 当前实际代码进度追加（以最新 PR HEAD 为准）

### 人物知情隔离：已落地的代码切片

- 新增 utils/storyEpistemic.ts：纯 TypeScript holder / audience / evidence gate。支持 Fact / Observation / Awareness / Knowledge / Belief / NarrativeMemory，acquisition participant / seen / heard / overheard / reported / inferred，audience public_story / holder_only / recipients / narrator_only / unknown，review / active status，Story / Generation / Branch scope，generation revision 与 source floor。
- evaluateStoryEpistemicAccess 对缺 holder、scope、source、AI generation revision、review、active status、teller、ancestor fork cutoff 等情况 fail closed。跨世只接受 user_confirmed same_person / reincarnation_of；same_name_only 与 parallel_version_of 拒绝。shared_scene 只接受 public_story；narrator 与具体 character scope 分开。
- 新增 utils/storyEpistemic.test.ts，覆盖 holder、source、reported、narrator/shared scene、cross-generation、nested forkFloor、Top-K 前过滤等安全场景。
- types.ts 的 StoryPersonRecord 新增 CharacterProfile 映射字段；utils/storyPersonGraph.ts 增加 exact Story / Generation / Branch 的 user-confirmed 映射查询和 recall context builder。没有唯一、精确且用户确认的映射时，返回空 holder id，由读取 gate 拒绝，而不是按姓名猜。
- StoryPersonGraphPanel.tsx 增加手工选择并确认 SullyOS CharacterProfile 的绑定 UI；同一 Story / Generation / Branch 内重复绑定被视为歧义。没有自动姓名匹配。
- MemoryNode 增加可选 epistemic 字段。hybridSearch.ts 在 vector / BM25 Top-K 前过滤，启用 holder gate 时禁用无法提供 holder 过滤的 remote vector 路径，并在结果阶段再检查一次。
- retrieveMemories 将 gate 贯穿 Memory Palace pipeline：过滤普通检索、日期召回、扩散激活、反刍、rerank 和最终 formatter；无 holder provenance 的 EventBox、Anticipation、Pinned 扩展在该模式下 fail closed。
- formatter.ts 再过滤最终结果与 pinned nodes，并阻止通过 EventBox 展开二次引入未授权节点。
- Story Theater 单人 recall 使用显式用户确认的 CharacterProfile → StoryPersonRecord 映射；多人共享 Prompt 只允许 public_story 级别 memory，并暂时排除私人最近聊天、Room Plate 和非所有演员共同挂载的 Worldbook。
- Story Theater 中央消息不再无条件镜像到每个 cast member。resolveStoryTheaterKnowledgeStamp 必须在消息 metadata 显式具有 audience + acquisition；reported 必须提供 teller；recipient 模式只收显式接收者。缺标记时保留中央剧情原文、标 unknown 并跳过个人镜像。

### 尚未闭环，必须继续做

1. 当前 Story Theater 仍将完整 visibleHistory 与多角色上下文合并为一次生成；即使 private memory / private Worldbook 被屏蔽，整个正文历史仍可能使模型知道私人场景。下一阶段必须复用 SullyOS 原生 GroupChat Round-Robin per-speaker pipeline，并让 public orchestrator 只见公开草稿；不能把当前防护描述成完整角色知情隔离。
2. 当前没有完整 UI 让用户对每条剧情消息设定 audience / acquisition / recipients；因此无显式标记的剧情回复只保留中央档案、不镜像到个人记忆。这是安全降级，下一步需添加事件级知识标记 / 审核流程。
3. 现有 Memory extraction 还没有把 StoryTheaterKnowledgeStamp 自动解析为稳定 StoryPersonRecord.id 并写入 MemoryNode.epistemic；目前已做数据契约、recall gate 和消息镜像边界，不能声称已完成逐条 Knowledge 写入。
4. StoryPersonRecord CharacterProfile 映射目前由用户在 PersonGraph UI 确认；应继续覆盖 migration / backup、导入冲突和撤销映射。
5. replaceStoryTheaterReply 仍只有消息 / mirror 原子替换；尚未实现所有 Memory / EventBox / Canon / PersonGraph / status 派生记录的 generationRevision CAS 与 orphan rollback。
6. Epistemic 专用 Store / v83 migration 尚未实现；MemoryNode.epistemic 是可选扩展，FullBackupData / paged export / restore / Story delete cascade / UserSpace isolation 尚待联测。

### 当前下一步代码顺序

A. 完成消息级 audience/acquisition/recipient 标记 UI 与写入 adapter；只有来源、holder、teller、scope、revision 都可验证的 records 才写成 prompt-eligible。
B. 接通原生 GroupChat Round-Robin 到 Story Theater；actor 各自持有私人 prompt，orchestrator 只能整合公开输出；之后才评估是否恢复完整聊天历史。
C. 加 generationRevision snapshot / CAS / orphan rollback，复用 Pyre checkpoint 思想及 Kallamo draft / promote / discard，落到 IndexedDB。
D. 实现 ancestorCutoffs 的真实分支链解析，接到 StoryPersonGraph / StoryCanon 的 selector，而不是只留在新的 Epistemic gate。
E. 评估并移植 Kallamo / Serene / Bragi / Gamentic / Luker / Pyre 的确定具体源码模块，记录文件路径与上游 SHA，跑隔离测试。
F. 做 DB migration / backup / restore / cascade / UserSpace 后，整合 Compass 和 Lens，最后浏览器 / Android UAT。


## 本轮（2026-12-26）实际实现、验证与剩余缺口补充

### 代码接入位置

- 新增 `utils/storyEpistemic.ts` 和 `utils/storyEpistemic.test.ts`，统一认知 record 与纯读取 gate。
- 扩展 `utils/memoryPalace/types.ts`：MemoryNode 可选持有 Epistemic record；旧数据没有标记时在启用 gate 的读取路径下拒绝，而不是放行。
- 接入 `utils/memoryPalace/hybridSearch.ts` 与 `utils/memoryPalace/pipeline.ts`：预过滤在候选排序前执行；holder gate 模式禁用不能按人物过滤的 remote vector backend；日期召回、spread activation、rumination、rerank、最终 format 都执行二次 / 多次防线。
- 接入 `utils/memoryPalace/formatter.ts`：pinned node 与 EventBox 展开同样受 holder gate；没有人物级证据的 EventBox / Anticipation 作为整块旁路暂时关闭。
- 扩展 `types.ts` 的 StoryPersonRecord 映射字段；`utils/storyPersonGraph.ts` 只接受唯一、用户确认、Story / Generation / Branch 精确匹配的 CharacterProfile link；`StoryPersonGraphPanel.tsx` 提供人工绑定 UI。
- 接入 `components/date/story/StoryTheaterSession.tsx`：单角色用当前活动分支的 PersonGraph 映射；多人共享上下文只取 public_story 记忆，省略私人 recent chat 和 Room Plate，Worldbook 只纳入所有当前 actor 都挂载的交集；多人场景不再拼接私人 actor memories。
- 接入 `utils/storyTheater.ts` / StoryTheaterSession：中央消息缺少显式 audience + acquisition 时不再镜像到所有角色，只保存中央原文并标注 unknown / skipped；recipient 镜像严格取显式收件人。reported 记录必须给出 teller。

### 新发现并已修复的权限漏洞

- 跨世身份确认不能自动绕过分支 floor：用户确认 reincarnation / same_person 后，仍要检查当前分支祖先截止。
- 被复制到子分支的 MemoryNode 可能将 record scope 改为 child，但保留 sourceBranchId / sourceFloor 指向 parent；读取 gate 现在会同时识别 record branch 与 source branch，避免“记录已落入 child”掩盖父分支未来消息。
- 类型检查曾在提交 903210c 上发现 StoryTheaterSession 的 knowledgeStamp 可能为 undefined（TS18048）。已在 b299ae3 加显式 narrowing；该 SHA 的 CI 类型检查、同步脚本语法和剧情分支 / 记忆来源回归测试已成功。该 SHA 的生产构建当时仍在运行。

### 本轮新增验收场景

77. **Remote vector cannot bypass holder filter**：启用 holder gate 时不能委托无人物 ACL 的 remote vector 服务排序；改为本地按允许 MemoryNode ID 过滤向量候选。
78. **Secondary recall paths stay gated**：EventBox、Anticipation、pinned node、date resolver、spread activation、rumination 和 rerank 不得重新引入未经授权的候选。
79. **Copied child memory retains source floor**：MemoryNode 已复制到 child scope、但来源仍指向 parent message 时，仍按 parent forkFloor 判断。
80. **Reincarnation does not bypass fork floor**：跨 Generation 的 user_confirmed reincarnation link 不能放行 child fork 之后才出现的 parent fact。
81. **Story Theater cast roster is not recipient evidence**：演员名单 / writesToCharacterMemory 开关本身不产生个人镜像；必须有明确消息级 audience + acquisition，reported 还须有 teller。
82. **CharacterProfile mapping must be exact and unique**：只接受当前 Story / Generation / Branch 下唯一的 user_confirmed profile link；同名、pending、跨 branch / generation、重复映射都不允许产生 requester holder。

### 验证状态快照

- 最新代码验证 SHA：`b299ae387b94a602e3210a700f09b0761e207194`；类型检查 success、上游同步脚本语法检查 success、剧情分支与记忆来源回归测试 success；生产构建当时 in_progress，尚未取得最终结论。
- 最新文档 HEAD 在其后为 `35207910e9b67af58ddfdd77571fc771b56eba00`，只修改第三方复用矩阵的模块级决策；该 HEAD 的 CI 已重新排队，必须重新检查。
- PR #1 保持 Open / Draft / 未合并。没有合并 PR，没有修改官方上游。

### 下一步不得跳过的事项

1. 获取当前 HEAD 的最终 CI 结果；如生产构建或类型检查失败，先修复再继续添加大规模改动。
2. 为消息级 audience / acquisition / recipients 做真正的 Story Theater UI 和可撤销的 mirror / source revision 事务；当前只实现 fail-closed 默认和内部 metadata contract，尚无完整用户标注界面。
3. 将事件抽取写入 `MemoryNode.epistemic`，使用稳定 StoryPersonRecord holder，而不是只停留在可选类型字段。
4. 接入 GroupChat Round-Robin per-speaker generation。Story Theater 仍把完整 visibleHistory 合并到一次请求；当前防护不是完整知情隔离。
5. 继续做 generationRevision CAS / rollback、真实 ancestorCutoffs selector 集成、backup / restore / delete cascade / UserSpace migration。


## 2026-12-26 用户实测问题修复记录：记忆同步、角色标签、图谱连线与罗盘文案

> 本节记录用户本轮实际测试提出的四个问题及对应实现。只修改 SullyOS 软件源码、测试和文档；未读取、覆盖或改写用户导入的苏予个人剧情 JSON。

### 1. Memory Palace 导入后显示到 Memory Organizer

- `utils/memoryPalace/export.ts#importMemoryPalace` 仍按原生 IndexedDB 将节点、向量、EventBox、Anticipation 和 RoomPlate 写入目标角色；本轮在整个导入流程完成后追加一次 `notifyMemoryNodesChanged(targetCharId)`，避免 Organizer 在 EventBox / 门牌写完前只收到半成品刷新。
- `components/memoryPalace/MemoryOrganizerPanel.tsx` 监听 `MEMORY_NODES_CHANGED`，只刷新当前角色或无角色过滤的事件；初次进入仍从 IndexedDB 读取全量 MemoryNode / EventBox。
- Organizer 不再把没有 `sourceRefs` 的记忆完全隐藏：列表增加“记忆宫殿中待关联剧情来源的记忆”，显示正文、现存 Story / Generation / Branch 范围、记忆日期和现存标签；可继续编辑。没有来源楼层的内容不进入原文时间轴，也不凭空生成 `MemorySourceRef`。
- EventGraph 的 EventBox 可见成员过滤改为使用全部本地 MemoryNode IDs，而非仅有来源引用的剧情节点；导入 EventBox 与其成员因此可以被检查。没有来源的成员在详情中仍应标为来源待核对。
- 新增 `utils/memoryPalace/organizer.ts` / `.test.ts`，覆盖导入 / 旧版节点的 sourced / unlinked 分类以及只使用现存元数据的过滤；`utils/memoryPalace/export.test.ts` 验证同一目标角色会收到导入过程和完整导入结束后的刷新通知。

### 2. 角色卡 tags 进入 Story Theater

- `CharacterProfile.tags?: string[]` 成为明确类型字段；`utils/characterCard.ts#stripSensitiveCardFields` 原本就不会剥离 `tags`，新测试锁定该属性在角色卡清洗后的保留行为。
- `utils/storyTheater.ts#buildStoryCharacterTagsContext` 对角色标签去空、去重、限制数量，并带角色姓名标题。提示明确说明标签是人物资料关键词，不是本轮剧情事实，也不自动赋予任何角色知情权。
- `buildBareTheaterActorContext`、Story Theater 每位启用角色的上下文、用户面具角色的个人上下文都注入各自的标签块；多人剧情中标签不会合并或错配给其他演员。
- `utils/storyTheater.test.ts` 覆盖不同角色标签互相隔离、重复和空标签清理、无标签不注入，以及不启用角色记忆时标签仍进入 bare actor context。

### 3. 可编辑关系图的拖拽连线

- 新增 `utils/graphConnection.ts`：只接受两个非空且不同的节点 ID；无效输入和自连线 fail closed。`utils/graphConnection.test.ts` 覆盖方向与无效端点。
- `MemoryEventGraphPanel` 增加显式“连线模式”：开启后暂时禁用节点自由拖动；从事件 A 拖到事件 B 会按当前选定的 `LinkType` 直接写入原生 `MemoryLink`，仍走既有 `MemoryLinkDB.changeEventBoxRelation` 审计 / 撤销路径。退出后恢复节点拖动。
- `StoryPersonGraphPanel` 同样增加显式“连线模式”：拖动人物 A 到人物 B 后填入两端并打开现有关系表单；用户确认关系类型、方向和可选故事时间后保存，继续由原有 StoryPersonGraph 保存与审核流程负责。
- `StoryBranchGraph` 明确不提供自由连线：图中边代表 `parentId` / `forkFloor` 的真实世界线继承。新建分支必须通过指定剧情楼层的 fork 工作流，以免用户拖线后破坏共享前史、来源映射或记忆复制。该图仍支持平移、缩放、选择和沿正式流程分叉。
- 浏览器 / Android 实机交互验收仍未执行；该项已有代码接线与纯函数回归，但不能在 CI 类型检查之外声称已完成真实鼠标 / 触屏拖拽验证。

### 4. 删除“天道赠予苏予的礼物”罗盘设定

- `CompassWizard.tsx` 标题副标改为中性的“Dream Compass · 分支世界设置”；创建 / 编辑说明不再称罗盘为天道赠礼。
- `storyBranchWorld.ts#buildBranchWorldPrompt` 去掉同一设定注入，替换为中性规则：罗盘用于浏览、创建、进入和管理独立分支世界，进出不得自动改写主线。
- `utils/storyBranchWorld.test.ts` 改为要求出现中性功能描述，并断言不包含“天道赠予苏予的礼物”。

### 当前验收边界

- 本轮四项均已修改源码并补充对应自动化覆盖；完整最新 HEAD 的 GitHub Actions 类型检查 / PR 自动打标签状态以 PR #1 最新 commit 对应的运行记录为准。
- 未进行浏览器或 Android 实机测试；图谱连线模式需要在可交互浏览器中实际拖动验证。
- 未改动 Su Yu 个人 JSON、故事记忆内容、世界观事实或 StoryPerson 个人档案数据。
- PR #1 继续保持 Open / Draft / Unmerged，未合并、未改为 Ready。



## 2026-12-26 用户追加需求：记忆整理规范、Generation 自动识别与覆盖导入

> 状态：**正式需求已确认；尚未实现。** 本节是产品与验收约束，不代表已有 UI、Prompt 注入或覆盖导入代码。

### 1. 记忆整理规范（独立 Prompt 区）

在 Memory Organizer / 记忆整理工作台中增加独立的「记忆整理规范」设置区域，不与普通记忆正文、Story Theater 角色聊天 Prompt、API 配置或搜索设置混在一起。

- 首次提供一份预置整理规范，内容整理自此前苏予记忆整理过程中已经确认的工作方法：先核原文、保留来源与时间、区分世代和分支、尊重用户纠错、禁止补造剧情事实、无法确认时标记待核等。
- 预置内容应抽取成可复用的整理规则；具体剧情事实、人物设定和某一世的事件不能硬编码成所有角色共用的全局规则。必要的苏予专属设定应作为对应 Story 的独立配置。
- 用户可以查看、编辑、自定义、保存和恢复默认规范；可以清楚地区分预置模板、用户全局补充规则与当前 Story 的专属规则。
- 整理记忆时，实际使用的有效 Prompt 必须被注入 Memory Organizer 的提取、归档、事件盒整理 / 拆分和校对流程，而不只是保存在一个文本框里。
- 提供最终 Prompt 预览，便于确认本次整理实际采用了哪些规则；设置应持久化，并能按当前任务 / Story 明确说明生效范围。
- Prompt 规则的自定义不得解除由代码执行的硬边界：不得伪造来源；不得把 Recorded Time 当成 Story Time；不得把不同 Generation / Branch 混合；不得让 AI 推断覆盖用户确认；不得绕过用户确认和覆盖导入保护。
- 该规范只作用于记忆整理相关任务，不应无意注入普通角色聊天、Story Theater 或其他无关模型调用。

### 2. Generation / 世代自动识别与规范化

现有 Generation / Generation ID 是正式范围字段，不是普通 Tag。新增功能应复用现有世代模型，不另造“世代标签”或第二套世代目录。

- 记忆整理时由 AI 根据明确剧情证据自动判断所属世代，并直接关联已有的规范 Generation ID；界面显示该世代统一的序号与名称，例如「第二世 · ……」，而不是让用户每条手动输入自由文本。
- 同一世代的别称、简称或不同写法必须归一到同一个稳定 ID 和规范名称；别名是匹配线索，不是新的 Generation。
- 识别依据优先使用用户确认的世代目录、原文明确表述、已确认的事件 / 来源关联和故事内部先后关系。现实 Recorded Time 不能用来推算世代，也不能仅凭记忆创建日期或聊天时间判断第一世、第二世或第三世。
- AI 输出应包含候选 Generation、置信度和支持判断的来源依据，供审计与纠错；高置信且证据充分时可按项目策略自动填入，低置信、证据冲突或缺少证据时必须留在「世代待确认 / 未分配」，不得猜测或强行归类。
- 不同世代即使人物姓名相同，也不能合并为同一人物经历；跨世身份关系仍须走既有 StoryPersonIdentityLink 的显式确认规则。
- 用户可在整理工作台纠正识别结果；纠正后要更新关联记录和后续归一规则，同时保留修改前值、来源、修改人和审计历史。用户确认的世代不得被后续 AI 自动改写。

### 3. Memory Palace「覆盖导入」

在现有「合并导入」之外，增加明确的「覆盖导入」模式。当前 importMemoryPalace 的行为是追加式合并：旧数据不清空，节点 / 事件盒 / 期盼会重新生成 ID；新模式必须是单独、显式的导入策略，不能暗中改变现有合并语义。

- 合并导入继续作为当前默认选项；覆盖导入必须由用户主动选择，并明确显示目标角色和覆盖范围。
- 覆盖范围至少支持「整个目标角色的记忆宫殿」和「指定 Story / Generation / Branch 范围」。范围覆盖只替换范围完全匹配且来源可确认的数据；范围外数据必须保持不变。
- 指定范围覆盖时，缺少 Story / Generation / Branch 元数据或无法确认归属的旧记忆不得被顺带删除，应保留并列入待确认项。用户明确选择整个角色范围时，才允许替换该角色全量可导入记忆。
- 覆盖前必须执行 dry-run 和差异预览，列出将新增、替换、删除、保留及待确认的 MemoryNode、EventBox、Anticipation、Vector 和 RoomPlate 数量，并显示目标 Story / Generation / Branch。
- 实际写入前创建可验证的快照 / 备份；写入采用可恢复的 staged / transactional 流程，失败时恢复原数据。确认界面必须提示覆盖范围和不可恢复风险，禁止一键静默清空。
- 删除或替换 MemoryNode 时同步处理其向量、EventBox 成员、摘要引用和关联 ID，避免悬空引用或旧向量继续召回新正文。导入文件未包含向量、模型 / 维度不匹配或正文变化时，不能沿用过期向量，应标记待重新向量化。
- 当前 RoomPlate 以角色 / 房间保存，未带 Story / Generation / Branch 级范围；因此分支或世代级覆盖不得误删全角色 RoomPlate。RoomPlate 只在用户明确选择整个目标角色范围时纳入替换，否则应保留并在预览中说明。
- 保留原始来源、Story / Generation / Branch、用户确认状态与可恢复 ID 映射；重复执行同一覆盖导入不得制造重复节点或破坏事件盒关联。

### 4. 新增验收场景

83. **Organizer prompt persistence and isolation**：整理规范可编辑、保存、恢复默认；只进入记忆整理管线，不污染普通聊天 / Story Theater Prompt。
84. **Hard invariants survive prompt customization**：用户自定义文本不能关闭来源真实性、时间区分、世代 / 分支隔离、用户确认优先和安全覆盖等代码硬约束。
85. **Generation aliases normalize to one identity**：同世代不同名称写法映射到同一个已存在 Generation ID，不创建重复世代。
86. **Generation inference uses story evidence, not wall-clock time**：不能用 Recorded Time、导入时间或消息时间推断世代。
87. **Ambiguous generation remains pending**：来源缺失或证据冲突时保持待确认，不自动填错世代。
88. **Scoped overwrite preserves unrelated scopes**：覆盖一个 Story / Generation / Branch 不影响其他世代、兄弟分支及范围外记忆。
89. **Scoped overwrite preserves unclassified rows and unscoped RoomPlates**：无范围来源的旧记忆和角色级门牌不得被局部覆盖误删。
90. **Full-character overwrite requires explicit preview and backup**：整个角色覆盖需要明确确认、快照、差异报告和回滚。
91. **Overwrite keeps graph and vector integrity**：节点、向量、事件盒、期盼、来源和内部 ID 映射一致；失败能恢复原数据。

### 5. 实施顺序与状态

1. 先盘点 Memory Organizer 的设置持久化、Prompt 构建入口和 API 分工；将预置规范拆成可维护的默认模板与代码级不可覆盖约束。
2. 复用当前 Generation 目录 / ID、世代范围选择和提取分组逻辑，增加结构化候选、证据引用、置信度、待确认与人工纠错；不要先做自由文本世代输入框。
3. 审查 utils/memoryPalace/export.ts 与 MemoryNodeDB、MemoryVectorDB、EventBoxDB、AnticipationDB、RoomPlateDB 生命周期，再设计覆盖范围查询、快照、差异和事务恢复；不要直接在现有合并导入函数中插入无范围清空。
4. 三项都需要单元 / 集成回归、旧格式兼容和范围隔离测试；覆盖导入必须在副本数据上验收，不得对用户唯一的苏予 JSON 或唯一在线记忆库做破坏性试验。

### 当前状态快照（2026-12-26）

- PR #1 基线 HEAD：123c5e9306accf6c0600ced8a5f2322120df46c0，Open / Draft / Unmerged。
- 该 HEAD 对应 Run 51955686857 类型检查失败，失败点为 MemoryEventGraphPanel.tsx:260 与 StoryPersonGraphPanel.tsx:235 的 Cytoscape 拖拽事件回调参数签名（TS2554 / TS7006）；上游脚本、回归测试和生产构建因类型检查失败而跳过。此问题先于并独立于本节三项新需求，接手后必须优先修复并重新验证。
- 本节三项属于新增产品需求；写入本文件不代表代码已经实现。

## 2026-12-27 后续开源源码审计：Bragi 与 Kallamo / Umwelt

### Kallamo / Umwelt
- 仓库：Kallamo/Umwelt
- 审计代码树：45c07bf6ce88b6aece7441a271d1ba963cae8cd6
- 许可证：AGPL-3.0-only；LICENSE blob：be3f7b28e564e7dd05eaf59d64adba1a4065ac0e
- 实际读取：spec/timelines.md（92f35a273839d94095e8b51a9ea4714331ebf654）；spec/knowledge-operations.md（3a6ae859a4c6a71a4d9001543e9e6fe53136c583）；spec/invariants.md（ce4396f4e6af0e0fe1b9cdcfbd260485228ee56b）；docs/architecture.md（e91f24e18c6831fb7d3827c215b1c8698071831c）；docs/concepts.md（6451a1334b2526bfeb19cac7bf9a9d28f077b52d）；conformance/cases/timeline-nested-visibility.json（4ecf81a3b46ba62f99b53dbec11868efe0f6d567）。
- 有价值的成熟设计：每个 nested draft / branch 都以打开时的 parent baseVersion 固定祖先可见窗口；读取时对链上每一层祖先应用其 child 的 baseVersion，而不是只检查 ancestor ID。所有 read / search / context admission 使用同一 visibility rule。Fact（客观 Canon）与每个 holder 的 Holding（知识 / 信念 / 记忆）严格分离；在场不自动等于目击或知情；witness acquisition 明确记录到 holder。context.admit 按固定顺序返回机器可读拒绝原因。
- 适配结论：高价值架构与 conformance 参考，不直接移植整个 runtime。Umwelt 使用 Rust core + SQLite storage + 独立 JSON protocol / TS client；SullyOS 是 React / TypeScript + IndexedDB，并已有稳定 forkOriginKeys 来源身份。整套 runtime 会重复存储、引入另一套事实账本和生命周期，不是合适的 drop-in。
- 本轮应用：将其 nested ancestor cutoff 与“search 必须和普通 read 共享同一过滤”作为 SullyOS fork-prefix 验收基准；实际过滤继续复用 SullyOS 原生 storyLineage.ts，没有复制 Umwelt 源码。

### Bragi
- 仓库：chasepd/bragi
- 审计源码版本：4cf204bd98500cf786cd226033a9fff6b0545edf
- 许可证：MIT；LICENSE blob：02f5a0a2891da9c05dd94cf65da2cb287ee68401
- 实际读取：bragi/services/knowledge_boundary.py（f26edeb322e59b2bfd7e08e6581ffb5da8478afd）；tests/unit/services/test_knowledge_boundary.py（9e09951e2843026a7adce53ee038cabd23a8db7e）；bragi/services/context_assembly.py（842a15a85f577e0e499bbf0cce5c192e461695cd）。
- 有价值的成熟设计：明确区分本轮实际在场角色与玩家消息提到的角色；被提到不等于目击。每个角色的知识边与来源消息可见性分别校验；does_not_know 等限制边可压过较宽松的旧关系链接。may_know 使用显式置信度阈值；超出角色规模上限时整体 fail closed。测试覆盖混合场景中一位角色知情、另一位角色不可见同一条消息。
- 适配结论：适合作为后续逐角色 speaker visibility gate 的窄模块参考，不直接复制 Python 服务层。Bragi 的 SceneSnapshot / CharacterKnowledgeEdge / EntityLink 数据模型与 SullyOS 的 StoryPersonGraph / MemoryNode / StoryEpistemicRecord 不同；应复用其边界规则和测试场景，映射到 SullyOS 现有类型。
- 本轮没有复制、改编或提交 Bragi 源码；MIT 要求若未来复制实质代码，保留版权与许可文本。

### 开源优先实施原则补充
先核对 SullyOS 已有能力和可复用的成熟开源实现；有合适、可隔离且接口兼容的模块时优先复用。若整套 runtime 与 SullyOS 存储 / 生命周期不兼容，优先移植纯函数、数据契约、conformance cases 和测试思路；只有明确缺口才新写代码。AGPL 用户授权不等于许可证义务消失；本轮未从 Umwelt 或 Bragi 复制代码。
### 2026-12-27 追加：origin-key namespace 与存储 Story ID 分离

forkOriginKeys 的 key namespace 使用用户确认的 memoryIdentity.storyId（缺失时回退 root family ID）；PersonGraph / StoryCanon 的存储与查库 scope 使用 root entry ID。两者不是同一字段，不能硬编码相等。

本轮将 originKeyStoryId 作为显式参数贯穿 sourceRef gate、PersonGraph selectors / CharacterProfile mapping、StoryCanon archive / prompt selector 与 semantic search。sourceRefs 自身仍必须属于正确 root storyId；只有组成 forkOriginKey 时才使用 confirmed identity namespace。storyLineage、PersonGraph、Canon 均新增不同 ID namespace 的测试。

这不是放宽访问控制：如果 confirmed identity namespace 缺失，则只回退到 root entry ID；来源键仍须精确存在于 forkOriginKeys。
### 2026-12-27：SullyOS 原生 GroupChat Round-Robin 复用审计

审计了当前分支中的以下文件：
- apps/GroupChat.tsx（blob c2b9266519cadccc898d3e1cd53e8ab8fba3d268）：prepareMember / requestMember、并行成员草稿、编排、点名补话、按序落库。
- utils/groupChat/orchestrate.ts（blob b5485058087542eeddc05bf18712b076a95b05fd）：parseMemberDraft、fallbackTimeline、buildOrchestratorSystemPrompt、assembleTimeline、回调视图与操作校验。
- utils/groupChat/requestPipeline.ts（blob 770baf9da63e5eb93dde51ea3ad6aa6c38950318）：recallForGroupMember、buildGroupMemberStableBlock、buildGroupMemberVolatileSection、assembleGroupRequestMessages。
- utils/groupChat/dispatch.ts（blob bb4b6d3e45b84d1a7ac767399a4b4801f9b0f6ce）：群聊成员输出分发。

适配结论：Story Theater 的多角色安全路径应优先复用 SullyOS 原生 Round-Robin 的“每位演员独立准备上下文 → 并行生成私有草稿 → 编排器只引用草稿编号 → 点名补话时隐藏他人私密内容 → 按序落库”机制，而不是继续把多个演员私有上下文合并到一个 prompt。

不能原样调用 GroupChat 的 recallForGroupMember：它固定使用 entryPoint='group_chat'，检索的是群聊历史与角色记忆回执；Story Theater 必须使用 retrieveMemories 的 Story / Generation / Branch scope 与 StoryEpistemic requester。正确复用边界是：复用 orchestrate.ts 的纯函数和时间线校验，复用 GroupChat request pipeline 的稳定/易变上下文分层与 API 请求模式；Story Theater 自己提供每个演员的 Epistemic 安全召回和 story-only history。

目前只完成源码审计与适配边界确定，尚未把 Round-Robin 接入 Story Theater，也没有复制一套调度器。下一步应将 GroupChat 的共用 Round-Robin runner 抽成可注入 prepare/request/callback/dispatch 的共享函数，再由 GroupChat 与 Story Theater 共用，避免双份状态机。

## 2026-12-27 实际复用落地：共享 Round-Robin 与分支快照

### SullyOS 原生 Round-Robin runner
- 已新增 utils/groupChat/roundRobinRunner.ts，并由 apps/GroupChat.tsx 与 components/date/story/StoryTheaterSession.tsx 两个生产调用方使用。
- 共用机制只抽取调度外壳：独立 prepare/request、draft-only orchestration、speaker-targeted callback、caller-owned dispatch、abort gate。
- GroupChat 保留自己的 requestMember、orchestrate prompt / parser、callback view / ops 和 dispatchMemberActions；没有改变群聊 DB 写入路径。
- Story Theater 保留自己的 Story / Generation / Branch Epistemic recall、角色私有 history、独立 draft、central writer 和 witness / audience / origin metadata；没有调用 recallForGroupMember 或 dispatchMemberActions。
- 新增 utils/groupChat/roundRobinRunner.test.ts，覆盖 context 不暴露给 orchestrator、callback 只获得指定角色 context、失败草稿跳过 callback、编排失败 fallback、中止阻止 dispatch、重复 member ID 预检。
- 这是对 SullyOS 自身成熟实现的抽取复用，没有新增第三方 runtime 或依赖。

### Fork-time snapshot
- Canon 与 PersonGraph 仍保存在 root-owned archive，不新增平行数据库；branch metadata 持有自包含快照。
- Canon 快照冻结记录版本与记录内容，避免依赖有限长度 revisions 或 root archive 后续存在；PersonGraph 快照冻结可见人物 / 关系 / 跨世身份链接。
- nested fork 从 parent effective snapshot + parent-local records 生成；所有 evidence-backed records 仍通过 exact forkOriginKeys。人工无来源记录只能在 fork transaction 的快照捕获点纳入。
- UI、prompt eligibility、semantic vector search、character recall 使用相同 effective branch snapshot；祖先快照只读，legacy branch 无快照 fail closed。
- 此实现采用 SullyOS 原生 IndexedDB / branch metadata / storyLineage；借鉴 Umwelt 的 baseVersion / nested ancestor cutoff 思想与 Bragi 的 fail-closed visibility rules，没有复制其 Rust / SQLite 或 Python runtime。

### 当前 CI 边界
- Run #636 / SHA d341710240d64d30146fba0e5c9932810bc475ce 全绿，包含类型检查、脚本语法、剧情分支与记忆回归测试、生产构建。
- 后续 Run #659 / SHA abed8d2e32cd8862cf60a7375fe287c4ad3e4702 暴露 GroupChat orchestrator URL regex 的 TS1109，已在 a81621de530a33b6820188bfc3641394728e8bc 修复。修复后 CI 需以最新 PR HEAD 再确认。


## Story Theater 多演员：draft visibility 与 Worldbook audience 二次 gate

- 共享 Round-Robin runner 只负责 per-speaker prepare/request、draft-only orchestration、speaker-targeted callbacks 和 caller-owned dispatch；Story Theater / GroupChat 保留各自 retrieval 与 persistence。
- actor-specific Worldbooks 只注入该 actor 自己的请求；director/shared-stage Worldbooks 必须由所有 active actors 共同挂载，且 ID、title、content 完全一致。不能只按 ID 判定相同。
- actor 原始响应不直接交给 director。先经 extractStoryTheaterPublicDraft 过滤，只保留可观察 story / scene blocks；backstage、mind_weather、mini_theater、reply_choices、affinity、secret / hidden、true_monologue、voice、关系指标等 private blocks 不跨 speaker 传递。
- private tag 清理采用嵌套深度扫描；未闭合 private tag 从开口处截断后续内容。只包含私密 block 的 actor 不向 director 提供 draft。
- actor prompt 另有 public-draft guard，要求只输出可观察动作 / 台词；私有记忆只能影响行为，不得被直接叙述为共享事实。
- runner 在 context prepare 后检查 AbortSignal；取消期间不发起新的 actor request，abort 后不执行 orchestration / callbacks / dispatch。
- 这些改动是对 SullyOS 原生 Story Theater / GroupChat 的安全适配，不引入第三方 scheduler、memory engine 或 Worldbook store。回归测试加入 utils/storyTheater.test.ts 与 utils/groupChat/roundRobinRunner.test.ts。
- CI 失败记录：Run #690 / SHA 832cd1e... 与 Run #695 / SHA ac4daa2... 暴露 extractor 插入代码的截断语法错误，已重写为完整 balanced-tag sanitizer；当前最新 HEAD 的 CI 必须重新验证，不得以旧 run 结果代替。


## 2026-12-27：Round-Robin runner 与 Story Theater 知情隔离接入

### SullyOS 原生 GroupChat Round-Robin → shared runner

- 已将可复用调度壳抽取到 `utils/groupChat/roundRobinRunner.ts`。
- GroupChat 和 Story Theater 共用相同的成员准备、并行 draft、orchestrator、callback 和 abort 生命周期。
- Runner 内部持有 context map，但不把 map 暴露给 orchestrator、dispatch 或最终 result；callback 只收到其 speaker 的 context。
- GroupChat 继续使用原生 `buildOrchestratorSystemPrompt` / `assembleTimeline` / `buildCallbackView` / `applyCallbackOps` / `dispatchMemberActions`，没有复制 persistence 逻辑。
- Story Theater 多角色模式独立生成每个角色的 draft，再由 director 根据公开 transcript / 公共设定 / drafts 编排最终正文；central save / mirror 保持 Story Theater 原生实现。

### Story Theater knowledge boundary

- actor private memory / recent history / actor-specific worldbook / affinity input 按 actor 独立构造。
- actor history 只读取有效 stamp 且 recipient 包含该 actor 的 assistant messages；director history 只读取 public_story。
- User-side prompt messages保留为生成指令，但不自动成为角色知情证据。
- 每轮 audience 与 acquisition 可由用户显式选择；默认 unknown，避免把“在场、被提及、旁听、亲历、听闻”混为一谈。
- reported acquisition 必须有 cast 内 teller；unknown / invalid recipients / invalid teller 不得产生可用 knowledge stamp。
- 当前是 message-level audience；未来需要事件级分段，不能让一条混合回复的单一受众覆盖所有子事件。

### Fork snapshot manual-record gate

- PersonGraph / StoryCanon snapshot builders 新增 `includeUnreferencedManualRecords`，由 `forkStoryBranch.atTip` 传入。
- Source-backed 记录继续由 verified origin key prefix 决定。
- 无来源人工记录仅在 fork floor 等于父分支 tip 时纳入；历史楼层 fork 不推测其故事时间。
- Nested branch 继承父快照已冻结的人工记录，但不把父分支在 fork 后新增的无来源记录带入历史 child floor。
- PersonGraph snapshot 在 root archive 删除后仍能作为角色 recall base。

### 验证状态

- 新增 `roundRobinRunner.test.ts`、Story Theater transcript selector 测试、historical-floor manual record 排除测试、root-deletion PersonGraph recall 测试。
- 最新 PR HEAD 与 CI 结果以 GitHub Actions 为准；Run #705 对 17a915e... 仍处于 in_progress，之后代码 / 文档提交触发的 run 必须重新核验。


### Extractor 实现与 CI 纠错记录
- Public-draft sanitizer 已采用 balanced-depth token scanner，正确处理同名嵌套 private tags；未闭合 private tag 会截断剩余内容。
- Run #690 / #695 / #705 暴露了 extractor 插入过程残留的孤立代码尾巴（TS1128 / TS1005）；已在 be8f5e6... 清理，并确认只有一个 extractor 定义、没有残留旧代码尾巴。
- Run #710 正在验证修复后的代码和新增的 private-tag / Worldbook / Round-Robin abort 测试。未完成前不标记 CI 通过。


### Story Theater reroll revision provenance
- Central / mirror messages now carry theaterRevision; reroll creates a new revision and new mirror IDs for the currently approved recipient set.
- MemorySourceRef.sourceRevision records the revision of the central Story Theater floor referenced by both native story floors and real-time companion mirrors.
- replaceStoryTheaterReply uses CAS checks on central content, revision, mirror mapping, and old mirror holder / revision; all recipient reconciliation and central mapping updates occur in one IndexedDB messages transaction.
- This is a foundation for derived-memory lifecycle, not its completion. Existing MemoryNodes / EventBox summaries / vectors / links / daily archive still need sourceRevision-based supersession and re-extraction without rewinding global holder high-water marks.
- Run #724 verified the initial mirror audience reconciliation. Run #734 passed typecheck, upstream syntax, and story/memory regression tests, with production build pending at last poll. Run #737 is the latest run covering revision propagation, fresh mirror IDs, and revision CAS; check its final conclusion before marking this layer green.


## 2026-12-27｜Revision-aware recall 覆盖更新

| 子系统 | 本轮状态 | 安全边界 / 尚缺 |
|---|---|---|
| MemorySourceRef → EventBox summary | 已实现 | 自动压缩与手动重整均聚合所有来源 refs；冲突 revision 保留并 fail closed |
| Story Theater 最终 prompt formatter | 已实现 | 命中结果、pinned、summary、live members 统一做来源 gate；scoped 展开禁止无筛选 DB fallback |
| EventBox 容器可见性 | 已实现 | 仅做 Story / Generation / Branch 粗范围判断；不替代成员 source revision / fork-prefix 验证 |
| EventBox summary metadata | 已收紧 | scoped 模式隐藏由全体成员生成的名称 / 标签，避免失效成员残留摘要信息 |
| Story Theater RoomPlate injection | 已关闭 | Story Theater actor / mask 不注入无 source-floor provenance 的全局 RoomPlate；RoomPlate 本体仍未 revision-aware |
| MemoryNode / Vector / BM25 / MemoryLink 物理失效 | 未完成 | 当前依靠召回时节点 gate 拦截；底层派生索引尚未统一清理 / 重建 |
| Daily Archive revision dependency | 未完成 | 需要 sourceRefs 依赖定位；必须保留 archiveChoice 用户决策 |
| RoomPlate revision dependency | 未完成 | 普通聊天仍需单独审计；不能把禁用 Story Theater 注入等同于全局撤销 |
| EventBox 多来源局部重建 | 未完成 | 当前安全停用整段旧 summary；下一步按有效成员重建 |

新增回归覆盖：summary 来源 refs 聚合、任一来源 revision 过期后拒绝摘要、EventBox 容器 scope 与成员 source gate 分离。Run #749 验证当前 HEAD 的完整结论尚待 GitHub Actions；PR 保持 Draft。


### 2026-12-27 补充核验：summary provenance 必须完整

后续审查发现，仅聚合“存在的 sourceRefs”仍可能产生不完整 allow-list：如果一个故事 EventBox 成员缺少 sourceRefs，而另一个成员有有效 revision，简单跳过缺失项会让混合摘要看起来像全部来源都有效。已进一步收紧：

- `mergeSummarySourceRefs(sourceNodes, requireCompleteProvenance)` 在 scoped EventBox 中要求每个原料节点都有非空 sourceRefs；任一成员缺失来源 refs 时返回空 refs，完整摘要因此 fail closed。
- 自动增量压缩同时聚合 archived / live 原料与 previous summary 的来源 refs。旧 summary 自身没有可验证 refs 时，不会靠部分 archived refs 伪装为完整来源。
- 手动重新整合不使用旧 summary 内容，只从实际参与的新原始成员构建 refs；任一 scoped 成员缺失 refs 同样生成空 refs，不能获得召回许可。
- 新增 `eventBoxRegeneration.test.ts` 用例：一个成员有有效 sourceRevision、另一个成员缺失 sourceRefs 时，summary.sourceRefs 必须为空，`canRecallMemoryStoryScope` 必须拒绝该摘要。

最新功能提交：`51cef774bc24da93ccd64e40b93c2e86c96c7bd1`；回归测试提交：`ede9ff9633a6cf073ae11dcb72b5bee851b658b5`。Run #751 验证 SHA `51cef774...`，最新测试提交还需对应后续 Actions run 验证。Run #746 的 TS2304 错误已修复；Run #747（SHA 9efb8c4...）已 success。Run #748 / #749 / #750 / #751 仍需按各自 SHA 核验最终结论。

这一规则是 fail-closed 安全措施，不会自动补造旧来源。旧 EventBox summary / member provenance 不完整时，必须由后续受控重提取或用户审核修复，不能自动继承最新 revision。


## 2026-12-27｜中央 revision 与手动编辑覆盖

| 子系统 | 当前状态 | 说明 |
|---|---|---|
| 中央消息 revision snapshot | 已实现 | sourceRefs 精确 ID 查询；核对 source、theaterId、revision；缺失 fail closed |
| 多路 / fallback 检索 | 已实现 | BM25 / 本地向量在排名前过滤；远程向量不能绕过 revision gate |
| 最终 formatter / pinned / rumination | 已实现 | prompt 注入前按权威 snapshot 再过滤 |
| 手动编辑剧情楼层 | 已修复 | 复用 CAS 原子替换，递增 revision，重新生成获准镜像 |
| EventBox summary provenance | 已实现安全拦截 | 全部 sourceRefs 传播；任何来源不完整或过期则整段停用 |
| MemoryNode / Vector / BM25 / MemoryLink 物理 supersession | 未完成 | 当前在召回时拦截，底层数据仍留存 |
| RoomPlate | 部分隔离 | Story Theater actor / mask prompt 禁用无 provenance RoomPlate；普通聊天追踪未完成 |
| Daily Archive | 未完成 | 需要 revision 依赖与 archiveChoice 决策 |
| EventBox 多来源局部重建 | 未完成 | 当前整段 fail closed，尚未按有效成员局部重建 |

Run #756 对 SHA `51bd62c...` 的类型检查、回归测试、生产构建通过；Run #757 暴露的是新增测试 fixture 共用角色 ID 的污染，已在 SHA `5ed16cc...` 改为独立 ID，Run #758 正在验证。


## 2026-12-27｜最终 prompt revision refresh

| 子系统 | 当前状态 | 说明 |
|---|---|---|
| 最终 prompt 中央 revision refresh | 已实现，待最新 CI | prompt 渲染前重新读取命中 / pinned / EventBox 成员的中央 message IDs |
| 最终 MemoryNode 行刷新 | 已实现，待最新 CI | 检索期间被删除的节点不再从旧 ScoredMemory 快照注入 |
| formatter 回归测试 | 已新增并加入 CI | 以检索 snapshot revision=1、中央 revision=2 验证最终 fail closed |
| 物理 supersession / 向量与链接清理 | 未完成 | 当前以召回拦截为主，底层旧记录仍在 |
| RoomPlate / Daily Archive revision lifecycle | 未完成 | 仍需来源追踪与 archiveChoice |


### CI 核验补记（2026-12-27）

Run #764（52081472197）对 SHA `258e1cb...` 的 typecheck、回归测试（含 formatter 最终 revision refresh）和生产构建全部通过。后续文档 HEAD 另行验证。


## 2026-12-27 sourceRefs dependency index — current implementation

- PR HEAD code now adds a stable IndexedDB multiEntry key, `sourceDependencyKeys`, derived from `[kind, storyId, branchId, messageId]`. Source revision is intentionally excluded so one source-floor lookup finds memories from every prior revision.
- IndexedDB schema is v83. Existing `memory_nodes` rows are backfilled once inside the versionchange transaction; ordinary startup does not scan characters or memory rows.
- `MemoryNodeDB.getBySourceRef()` performs an exact index lookup. MemoryNode save, batch save, vectorized save, guarded commit, EventBox membership writes, scoped overwrite, and paged backup restore normalize the derived keys.
- Malformed / null refs are ignored, keys are deduplicated and sorted, and legacy nodes without refs get an empty key list. Unit tests are in `utils/memoryPalace/sourceDependency.test.ts`; IndexedDB integration coverage is in `utils/memoryPalace/sourceDependencyDb.test.ts` and both are in the typecheck workflow regression list.
- This is the dependency-index foundation, **not yet physical invalidation**. Remaining: sourceId descendant closure, local supersession, vector/BM25/MemoryLink invalidation, EventBox mixed-source rebuild, Daily Archive archiveChoice, and source-edit lifecycle wiring. The existing revision gate remains the safety net until those stages are complete.
- Current implementation commits: `3001257` (v83 migration), `76338a5` (MemoryNode index-aware writes / lookup), `8062f3f` and `bf943c3` (EventBox direct write paths), `3944a98` (malformed legacy ref guard), `f282740` (null-ref regression case), `f61c19a` / `08150ff` (IndexedDB integration test and CI wiring), `85b0eb5` (scoped overwrite normalization). Verify Actions against the latest PR HEAD; do not reuse an earlier SHA's green result.


## 2026-12-27 sourceId lineage index and descendant closure

- IndexedDB schema is now v84. `memory_nodes.sourceId` has a non-unique index, created for fresh databases and added to existing databases during upgrade. IndexedDB populates the index from existing records; no separate character-wide backfill is required.
- `MemoryNodeDB.getDescendantsBySourceIds(sourceIds, charId?)` walks transitive digestion lineage by querying the sourceId index one generation at a time. It excludes supplied roots, deduplicates nodes, prevents cycles, and can constrain results to one character. It does not scan the full character memory collection.
- `sourceDependencyDb.test.ts` now verifies a multi-generation chain, duplicate roots, character isolation, unrelated sibling exclusion, and a deliberately cyclic legacy/corrupt lineage.
- Run #784 (SHA `d6e06a1f466e65117c2170daec0ab2d71abcfab4`) completed successfully: TypeScript, upstream sync syntax, regression tests, and production build all green. It validates the scoped-overwrite normalization.
- Run #787 is the first CI run for the v84 sourceId index + transitive closure changes. Do not claim the latest HEAD is green until this run completes.
- This still only provides lineage discovery. Physical supersession, vector/BM25/MemoryLink invalidation, EventBox partial rebuild, Daily Archive archiveChoice, and source edit/reroll lifecycle wiring remain outstanding. The existing source-revision recall gate remains the fail-closed safety boundary.


### v84 migration review correction

- Final schema audit confirmed the `sourceId` index must be created independently of the `sourceDependencyKeys` index: both fresh-store creation and existing-store migration now create it unconditionally when absent. This matters for users whose database already has the v83 multiEntry index; the v84 migration must not accidentally nest the new index creation inside the v83 conditional.
- The sourceId lineage integration test exercises the indexed lookup on a fresh test database. Run CI against the latest commit after this correction.


## 2026-12-27 local supersession primitive

- `MemoryNode` now has optional `supersededAt`. The node and its sourceRefs are retained for audit; the marker means it is no longer eligible for recall or digestion.
- `MemoryNodeDB.supersedeBySourceRefs(refs, at?)` locates direct story-floor dependencies through `sourceDependencyKeys`, expands their transitive `sourceId` descendants through the v84 index, and marks the closure superseded in one IndexedDB transaction.
- The same transaction removes local vectors and all MemoryLinks touching affected nodes. BM25 entries are evicted after commit; BM25 cold builds and saves skip superseded nodes.
- Recall filters superseded nodes before hybrid ranking, whitelists remote vector hits against locally active searchable IDs, and checks the final prompt boundary. Digestion and EventBox compression/rebuild also exclude superseded source material.
- Daily Archive / CharacterProfile memories are deliberately untouched by this primitive. This avoids silently applying an archive delete choice; archiveChoice-aware handling is still required before lifecycle wiring.
- The primitive is implemented and covered by the IndexedDB regression test; it is not yet called automatically by story edit/reroll/delete flows. Those lifecycle hooks and EventBox mixed-source policy remain next.
- Run #803 (SHA `7663fb49fb13baad9a7ca8e1de747c5690b362a0`) is running for the current code at the time of this note. Do not claim green until it completes.


### Supersession recall-boundary hardening

- Hybrid search now always whitelists vector hits against locally active, embedded, non-archived nodes, even when remote vector search is enabled. A stale remote vector cannot resurrect a locally superseded or deleted node.
- Final formatter rejects superseded standalone hits, pinned notes, EventBox summaries and EventBox members. EventBox compression and explicit summary regeneration use only active source members.
- Digestion candidate gathering, unembedded-vector queues, vectorization, vector rebuild and remote metadata publishing skip superseded nodes. Existing superseded rows remain available for audit but cannot be re-embedded or re-digested.
- Formatter regression test verifies a superseded node with no story provenance fields is still blocked at the final prompt boundary. IndexedDB sourceDependencyDb regression verifies the source-ref invalidation transaction marks direct + transitive nodes, removes local vectors and all touching links, and leaves unrelated nodes/links intact.
- The invalidation primitive still needs automatic wiring to story edit/reroll/delete transactions and an archiveChoice-aware EventBox/Daily Archive policy before production lifecycle activation.


## Story Theater lifecycle wiring for source invalidation

- Added shared `invalidateStoryTheaterSource(message, entry)` helper. It constructs the same storyId/branchId/messageId dependency identity as `buildStoryMemorySourceRefs` and calls `MemoryNodeDB.supersedeBySourceRefs()`.
- `replaceStoryTheaterReply()` now runs best-effort invalidation after the central edit/reroll transaction commits. A post-commit cache invalidation failure is logged and does not misreport the already-committed source edit as rolled back.
- Story Theater floor deletion now calls the same helper after the central + mirror delete transaction commits.
- Manual edit integration regression now seeds a directly source-referenced MemoryNode, a sourceId-derived child, vectors and a MemoryLink; it verifies both nodes are superseded and local vector/link dependencies are removed after the edit.
- Recall remains fail-closed if physical invalidation is delayed or fails: pipeline prefilters stale source nodes and their indexed sourceId descendants before entity routing; hybridSearch independently blocks descendants of stale/superseded roots, and the final formatter blocks superseded nodes and EventBox members.
- Remaining lifecycle cases include abort/retry/restore/undo and any non-StoryTheater source edit paths. EventBox mixed-source summary regeneration and Daily Archive archiveChoice remain separate safeguards.


### Atomic invalidation and final-boundary ancestry closure

- Refined `supersedeBySourceRefs` so direct dependency lookup, transitive sourceId traversal, node supersession, local vector deletion, and MemoryLink deletion all occur inside one IndexedDB readwrite transaction. This closes the race where a digestion child could be written between a readonly closure lookup and the later invalidation transaction.
- The transaction follows sourceId edges only within the same `charId`, preserving character isolation, and deduplicates/cycle-protects the closure.
- The final formatter now follows sourceId ancestry for every candidate/pinned/EventBox member, validates story-bearing ancestors against current central message revisions, and blocks stale/orphaned/cyclic lineages immediately before prompt rendering.
- Added formatter regression coverage where only a descendant is a direct hit, its stale Story Theater ancestor is not; the descendant is still rejected.


### Story archive tail deletion coverage

- `truncateStoryTheaterFrom()` now invalidates each deleted central `story_theater` floor after the central + mirror deletion commits, using the shared source lineage invalidation helper. Archive unpack/restore does not invalidate because it restores the same source floors rather than replacing them.
- Added `utils/storyTheaterArchive.test.ts` to the CI regression command. The real-time companion tail-delete regression now seeds a direct sourceRefs MemoryNode and a sourceId descendant, deletes the floor tail, and verifies both nodes become superseded.


### CI correction and superseded-lineage query efficiency

- Run #828 exposed a missing explicit import for `invalidateStoryTheaterSource` in `storyTheaterArchive.ts`; added the import in commit `2aef6b7`. This was a TypeScript compile failure, not a behavioral test failure.
- Since `supersedeBySourceRefs` now marks the complete descendant closure atomically, recall only needs to traverse descendants of still-stale source revisions (where best-effort invalidation has not completed), not rewalk every already-superseded root on every prompt. Pipeline, hybridSearch and final formatter were narrowed accordingly.
- Run #823 (SHA `65d4aae`) completed successfully, including TypeScript, regression tests and production build; it predates the Story archive tail-delete regression. Run #828 failed on the missing import above. The corrected current HEAD must receive its own full CI.


### In-flight derivation and vectorization race closure

- `MemoryNodeDB.commitGuarded()` now refuses to commit edits or derived children when any source row is already superseded. This prevents an LLM digestion run that started before a Story Theater edit from writing a child after source invalidation.
- `saveVectorizedMany()` re-reads current node rows inside its write transaction and skips vectors for nodes superseded while embedding was in flight. Only actually written rows update BM25/change notifications.
- Generic `save()` and `saveMany()` preserve an existing supersession marker when given an older snapshot, so stale writes cannot reactivate a node.
- EventBox compression/regeneration commit validation rejects superseded source members and superseded previous summaries. This closes the analogous LLM-summary race.
- Added IndexedDB regressions for in-flight digestion, in-flight vectorized save, and stale generic save/saveMany attempts to clear a supersession marker.
- Run #832 (SHA `0f4c7a7`) completed successfully, including the archive-tail test and fixed helper import. The latest changes in this section require their own CI.


### EventBox and in-flight write regression coverage

- EventBox regeneration now has a dedicated regression proving that if a source member is superseded while the LLM summary is being generated, `commitRegeneration` rejects the stale summary and preserves the previous summary/box state.
- The shared source invalidation transaction is atomic with respect to MemoryNode writes. `commitGuarded`, `saveVectorizedMany`, generic `save/saveMany`, and EventBox regeneration now re-read the current row and preserve/reject superseded state rather than reactivating stale snapshots.
- Regression suite additionally covers stale generic writes attempting to clear `supersededAt`, plus in-flight digestion and embedding attempts.


### Remote vector cleanup and final ancestry hardening

- After the local supersession transaction commits, configured remote vectors are deleted best-effort. Local active-node whitelisting remains authoritative if remote cleanup is delayed or fails.
- Final formatter blocks a candidate if any sourceId ancestor is already marked superseded, even when that ancestor's central story revision would otherwise still look current. This also handles legacy partial closures without rewalking all already-superseded roots on every prompt.
- Stale source revision roots still trigger indexed descendant traversal at the pipeline/hybrid/final boundaries; already-atomically-superseded closures are filtered directly by marker for normal recall efficiency.
- Added formatter coverage for descendants whose ancestor is superseded but has no story provenance fields.


### Daily Archive choice for Story Theater supersession

- Source invalidation now checks all affected characters for Daily Archive fragments linked through `palaceMemoryId`. If any exist, it asks once for the whole affected source batch, using the existing delete / keep-unlink / cancel choice semantics.
- `delete` removes only explicitly linked Daily Archive fragments; `keep` unlinks the palace node while preserving the original archived snapshot; `cancel` leaves all archive fragments unchanged. The superseded MemoryNodes remain retained for audit in every case.
- The choice is applied to freshly re-read CharacterProfile rows in one `characters` readwrite transaction, then emits the existing linked-archive change event for affected node/character pairs. No linked archive means no prompt.
- Story tail deletion batches all affected central floors into one invalidation call and therefore one archive-choice prompt, rather than prompting once per floor.
- Regression tests cover all three archive choices; Story Theater manual edit, reroll and deletion paths use the same helper. If the browser UI is unavailable or archive-choice handling fails, the original snapshots are preserved rather than silently deleted.


### Daily Archive prompt clarity and CI coverage

- The source-edit archive prompt now uses context-specific labels: delete invalidated backup, unlink and preserve original snapshot, or leave unchanged. The existing single-node delete flow retains its original labels.
- The batch invalidation helper accepts an injected choice callback for deterministic tests while production defaults to the shared dialog.
- Added the linkedArchiveDeletion UI test to the CI regression command, covering custom labels and cancel semantics. StoryTheaterReply integration tests cover delete / keep / cancel effects on actual CharacterProfile memory fragments.


### Neural-only Daily Archive provenance and conversion race safety

- `MemoryFragment` now retains `storySourceRefs` and a per-derived-memory `storySourceGroupId`. Story Theater archive conversion writes these fields for both palace-linked and neural-only memories; the source invalidation helper can therefore discover and prompt on linked snapshots even when no MemoryNode exists.
- Source-backed auto-archive fragments are stored individually by derived memory rather than merged into a same-day aggregate. This makes later archiveChoice precise and prevents deleting unrelated daily bullets. Legacy mixed-source snapshots without an individual group are conservatively preserved on a delete choice; keep/unlink still preserves their text while dropping source links.
- OSContext listens for the story-source archive update event so neural-only snapshots refresh in memory after the database transaction.
- Story archive conversion now includes the central `messages` store in its commit transaction and validates every source row's `theaterId`, `theaterRevision`, Story ID and generation identity before writing any node/vector/character fragment/receipt. A source edit racing with conversion either commits first and is then invalidated, or wins first and causes the conversion transaction to abort.
- Story archive conversion writes MemoryNodes through `withMemorySourceDependencyKeys`, and reuse excludes superseded or revision-incomplete nodes. Added regression coverage for source revision changes during embedding and source-index lookup after conversion.
- Added tests for neural-only archive choices with no MemoryNode rows, per-memory story archive grouping, mixed legacy snapshot preservation, and Daily Archive custom labels.


### EventBox summary recovery from superseded source members

- Manual EventBox regeneration now treats a superseded previous summary as audit history, not as a reusable summary node. It creates a fresh summary identity from the surviving valid archived/live source members.
- `commitRegeneration` accepts stale archived member IDs as well as stale live IDs, re-reads them in the same transaction, and removes missing/superseded/foreign-summary members from EventBox membership and `summaryCoveredMemoryIds`. Superseded MemoryNodes themselves remain stored for audit.
- Automatic compression also passes archived IDs whose rows are missing or superseded, so the replacement summary's sourceRefs and the EventBox coverage list cannot continue claiming those stale sources.
- Added a regression where an old summary combines one superseded source and one valid source. Regeneration produces a new active summary with only the valid source, drops the stale member from the box, and preserves the old superseded summary row.
- Run #898 (SHA `8ad9ff0`) completed successfully before this EventBox partial-rebuild change. The new current HEAD must receive its own CI run.


### Branch/story deletion lifecycle coverage

- `deleteStoryTheaterData()` now invokes the shared source invalidation helper for the selected branch's central floors before deleting messages and branch data.
- This supersedes character MemoryNodes derived from the deleted branch, removes their local vectors and MemoryLinks, applies the Daily Archive choice for palace-linked and neural-only snapshots, and leaves sibling-branch memories untouched.
- Branch deletion continues to physically remove the branch-private Story Theater vector partition; character memories are retained as superseded audit records rather than being silently erased.
- Added regression coverage proving selected-branch actor memories are superseded, local vectors and links are removed, the selected branch's private vector partition is deleted, and sibling branch memory/vector data remains active.


### Abort lifecycle regression and current validation

- Added `utils/meetingGeneration.test.ts` covering stop idempotency, immediate rejection of `wait()` when a request is still pending, completed-generation stop rejection, and preventing an aborted generation from being reported as successful. The test is included in the PR regression workflow.
- Run #902 (SHA `75776f9`) completed successfully, including EventBox surviving-source rebuild coverage and production build.
- Current HEAD after the abort regression addition is validated by Run #912; its typecheck workflow is in progress and must be checked against the exact current SHA before reporting green.


### CI checkpoint and branch-deletion follow-through (2026-12-27)

- Run #896 (`455b608`) passed typecheck, upstream sync syntax, all selected memory/story regressions and production build after source-aware archive conversion was added.
- Run #898 (`8ad9ff0`) passed the synchronized documentation head.
- Run #908 (`0993db4`) passed the branch-deletion invalidation regression and production build.
- Run #915 (`fcc32e4`) is the latest code-head check after clarifying the mixed-legacy archive prompt; verify its own full result before claiming the latest HEAD is green.
- The PR remains Open / Draft / Unmerged.


### Clarification of remaining lifecycle work

- Story Theater manual edit, reroll/retry replacement, single-floor delete, tail truncation and branch deletion are now wired to the shared invalidation helper. An abort that never commits/replaces a central floor does not change source revision and therefore needs no invalidation call.
- Archive unpack/restore preserves the original central source content/revision; it must not clear a previously set `supersededAt` marker. A restored source can be reprocessed into new memories, but old superseded nodes remain audit-only.
- EventBox multi-source local rebuild already exists in `regenerateEventBoxSummary()`: it excludes superseded members and old summaries, rebuilds from surviving valid members, updates box coverage, and has a regression for mixed valid/invalid source members. Remaining work is to audit that the user-facing rebuild action is reachable and decide whether invalidation should schedule it automatically.
- Remaining lifecycle audit is focused on explicit undo/restore semantics, branch-fork ancestry edge cases, and non-Story-Theater source types; it is no longer accurate to describe Story Theater retry/delete or EventBox local rebuild as wholly unimplemented.


### Branch-scoped sourceId lineage and digestion provenance

- Added Story/Generation/Branch-aware scope matching for sourceId traversal. Both `getDescendantsBySourceIds()` (recall-time stale descendant closure) and `supersedeBySourceRefs()` (physical invalidation) now stop at explicit sibling-branch or different-generation boundaries. Legacy descendants with no explicit scope remain traversable and fail closed.
- Formatter final ancestry validation now stops at an explicit branch/generation boundary, so a superseded parent-branch ancestor cannot suppress an independent child-branch snapshot. Missing/legacy ancestry remains fail closed.
- Cognitive digestion now inherits a parent's `storyScope` and complete `sourceRefs` into newly derived memories. Conflicting explicit scopes reject the derived node rather than silently crossing branches; MemoryNode write normalization builds dependency keys for inherited refs.
- Added regression coverage for same-branch descendants, legacy unscoped descendants, sibling-branch descendants, different-generation descendants, formatter sibling-branch recall, and lineage inheritance/conflict rejection.


## 2026-12-27 v85 generation-aware source identity and scoped lineage traversal

- IndexedDB schema is now v85. `sourceDependencyKeys` encodes `[kind, storyId, generationId, branchId, messageId]`; the one-time v85 upgrade backfills all existing MemoryNode rows so the multiEntry index uses the new key format.
- `MemoryNodeDB.getBySourceRef()` and `supersedeBySourceRefs()` query the exact generation key plus the generation-less legacy key. Old provenance cannot prove its generation, so it is conservatively included rather than silently left active. New records from different generations remain isolated.
- sourceId descendant traversal now carries Story/Generation/Branch scopes separately for each root path. Explicit sibling-branch scopes cannot bleed across roots in a batched lookup; legacy descendants without explicit scope inherit the parent boundary. Missing or foreign-character roots are not traversed.
- Digestion descendants inherit the source lineage and reject conflicting story/generation/branch scope at creation time.
- Added tests for generation-key isolation, legacy generation-less fallback, sibling branches in a multi-root closure, source invalidation not crossing sibling branches, and cross-character root rejection.
- Run #943 (SHA `678e568`) failed at TypeScript because an intermediate root-read mapping did not retain the root ID; the subsequent fix explicitly pairs each root ID with its IndexedDB request. Run #947 covers the corrected v85 generation-aware implementation; Run #953 covers the additional character-root guard and its regression. Verify the latest run before claiming green.


### Generation-aware source dependency keys (schema v85)

- Source dependency identity now includes `kind + storyId + generationId + branchId + messageId`; sourceRevision remains excluded so all historical revisions of one floor remain findable.
- `memorySourceDependencyLookupKeys()` also checks legacy rows whose generationId was absent when the source has an explicit generation. Schema v85 performs a one-time cursor backfill so old MemoryNode rows receive the new key format.
- Daily Archive `storySourceRefs` now retain generationId. Archive-choice matching is exact for explicit generations; only legacy fragments without generation metadata use the conservative wildcard. Explicit generation-B snapshots cannot be deleted by generation-A source edits.
- Regression coverage now includes generation-aware dependency lookup, legacy generation-less direct dependencies, and Daily Archive generation mismatch isolation.


## 2026-12-27 v86 generation-agnostic source aliases and Daily Archive fallback

- IndexedDB schema is now v86. Every story source ref writes both its exact generation key and a generation-agnostic alias. A v86 one-time cursor backfill rebuilds existing MemoryNode keys.
- A generation-known source change queries its exact key plus generation-less legacy key, so it invalidates the correct generation and ambiguous old records without crossing into another explicit generation. A generation-unknown source change queries the wildcard alias and conservatively invalidates every generation sharing that Story/Branch/Floor identity.
- Story Daily Archive source keys use separate wildcard semantics: `*` matches only old fragments with no generationId; `**` is used only when the source change itself has no generationId and therefore cannot safely distinguish generations.
- Daily Archive keep now removes only invalidated source refs, retaining still-valid refs on a mixed legacy snapshot so future edits can still find them. Delete removes an individually grouped derived snapshot, or an ungrouped snapshot only when every source is invalid; otherwise unrelated mixed facts are preserved.
- Added tests for exact-generation vs generation-agnostic lookups, conservative supersession when generation is unknown, legacy-only vs all-generation archive wildcards, and preservation of unaffected provenance on keep.
- Run #943 failed on an intermediate TypeScript root-read mapping; subsequent root-ID pairing fixed it. Runs #947/#953/#956 exposed generation-less legacy archive matching gaps, now addressed with v86 aliases and Daily Archive wildcard handling. Run #983 covers the current implementation; verify its full result before claiming green.
- Ordinary-chat RoomPlate provenance remains intentionally unimplemented until entries can be mapped to exact source dependencies; binding an entire room plate to every input would over-invalidate unrelated facts.


### v86 regression correction

- Run #983 passed TypeScript and upstream sync syntax but its regression suite caught one expected-count update missed in `storyTheaterMemoryConversion.test.ts`: each source ref now contributes both an exact generation key and a generation-agnostic alias, so two source refs correctly produce four dependency keys. Updated the assertion to expect four; no product-code failure was involved.
- Run #989 (SHA `bc9017f`) verifies that corrected assertion and the latest source-key/Archive wildcard behavior. Wait for its complete regression + production build result.


### Fork snapshot source-boundary enforcement

- `copyMemories()` now requires every sourceRef on a copied memory to belong to the parent Story/Branch, match its own Generation scope, and point to a floor inside the verified copied prefix. If even one source is outside the prefix or belongs to another branch/generation, the entire derived node is excluded; it is never copied with only a partial source list and stale mixed content.
- Historical forks exclude source-less MemoryNodes even when an old archive lists them. At-tip forks may retain explicitly selected source-less records. This matches the source-less snapshot boundary already used by Canon/PersonGraph fork snapshots.
- When a safe node is copied, its sourceRefs and storyScope are rebased to the child branch and copied message IDs, its sourceId links are remapped, and `withMemorySourceDependencyKeys()` recomputes the child-branch dependency index instead of retaining the parent's keys.
- Regression coverage verifies source-less historical exclusion / at-tip inclusion, copied-prefix provenance, child-vs-parent source index lookup, and that deleting the parent branch does not invalidate the child's independent snapshot.


### Current CI and next provenance gap

- Run #990 (`4b04297`) passed the fork snapshot source-boundary implementation and its regression suite.
- Run #995 (`9153f2c`) passed the synchronized docs HEAD: TypeScript, upstream sync syntax, selected memory/story regressions (including source index, branch-scoped lineage, source-less fork boundaries and archive generation matching), and production build.
- RoomPlate remains the next provenance gap for ordinary chat. `PlateEntry` currently stores room/text/importance/lastUpdated only; `consolidatePlates`, `consolidateAllPlates` and `bootstrapPlatesFromHistory` pass plain text lines without stable source MemoryNode IDs. Before wiring invalidation, audit `extraMaterial` callers and preserve per-entry sourceMemoryIds; then mark affected entries stale transactionally and exclude them from prompt context until rebuilt from active sources. Avoid deleting unrelated facts from a mixed room plate.


## RoomPlate provenance review update — 2026-12-27

| Area | Current implementation | Verification still required |
|---|---|---|
| Provenance model | PlateEntry.sourceMemoryIds optional field; unknown legacy entries preserved | Legacy UI/edit/export compatibility |
| Local consolidation | Per-line MemoryNode IDs in PlateMaterial; per-room output allowlist | Full local tests and formatter audit |
| Cloud consolidation | Job input carries per-line IDs; Worker and client validate per-room allowlists | Worker bundle, result replay and old-worker compatibility |
| Digestion fallback | Guarded follow-ups pass source IDs for internalize/synthesize_user/self_insight/distill | Ensure all call sites preserve index alignment |
| EventBox | Actual summary node ID passed to incremental plate consolidation | Rebuild/recompression regression |
| Source invalidation | RoomPlate pruning shares IndexedDB transaction with node/vector/link invalidation | Race tests and all non-story source edit/delete flows |
| Hard delete | deleteMemoryNode prunes dependent entries in the deletion transaction | Undo/restore semantics and descendant provenance |
| Stale write defense | Plate writes revalidate all explicitly tracked source nodes transactionally | Direct-write path audit |

No third-party library was added for this slice; the implementation reuses SullyOS's existing IndexedDB transaction, source-dependency, prompt, and cloud-job infrastructure. Do not mark this feature complete until exact-HEAD CI and the remaining lifecycle checks pass.