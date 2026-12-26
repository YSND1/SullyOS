# 第三方项目移植与社区义务清单

这份清单区分“可借鉴交互”“可以复制的代码”和“复制后要承担的许可证义务”。公开可下载不代表允许任意复制；必须按每个项目当前 LICENSE 原文执行。 本次新增了长剧情 Lore / temporal memory 项目研究（2026-12-26）；所有尚未移植的项目均明确标记为设计参考。

## 可考虑直接移植的宽松许可项目

| 项目 | 已核实许可 | 对 SullyOS 有用的能力 | 移植时要做什么 |
|---|---|---|---|
| [SillyTavern User Persona Forge](https://github.com/unfallen-314/SillyTavern-UserPersonaForge) | MIT | 身份模板、留空交给 AI 生成、生成后编辑与重生成 | 保留原作者版权声明和 MIT LICENSE；只移植与罗盘身份字段相关的小块 |
| [SillyTavern Timelines](https://github.com/SillyTavern/SillyTavern-Timelines) | MIT | 分支时间轴、跳转来源、分支搜索交互 | 保留版权和 LICENSE；适配 SullyOS 的 IndexedDB 与 Story Theater，不直接依赖酒馆运行时 |
| [Lorebook Manager](https://github.com/XaYS-101/Lorebook-Manager-Silly-Tavern) | MIT | 搜索过滤、高亮、定位导航 | 保留版权和 LICENSE；只借鉴搜索/导航实现，不把世界书搜索当剧情搜索引擎 |
| [BetterSimTracker](https://github.com/ghostd93/BetterSimTracker) | MIT | 状态变化追踪的实现参考 | 项目 README 标注维护状态不活跃；不作为核心依赖，采用前先检查当前代码与许可证 |
| [Graphiti](https://github.com/getzep/graphiti) | Apache-2.0 | 时态事实图、事实有效区间（valid_at / invalid_at）、来源 episode | 许可允许在保留 LICENSE / NOTICE 的前提下复用；但它是 Python + 图数据库框架，本项目暂不引入其运行时依赖，仅借鉴数据治理模型 |

## 需要先完成许可核验 / 不直接复制

| 项目 | 已知情况 | 当前策略 |
|---|---|---|
| [StatefulLore](https://github.com/cgstever/StatefulLore) | 结构化状态、状态快照和 HUD 的架构值得参考；本次没有可靠取得其 LICENSE 原文 | 暂时只借鉴概念，不复制代码、不打包依赖；拿到明确 LICENSE 再评估 |
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 当前仓库未发现 LICENSE 文件；检索流程包括确定性预筛、有限候选 LLM 重排与失败时 fail-closed | 许可未核实前不复制代码；仅记录为算法流程参考 |
| [Another Universe](https://github.com/mangkoodkung/another-universe) | 定制许可；要求衍生项目持续免费、开源、不得闭源/商业分发，并承担署名及源码可得义务 | 不把它当作标准 MIT/BSD 许可；除非明确接受并履行其完整定制条款，否则只借鉴高层交互思路 |

## Copyleft 代码：暂不直接移植

| 项目 | 已核实许可 | 风险与策略 |
|---|---|---|
| [SillyTavern CharacterStats](https://github.com/khangdh0202/SillyTavern-CharacterStats) | GPL-3.0 | 可参考状态模型，不复制实现；如要复制，先审查整个衍生作品的许可与对应源码提供义务 |
| [NPC State Delta](https://github.com/kohz87/npc_state_delta) | AGPL-3.0 | 暂不复制代码；网络提供服务时的对应源码义务需要特别评估 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | AGPL-3.0 | 按场景选择 Lore 条目并限制注入 token 预算；只借鉴交互 / 检索思路，不引入 Qdrant 或复制源码 | 
| [Nexus](https://github.com/Bermieee/Nexus) | 许可证资料存在冲突：GitHub 元数据与 LICENSE 文件为 AGPL-3.0，但当前 README 同时声称尚未授予开源许可 | Story Scope、读写权限、设定审核队列与 write valve；许可冲突解决前不复制、不打包、不分发源码 |
| [SillyTavern MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks) | AGPL-3.0 | 分支 Lorebook 管理、数据校验和回滚场景；只作设计参考，不复制源码 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 | AGPL-3.0 | Data Bank / Vector Storage 的切块、Embedding 和检索流程；只看产品架构，不复制核心代码 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | AGPL-3.0 | World Lore / Character Lore 分离、角色知情范围 RAG、秘密/公开关系可见性；只作设计参考，不复制源码 |

## 2026-12-26 长剧情与知识召回项目复核

本轮检查的是仓库当前 README / LICENSE / GitHub 元数据与代表性源码，不把项目介绍中的性能数字直接视为可复现结论。

| 项目 | 设计启发 | SullyOS 的取舍 |
|---|---|---|
| [Anchor Memory](https://github.com/kenny019/anchor-memory) | 确定性预筛 → 有上限的候选集 → LLM 重排；调用失败时 fail-closed，不注入降级记忆 | 采用候选池上限、来源可解释和失败时不注入未验证结果的思路；仓库未见 LICENSE，不复制代码 |
| [VectFox / LoreBase](https://github.com/KritBlade/VectFox) | 根据当前场景挑选所需 Lore 条目，而不是每次关键词命中就注入整条；可用小模型或较强模型选择，并控制注入数量 / token 预算 | Canon 召回应先找候选，再选本轮真正需要的设定；返回完整设定条目而不是孤立片段。当前 LICENSE 文件与 GitHub 元数据为 AGPL-3.0，README badge 标示 GPLv3；按实际 LICENSE 处理，不复制 |
| [Nexus](https://github.com/Bermieee/Nexus) | Story Scope 必须由当前故事显式授权；读范围和写范围分离；多世界不明确时 fail-closed | Canon 的跨世代共享必须显式选择，不能因全局开关或相似度自动扩大范围。该仓库 README 与 LICENSE / GitHub 元数据许可表述冲突，先不复制 |
| [Serene Pub](https://github.com/doolijb/serene-pub) | World Lore 和 Character Lore 分开；角色只能检索自己有权知道的内容；关系存在 secret / acknowledged / public 可见级别 | 把“世界事实是否成立”与“当前角色是否知道”分开建模；知情权限过滤先于向量排序。AGPL-3.0，只作架构参考 |
| [Graphiti](https://github.com/getzep/graphiti) | Episode 来源、事实 valid_at / invalid_at、关系随时间变化，以及向量 + BM25 + 图遍历混合查询 | Canon 保留生效 / 失效故事时间、来源楼层和版本替代关系；不引入 Python + Neo4j / FalkorDB 等运行时 |
| [Mem0](https://github.com/mem0ai/mem0) | Apache-2.0；语义、BM25、实体信号互补融合 | 借鉴多信号召回，但不照搬其 add-only 更新策略；Canon 必须支持用户纠错、废止、版本回滚和来源审核 |

### 这轮确认的实现原则

- **Canon 属于 Story Theater**：建立、编辑、审核和废止只通过剧情模式里的故事 / 分支入口管理；普通聊天和 Memory Palace 不增加设定库入口。
- **世界 Lore 与角色知识分离**：世界范围设定不等于每个角色天然知情；将人物知情权限接入后，先过滤可见范围，再做向量 / 关键词检索。
- **选条目而非塞整本**：召回候选需要按本轮问题筛选，并受注入 token 预算约束；被选中时读取完整 Canon 记录及有效版本。
- **版本和来源优先**：事实更正不覆盖旧记录；保留来源、有效时间、审核状态、替代关系和可撤销历史。
- **许可证 fail-closed**：MIT / Apache-2.0 项目也必须核对具体文件和 NOTICE；AGPL / GPL、许可证缺失或文件与 README 冲突时，只作思路参考，不复制源码。

## 2026-12-26 角色扮演 Lore 检索基准复核

| 项目 / 文档 | 实际研究结果 | SullyOS 的决策 |
|---|---|---|
| [rp-engine](https://github.com/PabloDonkey/rp-engine) — [小规模 pgvector 研究](https://github.com/PabloDonkey/rp-engine/blob/main/docs/research/2026-09-04-pgvector-at-small-scale.md) 与 [ADR-027](https://github.com/PabloDonkey/rp-engine/blob/main/docs/adr/0027-lorebook-paraphrase-gap-trigger-phrases-not-embeddings.md) | 该项目用 4 条手写 Lore、60 条合成消息和三种本地 Embedding 模型做小规模测试；报告中关键词未命中 14/40 条改写消息，Embedding 部分找回，但正确命中与泛化误命中分数重叠，三种模型都没有稳定的单一相似度阈值。该结果是对方自己的合成场景基准，不是 SullyOS 实测，也不能直接外推到大型世界档案。 | 不把余弦相似度当成事实判断或自动 Prompt 注入开关。当前 Canon 向量化由用户逐条手动触发，语义搜索只呈现候选并显示分数；后续必须用用户确认的剧情问题 / 设定制作基准集，比较关键词、向量与混合召回，校准不同模型的阈值和误命中率。 |
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 文档强调每个记忆块的主题标签、人物名称、单场景聚合和短而聚焦的文本，有助于形成可区分的 Embedding；同时指出向量存储会按块召回，遗漏也可能发生。该仓库未提供可核实 LICENSE 文件。 | 借鉴“每块都带明确标题 / 类型 / 标签，避免长文本被稀释”的格式；不复制代码。Canon 向量块包含设定标题、类别、标签和正文，后续人物关联 UI 可再提供可读名称，不以 opaque ID 代替语义文本。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) Data Bank / Vector Storage | 上游核心许可为 AGPL-3.0；可研究 Data Bank 的切块、Embedding 和召回体验，但直接复制代码会引入 copyleft 义务。 | 当前仅复用 SullyOS 自己的 Embedding API 与 IndexedDB，不把 SillyTavern 运行时或 AGPL 代码作为依赖。 |

### 对 Story Canon 语义索引的约束

- 向量化是**显式选择的辅助索引**，不是每条设定必须生成向量的要求。短小、精确、适合结构化字段 / 关键词查询的设定可以只保留结构化记录。
- 当前分块会在正文前加入设定标题、类别和标签，保留段落边界；后续需用真实中文剧情样本验证分块大小、段落重叠和模型差异。
- 语义结果只是候选。当前 UI 显示候选相似度并要求用户打开完整设定核实；没有“相似度高 = 事实正确”的规则。
- 角色 Prompt 自动注入必须先有金标准检索测试：包含同义改写、隐喻、近似但不相关、兄弟分支、不同世代、过期规则、被否定规则和角色不知情等负例；报告 Precision / Recall、误注入率、漏召回率和 token 成本。
- 在基准证明有净收益前，不启用自动全量注入，也不把固定余弦阈值写成适用于所有 Embedding 模型的通用真值。

## 2026-12-26 角色扮演 Lore 检索基准复核

| 项目 / 文档 | 实际研究结果 | SullyOS 的决策 |
|---|---|---|
| [rp-engine](https://github.com/PabloDonkey/rp-engine) — [小规模 pgvector 研究](https://github.com/PabloDonkey/rp-engine/blob/main/docs/research/2026-09-04-pgvector-at-small-scale.md) 与 [ADR-027](https://github.com/PabloDonkey/rp-engine/blob/main/docs/adr/0027-lorebook-paraphrase-gap-trigger-phrases-not-embeddings.md) | 对方报告用 4 条手写 Lore、60 条合成消息和三种本地 Embedding 模型做小规模测试；关键词未命中 14/40 条改写消息，向量只找回部分，正确命中与泛化误命中分数重叠，三种模型都没有稳定的单一阈值。该结果是对方自己的合成场景基准，不是 SullyOS 实测，也不能直接外推到中文长篇剧情。GitHub 元数据没有声明许可证，仓库未发现 LICENSE 文件。 | 不复制代码；借鉴“用真实负例测误召回”的方法。当前 Canon 向量化逐条手动触发，语义搜索只显示候选和分数；不把分数当作正确率，也不自动注入角色回复。 |
| [SillyTavern Character Memory](https://github.com/bal-spec/sillytavern-character-memory) — [Retrieval & Prompts](https://github.com/bal-spec/sillytavern-character-memory/blob/master/docs/retrieval-and-prompts.md) | 文档强调每个记忆块的主题标签、人物名称、单场景聚合和短而聚焦的文本，有助于形成可区分的 Embedding；同时指出向量存储按块召回，相关内容也可能漏检。该独立扩展仓库 GitHub 元数据未声明许可证，未找到 LICENSE 文件。 | 借鉴“每块都有明确标题 / 类别 / 标签，避免长文本被稀释”的格式；不复制代码。Canon 分块在正文前加入标题、类别和标签，并限制块大小。 |
| [SillyTavern](https://github.com/SillyTavern/SillyTavern) 核心 Data Bank / Vector Storage | GitHub 仓库元数据标示 AGPL-3.0。Data Bank / Vector Storage 可用于理解完整的分块、Embedding 和生成期检索链路。 | 只研究产品行为和架构，不复制 AGPL 实现；SullyOS 继续复用自身 Embedding API、IndexedDB 和 Story Theater。 |

### 对 Story Canon 语义索引的约束

- 向量化是**显式选择的辅助索引**，不是每条设定必须生成向量的要求。短小、精确、适合结构化字段 / 关键词查询的设定可以只保留结构化记录。
- 当前分块保留段落边界，并在每块正文前加入设定标题、类别和标签；后续需用真实中文剧情样本验证分块大小、段落重叠和模型差异。
- 语义结果只是候选。当前 UI 显示相似度分数（不是准确率），需要用户打开完整设定核实；不会自动注入角色回复。
- 角色 Prompt 自动注入前必须建立金标准检索测试集：包含同义改写、隐喻、近似但不相关、兄弟分支、不同世代、过期规则、被否定规则和角色不知情等负例；报告 Precision / Recall、误注入率、漏召回率和 token 成本。
- 在基准证明有净收益前，不启用自动注入，也不把固定余弦阈值写成适用于所有 Embedding 模型的通用真值。

## 你需要处理的事情

### 1. SullyOS 本体授权（与第三方插件许可分开）
- 当前 Fork 沿用 SullyOS 原有 LICENSE，源码可见许可不等于标准开源许可。
- 根据项目二改指南，确认你的官方 Discord 社区二改资格。
- 对外分发二改版本前，核对署名、非商业、后端替换和素材使用条件。
- 不要只因为某个插件是 MIT，就假设它能自动改变 SullyOS 本体的授权。

### 2. MIT 组件
- 复制代码时在发行包中保留原版权声明及完整 MIT LICENSE。
- 建议在仓库维护 THIRD_PARTY_NOTICES.md，记录项目、作者、来源 URL、采用文件和许可证全文。
- 若只是自己独立实现相同通用功能，而没有复制对方代码或表达，不要把它误登记为代码依赖。

### 3. GPL / AGPL 组件
- 不要把 GPL/AGPL 代码段直接粘入当前仓库再忽略许可。
- 如确实要用，先让专业人士审查兼容性、衍生作品范围、发行方式及网络服务对应源码义务。

### 4. Another Universe 定制许可
- 如果复制其代码，必须保留原作者 POPUKO (majesty.pop) 的署名和项目链接。
- 其定制条款要求衍生版本免费、保持开放源码、不得闭源或商业分发，并按其要求提供完整源代码。
- 这是一项额外条件，不代表 SullyOS 现行 LICENSE 自动被替换；是否让整个 Fork 采用兼容许可，应由仓库所有者另行决定。

## 当前移植选择
- 优先复用 MIT 项目中与身份创建和时间轴导航相关的小块实现。
- 优先使用 SullyOS 已有 IndexedDB、消息、角色和备份结构，避免额外引入 Node/SQLite 服务端。
- 暂不复制 GPL/AGPL 或许可证不明确的项目代码。
- 每次复制代码前先记录来源、采用范围和版权声明，再让 CI 验证。
