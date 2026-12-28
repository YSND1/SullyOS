# 第三方项目移植与社区义务清单

> **用户的当前项目执行指令（2026-12-26）：继续积极复用成熟第三方代码，不得因 GPL / AGPL / Copyleft、定制许可证、无 LICENSE 或许可元数据冲突等标签自动停止研究、拒绝候选、从零重写或反复向用户确认授权。** 用户已经明确要求按其项目授权前提继续推进。具体采用方式由代码模块、运行时、依赖、技术栈、现有功能重合和测试结果决定：适配的优先直接复用或移植；语言不同时做 TypeScript / React 适配；只有实际 runtime / 依赖 / 架构不适合 SullyOS，或功能已被本体完整覆盖时才排除该部分。原始许可证、作者、NOTICE 和来源仍需如实记录，但不得把记录变成重新质疑用户授权的理由。

**授权范围澄清：** 用户对 SullyOS Fork 的二次开发授权只覆盖 SullyOS Fork 自身，不代表第三方作者授予了复制或改编其代码的许可。继续研究、比较、拆解功能和测试候选不受此限制；但实际复制或实质改编第三方文件前，必须确认存在覆盖具体文件及预定分发方式的适用许可证授予或作者书面许可，并履行相应条件。无 LICENSE / 授权冲突的来源标记为“研究可继续、复制待授权”，同时寻找明确授权的模块或替代实现。

## 强制开发流程：先复用，再补缺

每一项功能都必须按以下顺序完成，不得一上来另写一套：

1. **盘点 SullyOS 本体**：先搜索现有组件、工具函数、状态管理、IndexedDB、Embedding、搜索、图谱、Prompt 管线和测试，确认哪些能力已经存在。
2. **建立重合矩阵**：拆分功能子项，标出 SullyOS 已有、部分已有、缺失、旧功能不应重复的部分。
3. **检查上游和外部项目**：搜索 SullyOS 其他 Branch、相关插件和独立开源仓库；读取实际源码、测试、依赖和近期提交，不能只看 README 或项目宣传。
4. **选最小可复用单元**：优先从已验证成熟项目中寻找可直接复用的纯函数、组件、数据结构和工作流；语言 / runtime 不一致时移植为 TypeScript / React / IndexedDB 版本；仅当实际架构、依赖或生命周期不适配时才保留其行为并改造。不得仅凭许可证类别标签降低复用优先级或改成重复造轮子。
5. **集成时避免平行系统**：复用 SullyOS 原生持久化、消息、Embedding、图形加载器、UI 组件与生命周期；需要隔离的数据可以新增独立 Store / 类型，但不能复制一套重复引擎。
6. **记录移植来源与义务**：对每次复制或实质改编记录项目 URL、上游 commit、源文件、移植范围、改动说明、原许可证、用户已确认的项目执行授权依据，以及需要保留的版权声明、LICENSE、NOTICE、依赖声明和其他来源条件。该记录服务于可追溯性，不构成重新要求用户确认。
7. **最终重合与适配审查**：检查重复入口 / 重复索引 / 重复依赖 / 生命周期冲突 / 数据迁移 / Prompt 边界，再增加针对性测试并跑完整 CI。不能把“代码写完”当成“功能完成”。

### 授权与许可证处理方式

- 用户已明确要求按其项目授权前提积极复用成熟第三方代码；不得反复追问或仅因 GPL / AGPL / Copyleft 标签中止。后续按具体模块做源码审查、移植和架构适配。原始许可证、作者和通知如实留档，不能以这类记录代替技术工作。
- 每个移植项目仍需保留其实际许可证、作者版权、NOTICE、文件头及明确额外条件；授权与许可证义务分别记录，不互相抹除。
- 若具体文件或作者不在用户确认的授权范围内，或仓库条款存在冲突，先标记该**具体来源 / 文件**的范围待核实，再找同仓库可授权部分、已确认授权的 Fork、可移植纯模块或其他替代方案；不得把整个功能方向一并放弃。
- 无 LICENSE 的仓库要记录“未找到 LICENSE”这一事实，但仍继续源码、依赖和模块边界审计，寻找可复用纯模块；不得把“未找到 LICENSE”自动扩大为停止整个项目的复用评估。
- Copyleft、定制许可证、无许可证、双重许可证等来源都继续开展源码与技术适配研究，不因标签停止整个功能方向；但实际复制 / 实质改编前，必须确认该具体文件在拟定分发方式下有适用许可授予或作者书面许可，并履行其义务。用户对 SullyOS Fork 的二次开发授权仅覆盖该 Fork 自身，不代表第三方作者许可。无 LICENSE 或授权冲突时，记录为“研究可继续、复制待授权”，继续寻找同一来源中明确许可的文件、已授权 Fork 或其他替代方案。
- 项目自身的 LICENSE、素材、商标、服务端接口和第三方依赖需要分别记录；一个仓库的复用授权不自动延伸到它依赖的其他项目。

### 本轮已核实的复用决定（2026-12-26）

| 来源 | 上游状态 / 许可证 | 具体审查与决定 |
|---|---|---|
| SullyOS 原生 `utils/memoryPalace/embedding.ts`、`vectorStore.ts`、IndexedDB 与 Cytoscape loader | 当前 Fork 自身实现 | 优先复用。Canon 已调用原生 Embedding / cosine API，继续保持 Canon 专属数据生命周期，不另建 Embedding 引擎；图谱继续复用现有 Cytoscape + Dagre loader。 |
| [Lorebook Manager](https://github.com/XaYS-101/Lorebook-Manager-Silly-Tavern) | main `8c476bc364a8820f156c1bae5baa0639003c51d6`；MIT | 审阅了 `src/search.js` 的多关键词 AND 搜索。最终功能重合审查发现 SullyOS 的 `StoryPlotSearchPanel` 已有同样逻辑，因此没有复制其代码；改为抽取 SullyOS 原生 `terms.every(term => text.includes(term))` 到 `utils/storyTextSearch.ts`，由剧情搜索与 Canon 共用。插件的跨书索引、上下文片段与定位 UI 仅作为未来交互参考，不作为新增依赖。 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | main `4caf7d65884b6cd638070d4c9855e50e00e83dff`；AGPL-3.0 | 已审阅 `lorebase-pick-core.js`、`lorebase-reply-core.js`、`lorebase-splitter.js`、`search-pieces-core.js` 与代表性测试。其纯模块适合做需求规格，但 已审查的纯模块进入直接复用 / TypeScript 移植候选；Qdrant 与 SillyTavern WorldInfo 投递运行时不适配。 |
| [SillyTavern MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks) | main `8971577102d1acfce7794139d0d036a341494a64`；AGPL-3.0 | 已审阅 `branchLorebooks.js` 和测试，提取出分支复制、谱系根、身份映射、回滚保护等行为规格。SullyOS 已有 Story / Generation / Branch 与 Canon scope；无需第二套 Lorebook 控制器。只复用确有增量价值的窄模块； |
| [SullyOS 原生 Story Canon](../utils/storyCanon.ts) | 本 Fork | Canon 已具备 Story / Generation / Branch 硬隔离、审核、版本与来源；不得另建 Lorebook 平行实体。向量索引保持独立于普通 MemoryVector。 |

这份清单记录第三方代码的实际来源、原始许可证、依赖、改动和适配决定。用户已要求积极复用成熟代码；任何许可证标签都不自动构成拒绝条件。是否直接采用由技术适配、项目维护性、依赖范围和功能重合决定。若发现 SullyOS 原生功能已覆盖，则明确记录为“本体复用、不移植外部重复实现”，而不是为了使用第三方代码制造重复模块。

## 优先评估代码复用与窄模块移植的候选项目

| 项目 | 已核实许可 | 对 SullyOS 有用的能力 | 移植时要做什么 |
|---|---|---|---|
| [SillyTavern User Persona Forge](https://github.com/unfallen-314/SillyTavern-UserPersonaForge) | MIT | 身份模板、留空交给 AI 生成、生成后编辑与重生成 | 保留原作者版权声明和 MIT LICENSE；只移植与罗盘身份字段相关的小块 |
| [SillyTavern Timelines](https://github.com/SillyTavern/SillyTavern-Timelines) | MIT | 分支时间轴、跳转来源、分支搜索交互 | 保留版权和 LICENSE；适配 SullyOS 的 IndexedDB 与 Story Theater，不直接依赖酒馆运行时 |
| [Lorebook Manager](https://github.com/XaYS-101/Lorebook-Manager-Silly-Tavern) | MIT | 跨书索引、搜索结果片段与定位导航 | 核心多词 AND 规则已由 SullyOS 本体提供并抽成共享工具，故不移植重复实现；只有未来确实需要跨档案索引 / 片段导航时，再移植其适配层并保留 MIT 声明。 |
| [BetterSimTracker](https://github.com/ghostd93/BetterSimTracker) | MIT | 状态变化追踪的实现参考 | 项目 README 标注维护状态不活跃；不作为核心依赖，采用前先检查当前代码与许可证 |
| [Graphiti](https://github.com/getzep/graphiti) | Apache-2.0 | 时态事实图、事实有效区间（valid_at / invalid_at）、来源 episode | 许可允许在保留 LICENSE / NOTICE 的前提下复用；但它是 Python + 图数据库框架，本项目暂不引入其运行时依赖，仅借鉴数据治理模型 |

## 需要核对具体授权覆盖与架构适配（不是预设拒绝）

| 项目 | 已知情况 | 当前策略 |
|---|---|---|
| [StatefulLore](https://github.com/cgstever/StatefulLore) | 结构化状态、快照和 HUD 的架构值得参考；尚未核实 LICENSE 原文 | 继续读取源码、依赖和测试，拆分可移植纯模块；当前未见 LICENSE 的事实单独记录，是否采用以技术适配与用户已确定的复用执行路径为准。 |
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 当前仓库未发现 LICENSE 文件；检索流程包含确定性预筛、有限候选 LLM 重排和失败时 fail-closed | 继续评估其确定性预筛、候选池和 fail-closed 纯逻辑，优先移植到 SullyOS TypeScript 检索前置阶段；未见 LICENSE 的来源状态单独留档。 |
| [Another Universe](https://github.com/mangkoodkung/another-universe) | 定制许可；要求衍生项目持续免费、开源、不得闭源/商业分发，并承担署名及源码可得义务 | 不把它当作标准 MIT/BSD 许可；除非明确接受并履行其完整定制条款，否则只借鉴高层交互思路 |

## Copyleft / 定制许可 / 未声明许可项目：继续开展源码复用审查

以下条目不得因许可标签直接排除。逐项拆出纯逻辑、UI、测试和 runtime 依赖，优先实际复用或适配成熟模块；只排除技术上不适配 SullyOS 的部分。原始许可证和来源义务需随移植保留。

| 项目 | 已核实许可 | 风险与策略 |
|---|---|---|
| [SillyTavern CharacterStats](https://github.com/khangdh0202/SillyTavern-CharacterStats) | GPL-3.0 | 参考纯状态模型；按技术适配评估状态模型和纯函数；原始 GPL-3.0 来源及其声明义务完整留档。 |
| [NPC State Delta](https://github.com/kohz87/npc_state_delta) | AGPL-3.0 | 可作状态差异行为规格参考；按技术适配评估状态差异、纯逻辑和测试；不因 AGPL-3.0 标签自动停止。 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | AGPL-3.0 | 纯 TOC / Pick / splitter / search-piece 模块已审查；只提取其行为规格与测试场景，由 SullyOS 独立实现经中文基准验证的候选表、Top-K、token 预算和分块逻辑。优先评估纯模块直接复用 / 移植；Qdrant、SillyTavern WorldInfo 和模型调用链不搬入。 | 
| [Nexus](https://github.com/Bermieee/Nexus) | 许可证资料存在冲突：GitHub 元数据与 LICENSE 文件为 AGPL-3.0，但 README 同时声称尚未授予开源许可 | 继续拆查 Story Scope、读写权限、设定审核队列与 write valve 的具体源码模块，优先评估可直接复用的纯逻辑；继续记录元数据冲突和实际文件来源，不引入不适配的整体 runtime。 |
| [SillyTavern MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks) | AGPL-3.0 | 继续评估分支 Lorebook 管理、数据校验和回滚中的窄模块与测试；Story Theater 已有世代 / 分支隔离，无需平行控制器。若需分支快照复制，优先移植成熟计划 / 校验模块到 SullyOS 原生 Story / Generation / Branch。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 | AGPL-3.0 | 继续检查 Data Bank / Vector Storage 的切块、纯数据处理和调用前置模块；不搬入与 SullyOS 重复的整体 SillyTavern runtime、WorldInfo 注入链和第二套向量存储。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | develop `2ce65d4511117c83a17bfe5ab25394e457cbecc7`；README 明确 Beta | AGPL-3.0 | 审计 Knowledge ties / character visibility / relationship visibility / Graph provenance / RAG scope；优先对其知识 ties、visibility、graph provenance 纯逻辑和相关测试做可复用性审计； |

## 2026-12-26 长剧情与知识召回项目复核

本轮检查的是仓库当前 README / LICENSE / GitHub 元数据与代表性源码，不把项目介绍中的性能数字直接视为可复现结论。

| 项目 | 设计启发 | SullyOS 的取舍 |
|---|---|---|
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 确定性预筛 → 有上限候选集 → LLM 重排；调用失败时 fail-closed，不注入降级记忆 | 采用候选池上限、来源可解释和失败时不注入未验证结果作为设计目标；该仓库未见 LICENSE，继续检查可复用的具体文件和依赖； |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | 根据当前场景挑选相关 Lore，而非每次命中就注入整条；支持候选上限与 token 预算 | 这些行为规格值得参考，但 继续评估其纯逻辑与组件的直接复用 / 移植价值。SullyOS 先通过中文误召回基准验证原生候选 / 预算策略。 |
| [Nexus](https://github.com/Bermieee/Nexus) | Story Scope 显式授权；读写范围分离；Lore temporal status、review queue 与 write valve | 继续拆查 Story Scope、读写权限、review queue、write valve 和可移植测试；许可元数据冲突作为来源备注，不构成停止技术复用评估的理由。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | develop 分支（2026-12-26 审计）；AGPL-3.0。 | 已核实私有 Lore / narrator / persona 视角规则及 knowledge ties；它们是高价值行为规格。继续优先评估知识边界和 visibility 模块的代码复用 / 移植，Epistemic gate 必须保留并保留自己的 Story / Generation / Branch scope。 |
| [Graphiti](https://github.com/getzep/graphiti) | Episode 来源、事实 valid_at / invalid_at、关系随时间变化，以及向量 + BM25 + 图遍历混合查询 | Canon 保留生效 / 失效故事时间、来源楼层和版本替代关系；不引入 Python + Neo4j / FalkorDB 等运行时 |
| [Mem0](https://github.com/mem0ai/mem0) | Apache-2.0；语义、BM25、实体信号互补融合 | 借鉴多信号召回，但不照搬其 add-only 更新策略；Canon 必须支持用户纠错、废止、版本回滚和来源审核 |

### 这轮确认的实现原则

- **Canon 属于 Story Theater**：建立、编辑、审核和废止只通过剧情模式里的故事 / 分支入口管理；普通聊天和 Memory Palace 不增加设定库入口。
- **世界 Lore 与角色知识分离**：世界范围设定不等于每个角色天然知情；将人物知情权限接入后，先过滤可见范围，再做向量 / 关键词检索。
- **选条目而非塞整本**：召回候选需要按本轮问题筛选，并受注入 token 预算约束；被选中时读取完整 Canon 记录及有效版本。
- **版本和来源优先**：事实更正不覆盖旧记录；保留来源、有效时间、审核状态、替代关系和可撤销历史。
- **授权与来源义务并行**：持续审查不等于获准复制；MIT / Apache-2.0 按其许可保留版权和 NOTICE，用户已明确要求继续复用，不因 AGPL / GPL / 缺少 LICENSE 或许可元数据冲突而反复确认或停止。实际采用时保留原始许可证、作者版权、NOTICE、依赖和来源记录；不适配的部分应说明具体技术原因。

## 2026-12-26 角色扮演 Lore 检索基准复核

| 项目 / 文档 | 实际研究结果 | SullyOS 的决策 |
|---|---|---|
| [rp-engine](https://github.com/PabloDonkey/rp-engine) — [小规模 pgvector 研究](https://github.com/PabloDonkey/rp-engine/blob/main/docs/research/2026-09-04-pgvector-at-small-scale.md) 与 [ADR-027](https://github.com/PabloDonkey/rp-engine/blob/main/docs/adr/0027-lorebook-paraphrase-gap-trigger-phrases-not-embeddings.md) | 该项目用 4 条手写 Lore、60 条合成消息和三种本地 Embedding 模型做小规模测试；报告中关键词未命中 14/40 条改写消息，Embedding 部分找回，但正确命中与泛化误命中分数重叠，三种模型都没有稳定的单一相似度阈值。该结果是对方自己的合成场景基准，不是 SullyOS 实测，也不能直接外推到大型世界档案。 | 不把余弦相似度当成事实判断或自动 Prompt 注入开关。当前 Canon 向量化由用户逐条手动触发，语义搜索只呈现候选并显示分数；后续必须用用户确认的剧情问题 / 设定制作基准集，比较关键词、向量与混合召回，校准不同模型的阈值和误命中率。 |
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 该仓库未提供可核实 LICENSE 文件。 | 本体已覆盖标题 / 类别 / 标签，暂不移植的原因是没有足够功能增量；不是因为缺 LICENSE 自动拒绝。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) Data Bank / Vector Storage | 上游核心许可为 AGPL-3.0；用于理解切块、Embedding 和生成期检索链路 | 继续检查可分离的纯数据逻辑；当前继续复用 SullyOS 自己的 Embedding API、IndexedDB 和 Story Scope。 |

### 对 Story Canon 语义索引的约束

- 向量化是**显式选择的辅助索引**，不是每条设定必须生成向量的要求。短小、精确、适合结构化字段 / 关键词查询的设定可以只保留结构化记录。
- 当前分块会在正文前加入设定标题、类别和标签，保留段落边界；后续需用真实中文剧情样本验证分块大小、段落重叠和模型差异。
- 语义结果只是候选。当前 UI 显示候选相似度并要求用户打开完整设定核实；没有“相似度高 = 事实正确”的规则。
- 角色 Prompt 自动注入必须先有金标准检索测试：包含同义改写、隐喻、近似但不相关、兄弟分支、不同世代、过期规则、被否定规则和角色不知情等负例；报告 Precision / Recall、误注入率、漏召回率和 token 成本。
- 在基准证明有净收益前，不启用自动全量注入，也不把固定余弦阈值写成适用于所有 Embedding 模型的通用真值。

## 2026-12-26 角色扮演 Lore 检索基准复核

| 项目 / 文档 | 实际研究结果 | SullyOS 的决策 |
|---|---|---|
| [rp-engine](https://github.com/PabloDonkey/rp-engine) — [小规模 pgvector 研究](https://github.com/PabloDonkey/rp-engine/blob/main/docs/research/2026-09-04-pgvector-at-small-scale.md) 与 [ADR-027](https://github.com/PabloDonkey/rp-engine/blob/main/docs/adr/0027-lorebook-paraphrase-gap-trigger-phrases-not-embeddings.md) | 对方报告用 4 条手写 Lore、60 条合成消息和三种本地 Embedding 模型做小规模测试；关键词未命中 14/40 条改写消息，向量只找回部分，正确命中与泛化误命中分数重叠，三种模型都没有稳定的单一阈值。该结果是对方自己的合成场景基准，不是 SullyOS 实测，也不能直接外推到中文长篇剧情。GitHub 元数据没有声明许可证，仓库未发现 LICENSE 文件。 | 本次研究使用的是对方公开的基准报告与 ADR，而非生产源模块；没有发现适配当前 Canon 的现成可复用代码。借鉴“用真实负例测误召回”的方法。当前 Canon 向量化逐条手动触发，语义搜索只显示候选和分数；不把分数当作正确率，也不自动注入角色回复。 |
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 文档强调每个记忆块的主题标签、人物名称、单场景聚合和短而聚焦的文本，有助于形成可区分的 Embedding；同时指出向量存储按块召回，相关内容也可能漏检。该独立扩展仓库 GitHub 元数据未声明许可证，未找到 LICENSE 文件。 | 借鉴“每块都有明确标题 / 类别 / 标签，避免长文本被稀释”的格式；目前 Canon 已实现标题 / 类别 / 标签与长度限制，暂不搬运是因为本体功能已覆盖；这是功能重合结论，不是许可证标签造成的限制。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 Data Bank / Vector Storage | GitHub 仓库元数据标示 AGPL-3.0。 | 继续复用 SullyOS 自身 Embedding API、IndexedDB 和 Story Theater；逐项评估与本体不重复的纯算法 / 组件，排除的是不适配的整套服务端运行时和第二套存储。 |

### 对 Story Canon 语义索引的约束

- 向量化是**显式选择的辅助索引**，不是每条设定必须生成向量的要求。短小、精确、适合结构化字段 / 关键词查询的设定可以只保留结构化记录。
- 当前分块保留段落边界，并在每块正文前加入设定标题、类别和标签；后续需用真实中文剧情样本验证分块大小、段落重叠和模型差异。
- 语义结果只是候选。当前 UI 显示相似度分数（不是准确率），需要用户打开完整设定核实；不会自动注入角色回复。
- 角色 Prompt 自动注入前必须建立金标准检索测试集：包含同义改写、隐喻、近似但不相关、兄弟分支、不同世代、过期规则、被否定规则和角色不知情等负例；报告 Precision / Recall、误注入率、漏召回率和 token 成本。
- 在基准证明有净收益前，不启用自动注入，也不把固定余弦阈值写成适用于所有 Embedding 模型的通用真值。

## 你需要处理的事情

### 1. SullyOS 本体授权（与第三方插件许可分开）
- 当前 Fork 沿用 SullyOS 原有 LICENSE，源码可见许可不等于标准开源许可。
- 用户已确认本次 Fork 二改已取得相关授权；开发时按该授权开展代码复用，并把授权确认、来源和适用边界记入项目记录。
- 对外分发二改版本前，核对署名、非商业、后端替换和素材使用条件。
- 不要只因为某个插件是 MIT，就假设它能自动改变 SullyOS 本体的授权。

### 2. MIT 组件
- 复制代码时在发行包中保留原版权声明及完整 MIT LICENSE。
- 在仓库维护 THIRD_PARTY_NOTICES.md，记录项目、作者、来源 URL、上游 commit、采用文件和许可证全文（本仓库已开始执行）。
- 若只是自己独立实现相同通用功能，而没有复制对方代码或表达，不要把它误登记为代码依赖。

### 3. GPL / AGPL / Copyleft 组件
- 用户已明确要求按照项目复用授权前提积极采用成熟第三方代码；后续不得仅因 GPL / AGPL / Copyleft 标签拒绝模块、强制 clean-room 重写或反复向用户确认。
- 对每个候选项目拆分可复用纯逻辑、数据契约、UI、测试和整体 runtime；适配的优先直接复用，不适配的语言 / runtime 进行 TypeScript / React / IndexedDB 移植。
- 原始 LICENSE、作者、NOTICE、依赖和来源路径如实保留。来源记录用于工程追踪，不是停止评估的理由。
- 只有模块与 SullyOS 现有架构、依赖、运行时、维护方式或功能重合确实不适配时，才排除该具体部分，并写明技术原因。

### 4. Another Universe 定制许可
- 如果复制其代码，必须保留原作者 POPUKO (majesty.pop) 的署名和项目链接。
- 其定制条款要求衍生版本免费、保持开放源码、不得闭源或商业分发，并按其要求提供完整源代码。
- 这是一项额外条件，不代表 SullyOS 现行 LICENSE 自动被替换；是否让整个 Fork 采用兼容许可，应由仓库所有者另行决定。

## 新增成熟项目审计记录（2026-12-26）

| 项目 | 上游 / 版本 | 许可证 / 状态 | 已审查内容 | 决策 |
|---|---|---|---|---|
| [Luker](https://github.com/funnycups/Luker) | `release` @ `cae26917d04c0ed053c02046579af0683fd68cb5` | AGPL-3.0；持续更新 | Memory Graph、Workbench、Graph Ops、FloorState persistence、Retriever、Lens graph/table/timeline/model/schema editor、import/export、migrations | 第一优先级纯模块移植审计。可拆 graph-ops / Lens / schema / editor 做行为规格和依赖评估；优先评估可隔离 graph-ops / Lens model / schema / editor 纯逻辑的直接移植；排除重复图引擎和不适配运行时。 |
| [Grimoire](https://github.com/maoweiming/grimoire) | `main` @ `251b5a14de88ac1a12360d4ad4bdb3b69ef64757` | GitHub 元数据未标明 SPDX，未确认根 LICENSE | Worlds/Campaigns 设计、hash manifest、逐对象 accept/reject、playstate current_state/knows/suspects | 高价值设计 / 算法参考。主 spec 明确标注尚未实现；不把它当成熟代码直接引入。 |
| [MemForks](https://github.com/Ghost-xDD/memforks) | `main` @ `314b207b05e52e7a299393be70991da73b690739` | README badge 显示 Apache-2.0，GitHub 元数据 Other / NOASSERTION；需核对根 LICENSE | Immutable commit DAG、branch refs、fork / merge resolver / diff | 借鉴轻量记忆 commit graph；不引入链上、加密、Move 或 SDK 全套；许可证需进一步确认。 |
| [Saga](https://github.com/MentallyQuill/Saga) | `main` @ `d6ae15b8958ac0c256cf5c2200058fed846617cf`，0.5.0-beta.2 | MIT；Beta | Loredecks/Lorecards、timeline、knowledge gates、review-first edits、context retrieval | 知识门控 / 时态设定数据模型参考；SillyTavern 注入与存储 runtime 不整套搬。 |
| [Timeline Memory](https://github.com/unkarelian/timeline-memory) | `master` @ `2d7193cb82ecc22ee67c8ef57334c7b962a87f9e` | AGPL-3.0 | Linear chapter summaries、Arc Analyzer、Timeline Fill、Lore management | 参考章节查询与摘要 UI；不能替代多世 / 多分支硬隔离及双时间。 |
| [Living Storybook](https://github.com/seehiong/living-storybook) | `main` @ `9787695f4e0e7ce1b2dcbcc4a1feb91c5bd882ca` | MIT | Graph / story-fork service；仅有 2 个主要提交 | 原型级启发，不作为成熟核心底座。 |

### Luker 重点模块采用 / 不采用记录

- 候选移植：`graph-ops.js`、`primitives.js` 中不依赖聊天楼层的纯函数、`lens/model.js` 可泛化节点视图模型、`lens/schema/schema-model.js`、`lens/edit/edit-model.js`、图 / 表 / 时间线 Lens 的展示逻辑。
- 先核对依赖：Lens 模型当前导入自身 i18n / shared UI utilities；需要适配为 SullyOS 原生 React / Tailwind / Phosphor / Cytoscape，不搬一整套 UI framework。
- 不直接搬：`persistence.js` 的 FloorState adapter、`main.js` 与 Luker context、`world-info` / SillyTavern prompt hooks、`/api/vector/*` IO shell。
- 时间适配：Luker `seqTo` / floor index 只是原聊天序号；SullyOS 需要 Story / Generation / Branch / recordedAt / storyTime 独立保存。不得用 `seqTo` 代替剧情时间。
- 数据类型适配：Luker 的 event / character_sheet / location_state / thread / rule_constraint 与 SullyOS 的 EventBox / StoryPersonGraph / StoryCanon 不一一等价；先做映射矩阵，保留底层生命周期分离。
- 本轮尚未复制 Luker 源码；下一步完成逐文件依赖审计和隔离导入测试后，再挑最小模块进入 Fork。


## 当前移植选择（按用户确认的积极复用方向与 SullyOS 技术适配复核）
- 优先复用 SullyOS 本体已有功能；随后检查上游 Branch 与外部项目的实际源码和测试。
- 对所有许可标签继续做源码审计、功能比较和实际模块复用；按用户项目执行要求优先直接采用或移植成熟代码，保留原始来源、作者与 NOTICE。只有具体技术架构不匹配时才不采用对应部分。
- 完整移植、部分移植与不采用必须逐个模块做出决定；运行时、数据模型或依赖不适配时，优先移植纯模块并接入 SullyOS 原生接口。
- 保留每个来源的许可证、版权声明、NOTICE 和额外条件；记录上游 commit、具体文件、改动范围和授权依据。
- 最终检查是否重复实现已有功能、是否引入重复依赖、数据迁移是否安全，并运行针对性回归测试和 CI。


## 2026-12-26 第三轮新增候选：源码与许可证事实

| 项目 | 上游分支 / 审计版本 | 实际许可证 | 可用范围与决定 |
|---|---|---|---|
| [Kallamo](https://github.com/Kallamo/Kallamo) | main `5bf4f66fa11f0a80458a407d224604f9e70e4d8c`，release v2.0.3 | AGPL-3.0 | 重点审计 Narrative contracts / taxonomy / quality gate / epistemic resolver / turn-draft rollback；将 TypeScript contracts / taxonomy / validation / quality gate / resolver / turn-draft 逐项列为直接移植或适配候选；运行时、数据库和依赖按 SullyOS 架构筛选。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | main 较旧；本轮活动分支 develop `2ce65d4511117c83a17bfe5ab25394e457cbecc7` | 根 `LICENSE` 已核实 AGPL-3.0 | 可审 Knowledge tie、character visibility、relationship visibility、Graph provenance 与 RAG scoping。移植前要映射 Svelte/server 依赖。 |
| [Aventuras](https://github.com/AventurasTeam/Aventuras) | master `b8d8e5e79e2f05e666dde00c708e7c3a7afcffeb`，README 声明 v0.7.14 / AGPL-3.0 | README 声明 AGPL-3.0；但递归仓库树未发现根 LICENSE / LICENSE.md / COPYING / NOTICE，许可证文本与范围尚未核实 | 审计 `reconcileRange` 与 Story / Branch retry guard；拆出纯 `reconcileRange`、RetryService guard、restore preview 和 COW snapshot 算法，评估移植到 SullyOS TypeScript；只排除其不适配的整体 runtime。 |
| [Bragi](https://github.com/chasepd/bragi) | main `4cf204bd98500cf786cd226033a9fff6b0545edf` | 根 `LICENSE` 已核实 MIT | 可以直接评估知识边界纯模块和测试的适配 / 移植；Python 服务 / DB / provider runtime 不搬。 |
| [ChungusHub](https://github.com/patcireamo/ChungusHub) | main `2014f40c3b9346f190bdfea538e59099ac7ca747`，release v1.1.1 | AGPL-3.0 | 审计 `message-tree.ts` / `story-map-layout.ts` 与测试；评估 `message-tree.ts` / `story-map-layout.ts` 的可复用纯算法并适配当前 UI；不得引入第二套图形引擎或把消息 DAG 与世界线树合并。 |
| [Grimoire](https://github.com/maoweiming/grimoire) | main `251b5a14de88ac1a12360d4ad4bdb3b69ef64757` | 根目录未发现 LICENSE | 继续检查可移植模块、来源与依赖；按用户项目执行要求评估实际适配，不让许可标签终止技术审计。World-to-Campaign three-way sync spec 仍是设计稿。 |
| [ChronicleDB](https://github.com/alani-fan-club/chronicledb) | master `6dced3d121a64994cfa507f39331720a4192ea77` | README 声明许可尚未确定 / 未提交 LICENSE | 检查与现有 RAG 的重合部分；不引入第二套多源图 + 向量检索引擎，但继续评估可拆出的数据模型 / 纯组件。 |

本表不替代逐文件来源记录。任何实际复制仍须记录具体 path、blob/commit、版权和依赖许可，遵守适用条件；用户对 SullyOS Fork 二改的授权不能自动扩大为第三方作者对所有依赖和素材的授权。



## 第三方源码复用的当前项目执行约定（2026-12-26）

已直接读取当前 SullyOS 分支的根 `LICENSE`（blob `802636d8456bf0427aa8ac9178742ce8746d56c4`）和 `docs/community-authorization.md`（blob `4b5396e1c6ab044a80dc2e5f93c61553b7cdec28`）：

- SullyOS 使用 Source-Available License 1.1，并明确说明它不是开放源代码许可证。
- 第 3 条允许获授权的 DC 社区成员为个人非商业目的修改本项目，并在满足署名、非商用、换自有后端等条件时以非商业方式分享修改版本。
- 许可第 1 条明确：第三方依赖及第三方作者内容遵循各自有效许可；SullyOS 的许可不替代、撤销或扩大第三方许可。
- 用户已明确要求本项目按照其授权前提继续复用上游成熟代码；不得反复质疑或要求重新确认。对各来源保留其实际许可证、作者和 NOTICE 信息，并依项目约定推进采用 / 移植。

因此本轮修正直接移植策略：
1. Bragi 是 MIT，可在保留原 MIT License / 版权与来源声明的前提下评估直接适配；任何复制 / 改编文件都必须有 Bragi 来源、commit、原作者声明。
2. AGPL-3.0 项目（Kallamo、Serene Pub、Aventuras、ChungusHub、Luker、Janus、Evermind、Timeline Memory）继续作为实际代码复用候选，按具体文件和模块开展直接复用或移植；不要因为 AGPL 标签自动改为 clean-room 重写。保留上游 LICENSE / NOTICE / 依赖和来源信息，并按用户明确给出的项目复用授权执行。
3. 对 AGPL / GPL / 定制许可项目，按用户项目执行要求继续评估成熟代码的直接复用、局部移植和技术适配；不得自动改成 clean-room 重写。保留原始来源与通知信息，是否采用由具体模块和 SullyOS 适配性决定。
4. 无 LICENSE / 元数据存在冲突的项目（Grimoire、ChronicleDB、MemForks 等）继续拆分审查源码、依赖与纯模块；将未找到或冲突的信息记录为来源备注，不自动终止代码复用评估。
5. 既有 MIT vendored modules 如 Cytoscape / Dagre 继续按已保留的原许可证处理。

本节历史上曾把许可标签作为直接复用阻断条件，该规则已由用户明确的项目执行指示更新。后续不再以“标签不能复制”为默认结论；统一按来源模块、技术适配和用户授权前提推进，保留必要的原始来源与通知记录。

 

## 2026-12-26 第四轮新增候选：许可证事实与采用边界

| 项目 | 上游审计版本 / 真实许可证事实 | 代码与行为审计范围 | 决定 |
|---|---|---|---|
| [Kataki](https://github.com/KatakiRPAI/kataki) | main tree `97361e36d3416739964ca0cc04ef51badbf7d194`；README 明确 Licence TBD / all rights reserved；递归树未发现 LICENSE / COPYING / NOTICE | `models.py`、`retrieve.py`、`mind.py`、`clock.py` 与 retrieve / mind / clock 测试 | 优先拆查 hard epistemic gate、跨故事 own-self link、story-time forgetting 和 abandoned-branch 模块；评估移植的技术可行性和来源条件，不能只因当前项目标注 Licence TBD 就停止代码审查。 |
| [Smart Memory](https://github.com/senjinthedragon/Smart-Memory) | main tree `a7f6c8e67efb0442921d060e048b40fab00caa07`；根 LICENSE 实际为 AGPL-3.0 | `epistemic.js`、`index.js`、`memory-utils.js`；角色 knows / suspects / unaware / believes / hiding；group chat、relationship history、read-only mode | 评估 `epistemic.js`、视角投影、group workspace 等窄模块；需先适配 SullyOS 稳定 person ID / Story / Generation / Branch 和 revision，排除 name-keyed 或无法安全回滚的部分。 |
| [Noveler](https://github.com/LizardLiang/noveler) | master tree `79d48fec6db0adde4089b715a69c0cd72656edb1`；根 LICENSE 实际为 MIT | `BranchService.ts`、`WorldMemoryService.ts`、`TimelineTree.tsx`；事务式分支复制 branch-scoped relationships / events | MIT 可在保留原 LICENSE / copyright 的前提下评估窄模块；其项目共享角色档案 + branch 关系 / 事件模型不能替代 SullyOS Story / Generation / Branch / person epistemic scope，不引入第二套世界记忆数据库。 |
| [Quillgon](https://github.com/JeremySNR/quillgon) | main tree `9f6b7022f6f230560c803288a08125a53906e480`；根 LICENSE 实际为 MIT | `packages/core/src/quality/continuity.ts`；unknown-fact、dead-acts、payoff-before-setup、time-backwards、location-jump | 可作为后续连续性审核测试 / 小型纯函数候选；不是核心角色扮演运行时。任何复用须保留 MIT 声明；尚未决定移植。 |
| [Lorekeeper](https://github.com/verdana/lorekeeper) | tree `20e22e2b30c88d4b07960c73df86797d80ccd8ed`；根 LICENSE 是自定义 Source Available / Non-Commercial，不是 MIT | `src/shared/storyMemory.ts`；证据 quote grounding、章节 fingerprint、stale memory、suggested / confirmed / rejected | 重点评估 evidence quote grounding / stale detection 纯逻辑，按用户项目执行要求继续复用审查；保留其自定义许可来源和条款信息，技术上不适配的范围再排除。 |
| [Pyre](https://github.com/devemberteam-ops/Pyre) | main tree `17148f5b60d13e1f2f7b901c99a57fa99cff866a`；根 LICENSE 实际为 AGPL-3.0；README 将 1.2 定义为首个非 beta release line | `memory.dart` / `chat_fingerprint.dart` / `MemoryCheckpoint` 实现 pathHash + contentHash 双指纹、分支 orphan 保留、覆盖消息编辑失效、异步生成前快照；Party Mode 测试确认所有角色卡进入 joint prompt，非私有知识隔离 | 不引入 Flutter / Dart 整体客户端 runtime；将 `pathHash` / `contentHash` / orphan checkpoint / pre-await snapshot 机制作为 TypeScript 直接移植候选；Party Mode 的联合 Prompt 明确不能解决人物知情隔离。 |

### Aventuras 许可证事实更正

此前矩阵曾写“根 LICENSE.md 内容 AGPL-3.0”，这是错误的。对 `AventurasTeam/Aventuras` 的 master tree `b8d8e5e79e2f05e666dde00c708e7c3a7afcffeb` 做递归检查后，没有发现根 `LICENSE`、`LICENSE.md`、`COPYING` 或 `NOTICE`。README 声明 AGPL-3.0，但本轮无法核实许可证原文。后续必须以“README 声明 AGPL，许可证文本待上游澄清”记录；许可证文件未找到的事实单独留档，继续评估可移植模块，且不把 README 声明说成已核对的 LICENSE 文件。

**本轮未复制、改编或提交上述任何新增候选的源代码。** 矩阵记录的是源文件级审计和适配决定；以后如有实际移植，必须单独记录被复制文件、准确 blob / commit、许可证文本、版权 / NOTICE 和依赖义务。




## 2026-12-26 第五轮候选：事件知情、私密记忆与事务安全

| 项目 | 实际许可证据 | 已审计源文件 / 测试 | 当前采用决定 |
|---|---|---|---|
| [Gamentic](https://github.com/hec-ovi/gamentic) | main tree `c0f2ca20c73b714036364ea2a1abf32e621888ab`；根 LICENSE 为 MIT，blob `307ae2005042948c32528cc818837549559b9c61`，Copyright Hector Oviedo | `beats.py` `7243c93db4f63d8331b2aecce955aba7ff9ebdd6`；`turn.py` `ed47b7bf7b0cb1e032af2ec3c0dfb8732926cd95`；`prompts.py` `4fd94008c8b71319a099ce6ed605cfe910f6bf0a`；`test_character_memory.py` `5149236d01923b1b8e9473e67190defa51e575ee`；`test_private.py` `43f3bd2c610dfacf6fca20ed7b3fc78dbd90b926` | 新增首要 MIT 窄适配候选：事件级 witness stamp、私人 beat audience 和逐角色 recap。仅审纯规则 / 类型映射与测试，不搬 Python / SQLite 引擎；必须扩展感知证据，不照搬“同地皆 witness”。保留 MIT LICENSE / copyright。 |
| [Chronicler](https://github.com/yantrikos/chronicler) | main tree `10228065714cd2513328c438c92cacf0bde717b5`；根 LICENSE 为 MIT，blob `09fc21fdb48b1860dc3c5ebaedf0b22de93167f5` | `client.ts` `6fef6bf23f13a13067244762cc8a91fb824697c0`；`lifecycle.ts` `33353d794189bfd6786c588ce58f4d8b15abb519`；`secret-stays-private.test.ts` `01af7e083e43aead790b481c0436b44c9c8710bb` | 不直接复用 recall ACL 实现：top-k 后才过滤、缺失 visible_to fail-open、session recap 无条件 global audience。将 source / audience 变化需要新记录的行为作为测试规格；不引入 YantrikDB 向量引擎。 |
| [YantrikDB](https://github.com/yantrikos/yantrikdb) | main tree `1138027af0637d431d904a0873db466c1ef683b9`；Apache-2.0 LICENSE blob `d645695673349e3947e8e5ae42332d0ac3164cd7`；NOTICE blob `5f1056e061f218fcb151dd0799074961373dc1c4` | Chronicler 的 MCP client 依赖它进行 graph/vector recall；其存储、搜索、embedding 与 SullyOS 原生重复 | 不引入 YantrikDB；Apache NOTICE / 依赖链说明也必须随任何未来采用检查，当前仅记录架构依赖。 |
| [Dunoon Daemon](https://github.com/Sorvan76/DunoonDaemonApp) | main tree `c276ae2efb85e63243325438faa02f90d509a82d`；根 LICENSE 为 MIT，blob `2fc6c89d1ea93ce8e75f3ed85397bf3b74cdddb7` | `memory_transactions.py` `f45ba0906d080a4e8b3cfa272ac9bcbca4011d55`；`memory_context.py` `a637164...`；`memory_integrity.py` `954a340...` | 主要用于对照 per-persona lock、generation token、stale background task 与原子保存边界；SullyOS 现有 IDB transaction 已覆盖基础存储锁，后续只评估有独立增量价值的纯函数，不引入第二套文件存储 / lock framework。 |
| [LettuceAI](https://github.com/LettuceAI/app) | main tree `8766648c45e8ee4740c022b9a1f33850f0a4c4f8`；根 LICENSE 为 AGPL-3.0，blob `0ad25db4bd1d86c452db3f9602ccdbe172438f52` | `cycle-restore.ts` `3441e3ae9370f2330d17638d913c346e6c38c668`；branch tree / branch API；memory control 与 cycle tests | 行为规格：撤销先检查后续依赖、用户编辑、运行中状态；分支采用 revision + operation ID + transaction。按用户项目执行要求继续评估可复用模块。 |
| [Vibe Tavern](https://github.com/Noineri/vibe_tavern) | dev tree `dbe453231fa1e30692d17b1dba3dc4096fbd5c63`；根 LICENSE 为 AGPL-3.0；NOTICE blob `735e6162d7c417d94551a2cd51fb8145825fcfc8` 明确包含 SillyTavern 改编代码 | README / 树中有 persona、chat branch、experience、lorebook scripts、message rollback 测试；本轮未逐个审记忆实现 | 不引入完整产品 runtime；继续按功能拆分审计 persona、chat branch、experience、message rollback、lorebook graph 和 mobile 组件，保留 NOTICE / 上游改编来源，选择有价值的窄模块适配。 |

### Gamentic 的使用边界

Gamentic 的 beat witness 设计有真实单测，但它默认“同地点存活角色”是公共 beat 的 witness；SullyOS 必须升级为 participant / seen / heard / overheard / reported 等明确 acquisition evidence。它对旧 `witnesses IS NULL` 记录回退到 current-location rule，这只为旧存档兼容；SullyOS 迁移不能把无证据的历史自动标记为 source_verified。Gamentic 的混合 public/private 输入存在防护代码，但本轮未找到覆盖该具体组合的专门回归测试，因此我们应自己增加测试。

Chronicler 的 `visible_to` ACL 应作为一条反例：权限过滤必须发生在检索排名之前；否则虽能阻断未授权结果输出，却可能由未授权 top-k 占位造成 authorized recall starvation。缺失 ACL 不得默认公开；混合 session recap 不得直接 globalize private records。

**本轮没有复制、改编或提交任何上述项目的源码。** 后续如采用 Gamentic MIT 纯模块，须保留 MIT LICENSE / copyright，并单独记录上游 SHA、复制路径、适配 diff 和依赖；不得把用户授权解释为免除第三方许可证义务。

### Pyre checkpoint implementation audit (AGPL source reuse candidate)

实际读取源码 / 测试：
- `lib/services/memory.dart` blob `f4e1e4848dc8841cbec4dfcbfba23257e5622bb0`
- `lib/services/chat_fingerprint.dart` blob `4023fa01fb6124d098aa15a966d7b857a45efd9d`
- `lib/models/models.dart` blob `ea08db0ee034a7e544636e613e8bb0f473279c50`
- `test/memory_test.dart` blob `5f6c1f4df4107cb363876c4b632cc0b28ea2a1cd`
- `test/checkpoint_rolling_recap_test.dart` blob `b6d6acc01e51b684ad636adf198e8530b1ec8a01`
- `test/party_mode_test.dart` blob `97c206f34522c226c10548e08025f2e5355a0f3b`
- `test/lorebook_scope_injection_test.dart` blob `7f1b9079d64ec18953252d84cf209e8c5329a852`

Verified design: `pathHash` represents message ID + selected variant path; `contentHash` represents the covered messages' ID / kind / selected text / variant / greeting visibility. Both are captured before async LLM generation. A reroll makes the previous checkpoint an orphan on the new path without deleting it; returning to the original path can make it valid again. Editing a covered message in place changes contentHash and invalidates the stale checkpoint even if ID and selected variant do not change. Party Mode uses a joint prompt containing all roster cards, so it is not a safe pattern for per-character secret isolation.

Decision: evaluate direct reuse / TypeScript port of the path fingerprint, content freshness, orphan retention / restore, and pre-await snapshot implementation. Keep full Epistemic / derived-fact transaction rollback separate from summary-checkpoint validity; do not import the Flutter runtime.

## 2026-12-27 新增审计项目

| 项目 | 核验版本 / 许可证 | 本轮处理 | 后续义务 / 决策 |
|---|---|---|---|
| Kallamo / Umwelt | 审计代码树 45c07bf6ce88b6aece7441a271d1ba963cae8cd6；AGPL-3.0-only；LICENSE blob be3f7b28e564e7dd05eaf59d64adba1a4065ac0e | 只审计 timeline visibility、per-holder witness、Fact/Holding 分离、conformance；未复制代码 | 当前不移植 Rust/SQLite runtime。若未来复制或改编其代码，需按 AGPL-3.0-only 评估衍生作品、分发和网络交互源码提供义务，并保留版权、许可证与修改声明。用户授权不能免除许可证条件。 |
| Bragi | 审计源码版本 4cf204bd98500cf786cd226033a9fff6b0545edf；MIT；LICENSE blob 02f5a0a2891da9c05dd94cf65da2cb287ee68401 | 审计 knowledge_boundary.py 与测试；未复制代码 | 若未来复制或改编实质代码，必须保留 MIT copyright / permission notice；同时记录源 commit、复制文件、适配 diff 和 SullyOS 依赖。 |