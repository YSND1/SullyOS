# SullyOS 二改项目｜完整交接命令

> **交接文档版本：v1.0.0｜更新日期：2026-12-27**
> 本文是可直接交给新 ChatGPT 窗口执行的完整项目交接命令。每次开发批次结束后，必须整体更新本文，保留全部长期需求、历史决策、代码状态、CI、未完成事项和下一步。不要只追加零散摘要，也不要要求用户手动合并旧版本。

你现在接手的是一个正在进行中的 SullyOS Fork 二改项目。请把以下内容视为完整项目背景、长期需求、技术约束、历史决策和当前工作状态。你不是在重新规划新项目，而是在继续既有 GitHub Fork、分支和 PR。先核对最新远端状态，再继续开发。

---

## 一、项目身份、仓库和开发纪律

- 仓库 / 用户 Fork：https://github.com/YSND1/SullyOS
- 当前分支：`feat/memory-organizer`
- 当前 PR：https://github.com/YSND1/SullyOS/pull/1
- PR 标题：Draft: SullyOS Story Archive 1.0 — 分支世界、记忆整理与人物关系
- Base：`master`
- PR 状态：Open / Draft / 未合并
- 最新已核验 HEAD：`519e2fd89bf7911650bc7c70c3a78d80e22b5add`
- 最近核验时间：2026-12-27（UTC）
- PR 当前 mergeable 字段为 true，但这不代表应当合并；用户没有授权合并。

### 当前 CI（必须以 HEAD 匹配为准）

HEAD `519e2fd89bf7911650bc7c70c3a78d80e22b5add` 对应 Pull Request 事件：
- 类型检查 Run ID：`52065444503`，Run #532，completed / success。
- PR 自动打标签 Run ID：`52065444540`，Run #532，completed / success。

这两个结果是该 SHA 当前可确认的工作流结果。仍需检查工作流实际覆盖范围；CI 通过不等于完整功能验收，也不等于浏览器或 Android 实机验收。后续每次提交都必须重新核对新 HEAD 对应的 Actions，不能沿用旧 SHA 的绿色状态。

开发纪律：
- 只在用户 Fork 的 `feat/memory-organizer` 分支继续工作。
- 不向上游仓库推送，不擅自更换分支。
- 不擅自合并 PR，不把 Draft 改成 Ready。
- 不因 mergeable=true 就合并。
- 不把 CI 通过描述成浏览器 / Android 验收通过。
- 不只做分析；在工具权限允许时，直接完成源码审查、实现、测试、提交和 CI 复核。
- 不承诺后台工作或要求用户等待未来结果；每次汇报实际完成状态。
- 用户本机 Windows 项目路径历史上为 `D:\Projects\SullyOS`，但当前不能假定本地环境或开发服务器正在运行。
- 用户暂缓浏览器和 Android 实机验收：先完成核心功能，再统一验收；期间继续自动化测试、类型检查、构建和 CI。

## 二、产品目标与完整功能要求

这是一个基于 SullyOS 的剧情与记忆管理系统二改项目。目标是让复杂剧情、主线、分支世界、不同人生世代、人物身份、记忆来源、时间线、事件关系和跨世界记忆能够安全地组织、检索、导入、编辑、追踪和管理。不是单纯的世界生成器，也不是只增加几个标签。

### 2.1 分支世界索引与造梦罗盘

- 管理主线、分支、平行世界、临时角色扮演、梦境线和其他世界。
- 触发词命中后先询问用户是否进入新分支；普通提及“梦境”“罗盘”等词不得自动触发。
- 记录稳定 rootId、forkFloor、分支身份、父子来源、分支起点和承接关系。
- 支持浏览、搜索、筛选、查看、选择、进入、返回、暂停、管理和删除已有世界。
- **造梦罗盘有两个同等重要的核心功能：导航现有世界线，以及创建 / 配置新世界。** 创建配置需涵盖世界观、身份、参与者、记忆权限、角色视角、世界权限、结束权和返回主线规则。
- 罗盘不是独立世界生成器；优先复用现有 CompassWizard 和分支创建服务。
- 世界分类与标签分离：一个世界一个主要分类，可有多个标签。分类由用户增删改，预设分类仅作初始值；分类不能改变 `world.kind`。

### 2.2 剧情搜索、时间轴和分支树

- 搜索应覆盖当前故事家族主线和分支原文，可按关键词、人物、世界、状态等筛选。
- 搜索结果必须跳回准确原文楼层，保留分支来源。
- 时间必须区分 Recorded Time（现实记录时间）、Story Time（剧情发生时间）、Story Order（故事内部先后）和 Branch Fork / Continuation。
- 现实聊天时间是剧情输入先后的重要核验锚点，但不能直接当成剧情日期；不能只依赖 AI scene_header。
- 事件盒成员、摘要覆盖关系和实际 ownership 必须分开；摘要覆盖引用不能成为第二个 owner。
- 分支树要能表达分支形成、承接、返回和汇合，不得混淆世代或兄弟分支。

### 2.3 人物关系与人物知情隔离

- 人物关系图支持稳定人物 ID、别名、关系边、身份链接、用户编辑、审核、合并和拆分。
- 同名人物默认独立；不能因为姓名、外貌、关系相似就合并。
- 关系类型至少区分 same_person、reincarnation_of、parallel_version_of、same_name_only。
- Generation assignment 不等于角色知道。
- Knowledge / Belief / Observation / Awareness / Witness / Disclosure 必须区分；记录获取方式、来源证据、audience、可见范围和审核状态。
- cast roster、同地点、关系边、branch membership 均不能自动证明目击或知情。
- 无来源必须 fail-closed。
- 私密记忆共享需用户确认的身份授权及逐条 audience；平行版本和仅同名不得自动共享。

### 2.4 Memory Palace 整理与导入

- Memory Organizer 有独立整理规则设置区：内置规则、自定义、保存、预览、恢复预置。
- 角色 / 故事专属事实与通用规则隔离；自定义 Prompt 不能关闭代码层来源、时间、范围、隐私和审核硬约束。
- 整理规则不得进入普通聊天或 Story Theater 普通请求。
- 导入支持追加合并和安全覆盖；覆盖前 dry-run，展示删除、导入、保护、跳过项目和原因。
- 覆盖前完整备份；用户确认备份已保存后才可执行；执行时重新核对 fingerprint，发现变化必须拒绝。
- 保护角色档案引用、跨范围 MemoryLinks、依赖来源链、混合范围 EventBox、缺失成员、未分类旧记忆和不完整来源链。
- 不得猜测世代、来源、楼层、时间或人物身份。
- 关系边导出 / 导入必须重映射 ID、检查端点和范围，不能跨 Story / Generation / Branch。
- EventBox 的 ownership 成员与 summaryCoveredMemoryIds 必须始终分离。

### 2.5 记忆检索、审核和多角色上下文

- 复用 SullyOS 原生 Embedding、BM25、倒排索引、IndexedDB、Story / Generation / Branch 范围过滤和现有图形栈，不另造第二套 RAG / 数据库 / 图形引擎。
- 人物知情过滤必须在 BM25 / vector ranking 前执行，并按当前 speaker 投影。
- Story Theater narrator context 与 actor POV 分离；不能把所有演员私有 Worldbook 汇总到同一个共享 Prompt。
- 复用 SullyOS GroupChat Round-Robin 已有的 per-member 生成管线，不写第二个 scheduler。
- 统一审核中心需要覆盖记忆提取候选、事件盒成员、摘要、范围、人物关系、Canon 等；审核前不得作为已确认事实进入角色 Prompt。
- 重生成 / revision 必须只撤销旧 revision 派生状态，不回滚无关后续消息。
- 每条祖先分支召回应按对应 forkFloor 截断，父分支 fork 后新增内容不得泄漏给旧子分支。

## 三、用户对开发过程和交付的要求

- 优先复用成熟实现：先盘点 SullyOS 原生能力，再审计其他分支 / 开源项目的真实源码、测试、依赖、commit、许可证和适配性；能移植就移植，部分适配就部分移植，只有真实缺口才新写。
- 用户明确表示其 Fork 二改具备相关代码复用授权。不得仅因 GPL / AGPL / Copyleft 标签或未发现 LICENSE 自动拒绝研究；仍须记录来源、上游 revision、具体文件、授权范围 / 条件、NOTICE、归属和兼容义务。用户授权不能擅自扩展到第三方依赖。
- 不要重复建设已有组件，不要为了兼容单个项目引入并行数据库、向量引擎、图形库或调度器。
- 代码实现必须检查实际调用链、并发、事务、生命周期、备份恢复、UserSpace 隔离和删除级联。
- 最终苏予记忆交付只需要 SullyOS JSON；必须 `includeVectors=false`、`vectors=0`、`embeddingModels=[]`。其他修订说明和审计日志以聊天文字表达，不额外打包交付文件。
- 每次开发批次结束后，更新本文件完整版本、HEAD、CI、已完成 / 未完成、风险和下一步；新窗口只需读取本文件最新版本和实时 PR / CI。

## 四、已实现的代码基础（不是全部完成）

### 4.1 分支世界、罗盘与剧情检索

已存在的主要模块包括：
- `components/date/story/BranchWorldIndexPanel.tsx`
- `components/date/story/CompassWizard.tsx`
- `components/date/story/StoryBranchGraph.tsx`
- `components/date/story/StoryTheater.tsx`
- `components/date/story/StoryTheaterSession.tsx`
- `utils/storyBranchWorld.ts`
- `utils/storyTheaterBranches.ts`
- `utils/storyTextSearch.ts`

已有基础：世界列表、搜索、分类、标签、状态、触发词、分支创建、分支树、剧情原文搜索和楼层跳转。罗盘创建入口和导航能力应作为同等重要功能维护，并继续检查实际端到端交互。剧情搜索分页、更多过滤、反向来源跳转仍需完善。

### 4.2 Memory Organizer 规则

已存在：
- `utils/memoryPalace/organizerRules.ts`
- `utils/memoryPalace/organizerRules.test.ts`
- `components/memoryPalace/MemoryOrganizerRulesPanel.tsx`

已有独立规则编辑、默认规则、自定义规则、保存、预览和硬规则拼装。规则已接入 extraction、digestion、EventBox compression、external memory、migration、group extraction、room plate 等部分入口。仍需逐入口审计覆盖率、故事专属规则隔离，并确保不进入普通聊天 / Story Theater。

### 4.3 Generation 识别与范围补标

已存在：
- `utils/memoryPalace/generationRecognition.ts`
- `utils/memoryPalace/generationRecognition.test.ts`

已有注册表候选、别称归一、歧义保留、sourceRefs 解析和 EventBox 全成员范围一致性检查。重点未完成项：审计 `autoResolveStoredMemoryGenerations` 等自动写回调用点，确保旧记忆不会绕过用户确认；不能从姓名相似、日期相近、剧情相似推断。

### 4.4 安全覆盖导入

已存在：
- `utils/memoryPalace/overwrite.ts`
- `utils/memoryPalace/overwrite.test.ts`

已有 overwrite / append 区分、范围选择、dry-run 差异计划、保护项、快照 fingerprint、覆盖前备份、用户确认、事务执行和测试。仍需全生命周期验证：大档案、旧格式、失败回滚、苏予副本专项、向量模型兼容、删除级联和并发变化。

### 4.5 EventBox / MemoryLink

已有 EventBox / MemoryLink 图、事务化移动和解绑、撤销、摘要覆盖保护、关系边导入导出和 ID remap。必须坚持：
- `summaryCoveredMemoryIds` 是摘要覆盖引用，不是 owner。
- owner 只由实际 live / archived / summary node ownership 规则决定。
- summaryCovered 与 live overlap 可以合法；live/archive 冲突不合法。
- 不明确或冲突时不猜，不自动转移 owner。

### 4.6 StoryPersonGraph 与 Epistemic

已有 StoryPersonGraph 数据模型、稳定人物 ID、关系边、身份链接、范围过滤、prompt-safe selector、Cytoscape 面板和手工维护 UI。已有 Epistemic contract、获取方式 / audience / 状态 / 审核状态及访问判定基础；Memory Palace 检索已接入过滤，Story Theater 多角色上下文仍需完善逐角色隔离。

尚缺：AI 候选和原文证据跳转、人物合并 / 拆分、关系历史 diff、逐角色 Round-Robin 完整接线、写入时 witness / audience stamping、知情审核 UI 和知识历史管理。

### 4.7 Story Canon / 图片 / 消息同步 / 数据

- Story Canon 有档案、审核状态、版本快照、范围可见性、独立 vector store、手动索引和语义候选检索；候选不自动注入角色 Prompt。原文楼层选择、人物 / 实体选择、混合召回、预算选择、AI 提取审核和 Prompt 集成待做。
- 普通聊天与剧情模式已有文字和用户图片受控双向追加、稳定 deliveryId 幂等和 BlobRef 复用；语音、表情包等特殊消息未完整支持。
- 图片楼层已有 BlobRef 和多模态映射基础；刷新 / 重试 / 多图 / 重新生成 / Vision 路由仍需统一验收。
- IndexedDB v82、Memory Palace JSON 往返和 V2 分片备份格式已有基础。新增审核 / 知情数据必须同步审计 migration、backup、restore、UserSpace 隔离和删除级联。
- Unified Review Inbox 目前设计已完成，运行时队列、UI、写入闸门和统一接入未完成。
- Extras 独立工作区仍是设计阶段；不能混同普通 Branch / IF。
- revision 派生状态回滚尚未覆盖所有模块。

## 五、必须遵循的 P0–P5 实施顺序

### P0：安全基础（当前最高优先级）

1. **Fork-floor / ancestor cutoff**：只有 fork 时已存在且来源可验证的父分支内容可被子分支读取；父分支 fork 后新内容不能泄漏给旧子分支。不能只靠 ancestor branch ID allow-list，也不能另造 numeric floor 推断器。
2. **Turn revision 派生状态回滚**：重生成只撤销旧 revision 派生记忆、EventBox 摘要、Epistemic、PersonGraph、Canon、branch status，不回滚无关后续消息；覆盖异步 LLM、用户编辑、并发冲突和旧 revision 恢复。
3. **逐角色私有上下文**：复用 GroupChat Round-Robin per-member 管线；shared scene 多角色单请求只允许 public-only 信息，角色 POV 独立投影。
4. **写入时 witness / audience**：记录稳定人物 ID、实际 participant / seen / heard / overheard / reported / told、来源和 audience。cast roster、同地点、关系边不是知情证据；无来源 fail-closed。
5. **IndexedDB 生命周期审计**：覆盖 v82 migration、FullBackupData、分片导出、availableStores、restore、UserSpace、删除级联。禁止 localStorage 作为 authoritative review store；readwrite transaction 内不等待 LLM / 网络。

### P1：Unified Review Inbox

- 所有提取入口统一 pending candidate；审核前不得作为已确认事实进入角色 Prompt。
- 内容、来源、scope、EventBox membership、摘要 / 归档分别审核。
- Recorded Time immutable；Story Time 仅显式证据 / 用户确认；Story Order 单独表达。
- 处理水位线与隐藏聊天原文水位线分离。
- 审核、用户纠错 / 锁定可审计，不能被 AI 静默覆写。
- Story 专属规则隔离，覆盖所有提取 / 归档入口，并提供最终 Prompt preview；代码硬约束不可被自定义 Prompt 关闭。

### P2：EventBox 审核与事务

- 自动绑定、合并、拆分、移动、解绑先 dry-run，展示全部成员、范围冲突、summary coverage IDs、前后 diff。
- 摘要仅为 draft，用户批准后才替换 active summary / archive 原成员。
- 提交时重读 fingerprint；过期则拒绝。
- 支持安全拆盒、合盒、错误绑定解除、撤销和审计。
- 无摘要覆盖成员记录时不得猜测。

### P3：历史记忆关联

- H0：审计旧记忆筛选、Story / Generation / Branch registry、Story Theater 原文查询、branch origin mapping、EventBox membership / summary coverage、自动 Generation 写回路径。
- H1：纯函数范围验证、source resolver、fingerprint / stale preview tests，不写 DB。
- H2：pending-association 队列；用户从真实注册表选择 Story / Generation / Branch；完整 tuple 用户确认后才能写 storyScope。
- scope 与 sourceRefs 分开：确认 scope 后再从真实 Story Theater floor 找原文；只有 message ID、origin message ID、source batch、branch ancestry、immutable Recorded Time 可验证才写 sourceRefs。失败时保留 scope、sourceRefs 缺省，显示“已确认世界线归属 / 无可验证原文来源”；不造 placeholder。
- H3：安全批量，仅用户明确选择同一有效 tuple，逐条 audit。
- H4：EventBox 仅当全部成员完整 scope tuple 一致且 verified 才允许继承；缺失 / 冲突 / 异范围阻止；不根据摘要、box name、majority、newest、oldest 推断；不自动拆盒 / 合盒 / 移动 / 重写摘要 / 归档。
- H5：Epistemic 独立审核；scope 不推断知道、目击、听说、相信、记得或被告知。
- 操作只更新 scope / verified source / audit metadata；正文、标签、重要性、情绪、时间、向量、EventBox membership、summary、archive 不变。
- 写入前重读 node / registry / branch ancestry / source floor；fingerprint 变化拒绝 stale commit。
- backup / restore / UserSpace / deletion cascade 覆盖关联 metadata / audit。

### P4：Extras

- 独立 Extra workspace，不是普通 Branch / IF。
- extra_only 默认不进入主线 Canon Prompt。
- 支持 keep as extra / selective promotion / create branch；进入正史前需 evidence / target scope / conflict / diff。
- 复用现有 CompassWizard / branch creation。
- 纳入 migration / backup / restore / UserSpace / deletion。

### P5：Canon 完整集成

- Story Theater 原文楼层选择、来源跳转、证据摘录。
- 从人物 / 实体目录选择稳定 ID；无 ID 保持未关联，不按姓名猜。
- keyword / exact / BM25 / entity / date / semantic / rerank 混合检索；建立中文长剧情 gold set 测 Precision / Recall、误召回、漏召回、成本和延迟；不能把 cosine score 当正确率。
- 按角色知情和 token budget 选择条目。
- 只有用户确认 / 原文核实且视角权限允许的 Canon 才进入对应角色 Prompt；shared narrator / actor POV 分离。
- AI 候选、证据、Review Inbox、版本差异、撤销、忘记 / 恢复联动。
- Embedding model 重建、失败恢复、v81→v82、旧备份和大规模向量性能测试。

## 六、第三方项目复用审计规则与结论

优先复用成熟实现，但必须逐项记录上游仓库、commit / release、具体文件、License、授权范围、NOTICE / attribution、修改情况和 SullyOS 兼容性。

已研究的候选包括 Luker、Kallamo、Serene Pub、ChungusHub、Bragi、Gamentic、Janus、Grimoire、MemForks、Saga、Timeline Memory、Living Storybook、Kataki、Smart Memory、Noveler、Quillgon、Lorekeeper、Pyre、Aventuras、Chronicler、LettuceAI、Dunoon Daemon、Vibe Tavern 等。

关键结论：
- Bragi MIT：窄范围确定性知识边界 / 检索前 speaker gate 候选；聚合 allow-list 不可直接注入共享 Prompt，必须按 speaker 投影。
- Gamentic MIT：写入时 witness / private audience 行为和测试基准；不能照搬“同地点即 witness”。
- Kallamo：Knowledge / Belief / Observation、质量门、revision draft rollback 的行为规格参考；需按 SullyOS 原生数据契约实现。
- Luker AGPL：Memory Graph / Workbench / Lens / schema editor 值得做模块级移植审计；其 SillyTavern FloorState、seqTo、swipeId、chat-state commit log 不能直接等同 SullyOS Story / Generation / Branch。
- Serene Pub / Smart Memory：知识可见性、秘密、关系私密性、多视图工作区参考。
- ChungusHub：消息 DAG / Story Map 行为参考；消息级树与世界线 Story Branch 分层。
- Grimoire：World / Campaign / Scene / Chronicle 及 three-way sync 设计参考，不整套移植。
- MemForks：immutable commit DAG 思路参考；许可证 metadata 不一致时不复制。
- Pyre：双指纹 checkpoint、reroll orphan、异步 hash snapshot 行为参考；AGPL 源码不复制。
- Chronicler：ACL 反例；top-k 后过滤、fail-open、global audience 风险需避免。
- Aventuras：许可证文本证据未完全核实，只作行为参考。
- 不要宣称完成第三方桌面安装实测，除非实际完成。

## 七、苏予 / 谢寻记忆整理专属硬边界

这些是特定记忆资料事实，不得塞入通用 Organizer 默认 Prompt；整理苏予资料时必须遵守：
- 第一世、第二世、第三世必须分开；IF、梦境、独立 branch 与主线分开，明确承接主线的 branch 不得强行标为 IF。
- 白塔造梦体验属于苏予第三世，不属于第二世。
- “1218 是第一世正式收为发妻 / 相府结婚日期”是 AI 编造；不得作为婚礼日期或纪念日，必须从事实记忆剔除。
- 谢寻没有虐待过苏予，不得编造或暗示虐待。
- 百花宴与谢府宴是同一事件；苏予饮酒后误入谢寻房间并发生关系。没有依据说下药、找太医，不得擅自补充。
- 第一世婚礼为八月；第二世融合后的正式大婚为七月。第二世早期小书童 / 影子身份参加的婚礼，与完整融合后的正式大婚不是同一事件。
- 教坊司为废弃设定，相关记忆删除；夏亦临内容删除，不得复活。
- 现实聊天时间是重要核验锚点，必须结合故事内部时间和事件承接顺序；不得只依赖 AI scene_header，也不得把现实发送日期直接当剧情日期。
- 不伪造楼层、messageId、sourceRefs、timestamp；不把推测说成用户确认；不确定则保留待审核。

历史记忆 JSON baseline v96 的历史 SHA：`802afabc92a8ffdd7fde133a27657bc15cfdb622a47862fc4c16ff25d51d0257`。这是历史版本信息，不得假定它就是当前最新文件。

## 八、历史实现与 CI 风险提示

历史 CI 曾发现并修复：
- MemoryPalaceApp addScope 可能 undefined 的类型问题；
- db.ts 中 MemoryLinkDB.saveMany 重复定义；
- overwrite scoped mode 对不匹配 / 未分类来源节点未记录 skippedIncoming 的测试失败；
- 多轮 UI 导入、弹窗类型、分支和世界分类问题。

历史绿色 SHA 不代表当前代码状态。最新核验 SHA 是 `519e2fd89bf7911650bc7c70c3a78d80e22b5add`，其 Run #532 类型检查和自动打标签均成功。后续任何修改都必须重新查询最新 HEAD 和 CI。

## 九、下一步必须实际执行的工作

1. 先重新读取本文件、PR #1、分支 HEAD、PR changed files 和最新 Actions。
2. 进入 P0，优先审计 fork-floor / ancestor cutoff：定位 PersonGraph、Canon、Story Theater、Memory Palace 的 ancestor selectors；确认每条 ancestor edge 的 forkFloor / origin mapping 是否参与过滤；补父线 fork 后新内容不可泄漏给旧子线的回归测试。
3. 审计 turn revision 的派生状态：追踪 source message + revision ID 到 MemoryNode、EventBox、Epistemic、PersonGraph、Canon、branch status 的所有写入路径；设计可撤销、可恢复、不会回滚无关后续消息的事务边界。
4. 复用 GroupChat Round-Robin per-member pipeline，实现 Story Theater 逐角色上下文隔离；shared scene narrator 只取 public-only；禁止将 actor-private Worldbook 汇总到共享请求。
5. 审计写入时 witness / audience：真实 participant / seen / heard / overheard / reported / told 和来源证据；无来源 fail-closed；不能从 roster / location 推断。
6. 审计 IndexedDB v82 的 migration、FullBackupData、分片备份、restore、UserSpace、删除级联；任何新 store 必须完整纳入全生命周期，不得只做 CRUD。
7. P0 稳定后实现 Unified Review Inbox，再做 EventBox 审核事务，再做历史记忆关联，再做 Extras，最后 Canon 完整集成。不要随意改变 P0–P5 顺序。
8. 每一批次都要写测试、类型检查、生产构建、核对 CI；失败时读取 job logs，修真正因，不用 `as any` 或强制断言掩盖错误。
9. 持续复用审计，确认第三方实现是否真正兼容后才移植。
10. 功能完成后统一进行浏览器与 Android 实机验收；在此之前 PR 保持 Draft / Open / 未合并。

## 十、每轮更新和交接规则

每轮开发批次结束后，直接更新 GitHub 上的本文件完整内容：
- 递增交接文档版本号；
- 更新日期、PR 状态、最新 HEAD SHA；
- 更新 CI Run ID、workflow、job 状态和覆盖范围；
- 记录本轮代码修改、测试、修复、风险；
- 保留全部长期需求、历史决策和专属记忆边界；
- 更新 P0–P5 的完成 / 未完成状态和下一步；
- 在末尾追加开发时间线（commit SHA、日期、修改内容、CI 结果）。

不要把本文件改成只有摘要的 checklist；不要另建平行交接总册；不要只写增量。新窗口必须能够仅凭最新完整版本理解项目并直接继续工作。

**当前交接起点：** 仓库 `YSND1/SullyOS`，分支 `feat/memory-organizer`，PR #1 仍为 Draft / Open / 未合并；最新已核验 HEAD 为 `519e2fd89bf7911650bc7c70c3a78d80e22b5add`；该 SHA 的 Run #532 类型检查与 PR 自动打标签均 success。下一步先重新核验实时远端状态，再从 P0 fork-floor / ancestor cutoff 开始实际开发。
