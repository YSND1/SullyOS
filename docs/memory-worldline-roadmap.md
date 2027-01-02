## 二改剩余工程执行计划｜2027-01-02 v1.0

> 目标：在已完成的核心能力上补齐安全闭环、用户工作流、数据生命周期和最终验收。以下均为计划，不代表代码已完成。以 `review/memory-story-core` 为开发基线；PR 保持 Draft，未经用户确认不合并 master。原始 ZIP、master、v187 与原始剧情/记忆数据只读。

### 总体顺序与依赖

`阶段 0 基线冻结` → `阶段 1 多角色知情隔离` → `阶段 2 Canon 接入` → `阶段 3 revision / undo / restore` → `阶段 4 历史关联与 Review Inbox` → `阶段 5 备份迁移与数据安全` → `阶段 6 统一工作台与时间工具` → `阶段 7 全量回归和设备验收`。

阶段 1 是阶段 2 的安全前置；阶段 3 是阶段 4/5 的数据正确性前置；阶段 7 必须在各垂直切片完成后进行，不以单次 CI 绿灯替代产品验收。

### 阶段 0｜基线冻结与任务拆分

**工作**
- 锁定 core HEAD，重新核对 PR #2/#3 的文件差异、重叠热点、review thread 和当前 CI；不直接合并分叉历史。
- 将下列阶段拆为可独立 review 的垂直切片，每个切片有代码、单测/集成测试、必要的隔离浏览器验收。
- 建立“功能状态矩阵”：已实现、待接线、待测试、待用户验收四种状态分开记录。

**完成标准**
- 每项剩余功能都能指向具体源码入口、缺失调用链、测试文件和负责人/PR。
- PR #2/#3 的整合方案明确，master 与原始数据没有变更。
- 不把旧文档中的历史 TODO 直接复制成当前任务。

### 阶段 1｜多角色知情隔离闭环（最高优先级）

**工作**
1. 把 user-authored instruction audience resolver 从未合并分支选择性移植，接入 StoryTheaterSession 与 prompt assembly。
2. 为每位 actor 建立独立的 private history / memory / Lore / Canon 输入集合；director 只能接收明确公开的场景信息与经脱敏的公共草稿。
3. 将 witness / audience / acquisition 从单条消息级扩展为事件级记录；一条回复含多个事件时分别标记参与、目击、听见、转述、推测等来源。
4. 统一校验 holder、branch、generation、source revision、授权快照；缺失或冲突时 fail closed。
5. 检查私有 Worldbook、私有摘要、affinity、角色内心独白、director draft 和重掷后的受众更新，避免从旁路泄漏。

**完成标准**
- 至少 3 角色、不同知情集合的隔离 fixture；逐角色验证 prompt 实际包含/排除的记忆和 Lore。
- 同场景但未目击、仅被提及、用户导演指令、私聊披露、转述、推测等场景有正反测试。
- director 输入不包含 actor 私有历史、私有 Worldbook 和 private tags。
- reroll/edit/delete 后 audience 与授权 revision 正确更新；无证据时拒绝注入。
- 通过类型检查、核心回归、隔离 Chromium 浏览器验收。

### 阶段 2｜Canon 证据、检索、审核与安全注入

**工作**
1. 完成原文楼层选择器、证据摘录与稳定人物/实体 ID 选择。
2. 将关键词、精确字段、向量、实体、日期检索统一成可解释的候选管线，加入 rerank 与来源证据展示。
3. 建立 AI 抽取候选 → 人工审核 → 接受/拒绝/修订 → 撤销/重建的完整 Review 流程。
4. Canon 注入按当前 actor 的 holder、audience、scope、revision 与 token budget 过滤；禁止先全局召回再依赖 prompt 自觉忽略。
5. 为 Canon 的 edit/reroll/delete 建立来源 revision 与失效传播。

**完成标准**
- 每条 Canon 可回到原始消息、楼层、revision 和证据片段。
- 不同角色在相同场景下召回结果不同，未授权条目不会进入模型请求。
- 检索结果可解释、可复现；审核与撤销会改变实际注入结果。
- 有固定 fixture 的检索质量、权限负例和 token budget 测试。

### 阶段 3｜消息版本树与派生数据生命周期

**工作**
1. 明确 message DAG / Story Map 数据模型：父版本、编辑版本、reroll 版本、分支 fork floor、revision 与 source lineage。
2. 补齐 undo/restore 的事务语义；恢复原始消息不等于自动复活已 supersede 的旧记忆。
3. 将 revision 生命周期覆盖到 MemoryNode、EventBox、PersonGraph、Canon、vector、BM25、MemoryLink、RoomPlate 与 Daily Archive。
4. 覆盖并发生成、取消、重试、重复提交、恢复、分支删除和跨世代边界。
5. 旧版无来源/混合来源资料继续 fail closed，提供人工修复路径，不回退全角色 high-water mark。

**完成标准**
- 编辑/重掷/删除/撤销/恢复均有事务与 revision 状态图。
- 任意派生记录可追溯来源；过期来源不能重新注入；恢复只重建经验证的新派生数据。
- 并发竞态和失败回滚有 IndexedDB 集成测试；兄弟分支与不同 generation 不互相污染。

### 阶段 4｜历史记忆关联与统一 Review Inbox

**工作**
1. 增加用户确认 Story / Generation / Branch 的单条关联 UI，显示候选证据、冲突和风险。
2. 实现同 scope 安全批量关联、差异预览、事务提交与审计记录。
3. 建立统一 Review Inbox：AI 抽取候选、EventBox 混合提案、Canon、人物关系、来源修复共用审核状态与操作日志。
4. 将隐藏/已处理水位线与数据删除分离，支持撤销与重新打开。
5. EventBox merge/split/reassign 必须校验全部成员的 holder、scope、source lineage，不允许只校验摘要节点。

**完成标准**
- 单条和批量操作可预览、可取消、可审计；混合 holder/scope/source 的批量操作被拒绝或要求拆分。
- 审核结果真实影响 recall、Canon 注入和 EventBox 成员，不只是 UI 状态变化。
- 浏览器测试覆盖通过、拒绝、撤销、冲突、部分失败和重复提交。

### 阶段 5｜备份、迁移、UserSpace 与删除级联

**工作**
1. 审计 FullBackupData 的完整 store 覆盖与 round-trip：导出、导入、恢复、旧 schema normalization。
2. 验证 fork snapshot、story branch/root 删除、角色档案引用、跨 scope links、混合 EventBox 和无来源 legacy 数据。
3. 做大数据量分页、内存峰值、长事务和中途失败恢复测试。
4. 验证 UserSpace / profile 隔离，禁止测试环境连接正式记忆库。
5. 为 restore 建立预览、冲突策略、事务日志和可恢复失败状态。

**完成标准**
- 备份前后记录数、关键索引、关系引用、revision、blob/vector 关联可对账。
- 导入中断后要么完整回滚，要么可幂等续传，不出现半恢复状态。
- 删除目标分支不会误删兄弟分支、主线或其他 UserSpace 数据。
- 旧版备份有明确兼容矩阵与拒绝原因。

### 阶段 6｜统一记忆工作台与时间工具

**工作**
1. 整合 Lens / Workbench：按人物、地点、时间、世界线、标签和来源筛选。
2. 统一展示 MemoryNode、EventBox、PersonGraph、Canon、Timeline 的证据链和状态。
3. 加入现实聊天时间、故事内部时间、回忆时间的分离视图与锚点异常检查。
4. 提供时间区间 reconciliation、冲突提示、修复预览与用户确认，不自动篡改原始证据。
5. 为自动整理增加 durable/transient 分类、入库前质量门、拒绝原因与可追溯日志。

**完成标准**
- 用户能从任一记忆跳回原始证据、查看角色知情范围和修订状态。
- 时间冲突可以定位、解释、预览修复；现实时间不被误当作剧情时间。
- 整理操作可撤销，自动规则不会覆盖用户确认的事实。

### 阶段 7｜全量回归、真实浏览器与设备验收

**工作**
- 为每个阶段建立独立隔离 fixture / IndexedDB / browser profile；不连接正式数据。
- 跑类型检查、核心回归、IndexedDB 集成、构建、浏览器操作和数据 round-trip。
- 对关键流程保存截图、trace、evidence.json、commit SHA、artifact SHA-256。
- 覆盖多角色知情矩阵、嵌套世界、Canon 注入、版本树、undo/restore、备份恢复、删除级联和大数据集。
- 核心验收通过后再安排 Android 实机；区分 Chromium 自动化、浏览器重启、跨设备和 Android 证据。

**完成标准**
- 所有阻断级用例通过；每个结论绑定精确 commit SHA 和对应 CI run。
- 浏览器证据来自完整应用真实操作，而非只调用纯函数或 mock 组件。
- Android 单独记录机型、系统版本、构建版本、操作步骤与结果。
- 最终交付包含可运行构建、测试矩阵、已知限制、迁移/回滚说明和完整交接文档。

### 执行规则

- 每次代码工作先确认当前分支和 HEAD；在独立功能分支提交，不能直接改 master。
- 每个垂直切片至少包含一项可执行工程改动及相应测试；不能以只更新文档作为开发进展。
- 一项功能只有在代码、测试、集成入口和适用的浏览器验收都具备后，才能从“进行中”转为“完成”。
- 每次 CI 结论必须对应精确 SHA；旧 SHA 的绿色结果不能代替新 HEAD。
- 不把 PR 已合并到 review branch 等同于已合并 master；不把 CI 通过等同于 Android 实机验收。
- 不重开 P2，不重做已完成的 Dream Compass、sealed summary 和主要 Story Theater source invalidation；只处理本计划列明的剩余闭环与新发现缺陷。

### 里程碑交付物

- M0：基线与任务矩阵（PR/文件/测试入口/依赖）。
- M1：多角色知识隔离垂直切片及角色矩阵验收报告。
- M2：Canon 证据与安全注入工作流。
- M3：message DAG 与 revision/undo/restore 生命周期。
- M4：历史关联 UI 与 Review Inbox。
- M5：备份恢复/迁移/UserSpace 验收报告。
- M6：统一记忆工作台与双时间工具。
- M7：完整测试矩阵、浏览器/Android 验收、可运行交付和最终交接。

**当前建议立即启动：阶段 0 的代码入口映射与阶段 1 的多角色隔离垂直切片。** 不应先铺 Canon UI，也不应同时开多个互相依赖的重构。


---

# 2027-01-02 最新代码对账｜权威状态快照 v1.1.0

> 本节优先于下方所有历史快照与历史 TODO。下方较早章节记录的是当时状态，不能直接当作当前未完成清单。当前代码基线为 `review/memory-story-core`，本次对账以 GitHub 当前 PR、合并提交、源码与精确 SHA 的 Actions 为准。P2 记忆宫殿已由用户确认完成；本窗口不重开苏予原始记忆内容恢复工作。

## 当前 GitHub 基线

- 仓库：`YSND1/SullyOS`
- 核心审查分支：`review/memory-story-core`
- 当前 HEAD：`16864882a3609a6ad1d583b78176b11bf4c151df`
- PR #36 已合并到 `review/memory-story-core`，不是 master；它整合了近期 P3 工程改动。
- PR #2 仍为 Open / Draft，目标 master；PR #3 仍为 Open / Draft，目标 review/memory-story-core；PR #1 仍为 Open / Draft，目标 master。不得把这些 PR 说成已全部整合或已交付。
- PR #36 精确 HEAD 的 Actions：
  - 记忆与剧情核心回归 Run #752（53310217376）：success
  - 产品代码类型检查 Run #1868（53310217440）：success
  - PR 自动打标签 Run #1888（53310217391）：success
  - Story Theater image real-browser acceptance Run #37（53310217392）：success；包含 Service Worker allow / block 两个验收 job。
- 以上只证明该 HEAD 上这些指定工作流通过，不等于 Android 实机验收，也不等于所有历史/长期功能均已完成。

## 已有实现并已进入当前核心分支（不要再列为“未写代码”）

1. **Dream Compass / 世界线导航与创建**
   - 世界索引、搜索/筛选、进入/返回、新建世界向导入口与配置流程已有代码。
   - 世界分类与行为类型分离，标签独立；嵌套世界深度可见。
   - 结构化 branch carryover 的审核、批准持久化与返回应用路径已有实现。
   - 嵌套分支家族删除、后代清理与 branch-state revision 回滚已有实现。
   - 相关证据：PR #4、#15、#18、#21、#22、#30、#32、#33、#35、#36；其中 #36 是本轮合并到当前核心分支的整合点。

2. **Story Epistemic 基础与检索 gate**
   - `utils/storyEpistemic.ts` 已有 holder-scoped Knowledge / Belief / Observation / Awareness 等契约、来源授权、audience/acquisition、状态与审核字段、版本化授权快照及访问判定。
   - `utils/memoryPalace/pipeline.ts` 已在候选排名前执行 Story scope / Epistemic eligibility；最终 formatter 也有来源与 revision 防线。
   - 单角色 Story Theater 路径已有显式 PersonGraph → CharacterProfile 绑定；无唯一确认映射时 fail closed。
   - 跨世代 Story memory 的身份/profile 隔离及分支 floor 坐标边界已有相关修复（PR #11、#34 等代码线索）。
   - 这属于“核心机制已有”，不代表所有 UI、提取审核、所有内容类型和多角色生成路径已完成。

3. **角色专属 sealed summary**
   - `storyHolderSealedSummary.ts`、`storyHolderSealedSummaryWorkflow.ts`、Store 与配套测试已在当前树中。
   - 已具备 holder / scope 一致性、完整来源 lineage、授权检查、revision fingerprint、CAS 提交及派生摘要标记；生成器只接收已验证的持有人来源。
   - PR #12 已合并到中间 integration 分支，随后由 PR #36 的整合提交纳入当前 core 树。
   - 不能再把“角色专属 sealed summary 完全没有实现”列为待开发；仍需核验 UI / 自动触发入口、旧摘要迁移和全工作流浏览器验收。

4. **来源 revision 与派生记忆失效**
   - 已有 source dependency 索引、sourceId 后代闭包、superseded 标记、向量/MemoryLink 清理、BM25 过滤和最终 Prompt fail-closed。
   - Story Theater 编辑、重掷、单楼层删除、尾部删除、分支删除已有来源失效接线；Daily Archive 有 delete / keep-unlink / cancel 选择语义。
   - EventBox 混合来源摘要已有按存活来源重新生成的逻辑与测试。
   - 因此不能再笼统声称“消息修改/删除后的派生记忆回滚完全没做”。当前剩余是 undo/restore、边缘 source 类型、PersonGraph/Canon 等派生资料生命周期的完整交叉核验，以及失效后自动重建入口/调度策略。

5. **图片消息持久化**
   - `utils/storyTheaterImagePersistence.ts` 已有稳定 imageTurnId / deliveryId、分图写入、幂等重试和 incomplete 标记；有故障注入测试。
   - 当前 HEAD 的 Story Theater image real-browser acceptance 已成功（Service Worker allow / block 两个 job）。
   - 不将这项测试扩大解释为所有设备、所有弱网和所有模型视觉理解均已验收。

## 当前仍需补齐的真实代码 / 集成缺口

### A. 多角色知识隔离的完整闭环
- 多角色同一请求目前采取保守策略：私有角色历史不进入共享导演上下文，只允许公共/共享场景记录；尚未完成每位 actor 独立私有记忆、独立 Lore / Canon 注入与逐角色最终输出验证的完整接线。
- user-authored instruction audience resolver 的 PR #5 已关闭但未合并；纯函数/分支实现不能算当前 core 已集成。需要决定移植并接入 StoryTheaterSession 与 prompt assembly。
- event-level witness/audience segmentation 尚未覆盖一条 assistant 回复内多个事件、不同受众的情况；当前主要是 message-level stamp。
- PersonGraph / Canon / MemoryNode 的来源证据、holder、audience、revision 与审核状态仍需统一集成审计；不把 roster、同场景或被提及当作知情证据。

### B. Canon 真正参与生成
- 结构化 Canon、审核状态、版本和独立语义候选检索已存在。
- 仍需补齐原文楼层选择器/证据摘录与稳定人物/实体 ID 选择 UI。
- 关键词、精确字段、向量、实体、日期的混合检索与 Rerank 尚未形成完整基准闭环。
- 按当前角色知情范围和 Token 预算选取 Canon 并安全注入角色 Prompt，仍需完成；候选可查看不等于自动注入已完成。
- AI 抽取候选、证据绑定、审核 Inbox、撤销与批量 Embedding 重建仍需接线/验收。

### C. 消息版本树与派生状态事务
- Story Branch 世界线树已有，不等同于完整 message-level DAG / Story Map。
- edit / reroll/delete 的 source revision 和主要 MemoryNode/EventBox 失效路径已有；仍需覆盖完整 undo/restore、并发中止、所有派生存储及 PersonGraph/Canon 的一致性。
- 对旧版/无来源/混合来源资料继续 fail closed，不能用角色级 high-water mark 回退代替局部 revision queue。

### D. 历史记忆关联与统一审核工作台
- 旧记忆候选筛选、来源解析、Generation registry 与 EventBox 全成员范围校验已有部分底层能力。
- 用户确认 Story / Generation / Branch 的单条关联 UI、事务提交、同范围安全批量关联、差异预览和审计记录仍需完成。
- 统一 Review Inbox、EventBox 提案审核、隐藏/处理水位线分离仍需完成；不得把设计文档当成运行时代码。

### E. 备份、迁移和数据生命周期
- 覆盖导入、范围选择、差异计划、保护规则和事务执行已有代码基础。
- 完整备份恢复、旧 schema / 旧备份兼容、大档案性能、异常中断回滚、branch/root deletion 与 UserSpace 隔离仍需集成验证。
- 角色档案引用、跨 scope MemoryLinks、混合 EventBox、未分类旧记忆、无来源数据必须继续保护。

### F. 记忆整理与时间工具
- EventBox、PersonGraph、Canon、Timeline、Organizer 和混合检索各自已有第一版，不应描述为“全未实现”。
- 统一 Lens / Workbench、人物/地点筛选、时间锚点异常检查、区间 reconciliation、修复预览，以及完整自动整理质量门仍需补齐。
- durable/transient taxonomy、入库前质量门、拒绝原因可解释性需核对当前实际写入路径，不能仅凭存在某个纯函数就标为全流程完成。

### G. 多模态与端到端
- 图片持久化及当前指定 Chromium 验收已通过；视觉模型接入与模型能力识别、历史图片描述、完整设备矩阵仍需验收。
- 语音、表情包等特殊消息同步尚未完成支持评估。
- Android 实机验收仍未完成；按用户要求，待核心功能和统一测试准备充分后集中进行。

## 接下来执行顺序

1. 完成 PR #2 / #3 的整体代码审查与对齐；保持 Draft，不擅自合并 master。
2. 优先完成多角色 per-speaker 私有上下文、user-instruction audience 接线、event-level witness/audience。
3. 完成 Canon 原文证据、混合检索、审核与 Prompt 注入。
4. 完成 undo/restore 与所有派生存储的 revision 生命周期审计。
5. 完成历史记忆关联 UI / Review Inbox / EventBox 审核。
6. 完成备份恢复、迁移、UserSpace、删除级联与大数据集验收。
7. 完成统一工作台、时间工具、多模态与 Android 统一验收。

## 本次核验来源

- PR #36：`integrate(p3): reconcile P3 engineering with current memory/story core`，合并提交 `16864882a3609a6ad1d583b78176b11bf4c151df`。
- PR #12：holder-sealed summary lineage CAS；PR #11：branch-floor coordinate guard；PR #34：cross-generation Story memory profile isolation；PR #35：branch-state revision rollback。
- 当前代码文件：`utils/storyEpistemic.ts`、`utils/memoryPalace/storyHolderSealedSummary.ts`、`utils/memoryPalace/storyHolderSealedSummaryWorkflow.ts`、`utils/storyTheaterCarryover.ts`、`utils/storyTheaterImagePersistence.ts`、`components/date/story/BranchWorldIndexPanel.tsx`、`components/date/story/CompassWizard.tsx`。
- PR #36 精确 HEAD Actions：Run #752 / #1868 / #1888 / #37，均 success；image browser acceptance 含 Service Worker allow / block 两个 job。
- 本次只更新工程路线图和项目档案，不修改 master、v187、原始剧情或记忆数据。

---

> **本文是 SullyOS 项目的长期实施路线图与架构规范。** 完整、可复制的新窗口交接命令以 `docs/DEVELOPMENT-HANDOFF.md` 为唯一载体；本路线图保留完整功能路线、架构边界和开发时间线，不替代完整交接命令。

> **路线图版本：v1.0.4｜最后更新：2026-12-27｜PR：#1｜分支：`feat/memory-organizer`**

# SullyOS Story Archive 1.0 — 记忆、世界线与人物关系系统路线图

> 版本目录按 1.0 功能模块组织，编号不代表开发先后；真实完成时间以文末 GitHub 提交时间线（UTC）为准。状态只表示代码 / 自动化验证基础，不等同于浏览器或 Android 实机验收。


> 这是实施路线图。勾选项表示当前分支已经有对应代码的基础，不代表功能已完成实机验收。

## 强制开发顺序：原生复用 → 上游移植 → 缺口开发
- [x] 先盘点 SullyOS 本体已有组件、数据结构、UI、服务和测试，建立功能重合矩阵。
- [x] 再检查 SullyOS 其他 Branch 和相关开源项目的真实源码、测试、上游 commit 与运行时依赖。
- [x] 对可隔离的成熟实现优先直接移植；整套不适配时，优先移植纯函数 / 核心组件并接入 SullyOS 原生接口。
- [x] 只有确认没有可复用实现的缺口才新写代码。
- [x] 用户已确认 SullyOS 本体的 Fork 二改权限；这不替代第三方项目的作者授权或许可证。不得只因 GPL / AGPL 标签停止研究，但直接移植前必须确认第三方许可证与本项目 Source-Available License 兼容；不兼容时按公开行为规格独立实现，不复制第三方代码。
- [ ] 每个模块在最终提交前完成重复功能、依赖、数据生命周期、Story / Generation / Branch 范围和 Prompt 注入边界审查，并通过回归测试与 CI。
- 详细来源、授权记录与采用决定见 [第三方项目移植与社区义务清单](./third-party-license-obligations.md)。

## 2026-12-26 第二轮成熟成品审计：Kallamo / Serene Pub / ChungusHub / Janus / Evermind

本轮用户补充了更贴近完整长剧情工作流的桌面产品。结论：**先停止继续扩张 SullyOS 的功能面，转入成品机制对照、核心引擎审计与统一测试设计；暂不安排用户安装试用，按用户最新决定，等开发功能和对照测试准备好后再统一体验。** 以下记录以本轮实际读取的 GitHub README / 文档源码为依据，产品版本和项目成熟度不能只凭用户贴文中的版本描述认定。

### 1. Kallamo — Narrative State / 角色知情与事务回滚第一优先级

- 仓库：https://github.com/Kallamo/Kallamo
- 默认分支：`main`
- 本轮读取的 README blob：`298a691bb43e99bc2b0a005aa4dd58d51e9df6a5`
- Narrative State 文档 blob：`b39a6806518d2668866fdf80c6eaabd4749cb783`
- Agentic Retrieval 文档 blob：`c7330e2f1c7cdad6bb5f02a19ab0b9d210f45526`
- 官方 README 的技术栈说明：Electron + React + SQLite；本地优先，数据保存在用户计算机数据库；README 声明 AGPLv3。
- 官网 / README 所示当前版本为 2.0.3；需要从 GitHub Releases API 再核对最新 release tag、时间和资产，不能仅靠站点文案判断更新状态。

**已从实际 Narrative State 设计文档核实的机制：**
- 每次 roleplay reply 后分成 scene pass 和 story pass；scene pass 处理即时状态，story pass 记录长期知识、信念、记忆、事实、关系与 awareness。
- 采用明确的封闭分类，而非只维护容易被模型绕过的 forbidden-predicate 黑名单；结构化输出 schema 约束允许的类别。
- 对短暂场景状态、闲聊、日常例行内容有显式 transient 分类，并由质量门拒绝；避免把所有聊天内容永久写回 Prompt。
- 质量门在 fingerprint / store 前运行，过滤 scene-state、标识符残渣、空泛陈述；逐项报告拒绝原因，并对每种记录设预算。
- 事实与人物视角记录分开；每条 knowledge / belief / memory 有持有者和引用。区分 hearsay teller、first-hand witness、belief、memory、secret、intent 等。
- “在场”不等于“知道”：见证传播要求符合参与事件的人物/场景参与条件，附近人物不会被自动补全知情。
- secret、identity、belief、relationship rupture 和人物主动更正等高影响变化进入审核；普通高置信世界 Lore 不一概要求用户逐条确认。
- 通过 story refs 对现有记录进行 revise / confirm / end / recall / merge；修改旧条目时使用稳定引用并建立 supersedes 关系。
- regenerate 会先撤销被替换回复引起的状态变化；若 story pass 正在处理，重生成会等待；已被删除的回复不会留下错误状态。
- story pass 失败会排队重试并给出诊断；不会把模型推理文本当成剧情事实。
- 世界时间与现实操作时间区分；剧情中明确时间优先，未说明时长才按动作类型推进故事时钟。

**对 SullyOS 的可借鉴优先级：**
1. 高：scene / story 两段式处理边界、严格事实持有者与人物知情边界、证据引用、稳定 refs、supersedes、撤销/重做、质量门。
2. 高：显式的 durable / transient 分类和按记录类型设预算；将“用户说过”与“角色知道”完全分开。
3. 中：按领域分开的异步 story pass 队列、失败重试、诊断可观测性。
4. 中：Story clock 对明确故事时间和未注明时长的处理规则。
5. 需验证：Kallamo 的 Draft Timeline / timeline draft 原始源码如何与实际用户可视化分支能力衔接。底层事务 Draft 不能直接等同完整多世世界树。

**不应直接复制的层：**
- Electron 桌面壳、SQLite 持久化、Kallamo 自身 workspace / entity schema 和 prompt/runtime 均与 SullyOS 不等价。
- Kallamo 的世界导出 `.klwb` 不是完整聊天、记忆和剧情状态备份；不得用来声称可直接迁移 SullyOS 数据。
- 本轮完成文档审计，不表示已安装运行或实测应用，也不表示已移植任何 Kallamo 代码。

### 2. Serene Pub — 多视图 Lore / History / Narrative Graph 集成优先级最高

- 仓库：https://github.com/doolijb/serene-pub
- 默认分支：`main`
- README blob：`5d2b20e40935b33952e904d54489abcbaf04955a`
- 已读取文档：[docs/lorebooks.md](https://github.com/doolijb/serene-pub/blob/main/docs/lorebooks.md)、[docs/chats.md](https://github.com/doolijb/serene-pub/blob/main/docs/chats.md)
- 许可证：README 明确 AGPL-3.0，并指向根 LICENSE / NOTICE；具体移植仍要核对两者原文和依赖。
- 官方 README 明确标注 Beta / heavy development；不能宣传为稳定版。

**文档与 README 明确列出的现有能力：**
- Lorebook 内按不同 tab 管理 World Lore、Character Lore、History 时间线、Graph。
- Character Lore 为具体人物单独作用域；世界知识与人物私有知识分开。
- History 使用故事内部日期并有当前时间标记；scene 可被总结并锚定到历史时间。
- Narrative Graph 从 scene / history 提取人物和实体关系，关系数据可以追溯来源文本并经审核。
- Relationship Visibility 区分 secret / acknowledged / public；角色根据自身视角回应，一方喜欢不应自动生成双方关系。
- 长期 RAG 按字符意义检索，并按照角色实际知情范围过滤。
- Branch Chat 从任意消息复制一条独立 chat，保留当时的角色、Lorebook、设置和此前历史。
- Chat 文档说明分支会完整复制原 chat 到选定消息为止；这是一种聊天副本，不自动等价于多世身份图或完整的分支设定继承协议。

**对 SullyOS 的价值：**
- 很适合作为统一记忆工作台和已有模块联动的 UI / 数据组织对照：人物设定、人物秘密、世界事实、时间线、场景摘要、关系图在统一故事工作区可浏览。
- 优先审计 lorebook schema、character knowledge scoping、graph extraction / source evidence、RAG retrieval filtering、branch copy semantics 和相关 tests。
- 它的“来源文本 + 审阅”关系编辑值得拿来对照 StoryPersonGraph 的来源证据与审核 UI。
- 不能因为同一个 Lorebook 内有多个 tab，就把 SullyOS EventBox、StoryPersonGraph、StoryCanon 合并为同一种数据实体。

**限制：**
- README 明确 Beta，不以功能列表替代稳定性验证。
- 它的 branch chat 复制单一 chat 历史，不是用户要求的完整多世、多世界、多种梦境/IF 分类管理。
- 不整套搬入它的 chat server / multiplayer / 数据存储 / prompt runtime。

### 3. ChungusHub — Story Map 聊天版本树审计优先级最高

- 仓库：https://github.com/patcireamo/ChungusHub
- 默认分支：`main`
- README blob：`d8d8ef488091fb314dff6af55fda64ff522b8636`
- GitHub README 明确：chat 是树而不是线；edit / regeneration / fork 成为 branch，不覆盖旧版本；Story Map 将分支画在一个画布上，可命名路径、指定 Canon 并跳转到任意 turn。
- 官方 README 将其定位为 local-first、privacy-focused LLM roleplay frontend，并支持 SillyTavern character / lorebook / persona 格式。
- 最新 commit、release、许可证和 Story Map 对应源码路径仍需完整审计；不能仅因 README 已描述而认定实现质量已经验证。

**对 SullyOS 的价值：**
- 对聊天 turn / swipe / edit / regeneration 的分支树、Canon 路径切换、路径命名和楼层定位很有用。
- 必须重点审查它如何保存 turn DAG、父子节点、当前活动路径、Canon 指针、branch-level summaries，以及删除 / 重试 / 复制行为。
- 与 SullyOS 的 Story Branch 区别：它的聊天历史树不等于角色世界身份树；应研究如何让聊天消息 DAG 与 Story / Generation / Branch 范围建立显式映射，而不是直接替换已有 Story Theater Branch 模型。

### 4. Janus — 图原生持久化与长期记忆面板候选

- 仓库：https://github.com/RamishSiddiqui/janus
- README 当前描述本地优先角色扮演桌面应用，AGPL-3.0。
- README 记录：分层 context pipeline（token budget / sliding window / rolling summary / vector RAG），可浏览编辑的记忆图，自动提取事实并设置 canon flags，timeline + graph views，cross-character sharing，semantic search；内嵌 SurrealDB。
- 技术栈：SvelteKit / Svelte 5、Rust、Tauri v2、SurrealDB、rig-core。
- 该仓库当前规模和 release 成熟度需进一步核实；README 自述不能当作稳定性证明。
- 优先审查：数据模型、SurrealDB graph edges / query、memory extraction provenance、canon flags、跨人物分享与角色视角过滤、export/import 备份。
- 不整套搬它的 Tauri / Rust / SurrealDB / Svelte app；更值得研究 graph-native data schema 和可编辑记忆 UI。
- 它有 cast graph 的说法，但必须检查实际关系方向、双方知情与秘密状态模型，不能把普通图边误认为完整人物知情系统。

### 5. Evermind — 用户可编辑长期事实与分支重写候选

- 仓库：https://github.com/Phobetore/Evermind
- README blob：`6a928c8557cc254d151040bafe942f448fdf81b0`
- README 声明 AGPL-3.0-or-later。
- README 说明：长期事实与摘要持续写入；用户可以编辑摘要、pin facts、删除或添加；支持 swipe / regenerate / edit / 任意消息创建 branch，保留多个版本；Lorebook 根据场景触发；当前 group scenes 和完整关系模型列在 roadmap / coming section，故不能声称已完成多人物关系网络。
- README 还说明它的记忆主要以事实形式注入，而用户可以设置每次给模型重读多少故事内容。
- 优先审查：记忆结构、pin / fact retention、regeneration 的 rollback、版本树、Lorebook 触发与数据可导出性。
- 不把“某人信任/怨恨变化”文字记忆等同于明确的角色知情范围数据模型。
- 本轮仅读取 README，未做完整源码测试和实际安装。

## 本轮深入源码核验补充（2026-12-26）

本轮已深入读取 Kallamo 的 `src/narrative/` 与 `src/main/features/narrative/` 源码目录，并确认以下关键文件的实际内容与 Git blob：
- `src/narrative/contracts.ts` — `2bf2e541a710a9bade9b8630f0f58d5556dbad6d`
- `src/narrative/narrative-taxonomy.ts` — `4a14270d6979185e1f152d58136dff1bf585383b`
- `src/narrative/validation.ts` — `123a92c3a57bd0a812953d6d38d5da71b8c05f1e`
- `src/narrative/ledger.ts` — `45faf30a42f001db45f74443d50698b2692b4129`
- `src/main/features/narrative/narrative-quality.ts` — `b6dad7d44180dcc40959c0448637f9d36a2aa1bc`
- `src/main/features/narrative/epistemic-resolver.ts` — `09b4f8340271a3dc608eae91f74453c69495b2ae`
- `src/main/features/narrative/agentic-epistemic-tools.ts` — `62892d8fa26810e3632b7b1dc09ae37c5e99d8c6`
- `src/main/features/narrative/narrative-maintenance.ts` — `ae86f9e2c0885cc2bdee9e393fa6e29afec35176`
- `src/main/features/narrative/character-scene-memory.ts` — `8ab68a2e24acf900e339df9aa0d2f097d3e07bbd`
- `src/main/features/narrative/chat-context.ts` — `1ecbfe88f267e8d2a87d445a4db4ea1c67d8cea7`
- `src/main/features/narrative/context-manifest.ts` — `5e4d8217fd0a6c5ff34b3da78b8793a39e89fa96`

已核实机制：
- NarrativeFact、Observation、Awareness、Knowledge、Belief、NarrativeMemory、RelationshipState、Scene、NarrativeEvent 是独立契约。Knowledge / Belief 带 holder / subject、来源事件、acquisition、accessibility、status、category 和 supersedes；记忆支持稳定 entry identity、supersedes 与 merge refs。
- acquisition 区分 participant / witness / reported / inferred；hearsay 可记录 informant，first-hand observation 不应虚构 teller。
- Knowledge accessibility 区分 available / suppressed / inaccessible；状态包括 active / forgotten / revoked / superseded。Belief 与 canon truth 分开，含 aligned / contradicted / uncertain / unknown，并区分 believes / suspects。
- taxonomy 以封闭 durable / transient 类别描述知识、记忆与关系原因；validation 在执行前验证类型、类别、来源 ID、holder、事件引用和状态。
- narrative-quality 在 fingerprint/store 前审查提取内容，拒绝 transient category、低质量 / 低置信记录、自我指涉错误和低显著性记忆；设置每类操作预算（knowledge 6、belief 3、memory 3；每轮事件总预算 12）并输出拒绝原因。这些数值只可作对照，不能未经样本基准直接照搬。
- epistemic-resolver / agentic-epistemic-tools 将角色 knowledge / belief 与 Worldbuild knowledge cards 对齐，支持检查和比较某个角色的知识，不是单靠 RAG 相似度猜“知道”。
- character-scene-memory 独立保存场景内 perceived / heard 即时记忆，并明确不通过 Narrative State durability gate，避免短时状态永久污染长期知识。
- chat-context 将可用信息标注 epistemic metadata，再由上下文组装器决定是否进入当前角色 Prompt；context-manifest 保存认知评估信息。
- narrative-maintenance 可预览重复、scene-state、identifier-content 清理并记录退休原因。

版本与许可再核对：
- Kallamo 根 LICENSE 为 AGPL-3.0；GitHub Releases API 返回正式 v2.0.3，发布于 2026-12-23 UTC。
- Serene Pub 根 LICENSE 为 AGPL-3.0；最高可见 tag v0.6.0-pr-10，prerelease=true（2026-12-04 UTC）；README 仍明确 Beta / rapid development。
- ChungusHub 根 LICENSE 为 AGPL-3.0；可见 release v1.1.1，发布于 2026-09-27 UTC。
- Janus 根 LICENSE 为 AGPL-3.0；README 技术栈为 SvelteKit + Rust/Tauri + SurrealDB。
- 本轮没有安装运行这些桌面应用、没有用真实剧情进行端到端测试，也没有移植代码；不能称“已试用”。用户最新决定是暂缓用户端反复测试，待开发与统一对照测试准备充分后再统一验收。

### 6. 暂定功能优先矩阵（不是产品总排名）

| 目标机制 | 首要审计来源 | SullyOS 现有对应 | 需要进一步验证 |
|---|---|---|---|
| 事实与角色视角 / 知情隔离 | Kallamo、Serene Pub | StoryPersonGraph、StoryCanon、MemoryNode | 人物级 evidence、belief、hearsay、witness、unknown、review 状态闭环 |
| 记忆提取质量门与 durable/transient taxonomy | Kallamo | Memory extraction / consolidation | 分类 schema、噪声过滤、质量诊断、每轮预算 |
| 关系图与关系可见性 | Serene Pub、Kallamo、Janus | StoryPersonGraph | 单向关系、保密等级、双方各自视角、原文来源和审核 |
| 场景摘要进入故事历史 | Serene Pub | EventBox、SourceRefs、StoryTimeline | scene capture、摘要与原文关联、剧情时间锚点和合并策略 |
| Chat turn DAG / 编辑重试分支 | ChungusHub、Evermind、Serene Pub | Story Branch / 消息层操作 | 不能把 chat DAG 和 story-world branch 混同 |
| 回滚重生成副作用 | Kallamo、Evermind、ChungusHub | IndexedDB 操作历史 / 关系撤销 | 生成操作事务、rollback/replay、并发重试 |
| 统一故事工作区多视图 | Serene Pub、Luker、Janus | 当前多个独立 panels | 统一 Lens / 工作台，但维持底层 schema 和生命周期 |
| 造梦罗盘（世界线导航 + 新世界创建配置） | 现有 BranchWorldIndexPanel + CompassWizard + createCompassBranch | 保留现有创建配置逻辑；在世界索引页提供直接创建入口，并让导航、进入 / 返回与创建 / 配置成为同等重要的一等流程 | 不能将罗盘缩减为纯导航或纯创建向导；不另写第二套 Wizard / 分支创建服务 |

### 7. 关键产品决策：造梦罗盘兼具世界线导航与世界创建配置两项核心功能

用户明确说明：造梦罗盘的导航和新建 / 配置世界都是核心功能，二者同等重要。此前将创建配置降为辅助或次级的表述是错误的，以下定义取代旧方案：

- **世界线导航是造梦罗盘的核心功能之一。** 用户可以浏览现有世界线 / 世界树、查看身份与世界信息、搜索筛选、定位、选择并进入目标剧情，也能从当前世界返回原世界 / 主线。
- **世界创建与配置同样是造梦罗盘的核心功能之一。** 用户可以在罗盘中创建新世界，填写或共同生成世界观、初始场景、参与者身份和记忆规则，并配置世界可修改范围、结束权和返回主线时的状态回带规则。
- 罗盘主界面应清晰提供两个同等重要的主任务入口：**浏览 / 进入已有世界** 与 **创建 / 配置新世界**。创建配置可以使用独立向导或分步页面，但不能被降为隐藏的次级辅助功能；导航也不能替代创建配置。
- 创建完成后仍需进入一个独立的 Story / Generation / Branch 范围；创建和导航都应保留取消、返回、身份确认、来源记录及主线回带审核。
- 进入世界前显示明确的身份、世代、分支和来源信息；进入 / 返回不能自动把 branch facts 写回主线。
- 导航状态、当前世界和进入 / 返回的记录应可追溯；用户取消导航不应创建任何世界或分支。
- 现有 `BranchWorldIndexPanel` 与 `CompassWizard` 必须重新做职责审计：前者承担浏览 / 搜索 / 进入 / 返回；后者承担创建 / 配置。两者都属于罗盘的主要功能，不得把 Wizard 描述为边缘辅助流程。
- **当前 UI 源码审计发现一个具体缺口：** `BranchWorldIndexPanel` 当前 props / UI 没有直接创建新世界的入口；新世界主要通过主线聊天触发词弹出 `CompassWizard`，已有世界中的配置更新也通过 Wizard。也就是说创建 / 配置逻辑本身已存在，但从罗盘索引直接发起创建的主入口尚未接好。下一轮应在索引页增加清晰的“创建新世界”入口，复用现有 Wizard 和 `createCompassBranch`，不得另写创建器。

### 8. 本轮策略调整与后续工作顺序

1. **暂缓扩大功能面**：不再先加新 panels / 新数据表；用户明确暂不进行反复安装 / 实机测试，以免打断持续开发。先由开发侧完成产品源码与架构审计。
2. **先审 Kallamo 的核心状态模型**：深入其 `src/narrative/`、`src/main/features/narrative/`、回滚事务和 Draft Timeline 实现，找出可直接 / 核心移植的纯模块或可验证设计。
3. **再审 Serene Pub 的知识分层和 graph provenance**：完整检查 schema / migrations / retrieval / visibility / graph UI / tests，并确认用户知道什么如何编码，而不止是 README 的承诺。
4. **审 ChungusHub story DAG**：定位 Story Map 组件、树存储结构、branch / canon 路径、消息定位与测试。
5. **审 Janus 与 Evermind 的补充机制**：优先查 SurrealDB graph schema、可编辑记忆、事实 pin、回滚和导出；按项目成熟度筛选。
6. **再回到 Luker**：把它的 Lens / graph-ops 与以上产品能力放在同一矩阵中，避免只审单一项目就过早定技术底座。
7. **建立统一真实剧情测试集**：以用户确认的苏予剧情样本建立不可写入的 fixture；至少覆盖三世区分、前世/今世同名人物、IF/梦境隔离、秘密仅特定人物知晓、关系单向性、故事时间与现实消息时间区分、兄弟分支不可见、生成重试回滚、用户审核和撤销。
8. **等上述机制与功能达到完整候选状态，再进行用户统一体验 / 浏览器 / Android 验收。** 现在不要让用户安装多个尚未准备好的版本反复测试。

本轮完成仓库 README 与部分设计文档源码读取；未实际启动 Kallamo、Serene Pub、ChungusHub、Janus 或 Evermind；未移植这些项目的代码；不宣称其所有功能均已实测。

---

## 2026-12-26 第三轮源码对照：Aventuras / Bragi / ChungusHub 与已有模块总审计

本轮将新候选源码与 SullyOS 已有实现并排审查。完整逐项状态见 [SullyOS 已有实现与开源复用总矩阵](./memory-feature-reuse-matrix.md)。

### 新增高价值来源

- **Aventuras（README 声明 AGPL-3.0、v0.7.14；本轮未发现可核实许可证文件）**：`src/lib/services/storyTime/reconcile.ts` 提供纯 `reconcileRange`，对 entry durations / inter-entry gaps 按锚点和用户输入进行稳定的区间时间协调，测试覆盖幂等、比例、未知时长、逆向时间、用户行动瞬时点和空档。它的 `RetryService` 在任何 mutation 前核对 storyId + branchId，防止跨分支回滚；分支实体快照和 COW migration 值得参考。优先把纯时间区间算法和回滚 guard 转为行为 / 测试规格，在 SullyOS 原生数据模型中独立实现；不复制源码，不搬桌面壳或整套数据层。
- **Bragi（MIT）**：`knowledge_boundary.py`、`npc_knowledge_audit_service.py` 与测试明确实现按人物过滤知识来源、消息 visibility 和目标；区分 knows / may_know / does_not_know，超大 cast 场景 fail closed；另有结构化 NPC 知识泄漏审核。优先适配确定性知识过滤规则与测试，LLM audit 只能作为第二道保险。
- **ChungusHub（AGPL-3.0，v1.1.1）**：纯 `message-tree.ts`、`story-map-layout.ts` 与 tests 覆盖 active path、兄弟回复、子树 BFS、删除影响范围、tidy-tree 布局、多根 forest、Canon path 标记和长树非递归遍历。优先审查纯 TypeScript 树算法，和 SullyOS 世界线 Branch 模型分层映射。
- **Serene Pub develop**：比 main README 更完整的活动开发分支，含 `entryKnowledge.ts`、characterLoreVisibility、relationshipVisibility、RAG context scope 和大量 NarrativeGraph 集成测试。知识 tie / Lore visibility / 时间线归属与 branch fork date 都值得继续审计。

### 已有 / 缺失的重新判断

- 世界索引、罗盘创建向导、身份作者、参与者记忆策略、世界规则修改权、结束权、返回主线回带策略：**已有真实代码**；现在要做的是保持导航与创建 / 配置为同等重要的两项核心体验，而不是再写一套世界创建器。
- Story / Generation / Branch 硬隔离、明确祖先过滤、来源追溯和双时间：**已有真实代码**；保持，不重复造。
- EventBox 事件图、StoryPersonGraph 人物图、StoryCanon 正式设定库、StoryTimeline：**已有第一版和测试**；底层 schema 不合并，工作台视图可以统一。
- 人物的逐条 Knowledge / Belief / Observation / Awareness、source-aware 关系可见性和 prompt-safe epistemic gate：**仍是主要缺口**。PersonGraph 的 reviewStatus 不是完整人物知情模型；MemoryNode 的 charId 也不等于故事中任意 NPC 的知识持有者。
- durable / transient extraction taxonomy、入库前质量 gate、可解释拒绝原因：**尚未确认 SullyOS 有等价闭环**，优先吸收 Kallamo 方案。
- message-level DAG / Story Map：**尚未发现与 ChungusHub 等价的完整消息树 + 可视化 Canon 路径**。现有 Story Branch 是世界线 / 剧情分支，不能替代消息级 edit / retry tree。
- 时间锚点的异常检查、区间 reconciliation、局部修复预览：**仍有缺口**；优先适配 Aventuras 的纯算法，并保留 SullyOS 任意故事历法。
- 统一 Lens / 工作台：**部分缺失**；复用现有图引擎与 Panels，借鉴 Luker / Serene 的多视图，而不是新建第二图库。

### 暂定实施选择

1. 知识层：以 Kallamo 契约 / 质量门规格定义字段，以 Kataki 的硬知识门控和多世记忆测试定义行为，以 Bragi MIT 确定性边界作为首个可复用模块候选，再参考 Serene / Smart Memory 的可见性语义；合并成 SullyOS 单一 Epistemic contract。Kallamo / Serene / Smart Memory 均不复制源码；Kataki 无 LICENSE。
2. 时间层：Aventuras `reconcileRange` 作为纯算法起点；先完成 StoryTime adapter / branch-boundary tests。
3. 分支层：ChungusHub message DAG 作为消息级树算法起点；现有 Story Branch 保留为世界线层。
4. 工作台：先复用 SullyOS React / Cytoscape / Dagre，之后再适配 Luker / Serene 多视图交互。
5. 设置继承：Grimoire 的三方 hash 仍为设计参考；因缺许可证不移植。先设计 SullyOS 自己的显式来源 / conflict / accept-reject 机制。

本轮还没有直接移植上述任何第三方代码。先完成依赖与类型映射、补齐回归夹具和许可记录，再决定最小移植单元。

## 2026-12-26 第四轮源码审查：角色上下文边界、重生成事务与实际 UI 闭环

**新增分支继承风险审计：** PersonGraph 和 Canon 的 ancestor selectors 目前按 ancestor branch ID 放行，没有验证来源是否属于 child 实际继承的前缀。SullyOS 已有 `findVerifiedStoryCommonPrefix` / `VerifiedStoryPrefix.originKeys` / `sourceRefBelongsToVerifiedPrefix`，但尚未接入这些 selectors；优先把它接入，而不是另造 numeric forkFloor cutoff map。父分支 fork 之后新增的人物 / 关系 / Canon 不得泄漏到旧子分支；来源缺失或 legacy 时 fail closed / review；无来源手工设定需要 child-specific base snapshot / hash。详见矩阵 2.11 与架构决策。

**新增 shared-story 跨世范围审计（2026-12-26）：** StoryTheaterEditor 的“共享整个故事”是用户明确开启的宽范围选项，界面文字说明允许同一故事连续性下其他分支和世代参与召回；但 `canRecallMemoryStoryScope` 当前只验证同一 storyId，便放行其他 Generation / Branch。此选项可表达公共故事资料的主动共享意愿，但不能自动授权跨世私人亲历、秘密或个人 Knowledge / Memory。私有记录仍必须要求用户确认的 `same_person` / `reincarnation_of` identity link 与每条记录的 audience 权限。详见矩阵验收 57。

**Ancestor source cutoff 实现进展（2026-12-27）：** 已确认旧逻辑存在真实缺口：`StoryTheaterSession.storyRecallScope` 曾将全部 parent/root branch ID 放入白名单，`canRecallMemoryStoryScope` 仅判断 branch ID，无法排除祖先分支在 fork 后新增的未来记忆。按既有架构原则，没有新增 numeric floor 比较器；分支创建时调用现有 `findVerifiedStoryCommonPrefix`，以真实 parent-child 消息序列和稳定 origin identity 验证实际继承前缀，并将 `VerifiedStoryPrefix.originKeys` 保存为 `branch.forkOriginKeys`。召回范围逐层汇总祖先 origin keys；`canRecallMemoryStoryScope` 在允许祖先分支时要求候选 MemoryNode 的每一条 sourceRef 都是 stable、属于同一 Story，且其 `storyFloorOriginKey` 必须命中已验证前缀。sourceRefs 缺失、legacy_fallback、前缀验证失败时 fail closed；当前分支自己的记忆不受祖先来源门槛影响。向量候选在 Top-K 前过滤，BM25 候选及远程向量回传仍经过同一 scope gate；`shared_story` 可以放宽同一 Story 的其他分支 / 世代，但不能绕过已识别祖先分支的前缀限制。后续复核又发现两处 lineage identity 边界：用户确认的 `memoryIdentity.storyId` 必须同时用于父子 prefix key 与 source-window dedupe key；分支内新写入的楼层应以当前分支 ID / 本地消息 ID 建立 stable origin，而旧分支中缺少 inherited/source 标记的历史楼层仍保守标为 legacy。以上均已修复并新增纯函数及真实 fork 集成测试。最新 HEAD `2b526135cd2077b6d36e59ba549d80ae79a8893e` 的 CI 尚未出现；前一提交 `5a4ac15078bb397bd4f035c9444a639286449521` 的完整 CI 仍在运行，不能替代最新 HEAD 验证。PersonGraph / Canon selectors 尚未接入此统一验证器，仍是后续审计项。**




**新增原生复用发现：** SullyOS 群聊已有 Round-Robin 按角色独立生成 + public-only orchestration；见矩阵 2.10。Story Theater 的当前问题并非缺少调度器，而是把 actorContexts 与所有 Worldbooks 合并进单个请求，且整段回复会 mirror 给全部 roster actors。下一步先复用 / 泛化现有 per-member pipeline，再新增 Epistemic gate 与基于 presence/witness 的个人记忆写入规则。Narrator 模式另行保留，不强制所有长篇叙事改成轮询对话。




本轮进一步检查 SullyOS 当前执行路径，而不是只做外部方案的功能列表对比。详细缺口及源文件见 [memory-feature-reuse-matrix.md](./memory-feature-reuse-matrix.md)，架构约束见 [memory-architecture-decisions.md](./memory-architecture-decisions.md)。

### 1. 角色知情隔离的实际集成点

- `components/date/story/StoryTheaterSession.tsx` SHA `a49259a37d0ec70a328035ca97b52f397b265c7a`：`buildActorContexts` 遍历所有 actors，分别加载个人最近消息和可选向量记忆，再拼接成一个公共 `actorContext`，放入单次生成请求。
- 同一文件中的 `selectedBooks` 从 `memoryActors` 合并所有参与角色的挂载世界书；请求只调用一次 `ContextBuilder.buildWorldbookRequest`，并以逗号拼接的全部角色名作为 `charName`。
- `utils/context.ts` SHA `51c98a81d4ff0c78ca898448a1aa18f4f001ce62`：`buildWorldbookRequest` 根据合并后的角色名、用户和历史做触发 / 排序，不知道每条 Lore 的持有人以及某个 NPC 的真实知识状态。
- `memoryMode` 只控制是否携带参与者自己的既有角色记忆，不是逐条知识权限。
- 因此当前有“每个角色各自的个人资料与记忆块”，但没有“同一条事实只有具备证据的角色能在自己的视角使用”的确定性闭环。模型会在同一个请求里看到多个角色的上下文，不能仅凭 Prompt 声明证明不会串用。
- 这项功能不能简化成给 StoryPersonGraph 增加一个 knows tag。必须把持有者、事实 / 信念 / 目击 / 转述、证据、可见性和 review state 分开，并设计多角色输出的 speaker routing / per-speaker context isolation / output validation。

### 2. 重生成事务：消息正文可原位替换，但派生记忆尚未证明能一起回滚

- `utils/storyTheaterReply.ts` SHA `dc4f3835c61a7f27223663a503201b69d44265ce`：会验证中央消息与所有镜像是否在生成期间发生变化，再原位替换中央正文和镜像；保留相同消息 ID。这是应保留的原子消息写入步骤。
- `utils/storyTheaterReply.test.ts` SHA `c028ac188c6f14c50e73268cdae2880535886cea`：现有测试覆盖中央 / 镜像原位替换与并发修改拒绝，没有覆盖已派生的 MemoryNode / EventBox / Character Knowledge / branch status 是否被撤销。
- `utils/memoryPalace/pipeline.ts` SHA `43cff4a40d54cf476673fdc84792432c51ebc4cf`：按每个 charId 的消息 ID 高水位处理新缓冲区，成功入库后推进水位。同一个已处理 ID 被重写后，不会自然因正文变动而再次进入 `id > highWaterMark` 提取路径。
- `types.ts` SHA `614fb9aeb6ac01302bff8167c604ccf7c4d263bd`：AI / 用户分支状态标签没有来源消息或 generation revision ID；`applyBranchStateUpdates` 只有 add / resolve，不能准确找到“这条被替换的回复之前产生的哪些状态差异”。
- 所以当前消息原子替换成功，不能代表已由旧回复产生的长期记忆、事件盒摘要和 AI 状态标签也已回滚。必须做源消息级 revision / supersedes / invalidation；不可粗暴回退整个角色高水位，因为该角色普通聊天、见面和其他剧情共用时间线。
- Kallamo 的 per-turn draft / replacement draft 提供事务模式；Aventuras 的 storyId + branchId restore guard 提供快照范围校验。先设计一个可测试的最小 turn revision contract，再实现。

### 3. 消息历史树与世界线树是两层

- `types.ts` 的 Message 目前有 ID、线程、角色、内容、时间、metadata 和可选 replyTo 引用，没有 parentMessageId / sibling branch / active leaf 的消息 DAG。
- `forkStoryBranch` 是从某个历史楼层创建独立世界线副本；`replaceStoryTheaterReply` 是替换当前消息；它们没有组成 ChungusHub 那种任意编辑 / 重试的兄弟消息树。
- 因此 ChungusHub 的 Message Tree / Story Map 算法值得作为独立模块候选；它应从属于某个 Story Branch，不能与 Story / Generation / Branch 的世界线树合并为一棵树。

### 4. 故事时间：保留字符串锚点，只在可计算历法范围内使用区间算法

- `utils/storyChronology.ts` SHA `d3fbd190678e51b75ade3f1358e10397c49d13cd` 使用 `theaterStoryDate` 文本、分支 fork date / opening date 和 following anchor 构建故事时间提示；如“兰历三十二年六月”“上元节”“深夜”都可能是有效标签。
- Aventuras `reconcileRange` 是分钟 / 时间跨度可计算区间模型，不能把 SullyOS 任意标签直接转成分钟或现实时间戳。
- 只在用户声明历法、事件时长和起止锚点可计算的范围里适配区间权重算法；否则保留 opaque anchors，不自动插值、排序或改写。

### 5. 本轮之后的代码优先级（测试先行，用户实机验收暂缓）

1. **Epistemic data contract + retrieval / prompt gate**：以 Kallamo 作为事实 / Knowledge / Belief / Memory / Observation / Awareness 数据契约与 durable / transient quality gate 的主要来源；用 Bragi 的确定性 visibility rule、fail-closed 与 leak audit 作为边界 / 测试参考；用 Serene 的 knowledge ties / kept-from / secret-acknowledged-public 作为可见性补充。所有重复机制合并成 SullyOS 一套数据模型。
2. **Turn revision / derived state rollback**：以 Kallamo replacement draft 为事务参考；补消息 revision ID、source-linked derived records 和按 Story / Generation / Branch 校验的 commit / discard / supersede。
3. **分支状态标签来源与可撤销**：为 AI 状态差异添加来源 turn / revision，用户手工状态不被自动覆盖；重生成只撤销当前旧 revision 的 AI delta。
4. **Message DAG + Story Map**：把 ChungusHub 的 `message-tree.ts` / `story-map-layout.ts` 当作行为规格，clean-room 实现需要的树不变量和布局；AGPL 源码不复制。先设计消息 ID、父子、active path、Canon path 和删除 / 重试语义，不修改现有世界线 Branch。
5. **Story-time repair**：把 Aventuras `reconcileRange` 先做成独立适配器原型与性质测试；不把自然语言日期标签改成数字时间。
6. **造梦罗盘入口**：两个一等主任务继续保持等权；已存在向导与分支创建服务，但索引页缺直接创建入口。实现时在 `BranchWorldIndexPanel` 增加创建入口，选择父世界 / 主线后复用现有 `CompassWizard` 与 `createCompassBranch`。
7. **统一 Lens / 工作台**：先保持现有 EventBox、PersonGraph、Canon、Timeline 各自 schema；复用 Cytoscape / Dagre，后续把 Luker / Serene 的多视图导航适配成同一个浏览与编辑壳。

本轮新增源码审计与架构文档，不等同于上述功能已经实现。当前仍没有复制 / 移植 Kallamo、Bragi、Serene、Aventuras 或 ChungusHub 源码。用户端桌面实测、浏览器流程和 Android 实机验收按用户要求暂缓；类型检查、回归测试和 CI 继续。

## 2026-12-26 第五轮源码对照：Kataki / Smart Memory / Noveler / Quillgon / Lorekeeper / Pyre

本轮已把新发现的候选纳入 [SullyOS 已有实现与开源复用总矩阵](./memory-feature-reuse-matrix.md)，并更新 [第三方许可证义务清单](./third-party-license-obligations.md)。本轮基线为 PR #1 当前分支；具体上游 commit / blob、源码路径、测试与许可证证据以总矩阵为准。

### 新候选的定位

- **Kataki**：当前最接近苏予复杂剧情中“角色是否能知道 / 回忆秘密”的行为基准。其 hard gate 让知识资格先于语义相关性；支持亲历、目击、被告知、耳闻、谣言、推断，记忆随故事时间变淡，并显式限制跨故事回忆为同一角色的过去自己。仓库 README 写明 Licence TBD / all rights reserved，且为 pre-alpha；不复制源码，只把这些不变量变成 SullyOS 的自动化测试。
- **Smart Memory**：最接近已有群聊产品界面的逐角色 `knows / suspects / unaware / believes / hiding` 五类视角，以及关系历史、场景历史、剧情线索和记忆图。其 name-keyed 知识存储、跨聊天共享和 checkpoint 不自动回滚是明显限制；AGPL-3.0，行为 / UI 参考，不复制源码。
- **Bragi**：目前最值得作为实际窄模块适配对象的成熟来源。MIT 许可；确定性 knowledge boundary、来源可见性、fail-closed 和结构化漏泄审查已有源文件与单测。细审发现其 `allowed_character_scoped_targets` 是带 holder label 的聚合结果，不能作为公共 Prompt 块；必须先按当前发言者投影。并且 `may_know` 只按置信度阈值开门，acquisition / evidence quote 的真实性仍须由 SullyOS 自己验证。先评估其 Python 规则映射到 SullyOS TypeScript holder / source / Story scope 的最小接口；保留 MIT LICENSE / copyright。不可把 LLM leak audit 当成第一道访问控制。
- **Noveler**：MIT 分支事务和 TimelineTree 值得比较；branch-scoped relationship / event 可复制以及可视化树有参考价值，但角色档案项目级共享，不能代替人物知识模型；不另建第二套 world memory database。
- **Quillgon**：MIT continuity checks 可作后续“角色未知事实 / 事件顺序 / payoff”自动审核候选，暂不属于核心角色扮演记忆引擎。
- **Lorekeeper**：章节原文证据 quote、源文本 fingerprint 和 stale memory detection 非常贴合“记忆必须回溯原文”；但其 Source Available Non-Commercial 是自定义许可，只参考行为和测试，不复制代码。
- **Pyre**：除 Android / Desktop / Web 成品外，实际 `memory.dart` + `chat_fingerprint.dart` 已有 branch-aware checkpoint：`pathHash` 校验所选消息变体路径，`contentHash` 校验覆盖消息正文 / 类型 / 可见性；reroll 后旧 recap orphan 保留，覆盖消息原位编辑也会使旧 recap stale；摘要生成在异步模型调用前快照两个 hash，避免把另一路径的结果误认成有效。Party Mode 仍把所有角色卡放进同一 joint prompt，没有逐人物私有知识隔离。AGPL-3.0，不复制 runtime；将双指纹、orphan 保留 / 路径恢复和 async snapshot 作为 SullyOS 测试规格。

### Pyre checkpoint 方案的进一步核实

本轮实际检查了 `lib/services/memory.dart`、`lib/services/chat_fingerprint.dart`、`lib/models/models.dart` 与 `test/memory_test.dart` / `test/checkpoint_rolling_recap_test.dart`。Pyre 将 checkpoint 的 branch path 与 covered content 分为两个正交指纹：前者由消息 ID + selected variant 构成，后者由消息 ID / kind / selected text / variant / greeting visibility 的链式 SHA-256 构成。重选变体后旧 checkpoint 保留但不进入新路径；编辑已覆盖消息正文，即使消息 ID 不变也会令 checkpoint 失效。生成前快照 hash，并以 in-flight lock 防止重复并发摘要。

这是一项很适合吸收为**行为规格与自动化验收**的设计，但不是完整消息 revision DAG，也不撤销所有派生人物事实。SullyOS 应在自己的 message revision / source references 上实现，并为 Evidence / Knowledge / EventBox / Canon 另设各自 derived revision 状态。Pyre 的 Party Mode 仍把全体角色卡和联合场景指令放入一个 Prompt，因此不能作为人物私有知识隔离的方案。AGPL 源码不复制。

### 纠正 Aventuras 的许可证记录

此前路线图曾将 Aventuras 写成“已核实根 LICENSE.md 为 AGPL-3.0”。这是不准确的。本轮递归检查仓库 master tree `b8d8e5e79e2f05e666dde00c708e7c3a7afcffeb`，没有发现根 LICENSE / LICENSE.md / COPYING / NOTICE。README 声明 AGPL-3.0，但本轮没有许可证原文可供核对。后续统一写为“README 声明 AGPL-3.0，许可证文本 / 范围待上游澄清”；不得声称已读取并核实根 LICENSE，也不复制其源码。

### 当前最适配的组合，不是单一整套成品

1. **数据契约 / 提取质量**：以 Kallamo 的公开 contract 与 durable/transient taxonomy 为规格；在 SullyOS 原生 schema 中独立实现。
2. **知识资格硬门**：以 Kataki 的“无明确知识来源则不得召回”作为验收不变量；用 Bragi MIT 的 deterministic boundary 作为代码适配首选。
3. **关系与可见性**：参考 Serene 的 secret / acknowledged / public 和 Smart Memory 的 knows / suspects / unaware / believes / hiding，但最终统一到一个 holder-scoped model。
4. **事务回滚**：参考 Kallamo draft/promote/discard、Bragi/Noveler 的事务和来源校验行为；生成 revision 对派生记忆的变更必须按 story / generation / branch 安全回滚。
5. **多世记忆衰减**：Kataki 只作为行为规格；跨世只可通过用户确认的同一角色身份链接授权，不能按名字合并。
6. **消息树**：ChungusHub 只作为 message DAG 行为规格；Noveler 提供 MIT branch tree 的辅助对照。Message DAG 与世界线 Branch 分层。
7. **连续性校验 / 原文证据**：Quillgon / Lorekeeper 作为后续候选；优先先建苏予剧情测试样本，避免引入两个重复的自动审核服务。

**本轮没有复制或改编新候选代码，也没有安装任何第三方桌面或移动应用。** 用户端实机测试暂缓；我们继续完成源码、许可、架构和自动化测试审查。

---

## 2026-12-26 第六轮源码对照：事件级知情与撤销边界（Gamentic / Chronicler / LettuceAI / Dunoon Daemon）

本轮在此前 Kallamo / Bragi / Serene / Kataki / Pyre 等审计基础上，进一步审阅 Gamentic、Chronicler + YantrikDB、Dunoon Daemon、LettuceAI 与 Vibe Tavern 的 README、LICENSE、关键源文件和测试。详细来源 / blob / 许可事实记录于：
- [已有实现与开源复用总矩阵](./memory-feature-reuse-matrix.md)
- [第三方许可证义务清单](./third-party-license-obligations.md)
- [记忆架构决策](./memory-architecture-decisions.md)

### 本轮优先级变化

1. **Gamentic（MIT）升为事件知情写入层的首要窄模块候选。** 它在每条 beat 写入时固定 witness / private recipient，并据此生成各角色独立的近期记忆和长期 recap；有晚到角色、私聊泄漏、导入 ID 映射、stale recap 等自动化测试。可参考其 witness stamp / per-person recap 的纯规则和测试，但不能照搬“同一地点所有人都是 witness”。SullyOS 必须进一步区分 participant、seen、heard、overheard、reported，并使用 stable person ID + Story / Generation / Branch + source refs。
2. **Bragi（MIT）仍是检索时确定性知识资格 gate 的首要候选。** Gamentic 在写入时回答“谁有资格记住”；Bragi 在检索时回答“当前 speaker 有资格看到什么”。两者是串联的两个阶段，不可只实现其中一个。Bragi 的聚合 allow target 必须按 speaker 投影，不能成为共享 prompt 块。
3. **SullyOS 原生 GroupChat Round-Robin 已经有逐角色独立上下文管线。** 不移植第二套多角色调度器；把 Epistemic gate / witness-aware retrieval 接到现有每名成员的 prepare / recall / prompt 路径。导演模式和 Story Theater 的共享叙述请求仍需单独定义“全知旁白”与角色发言/角色视角的边界。
4. **Chronicler（MIT）是有价值的 ACL 反例，而不是直接复用方案。** 它的测试证明“秘密在 A 的私聊，只有明确告诉 B 后才应给 B 新建 audience 记录”；但当前客户端是在 YantrikDB top-k 返回后才过滤 ACL，缺少 visible_to 的旧记录默认放行，session summary 无条件 global audience。应将“检索前 ACL”“缺失 audience fail closed”“分享创建新来源记录”列为验收，不引入 YantrikDB graph/vector 引擎。
5. **LettuceAI（AGPL）补足撤销依赖检查的测试规格。** 撤销 memory cycle 前检查后续依赖、用户手动编辑、任务运行状态；其 branch revision / operation ID 和 transaction 机制是行为对照，不复制代码。
6. **Dunoon Daemon（MIT）适合提供并发 / 原子写入原则，不需要搬文件存储。** SullyOS 已有 IndexedDB transactions 和现有锁；仅把 per-persona generation token、stale background task rejection 加入审查清单，不建立第二套 memory transaction framework。
7. **Vibe Tavern（AGPL，NOTICE 明示有 SillyTavern 改编代码）** 是后续完整产品 UX / 分支与移动体验对照；本轮没有深入它的记忆实现，不列为代码移植来源。

### 对 SullyOS 现状的进一步判断

- EventBox、StoryPersonGraph、StoryCanon、Story / Generation / Branch 已形成数据与范围基础，但尚无完整的 event-time witness ledger，也没有 holder-scoped Knowledge / Belief / Awareness 与 acquisition / disclosure 链。
- Story Theater 目前能为演员分别计算近史 / 向量 recall，但最终将各角色块 join 为一个叙述请求；这不等同每个角色独立发言人的权限隔离。对旁白可保留必要的全知叙述能力，但所有以具体角色为视角的对白 / 行动判断，必须使用该角色的 witness / knowledge projection，并在抽取或提交关系 / 事实更新前再次校验来源。
- saveCentralAndMirrors / storyTheaterMemoryRecipientIds 以 roster 为基础同步角色记忆，并非按本条消息的 witness / perception 授权。真实陪伴可有显式共同记忆规则；虚构剧场必须按逐条事件 audience 约束，不应将演员名单当成听见 / 看见证明。
- replaceStoryTheaterReply 已能在同一 IDB transaction 中替换中央回复和对应 mirrors，且在原消息内容变化时 abort；但 EventBox、Knowledge、关系、Canon 等 AI 派生数据尚未统一绑定 generation revision，尚不是完整的派生状态回滚事务。
- GroupChat Round-Robin 已有独立 per-member context / memory recall / privateLines 不进入编排器等路径；优先复用它的独立上下文生成形态，不重做 scheduler。仍要在当前代码和测试中补齐 epistemic projection 与 source evidence。

### 当前最适配的组合

| 层 | 方案 | 作用 |
|---|---|---|
| 数据契约与质量门 | Kallamo 的公开 contract / taxonomy 作为 clean-room 规格 | 统一事实、Knowledge、Belief、Awareness、Observation、Memory 与 durable/transient |
| 写入时知情证明 | Gamentic MIT 的 witness stamping + per-character recap 机制 | 事件写入时固定参与 / 目击 / 私密 audience，给每个人维护自己的记忆来源窗口 |
| 检索时权限 | Bragi MIT 的 deterministic boundary 作为最小适配候选；Kataki 作为行为基准 | 在 embedding / BM25 ranking 之前 fail closed，speaker-specific projection |
| 场景公开 / 私密 | Chronicler 的“新 disclosure 生成新 audience record”测试语义；不采用其现有 post-top-k ACL 实现 | 不扩大原记录 audience，保留披露源 / teller / recipient |
| 时间与跨世 | Kataki 的跨故事同一自我 link / story-time fading 行为规格 | 只通过用户确认的身份链接授权，不按姓名合并 |
| 摘要有效性 | Pyre pathHash + contentHash 双指纹行为规格 | reroll / variant / 原文编辑后正确 stale / orphan / restore |
| 撤销依赖 | LettuceAI cycle restore 的冲突检查行为规格 | 如果下游已依赖或用户改过内容，阻止静默回滚 |
| 并发与任务 | SullyOS IDB transaction + Dunoon 的 stale generation token 原则 | 同一 persona / branch 后台任务不覆盖较新数据 |
| 消息树与视图 | ChungusHub / Noveler / Luker 的树视图和 Lens 行为规格 | message DAG 与世界线 branch 分层，保留现有 panels/schema |

### 开工顺序（实机验收暂缓）

1. 先写一份 SullyOS Epistemic / Observation / Disclosure 数据契约，确认 stable person ID、source refs、acquisition、audience、状态与 Story / Generation / Branch。
2. 先做 Gamentic witness-stamp 的 TypeScript 最小实现与测试映射；不复制 Python / SQLite runtime。补充同地但未听见不算 witness、晚到不继承、私聊 audience、混合 public/private echo、ID remap 和 legacy unknown 测试。
3. 再适配 Bragi 确定性检索前 gate；接入当前 BM25 / vector candidate filter，并按当前 speaker 分别投影；缺失 ACL 默认 fail closed。对跨 Generation 私人记忆，另须验证用户确认的 `same_person` / `reincarnation_of` identity link 和每条记录的 audience；`shared_story` 不得绕过身份 gate。对于祖先 Branch 来源，先用现有 `findVerifiedStoryCommonPrefix` 计算稳定 `originKeys`，将其接入 source-aware selector，再执行 speaker Knowledge / Disclosure gate；禁止只按 ancestor branchId 做全量放行。
4. 在 Story Theater 区分全知旁白和角色 POV；补 per-character Knowledge / Belief / Witness gating，不把 actors roster 或共享世界书视为 knowledge proof。
5. 将 central message / mirror / EventBox / PersonGraph / Canon 等派生记录与不可变 generation revision 关联；沿用现有 IDB transaction 做 promote / supersede / rollback，保护用户编辑与后续生成。
6. 将 Pyre / Lettuce 的双指纹、orphan summary、依赖检查、operation idempotency 转为测试规格，映射到 SullyOS 原生 revision / source graph。
7. 若确认需要专用 Epistemic IndexedDB store，先完成 v82→v83 migration、FullBackupData / 分页导出 / importFullData / Story & Branch 删除级联 / UserSpace 隔离的整体设计与自动化测试；不能只交付本地 CRUD。
8. 先完成上述自动化测试、代码审查和 CI；用户端桌面 / 浏览器 / Android 实机验收继续暂停，等功能候选全部通过代码审核后集中进行。

**本轮没有移植第三方代码，也没有安装 / 实测任何桌面应用。** Gamentic / Bragi 是新的 MIT 窄模块候选；当前先审接口、依赖与 native overlap，只有确认有复用收益才开始实际复制 / 适配。

---

## 交接必读：成熟项目生态优先搜索，禁止过早自研

> **这是后续每个开发窗口都必须遵守的工作规则，不是一次性的复盘备注。** 本轮已经暴露出：此前搜索过度集中在独立插件、单项工具和熟悉的项目，未先系统检索成熟的完整客户端 / Fork / 长剧情记忆产品，导致 Luker 这类更完整的实现进入视野太晚。问题在搜索方法，不在用户需求不清楚。

### 本次失误与纠正

- 过去的搜索容易从“需要一个图谱 / 时间线 / 检索模块”直接跳到“找一个插件或写一个函数”，没有先问“是否已经有人把这些能力整合成一套成熟客户端或完整工作台”。
- 搜索范围过窄：没有把 SillyTavern 衍生客户端 / Fork、长篇角色扮演记忆产品、剧情世界管理器、记忆图谱工作台、时间线与分支版本系统放在同一轮候选发现中比较。
- 过早开始自研：在确认生态里没有可复用实现之前，就开始自己搭功能或 UI，增加重复劳动、维护面和 Bug 风险。
- 许可证判断顺序不当：此前把 SullyOS 本体二改授权误当成可覆盖第三方 Copyleft 代码的授权。应继续研究 GPL / AGPL 产品，但 SullyOS 的 Source-Available License 不会替代第三方许可证；直接复制 / 改编前必须确认组合分发兼容性。不能合规直接移植时，保留行为规格与测试基准，独立实现而不复制代码表达。
- 用户提供某个项目或一组线索时，不得只逐个点评用户提供的名单；应把线索当作入口，继续搜索同类产品、相邻 Fork、上下游依赖和更成熟替代项，避免再次漏掉整个类别。

### 每个功能开始编码前的强制搜索流程

1. **先从用户目标定义功能类别**：明确要解决的实际工作流，而不是先假定要写某个组件。例如“长剧情记忆整理工作台”包含图谱、时间线、数据表、schema 编辑、审阅、撤销与来源追踪，不只是“图谱插件”。
2. **先搜完整产品，再搜独立零件**：优先检索成熟客户端 / Fork / 完整扩展套件；然后检索独立插件、库、算法和 UI 组件。检索范围至少覆盖 GitHub、相关项目组织、SillyTavern 生态、相邻 AI 角色扮演 / 长期记忆项目；中英文关键词与同义词都要考虑。不能只搜熟悉的项目名，也不能只按“plugin”一个词找。
3. **主动发现而不是等用户喂名单**：针对每个需求，建立候选项目清单；从候选项目的 README、topics、依赖、Fork / Star 关联项目、release 和引用链接扩展搜索。搜索记录应写明检索类别、候选项目和未覆盖范围；不能声称“全网都没有”。
4. **验证真实实现，不凭宣传文案判断**：检查上游实际分支 / HEAD / release、实现源码、测试、运行时依赖、数据存储与 API；区分“已实现”“实验 / beta”“只有设计文档”“只有概念 / demo”。README 提到的功能必须在代码和测试中找到对应依据。
5. **与 SullyOS 做逐项重合矩阵**：对照原生组件、数据 schema、UI、服务、索引、测试和生命周期；记录“原生已有 / 可直接复用 / 可部分移植 / 需要适配 / 真实缺口”。不得为了引入第三方代码而重造已有的 Embedding、BM25、IndexedDB、Cytoscape、Dagre、Story / Generation / Branch 隔离或原生编辑器。
6. **核验完整依赖和许可链**：记录项目许可证、实际 LICENSE 文件、版权 / NOTICE、上游 commit、移植文件、修改范围及适用义务；继续检查被移植代码依赖的第三方库和资源。许可证元数据与 README badge 不一致时必须核对原文件；授权范围不明的组件先隔离，不得推断授权覆盖依赖。
7. **形成可审查的采用决定后才动代码**：每个候选明确归为：
   - `direct-port`：依赖、数据模型和生命周期兼容，直接移植并保留来源。
   - `core-port`：只移植纯函数 / 核心模型 / 核心算法，接入 SullyOS 原生接口。
   - `adapt-pattern`：实现本身不可搬，但某个具体机制值得适配；要指出源代码或设计依据。
   - `reference-only`：只作对比，不进入 SullyOS runtime。
   - `reject`：说明具体不适配、质量、许可或安全原因，不能只写“技术栈不同”。
8. **只有确认真实缺口后才自研**：动手前写明为什么现成产品 / 插件不能满足目标、已比较过哪些候选，以及新代码如何避免重复造轮子。若某个成熟产品覆盖大部分工作流，应优先考虑复用 / 改造其可隔离部分，而不是为了保持“纯原生”重新实现整套功能。
9. **移植后验证真实适配**：保留上游来源和许可证，先在隔离目录适配；补单元 / 回归测试，验证浏览器构建、运行时依赖、数据往返和 Story / Generation / Branch 硬范围；检查是否产生第二套平行 UI / 数据库 / 向量引擎。通过 CI 后仍要明确记录尚未进行的浏览器 / Android 实机验收。

### 交接和开工时必须明确交代

- 已搜索过哪些产品类别、候选项目和上游仓库；不能只列最终选中的项目。
- 每个重点候选的准确仓库 URL、分支、审计 SHA / release、许可证和源码 / 测试文件。
- SullyOS 已有功能与候选实现的重合 / 缺口矩阵。
- 哪些代码已经直接移植、部分移植、仅参考或明确不采用；未移植的审计结果不能写成已实现。
- 下一步先审计哪一类项目、哪几个源文件、准备替换或复用 SullyOS 的哪些现有模块，以及要跑哪些测试。
- 若没有足够证据证明已经覆盖整个生态，必须明确搜索边界和剩余待查方向；不得把“这次找到 Luker”误写成“已经找全所有成熟方案”。

### 对当前 SullyOS 工作的直接约束

- Luker 是目前已识别的第一优先级移植审计对象，但不是搜索终点。后续仍需主动检查其他成熟 SillyTavern Fork / 完整工作台，以及长剧情产品中更适配的现有实现。
- 下一步先完成 Luker 与 SullyOS 原生 StoryPersonGraphPanel / MemoryEventGraphPanel / StoryTimelinePanel / StoryCanonPanel 的功能映射；再审计 graph-ops、Lens model、schema-model、edit-model 的依赖、测试和适配性。不可在映射完成前再造平行图谱 / 时间线 / 编辑器。
- 统一工作台或视图层，不代表合并底层数据生命周期：EventBox、StoryPersonGraph、Story Canon 仍保留各自 schema、审核状态、来源和生命周期。
- 第三方的聊天楼层号、message floor、人物卡、WorldInfo、prompt hook 不得直接替代 SullyOS 的 Story / Generation / Branch、故事内部时间或人物知情范围。
- 用户要求减少自研、优先复用；因此“能不能复用成熟代码”是每个模块的第一项审查，而不是开发完成后的补充优化。

---

## 2026-12-26 成熟项目再评估：优先审计 Luker，停止重复造同类工具

本轮根据用户提供的项目线索，对真实 GitHub 源码、上游提交、文档、测试与许可证进行二次审计。结论不是把 SullyOS 改成 SillyTavern，也不是把整套 Luker 复制进来；而是暂停新增相似 UI / 图谱 / 编辑工具，优先评估其可隔离内核和 Lens。

### 核心项目

#### Luker — 第一优先级，做纯模块移植审计

- 仓库：[funnycups/Luker](https://github.com/funnycups/Luker)
- 审计分支：`release`
- 审计时最新 HEAD：`cae26917d04c0ed053c02046579af0683fd68cb5`
- 本轮审计时有新提交：2026-12-26；仓库仍在维护。
- 许可证：AGPL-3.0。SullyOS 本体二改授权不等同于上游作者另行授权；在当前项目许可兼容性未解决前只做源码审计与规格参考，不直接复制代码。
- 重点文档：
  - `docs/zh-CN/features/memory-graph.md`
  - `docs/zh-CN/features/workbench.md`
  - `docs/zh-CN/features/state-system.md`
  - `docs/development/extension-api/memory-graph.md`
- 重点代码：
  - `public/scripts/extensions/memory-graph/primitives.js`
  - `public/scripts/extensions/memory-graph/graph-ops.js`
  - `public/scripts/extensions/memory-graph/persistence.js`
  - `public/scripts/extensions/memory-graph/retriever.js`
  - `public/scripts/extensions/memory-graph/vector-index-core.js`
  - `public/scripts/extensions/memory-graph/import-export.js`
  - `public/scripts/extensions/memory-graph/lens/model.js`
  - `public/scripts/extensions/memory-graph/lens/views/graph-view.js`
  - `public/scripts/extensions/memory-graph/lens/views/table-view.js`
  - `public/scripts/extensions/memory-graph/lens/views/timeline-view.js`
  - `public/scripts/extensions/memory-graph/lens/edit/edit-model.js`
  - `public/scripts/extensions/memory-graph/lens/schema/schema-model.js`

**可直接或部分移植的候选：**
- 图操作纯函数：边增删、节点删除、父子结构修复、回滚快照克隆、层级环检测、时间序排序。
- Lens 纯数据模型：节点归一化、类型展示、过滤、摘要解析、章节时间线构建、检索结果排序。
- Schema Editor 草稿模型：类型 / 字段草稿转化、字段保留、差异预览。
- Graph / Table / Timeline 视图的布局、交互和编辑器 UI；优先适配 SullyOS 已有 React / Cytoscape / Dagre 环境，不重复引入图库。
- 导入导出纯 shape 转换、撤销 / 差异审阅 UI 的思路与可移植实现。
- Memory Graph 的 per-type bucket、检索候选限制、完整节点召回、摘要压缩层级设计。

**不应整块移植的部分：**
- `persistence.js` 深度依赖 Luker 的 `FloorState`，以 SillyTavern 聊天数组中的 assistant 序号 `seqTo`、floor index、swipeId 和 chat-state commit log 回滚。
- `main.js` 依赖 Luker 的 `Luker.getContext()`、扩展设置、插件提示词通道、WorkBench API、WorldInfo、tool-call orchestration。
- 向量 IO shell 依赖它自己的 EmbeddingService 和 `/api/vector/*` collection。
- 这些层需接 SullyOS 的 Story Theater、IndexedDB、Story / Generation / Branch 三重范围和用户现有原文来源系统；不能把 SillyTavern 的楼层序号当作 SullyOS 故事时间 / 分支 ID。

**重要映射原则：**
- Luker 的 event / character_sheet / location_state / thread / rule_constraint 不等于 SullyOS 的 EventBox / StoryPersonGraph / StoryCanon。
- 应先建立类型映射矩阵，再考虑统一 Lens。
- 正式设定、人物知识权限、经历事件记忆继续分离；不能因图谱统一显示就合并生命周期。
- 现实消息序号只作为来源锚点，不可替代 Story Time。
- 不要自动开启全量记忆注入；先检索基准、角色知情过滤与 token 预算。

#### Grimoire — World / Campaign / Scene 与 Chronicle（产品能力已实现；三方设定同步仍是设计）

- 仓库：[maoweiming/grimoire](https://github.com/maoweiming/grimoire)
- 上游 main SHA：`251b5a14de88ac1a12360d4ad4bdb3b69ef64757`。
- **本次纠正旧审计：** README 中 World、Campaign、Scene、Campaign Chronicle、角色档案 / 状态 / 关系与场景吸收已有实际实现，不能再把 Grimoire 整体说成“只是一份尚未实现的 spec”。
- 实审文件：`backend/src/grimoire/store/chronicle.py` blob `c2acb4d25e24fbd680fec65b32e81c0d164fb1d5`；`relationships.py` blob `d0b943bf9068b54eae98bc4fb4b70cb41d2334e3`；`scenes.py` blob `47e639a62df2f8a9e0a5e48c5596cf0a51e88360`；`scene_refs.py` blob `621c0db50ff7eaac1dc4be3a53ec250e923b0910`；并有 `test_chronicle_store.py`、`test_ingest_scene.py`、`test_relationships_store.py`、`test_scene_store.py` 等对应测试。
- `chronicle.py` 按 Campaign 保存 append-only fact record 和 dated timeline；`scenes.py` 管理独立 Scene transcript、location/time history、吸收摘要；`relationships.py` 将 directed feelings 与 symmetric bonds 分开存储。
- 但此前查到的 World → Campaign copy-on-create + `world/base/mine` 三方 hash / accept-reject 机制所在 spec 仍标注 Design — not yet implemented。不能把这部分设计稿说成已经实装。
- 根目录未发现 LICENSE 文件。当前只作数据组织 / 领域模型参考，不复制代码，直到具体授权覆盖得到确认。
- 对 SullyOS 的价值：Campaign 级 Chronicle、Scene 摘要吸收、定向感情与对称关系模型；但其 Python / Markdown 文件存储与 SullyOS IndexedDB / Story-Generation-Branch 生命周期不同。

#### MemForks — 版本化记忆分支模型

- 仓库：[Ghost-xDD/memforks](https://github.com/Ghost-xDD/memforks)
- 上游 main 审计 SHA：`314b207b05e52e7a299393be70991da73b690739`
- README 明确描述 immutable commit DAG、branch refs、fork、merge resolver、分支写权限。
- 实用启发：主线和假设 / IF 分支可以产生独立记忆提交；合并时显式对比、拒绝或合并，失败分支也能保留。
- 它主要面向 AI agent memory SDK、研究工具和链式 / 链上治理，含 TS packages、CLI、LangGraph、Move / 加密存储等，不适合整套变成 SullyOS runtime。
- README 声称 Apache-2.0 badge，但 GitHub 元数据显示 license 为 Other / NOASSERTION；需要进一步核对根 LICENSE 实际文本后才能决定移植代码。当前只记录为架构参考，不把它写成已移植。
- 对 SullyOS 最值得借鉴的是轻量 commit DAG / branch snapshot / merge preview，不是链上 attestation。

#### Saga — Lore / Timeline / Knowledge Gate

- 仓库：[MentallyQuill/Saga](https://github.com/MentallyQuill/Saga)
- 上游 main 审计 SHA：`d6ae15b8958ac0c256cf5c2200058fed846617cf`
- 许可证：MIT。
- 版本：`0.5.0-beta.2`，仍属于 beta，不是稳定成熟底座。
- 重点价值：Loredeck/Lorecard 数据模型、Context-aware retrieval、时间线、角色知情范围、隐藏信息和当前时间适用性、审阅队列、分级召回和 prompt audit。
- 这是数据模型和知识门控的参考来源。它深度绑定 SillyTavern 的扩展提示词注入 API、文件 API 与自身状态管理；不整套搬。
- 用户长期坚持的“事实是否成立”和“角色是否知道”必须分离；Saga 的 knowledge gate schema 可继续作为人物知情数据模型的对照对象。

#### Timeline Memory

- 仓库：[unkarelian/timeline-memory](https://github.com/unkarelian/timeline-memory)
- 上游 master 审计 SHA：`2d7193cb82ecc22ee67c8ef57334c7b962a87f9e`
- 许可证：AGPL-3.0。
- 已有章节摘要、章节时间线、Arc Analyzer、Timeline Fill、Agentic Timeline Fill 和 Lore Management。
- 但它的核心是线性 chapter marker + SillyTavern floor range + 注入宏；不能直接解决多世 / 多分支硬隔离和独立故事时间。
- 可参考章节查询 / 检索交互，避免重新实现线性摘要面板；不替代 SullyOS 的分支树和双时间。

#### Living Storybook

- 仓库：[seehiong/living-storybook](https://github.com/seehiong/living-storybook)
- 上游 main 审计 SHA：`9787695f4e0e7ce1b2dcbcc4a1feb91c5bd882ca`
- 许可证：MIT。
- 当前公开历史仅有 2 个主要提交，不能按成熟产品处理。
- 可研究修改过去生成平行世界的因果关系图，但不要把原型工程用作核心 runtime。

### 本轮策略调整

1. 暂停从零开发新的图谱 / 时间线 / 数据表 / 节点编辑器。
2. 先建立 Luker → SullyOS 功能映射矩阵，拆分纯内核与 SillyTavern 适配层。
3. 优先审计并尝试在隔离的新目录里移植 Luker 的纯 graph-ops + Lens model/schema-model；先做最小纯模块，不立即接入持久化或 Prompt。
4. 先对现有 StoryPersonGraphPanel / MemoryEventGraphPanel / StoryTimelinePanel 做功能差距比较，明确可替换的 UI 子面板，避免两套并行。
5. 评估把现有几种记忆结构用一个通用 Lens 渲染，但底层仍保留 Event / Person / Canon 不同 schema 与生命周期。
6. Grimoire 的 per-object three-way hash / accept / reject 机制优先进入世界线设定继承设计；必须支持分支独立、来源追踪、冲突预览、逐条接受 / 保留。
7. MemForks 作为后续轻量 merge / branch snapshot 的算法参考，不引入链上系统。
8. Saga 的 knowledge gate / temporal lore 模型用于完善人物知情范围；不得以 Lore 的存在推断角色都知道。
9. 不将第三方项目的 SillyTavern message floor、角色卡、WorldInfo binding、prompt hook 视为 SullyOS 可直接适配的身份或时间字段。
10. 本轮以上仅完成源码审计和策略文档，不表示已移植 Luker 的完整 Memory Graph。后续必须用测试和 CI 证明实际移植。


## 1.0.1 故事身份、来源追溯与三重时间体系
- [x] 消息保存现实记录时间戳（不可变）。
- [x] 剧情消息可保存剧情时间标签与分支时间锚点。
- [x] 记忆来源引用保存现实记录时间和明确的剧情时间标签；无明确标签时不从现实时间偏移推算剧情日期。
- [x] 记忆整理器可切换现实时间/剧情时间两种浏览视图。
- [x] 剧情时间轴按故事、世代、分支和原文剧情日期分组；不把不同分支的同名日期合并。
- [x] 点击某个剧情日期，打开该日专属小时间轴，显示记忆内容、现实记录时间、楼层和原文入口；人物/地点结构化筛选仍待补。
- [x] 同一剧情日按剧情标签归组、按分支原文楼层顺序展示；允许剧情时间跳跃、倒叙和停滞，不建立固定流速换算。
- [x] 无剧情时间的来源显示“未注明”，不会拿现实记录时间伪装剧情日期。
- [ ] 修正剧情日期时保留原始记录时间、修改人和置信度。

## 1.0.2 世界线索引、分类标签与造梦罗盘
- [x] 世界主要分类由用户维护：支持自定义新增、重命名、删除和重新归类；分类只有稳定 ID 与显示名称，不绑定世界内部行为类型（代码已提交，待最新 CI 与实机验收）。
- [x] 删除分类只解除分类归属，不删除世界、分支、剧情楼层或记忆；包括旧版通过 world.kind 隐式映射分类的记录，也会安全转入“未分类”。
- [x] 世界内部行为类型 world.kind 与用户主要分类 categoryId 分离；修改分类不会改变罗盘、自然梦境等行为规则。
- [x] 世界标签与分类分离：故事家族维护标签定义，世界通过 tagIds 关联多个标签；支持新增、重命名、删除、重新分配、搜索和筛选（代码已提交，待最新 CI 与实机验收）。
- [x] 删除标签只解除标签关联，不删除世界、分支、剧情楼层或记忆；编辑造梦罗盘配置时保留已有 categoryId 和 tagIds。
- [x] 区分造梦罗盘世界、自然梦境/梦魇、临时角色扮演、假设体验、其他分支。
- [x] 自定义触发关键词；命中后先弹出确认，不把普通提及误判为进入。
- [x] 分支世界索引、搜索、旧分支补分类。
- [x] 罗盘向导：创建者、世界观作者、身份作者、记忆规则、外貌/性格/性别、可修改范围、结束权、退出携带规则。
- [x] 用户填写、角色生成、共同创作三种方式。
- [x] 分支独立状态标签；允许用户编辑与 AI 按剧情提出更新。
- [x] 返回主线前先审核可携带内容，未确认不得写回主线。
- [ ] 完成完整运行链路、用户字段锁定和逐参与者知情范围测试。

## 1.0.3 剧情关键词搜索
- [x] 搜索当前故事家族的主线/分支原文、事件盒摘要和校对事件。
- [x] 展示分支、楼层和现实记录时间，并能跳回原文。
- [ ] 增加分页/索引，避免长剧情一次性加载全部消息。
- [ ] 提供当前分支、整个家族、全部世界三种搜索范围。
- [ ] 记忆宫殿记忆详情反向跳回来源楼层。
- [ ] 覆盖分支删除、压缩摘要、继承楼层、来源缺失等测试。

## 1.0.4 记忆宫殿、自动归档与范围隔离
- [x] 新剧情可保存用户确认的 Story/Continuity（故事连续性）ID；旧剧情未确认时仍保持未分类。
- [x] 新剧情可由用户设置 Generation/Era ID（例如 first-life / 第一世、second-life / 第二世）；不是普通 tags。
- [ ] 记忆整理阶段自动识别世代，并归一到现有规范 Generation ID / 名称；不要求用户逐条自由填写世代名称。
- [ ] 自动识别必须给出剧情来源证据与置信度；证据不足或冲突时保持「世代待确认 / 未分配」，不得使用 Recorded Time 推断世代。
- [ ] 世代别称统一映射到同一稳定 Generation ID；用户纠正与确认的世代保留审计记录且不可被 AI 覆写。
- [x] 分支 ID、父子关系已有基础结构；复制分支时记忆与事件盒的作用分支 ID 会重映射。
- [ ] 形成 Character → Story → Generation → Branch → Event → Memory → Source Floor 层级。
- [x] 新版已确认的 Story + Generation + Branch 范围在事件盒和记忆召回中硬隔离；旧节点与未分类内容不会自动混入。自然梦境/IF 等仍需先归类到独立分支。
- [ ] 跨世代前世关系用显式关系链接表达，不把两世压成连续事件。
- [ ] 不确定的旧记忆先进入“待确认”，不让 AI 擅自分类。
- [x] 自动事件盒绑定、摘要压缩、合盒与混合召回加入故事/世代/分支范围过滤。
- [ ] 区分“事件发生”与“角色是否知情/记得”。
- [ ] 区分原文事实、用户确认、AI 推断、待核信息和用户纠错。
- [ ] 用户锁定的事实、世代和标签不能被 AI 自动覆写。
- [ ] 在 Memory Organizer 中增加独立「记忆整理规范」Prompt 区，预置此前苏予记忆整理时确认的规则模板，并允许用户编辑、自定义、保存和恢复默认。
- [ ] 预置规则提炼通用整理方法；具体角色 / 故事事实放入对应 Story 专属规则，不把苏予剧情事实硬编码为全局通用规则。
- [ ] 记忆整理提取、归档、事件盒整理 / 拆分和校对必须实际注入有效整理 Prompt，并提供最终 Prompt 预览。
- [ ] 整理规范只进入 Memory Organizer 任务，不污染普通角色聊天 / Story Theater；自定义 Prompt 不能解除代码层的来源、时间、世代、分支与用户确认硬约束。
- [ ] 支持拆分混合事件盒、解除错误绑定、合并同一事件、撤销和审计。
- [x] 角色可在整理器设置当前召回范围；检索在向量/BM25/实体/关联扩散/rerank/兜底/关联扩散之前按 scope 硬过滤。
- [x] 真实陪伴镜像消息继承用户确认的世代范围；混合提取缓冲区按连续世代边界分组，不将不同世代压成同一批记忆。
- [x] 剧情剧场的角色召回使用当前剧情世代，并仅可读取明确列出的祖先分支；兄弟分支不可见。
- [ ] 祖先分支召回必须命中 fork 时由 `findVerifiedStoryCommonPrefix` 验证并保存的 `forkOriginKeys`；每条来源缺失、legacy 或超出实际继承前缀时拒绝；`shared_story` 不绕过祖先前缀边界（代码与回归用例已提交，最新 HEAD CI 待验证）。
- [ ] 旧节点缺少来源时明确标记“来源缺失/未验证”，不伪造楼层引用。

## 1.0.5 人物关系网实现状态

### 已实现的数据基础
- 新增独立 `StoryPersonGraph`，挂在故事家族根剧情记录的 `personGraph` 字段；继续使用原生 Story Theater / IndexedDB 持久化，没有新增独立数据库或 IndexedDB store。
- 人物节点 `StoryPersonRecord` 包括稳定 ID、姓名、别名、身份说明、人物状态、Story / Generation / Branch 范围、首次出现引用、来源引用和审核状态。
- 人物关系 `StoryPersonRelationship` 包括起止人物 ID、关系类型、方向、状态、故事时间起止、来源引用、审核状态和 supersedes 关系版本引用。
- 跨世代人物映射 `StoryPersonIdentityLink` 区分 same person / reincarnation / parallel version / same name only；推断映射不作为已确认身份。
- 规范化时拒绝无稳定 ID、缺失 Story / Branch 范围、无效原文楼层 ID、重复关系 ID、跨世代关系边等记录；不猜测或补造来源。
- 可见范围限制为当前分支和调用者明确给出的祖先；不自动包含兄弟分支；Generation 必须精确匹配，包括“未设置世代”只与“未设置世代”匹配。
- 提供 prompt-safe selectors：只有用户确认或来源核实的人物、且其关系两端人物都已确认时，才可以作为正式人物关系供 prompt 使用。AI 推断和待审核记录不注入正式事实。
- 已提供 Cytoscape 节点 / 边构建函数，并复用原有事件图的 Cytoscape + Dagre vendor 加载器。

### 已实现的第一版 UI
- Story Theater 剧情列表新增独立“人物关系网”入口。
- 按主线 / 分支切换查看。
- 搜索人物姓名、别名、身份说明。
- 手动新增人物档案。
- 手动新增人物关系：亲属、朋友、恋人、夫妻、师徒、上下级、盟友、敌对、自定义关系等。
- 支持有向 / 双向关系、故事时间起止。
- 可查看人物和关系详情。
- 可标记人物或关系为用户确认 / 已否定。
- 可结束关系并保留历史记录，不直接删除。
- 保存前重新读取根剧情最新记录，避免覆盖并发修改的其他故事字段。

### 明确尚未完成
- 人物关系网完整历史时间轴与关系版本 diff。
- 逐条选择原文来源楼层、点击证据跳回原文。
- AI 人物 / 关系候选提取与待审核 inbox；AI 推断不得自动转为用户确认。
- 人物合并 / 拆分、同名冲突处理和跨世代身份映射审核 UI。
- 人物知情范围（亲历 / 目击 / 听说 / 怀疑 / 误解 / 不知道 / 忘记 / 恢复）及 prompt 过滤联动。
- 与事件关系图双向跳转。
- 浏览器完整交互和 Android 实机验收。

### 提交与 CI
- 数据模型：`a6cb3ba`。
- 来源范围与唯一性约束：`ad8226a`、`c6cb2e1`。
- 类型修复：`788068b`。
- prompt-safe 查询、Cytoscape loader 复用：`bd0400c`。
- 第一版 UI：`edc8845`。
- Story Theater 入口和根剧情保存：`1a5a57b`。
- 最新功能 CI：[Run 51916089067](https://github.com/YSND1/SullyOS/actions/runs/51916089067) 全部通过；自动打标签：[Run 51916089062](https://github.com/YSND1/SullyOS/actions/runs/51916089062) 通过。
- 最近一次功能代码 HEAD：`1a5a57b5373a950a0fb56264c63a250448d2e980`；后续文档提交以 PR #1 实际 HEAD 为准。



## 1.0.5.1 事件关系图与人物关系网的职责边界

- Event Graph 管理“事件和事件之间”的因果、先后、延续、平行、补充等关系。
- Person Graph 管理“人物和人物之间”的亲属、朋友、恋人、夫妻、师徒、上下级、敌对等关系。
- MemoryLink 的 `person` 类型仅表示记忆节点提到同一人物，不可冒充人物关系边。
- 人物关系网第一版已通过 Story Theater 独立入口展示和手动维护；数据类型、范围过滤和 UI 细节见上方 1.0.5。
- AI 候选提取、原文证据跳转、人物合并 / 拆分、关系历史与知情范围联动尚未完成。

## 1.0.6 并发写入、事务与数据安全
- [x] 后台记忆整理采用 guarded commit；写回前重新核对节点，避免把用户删除或修改过的旧快照写回来。
- [x] EventBox 成员移动、批量解绑、关系编辑和撤销使用 IndexedDB 事务，并检查角色 / 故事范围及操作后的数据快照。
- [x] 记录摘要覆盖成员 ID，避免已进入摘要的事实被重复移动或重复归档。
- [x] 远程向量同步按记忆 ID 串行写入；轮到任务时重新读取最新本地节点和向量，避免旧上传覆盖新修改或与删除 / PATCH 任意交错。
- [ ] 把备份快照、操作审计和回滚能力覆盖到所有破坏性整理 / 迁移操作。
- [ ] 完成并发冲突、页面中断、弱网重试和浏览器 / Android 数据一致性验收。

## 1.0.7 上游安全更新与第三方组件复用
- [x] GitHub Actions 每 12 小时检查上游 commit，并支持手动触发。首次执行须在该工作流合入 master 后验证。
- [x] 已记录上游基线 commit SHA，自动同步后更新基线。
- [x] 使用共同基线做三方比较；同文件改动和核心路径冲突自动停下。
- [x] 仅无重叠且未触及核心路径的低风险更新自动合并；依赖文件和核心文件进入人工审核。
- [x] 低风险更新合并后必须通过 typecheck、测试和 build 才会推送；其他情况停下。
- [x] 公共类型、提示词相关路径、MemoryNode/记忆宫殿、消息元数据、数据库、备份格式、Story Theater、依赖和 GitHub Actions 都作为高风险路径，命中即停止自动应用。
- [x] 更新只改程序源码，不上传或改动 IndexedDB 用户数据；已加入同一工作流部署构建产物。数据备份/回滚点还需补强。
- [ ] 增加应用内设置：自动检查开关、低风险自动合并开关、仅提醒模式和手动检查按钮。当前由 GitHub Actions 工作流控制。
- [x] 同步脚本只 fetch/push 程序源码，不读取或上传 IndexedDB 中的聊天、记忆、向量和 API Key。

### 1.0.7.1 第三方项目复用与许可证
- [x] 已登记可选 MIT 项目与移植要求；实际复制代码时仍须按文件补充版权与 LICENSE/NOTICE。
- [x] 已明确 GPL/AGPL 项目暂不直接移植，保留独立许可审查。
- [x] 已登记 Another Universe 的定制许可、署名、开源、非商业和源码提供义务。
- [ ] 发布二改版前仍需用户确认官方 Discord 二改资格，并履行署名、非商业和自建后端要求。

#### 开源项目研究记录（2026-12-26；先借鉴设计，不默认移植代码）
- **VectFox / LoreBase**（AGPL-3.0，依赖 Qdrant）：已检查其 LoreBase 纯模块。场景候选表、选择结果解析、Top-K 和 token 预算可作为行为规格；当前不复制 AGPL 源码。Qdrant 与 SillyTavern WorldInfo 扫描 / Prompt 投递也不适合整套搬入。当前 Canon 的范围过滤、审核与完整记录召回已有实现；只有完成中文误召回基准和角色知情过滤后，才决定 SullyOS 原生候选选择 / 预算逻辑是否有真实缺口。
- **Anchor Memory**（当前检索未发现 LICENSE 文件）：确定性预筛选、有限候选 LLM 重排和 fail-closed 值得检查。SullyOS 二改授权不替代该项目作者的代码授权；没有 LICENSE 时只做公开行为研究，除非取得权利人许可，不复制代码。下一步可审查候选筛选 / 排序规格并与原生 BM25 / vector / entity recall 重合对照。尚未移植代码。
- **Nexus**（AGPL-3.0，README 与 LICENSE / 元数据曾存在表述冲突）：Story Scope、读写权限、Lore temporal status、review queue 和 write valve 值得研究。AGPL 代码不直接复制；只研究 Story Scope / 写入闸门 / 审核队列的行为规格，在 SullyOS 原生架构中独立实现，不整套引入服务端运行时。
- **Graphiti**（Apache-2.0）：Python 时态知识图谱框架，事实边记录 `valid_at` / `invalid_at` 与来源 episode，可借鉴“事实有效期 + 来源证据 + 历史变化”的数据治理方式；其图数据库驱动与服务端依赖不适合直接作为 SullyOS 浏览器端运行依赖。
- **SillyTavern MemoryBooks**（AGPL-3.0）：已检查分支 Lorebook 复制、谱系根、身份映射和回滚测试。当前 SullyOS 用 Story / Generation / Branch scope 管理同一档案，不需要复制一套分支 Lorebook 控制器；若后续增加分支设定快照复制，按其公开行为规格独立实现；当前不复制 AGPL-3.0 源码。
- **适配结论**：现阶段没有发现值得直接引入的整套运行时依赖。优先把成熟设计转化为 SullyOS 原生 TypeScript / IndexedDB 模块；将来若选定具体文件复用，必须再审具体文件版权头、依赖和许可证，并按要求补 LICENSE / NOTICE。



## 1.0.8 图片与多模态剧情楼层
- [x] 优先复用 SullyOS 原生图片选择器、processImageToBlob、putImageBlobDeduped、BlobRef、ChatImage 和原生 Message。
- [x] 图片二进制与图片识别分离；剧情与普通聊天同步复用 BlobRef，不重复复制图片内容。
- [x] 已有图片楼层进入剧情历史与生成请求的多模态映射基础。
- [ ] 完整验收单图 / 多图 / 图文同发、刷新后显示、失败重试、重新生成和弱网恢复。
- [ ] 接入支持视觉的主模型或独立 Vision API；不支持 Vision 的模型不得声称理解图片。
- [ ] 覆盖历史图片补充描述、Vision 失败提示和浏览器 / Android 端到端流程。

## 1.0.9 普通聊天与剧情模式双向消息同步
- [x] 普通聊天消息可由用户主动选择目标主线 / 分支并同步为剧情楼层。
- [x] 剧情楼层可由用户主动选择角色并同步到普通聊天。
- [x] 复用原生 Message、DB.saveMessageOnce、storyTheaterThreadId 和现有 IndexedDB 消息表；不建立平行消息数据库。
- [x] 同步记录保存来源线程 / 消息、目标线程、剧情 ID 和稳定 deliveryId；重复点击保持幂等。
- [x] 用户图片复用 BlobRef；同步只追加消息，不自动触发模型续写 / 回复，并防止同步循环。
- [ ] 完成语音、表情包和其他特殊消息类型的支持评估；未支持的类型不能伪装成已同步。
- [ ] 完成浏览器和 Android 实机端到端验收。

## 1.0.10 原生经历记忆召回与混合检索
- [x] 复用 SullyOS 原生 Embedding API、向量检索、BM25、实体锚点、EventBox 模糊索引、日期上下文、Pinned Facts、Anticipation、MemoryLink 一跳扩散和可选 Rerank。
- [x] 已有多路候选融合、去重、EventBox 折叠和自动向量化 / consolidation；七种 MemoryRoom 是记忆分类，不是七套数据库。
- [x] retrieveMemories / hybridSearch 等原生路径保留普通经历记忆的生命周期和召回职责。
- [ ] 按真实角色对话建立召回准确率、来源可解释性、冲突更正、旧记忆召回、速度和 token 成本基准。
- [x] 修复向量召回的范围过滤顺序：Story / Generation / Branch 硬过滤已前移到向量相似度评分和 Top-K 之前；有故事范围时使用预过滤的本地候选，避免只按 charId 截断的远程 RPC。兄弟分支高相似干扰、未分类 / archived / unembedded 排除专项测试已在前一完整 HEAD 通过；当前新 Canon 向量功能仍需最新 CI 再验证。
- [ ] 明确自动归档、consolidation 和异常恢复的触发条件；不把尚未验证的固定夜间七通道流程写成既有能力。
- [ ] 普通经历记忆与正式设定 Canon 保持独立检索通道，之后由 prompt 组装层按权限合并。

## 1.0.11 正式设定库与设定向量化（剧情模式结构化管理、手动向量索引和候选检索已写入分支；最新 CI 验证中）

用户明确要求 Story Canon 只放在 Story Theater / 剧情模式中。普通聊天和 Memory Palace 不增加设定库入口。

### 当前实现状态（以代码为准，CI 以最新 HEAD 为准）

- [x] StoryCanonRecord / StoryCanonArchive / StoryCanonRevision：稳定 ID、设定类别、正文、标签、Story / Generation / Branch 范围、可选 personIds / entityIds、审核状态、故事有效时间、版本快照、废止状态和来源字段。
- [x] Story Theater 故事列表内的正式设定库入口；按故事家族主线持久化，普通聊天和 Memory Palace 不出现 Canon 管理入口。
- [x] 手动创建、编辑、搜索、审核状态调整、废止 / 恢复、故事时间起止和版本历史浏览。
- [x] 故事级共享必须显式选择；世代级设定严格匹配 Generation；分支级设定默认仅本分支可见，后代继承必须显式开启；兄弟分支隔离。
- [x] 仅接受稳定人物 / 实体 ID 关联，不按显示姓名自动推断；人物 / 实体选择器尚未接入。
- [x] source_verified 没有可验证来源时降为 pending_review；只有用户确认或具备来源证据的原文核实记录才可进入正式候选集。
- [x] Canon 保存使用单笔 IndexedDB 事务；事务内重读最新故事主线并校验档案版本，冲突时拒绝写入，只更新 storyCanon 字段，不覆盖并发剧情编辑。
- [x] IndexedDB v82 新增 story_canon_vectors 独立 store，按 storyId / recordId 索引；不复用普通 MemoryVector，不进入 MemoryNode / EventBox 生命周期。
- [x] 手动索引单条已审核设定：复用现有 Embedding API；保留段落边界，按语义段落分块；每块记录 Canon ID、版本、块序号、内容指纹、模型和维度。
- [x] 重新索引同一记录时原子替换其旧块；写入前后重读权威故事档案，若另一页面在 Embedding 期间修改了设定则拒绝发布旧向量。
- [x] 语义搜索先归一化并读取持久化的故事主线，先按审核状态和 Story / Generation / Branch / 明确允许的祖先分支过滤，再计算向量相似度；返回完整 Canon 记录的候选，不返回孤立 chunk。
- [x] Story Theater 设定面板提供“建立 / 更新语义索引”和“语义检索”；候选相似度分数不是准确率，需人工打开完整设定核实，不自动注入角色回复。
- [x] 用户否定、退回待审核或废止设定时清理其向量；删除故事家族时同一事务删除该家族派生向量。
- [x] 完整备份导出 / 恢复加入 storyCanonVectors；旧备份有 Story Theater 数据但没有该字段时清理本机旧 Canon 向量，避免孤儿索引。
- [x] 已加入 Canon 结构化范围、审核、版本、向量分块、索引更新、stale Embedding 并发拒绝、向量清理、Story Theater 备份往返测试，并纳入 CI 工作流。

### 尚未实现（不得标记为已交付）

- [ ] Story Theater 原文楼层选择器、来源跳转和证据摘录。
- [ ] 从人物关系网 / 实体目录选择 personIds / entityIds 的 UI；没有稳定 ID 时保持未关联，不按姓名自动匹配。
- [ ] Keyword / exact-field / semantic hybrid retrieval 与 Rerank；当前是独立语义候选列表，尚未与 BM25 / 实体 / 日期信号融合。
- [ ] 为中文长剧情建立金标准检索集，比较关键词、向量和混合召回；测 Precision / Recall、误召回率、漏召回率、不同模型阈值和 token 成本。rp-engine 的小规模合成基准显示不同模型可能没有稳定阈值，因此不能将固定余弦分数当成事实正确率。
- [ ] 按当前回复需要、人物知情范围和 token 预算选择 Canon 条目；当前最多显示候选，不自动组装生成上下文。
- [ ] 将已审核 Canon 接入 Story Theater 角色 Prompt；当前候选仅供查看和人工核实，Prompt 自动注入尚未接入。
- [ ] AI 自动抽取候选、原文证据绑定、审核收件箱与撤销工作流。
- [ ] 与人物关系、事件关系图、角色知情范围、秘密可见性以及遗忘 / 恢复联动。
- [ ] Embedding 模型更换时的批量重建、进度与失败恢复；当前用户可逐条重建，过期模型向量会被搜索过滤。
- [ ] 进一步验证 v81 → v82 数据库升级、旧备份恢复、异常中断回滚和大规模向量备份性能。

### 开源项目研究结论

- Anchor Memory：确定性预筛、有界候选重排和 fail-closed。
- VectFox LoreBase：按场景选择 Lore 条目并控制注入预算。
- Serene Pub：World Lore 与 Character Lore 分离，按角色知情范围过滤。
- Nexus：显式 Story Scope 与读写权限。
- Graphiti：事实有效时间和来源 episode。
- Mem0：语义、BM25 和实体信号融合。
- rp-engine：小规模合成 Lore 检索试验中，Embedding 未形成对所有模型都可靠的相似度阈值；不应把候选分数当成正确率。
- SillyTavern Character Memory：主题标签和短而聚焦的文本块有助于检索，但其独立扩展没有可核实 LICENSE。
- 上游源码审查、授权记录、移植决定与许可证义务见 docs/third-party-license-obligations.md。本阶段暂未复制 VectFox / Anchor Memory / Nexus 代码；AGPL 与未明确许可的仓库当前只作行为规格参考，MIT / 兼容许可证模块可在保留通知后评估移植。

## 1.0.12 人物知情范围、秘密与角色视角隔离
- [ ] 为人物建立与事件 / Canon 关联的知情记录，明确区分亲历、目击、听说、被告知、怀疑、误解、只知道一部分、不知道、忘记、恢复记忆和被隐瞒。
- [ ] 每条知情记录关联 Character / Story / Generation / Branch、人物 ID、来源楼层、故事时间及审核状态；没有证据时保持未知，不自动补全。
- [ ] Prompt 按当前扮演人物的实际知情范围过滤事件与正式设定；数据库存在某条事实不代表所有角色都知道。
- [ ] AI 提取的知情状态和秘密候选先进入待审核区；用户确认或原文证据核实后才能成为正式视角事实。
- [ ] 与人物关系网、Story Canon、事件图、记忆召回及分支切换联动；遗忘 / 恢复记忆保留历史，不删除原始事件。
- [ ] 覆盖兄弟分支、不同世代、平行人物、秘密泄露、错误告知和部分知情等测试。

## 1.0.13 导入、导出、备份与安全迁移
- [x] 记忆宫殿 JSON 节点 / 事件盒字段可带 Story / Generation / Branch / SourceRefs / 双时间，并已有字段往返测试；完整整机备份仍需回归验证。
- [ ] 恢复时校验来源 ID 是否对应正确分支和楼层；JSON 字段往返测试通过，但完整校验器未完成。
- [ ] 对旧数据进行非破坏性迁移；旧记忆默认未分类，不推断第一世/第二世。
- [ ] 先用苏予的记忆副本做验收，不改写唯一原档。
- [ ] 保留正文、原始 ID、时间、现有向量和用户确认的分组规则；需要重嵌入时明确提示。
- [ ] 提供 dry-run、差异预览、迁移备份与回滚。
- [ ] 在现有「合并导入」之外增加用户主动选择的「覆盖导入」模式；默认仍为合并，不改变现有追加语义。
- [ ] 覆盖导入支持整个目标角色或指定 Story / Generation / Branch 范围；局部覆盖只替换完全匹配的范围，保留范围外、未分类及来源不明的旧记忆。
- [ ] 覆盖前展示新增 / 替换 / 删除 / 保留 / 待确认的节点、事件盒、期盼、向量和门牌差异，并创建可验证备份；失败可恢复。
- [ ] 节点、向量、事件盒、期盼、来源引用和 ID 映射必须一致；局部覆盖不得误删未分世代旧记忆或角色级 RoomPlate。
- [ ] 防止重复导入造成重复事件盒、向量和来源链接。
- [ ] 将 Story Canon 记录、版本、来源引用与专属向量索引纳入备份 / 恢复完整性校验。
- [ ] 覆盖导入 / 导出 / 重复导入 / 回滚 / 旧格式兼容测试。

## 当前实现状态与验收情况
- [x] 用户自定义世界分类基础实现：新增、重命名、删除、重新归类和安全回退已写入分支；分类与 world.kind 已解耦。
- [x] 用户自定义世界标签基础实现：故事家族标签目录、世界多标签关联、管理、筛选、prompt 注入和安全清理已写入分支。

- 开发分支：`feat/memory-organizer`；草稿 PR #1 未合并。
- 已有世界索引、罗盘向导、触发确认、剧情家族搜索、分支状态标签、返回主线审核和原文来源跳转代码。
- 已有现实时间/剧情时间双视图、按剧情日期进入日内小时间轴，以及用户确认世代身份的入口。
- 2026-12-27 代码复核修正：Memory Organizer 独立整理规范 Prompt 面板与默认规则、提取 / digestion / EventBox compression 的 prompt 注入已有代码；Generation registry 别称解析、sourceRefs 识别和 EventBox 同范围函数已有代码，但自动写回路径必须审计，不能绕过旧记忆用户确认；合并之外的覆盖导入模式、差异预览、备份和事务代码已有。以上均不等于全部入口和最终数据验收完成，当前状态以 docs/DEVELOPMENT-HANDOFF.md 最新版本为准。真实陪伴镜像会保留来源楼层，但只有明确剧情日期才写入 Story Time。
- 新记忆节点、真实陪伴镜像、事件盒、压缩摘要、分支复制和混合召回已加入 Story/Generation/Branch 范围字段；角色可在整理器选择当前召回范围。提取缓冲区跨世代时会在消息顺序上拆组。
- 召回范围可包含当前分支和明确祖先分支，但不能跨兄弟分支；事件盒合并仍要求完全相同分支。
- 启用具体世代召回范围时，未分世代的全局 Room Plates 暂不注入，防止旧门牌跨世代泄漏；门牌本身的世代化还未完成。
- 已添加上游安全同步脚本和每 12 小时的 GitHub Actions 工作流；只有在 PR 合入 master 后才会开始实际运行。
- 已登记第三方组件和许可证回馈义务，尚未从第三方仓库复制移植代码。
- 缺失导入修复提交 `ec327ce5694b745b0e0922bf4bf1d1d5e4f94b25` 的完整 CI 通过：[Run 51913033025](https://github.com/YSND1/SullyOS/actions/runs/51913033025)。
- 分类与世界行为类型解耦提交 `70a36d955b055c03b9d251a830068d4c1d045454` 的完整 CI 通过：[Run 51913377091](https://github.com/YSND1/SullyOS/actions/runs/51913377091)。
- 标签目录第一次回归测试发现无效的缺 ID 标签被自动生成 ID；已修复为丢弃无效记录。修复提交 `84a9e0e75de52932d2f1716b0c1a5052718acbb8` 的完整 CI 全部通过：[Run 51914258894](https://github.com/YSND1/SullyOS/actions/runs/51914258894)，包含类型检查、上游同步脚本语法检查、剧情分支与记忆来源回归测试（10 个文件、170 项测试）及生产构建。
- 尚未完成：旧记忆待确认/批量重分类 UI、拆分和解绑混合事件盒、前世关联与角色知情范围模型、剧情日期编辑及人物/地点筛选、整机备份迁移校验、苏予 2725 条旧记忆的安全导入验收、updater 首次实际运行、UI 实机测试。

## 开发记录｜2026-12-26

- 09:01:01 UTC：完成 Canon 专属向量存储、备份 / 恢复、手动 Embedding 索引和范围过滤候选检索代码；当前 HEAD：`bc5110967db1068e98d8d3aced0006b89866c9c6`。



- 本文按 Story Archive 1.0 功能模块重排；模块编号只表示产品结构，不表示提交先后。实际开发时间仍按 GitHub commit 时间（UTC）记录。

- 已修复 StoryTheater.tsx 对 normalizeBranchWorldTriggerConfig 的缺失导入；修复提交：ec327ce5694b745b0e0922bf4bf1d1d5e4f94b25。
- 已将用户分类与世界行为类型分离：StoryBranchWorldCategory 仅保留 id / label；分支重新分类只更新 categoryId，不再修改 world.kind。旧分支首次分类只对稳定的内置 ID 使用兼容映射，自定义类别不会改变世界行为类型。
- 已更新世界 prompt：传入故事家族分类目录，角色读取用户设置的主要分类名称；不存在或已删除的分类显示“未分类”。
- 已新增故事家族世界标签目录、World.tagIds 多标签关联、标签归一化、去重和过期 ID 清理。
- 分支世界索引已增加标签创建、重命名、删除、单世界多选关联、按标签筛选和标签搜索。
- 标签进入当前分支 prompt；编辑已有造梦罗盘世界时保留 categoryId / tagIds。
- 删除标签只移除标签关联；删除分类只解除分类归属。两者均不删除世界、剧情楼层、原始记忆。
- 分类与标签开发时的代码节点：32a8d0fe0377df81b7c88caa38ed81c680d3421f；当前分支 HEAD / 最新 CI 以 GitHub PR #1 实时信息为准，不在路线图中固化易过期的 SHA。
- 分类与标签最新功能提交 `84a9e0e75de52932d2f1716b0c1a5052718acbb8` 的完整 CI 全部通过：类型检查、上游脚本、分支与来源回归测试 170 项、生产构建（Run 51914258894）。
- 人物关系网接入 Story Theater 的提交 `1a5a57b5373a950a0fb56264c63a250448d2e980` 的完整 CI 全部通过：类型检查、上游脚本、剧情分支与记忆来源回归测试、生产构建（Run 51916089067）。PR 仍为 Draft，浏览器 / Android 实机验收尚未完成。

## 验收记录｜2026-12-26

- 世界分类与标签规范化修复提交 84a9e0e75de52932d2f1716b0c1a5052718acbb8 的完整 CI 通过：类型检查、上游脚本检查、剧情分支与来源回归测试（170 项）和生产构建。[Run 51914258894](https://github.com/YSND1/SullyOS/actions/runs/51914258894)
- 人物关系网接入 Story Theater 的提交 1a5a57b5373a950a0fb56264c63a250448d2e980 的完整 CI 通过：类型检查、上游脚本、剧情分支与来源回归测试、生产构建。[Run 51916089067](https://github.com/YSND1/SullyOS/actions/runs/51916089067)
- PR #1 当前仍为 Draft / Open / 未合并；浏览器完整流程和 Android 实机验收尚未完成。CI 通过不等同于最终体验验收。
- 当前优先级：人物关系证据与审核工作台；人物知情范围；Story Canon 独立设定索引；事件盒整理与安全迁移备份。

## 开发时间线（Git 提交时间，UTC）

### 2026-12-25
- 07:49–07:52：记忆整理器基础、分支筛选、原生编辑器复用和来源不确定性保护。
- 08:09–08:35：分支世界索引、触发词、造梦罗盘向导、字段作者、参与者记忆策略、返回主线审核。
- 08:57–09:51：Story / Generation / Branch 身份、双时间轴、来源溯源、跨世代隔离、祖先分支召回和真实陪伴镜像。
- 11:40–12:13：分支图、共享世界线召回、原文来源指纹和分支记忆归档。
- 12:24–13:40：EventBox 关系图、关系审计与撤销、成员移动 / 解绑预览、摘要覆盖保护与并发安全。
- 13:50–13:52：远程向量元数据同步串行化和回归测试。

### 2026-12-26
- 05:39–06:01：召回范围设置、分支删除保护、多模态图片楼层、原生图片选择器复用。
- 06:12–06:17：普通聊天与剧情双向消息同步。
- 06:56–07:18：用户自定义分类和标签、分类与内部行为解耦、标签数据校验。
- 07:20–07:33：人物关系网数据模型、来源和范围约束、第一版 UI、Story Theater 接入。
- 07:53：完整交接文档。
- 08:00 之后：Story Archive 1.0 功能模块排序与设定向量化架构规划。
- 08:09:59：统一 1.0.1–1.0.13 功能模块编号，补充 Canon 独立设定索引、知识范围隔离和备份迁移设计；提交 `9bc78697c7c0770ce49024d2d937ae01dd1d8e9d`（仅文档，未修改功能代码）。
- 08:10:55：将路线图模块目录与实际开发时间线同步，记录这轮文档整理的提交时间；提交 `aa7e3c91309760a37092dfc4ce1c4007b6944682`（仅文档整理，未修改功能代码）。
- 08:12:18：核实 `hybridSearch` 先做向量 Top-K、后做故事范围过滤的召回顺序缺口，并将其登记为 1.0.10 待修复项；提交 `c8f62ba770c5d9f461e38bdfb2ccc21c5dba5486`（架构审计文档，未修改功能代码）。
- **08:28:32–08:29:32**：新增 Story Canon 类型、结构化档案规范化、故事 / 世代 / 分支范围隔离、审核状态及版本快照；为兄弟分支、跨世代和无证据记录增加测试。
- **08:31:24–08:31:46**：在 Story Theater 故事列表内增加正式设定库入口，完成结构化设定手动创建、编辑、审核、废止和历史浏览；不在普通聊天或 Memory Palace 增加入口。
- **08:32:44–08:33:23**：将 Canon 隔离测试纳入 CI；将 Canon 保存改为单笔 IndexedDB 原子事务和版本冲突保护，避免覆盖并发剧情更新。
- **08:33:46**：补充 Anchor Memory、VectFox、Nexus、Serene Pub、Graphiti 和 Mem0 的长剧情检索设计研究与许可证核验；仅作架构参考，未复制其受限代码。
- **08:38:32–08:39:53**：加强 Canon 存档身份校验；新增 IndexedDB 原子保存并发冲突测试、Story Theater 备份 round-trip Canon 字段测试，并加入 CI。
- **08:41:36–08:42:05**：为 Canon 预留稳定人物 / 实体 ID 关联字段，增加规范化和历史快照测试；未按姓名猜测关联。
- **08:42:32**：修正分支继承测试：主线显式允许后代读取时，其后代可继承；子分支私有设定不能流入兄弟分支。



## 1.0.11 统一记忆归档审核中心与独立番外系统（2026-12-27）

完整设计契约见 [docs/memory-review-and-extras-design.md](memory-review-and-extras-design.md)。本节是路线图，不代表功能已实现。

### 归档审核中心
- [ ] 提取批次进入 Review Inbox；AI 提取结果在审核前保持 pending，不作为已确认事实注入角色 Prompt。
- [ ] 现实 Recorded Time 展示为不可变来源时间；Story Time 单独确认，缺失时保持未知，严禁用现实时间推算剧情时间。
- [ ] 记忆内容、来源证据、Story/Generation/Branch 范围、EventBox 成员关系、摘要压缩归档分别记录审核状态。
- [ ] EventBox 自动绑定、合并、拆分、移动均先生成 dry-run 方案，展示成员差异和摘要覆盖范围，用户确认后才事务提交。
- [ ] EventBox 自动压缩只生成摘要草稿；未经确认不得替换正式摘要或将原始成员标记 archived。
- [ ] 处理水位线与聊天原文隐藏水位线分离；成功提取不等于审核通过，不得因此提前隐藏原文。
- [ ] 所有审核与提交使用稳定 fingerprint；用户确认时重新读取数据库，若来源、成员、scope 或摘要覆盖范围变化则拒绝过期操作。
- [ ] 审核状态、来源、操作人、时间、前后快照和撤销引用进入审计记录。
- [ ] 先完成 IndexedDB schema、迁移、完整备份/恢复、UserSpace 隔离和删除级联审计，再决定是否新增 review store；禁止把正式审核队列存进 localStorage。
- [ ] 自动聊天、真实陪伴、手动区间总结、历史迁移和外部导入全部接入统一审核边界，不允许存在静默绕过入口。
- [ ] 支持按角色、故事、世代、分支和审核阶段筛选；安全范围内允许批量审核。

### 独立番外系统
- [ ] 新增独立 Extras workspace；番外是补充内容记录，不是普通 Branch，也不等同于 IF。
- [ ] 支持日常、人物视角、背景补充、特别篇、假设内容等分类。
- [ ] 番外拥有稳定 ID、正文、独立内部时间顺序、来源、Story/Generation/Branch scope，以及关联人物/事件/记忆。
- [ ] 默认 extra_only，不进入主线 canon Prompt；与正史事件建立链接不修改正史。
- [ ] 支持 keep as extra、selective promotion、create branch 三种处理；纳入正史前展示证据、目标 scope、冲突和逐条差异。
- [ ] 创建分支必须复用现有 CompassWizard / branch creation 服务，不得开发第二套分支创建器。
- [ ] 番外数据纳入 IndexedDB 迁移、完整备份/恢复、UserSpace 隔离和删除级联。

### 当前状态与实施顺序
- [x] 已新增设计契约 docs/memory-review-and-extras-design.md。
- [ ] P0：IndexedDB / 备份 / UserSpace / 删除生命周期审计与纯规则测试。
- [ ] P1：提取与 Recorded Time 审核的安全纵向切片；分离处理与隐藏水位线。
- [ ] P2：EventBox 合并/移动/拆分 dry-run、摘要草稿和审批事务。
- [ ] P3：历史记忆关联工作流（H0–H5）；优先于 Extras，按用户确认后写入 scope、真实来源溯源、EventBox 全成员一致性审核和独立 Epistemic 审核实施。
- [ ] P4：Extras 数据模型、持久化、搜索与独立 UI。
- [ ] P5：选择性正史纳入、分支创建复用、Prompt 隔离和完整回归。
- 用户明确要求：用户端浏览器 / Android 实机验收暂缓，待功能完成后统一开展；开发期间继续自动化测试、类型检查、构建和 CI。

## 1.0.12 历史记忆关联工作流（2026-12-27）

完整设计见 [docs/memory-review-and-extras-design.md](memory-review-and-extras-design.md) 的 Historical Memory Association Workflow。该模块优先于 Extras runtime 实施；本节是需求与验收契约，不代表功能已实现。

- [ ] 在 Memory Palace 增加“待关联剧情来源的记忆”列表，筛选 storyScope 缺失 / 未验证的旧记忆。
- [ ] 用户从现有 Story 注册表选择 Story，再选择该 Story 下有效 Generation 和 Branch；三者必须组成真实有效的范围组合。
- [ ] 只有用户明确确认完整 Story / Generation / Branch 后才写入 storyScope；AI 只能给候选和证据说明，不得自动写入。
- [ ] 确认范围后，尝试用真实 Story Theater 数据定位原始楼层；只在消息 ID、来源身份、分支映射和 Recorded Time 均可验证时创建 sourceRefs。
- [ ] 找不到原始楼层时，保留已确认 storyScope，sourceRefs 继续缺省，并显示“已确认世界线归属 / 无可验证原文来源”；禁止伪造楼层 ID、时间戳或占位引用。
- [ ] storyScope 关联与 sourceRefs 溯源是两个独立结果；原文定位失败不撤销用户确认的范围，定位成功也不允许擅自改写用户选择。
- [ ] EventBox 只有在全部相关成员都具有完全相同且已验证的 Story / Generation / Branch scope 时，才可进入继承范围审核；任何未分类、缺失、冲突或异范围成员都会阻止继承。
- [ ] 不得依据摘要、盒名、多数成员、最新成员或最早成员猜测 EventBox 范围；不得在关联旧记忆时自动拆盒、合盒、移动成员、重写摘要或归档。
- [ ] epistemic 与 storyScope 完全分离；范围确认不生成角色知情、目击、听说、信念、记忆或 audience 信息。
- [ ] epistemic 必须逐条、逐知情主体独立审核；审核前按 fail-closed 规则处理私人角色知识。
- [ ] 关联操作只允许更新范围 / 可验证来源 / 审计元数据，不改变正文、标签、重要性、情绪、现实时间、向量、EventBox 成员关系和归档状态。
- [ ] 写入前重读 MemoryNode、Story / Generation / Branch 注册表和来源楼层；指纹或范围变化时拒绝过期提交。
- [ ] 支持单条关联与安全批量关联；批量仅限用户明确选定同一有效范围，且逐条保留审计记录。

### 实施顺序
- [ ] H0：审计旧记忆筛选、Story Theater 原文定位 API、分支复制 origin 映射、EventBox 成员和摘要覆盖语义。
- [ ] H1：先实现纯校验 / 来源解析函数和测试，不写数据库。
- [ ] H2：完成单条关联 UI 与事务写入。
- [ ] H3：完成同一用户选定范围下的安全批量关联。
- [ ] H4：完成 EventBox 全成员一致性审核预览，不自动修改成员。
- [ ] H5：在独立 Epistemic contract / 隐私测试通过后接入单独审核入口。

- 历史记忆关联必须先于 Extras runtime；不能为了快速建立世界线索引而猜测旧记忆归属。


---

## 当前交接状态｜v1.0.1（2026-12-27）

> 本节是滚动状态快照；上方 1.0.1–1.0.13 是完整产品需求与技术约束，下方开发时间线保留历史变更。每次开发批次都要更新本节与版本号，不得用本节替代或删减原有详细规格。

### 仓库与 PR
- 仓库：`YSND1/SullyOS`；开发分支：`feat/memory-organizer`；目标分支：`master`。
- PR：[#1 Draft: SullyOS Story Archive 1.0](https://github.com/YSND1/SullyOS/pull/1)，当前 Draft / Open / 未合并。功能开发和最终实机验收完成前不要合并。
- 本轮文档同步后的 HEAD：`f5c1313af1307282c87dd523cdeb2a127480ea74`。
- 本轮 PR 文件数：106；PR 累计提交数：640（以本次 GitHub API 返回值为准）。
- 当前 HEAD CI Run #530：类型检查 in progress；PR 自动打标签 in progress。不要将其报告为通过。
- 前一完整基线 Run #527：类型检查成功（含 workflow 指定测试和生产构建）；自动打标签成功。
- 浏览器 / Android 实机验收按用户要求暂缓，等功能整体完成后统一进行。

### 本轮代码复核修正
- Memory Organizer 独立整理规范面板、默认规则和提取 / digestion / EventBox compression 的 prompt 注入已有代码；仍需逐入口审计覆盖率、故事专属规则隔离，以及不得进入普通聊天 / Story Theater。
- Generation registry 别称解析、sourceRefs 识别、EventBox 全成员范围一致性函数已有代码；但存在自动写入旧节点 / EventBox 的函数，必须审计调用点，确保历史旧记忆不会绕过用户确认。
- 覆盖导入模式、范围选择、差异计划、备份和事务执行已有代码；仍需完成完整备份恢复、旧格式、大档案、异常回滚和苏予副本专项验收。
- StoryPersonGraph、Epistemic 访问 gate、Story Canon 独立向量候选检索均已有部分实现；AI 候选审核、完整角色知情 UI、Canon Prompt 接入和跨模块数据生命周期仍未完成。
- 统一 Review Inbox、EventBox 审核工作流、历史记忆关联 UI / transaction、Extras workspace 均仍是设计或未完成的运行时模块。

### 接下来必须按此顺序推进
1. **P0 安全基础**：fork-floor / ancestor cutoff、消息 revision 与派生数据撤销、逐角色私有上下文、写入时 witness / audience、IndexedDB / backup / restore / UserSpace / deletion lifecycle audit。
2. **P1 统一 Review Inbox**：所有提取入口 pending 化；内容、来源、scope、EventBox membership、summary/archive 分开审核；处理与隐藏水位线分离。
3. **P2 EventBox 提案审核**：dry-run、成员 diff、摘要覆盖、stale fingerprint、用户批准、事务、审计与撤销。
4. **P3 历史记忆关联**：先 H0 审计现有 API 与自动写回路径；H1 纯校验 / 来源 resolver；H2 单条确认与事务；H3 安全批量；H4 EventBox 全成员一致性预览；H5 独立 Epistemic 审核。
5. **P4 Extras**：独立 extra_only workspace，不等同普通 Branch / IF，不自动进入 Canon。
6. **P5 Canon 整合**：原文证据、人物 / 实体稳定 ID、混合检索基准、视角与 token budget、审核后 Prompt 集成。

### 历史记忆关联的不可突破条件
- 用户从真实 Story registry 选择 Story / Generation / Branch；AI 只能给候选，不可自动写入 storyScope。
- 用户确认完整 tuple 后才写 scope；再单独尝试从真实 Story Theater floor 定位来源。
- 找不到可验证原文时保留已确认 scope，sourceRefs 缺省并明确显示无可验证原文来源；不得伪造引用。
- EventBox 只有所有成员完整 scope tuple 一致且已验证才可继承；不能根据摘要、盒名、多数成员推断。
- scope 关联绝不推断 epistemic；角色是否知道、目击、听说、相信、记得或被告知必须单独审核。
- 关联只改 scope / verified source / audit metadata；正文、时间、标签、向量、EventBox membership、摘要和归档状态保持不变。
- stale fingerprint、注册表变动、来源楼层删除或 branch remap 变化时拒绝提交。

### 交接与版本维护规则
- 本文件是唯一长期交接文档，不再创建另一份平行的“handoff summary”。
- 每次开发批次完成后更新版本号、PR HEAD、CI、已完成内容、未完成任务、风险和下一步，并在文末开发时间线追加 Git commit SHA。
- 新窗口只需先读本文件最新版本，再核对 PR 和 CI 实时状态；不要要求用户重复提供旧交接。
- 详细模块需求、第三方审计记录、用户长期要求和历史时间线必须保留；状态快照只能补充，不能压缩或替换它们。

### v1.0.1 变更记录（2026-12-27）
- 恢复以本文件作为原有完整交接总册 / 路线图的约定；撤销另建压缩版交接文档的做法。
- 增加滚动版本号、当前 PR / CI 状态快照和固定交接维护规则。
- 统一 P3 历史记忆关联、P4 Extras、P5 Canon 纳入的实施顺序。
- 修正整理规范 Prompt、Generation recognition、Overwrite import 的代码状态描述：已有部分代码，但安全审查和完整验收未结束。
- 本次文档同步相关提交：交接文档误建初始提交 `104792ee53b35053123a00dfec1f231582181882`；路线图阶段同步 `263af5a59210236f2b639eb05a91e364b1b59121`；本次恢复原有交接载体的提交以 GitHub 当前 PR HEAD 为准。
- 本次没有新增功能代码。


## 2026-12-27 — Ancestor fork-prefix regression correction

- Latest CI on the ancestor-prefix implementation exposed one regression: an unmarked legacy child-branch floor was being promoted to `stable` solely because it appeared in a child thread. That is unsafe because the row may be inherited history whose original identity is unknown.
- Corrected `getStoryFloorOrigin()`: an unmarked floor may be inferred as stable only in a root thread. A child-branch floor is stable only when the explicit origin metadata written at floor creation is present; copied inherited rows retain their explicit markers or remain legacy.
- This preserves the native child-floor case: `StoryTheaterSession` stamps newly created floors with `theaterOriginMessageId`, `theaterOriginBranchId`, and `theaterOriginConfidence: stable`. It does not infer identity from branch membership.
- Regression test: `utils/memoryPalace/storyProvenance.test.ts` — legacy child without markers remains `legacy_fallback`. Existing native child / nested-fork integration tests remain the positive counterpart.
- Fix commit: `e647f4dfb9b15ef2f93c7a8310531969121f613c`. CI for this new SHA must be checked independently; prior run `52067877049` failed only at the above test (275 passed, 1 failed; typecheck and upstream-script syntax passed; build skipped).


## 2026-12-27 — Message revision / deletion invalidation audit (initial findings)

- `replaceStoryTheaterReply()` atomically replaces the central reply and its character mirrors in the `messages` store, with a content equality guard. It does not update or invalidate already-derived MemoryNodes, vectors, EventBox summaries, PersonGraph / Canon records, or processed-waterline state. A content replacement can therefore leave derivatives representing the previous revision.
- `truncateStoryTheaterFrom()` gathers only central floor IDs and `theaterMirrorIds`, then calls `DB.deleteMessages()`. The current delete transaction covers messages, assets, optional VR annotations / characters, secret notes, and library-card effects; it does not include Memory Palace stores. The dedicated `deleteMemoryNode()` path correctly removes one node's vector and MemoryLinks and detaches EventBox membership, but the Story Theater floor deletion path does not call it or perform equivalent dependency invalidation.
- This is an audit finding, not permission to cascade-delete all matching memories: some nodes may be manually edited, shared, mixed-source, or independently confirmed. The safe design must distinguish exact source-derived nodes from mixed / user-maintained derivatives, preserve unrelated sources, detach or recompute links / boxes transactionally, remove stale vectors only for invalidated nodes, and leave an auditable tombstone / revision record where deletion cannot safely erase a derivative.
- Next audit before implementation: enumerate every store and derivative keyed by source message / sourceRefs / sourceId / originMessageId / mirror IDs, archive membership and PersonGraph / Canon evidence; inspect high-water marks and extraction waterlines; define revision IDs and compare-and-swap semantics so reprocessing does not rewind a character-wide high-water mark.


## Rolling handoff snapshot — 2026-12-27 (latest audited state)

### Repository / PR / CI
- Repository: `YSND1/SullyOS`; branch: `feat/memory-organizer`; base: `master`.
- PR #1 remains Open / Draft / not merged; do not merge without explicit user authorization. Current HEAD at this snapshot: `ed25762753be4281bfd47005932794622e7e26ce`; changed files: 106.
- The previous CI run on SHA `5de9fc732d90589dcabc79be9f2b5ee2bae29492` is Run `52067877049`: typecheck passed; upstream sync script syntax passed; regression suite failed one assertion in `storyProvenance.test.ts` (275 passed / 1 failed); production build skipped. Failure: an unmarked legacy child-branch floor was incorrectly expected to remain `legacy_fallback` but was classified `stable`.
- Fixed in `e647f4dfb9b15ef2f93c7a8310531969121f613c`: only unmarked root-thread floors can use root fallback; child floors require explicit origin metadata. Added matching architecture / roadmap notes. Documentation commits: `5139a71b7d06a2ba02e6a6b1ad8292c7991baa60` and `ed25762753be4281bfd47005932794622e7e26ce`.
- GitHub currently reports no Actions run for the latest HEAD (neither pull_request nor push query). Therefore the fix is **not CI-verified yet**; do not mark ancestor-prefix P0 complete. The previous failed run cannot be reused as validation for the fix.

### Completed this work batch
- Rechecked PR state and latest head; preserved Draft / Open status.
- Retrieved the failed workflow job log and isolated the sole failing assertion; typecheck and upstream script syntax were green on that earlier SHA.
- Corrected legacy-child provenance fallback and recorded the regression / fix in this document and `docs/memory-architecture-decisions.md`.
- Began P0 message revision / derived-memory invalidation audit. Confirmed `replaceStoryTheaterReply()` only replaces central message + mirrors; confirmed `truncateStoryTheaterFrom()` deletes central + mirror message IDs via `DB.deleteMessages()`; the current deletion transaction does not include Memory Palace stores. The dedicated `deleteMemoryNode()` path does clean its own vector, links and EventBox membership, but is not invoked by Story Theater floor deletion.
- This is a confirmed lifecycle gap, not authorization for blanket cascade deletion. Mixed-source, manually edited, or independently confirmed nodes must be protected.

### Next execution order
1. Get the latest HEAD's ancestor-prefix regression tests, typecheck, and production build to run. If GitHub does not automatically trigger workflows for app-authored commits, use an available authorized workflow trigger; never report pending / absent runs as green.
2. Complete static audit of every derivative keyed by sourceRefs, sourceId, originMessageId, mirror IDs, archive memoryNodeIds, PersonGraph / Canon evidence, EventBox membership / summaries, vectors, BM25, and extraction waterlines.
3. Design revision identity + stale fingerprint / compare-and-swap. Reprocess only the affected source window; never rewind a character-wide high-water mark.
4. Implement safe invalidation that preserves mixed-source and user-maintained derivatives, reconciles links / EventBoxes / summaries and vectors, and leaves an audit trail. Add transaction and regression tests before touching deletion / reroll behavior.
5. Keep PR Open / Draft; browser and Android real-device acceptance remains deferred until core implementation is complete.


### Follow-up CI regression fix — centralized floor stamping (2026-12-27)

- CI on HEAD `d04872888d58b97d4d12e1d5b6c5ca6a2651e8a5` reported typecheck and upstream-script syntax passing, but one branch integration test failed: `utils/storyTheaterBranches.test.ts > preserves stable provenance for new floors written inside a branch and its descendants` (275 passed / 1 failed). The test created a native child floor via `DB.saveMessage()`, bypassing the UI-only provenance stamp.
- Kept the strict lineage rule: an unmarked child row remains legacy / fail-closed. Instead centralized stamping in `DB.saveMessage()`: a newly saved message is stamped stable only when `metadata.source === 'story_theater'`, `theaterId` is present, and `charId` exactly equals the story-theater thread derived from that theaterId. The same IndexedDB transaction writes its generated ID as originMessageId and theaterId as originBranchId. This covers all saveMessage callers and avoids weakening legacy checks.
- Code commit: `9846aef8b016a1201c4fccbb2bb0571fec4acff9`. Latest SHA has not yet returned a CI run at the time of this update; must independently validate typecheck, regression tests and production build.


### Derivative inventory — revision/deletion audit continued (2026-12-27)

- MemoryNode direct provenance is stored in `sourceRefs[]`; digestion descendants are additionally connected through `sourceId` and `digestedAt`. `MemoryNodeDB.commitGuarded()` already prevents a background digestion result from being written if any source node was deleted or changed while the LLM was running. This is a useful existing pattern to reuse, but it does not cover source Story Theater message revisions.
- EventBox state is distributed across `event_boxes`, member nodes (`eventBoxId`, `archived`, `isBoxSummary`), vectors, and `StoryTheaterArchive.memoryNodeIds`. The existing `deleteMemoryNode()` path detaches one node from its EventBox and removes its local vector and links; source-floor invalidation must handle whole-box summary dependencies and all member references, not merely delete matching leaves.
- Story Canon records and Story Person Graph records both carry normalized `sourceRefs` / evidence references. They are not MemoryNodes and will not be invalidated by MemoryNode deletion. Their source-dependent claims must be marked stale or sent back to review when an underlying source floor is revised/deleted; records with multiple surviving sources may remain supported only by those surviving references.
- `truncateStoryTheaterFrom()` currently does not pass its deleted IDs to any of these stores. The archive metadata stores node IDs for vector archives, but unpacking a summary archive only restores message rows; vector archives are explicitly not unpackable through this route.
- Existing high-water mark semantics are character-wide (`mp_lastMsgId_<charId>`), and the pipeline explicitly treats the mark as the last processed message ID. Rewinding it to replay one edited floor would incorrectly reprocess unrelated history or violate the hot-zone / buffer model. A future repair must be a separate source-window revision queue / invalidation ledger, not a global HWM rollback.
- Latest CI run for commit `3d50ff74a4853fd8a040ded3cc0b293c7a8cfe6d`: Run `52068745662` still in progress at this update. Typecheck, branch/provenance regression suite, and production build have not yet reported final results. PR auto-label run `52068745893` succeeded.

## 2026-12-27 本轮继续开发：Epistemic 持久化输入 fail-closed 校验

**本轮实际核对的远端基线：** PR #1 Open / Draft / 未合并；分支 feat/memory-organizer；开始本轮时 HEAD 为 ce13eb5692297a2033ab6dd88c4254bac3bfa906。该 SHA 的 PR 类型检查工作流 Run 51948025091 已完整成功，步骤包括 TypeScript 类型检查、上游同步脚本语法、剧情分支与记忆来源回归测试、生产构建。注意：这是本轮修改前的基线 CI，不是新提交的验证。

### 代码复核结论
- utils/storyEpistemic.ts 已提供 holder / audience / acquisition / review / status / Story-Generation-Branch / source / generation revision / ancestor cutoff 的纯函数访问门。
- utils/memoryPalace/pipeline.ts 已在 scoped recall 中读取权威 MemoryNode 列表，并在向量 Top-K 前应用 Story scope 与 Epistemic eligibility；启用 Epistemic gate 时 EventBox 摘要被 fail-closed 排除。
- StoryTheaterSession.tsx 单角色路径已使用显式 StoryPersonGraph → CharacterProfile 绑定来构造 requester；无唯一用户确认映射时使用空 personId，避免回退成全知角色。
- 多角色单请求路径暂时不拼入各角色私有聊天历史，只允许 shared_scene / public_story 记录；独立角色记忆、统一 Round-Robin 接入和逐角色 Lore / Canon 注入仍未完成。
- 发现纯数据契约仍有一处防御缺口：TypeScript 类型不能约束 IndexedDB / 导入数据的运行时内容。旧校验检查了部分必填字符串，但没有统一拒绝畸形枚举、收件人数组、时间戳、非整数来源楼层及无效 ancestor cutoff。

### 本轮代码提交
- 44431928712713ddc7d57156796160349a564946 — fix(epistemic): validate persisted access metadata fail-closed。对 kind / acquisition / audience / reviewStatus / status 做运行时封闭枚举校验；校验 recipientPersonIds 数组与稳定 ID；校验 createdAt / updatedAt 为有限非负时间戳；校验 sourceFloor 为安全整数与非负；校验 requester perspective / Story / Generation / Branch 和 ancestor cutoff。
- 98949f2c1da79419fd4e7f5c28cab832a2f15af6 — test(epistemic): cover malformed persisted access metadata。新增畸形 enum、recipient、timestamp、sourceFloor、requester scope 和 ancestor cutoff 的 fail-closed 回归测试。

### 验证状态
- 最新代码提交 98949f2c1da79419fd4e7f5c28cab832a2f15af6 查询时尚无对应 Actions run；不得标记为 CI 通过。
- 基线 ce13eb5 的完整 CI 通过只证明本轮改动前代码。
- 浏览器 / Android 实机验收仍按用户要求暂缓，等核心功能与统一测试集准备好后一起进行。

### 下一步（按优先级）
1. 获取最新代码 SHA 的 Actions 结果；若未自动触发，检查 workflow 配置和可用的授权触发方式，不伪造绿色状态。
2. 为 Epistemic gate 补充与真实 StoryPersonGraph / Canon / MemoryNode 数据连接的集成测试，尤其是 profile 映射缺失、重复映射、跨 Generation identity link、shared_story 与 audience 的交互。
3. 审查并接入 StoryPersonGraph / StoryCanon 的祖先分支 fork-prefix cutoff；不能只过滤 MemoryNode 而遗漏人物 / Canon 来源。
4. 继续按已确认的 SullyOS GroupChat Round-Robin 机制设计 Story Theater per-speaker context；保留 Narrator 路径，不让一个角色看到其他角色的私有上下文。
5. 完成消息 revision / deletion 对 MemoryNode、EventBox、PersonGraph、Canon、向量、索引和高水位的安全失效审计；不回退角色级 high-water mark，不级联删除混合来源或用户编辑记录。
6. 更新唯一总册与完整交接命令；PR 继续保持 Open / Draft，不合并。

## CI 运行状态补记｜2026-12-27

- 已将 utils/storyEpistemic.test.ts 纳入 .github/workflows/typecheck.yml 的剧情 / 记忆回归测试命令。
- 对应工作流提交 0d12d2926226c6e012a15b841fa9facdc8347fdb；PR 最新检查提交 54f05fd5e46339dc737eeacbd9673c97a7feac7f。
- 类型检查工作流 Run 52069476095（Run #574）已触发，事件 pull_request，目标 SHA 54f05fd5e46339dc737eeacbd9673c97a7feac7f。最近一次轮询：job 已完成依赖安装，TypeScript 类型检查仍在运行；回归测试和生产构建尚未开始。不得宣称通过。
- PR #1 仍 Open / Draft / 未合并。后续文档提交不改变本轮代码内容；CI 结果仍须核对其实际 checkout SHA 与所有步骤。

## 2026-12-27：PersonGraph / StoryCanon 祖先 fork-prefix 过滤实现

### 本轮复用决策

本轮没有新造第二套时间线算法。直接复用 SullyOS 已有的 utils/memoryPalace/storyLineage.ts 和 forkStoryBranch() 在创建分支时生成的 branch.forkOriginKeys。该列表来自实际复制楼层的稳定来源身份；不能用本地 messageId、Recorded Time 或“属于祖先 branch”替代。

### 已提交实现

- utils/memoryPalace/storyLineage.ts：新增 sourceRefBelongsToOriginKeySet() 与 sourceRefsBelongToOriginKeySet()。只接受具有稳定 originBranchId / originMessageId 且精确存在于 fork-time origin key allow-list 的来源。空来源、旧来源缺少 originBranchId、混合来源中任一条超出 fork prefix，均不能授予祖先可见性。
- utils/storyPersonGraph.ts：selectVisibleStoryPeople()、selectVisibleStoryRelationships() 接受已验证的 ancestor origin keys。当前 branch 自身记录仍按当前范围可见；祖先人物记录必须全部 sourceRefs 位于 fork prefix，firstSeenRefs 存在时也必须位于 prefix。祖先关系边必须有完整、可验证的 prefix 来源，且两个端点人物都已通过同一过滤。
- CharacterProfile 映射：selectUserConfirmedPersonForCharacter() / buildStoryEpistemicRecallContextForCharacter() 可继承父分支的角色映射，但只在其证据位于精确 fork prefix 且映射为用户确认时。
- utils/storyCanon.ts：只有显式 inheritToDescendants 的 branch-scope canon 才可能继承；仍需 Generation 精确匹配。继承记录必须有非空、完整、同 Generation 且全部位于 fork-time origin key 集合的 sourceRefs。
- utils/storyCanonEmbedding.ts：语义向量检索在向量排名前使用同一可见性过滤，避免不可见祖先设定占据 Top-K。
- UI / 调用链：StoryPersonGraphPanel.tsx、StoryCanonPanel.tsx 从当前分支读取 forkOriginKeys 并传入选择器；StoryCanonPanel 的语义检索同样传递 origin keys；StoryTheaterSession.tsx 单角色 Epistemic requester 的人物档案映射沿用 storyRecallScope.allowedBranchIds 与 ancestorOriginKeys。

### 回归覆盖与 CI

- utils/storyPersonGraph.test.ts：祖先分支 fork 后新人物、新关系不可泄漏；无来源或无 fork key 时不继承；用户确认的 CharacterProfile 映射只有在来源位于 prefix 时可继承。
- utils/storyCanon.test.ts：祖先 canon 的后 fork 来源、缺少 originBranchId 的 legacy 来源、空 prefix allow-list 均拒绝；prefix 内来源可以继承。
- .github/workflows/typecheck.yml 已纳入 utils/storyPersonGraph.test.ts 与 utils/memoryPalace/storyLineage.test.ts；原有 storyCanon.test.ts 与 storyCanonEmbedding.test.ts 保持在回归列表。
- 本轮代码提交链：e7ca1c54287b3318a2c52241917647a371943856、4590e78f90770f012ef82bd9dc211c62becb80b6、71eb481a9bf41c3c8371fb92eed4e0c5f478bdea、6a1383deda647ba62e43959fc6b9f63e38e3a597、4123d2c7a66c889bf2c0cb53cc1dcc710b852b64、78fa8c6ad1bf052f88b357b85993de8f1b5dc82c、b303a1498b1311bf076527519cf87748c9cd121e、2497b034ebb7cf56aa03fd266b2ccdaf55c474df、4b8d6185052f7ba8b97d8973c1c7e16c64d92b31、8d15b8772e0772c134c8354c59b324af2623f424；CI 覆盖提交 f2f68228d4480e2762731e0a6a4f4ab3ef57a223。
- 最近一次完整成功的 CI 是旧代码 SHA 0a3cfdd94934e4eb3e4ad7882a5a64a2b5bb8a74 的 Run 52069588604（#576，pull_request）。该 run 的 TypeScript、上游同步脚本语法、指定回归测试、生产构建全部成功。
- 该 CI 早于本节 fork-prefix 改动；截至本节写入时，最新功能代码 SHA 8d15b8772e0772c134c8354c59b324af2623f424 和 workflow 更新尚无对应 Actions run。最新改动尚未获得 CI 验证，不能把旧 run 的绿色冒充新代码绿色。

### 后续缺口

1. Story-wide / Generation-wide Canon 的 fork-time snapshot 与 revision boundary，尤其是无 sourceRefs 的人工确认记录。
2. PersonGraph / Canon 手工编辑记录的来源快照；无楼层来源时应通过分支创建时的快照/版本身份管理，不能用墙钟时间推断。
3. 进一步为 mixed evidence、nested fork、child-of-child、ancestor chain 缺失、父分支在 fork 后编辑等场景补充端到端测试。
4. 将同一 fork-prefix gate 扩展到任何尚未覆盖的来源型索引 / 搜索入口。
## 2026-12-27：来源键命名空间兼容修正

在 fork-prefix 过滤实现后继续核对 storyLineage.ts，发现 origin key 的第一段使用用户确认的 memoryIdentity.storyId，而 PersonGraph / StoryCanon archive 的存储 storyId 使用 root entry ID。两者可能不同。若直接比较，会造成安全但错误的全量拒绝。

已将来源引用的存储 Story ID 与 origin-key namespace 分离：
- sourceRefBelongsToOriginKeySet(source, allowedKeys, originKeyStoryId) 使用显式 originKeyStoryId 生成 key；sourceRefsBelongToOriginKeySet 仍先要求每条 evidence.storyId 精确等于 archive / graph 的 root storyId。
- PersonGraph selectors、关系边、角色档案映射与 recall-context builder 增加 originKeyStoryId 参数；PersonGraph Panel 从 activeBranch.memoryIdentity.storyId 读取，缺失时回退 rootEntry.id。
- StoryCanon selectors、prompt eligibility 与 semantic vector search 同样接受 originKeyStoryId；StoryCanon Panel 传入同一用户确认的 story identity。
- StoryTheaterSession 单角色映射同时传入 root-scoped target 与 confirmed story identity namespace。
- storyLineage.test.ts、storyPersonGraph.test.ts、storyCanon.test.ts 新增 root record ID 与 confirmed story identity 不同的回归测试。

当前这项修正尚未 CI 验证。它避免因 ID 命名空间不同而误拒合法祖先来源；没有放宽 origin key membership，也没有将本地 messageId / Recorded Time 当作来源证明。
## 下一阶段：复用原生 Round-Robin 接入逐角色 Story Theater

本轮源码审计确认 SullyOS 已有完整的 GroupChat Round-Robin：apps/GroupChat.tsx 负责成员独立准备、并行草稿、编排、点名补话和按序落库；utils/groupChat/orchestrate.ts 提供 parseMemberDraft、fallbackTimeline、buildOrchestratorSystemPrompt、assembleTimeline、callback view / ops 等纯函数；utils/groupChat/requestPipeline.ts 提供稳定 / 易变上下文分层和消息组装。

Story Theater 不应原样复用 recallForGroupMember，因为它使用 entryPoint='group_chat'，会召回群聊私聊上下文而不是 Story-scoped 记忆。应复用 Round-Robin 编排与消息流程，逐角色调用 retrieveMemories，并传入各自 Story / Generation / Branch scope 与 StoryEpistemic requester；编排器只处理各角色已写出的草稿，不应拿到角色的私密回忆。

实施顺序：
1. 抽取 GroupChat 现有 Round-Robin runner 为可注入的共享 orchestrator，不改变现有 GroupChat 行为。
2. Story Theater 单演员路径保持现状；多演员路径逐个构建独立 actor requester / memory recall / private history。
3. 每个 actor 独立生成 MemberDraft；共享编排器只通过草稿 ref 排列，不代写角色台词。
4. 点名补话只让被点名角色看到公开时间线和自己的私密上下文，不展示其他角色未公开草稿。
5. 由 Story Theater 原有 central message writer 按序落库，继续写入 witness / audience / origin metadata；不要复用 GroupChat 的 dispatchMemberActions 直接写入群聊数据库。
6. 为实际目击、提及但不在场、私聊消息、heard / overheard / reported、does_not_know 限制、角色缺失映射、角色顺序变化和中止 / 重试补齐测试。
7. 参考 Bragi 的 scene-present 与 mentioned actors 区分、restrictive knowledge edge 优先规则；参考 Umwelt 的 per-holder Holding 与统一 read/search visibility gate。

该阶段优先复用 SullyOS 原生 Round-Robin 与 Bragi / Umwelt 的成熟边界规则；不重新实现一套角色调度器，也不把 GroupChat 私聊召回直接混入 Story Theater。

## 2026-12-27 CI 与 fork-time snapshot 下一阶段

- PR #1 当前已核对 HEAD：`0d45fbfe0a46e57c85cdf9ee7e6cb883a9985069`。该 SHA 对应 Run #594（52071366217）完整成功：TypeScript、上游同步脚本语法、剧情分支与记忆来源回归测试、生产构建均 success；自动贴标签 run 亦 success。PR 保持 Draft / 未合并；CI 不是实机验收。
- 祖先 branch-scoped PersonGraph 与 StoryCanon 已用 exact forkOriginKeys 做来源前缀校验；Story-wide / Generation-wide Canon 和无来源人工记录仍缺 fork-time snapshot / revision boundary。
- 下一步必须先审计 root-only StoryCanonArchive / PersonGraph 的写入与 fork 生命周期，再选 per-ancestor baseVersion / immutable snapshot。禁止用墙钟时间、createdAt、updatedAt 或 AI scene_header 推断 fork 前后；禁止未经审计把 root-only archive 改为 branch-local copy。
- 对 StoryCanonArchive 评估 archive-level revision/checkpoint；对 PersonGraph 评估 graph-level revision/checkpoint，并确保 create/update/delete、导入导出、fork、备份恢复、旧 schema 兼容均纳入迁移和测试。
- 之后再抽取 SullyOS 原生 GroupChat Round-Robin 的通用 injectable runner，Story Theater 每个 actor 独立召回和生成；只复用 scheduler/orchestrator/timeline mechanics，不复用 group_chat 专属 recall 或 dispatch。


## 2026-12-27 分支快照生命周期审计结果

已完成对分支创建、root-only archive、保存 CAS、面板读取、备份恢复和现有测试的源码审计。当前 StoryCanonArchive / StoryPersonGraph 都保存在 root entry；分支 fork 会 spread parent entry，但面板仍读取 root archive。Canon 有单记录 version/revisions（最多保留 100 个旧版本），却没有 archive-level sequence；PersonGraph 只有 updatedAt，没有 revision history。两者均不能用墙钟时间判断 fork 前后。

下一步的实现顺序：
1. 先给 branch metadata 设计显式 fork snapshot schema，并增加严格 normalize / legacy fail-closed。
2. Canon snapshot 捕获 recordId → version，并通过已有 revisions 还原 fork 时版本；需覆盖新增、编辑、废止、恢复、删除语义。
3. PersonGraph 先比较 graph-level revision ledger 与 immutable projection 的成本；无论选哪种，都必须保证嵌套 fork 继承 parent 当时可见状态，而非 root 当前状态。
4. 在 forkStoryBranch 同一个 IndexedDB transaction 读取 parent + family root + prefix rows，捕获 snapshot；同时删除 child 上 spread 继承的 root-only personGraph/storyCanon 副本。
5. StoryCanonPanel、semantic search、PersonGraphPanel、StoryTheaterSession character mapping 全部使用同一 effective branch projection；禁止 UI 和 prompt 使用不同的 visibility semantics。
6. 加测试：global Canon fork 后新增/编辑/废止不可泄漏；generation mismatch；manual no-source PersonGraph 在 fork 前可见、fork 后不可见；nested fork 不吸收 root 后续更新；source-backed facts 仍受 exact forkOriginKeys 限制；旧 branch 无 snapshot fail closed；backup round-trip。

当前还未修改该快照数据模型或运行时代码；这是源码审计和实施设计阶段，不得将其描述为已实现。


## 2026-12-27：fork-time 快照与共享 Round-Robin 已进入代码

### 分支快照实现状态
- Canon：branch metadata 保存自包含 fork snapshot，包含 recordId→version 与冻结 Canon records；嵌套分支从父 snapshot 继承并叠加父分支本地、允许继承且通过 fork prefix 的记录。
- PersonGraph：branch metadata 保存不可变 PersonGraph projection，冻结人物、关系、跨世身份链接；嵌套分支继承父 projection 并叠加父分支本地且通过 prefix 的记录。
- Fork snapshot 在 forkStoryBranch 的事务内与 fork-prefix 验证一起生成；不以 createdAt / updatedAt / 现实时间猜测历史。
- StoryCanonPanel、Canon prompt selector、semantic vector search、StoryPersonGraphPanel 与 StoryTheaterSession character recall 均读取同一 branch effective snapshot。祖先快照只读；旧分支无 snapshot fail closed。
- root-only personGraph / storyCanon 不再通过 parent spread 作为 stale archive 副本留在 child entry。
- 回归覆盖包括 Canon 历史版本、global scope、nested fork、source prefix、legacy fail-closed、PersonGraph 手工无来源记录、source-backed 记录、跨世身份链接与 root archive 删除后 Canon snapshot 自包含。继续补齐 backup / restore 与所有删除路径测试。

### Round-Robin 复用实现状态
- 新增 utils/groupChat/roundRobinRunner.ts，GroupChat 轮询模式与 Story Theater 多演员路径均已接入同一 runner。
- Runner 为每个 speaker 独立 prepare / request；orchestrator 只接收 drafts；callback 只收到对应 speaker 的私有 context；结果不暴露 context map；dispatch 由各业务调用方自行实现。
- GroupChat 保留原有 API / orchestration / callback / dispatchMemberActions 行为；Story Theater 保留自己的 central message writer 和 witness / audience / origin metadata，不复用 GroupChat 专属 recall 或 dispatch。
- utils/groupChat/roundRobinRunner.test.ts 已覆盖 private context isolation、callback speaker scope、draft failure、orchestration fallback、abort、duplicate member ID。
- Story Theater 多演员逐个构建角色专属 compilePayload / history / affinity / actor context，独立生成草稿；导演只收到公开历史与草稿，不接收 actor context map。单演员路径保持原逻辑。

### CI 状态记录
- Run #636（52074104397）在 SHA d341710240d64d30146fba0e5c9932810bc475ce 完整成功，包含 TypeScript、上游脚本语法、分支 / 记忆回归测试和生产构建。
- 后续 HEAD abed8d2e32cd8862cf60a7375fe287c4ad3e4702 的 Run #659（52075390098）曾因 apps/GroupChat.tsx:1858 TS1109 失败；原因是 URL trailing slash regex 双重转义。已在 a81621de530a33b6820188bfc3641394728e8bc 修复。
- 当前修复提交之后的 CI 结论必须重新查询最新 PR HEAD / Actions；不得把 Run #636 的绿色结果外推到之后的提交。

### 下一阶段顺序
1. 先确保最新 PR HEAD CI 全绿；若失败按首个失败点修复。
2. 审计 shared runner 的取消语义、draft/callback error、callback 视角范围、dispatch 顺序和两种业务的行为兼容。
3. 深审 Story Theater central writer：witness / audience 必须由真实参与、实际目击、听见、私聊披露等来源决定；roster / 被提及 / 同场景不能自动赋予知情。
4. 将 message edit / reroll / delete 的 revision 绑定到 MemoryNode、EventBox、PersonGraph、Canon、vector、index、source link 和 per-holder high-water mark；使用 revision / fingerprint + CAS，不回退整个角色高水位。
5. 完成 fork snapshot 的 FullBackupData round-trip、restore、branch / root deletion、旧 schema normalization 与数据上限。
6. 检查 Generation-wide / Story-wide Canon 的 generation mismatch、deactivate / delete / restore 与 nested inheritance。


## 2026-12-27：多角色私有上下文到公开导演草稿的二次隔离

在共享 Round-Robin runner 与 Story Theater 多演员接入后，继续审计 director 输入，发现“只传 drafts”本身不足以保证安全：actor 的原始响应仍可能包含 backstage / mind-weather / mini-theater / affinity / private tags。现已加两层约束：

1. actor prompt 增加 public-draft guard：仅输出当前场景中可观察的动作、台词和公共变化；私人记忆可以影响选择，但不得直接作为共享草稿内容。
2. 新增 extractStoryTheaterPublicDraft，在把 actor response 交给 director 前只保留 story / scene blocks；递归深度处理 private tags，嵌套 private block 全部移除，未闭合 private block 从开口处起 fail closed。只含 private content 的 actor draft 不进入 director。
3. actor-private Worldbooks 只进入其 owner 的 compilePayload；director 只拿所有演员共同挂载且 ID / title / content 完全一致的 books。相同 ID 但内容不同不能被视为 shared.
4. Runner 在 private context preparation 完成后再检查 AbortSignal；取消发生在 memory / worldbook 读取期间时不启动新的模型请求；draft batch 被 abort 时不执行 orchestration / callback / dispatch。

新增测试覆盖 public draft redaction、nested / unclosed / same-name nested private tags、private-only draft、private Worldbook 隔离、同 ID 不同内容拒绝共享、prepare 阶段 abort。当前 PR HEAD 与 CI 以最新 GitHub 状态为准；Run #705 正在验证 17a915e...，其后 docs / code commits 必须再核对是否触发新 run。


## v1.0.5｜2026-12-27：角色知情、Round-Robin 与 fork-time snapshot 边界

### 已落地的实现基础

- [x] 从 SullyOS 原生 GroupChat Round-Robin 中提取通用 runner：成员私有上下文隔离、并行草稿、draft-only orchestrator、speaker-only callback context、调用方自主管理 dispatch。
- [x] GroupChat 已切换到 shared runner，保留原生 parser / timeline / callback / persistence。
- [x] Story Theater 多角色路径使用每个 actor 独立上下文与 private memory recall；director 只接收 public history、public scene context 和各 actor draft。
- [x] actor transcript 按 message-level recipient stamp 过滤；director 只看 public_story；用户侧推进标注为生成指令，不自动等同角色知情。
- [x] Story Theater 增加逐轮 audience / acquisition 控制：unknown（默认 fail closed）、public_story、recipients；participant / seen / heard / overheard / reported / inferred；reported 必须绑定合法 teller。
- [x] affinity input / awareness reminder 按 actor 隔离；director 不接触原始 affinity inputs。
- [x] PersonGraph / StoryCanon 无来源人工记录只在 parent-tip fork 时进入新 snapshot；历史 floor fork fail closed，不使用墙钟时间推断故事时间。
- [x] nested forks 继承已冻结 snapshot；root archive 删除后 PersonGraph snapshot 仍可作为 recall base。
- [x] 回归测试覆盖 Round-Robin 私有上下文隔离、transcript audience 隔离、manual record tip gate、root deletion。

### 明确边界与后续

- 当前 knowledge audience 是整条 assistant message 级别；一条回复包含多个事件或不同受众时，需要 event-level segmentation。
- User-side instructions 仍会进入角色 prompt 作为场景指令，但不被当作角色已知事实；后续可增加更细的“导演指令 / 角色台词 / 公开叙述”分层。
- 多角色 Story Theater 使用 N 个 actor draft + 1 个 director call，成本高于单次生成；应继续评估并发限制、token 统计和失败降级，不得为了省请求重新合并 private contexts。
- Source-less manual records 在历史 floor fork 时不纳入新快照；如用户未来需要在任意历史楼层准确定位人工事实，必须为它们增加明确 revision / branch baseVersion，而不是用 createdAt / wall clock 猜测。
- 当前 PR HEAD 的完整 CI 尚待最新 Actions 结论；浏览器 / Android 实机验收仍按用户决定暂缓。


### CI 纠错补记（2026-12-27）
- Run #705 / SHA 17a915e... 发现 utils/storyTheater.ts 仍残留旧 extractor 代码尾巴，导致 TS1128 / TS1005；已由 be8f5e6... 删除，并核验只保留一份 balanced-tag extractor。
- Run #710 / SHA be8f5e6... 正在执行；只有该 run 全部通过后，才能将本轮多角色公开草稿与 Worldbook 隔离标为 CI 通过。


## 2026-12-27：Reroll message revisions 已进入 source provenance

- Central Story Theater message 初次保存标记 theaterRevision=1；reroll 时 CAS 校验当前 revision 后递增。
- Mirror message 继承相同 revision；reroll 会删除旧 mirror 并创建新 ID，重新计算 recipients / audience / acquisition / teller，确保被撤销 recipients 不再留有旧 mirror，仍获准 recipients 也获得新的 message ID 进入后续 high-water processing。
- MemorySourceRef 新增 sourceRevision，central thread 与 real-time companion mirror provenance 都写入 revision。
- replaceStoryTheaterReply 现在在一个 messages transaction 中验证 central / mirror content、revision、mirror map 与 holder identity；新 mirrors 全部成功后才更新 central map。
- Run #724 对基础 reroll audience reconciliation 全绿；Run #734 类型检查 / 脚本语法 / 回归测试全绿但 build 当时仍在运行；Run #737 正在验证 sourceRevision、fresh mirror IDs 与 revision CAS 的完整扩展。
- 仍未完成：旧 MemoryNode / EventBox summaries / vectors / links / daily archive 的 supersession / re-extraction。不得将 sourceRevision 已写入 sourceRefs 误说成旧派生记忆已自动撤销。下一步以 sourceRevision + sourceRefs 做局部失效和重建，绝不回退全角色 high-water mark。


## 2026-12-27｜Revision-aware EventBox recall 第一阶段

已把 sourceRevision gate 从向量 / BM25 候选层延伸到最终 prompt formatter：命中节点、置顶节点、EventBox summary 与 live members 都必须通过同一来源 revision / fork-prefix 规则。自动压缩与手动重整生成的 summary 均聚合完整 sourceRefs；多来源冲突 revision 不做“择新”，而是整体 fail closed。EventBox 容器使用独立的粗范围 gate，具体成员仍逐条核验来源。Story Theater actor / mask prompt 不再注入无来源 revision 的全局 RoomPlate。

这一阶段是**召回安全边界**，不是完整派生记忆撤销。旧 MemoryNode、Vector、BM25 index、MemoryLink、RoomPlate 与 Daily Archive 尚未统一 source supersession / re-extraction。下一阶段按 sourceRefs 建依赖索引，局部失效与重建；不回退全角色 high-water mark；Daily Archive 必须尊重 archiveChoice。旧 summary 只要含一个失效来源就整体停用，后续再按有效成员局部重建。

CI 状态必须以最新 HEAD 对应的 Actions 为准：#746 因自动压缩变量引用错误失败，#747/#748 验证中间修复，#749 验证当前 HEAD `544afa1811090270c779ae3bc0c469ec54ed2458`。任何较早 SHA 的结果不得代替最新 HEAD。


### 2026-12-27 补充核验：summary provenance 必须完整

后续审查发现，仅聚合“存在的 sourceRefs”仍可能产生不完整 allow-list：如果一个故事 EventBox 成员缺少 sourceRefs，而另一个成员有有效 revision，简单跳过缺失项会让混合摘要看起来像全部来源都有效。已进一步收紧：

- `mergeSummarySourceRefs(sourceNodes, requireCompleteProvenance)` 在 scoped EventBox 中要求每个原料节点都有非空 sourceRefs；任一成员缺失来源 refs 时返回空 refs，完整摘要因此 fail closed。
- 自动增量压缩同时聚合 archived / live 原料与 previous summary 的来源 refs。旧 summary 自身没有可验证 refs 时，不会靠部分 archived refs 伪装为完整来源。
- 手动重新整合不使用旧 summary 内容，只从实际参与的新原始成员构建 refs；任一 scoped 成员缺失 refs 同样生成空 refs，不能获得召回许可。
- 新增 `eventBoxRegeneration.test.ts` 用例：一个成员有有效 sourceRevision、另一个成员缺失 sourceRefs 时，summary.sourceRefs 必须为空，`canRecallMemoryStoryScope` 必须拒绝该摘要。

最新功能提交：`51cef774bc24da93ccd64e40b93c2e86c96c7bd1`；回归测试提交：`ede9ff9633a6cf073ae11dcb72b5bee851b658b5`。Run #751 验证 SHA `51cef774...`，最新测试提交还需对应后续 Actions run 验证。Run #746 的 TS2304 错误已修复；Run #747（SHA 9efb8c4...）已 success。Run #748 / #749 / #750 / #751 仍需按各自 SHA 核验最终结论。

这一规则是 fail-closed 安全措施，不会自动补造旧来源。旧 EventBox summary / member provenance 不完整时，必须由后续受控重提取或用户审核修复，不能自动继承最新 revision。


## 2026-12-27｜中央消息 revision 权威核验

新增按 sourceRefs 精确读取中央 Story Theater 消息的 snapshot。MemoryNode 只有在中央消息仍存在、branch/theater 身份吻合、当前 theaterRevision 与 sourceRevision 相等时才可召回。多路检索、冷启动 fallback、BM25 / 本地向量候选、rumination 与最终 formatter 均有 revision gate；故事来源校验失败时 fail closed。手动编辑楼层已从单纯 updateMessage 改为复用原子化 CAS 替换，revision 递增并重新生成获准角色镜像。

这仍是召回时拦截，不是存储层 supersession。MemoryNode / Vector / BM25 / MemoryLink 的物理失效、RoomPlate 来源追踪、Daily Archive archiveChoice、EventBox 多来源局部重建仍未完成。下一步应在最终 formatter 近注入时刻刷新 snapshot，以缩小检索与注入之间的并发窗口，再实现局部依赖失效；不回退全角色 high-water mark。

提交：`d00bb3a`、`ce36381`、`51bd62c`、`cad26b3`、`5ed16cc`。Run #756 的完整绿灯对应 SHA `51bd62c...`；Run #757 对 SHA `cad26b3...` 的测试失败为 fixture recipient ID 冲突，已用独立 ID 修正并由 Run #758 验证。最新 HEAD 的最终状态以对应 Actions 结论为准。


## 2026-12-27｜最终 prompt 时刻 revision refresh

在最终 formatter 阶段重新读取当前命中的中央剧情消息 revision，而不是完全依赖检索阶段 snapshot；同时重读当前 MemoryNode 行，过滤检索期间被删除或更新的节点。候选范围仅限命中、置顶和命中 EventBox 成员的来源 ID。新增 formatter 回归测试并纳入 CI。

该步骤缩小了检索与注入之间的竞态窗口，但不能在整个 LLM 请求期间锁住用户数据；后续仍需以 revision CAS、局部 supersession 与撤销/重建处理并发写入。旧节点、向量、链接、RoomPlate 和 Daily Archive 的完整生命周期仍未完成。


### CI 核验补记（2026-12-27）

Run #764（52081472197）对 SHA `258e1cb...` 的 TypeScript、脚本语法、指定回归测试（含 final formatter revision refresh test）与生产构建全部通过。后续文档 HEAD 的验证仍以它自己的 Actions run 为准。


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


### Fork snapshot source-boundary enforcement

- `copyMemories()` only copies source-backed nodes when every sourceRef belongs to the parent Story/Branch, matches the node Generation scope, and points to a message inside the verified copied prefix. Mixed or out-of-prefix provenance rejects the entire node rather than partially stripping its dependencies.
- Historical forks exclude source-less MemoryNodes even when an old archive lists them; at-tip forks may retain explicitly selected source-less records.
- Copied nodes rebase `sourceRefs` and `storyScope` to the child branch and mapped child message IDs, remap `sourceId` links, and rebuild `sourceDependencyKeys` including generation-aware and wildcard aliases. This keeps child snapshots independent when the parent branch is later deleted.
- Regression coverage verifies source-less historical exclusion / at-tip inclusion, copied-prefix provenance, child-vs-parent source index lookup, and parent deletion not invalidating the child's independent snapshot.


## RoomPlate provenance P0 — implementation in progress (2026-12-27)

The initial end-to-end provenance path is now implemented on the integration branch:

- Each PlateEntry can carry exact sourceMemoryIds; legacy entries without IDs remain explicitly unknown.
- PlateMaterial carries per-line source IDs. Local prompt generation and Cloud Worker jobs use the same representation.
- Per-room allowlists reject fabricated and cross-room IDs from LLM output. Cloud results return the whitelist so the client can independently validate it.
- EventBox summaries, guarded digestion submissions, ordinary MemoryNode consolidation, and bootstrap materials now carry actual source IDs.
- Story source invalidation removes dependent entries from room_plates in the same IndexedDB transaction; hard deletion removes directly dependent entries atomically.
- Plate writes re-check referenced nodes in the same transaction, preventing stale snapshots from resurrecting invalid facts.

Added regression coverage includes mixed-source invalidation (one invalid source removes only that dependent fact), unrelated and legacy entry preservation, stale-write protection, hard delete, whitelist enforcement, cloud round-trip and superseded input exclusion.

Not yet complete: CI on the exact latest head; audit any direct plate writes outside mutatePlate; test user edits/undo/restore and all non-Story source types; verify final prompt assembly and cloud result replay under concurrent invalidation; confirm worker bundle and production build. Keep PRs Draft / Unmerged until all checks pass.