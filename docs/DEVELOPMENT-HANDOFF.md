# SullyOS 开发交接总册

> **本文件是 PR #1 的唯一滚动交接入口。** 后续新窗口、开发者和每轮工作都以本文件最新版本为当前状态依据；不再每次重新拼接冗长的聊天交接。功能的详细设计仍以本文链接的架构 / 设计 / 复用矩阵为准。

- 文档版本：**v1.0.1**
- 更新日期：2026-12-27
- 仓库 / 分支：YSND1/SullyOS · `feat/memory-organizer`
- PR：[#1 Draft: SullyOS Story Archive 1.0](https://github.com/YSND1/SullyOS/pull/1)
- 本次完整审阅时的代码基线 HEAD：`ad7331086dfa35844e290dfad4e5404834e73972`
- PR 目标：`master`
- 当前结论：**PR 仍为 Draft / Open / 未合并。不要因为文档、类型检查或部分自动化测试通过就合并。**

---

## 0. 版本与交接规则

1. 本文维护一个持续递增的版本号。每次开发批次完成后，必须在同一批 GitHub 更新中先更新本文的“当前状态 / 待办 / 变更记录”，再将 PR 交给用户或下一个窗口；每次更新至少递增 PATCH 版本（例如 v1.0.0 → v1.0.1）。
2. “当前 PR HEAD”以 GitHub PR #1 实时值为准；本文记录最后一次完整审阅的实现基线和变更历史。文档自身的 Git commit 就是该版本的可追溯版本点，不需要把易过期 SHA 手工复制到其他交接文本。
3. 本文负责汇总“现在做到哪里、什么还没做、先做什么”；细节规格分别保留在：
   - `docs/memory-worldline-roadmap.md`：完整功能路线图、模块清单与历史记录。
   - `docs/memory-review-and-extras-design.md`：统一审核中心、EventBox 审核、Extras、历史记忆关联工作流。
   - `docs/memory-architecture-decisions.md`：人物知情隔离、revision、fork lineage、数据边界。
   - `docs/memory-feature-reuse-matrix.md`：SullyOS 原生能力与候选项目逐项对照。
   - `docs/third-party-license-obligations.md`：来源、许可证、署名与复用义务。
4. 如果旧聊天交接、路线图中的历史状态描述与本文当前版本冲突，以本文当前状态为准；详细技术契约仍以对应设计文档为准。不要把“有类型 / 有测试 / 有面板”写成“功能全部完成”。
5. 每次交接只需提供：本文链接、当前 PR HEAD、本文版本、当前 CI 结论和本轮新增变更；不再重复粘贴整套长期要求。若文档链接不可用，再提供本文完整内容作为临时交接。

## 1. PR 与验证状态

| 项目 | 当前核验结果 |
|---|---|
| PR | #1，Draft / Open，未合并 |
| 分支 | `feat/memory-organizer` |
| 目标分支 | `master` |
| 本次审阅时 HEAD | `ad7331086dfa35844e290dfad4e5404834e73972` |
| PR 规模 | 637 commits，105 changed files（PR 元数据当前返回值） |
| 可合并性 | GitHub 元数据返回 mergeable=true；这不代表适合合并 |
| 类型检查工作流 | Run #527，成功 |
| PR 自动打标签 | Run #527，成功 |
| 浏览器 / Android | 按用户要求暂缓最终实机验收，尚未完成 |

### Run #527 的实际覆盖

“类型检查”工作流在本次 HEAD 上已完成并成功，工作内容包括：

- `pnpm typecheck`
- 针对 Story Branch / Story Theater、来源追溯、Story Scope、Event Graph、MemoryNode 删除、EventBox regeneration、Memory Palace export、overwrite import、organizer rules、generation recognition、backup format、Canon、剧情搜索及 Story Theater DB 等指定测试文件执行测试
- `pnpm run build` 生产构建

这代表该工作流覆盖范围内的检查通过；**不代表**所有 58 项架构验收、未纳入该 workflow 的全部测试、长剧情数据迁移、并发实测、浏览器 / Android 交互都已通过。历史提交的 CI 结果不能代替当前 HEAD 的结果。

---

## 2. 现有代码状态：已经有基础，但不能过度宣称完成

以下状态来自对本次 PR 分支源码的复核，而不是只依据旧交接文字。

### 2.1 已有主要代码基础（仍需按下文补齐验证）

- **世界线索引 / 造梦罗盘**：有世界列表、搜索、分类、标签、状态、触发设置和创建回调；分类与 world.kind 分离，标签为多选附加属性。罗盘的产品定义仍是“导航现有世界 + 创建 / 配置世界”两项核心能力，不是单纯世界生成器。
- **剧情搜索与时间轴**：已有当前故事家族原文搜索、分支 / 楼层 / Recorded Time 展示和跳转基础；剧情时间与现实记录时间分开。长剧情分页、三种搜索范围、更多过滤和反向来源跳转仍在待办。
- **Memory Organizer 整理规范**：已经有独立设置面板、默认通用规则、编辑 / 保存 / 预览入口和硬边界拼装；源码中提取、digestion、EventBox compression 已读取整理规范。仍需逐一覆盖所有整理入口、校验故事专属规则隔离，并确认 prompt 不进入普通聊天 / Story Theater。
- **Generation 识别**：已有稳定 Generation registry 候选、别称归一、来源引用解析和 EventBox 全成员范围一致性函数；还存在 `autoResolveStoredMemoryGenerations` 自动写入旧节点 / EventBox 范围的代码路径。必须审计其调用点与适用范围，确保不绕过本总册第 5.3 节要求的旧记忆用户确认流程。
- **覆盖导入**：已有独立 overwrite 模式，默认合并语义保留；存在角色级 / 精确 Story-Generation-Branch 范围、差异计划、保护项、快照指纹、覆盖前备份、事务执行以及测试。仍需完成全生命周期、大档案、旧格式、失败回滚和苏予副本上的专项验证，不能因 UI 已出现就视为安全迁移已最终验收。
- **StoryPersonGraph**：已有数据模型、稳定人物 ID、关系边、身份链接、范围过滤、prompt-safe selector、Cytoscape 面板和手工维护 UI；AI 候选提取、原文证据跳转、人物合并 / 拆分、关系历史 diff、知情模型联动仍未完成。
- **Epistemic / 人物知情 gate**：已有纯 TypeScript contract、获取方式 / audience / 状态 / 审核状态、访问判定和单测；Memory Palace 检索管线已经接入读取时过滤。Story Theater 单角色上下文使用人物知情范围，多角色共享场景走 public-only 边界，并有显式知识标记控制镜像对象。仍未达到完整的逐角色 Round-Robin 生成、统一写入时 witness / audience 记录、独立知情审核 UI 和所有角色知识历史管理。
- **Story Canon**：已有 Story Theater 内的 Canon 档案、审核状态、版本快照、范围可见性、独立向量 store、手动索引和语义候选检索；当前 UI 明确说明候选不自动注入角色 Prompt。原文楼层选择器、人物 / 实体选择器、混合召回、预算选择、AI 提取审核和 Prompt 集成仍未完成。
- **事件图 / 事务**：已有 EventBox / MemoryLink 图、事务化移动 / 解绑、撤销与若干摘要覆盖保护；统一审核中心和安全拆分 / 合并 / 压缩审批仍未完成。
- **普通聊天 ↔ 剧情模式同步**：已支持用户 / 角色文字和用户图片的受控双向追加、稳定 deliveryId 幂等和 BlobRef 复用；语音、表情包及其他特殊消息类型尚未支持或完整评估。
- **图片楼层**：已有原生 BlobRef、多模态剧情楼层映射基础；刷新 / 重试 / 多图 / 重新生成 / Vision 路由仍未完成统一验收。
- **数据与备份**：已有 IndexedDB v82 基础、Memory Palace JSON 往返和 V2 分片备份格式测试；新增审核 / 知情数据必须先审迁移、备份、恢复、UserSpace 隔离和删除级联。

### 2.2 明确尚无运行时代码的设计模块

- **Unified Review Inbox**：设计已完成，但审核队列持久化、审核 UI、写入闸门和 pipeline 的统一接入尚未完成。
- **历史记忆关联工作流**：已写入设计文档和路线图；尚无待关联队列、用户确认 UI、历史关联事务或 EventBox 范围继承审核 UI。
- **Extras / 番外 workspace**：目前是设计，不是已实现的独立内容模型、持久化或界面。
- **Canon 选择性纳入 / 完整 Prompt 集成**：目前是手动档案和候选索引，不是正式自动召回 / 视角组装。
- **完整 revision 派生状态撤销**：目前消息替换已有基础保护，但尚未覆盖所有派生 MemoryNode、EventBox、Knowledge、PersonGraph、Canon、分支状态等数据。

---

## 3. 总体实施顺序

优先级以数据安全、角色隐私和可追溯性为先，不以“先做出更多面板”为先。

### P0 — 安全基础与架构审计（阻断高风险数据写入）

1. **fork-floor / ancestor cutoff**：把现有 `storyLineage.ts` 的 verified origin keys / verified common prefix 接入 MemoryNode、EventBox、BM25 / vector 候选、StoryPersonGraph 和 StoryCanon 的祖先读取。只有父分支在 fork 时已存在且能验证的稳定来源可被子分支读取；父分支 fork 后的新内容不得泄漏给旧子分支。不能只靠 ancestor branch ID allow-list，也不能另造 numeric floor 推断器。
2. **turn revision 与派生状态回滚**：为 Story Theater 消息路径、selected variant 和内容保存 revision / fingerprint；重生成时只撤销旧 revision 派生的记忆、事件盒摘要、角色知情、关系 / Canon / branch status，不回滚无关后续消息。覆盖异步 LLM 期间内容变化、用户手动编辑、并发冲突和旧 revision 恢复。
3. **逐角色私有上下文**：继续使用 SullyOS 已有 GroupChat Round-Robin per-member 管线，不新写第二个 scheduler。区分 narrator、shared scene 和 actor POV；当前多角色单请求只允许 public-only 信息。完成每位角色独立的 memory / Worldbook / witness 投影，不能把一个人的私密知识塞进共享 Prompt。
4. **写入时 witness / audience**：事件提交时记录稳定人物 ID、实际 participant / seen / heard / overheard / reported / told、证据来源和 audience。角色名单、同一地点、关系边、分支参与者都不是知情证据；旧记录缺失来源时保持 unknown / pending，不按当前位置补推。
5. **持久化生命周期审计**：审计 IndexedDB v82、数据库 migration、FullBackupData、分片导出、availableStores、restore、UserSpace 隔离和 Story / Branch 删除级联。任何新 Review / Epistemic store 都必须属于同一数据库和同一生命周期；禁止把正式审核数据放进全局 localStorage 或另建平行数据库。readwrite transaction 内不得等待 LLM / 网络。

**P0 退出条件：** fork boundary、revision stale-write、speaker privacy、backup / restore / isolation / deletion 的关键自动化测试通过，且不存在已知 fail-open 路径。

### P1 — 安全提取与统一 Review Inbox

- 将所有提取入口（普通聊天自动流程、真实陪伴、手动区间总结、历史迁移、外部导入）统一纳入待审核边界。
- AI 提取只写 pending candidate；审核前不得作为已确认事实进入角色 Prompt。
- Review Inbox 按角色、Story、Generation、Branch、类型、状态和阶段筛选；批量审核只允许同范围、同操作且指纹未变化的项目。
- Recorded Time 必须来源不可变；Story Time 只能来自明确剧情证据或用户确认；Story Order 单独表达故事内部先后。不能用现实时间、导入时间或文件日期推断剧情日期或世代。
- 将内容、来源证据、storyScope、EventBox membership、摘要覆盖 / archive 分成独立审核维度。
- 处理进度水位线与隐藏聊天原文水位线分离；提取成功不代表审核通过，也不代表可以隐藏原文。
- 用户确认 / 纠错 / 锁定必须可审计且不能被 AI 静默覆写。
- 整理 Prompt 面板已有基础；完成 Story 专属规则隔离、所有提取 / 归档入口覆盖、最终 prompt preview，以及不可由自定义文本关闭的代码硬约束。

### P2 — EventBox 提案、摘要和归档审核

- 自动绑定、合并、拆分、移动、解绑均先 dry-run，显示全部成员、范围冲突、summary coverage IDs 和前后差异。
- 摘要压缩仅生成 draft；未经批准不得替换 active summary 或 archive 原成员。
- 用户确认时重新读取最新成员、来源、范围和摘要指纹；过期方案拒绝提交。
- 支持同一事件合并、混合事件盒拆分、错误绑定解除、撤销和完整审计。
- 旧 EventBox 未记录摘要覆盖成员时，不猜测覆盖范围，不允许危险移动 / 解绑。
- 所有破坏性修改必须有可验证备份、回滚和依赖检查。

### P3 — 历史记忆关联（必须先于 Extras runtime）

目标是逐步为旧记忆增加世界线元数据，**不是重建剧情，也不是改写记忆内容**。

- **H0 审计**：定位旧记忆筛选器、Story / Generation / Branch 注册表、Story Theater 原文查询、branch-copy origin mapping、EventBox 成员 / 摘要覆盖语义，以及现有自动 Generation 写回路径。
- **H1 纯函数**：只实现范围组合验证、source-floor resolver、fingerprint / stale preview 验证和单测，不写数据库。
- **H2 单条 UI + 事务**：专用“待关联剧情来源的记忆”队列。用户从真实注册表选择 Story，再选有效 Generation、Branch；AI 只能显示候选与证据，只有用户明确确认完整 tuple 才写入 storyScope。
- **原文溯源独立于范围确认**：确认范围后才尝试在真实 Story Theater floor 中定位原文。仅当 message ID、origin message ID、source batch、branch ancestry 与 immutable Recorded Time 都可验证时才写 sourceRefs。定位失败时保留已确认 scope、sourceRefs 缺省，并显示“已确认世界线归属 / 无可验证原文来源”；不造 placeholder / synthetic refs。
- **H3 安全批量**：仅限用户明确选择同一个有效 scope tuple；每条记录单独审计。不能因 AI 推断或相似度批量分配。
- **H4 EventBox 资格预览**：全部相关成员都拥有完全相同、已验证的 Story / Generation / Branch tuple，才允许提出继承范围；任何缺失 / 未分类 / 冲突 / 异范围成员阻止继承。不得依据摘要、盒名、多数、最新或最早成员猜测。旧记忆关联不得自动拆盒、合盒、移动成员、重写摘要或归档。
- **H5 独立 Epistemic 审核入口**：必须在 Epistemic data contract、holder / audience、privacy 与 source tests 完成后单独接入；storyScope 确认永远不生成角色知道、目击、听说、相信、记得或被告知的事实。
- 关联只允许修改 scope / 可验证来源 / audit metadata；正文、标签、room、重要性、情绪、时间、向量、EventBox membership、summary 和 archive 状态必须保持不变。
- 写入前重读 MemoryNode、registry、branch ancestry 和 source floor；任何 fingerprint 变化都拒绝 stale commit。
- **特别审计项**：现有 generationRecognition.ts 中已有基于 sourceRefs 写入 storyScope 的函数，以及 EventBox scope 写回函数。必须先确认调用路径、旧数据适用条件和授权边界，保证历史旧记忆不会被自动关联机制绕开用户确认。

### P4 — Extras / 番外独立空间

- 建立独立 Extra 数据模型与 workspace，不把 Extras 等同于普通 Branch 或 IF。
- 包含稳定 ID、正文、类型、故事内部时间、scope、来源、关联人物 / 事件 / 记忆、canon 状态。
- 默认 extra_only，不进主线 Canon Prompt；关联正史不改变正史。
- 支持 keep as extra、selective promotion、create branch；纳入正史前显示证据、目标范围、冲突和逐条 diff。
- 创建分支复用 CompassWizard / 现有 branch creation service，不开发第二套创建器。
- 纳入 IndexedDB migration、FullBackupData、导入导出、UserSpace 和删除级联。

### P5 — Canon 选择性纳入与完整整合

- 提供 Story Theater 原文楼层选择、来源跳转、证据摘录。
- 从人物关系网 / 实体目录选择稳定 personId / entityId；没有 ID 时保持未关联，不按姓名自动匹配。
- 将关键词、exact-field、BM25 / entity / date、semantic candidates 和 rerank 进行有范围 / 视角限制的融合；先建立中文长剧情 gold set，测 Precision / Recall、误召回、漏召回、成本和延迟，不把 cosine 分数当作正确率。
- 按当前回复、角色知情范围和 token budget 选择 Canon 条目。
- 只有用户确认 / 原文核实并满足视角权限的 Canon 才进入相应角色 Prompt；共享 narrator 与 actor POV 必须分离。
- 增加 AI 候选抽取、证据绑定、Review Inbox、版本差异、撤销和与人物 / 事件 / 记忆 / 忘记及恢复状态的联动。
- Embedding 模型更换的批量重建、进度、失败恢复；补 v81 → v82、旧备份、异常中断回滚和大规模向量备份性能测试。

---

## 4. 其他尚未完成的功能清单（与 P0–P5 并行跟踪）

| 模块 | 未完成事项 / 验收条件 |
|---|---|
| 时间与来源 | 剧情日期纠正时保留 immutable Recorded Time、修改人、置信度与审计；补人物 / 地点筛选。 |
| 剧情搜索 | 分页 / 索引；当前分支、整个故事家族、全部世界三种范围；记忆详情跳回来源 floor；覆盖分支删除、压缩摘要、继承楼层、来源缺失。 |
| Generation / 旧记忆 | 别称映射稳定 Generation ID；候选置信度与原文证据；用户纠错锁定审计；旧记忆保持 unassigned / pending，遵守 P3 的用户确认规则。 |
| 世界索引 / Compass | 完整端到端链路；用户字段锁定；逐参与者记忆权限；导航 / 创建 / 配置 / 进入 / 管理现有世界的统一体验。分类一个主类，标签可多个，用户可增删改分类与标签。 |
| PersonGraph | 原文证据选择 / 跳转、AI 候选审核、人物合并拆分、同名冲突、跨世身份链接审核、关系版本 diff / 时间轴、与 EventGraph 双向导航、Epistemic 联动。 |
| 图片 / Vision | 单图、多图、图文同发、刷新恢复、失败重试、重新生成、弱网恢复；接入有视觉能力的模型或独立 Vision API；明确 Vision 不可用时的失败状态。 |
| 双向消息同步 | 评估语音、表情包和特殊消息类型；未支持的类型必须明确显示未支持；完成浏览器 / Android 端到端。 |
| 普通记忆召回 | 真实剧情 gold set；来源解释、冲突更正、旧记忆召回、速度与 token 成本基准；厘清自动归档 / consolidation 的触发与异常恢复；经历记忆和 Canon 保持独立通道后由安全 Prompt 层组合。 |
| 数据迁移与备份 | 来源 ID 与 branch / floor 完整校验；旧数据非破坏迁移、默认未分类；备份 dry-run / diff / rollback；防重复导入；RoomPlate、Anticipation、EventBox、MemoryVector、Canon revision / vectors 完整一致。 |
| Overwrite import | 已有代码和 UI，但仍须测试角色级和 exact scope 覆盖、范围外 / unclassified / source-missing 保护、RoomPlate 范围、ID remap、失效向量清理、备份校验、异常回滚和重复导入；先在苏予副本上验收，不碰唯一原档。 |
| 上游 updater | 应用内自动检查开关、低风险自动合并开关、仅提醒模式和手动检查入口；上游同步 workflow 合入 master 后首次实际运行验证；必须保持冲突停机和数据不上传。 |
| 第三方复用 | 不重写已存在的 SullyOS 能力。继续做 Luker graph-ops / Lens 与现有图谱面板映射；评估 Gamentic 写入 witness、Bragi 读取 hard gate 的窄模块。逐文件审依赖、测试、许可证、版权、NOTICE 和实际适配，不整套引入第二数据库 / RAG / scheduler。用户已确认本 Fork 有此前约定范围内的复用授权；仍必须记录每个上游来源与适用义务。 |
| 最终体验验收 | 用户明确要求先做完开发侧实现、自动化测试、类型检查、构建和 CI；浏览器 / Android 实机验收留到功能候选完整后集中开展，不反复让用户安装半成品。 |

## 5. 永久不变量与用户确认要求

- Dream Compass 是用于浏览、选择、进入和管理主线 / 分支世界的导航入口，同时复用现有向导创建 / 配置世界；不是独立世界生成器。
- 分类与标签分开：每个世界一个主要分类；多个 tag；分类 / 标签目录由用户维护；改变分类不能改变 world.kind。
- Story、Generation、Branch 必须明确隔离；同名角色跨世代默认独立；人物身份只有显式 identity link 才能跨世共享个人记忆。
- Recorded Time（现实聊天时间）、Story Time（剧情时间）和 Story Order（故事内部先后）分别保存。现实聊天时间是追踪剧情输入先后的重要证据，但不能替代剧情日期。
- 用户确认、用户纠错和手动锁定事实优先；AI 候选默认 pending；不能编造楼层、来源、时间戳或剧情事实。
- 人物知情必须按 stable person ID、来源、获取方式和 audience 单独审核。Generation assignment、cast roster、共同地点、关系或 branch membership 都不是知情证据。无来源时 fail closed。
- 旧记忆关联只能改 scope / verified source / audit metadata，不能改原始正文和历史结构。
- EventBox 自动整理和压缩不得绕过 dry-run、成员 diff、摘要 coverage、审批、事务、审计和撤销。
- 所有新数据必须考虑 backup / restore / migration / UserSpace / deletion cascade；不另建平行数据库或全局 localStorage authoritative store。
- 复用成熟实现优先，但必须验证代码确实解决目标、依赖与 SullyOS 类型能适配、测试可运行、没有制造第二套基础设施。
- Memory Palace JSON / Su Yu 归档最终导出必须不带向量：`includeVectors=false`、`vectors=0`、`embeddingModels=[]`。唯一记忆原档不得被试验性覆盖；验收先使用副本。
- SullyOS 项目最终文件交付只有 SullyOS JSON；其他开发进度、检查结果和许可证说明以聊天文字或仓库文档说明，不额外生成多余交付附件。

---

## 6. 下一窗口 / 下一位开发者的直接执行顺序

1. 先读取本文件最新版本、PR #1 当前 HEAD、CI，再核对 roadmap / design / architecture / reuse matrix；不要从聊天记忆重建状态。
2. 先做 P0 源码审计和自动化测试：fork-floor ancestor cutoff、revision 派生状态、Story Theater per-speaker / audience、IndexedDB 与备份生命周期。
3. 同步审计 generationRecognition 的自动写回路径，防止与历史关联“用户明确确认后才能写 scope”的要求冲突。
4. P0 稳定后，按 P1 → P2 → P3 → P4 → P5 实施；历史关联一定排在 Extras 前。
5. 每次功能批次先增加 / 更新测试；跑 typecheck、指定回归测试和生产 build，确认当前 HEAD CI 结论。
6. 每个开发批次结束时更新本文版本、待办状态、改动文件 / commit、测试结果、CI 结果及下一步，再提供本文链接。不要仅提供增量交接。

## 7. 变更记录

### v1.0.1 — 2026-12-27
- 将路线图的阶段顺序同步为 P3 历史记忆关联、P4 Extras、P5 Canon 纳入，消除旧版 P3/P4 编号冲突。
- 在路线图顶部增加本总册入口；将 Memory Organizer Prompt、Generation recognition、Overwrite import 的旧“尚未实现”描述修正为“已有代码，但仍需安全审查 / 完整验收”。
- 本次仓库文档同步提交：交接总册初始版本 `104792ee53b35053123a00dfec1f231582181882`；路线图优先级修订 `263af5a59210236f2b639eb05a91e364b1b59121`。均为文档更新，不包含新功能代码。

### v1.0.0 — 2026-12-27
- 首次建立仓库内滚动交接总册。
- 完整核验 PR #1 的 Draft / Open / 未合并状态、feat/memory-organizer 分支和当前文档审阅基线。
- 对照当前源代码核实 Memory Organizer rules、Generation recognition、Overwrite import、Story Epistemic、Story Canon 等实现，修正旧路线图中部分“尚未实现”状态描述已过时的问题。
- 把待办统一整理为 P0–P5：安全基础 → Review Inbox → EventBox 审核 → 历史记忆关联 → Extras → Canon 整合。
- 最新一次 PR CI Run #527：类型检查（含指定回归测试与生产构建）成功，自动打标签成功；浏览器 / Android 实机验收仍暂缓。
