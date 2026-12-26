# 第三方项目移植与社区义务清单

> **当前有效规则（2026-12-26）：用户已确认 SullyOS 本体的 Fork 二改权限，但该权限不替代第三方作者对其代码的授权，也不改变第三方依赖各自的许可证。** 不得仅因 GPL / AGPL 标签停止研究或放弃候选；必须继续检查源码、依赖、适配价值和许可兼容性。但在 SullyOS 当前 Source-Available License 与 AGPL / GPL 组合兼容性未解决之前，不直接将 Copyleft 源码复制进公开分支。MIT 等兼容模块可按原许可保留版权与通知后评估移植；AGPL 项目先把公开行为与测试转成规格，由 SullyOS 独立实现，不复制代码表达。无 LICENSE 项目也不能被视为自动可复制。

## 强制开发流程：先复用，再补缺

每一项功能都必须按以下顺序完成，不得一上来另写一套：

1. **盘点 SullyOS 本体**：先搜索现有组件、工具函数、状态管理、IndexedDB、Embedding、搜索、图谱、Prompt 管线和测试，确认哪些能力已经存在。
2. **建立重合矩阵**：拆分功能子项，标出 SullyOS 已有、部分已有、缺失、旧功能不应重复的部分。
3. **检查上游和外部项目**：搜索 SullyOS 其他 Branch、相关插件和独立开源仓库；读取实际源码、测试、依赖和近期提交，不能只看 README 或项目宣传。
4. **选最小可复用单元**：优先直接搬运可隔离的纯函数 / 组件 / 数据流程；不能整块搬时就部分移植，再适配 SullyOS 的 TypeScript、React、Story Theater、IndexedDB 和原生服务；只有确实没有可复用实现的缺口才新写。
5. **集成时避免平行系统**：复用 SullyOS 原生持久化、消息、Embedding、图形加载器、UI 组件与生命周期；需要隔离的数据可以新增独立 Store / 类型，但不能复制一套重复引擎。
6. **记录移植来源与授权**：对每次复制或实质改编记录项目 URL、上游 commit、源文件、移植范围、改动说明、原许可证、用户确认的授权依据 / 适用范围，以及版权声明、NOTICE、源代码提供或其他明确条件。
7. **最终重合与适配审查**：检查重复入口 / 重复索引 / 重复依赖 / 生命周期冲突 / 数据迁移 / Prompt 边界，再增加针对性测试并跑完整 CI。不能把“代码写完”当成“功能完成”。

### 授权与许可证处理方式

- 用户已确认本次 SullyOS 本体 Fork 二改的项目内授权；不应把它解释为第三方作者对其 GPL / AGPL 源码的额外许可。对 Copyleft 项目仍必须完成许可证兼容性判断；若不能直接移植，按行为规格独立实现。
- 每个移植项目仍需保留其实际许可证、作者版权、NOTICE、文件头及明确额外条件；授权与许可证义务分别记录，不互相抹除。
- 若具体文件或作者不在用户确认的授权范围内，或仓库条款存在冲突，先标记该**具体来源 / 文件**的范围待核实，再找同仓库可授权部分、已确认授权的 Fork、可移植纯模块或其他替代方案；不得把整个功能方向一并放弃。
- 无 LICENSE 的仓库不是“自动可复制”，也不是“自动可移植”：应标记授权不明，只做审计与行为参考，直到权利人授权或许可证明确。
- Copyleft、定制许可证、无许可证、双重许可证等都要记原始事实及附加义务；许可证类别不妨碍研究，但未经兼容性确认不得直接复制到 SullyOS 公开分支。
- 项目自身的 LICENSE、素材、商标、服务端接口和第三方依赖需要分别记录；一个仓库的复用授权不自动延伸到它依赖的其他项目。

### 本轮已核实的复用决定（2026-12-26）

| 来源 | 上游状态 / 许可证 | 具体审查与决定 |
|---|---|---|
| SullyOS 原生 `utils/memoryPalace/embedding.ts`、`vectorStore.ts`、IndexedDB 与 Cytoscape loader | 当前 Fork 自身实现 | 优先复用。Canon 已调用原生 Embedding / cosine API，继续保持 Canon 专属数据生命周期，不另建 Embedding 引擎；图谱继续复用现有 Cytoscape + Dagre loader。 |
| [Lorebook Manager](https://github.com/XaYS-101/Lorebook-Manager-Silly-Tavern) | main `8c476bc364a8820f156c1bae5baa0639003c51d6`；MIT | 审阅了 `src/search.js` 的多关键词 AND 搜索。最终功能重合审查发现 SullyOS 的 `StoryPlotSearchPanel` 已有同样逻辑，因此没有复制其代码；改为抽取 SullyOS 原生 `terms.every(term => text.includes(term))` 到 `utils/storyTextSearch.ts`，由剧情搜索与 Canon 共用。插件的跨书索引、上下文片段与定位 UI 仅作为未来交互参考，不作为新增依赖。 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | main `4caf7d65884b6cd638070d4c9855e50e00e83dff`；AGPL-3.0 | 已审阅 `lorebase-pick-core.js`、`lorebase-reply-core.js`、`lorebase-splitter.js`、`search-pieces-core.js` 与代表性测试。可移植单元包括 TOC 候选表 / 结果解析 / Top-K、跨语言 token 估算与段落窗口拆分；LoreBase 的模型提示、Qdrant 向量后端和 WorldInfo 扫描投递强依赖 SillyTavern。当前 Canon 分块已有标题/标签元数据、段落保留和硬字符上限；暂不搬分块器是因其 token 估算是启发式而非所用 Embedding 提供商的真实 tokenizer，需先做模型基准再判断是否替换。TOC / 预算选择逻辑留作下一阶段候选，必须先完成真实中文检索基准、人物知情过滤与 Prompt 边界设计。整套运行时不适配，不等于禁止其纯模块移植；保留 AGPL-3.0 来源记录。 |
| [SillyTavern MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks) | main `8971577102d1acfce7794139d0d036a341494a64`；AGPL-3.0 | 已审阅 `branchLorebooks.js` 和对应测试，提取了分支复制、谱系根、身份映射和回滚保护的边界。其语义是复制 SillyTavern 聊天 Lorebook；SullyOS Story Theater 已有分支身份与 Canon 作用范围，不直接复制整套聊天绑定控制器。只有后续确实新增“分支复制设定快照”时，再适配其中纯计划 / 校验函数。 |
| [SullyOS 原生 Story Canon](../utils/storyCanon.ts) | 本 Fork | Canon 已具备 Story / Generation / Branch 硬隔离、审核、版本与来源；不得另建 Lorebook 平行实体。向量索引保持独立于普通 MemoryVector。 |

这份清单记录“可直接复用的代码”“需要适配的实现”与“来源义务”。用户已确认本次 Fork 二改具有相关代码复用授权；所有采用仍须记录上游来源、原许可证、版权声明与明确附加条件。旧表中的“仅作参考 / 不复制”是此前临时研究结论，不再作为默认禁令，现按本文件开头的授权优先规则重新评估；若发现 SullyOS 原生功能已覆盖，则明确记录为“本体复用、不移植外部重复实现”。

## 可考虑直接移植的宽松许可项目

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
| [StatefulLore](https://github.com/cgstever/StatefulLore) | 结构化状态、状态快照和 HUD 的架构值得参考；本次没有可靠取得其 LICENSE 原文 | 之前仅做概念研究；当前可在用户确认授权范围内重新审查具体源码、提交版本和依赖，评估直接或部分移植，不因许可证缺失自动拒绝。 |
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 当前仓库未发现 LICENSE 文件；检索流程包括确定性预筛、有限候选 LLM 重排与失败时 fail-closed | 当前记录未发现 LICENSE；按用户确认的授权范围继续审查可复用的纯模块与具体文件，确认可覆盖的范围后再决定直接 / 部分移植。 |
| [Another Universe](https://github.com/mangkoodkung/another-universe) | 定制许可；要求衍生项目持续免费、开源、不得闭源/商业分发，并承担署名及源码可得义务 | 不把它当作标准 MIT/BSD 许可；除非明确接受并履行其完整定制条款，否则只借鉴高层交互思路 |

## Copyleft 项目：按已确认授权评估直接 / 部分移植

| 项目 | 已核实许可 | 风险与策略 |
|---|---|---|
| [SillyTavern CharacterStats](https://github.com/khangdh0202/SillyTavern-CharacterStats) | GPL-3.0 | 已确认授权范围内可直接 / 部分移植；保留 GPL-3.0 来源及对应源码 / 分发条件记录，并优先适配纯状态模型，不引入不必要的运行时。 |
| [NPC State Delta](https://github.com/kohz87/npc_state_delta) | AGPL-3.0 | 已确认授权范围内可评估直接 / 部分移植；若涉及网络服务或向外分发，另记录 AGPL 对应源码提供等具体义务，不能因此默认放弃有用模块。 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | AGPL-3.0 | 纯 TOC / Pick / splitter / search-piece 模块已审查；可以研究候选表、Top-K 解析、token 预算及分块工具；AGPL 代码当前不直接复制，先评估是否由 SullyOS 独立实现。Qdrant、SillyTavern WorldInfo 和模型调用链不整套搬入；先完成真实中文检索基准并确认目标模块收益后再移植。 | 
| [Nexus](https://github.com/Bermieee/Nexus) | 许可证资料存在冲突：GitHub 元数据与 LICENSE 文件为 AGPL-3.0，但当前 README 同时声称尚未授予开源许可 | Story Scope、读写权限、设定审核队列与 write valve 值得移植；该仓库 README 与 LICENSE 元数据冲突，保留冲突记录并按用户确认授权评估具体文件，优先移植可隔离模块，不将不明依赖一并打包。 |
| [SillyTavern MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks) | AGPL-3.0 | 分支 Lorebook 管理、数据校验和回滚场景；当前 Story Theater 已有世代 / 分支隔离，避免复制整套平行系统。后续如需分支快照复制，直接适配其纯计划 / 校验函数，并保留 AGPL-3.0 来源义务。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 | AGPL-3.0 | Data Bank / Vector Storage 的切块、Embedding 和检索流程可直接研究、选择性移植；优先复用 SullyOS 原生 Embedding / IndexedDB，只有上游纯算法优于现有实现时才部分移植，并记录 AGPL-3.0 来源义务。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | AGPL-3.0 | 已审阅纯可见性规则与测试：unbound / orphaned fail-closed、Character-only、Persona-only、Narrator-only。后续按这组行为规格独立实现 StoryPerson knowledge visibility；由于该项目是 AGPL-3.0，当前不复制源代码。 |

## 2026-12-26 长剧情与知识召回项目复核

本轮检查的是仓库当前 README / LICENSE / GitHub 元数据与代表性源码，不把项目介绍中的性能数字直接视为可复现结论。

| 项目 | 设计启发 | SullyOS 的取舍 |
|---|---|---|
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 确定性预筛 → 有上限的候选集 → LLM 重排；调用失败时 fail-closed，不注入降级记忆 | 采用候选池上限、来源可解释和失败时不注入未验证结果；仓库未见 LICENSE，按用户确认授权范围继续核对纯模块来源与文件边界，可在确认覆盖后部分移植。 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | 根据当前场景挑选所需 Lore 条目，而不是每次关键词命中就注入整条；可用小模型或较强模型选择，并控制注入数量 / token 预算 | Canon 召回应先找候选，再选本轮真正需要的设定；返回完整设定条目而不是孤立片段。当前 LICENSE 文件与 GitHub 元数据为 AGPL-3.0，README badge 标示 GPLv3；已按具体源码审查纯 Lore 选择 / 分块模块，运行时不适配时做部分移植，保留许可证及授权记录。 |
| [Nexus](https://github.com/Bermieee/Nexus) | Story Scope 必须由当前故事显式授权；读范围和写范围分离；多世界不明确时 fail-closed | Canon 的跨世代共享必须显式选择，不能因全局开关或相似度自动扩大范围。该仓库 README 与 LICENSE / GitHub 元数据许可表述冲突；按用户确认授权审查具体文件，保留冲突说明并优先选择边界清晰的纯模块。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | main `d8587d7db1fa5c1e81f9ec0cb0c60e73c9ac7782`；AGPL-3.0。已审阅 `src/lib/shared/utils/characterLoreVisibility.ts`、其测试，以及 `src/lib/server/utils/promptBuilder/LorebookBindingUtils.ts` 中 `isCharacterLoreEntryVisible`。 | 这是可部分移植的明确代码候选：未绑定 / 孤立 binding 关闭可见性；Character binding 只向该角色视角开放；Persona binding 检查当前 Persona；无 Character / Persona 的背景 NPC 只允许 Narrator；该 gate 同时用于 Keyword 与 RAG infill。SullyOS 目前的 Canon `personIds` 是设定关联对象，不等于“哪些角色有权知道”；不能直接拿它当访问控制字段。待 StoryPerson knowledge / visibility 记录与当前扮演角色 ID 对齐后，直接移植并改成 scope-first 纯判定函数，保留 AGPL-3.0 及已确认授权范围记录。 |
| [Graphiti](https://github.com/getzep/graphiti) | Episode 来源、事实 valid_at / invalid_at、关系随时间变化，以及向量 + BM25 + 图遍历混合查询 | Canon 保留生效 / 失效故事时间、来源楼层和版本替代关系；不引入 Python + Neo4j / FalkorDB 等运行时 |
| [Mem0](https://github.com/mem0ai/mem0) | Apache-2.0；语义、BM25、实体信号互补融合 | 借鉴多信号召回，但不照搬其 add-only 更新策略；Canon 必须支持用户纠错、废止、版本回滚和来源审核 |

### 这轮确认的实现原则

- **Canon 属于 Story Theater**：建立、编辑、审核和废止只通过剧情模式里的故事 / 分支入口管理；普通聊天和 Memory Palace 不增加设定库入口。
- **世界 Lore 与角色知识分离**：世界范围设定不等于每个角色天然知情；将人物知情权限接入后，先过滤可见范围，再做向量 / 关键词检索。
- **选条目而非塞整本**：召回候选需要按本轮问题筛选，并受注入 token 预算约束；被选中时读取完整 Canon 记录及有效版本。
- **版本和来源优先**：事实更正不覆盖旧记录；保留来源、有效时间、审核状态、替代关系和可撤销历史。
- **授权与来源义务并行**：不按许可证标签自动拒绝；对 MIT / Apache-2.0 保留版权和 NOTICE，对 AGPL / GPL 保留许可证及对应源码义务，对许可证缺失 / 冲突项目记录用户确认的授权覆盖与具体文件边界。只因架构不适配才缩小为纯模块或部分移植。

## 2026-12-26 角色扮演 Lore 检索基准复核

| 项目 / 文档 | 实际研究结果 | SullyOS 的决策 |
|---|---|---|
| [rp-engine](https://github.com/PabloDonkey/rp-engine) — [小规模 pgvector 研究](https://github.com/PabloDonkey/rp-engine/blob/main/docs/research/2026-09-04-pgvector-at-small-scale.md) 与 [ADR-027](https://github.com/PabloDonkey/rp-engine/blob/main/docs/adr/0027-lorebook-paraphrase-gap-trigger-phrases-not-embeddings.md) | 该项目用 4 条手写 Lore、60 条合成消息和三种本地 Embedding 模型做小规模测试；报告中关键词未命中 14/40 条改写消息，Embedding 部分找回，但正确命中与泛化误命中分数重叠，三种模型都没有稳定的单一相似度阈值。该结果是对方自己的合成场景基准，不是 SullyOS 实测，也不能直接外推到大型世界档案。 | 不把余弦相似度当成事实判断或自动 Prompt 注入开关。当前 Canon 向量化由用户逐条手动触发，语义搜索只呈现候选并显示分数；后续必须用用户确认的剧情问题 / 设定制作基准集，比较关键词、向量与混合召回，校准不同模型的阈值和误命中率。 |
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 文档强调每个记忆块的主题标签、人物名称、单场景聚合和短而聚焦的文本，有助于形成可区分的 Embedding；同时指出向量存储会按块召回，遗漏也可能发生。该仓库未提供可核实 LICENSE 文件。 | 借鉴“每块都带明确标题 / 类型 / 标签，避免长文本被稀释”的格式；未直接移植该扩展代码，原因是当前 Canon 分块已具备标题、类别、标签且上游未提供可核实 LICENSE，后续如需引入其实现，按已确认授权范围评估具体文件。Canon 向量块包含设定标题、类别、标签和正文，不以 opaque ID 代替语义文本。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) Data Bank / Vector Storage | 上游核心许可为 AGPL-3.0；具体纯模块可按已确认授权范围审查与移植。 | 当前复用 SullyOS 自己的 Embedding API、IndexedDB 和 Story Scope；整套 SillyTavern 运行时与账户 / 向量后端不适配，不作为依赖。若后续找到优于本体实现的纯模块，可部分移植并保留 AGPL 来源与对应义务。 |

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
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 文档强调每个记忆块的主题标签、人物名称、单场景聚合和短而聚焦的文本，有助于形成可区分的 Embedding；同时指出向量存储按块召回，相关内容也可能漏检。该独立扩展仓库 GitHub 元数据未声明许可证，未找到 LICENSE 文件。 | 借鉴“每块都有明确标题 / 类别 / 标签，避免长文本被稀释”的格式；目前 Canon 已实现标题 / 类别 / 标签与长度限制，暂不搬运是因为本体功能已覆盖，而不是许可证自动阻止。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 Data Bank / Vector Storage | GitHub 仓库元数据标示 AGPL-3.0。Data Bank / Vector Storage 可用于理解完整的分块、Embedding 和生成期检索链路。 | 继续复用 SullyOS 自身 Embedding API、IndexedDB 和 Story Theater；若上游具体纯模块具有明确收益，可按授权范围选择性移植并履行 AGPL-3.0 来源义务，不复制整套 SillyTavern 运行时。 |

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

### 3. GPL / AGPL 组件
- SullyOS 本体二改授权不等于 GPL / AGPL 上游代码授权。只有在组合分发满足相应 Copyleft 条款、或取得上游权利人明确兼容许可后，才可直接移植；否则用公开行为规格独立实现。
- 对外分发或部署网络服务时，仍须保留原许可证、版权、对应源码及明确的附加条件；这些来源义务不等同于禁止当前开发。

### 4. Another Universe 定制许可
- 如果复制其代码，必须保留原作者 POPUKO (majesty.pop) 的署名和项目链接。
- 其定制条款要求衍生版本免费、保持开放源码、不得闭源或商业分发，并按其要求提供完整源代码。
- 这是一项额外条件，不代表 SullyOS 现行 LICENSE 自动被替换；是否让整个 Fork 采用兼容许可，应由仓库所有者另行决定。

## 新增成熟项目审计记录（2026-12-26）

| 项目 | 上游 / 版本 | 许可证 / 状态 | 已审查内容 | 决策 |
|---|---|---|---|---|
| [Luker](https://github.com/funnycups/Luker) | `release` @ `cae26917d04c0ed053c02046579af0683fd68cb5` | AGPL-3.0；持续更新 | Memory Graph、Workbench、Graph Ops、FloorState persistence、Retriever、Lens graph/table/timeline/model/schema editor、import/export、migrations | 第一优先级纯模块移植审计。可拆 graph-ops / Lens / schema / editor 做行为规格和依赖评估；AGPL-3.0 代码在本项目许可兼容性未解决前不直接复制。 |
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


## 当前移植选择（本节已按 2026-12-26 用户授权确认更新）
- 优先复用 SullyOS 本体已有功能；随后检查上游 Branch 与外部项目的实际源码和测试。
- GPL / AGPL / 定制许可证项目继续做源码审计和功能比较；直接复制前必须解决与 SullyOS Source-Available License 的兼容性。未解决时仅按行为规格独立实现，不复制其代码。
- 完整移植、部分移植与不采用必须逐个模块做出决定；运行时、数据模型或依赖不适配时，优先移植纯模块并接入 SullyOS 原生接口。
- 保留每个来源的许可证、版权声明、NOTICE 和额外条件；记录上游 commit、具体文件、改动范围和授权依据。
- 最终检查是否重复实现已有功能、是否引入重复依赖、数据迁移是否安全，并运行针对性回归测试和 CI。


## 2026-12-26 第三轮新增候选：源码与许可证事实

| 项目 | 上游分支 / 审计版本 | 实际许可证 | 可用范围与决定 |
|---|---|---|---|
| [Kallamo](https://github.com/Kallamo/Kallamo) | main `5bf4f66fa11f0a80458a407d224604f9e70e4d8c`，release v2.0.3 | 根 `LICENSE` 已核实 AGPL-3.0 | 重点候选：Narrative contracts、taxonomy、quality gate、epistemic resolver、turn-draft rollback。若移植具体文件需保留 AGPL 与来源。 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | main 较旧；本轮活动分支 develop `2ce65d4511117c83a17bfe5ab25394e457cbecc7` | 根 `LICENSE` 已核实 AGPL-3.0 | 可审 Knowledge tie、character visibility、relationship visibility、Graph provenance 与 RAG scoping。移植前要映射 Svelte/server 依赖。 |
| [Aventuras](https://github.com/AventurasTeam/Aventuras) | master `b8d8e5e79e2f05e666dde00c708e7c3a7afcffeb`，release v0.7.14 | 根 `LICENSE.md` 已核实 AGPL-3.0 | 可审纯 `reconcileRange`、时间修复、Story / Branch retry guard；Svelte/Tauri/SQLite runtime 不整套搬。 |
| [Bragi](https://github.com/chasepd/bragi) | main `4cf204bd98500cf786cd226033a9fff6b0545edf` | 根 `LICENSE` 已核实 MIT | 可以直接评估知识边界纯模块和测试的适配 / 移植；Python 服务 / DB / provider runtime 不搬。 |
| [ChungusHub](https://github.com/patcireamo/ChungusHub) | main `2014f40c3b9346f190bdfea538e59099ac7ca747`，release v1.1.1 | 根 `LICENSE` 已核实 AGPL-3.0 | 可审 `message-tree.ts` / `story-map-layout.ts` / tests 的纯树算法；Svelte UI 不直接搬。 |
| [Grimoire](https://github.com/maoweiming/grimoire) | main `251b5a14de88ac1a12360d4ad4bdb3b69ef64757` | 根目录未发现 LICENSE | World/Campaign/Scene/Chronicle 代码与测试确实存在；仅参考，不复制代码。World-to-Campaign three-way sync spec 仍是设计稿。 |
| [ChronicleDB](https://github.com/alani-fan-club/chronicledb) | master `6dced3d121a64994cfa507f39331720a4192ea77` | README 声明许可尚未确定 / 未提交 LICENSE | 不复制；其多源图 + 向量检索与 SullyOS 现有检索系统大量重叠，仅作架构参考。 |

本表不替代逐文件来源记录。任何实际复制仍须记录具体 path、blob/commit、版权和依赖许可，遵守适用条件；用户对 SullyOS Fork 二改的授权不能自动扩大为第三方作者对所有依赖和素材的授权。



## SullyOS 项目许可与第三方 Copyleft 的兼容性复核（2026-12-26）

已直接读取当前 SullyOS 分支的根 `LICENSE`（blob `802636d8456bf0427aa8ac9178742ce8746d56c4`）和 `docs/community-authorization.md`（blob `4b5396e1c6ab044a80dc2e5f93c61553b7cdec28`）：

- SullyOS 使用 Source-Available License 1.1，并明确说明它不是开放源代码许可证。
- 第 3 条允许获授权的 DC 社区成员为个人非商业目的修改本项目，并在满足署名、非商用、换自有后端等条件时以非商业方式分享修改版本。
- 许可第 1 条明确：第三方依赖及第三方作者内容遵循各自有效许可；SullyOS 的许可不替代、撤销或扩大第三方许可。
- 二改授权是 SullyOS 权利人授予的项目内权限，**不能自动代表 Kallamo、Serene Pub、Aventuras、ChungusHub、Luker 等上游作者另行授权其 AGPL 代码按 SullyOS 原许可再分发**。

因此本轮修正直接移植策略：
1. Bragi 是 MIT，可在保留原 MIT License / 版权与来源声明的前提下评估直接适配；任何复制 / 改编文件都必须有 Bragi 来源、commit、原作者声明。
2. AGPL-3.0 项目（Kallamo、Serene Pub、Aventuras、ChungusHub、Luker、Janus、Evermind、Timeline Memory）暂不把其源代码直接复制进 SullyOS 的公开分支。若未来决定直接使用，必须先解决整个衍生组合的许可兼容及对外提供完整对应源码义务；用户给 SullyOS 的二改许可不能代替这个决定。
3. AGPL 项目的公开规则、数据结构和算法行为可以作为需求与测试基准；SullyOS 应用自身数据模型独立实现，不复制代码表达。若需要做到 clean-room，开发者只保留行为规格 / 测试用例，不把 AGPL 函数逐行翻译成 SullyOS。
4. 无 LICENSE / 授权不明的项目（Grimoire、ChronicleDB、MemForks 当前元数据冲突）不复制。
5. 既有 MIT vendored modules 如 Cytoscape / Dagre 继续按已保留的原许可证处理。

这项兼容性判断比之前文档中“用户授权已确认，因此不必因 AGPL 标签自动拒绝”的措辞更精确：不能因标签而不研究，但也不能据此直接把 AGPL 源码复制到非开源项目。优先采用 MIT Bragi 可适配模块与 SullyOS 独立实现，避免制造后续分发风险。

