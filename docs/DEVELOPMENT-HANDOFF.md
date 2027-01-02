```text

# SullyOS 二次开发｜当前权威交接状态
# 更新日期：2026-12-28

本文件后续章节保留项目长期需求、历史设计决策和功能说明。若后续章节中的旧分支、PR、SHA、CI 状态与本节冲突，以本节和 GitHub 实时状态为准；旧状态仅作历史记录，不可当作当前状态。

==============================
一、仓库、PR 与当前验证状态
==============================

仓库 / 用户 Fork：
https://github.com/YSND1/SullyOS

PR #2（Core）：
https://github.com/YSND1/SullyOS/pull/2
- 分支：review/memory-story-core → master
- HEAD：01e22111d43a32603ba2ab6c0fca30b9833124ef
- 状态：Open / Draft / Unmerged
- 该 SHA 的 PR 自动标签、记忆与剧情核心回归测试、类型检查均成功。

PR #1（原始总集成参考 PR）：
https://github.com/YSND1/SullyOS/pull/1
- 分支：feat/memory-organizer → master；状态：Open / Draft / Unmerged；HEAD：a196ce7afbac667777881f5754b81332e249758c。
- PR #1 仅作为原始总集成参考，不是本轮实际开发分支；当前代码工作以 PR #3 为准，PR #2 是其 Core 堆栈基线。

PR #3（Integration）：
https://github.com/YSND1/SullyOS/pull/3
- 标题：Review 2/2: UI, docs and integration。
- 分支：review/memory-story-integration → review/memory-story-core
- 最新功能代码提交：`a77046393f4bf40330cbc06d493246d61a98de78`（图片轮次幂等持久化抽取与故障注入测试）；本节文档刷新会再产生一个 handoff-only 提交，精确 PR HEAD 以 GitHub 实时查询为准。
- 本次 handoff 刷新前：120 commits、80 changed files；刷新提交后预计 121 commits、80 changed files。
- 状态：Open / Draft / Unmerged；GitHub 返回 mergeable=false、mergeable_state=dirty。
- 相对 PR #2 当前 HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef`：diverged，刷新前 ahead 120 / behind 119；本节文档提交后 ahead 121 / behind 119，merge base `f622ae139f7ea733cb11215932bfa2875942510f`。PR #3 base SHA 快照仍停在 merge base；PR #2 当前 head 已前进。不能把 merge-base 当成当前 base tip。
- 不得直接合并 PR #3；先保护 PR #2 Core，再制定 rebase 或选择性移植方案。
- GitHub 当前返回 40 条 review threads，40 条均为 unresolved。源码逐条复核显示：35 条已有当前代码修复或安全缓解；#19、#20 因部署路径已移除而过时；#15 已抽取幂等保存 helper 并加入两种故障注入测试；#16 角色专属 sealed summary 仍未实现；#32 是第三方授权与许可证政策边界。上述代码复核分类不等于 GitHub thread 已关闭。
- CodeRabbit 对该 base branch 的 review 被跳过；不能把 skipped 当作通过。
- **PR #2 / PR #3 文件重叠矩阵：** PR #2 当前 diff 为 99 个文件，PR #3 为 80 个文件；共同修改 36 个文件，PR #2 独有 63 个，PR #3 独有 44 个。主要重叠热点包括 `StoryTheaterSession.tsx`、`MemoryPalaceApp.tsx`、memory palace `db / organizer / overwrite / roomPlateCore / roomPlateCloud`，以及 `storyTheater / storyTheaterArchive / storyTheaterReply`。PR #2 独有的核心依赖包括 `hybridSearch / pipeline / storyScope / storyEpistemic / storyPersonGraph / storyProvenance / vectorStore`；PR #3 独有部分主要是 Branch World Index、Compass、Canon、Person Graph、Timeline、Memory Organizer UI 与文档/上游同步工具。
- **集成策略：** 两个分支从同一 merge base 分别演进，比较区间内没有共享 commit；PR #3 不是可直接 fast-forward 或整段 cherry-pick 的普通 stacked PR。不要把 120 个 PR #3 commits 整段 rebase/cherry-pick 到 PR #2。推荐以 PR #2 当前 HEAD 为基线建立新的 integration branch：先移植 PR #3 独有 UI/docs 文件，再逐个审查 36 个重叠文件，只移植与 PR #2 core API 兼容且经测试证明必要的改动；RoomPlate / Recall / Story Theater 数据层以 PR #2 的已验证 core 为基线，避免重复实现覆盖。

CI：
- PR #2 的 SHA `01e22111d43a32603ba2ab6c0fca30b9833124ef`：PR 自动标签、记忆与剧情核心回归测试、类型检查均 completed / success。
- PR #3 最新功能代码提交 `a77046393f4bf40330cbc06d493246d61a98de78`：Actions workflow runs 为空，combined status 也为空；本节文档刷新提交也未触发 workflow。PR #3 当前 HEAD 没有 CI 结果，不能报告通过。
- 通过 Git Data API 与 GitHub Contents API 提交均未观察到 workflow 自动触发。当前 typecheck workflow 仅监听 pull_request；本会话无法通过现有 GitHub Connector 触发该事件。后续需由正常 Git 凭据的本地 push 触发验证；不得把 PR #2 或旧 SHA 的绿色结果借给 PR #3。
- 历史 SHA `ff5c1748ca66ad0b6fac265a48ef1b5ee49ccbe8` 的类型检查失败，报错是 RoomPlate 云端合并参数缺少 room 字段；后续代码已调整签名，但当前 HEAD 尚无 CI 证明修复有效。

本轮代码审查（2026-12-28）：
- Memory Organizer：当前代码在 hybridSearch 中先按 Story / Generation / Branch / 来源修订过滤节点与向量候选，再执行本地向量 Top-K；带 storyScope / epistemicAccess / sourceRevisionSnapshot 时不走不具备同等白名单能力的远程向量 RPC。BM25 使用同一过滤后的 searchableNodes。此为源码核验，不代表当前 HEAD 已通过 CI。
- 图片部分保存：Story Theater 已将图片轮次持久化抽取到 `utils/storyTheaterImagePersistence.ts`，保留稳定 `theaterImageTurnId` / `deliveryId`、精确附件描述匹配、`saveMessageOnce` 重试，以及中央楼层和角色镜像各自的幂等键。新增 `utils/storyTheaterImagePersistence.test.ts`，覆盖第二张图片写入失败、完成标记写入失败两种故障注入与重试去重；测试尚未运行，待 CI 验证。
- sealed summary / 角色专属摘要：当前 storySummaryBoxes 的摘要注入仅在没有 actors 时启用；多角色剧情为避免全知摘要泄漏而排除该摘要。当前未发现按角色持有人隔离的 sealed summary 结构，归档前情连续性仍是未完成项。
- RoomPlate：新增提交 `0cbe6b5` 将“模型输出是否至少有一条被接受”与“快照后本地新增 born entries”分开判断，避免 born entries 使全拒绝结果伪装成成功；现有 roomPlateCloud 回归用例覆盖来源全部缺失的情况。该测试尚未在 PR #3 当前 HEAD 的 CI 中运行。
- upstream-sync：当前 workflow 已是手动 workflow_dispatch、contents: read、checkout 不持久化凭据；脚本只在验证工作区准备候选，不推送、不部署。旧 review 中针对自动发布权限的部分意见需标记为过时，而不是继续按旧版本描述。
- 其他已在当前代码中找到对应实现的 review 点包括：分支世界索引按 root 过滤、分支世界字段级事务 patch、语义检索结果回到当前权威记录、按用户选择过滤角色世界书、重写保留剧情知情 stamp、事件图按可见节点过滤、导入 RoomPlate 来源 ID 重映射、硬删除后同步门牌 UI 事件。仍需按每条 thread 的原始问题核对测试与边界后再关闭。
- 当前文档旧段落仍含历史 PR #1 / 旧 SHA 记录；这些章节只作历史，不可覆盖本节的当前状态。

下一步：
1. 制定 PR #3 对齐 PR #2 当前 head 的 rebase / cherry-pick 方案；在完成前不合并。
2. 为 Story Theater 图片部分保存增加逐步故障注入测试，并验证中央楼层、镜像、blob 和 retry marker 的一致性。
3. 设计并实现角色专属 sealed summary：摘要必须带持有人、来源范围、修订版本和失效传播；不能简单把全局摘要重新注入多角色上下文。
4. 逐条核对 40 条 review threads，更新 resolved 状态或记录仍未解决原因。
5. 通过可触发 Actions 的提交路径运行 PR #3 类型检查、记忆/剧情回归、构建；当前 HEAD 未验证前不得标记通过。

当前工作纪律：
- PR #2、PR #3 都保持 Open / Draft / Unmerged；不得合并，不得改 Ready。
- 不推上游仓库；只开发 YSND1/SullyOS Fork。
- 不伪造本地测试、CI、浏览器或 Android 验收。
- 本机网络曾无法解析 github.com；当前通过 GitHub Connector 进行远端代码审查，并通过 Git Data API 提交了 RoomPlate 修复。未确认本地 clone，也未运行本地 pnpm 测试。
- 每次提交后核对 branch HEAD、diff、workflow runs 和 check-runs。

==============================
二、2026-12-27 完整备份真实数据审计
==============================

用户上传的主测试样本：
Sully_Backup_full_2026-12-27.zip

只读检查结果：
- ZIP 共 266 个条目，压缩文件约 78.4 MB，解压内容约 265.4 MB。
- manifest 中每个 store 的分片数和记录数均与实际 JSON 分片一致。
- 33,485 条聊天消息；2,826 个记忆节点；780,283 条记忆关联边；351 个事件盒。
- 4 个 RoomPlate，合计 39 条旧版门牌认知，分布在四个房间；这些旧条目均没有 sourceMemoryIds，必须按 legacy/unknown provenance 保留，不能伪装成已核验来源，也不能因缺少来源字段而全部拒绝。
- 14 个 Story Theater、14 本 Worldbook；Story Theater 消息使用 story-theater:<id> 作为独立会话范围，不能误判成不存在的角色 ID。
- 2,825 条向量索引记录；所有 byteOffset/byteLength 均在 memory_vectors.bin 范围内，区间无重叠。
- 780,283 条 MemoryLink 的 sourceId / targetId 均能在节点集中找到。
- 发现两处 EventBox 成员引用残留：一盒摘要有效、归档成员中有两个已删除 ID；另一盒摘要和两个 live 成员均缺失。导入时应只清理有效盒子里的失效成员引用，摘要缺失的盒子仍须拒绝。

根据这份真实备份暴露的结构形态，已在 PR #3 增加回归覆盖：
- 旧版四房间 RoomPlate 导入：缺少 sourceMemoryIds 时保留 unknown provenance。
- 有效 EventBox 的失效成员引用被清理，剩余有效成员和摘要继续导入。
- 摘要节点缺失的 EventBox 仍然被拒绝。
- 导入结果新增 prunedEventBoxReferences，仅统计最终保留下来的 EventBox 中被清理的引用。

本轮使用的测试数据为从备份结构抽象出的合成、无个人消息正文 fixture；没有把原始私人聊天正文复制进测试，也没有修改用户上传的 ZIP。

==============================
三、最近实际提交
==============================

PR #3 最近提交（按时间顺序）：
- ec44b1c12fc042dfe3fd286afba4a43e7eca2cd3 — 测试旧版完整备份 RoomPlate 的来源缺失兼容。
- 6816657c9b59e10124c7bddbd34dd7922c68e4fd — 导入时清理失效 EventBox 成员引用，保留其余有效盒子成员；同步更新 UI 和测试。
- bbea11fe10d1de44d17679203aa3f5d3976e66a6 — 只统计最终保留 EventBox 的失效引用数量。
- 7a45d94c867176d3e85e01bbcb3925bccb54094d — 测试摘要缺失的 EventBox 仍然拒绝。
- da6087756ad79acf972f02c5fced21e259fa1631 — 修复聊天消息同步到 Story Theater 时的目标楼层插入时间，并初始化 theaterRevision=1。

已解决的 review threads：
- Chat.tsx：目标楼层时间排序；原始聊天时间仍写入 sourceTimestamp。
- Chat.tsx：新导入楼层初始化 theaterRevision=1；saveMessageOnce 对已存在 deliveryId 不覆盖旧 metadata。
- BranchWorldIndex：按所属 root 的世界分类 / 标签配置筛选和保存。
- StoryTheater：分支世界资料通过事务内字段 patch 保存，不再用过期完整对象覆盖。
- Memory Organizer：默认严格 Story / Generation / Branch 召回隔离，旧 sharedWorldlines 放宽状态会被收紧。
- RoomPlate：来源 remap、局部覆盖来源清理、删除后的 UI 更新事件、云端全来源拒绝保护、重复文本来源持久化、extraMaterial 正文与来源 ID 对齐。

仍未解决的 28 条 review threads 必须逐条对照当前 HEAD 核验，不可只因代码有相似修改就批量关闭。

==============================
四、下一步执行顺序
==============================

P0：
1. 触发并完成 PR #3 当前 HEAD 的类型检查、记忆与剧情回归测试、workers / production build；所有失败按当前 SHA 修复。
2. 保护 PR #2 Core：核对 PR #2 分支与 PR #3 base 的实际 refs，制定 rebase 或 cherry-pick 方案；不要合并 PR。
3. upstream-sync 已降级为手动、只读候选验证：无 schedule、无写权限、checkout 不持久化凭据、候选脚本无 push、无 Pages 部署。下一步若要恢复自动发布，必须另建可信发布 job；在此之前不得将它称为自动更新器。
4. 继续审查剩余 RoomPlate 路径：导出、覆盖、云端、合并、来源语义和 overflow 恢复队列；确认无静默数据丢失。
5. 继续检查人物知情隔离、forkFloor / ancestor cutoff、story-scope filtering 和向量召回前过滤。

P1：
6. 已修复 StoryCanon 旧搜索结果覆盖当前记录及编辑按钮不进入编辑模式；StoryPersonGraph 保存失败不再清空新增表单；继续完成 StoryTheater graph version 并发保护。
7. 已修复虚构剧情重写时丢失角色知情 stamp、演员请求越过用户已选世界书范围、角色面具单人模式无法选取其角色卡世界书；继续检查图片消息部分提交恢复、摘要连续性和 sealed summary 恢复。
8. 更新 DEVELOPMENT-HANDOFF 和第三方许可证 / 授权记录；历史状态必须明确标记为历史。

P2：
9. 审查剩余 CodeRabbit findings；每条都要验证是否仍成立，再修复或说明不适用。
10. 完成统一回归集后，才进行浏览器和 Android 实机验收。

用户原则：不需要每一步询问。能根据现有源码、测试、备份结构和已确认产品原则决定的工作直接推进；只有真实产品歧义或需要用户提供权限 / 本机操作时才停下来询问。

==============================
以下章节为项目长期需求与历史功能记录；其中旧 PR、分支、SHA 和 CI 状态仅供历史追溯，不代表当前状态。
==============================

==============================
二、最高优先级：用户真正要做的产品
==============================

这是一个基于 SullyOS 的剧情与记忆管理系统二改项目。

核心目的：
让复杂剧情、主线、分支世界、不同人生世代、人物身份、记忆来源、时间线、事件关系和跨世界记忆能够安全地组织、检索、导入、编辑、追踪和管理。

不是单纯做一个世界生成器，也不是简单地增加几个标签。

用户最重要的需求包括：

1. 分支世界索引：
   - 识别用户设置的剧情转场关键词；
   - 命中后先提示用户是否进入新的分支世界；
   - 不能仅因为普通提到“梦境”“罗盘”等词就自动触发；
   - 分开管理主线、分支、平行世界、临时角色扮演和其他世界；
   - 记录分支从哪条主线、哪一层、哪个剧情位置分出；
   - 能查看、进入、返回、暂停、管理和删除分支；
   - 分支需要保留稳定的 rootId、forkFloor、分支身份等关系。

2. 造梦罗盘：
   - 它本质上是一个世界导航器。
   - 既要能查看、搜索、筛选、选择、进入和管理已有世界；
   - 也要能主动创建和配置新世界；
   - 创建时支持世界观、世界名称、身份、参与者、记忆权限、身份生成方式、角色视角、世界权限、结束权和返回主线规则；
   - 不能把罗盘设计成单纯生成世界的向导；
   - 需要复用现有成熟功能，不要重复造一套平行实现。

3. 剧情关键词搜索：
   - 可以跨主线和分支定位剧情；
   - 能根据关键词、人物、世界、状态等信息筛选；
   - 搜索结果必须能跳回相应剧情原文；
   - 不能让跨分支搜索错误地混淆来源。

4. 状态栏与人物状态：
   - 状态变化能够追踪；
   - 支持用户添加、编辑、移除状态标签；
   - 保留状态变化历史；
   - 人物状态与分支世界关联，不应误写入主线。

5. 时间体系：
   必须把以下几种时间分开：
   - Recorded Time：聊天内容被现实记录的时间；
   - Story Time：剧情中事件发生的时间；
   - Story Order：故事内部的先后顺序；
   - Branch Fork / Continuation：分支从主线切出的时间和承接顺序。

   不能简单用现实聊天时间覆盖故事内部时间。
   现实聊天时间是重要的核验锚点，但必须和剧情内部时间、分支承接关系一起判断。
   不能只看 AI scene_header。

6. 事件盒、时间轴和分支树：
   - 事件盒应当记录明确的成员和关系；
   - 时间轴应该能够定位原文；
   - 分支树应能够查看不同分支如何形成、承接和汇合；
   - 不同人生世代和分支不能混合；
   - 事件盒的摘要覆盖关系与节点实际归属关系必须分开；
   - 事件盒合并、拆分、重整、删除和重新生成摘要需要可靠的来源和成员约束。

7. 人物关系图：
   - 支持人物关系展示；
   - 支持跨人生世代的身份关系；
   - 支持用户编辑、合并、拆分、审查关系；
   - 支持关系来源和历史；
   - 不能因为两个人同名就自动合并；
   - 不能因为人物关系相似，就默认允许私密记忆共享。

8. 记忆宫殿导入：
   - 通过时间轴和分支树选择导入范围；
   - 支持按 Story / Generation / Branch 筛选；
   - 支持合并导入和安全覆盖导入；
   - 覆盖前必须进行 dry-run；
   - 必须展示将删除、将导入、受保护、跳过的内容；
   - 覆盖之前必须下载完整角色备份；
   - 用户确认已保存后才能执行；
   - 执行时必须再次核验数据库指纹；
   - 发现预览后数据变化必须取消；
   - 不完整来源链、未分类旧数据、跨世代事件盒、角色档案引用和关联边需要保护；
   - 不得猜测世代、来源、楼层或时间。

9. 优先复用成熟项目：
   - 搜索 GitHub、SillyTavern、已有插件和其他开源项目；
   - 先判断能否直接复用或适配；
   - 检查代码质量、类型、接口、依赖、许可证和与 SullyOS 的实际兼容性；
   - 尽量减少重复造轮子；
   - 但不能把不兼容的代码硬接进来；
   - 引入后必须检查实际调用路径、数据结构和错误处理。

10. 最终验收：
   - 功能完整后统一做浏览器和 Android 实机测试；
   - 目前没有做任何浏览器/Android 实机验收；
   - 不要把 CI 通过等同于真实用户流程验收。

==============================
三、用户对开发过程的要求
==============================

用户明确要求：

- 每次项目输出都必须附上一份完整、整合后的最新版交接命令；
- 不可以只给增量补充；
- 不可以告诉用户自己去把新内容合并到旧交接文档；
- 交接命令必须包含全部长期需求、项目目标、历史决策、当前代码状态、PR、SHA、CI、完成事项、未完成事项和下一步；
- 用户要求可以直接把整段内容复制到新窗口；
- 不要只输出“本轮改了什么”；
- 其他技术工作和修订说明用聊天文字表达；
- 用户最终要求的苏予记忆导入文件只有 SullyOS JSON 文件，不应附加其他无关文件；
- 当前二改阶段不应擅自生成无关的 JSON、PDF、文档、压缩包等；
- 用户希望先完成项目功能，之后统一做实机验收；
- 用户允许使用已有开源项目的代码，但仍需记录来源、版本、授权条件、NOTICE 和许可证义务；
- 不要以许可证名称本身作为拒绝理由，但也不要省略法律合规检查。

沟通上：
- 中文；
- 温和、直接；
- 不要让用户重复已经说明过的事情；
- 说明不确定性；
- 不要把未完成说成完成。

==============================
四、当前已经完成的主要功能
==============================

A. 分支世界基础系统

已开发或接入的主要文件包括：

- components/date/story/BranchWorldIndexPanel.tsx
- components/date/story/CompassWizard.tsx
- components/date/story/StoryBranchGraph.tsx
- components/date/story/StoryPersonGraphPanel.tsx
- components/date/story/StoryTheater.tsx
- components/date/story/StoryTheaterEditor.tsx
- components/date/story/StoryTheaterSession.tsx
- utils/storyBranchWorld.ts
- utils/storyTheaterBranches.ts
- utils/storyTheater.ts
- utils/storyPersonGraph.ts
- utils/storyTheaterArchive.ts
- utils/storyTheaterMemoryConversion.ts
- utils/storyTheaterSync.ts

已有功能包括：
- 分支世界触发词配置；
- 命中后弹出确认；
- 触发词分类型；
- 分支世界索引；
- 世界分类；
- 世界标签；
- 世界搜索；
- 分支状态；
- 分支树；
- 人物关系图；
- 主线、分支和分支家族管理；
- 通过 forkStoryBranch 建立分支；
- 保护分支原文和历史归档；
- 分支来源和楼层关系；
- 返回主线的确认流程；
- 分支状态更新；
- 角色记忆隔离和来源约束。

本轮新增的重要改动：

BranchWorldIndexPanel.tsx 增加：
- `onCreateWorld(root)` 回调；
- 世界档案区新增“新建世界”按钮；
- 可以选择主线后主动创建新世界。

StoryTheater.tsx 增加：
- `openCompassForEntryId` 状态；
- 点击索引中的“新建世界”后选择对应主线；
- 切换到 Session；
- 将需要自动打开罗盘的状态传给 Session；
- 离开 Session 清理 pending state。

StoryTheaterSession.tsx 增加：
- `openCompassWizardOnMount` 可选属性；
- `onCompassWizardOpened` 回调；
- `showCompassCreator` 状态；
- 当从索引主动进入主线 Session 时，打开 CompassWizard；
- 成功创建后调用已有 createCompassBranch；
- createCompassBranch 使用现有 forkStoryBranch；
- 成功后关闭向导并进入新分支；
- 用户取消时关闭向导。

这项新增功能直接复用已有 CompassWizard，不创建第二套世界创建器。

仍需检查：
- CI 是否完整通过；
- TypeScript 对新增 Props 是否验证成功；
- 浏览器端主动新建世界交互；
- 取消、创建失败、创建成功和快速重复点击；
- 从世界索引进入主线和分支时是否正确；
- Android 端弹窗和键盘布局。

B. 记忆整理 Prompt 系统

新增：
- utils/memoryPalace/organizerRules.ts
- utils/memoryPalace/organizerRules.test.ts
- components/memoryPalace/MemoryOrganizerRulesPanel.tsx

功能：
- 独立编辑页；
- 默认整理规则；
- 用户自定义规则；
- 保存、恢复预置、预览最终 System Prompt；
- 限制最大 30000 字符；
- 硬性安全规则由代码生成，不可被用户自定义文本覆盖。

硬性规则包括：
- 不得虚构 sourceRefs；
- 不得虚构楼层、messageId、originMessageId；
- 不得虚构现实时间和剧情时间；
- Recorded Time / Story Time / Story Order 必须分开；
- Story / Generation / Branch 必须严格隔离；
- 模型推断不能升级成用户确认；
- 不完整来源链保留待核；
- 破坏性导入必须 dry-run、备份和二次确认；
- 通用规范不能写入苏予/谢寻特定剧情事实。

已接入这些逻辑：
- extraction.ts
- eventBoxCompression.ts
- externalMemory.ts
- migration.ts
- digestion.ts
- groupExtraction.ts
- roomPlates.ts
- roomPlateCloud.ts
- roomPlateCore.ts
- amsgPlateJob.ts

云端 Worker 任务会携带提交时的 Prompt 快照，避免后台任务使用错误的 Prompt。

配置保存在 memoryPalaceConfig，localStorage key 为 `os_memory_palace_config` 对应配置，OSContext 默认值、标准化和 backup format 已调整。

C. Generation / 人生世代识别

新增：
- utils/memoryPalace/generationRecognition.ts
- utils/memoryPalace/generationRecognition.test.ts

调整：
- StoryTheaterEditor.tsx
- MemoryOrganizerPanel.tsx

规则：
- 根据用户已确认的 StoryTheater memoryIdentity 规范化 Generation；
- ID、别名去重；
- 中文“第X世”排序；
- 同一标签对应不同 ID 时，保留歧义，不自动任选；
- 只用稳定 sourceRefs、同一 branch、有效 messageId/originMessageId、confirmedBy=user 的 StoryTheater identity 自动补 storyScope；
- 不按姓名相似、日期相近和剧情相似推测；
- 不覆盖已有 storyScope；
- EventBox 只有在成员全部存在并拥有同一 Story / Generation / Branch 范围时才能自动补标；
- 混世代、无来源、缺失成员的 EventBox 保留不动；
- StoryTheater editor 已有 Generation 选择器；
- Memory Organizer reload 可安全补标遗留记忆。

D. 安全覆盖导入

新增：
- utils/memoryPalace/overwrite.ts
- utils/memoryPalace/overwrite.test.ts

调整：
- utils/memoryPalace/index.ts
- apps/MemoryPalaceApp.tsx

界面提供：
- 合并导入（默认追加，不覆盖）；
- 覆盖导入；
- 覆盖前差异预览；
- 完整目标角色备份下载；
- 用户确认备份已保存；
- 二次确认执行；
- 覆盖范围支持整个角色，或精确 Story / Generation / Branch。

范围选择器：
- 读取目标角色已有记忆；
- 读取用户已确认的 StoryTheater entries；
- 空目标角色也可以选择某一世或某一 branch；
- 切换 character 时自动重置 scope，防止旧角色范围残留。

保护机制：
- 角色档案 palaceMemoryId 引用；
- 跨 scope MemoryLinks；
- 其他世代派生节点仍依赖的 source node；
- 混合 scope EventBox；
- EventBox 缺失成员；
- 未分类旧记忆；
- 不完整来源链；
- 局部覆盖保留无世代字段的 Anticipation 和角色级 RoomPlate；
- 老备份缺少 anticipations / roomPlates 字段时，不清空目标数据；
- 不清理 DigestReport / MemoryBatch / TopicBox / chat waterline / character archive；
- 入库 nodes/boxes 必须范围匹配且依赖完整；
- 保护条件在 source chain / links / eventbox membership 间传播；
- 向量模型必须和目标模型严格一致、维度正确、Float32 有效；
- 完整 EventBox 检查；
- 预览后执行会重新读库、校验 fingerprint；
- 不一致就取消；
- 同一 IndexedDB readwrite transaction 中执行本地删除与写入；
- BM25、node changed、RoomPlate event 等更新；
- 远程向量清理使用并发批次 20，失败不影响本地数据库权威状态。

Fingerprint：
- 覆盖 MemoryNodes；
- EventBoxes；
- 向量实际字节；
- MemoryLinks；
- Anticipations；
- RoomPlates；
- character palaceMemoryId refs；
- 128-bit combined checksum（非密码学哈希，只作为预览陈旧状态守卫）。

E. MemoryLink 关联边的导出与导入

本轮重点修复：
- 备份原先没有完整导出 MemoryLink；
- 覆盖删除旧节点时会一并删除旧关联；
- 所以如果不导出关系边，导回节点后关系图会丢失。

现在：
- 新版导出有可选 `links`；
- 老版文件没有 links 也能兼容；
- 导出时只导出两端都属于该角色的边；
- 导入时两端 ID 重新映射；
- 创建新的 link ID；
- 验证链接类型、强度、自环；
- 不能跨 Story / Generation / Branch；
- 端点未导入就跳过；
- 重复边去重；
- UI 会报告恢复数量和跳过原因。

F. EventBox 成员与前后继覆盖语义

必须理解：
EventBox 的 `summaryCoveredMemoryIds` 是摘要覆盖引用，不是这个 EventBox 的实际所有权成员。

它可能：
- 包含 live node（节点被复活但仍被摘要覆盖）；
- 包含 archived node；
- 指向前序 EventBox 中实际拥有的节点；
- 多个后继摘要可以覆盖同一早期事实。

不能将 summaryCovered 当成第二个 owner。
不能因后继摘要引用前序节点，就把它的 eventBoxId 转移到后继盒子。

现有函数：
- `nodeIdsInBox(box)` 包含 live、archived、summaryNode、summaryCovered；
- `ownedNodeIdsInBox(box)` 只包含 live、archived、summaryNode；
- `hasMalformedEventBoxMembership(box)` 检查空 ID、单个列表重复、live/archive 冲突，允许 summaryCovered 与 live/archive 合法重叠。

覆盖导入和普通合并导入都已区分 ownership vs coverage。
老事件盒若唯一成员列表可以确定归属，允许补齐缺失的 eventBoxId。
不明确或冲突时不猜。

测试覆盖：
- 关系边 remap；
- 跨世代 link 拒绝；
- legacy missing eventBoxId 补齐；
- conflicting membership 拒绝；
- summaryCovered 与 live overlap 合法；
- live/archive overlap 不合法；
- Float32 向量溢出拒绝；
- EventBox 前后继；
- successor summary covers predecessor-owned nodes；
- predecessorBoxId remap；
- summaryCoveredMemoryIds remap；
- 保留正确 owner 的 eventBoxId。

G. 普通合并导入的向量安全

普通 `importMemoryPalace()` 增加：
`options: { expectedEmbeddingModel?: string }`

仅在以下全部条件满足时复用向量：
- 目标有明确 embedding model；
- 来源模型名存在；
- 来源和目标模型字符串完全相同；
- dimensions 为整数且大于 0；
- vector length 与 dimensions 匹配；
- 每个值 Number.isFinite；
- 每个值 Math.fround 后仍是有限数。

否则正文照常导入，但 `embedded=false`，不保存向量，并计入 skippedVectors。

apps/MemoryPalaceApp.tsx 会传入 `memoryPalaceConfig.embedding?.model`。
结果会向用户说明有多少向量没复用，需要重新向量化。

H. 覆盖导入的未分类记忆透明度（最新修复）

原先 scoped overwrite 会把未分类、无 StoryScope 或不属于选择范围的节点静默过滤。
现已修复：

在 `prepareIncoming()` 中：
- scoped mode 下，凡是源节点不符合 scope 的；
- 加入 skippedIncoming；
- 明确说明没有与所选 Story / Generation / Branch 完全匹配的范围标记；
- 为避免猜世代或混入其他剧情，不导入。

测试之前失败的就是这一点：
`overwrite.test.ts` line 111:
`plan.skippedIncoming.some(item => item.id === 'new-legacy')`
现在最新提交 `e34c019...` 已补上对应记录。

覆盖预览原本已有：
- 来源不完整 / 不匹配跳过数量；
- 受保护节点及原因；
- 跳过项目及原因；
因此无需再造 UI，只要让新增 skip reason 正确进入即可。

==============================
五、StoryTheater / Person Graph 后续规划
==============================

当前 StoryPersonGraph 是初步实现，未来需要继续完善：

- 人物身份关系；
- 同一人物跨世代身份链接；
- identity links 需用户确认；
- relation 类型必须清楚区分：
  same_person
  reincarnation_of
  parallel_version_of
  same_name_only

只有 same_person / reincarnation_of 且经过用户确认后，才允许按明确规则共享身份关联的私密记忆。
parallel_version_of 和 same_name_only 不允许自动共享私密记忆。

人物的 Epistemic State：
- Knowledge
- Belief
- Observation
- Awareness

需要根据说话者、实际目击、剧情日期、分支边界进行可见性限制。
不能把 cast roster 当作 actual witness。
写入阶段记录 audience/witness。
召回阶段在向量召回前进行 speaker visibility gate。
不能把某角色私人 Worldbook 全部拼进旁白 Prompt。
不能把旁白回复复制给所有演员。

Branch ancestor recall：
必须按每一层 ancestor branch 的 forkFloor 截断记忆，避免子分支读取父分支分叉之后的未来。

后续应考虑：
- 人物关系历史；
- AI 提取候选供用户审查；
- 人物关系 merge/split；
- 跨世代身份编辑；
- identity auditor；
- 人物知识状态历史；
- 证据和 sourceRef 审计；
- 记忆派生节点撤销和分支回滚。

==============================
六、旧代码复用与许可证审计
==============================

用户明确允许使用已有开源代码，尤其 GitHub 和 SillyTavern 相关项目。

用户授权是项目提供的许可信号，但不能代替正式许可证审查。

PR 中已有：
- docs/third-party-license-obligations.md
- docs/memory-feature-reuse-matrix.md

复用时记录：
- 上游仓库；
- commit / release；
- 具体复用文件；
- License；
- 用户提供的修改许可；
- NOTICE / attribution；
- 对二次分发的义务；
- 是否修改过；
- 与 SullyOS API、schema、类型是否兼容。

已有调研结论：
- Luker AGPL：包含图编辑、schema、Lens、Workbench 等概念，但它强依赖 ST sequence / swipeId / FloorState；不是直接替换方案。
- Grimoire：World/Campaign copy-on-create 和 three-way conflict 的思路有参考意义；仓库根目录 LICENSE 不明确，未直接复制。
- MemForks：不可变 commit DAG 思路可借鉴；许可证兼容性限制，未复制。
- Bragi MIT：可研究作为 pre-ranking speaker visibility gate。
- Gamentic MIT：可研究作为 write-time witness baseline。
- Kallamo v2.0.3、Serene、ChungusHub、Kataki、Pyre、Chronicler 等需要继续检查，不要仅因名字或 README 宣称就引入。
- 当前已有 Cytoscape.js 3.26 + Dagre + Cytoscape-Dagre MIT 的图可视化栈及许可证 notices。

用户希望能直接复用就复用，但每次引入都必须审查是否真正适配现有 SullyOS 架构。

==============================
七、苏予 / 谢寻的记忆整理硬边界
==============================

以下内容属于特定记忆数据，不要塞入通用 Prompt 默认规则，但整理苏予资料时必须遵守。

1. 人生世代必须明确分开：
   - 不得把第一世、第二世、第三世混在一起；
   - IF 线、梦境线、独立 branch 和主线分开；
   - 能明确承接回主线的 branch 不应被强行标为 IF。

2. “造梦罗盘骑士”不是简单 IF：
   - 它是一条能承接回主线的分支；
   - 需要保留分支承接关系。

3. 白塔造梦体验：
   - 明确属于苏予第三世；
   - 不属于第二世。

4. 错误的 1218 日期：
   - “1218 是第一世正式收为发妻 / 相府结婚日期”是 AI 编造；
   - 必须删除；
   - 不能作为纪念日或婚礼日期；
   - 不得在之后输出中继续引用。

5. 谢寻没有虐待过苏予：
   - 不得编造虐待行为；
   - 不得将错误摘要当事实。

6. 百花宴和谢府宴：
   - 是同一个事件；
   - 苏予饮酒后误入谢寻房间，并发生关系；
   - 没有依据说下药；
   - 没有依据说找太医；
   - 不得擅自补充。

7. 婚礼时间：
   - 第一世婚礼是八月；
   - 第二世正式融合后的大婚是七月；
   - 第二世早期小书童 / 影子身份参加的婚礼，与完整融合后的正式大婚不是同一事件。

8. 废弃设定：
   - 教坊司相关记忆删除；
   - 夏亦临内容删除；
   - 不要复活废弃设定。

9. 时间核验：
   - 现实聊天时间是重要核验锚；
   - 同时结合故事内部时间和事件承接顺序；
   - 不得只依赖 AI scene_header；
   - 不得把现实发送日期直接当成剧情日期。

10. 来源约束：
    - 不伪造楼层；
    - 不伪造 messageId；
    - 不伪造 sourceRefs；
    - 不伪造 timestamp；
    - 不把推测说成用户确认；
    - 事实不确定则保留待审核。

用户对苏予记忆 JSON 的最终交付要求：
只交 SullyOS JSON 文件。
修订说明、审计日志、工作进度用聊天文字表达，不要另外打包成多个文件。

==============================
八、当前 CI 历史和需要准确区分的失败
==============================

旧 CI：

1. Run 51975423966，SHA 3e941dce...：
   - TypeScript 报错：
     apps/MemoryPalaceApp.tsx 某个 addScope 把可能 undefined 的 scope 传给要求对象的函数；
   - 已修复：addScope 接受可选 scope 并做可选链判断。

2. Run 51977558011，SHA 879b590...：
   - db.ts duplicate property，MemoryLinkDB.saveMany 重复定义；
   - 查明已有 saveMany；
   - 删除重复新增版本，保留已有经过 compactMemoryLink 的方法。

3. Run 51977835864，SHA 87c7d62...：
   - 类型检查、上游脚本语法、旧的回归测试通过；
   - 后来一次查询尚在生产构建步骤；
   - 不用此记录替代更后面的完整 CI。

4. Run 51978897860，SHA f63d81...：
   - 类型检查成功；
   - 上游同步脚本语法成功；
   - 当时的回归测试成功；
   - 生产构建成功。
   - 这是最近一次可确认的全套绿色运行，但它没有包含后来加入的工作流测试范围、索引主动新建罗盘入口和最新 skip reason 修复。

5. 扩展 test list 后的失败：
   - Run 51979015438；
   - 类型检查 success；
   - upstream sync syntax success；
   - 20 个 test files，273 tests，272 passed、1 failed；
   - 唯一失败：
     `utils/memoryPalace/overwrite.test.ts`
     `replaces only the exact Story / Generation / Branch and preserves unclassified / sibling rows`
     断言 new-legacy 应出现在 skippedIncoming。
   - 最新提交 e34c019... 已补上这条行为。

6. 当前最新：
   - SHA e34c019033a034c8daa56986485b8f1c8abbfd35
   - Run 51979590924
   - 最后查询状态：TypeScript typecheck in_progress。
   - 其余步骤 pending。
   - 不能假称当前全套 CI 已通过。

CI 的回归测试文件当前包括：
- utils/storyBranchWorld.test.ts
- utils/storyTheaterBranches.test.ts
- utils/storyTheater.test.ts
- utils/memoryPalace/storyProvenance.test.ts
- utils/memoryPalace/storyScope.test.ts
- utils/memoryPalace/eventGraph.test.ts
- utils/memoryPalace/deleteMemoryNode.test.ts
- utils/memoryPalace/eventBoxRegeneration.test.ts
- utils/memoryPalace/export.test.ts
- utils/memoryPalace/overwrite.test.ts
- utils/memoryPalace/organizerRules.test.ts
- utils/memoryPalace/generationRecognition.test.ts
- utils/backupFormat.test.ts
- utils/storyTheaterMemoryConversion.test.ts
- utils/storyCanon.test.ts
- utils/storyTextSearch.test.ts
- utils/storyCanonStore.test.ts
- utils/storyCanonVectorStore.test.ts
- utils/storyCanonEmbedding.test.ts
- utils/db.storyTheater.test.ts

==============================
九、当前必须继续执行的下一步
==============================

1. 立即重新查询 PR #1 和最新 HEAD。
2. 重新查询 SHA e34c019... 对应的 GitHub Actions Run 51979590924。
3. 继续获取 job 状态：
   - TypeScript typecheck；
   - upstream sync script syntax；
   - targeted regression tests；
   - production build。
4. 若失败：
   - fetch workflow job logs；
   - 找到第一个真实失败点；
   - 不要用简单 `as any`、强制断言掩盖错误；
   - 直接修正生产代码或测试；
   - 提交到 feat/memory-organizer；
   - 以新 HEAD 再跑 CI。
5. 尤其确认本轮新增内容是否通过：
   - overwrite.test.ts；
   - export.test.ts；
   - organizerRules.test.ts；
   - generationRecognition.test.ts；
   - backupFormat.test.ts；
   - BranchWorldIndexPanel / StoryTheater / StoryTheaterSession 的新建世界接线。
6. 如果类型检查通过，等待指定测试和生产构建结束。
7. CI 绿后再做代码审查：
   - 普通合并和覆盖合并的边界是否一致；
   - EventBox summaryCovered 和 ownership 是否始终分开；
   - 关联边是否跨世代泄漏；
   - 旧备份兼容性；
   - 向量是否错误复用；
   - 删除操作是否保护角色档案引用和来源链；
   - UI 是否清楚报告保护和跳过原因。
8. 继续推进尚未完成的产品路线：
   - 人物 Epistemic State / 说话者可见性；
   - write-time witness / audience；
   - branch ancestor forkFloor recall；
   - timeline/tree 与 memory import 更深入的筛选编辑；
   - 人物关系图历史、提取审查、merge/split；
   - fork/rollback 的派生记忆处理；
   - 继续审查成熟开源项目与许可。
9. 不要把所有功能尚未完成就合并 PR。
10. 完成功能后统一进行浏览器和 Android 实机验收。
11. 用户没有授权合并 PR；除非另有明确指示，否则始终保持 Draft / open。

==============================
十、每次交接必须遵守的要求
==============================

每次 SullyOS 项目回应之后，都必须附上：
一份完整、整合后的最新版交接命令。

内容要更新：
- 仓库；
- 分支；
- PR；
- 最新 HEAD SHA；
- CI run ID；
- CI 每个步骤真实状态；
- 本轮完成改造；
- 历史失败和修复；
- 所有长期目标；
- 还没有完成的项目；
- 用户限制；
- 下一步明确执行事项；
- 苏予/谢寻专属记忆边界；
- 最终交付规范。

不要只输出“这次比上次多了什么”。
不要要求用户自己把新内容拼到旧交接命令里。
必须让一个全新的 ChatGPT 窗口拿到这段文本后，就能直接理解项目并继续开发。

当前窗口交接时最重要的一句：
最新代码已推到 YSND1/SullyOS 的 feat/memory-organizer，PR #1 仍为 Draft。最新 HEAD 是 e34c019033a034c8daa56986485b8f1c8abbfd35，最新 CI Run 51979590924 仍在 TypeScript 检查阶段。继续先核验这轮 CI，绝不可把旧 SHA 的绿色结果当成当前结果。

==============================
十一、2026-12-27 后续开发状态更新（交接版本 v1.1.0）
==============================

本节是原始交接命令之后的增量事实更新。前面第一至第十节为用户提供的原始完整交接底稿，保留其历史上下文、实现细节、失败记录、测试清单和长期要求；不得因本节存在而删除或压缩前文。若前文中的“当前状态”与本节冲突，以本节最新核验状态为准；前文 CI 历史仍作为历史记录保留，不得覆盖或改写成当前状态。

A. 当前 GitHub 状态（2026-12-27 最新核验）

仓库：YSND1/SullyOS
分支：feat/memory-organizer
PR：https://github.com/YSND1/SullyOS/pull/1
PR 状态：open / draft=true / merged=false
Base：master
最新 HEAD：bd418f0c1f81ffd724dc666444d00dffea51ae16
本轮提交说明：docs: add full copy-ready development handoff
PR changed files：106
没有合并 PR，没有把 Draft 改成 Ready。

本轮最新 HEAD 对应 Actions：
- PR 自动打标签：Run ID 52065792162，Run #533，completed / success。
- 类型检查：Run ID 52065792172，Run #533，in_progress，尚无 conclusion。
- 因类型检查仍在运行，不能宣称本轮 CI 全部通过。
- 必须继续检查 Run 52065792172 的各 job 和 logs；只有该 SHA 的全部必需 job 结束且成功，才可报告完整 CI 通过。
- 之前 HEAD 519e2fd89bf7911650bc7c70c3a78d80e22b5add 的 Run #532 类型检查和自动打标签成功，是旧 HEAD 结果，不可代替当前 bd418f0... 的 CI。

B. 交接文档的正确载体与版本维护约定

用户明确要求的交接方式，是把“完整、可直接复制到新 ChatGPT 窗口执行的 Markdown 交接命令”保存到 GitHub，并在每轮开发后更新完整版本。不是把路线图压缩成摘要，也不是只记录 PR 和下一步。

当前完整交接文件：
docs/DEVELOPMENT-HANDOFF.md
链接：https://github.com/YSND1/SullyOS/blob/feat/memory-organizer/docs/DEVELOPMENT-HANDOFF.md

本文件的版本：v1.1.0（本轮重建完整底稿后的版本）
维护规则：
1. 必须以用户原始交接 Markdown 为底稿，完整保留既有章节、功能细节、源码路径、测试名、失败修复、历史 CI、用户约束、专属记忆边界和执行步骤。
2. 每轮只在完整底稿基础上更新真实过时的“当前状态”，并在后部追加版本变更记录；历史记录不能被删除或冒充当前状态。
3. 不得为了缩短文档而把细节归纳成几个 bullet；完整交接命令的目标是让新窗口无需依赖聊天历史即可接手。
4. 不得把 docs/memory-worldline-roadmap.md 当成交接命令的替代品。它仍是详细功能路线和架构规范；DEVELOPMENT-HANDOFF.md 是完整可执行交接命令。
5. 新窗口首先阅读本文件，再核对 PR、HEAD、CI 和源代码；若文档状态与远端不符，以实时远端事实为准，并立即更新文档。
6. 每次更新必须写入新的文档版本、commit SHA、当前 PR HEAD、Actions Run ID 和真实状态。

C. 本轮实际改动范围

本轮只修改了文档，没有新增产品功能代码。
- 新建 docs/DEVELOPMENT-HANDOFF.md，提交 bd418f0c1f81ffd724dc666444d00dffea51ae16。
- 文档已重新以用户原始 773 行 Markdown 交接命令为完整底稿，并保留原有细节，再增加本节当前状态更新。
- 不得将本轮文档提交误报为 P0 功能已经实现。
- docs/memory-worldline-roadmap.md 仍为独立的路线图与架构规范文件。

D. 下一步必须执行的具体事项

1. 首先检查当前 HEAD bd418f0c1f81ffd724dc666444d00dffea51ae16 的 Run 52065792172：
   - 获取全部 jobs；
   - 等待 TypeScript typecheck 及 workflow 中其余步骤结束；
   - 若失败，读取失败 job logs，定位首个真实错误；
   - 修复后提交到 feat/memory-organizer，并重新核验新 SHA 的完整 CI。
2. 检查 PR #1 最新状态、changed files、HEAD 与文档版本一致性；PR 保持 Draft / Open / 未合并。
3. 回到产品开发，不要继续只做文档：
   - 从 P0 fork-floor / ancestor cutoff 开始；
   - 审计每条 ancestor edge 的 forkFloor / origin mapping 是否实际参与召回过滤；
   - 补充“父分支 fork 后新内容不可泄漏给旧子分支”的回归测试；
   - 再推进 revision 派生状态回滚、逐角色私有上下文、写入时 witness/audience 和 IndexedDB 生命周期审计。
4. 继续遵循原文第五节及其后 P0–P5 的优先顺序、原文全部测试清单和长期约束。
5. 每个开发批次结束后更新本文件完整版本，不得再生成缩水版或平行摘要。

E. 版本变更记录

- v1.0.0：首次建立 GitHub 交接文件；该版未充分保留用户原始交接底稿，已判定不合格，不作为后续内容基准。
- v1.1.0：根据用户上传的原始完整 Markdown 重建；保留原始交接命令全部章节和详细内容，追加 2026-12-27 当前 PR / HEAD / CI 状态、文档职责和下一步执行清单。
- 本次代码提交：bd418f0c1f81ffd724dc666444d00dffea51ae16。
- 本次 PR HEAD：bd418f0c1f81ffd724dc666444d00dffea51ae16。
- 本次 CI：Run 52065792162 自动打标签 success；Run 52065792172 类型检查 in_progress（截至更新时）。

==============================
新窗口接手时的最高优先级指令
==============================

先读取本文件全部内容。不要只读本节摘要。随后立即查询 YSND1/SullyOS PR #1、feat/memory-organizer 最新 HEAD 和该 SHA 的 GitHub Actions。确认 CI 结果后，继续 P0 fork-floor / ancestor cutoff 的真实源码审计和实现。不要合并 PR，不要结束 Draft，不要把文档工作说成功能工作。所有原有用户要求、技术边界、历史事实、测试清单和苏予 / 谢寻记忆约束均继续有效。

```
==============================
本轮交接更新｜2026-12-27
==============================

### 本轮实际远端核对
- PR #1：Open / Draft / 未合并；feat/memory-organizer → master。
- 本轮开始时 PR HEAD：ce13eb5692297a2033ab6dd88c4254bac3bfa906。
- 该基线完整 CI：Run 51948025091 成功，包含类型检查、上游脚本语法、剧情分支与记忆来源回归测试、生产构建。
- 本轮修改后代码：44431928712713ddc7d57156796160349a564946（Epistemic 访问记录运行时 fail-closed 校验）；98949f2c1da79419fd4e7f5c28cab832a2f15af6（新增畸形持久化记录与 requester cutoff 回归测试）。
- 98949f 查询时没有对应 Actions run，最新改动尚未 CI 验证。

### 本轮实现
- 对 StoryEpistemicRecord 的 kind / acquisition / audience / reviewStatus / status 使用封闭枚举运行时验证。
- 校验 recipientPersonIds 必须为稳定 ID 数组。
- 校验 createdAt / updatedAt 为有限非负时间戳。
- 校验 sourceFloor 为非负安全整数。
- 校验 requester perspective、完整 Story / Generation / Branch 和 ancestor cutoff。
- 对畸形持久化 / 导入数据统一 fail closed，避免 TypeScript 类型声明被误当作运行时数据可信保证。
- 更新 docs/memory-worldline-roadmap.md 至 v1.0.2，记录真实基线 CI、提交 SHA、验证状态和下一步。

### 下一步执行
1. 独立确认最新 SHA 的 GitHub Actions；若没有触发，检查工作流事件和授权的触发手段。
2. 对 StoryPersonGraph、StoryCanon、MemoryNode 三种数据源补真实集成测试，确认每条数据的 holder / audience / identity / fork cutoff 不被遗漏。
3. 为 PersonGraph / Canon 加入已验证的祖先 fork-prefix 来源过滤，不能只凭 ancestor branch ID 读取父分支未来事实。
4. 将 SullyOS GroupChat 原生 Round-Robin / public-only orchestration 适配 Story Theater；逐角色私有上下文不能合并进一个共享 Prompt。
5. 继续审查消息编辑、重生成、删除对派生记忆、EventBox、Canon、PersonGraph、向量、索引和高水位的 revision 级失效。禁止粗暴回退角色级 HWM 或删除混合来源事实。
6. 保持 PR Open / Draft；不做浏览器 / Android 实机验收，直到核心功能和统一测试集准备好。
7. 每轮直接更新本文件与唯一长期路线图，不创建平行交接文档。

### CI 覆盖修正（2026-12-27）
- 检查发现 typecheck workflow 的剧情 / 记忆回归测试命令此前未包含 utils/storyEpistemic.test.ts。已在 .github/workflows/typecheck.yml 中加入该测试，避免新测试只存在但未进入 CI。
- 工作流修订提交：0d12d2926226c6e012a15b841fa9facdc8347fdb。
- 此提交应触发 pull_request 检查；需继续轮询该 SHA 的 Actions 结果，并核实测试步骤实际执行。


### 最新 CI 轮询（2026-12-27）
- Workflow run: 52069476095（#574），event=pull_request，checkout SHA=54f05fd5e46339dc737eeacbd9673c97a7feac7f。
- 当前最近状态：in_progress；依赖安装已成功；TypeScript 类型检查仍在运行；上游脚本语法、剧情 / 记忆回归测试（现已包含 utils/storyEpistemic.test.ts）和生产构建尚未开始。
- 不得将 queued / in_progress 说成通过。代码改动对应的 CI 仍需最终轮询并在失败时修复。
- 本次路线图状态补记提交：e2ff91ebac7c128c09270c2171fa6a15dac6e4ec。


### 最新远端状态覆盖｜2026-12-27 14:xx +0800

- PR #1 当前 HEAD：0ee740ea73317c94c8b306453be8a92d0a1d2cac；状态 Open / Draft / 未合并；Base master。
- 最近一轮包含本次功能代码与 CI workflow 的验证目标 SHA：54f05fd5e46339dc737eeacbd9673c97a7feac7f；Run 52069476095（#574，pull_request）。
- 最近轮询：Run in_progress；产品代码类型检查 job in_progress；依赖安装成功；TypeScript 类型检查仍在运行；上游同步脚本语法、剧情 / 记忆回归测试、生产构建均 pending。
- 该 Run 的 checkout SHA 54f05... 是本轮功能代码和 workflow 更新后的代码树；后续提交 0ee740... 只更新交接文档，不改变产品代码或 workflow。仍需等 Run 结束，并核对所有步骤。
- 本轮功能代码提交：44431928712713ddc7d57156796160349a564946、98949f2c1da79419fd4e7f5c28cab832a2f15af6。
- CI 覆盖修订：0d12d2926226c6e012a15b841fa9facdc8347fdb，已将 utils/storyEpistemic.test.ts 加入回归测试命令。
- 最新长期路线图版本：docs/memory-worldline-roadmap.md v1.0.2；当前唯一完整交接命令仍为本文件。
- 代码审计下一项：PersonGraph / StoryCanon ancestor visibility 必须使用已验证 forkOriginKeys / source origin identity，不可只按 ancestor branch ID 读取；其后推进 per-speaker Story Theater 与 revision-level derivative invalidation。

==============================
十二、2026-12-27 继续开发：祖先 fork-prefix 与开源优先审计
==============================

### 当前真实远端状态（写入本节前核验）
- 仓库：YSND1/SullyOS；分支：feat/memory-organizer；PR #1；Base master。
- PR：Open / Draft / Unmerged。
- 本轮 fork-prefix 功能代码末端 SHA：8d15b8772e0772c134c8354c59b324af2623f424。
- 本轮 CI workflow 覆盖提交：f2f68228d4480e2762731e0a6a4f4ab3ef57a223。
- PR 最近一次实际查询 HEAD：8d15b8772e0772c134c8354c59b324af2623f424；其后路线图、复用矩阵、许可证清单和本交接文档会继续产生文档提交，最终 PR HEAD 以 GitHub 实时查询为准。
- 最新可确认完整成功 CI：Run 52069588604（#576），checkout SHA 0a3cfdd94934e4eb3e4ad7882a5a64a2b5bb8a74；TypeScript、上游同步脚本语法、剧情 / 记忆回归测试、生产构建全部 success。
- 该成功 run 早于本轮 fork-prefix 功能修改，不能证明本轮改动通过。
- 对 8d15b877... 与 f2f68228... 查询 pull_request / push 均没有返回 Actions run；本轮最新代码尚未 CI 验证。

### 本轮采用的开发方法：原生优先、开源优先
- 没有另写一套 branch ancestry / fork-floor 算法；复用 SullyOS utils/memoryPalace/storyLineage.ts 与 forkStoryBranch() 已建立的 forkOriginKeys。
- 新增 sourceRefBelongsToOriginKeySet() / sourceRefsBelongToOriginKeySet()，用稳定 origin branch + origin message key 校验祖先来源。
- 祖先来源缺失、originBranchId 缺失、来源列表为空或混入 fork 后楼层，均 fail closed。
- 当前 branch 自身记录不受 ancestor allow-list 限制；只有继承自祖先 branch 的记录必须证明位于 fork-time prefix。
- PersonGraph 人物、firstSeen/source refs、关系边和角色档案映射均使用同一来源边界。
- StoryCanon 的 branch-scope 记录只有在 inheritToDescendants=true、Generation 完全一致、sourceRefs 全部属于 forkOriginKeys 时才继承。
- StoryCanon semantic search 在向量 Top-K 前复用同一过滤，不允许不可见记录占据召回名额。
- StoryTheaterSession 单角色 requester 使用 storyRecallScope 的祖先 branch IDs 与 origin keys，禁止按姓名或未经确认映射猜人物身份。
- Story-wide / Generation-wide Canon 仍是显式全局范围；其 fork-time snapshot / 后 fork revision boundary 尚未解决，列入后续工作，不能误报已完成。

### 本轮源码提交
1. e7ca1c54287b3318a2c52241917647a371943856 — storyLineage stable origin key helper。
2. 4590e78f90770f012ef82bd9dc211c62becb80b6 — PersonGraph ancestor origin visibility。
3. 71eb481a9bf41c3c8371fb92eed4e0c5f478bdea — StoryCanon inherited branch visibility。
4. 6a1383deda647ba62e43959fc6b9f63e38e3a597 — Canon semantic vector recall gate。
5. 4123d2c7a66c889bf2c0cb53cc1dcc710b852b64 — PersonGraph panel pass fork keys。
6. 78fa8c6ad1bf052f88b357b85993de8f1b5dc82c — StoryCanon panel and semantic search pass fork keys。
7. b303a1498b1311bf076527519cf87748c9cd121e — StoryTheaterSession inherited actor mapping gate。
8. 2497b034ebb7cf56aa03fd266b2ccdaf55c474df — PersonGraph prefix regressions。
9. 4b8d6185052f7ba8b97d8973c1c7e16c64d92b31 — Canon prefix regressions。
10. 8d15b8772e0772c134c8354c59b324af2623f424 — parent relationship post-fork leakage regression。
11. f2f68228d4480e2762731e0a6a4f4ab3ef57a223 — CI now runs storyPersonGraph.test.ts and storyLineage.test.ts as well as existing storyCanon and storyCanonEmbedding tests。

### 本轮开源项目实际审计
- Kallamo / Umwelt：AGPL-3.0-only；审计 timelines、invariants、knowledge operations、architecture、concepts 与 nested timeline conformance case。确认其每层 ancestor 使用 child-open baseVersion 截断、所有 read/search 使用同一 visibility gate、Fact 与 per-holder Holding 分离、witness 需显式记录。其 Rust + SQLite + protocol runtime 与 SullyOS React / IndexedDB 不兼容，不整体移植；复用其契约与测试思路。没有复制源码。
- Bragi：MIT；审计 knowledge_boundary.py、对应测试和 context assembly。确认其区分 scene-present 与 mentioned actors、按 holder 单独检查 knowledge edges / source message visibility、restrictive edge dominates、超限 fail-closed。适合作为下一阶段 per-speaker visibility gate 参考，不直接复制 Python runtime。没有复制源码。
- 详细审计和 blob SHA 已写入 docs/memory-feature-reuse-matrix.md 与 docs/third-party-license-obligations.md。
- 若未来复制 Bragi 代码，保留 MIT copyright / permission notice；若复制 Umwelt 代码，必须重新评估 AGPL-3.0-only 义务。用户授权不替代第三方许可证条件。

### 下一步必须执行
1. 首先检查本轮最新 PR HEAD 与 Actions；若无自动运行，明确记录，不假称 CI 通过；检查当前 GitHub 集成可用的合法触发方式。
2. 对本轮改动完成静态复核，重点检查 selector 所有调用点、嵌套分支 forkOriginKeys、混合 sourceRefs、legacy refs、缺失 ancestor entry 和 generation mismatch。
3. 增加真正的 nested fork integration test：parent 在 child fork 后新增 message / person / relation / canon；child 不得看见；grandchild 从 child 新开时，只能继承 grandchild fork 时 child 已拥有的内容。
4. 处理 Story-wide / Generation-wide Canon 的版本快照和后 fork revision；不使用墙钟时间判断。
5. 继续将 Bragi 的 per-character visibility 与 Umwelt 的 per-holder record contracts 映射到 SullyOS；优先复用原生 GroupChat / Round-Robin，角色私有历史不能拼进共享 prompt。
6. 审计 message edit / reroll / delete 对 MemoryNode、EventBox、PersonGraph、Canon、vectors、indexes、source links 和 per-holder high-water marks 的 revision-level invalidation。
7. 保持 PR #1 Open / Draft / Unmerged；不进行浏览器或 Android 实机验收，直到核心功能和统一测试集准备好。

### 本轮文档责任
- docs/memory-worldline-roadmap.md：路线图 v1.0.3，记录 fork-prefix 实现和未完成边界。
- docs/memory-feature-reuse-matrix.md：记录 Umwelt / Bragi 实际源码、测试、许可证和适配结论。
- docs/third-party-license-obligations.md：记录 AGPL-3.0-only 与 MIT 的义务。
- docs/DEVELOPMENT-HANDOFF.md：唯一完整、可复制的新窗口交接命令；保留本文件原有全部需求、历史、专属记忆边界和测试记录。
- 不要用路线图摘要替代完整交接命令；每次继续开发时都更新本文件完整版本。
### 2026-12-27 来源键命名空间修正
- 进一步核对 storyLineage.ts 后确认 forkOriginKeys 的第一段使用 memoryIdentity.storyId（缺失时 root family ID），而 PersonGraph / StoryCanon 持久化对象的 storyId 使用 root entry ID；两者可能不同。
- 新增 originKeyStoryId 独立参数贯穿来源 key helper、PersonGraph people / relationship selectors、CharacterProfile mapping、StoryEpistemic recall context、StoryCanon visible / prompt selectors 与 semantic vector search。
- sourceRefs 仍必须匹配正确的 root storage storyId；仅构造 forkOriginKey 时使用 confirmed identity namespace。没有降低来源验证强度。
- 新增测试：storyLineage.test.ts 覆盖存储 ID 与 origin key namespace 不同；storyPersonGraph.test.ts 覆盖祖先角色映射；storyCanon.test.ts 覆盖祖先 canon。
- 相关提交：ac0f8c0a26b6ce142c5146e853788cc897c5dde1、7b132060c59cd0cc3cf81234957ff85c34811df8、4e8f6a43f9cdb2c8637d26f74cfa91f7d812b9ec、a028553ed5eeeb8deb58e96acfbb6227177453e2、7a6c9c05e1de38e71a4f16a1e3fc81aabe53293d、9aa5aa171741abbf30f2a5c12dbbc3a470e07677、df4f0da48fd6a321eba940093455ac7f6eaeb3f5、0394c282a5732af47b1e2e3c95db33468701f8b0、bf835e243b3902de341ebacc913b7bd5c0383cf2、eaf476bb8ba8e9dc90f92c986cee0750ba981abc。
- 这些提交和当前 workflow 变更均尚未获得新 Actions run；当前状态必须以最新 PR HEAD 实时查询为准。
==============================
十三、2026-12-27 最新交接状态：fork-prefix 测试修复与 Round-Robin 复用审计
==============================

### 最新仓库状态
- 仓库 YSND1/SullyOS；分支 feat/memory-organizer；PR #1 Open / Draft / Unmerged；Base master。
- 本节更新前 PR HEAD：d4c3167dbfd85c67662c5296f2b4b8fa38d6df55（路线图文档提交）；完整交接文件本次更新会再产生文档提交，最终 HEAD 以实时 PR 查询为准。
- 最新功能代码 SHA：19ca29ce3c6527aa26b4de6ced9651f1cec23d3c。
- 最新功能代码 CI：Run 52071108094（#592），checkout SHA 19ca29ce3c6527aa26b4de6ced9651f1cec23d3c；最近状态 in_progress，产品代码类型检查仍在运行，尚无 conclusion。自动贴标签 Run 52071108066（#592）success。
- Run #592 之前的最新完整成功 CI 仍是旧 SHA 0a3cfdd94934e4eb3e4ad7882a5a64a2b5bb8a74 的 Run 52069588604（#576）；该成功结果不能代替本轮新代码验证。

### fork-prefix 测试失败历史与修复
- Run 52070499706（#585，SHA d9671a79...）：TypeScript 和上游脚本语法成功；回归测试失败 3 项。PersonGraph fixture 给所有人物统一加 originBranchId 后，使原本无来源证据的 peer 变成 evidence-backed；StoryLineage fixtures 则直接用裸 DB.saveMessage 模拟分支本地楼层，却未模拟生产 StoryTheaterSession 在写入后执行的 updateMessageMetadata 来源标记。
- Run 52070643527（#587，SHA c204c8ad...）：同样 3 项 fixture 失败；TypeScript 成功。失败不是 fork-prefix 过滤逻辑本身，而是测试 fixture 没有准确模拟生产写入契约。
- Run 52070851659（#590，SHA e17a071...）：StoryLineage 和 branch integration tests 已通过；剩余 1 项 PersonGraph 测试把已被降级为 pending 的 peer 仍当作 confirmed-edge 的端点，测试期望自相矛盾。
- 修复：保留普通 legacy source fixture 不带 originBranchId；仅在需要证明 fork prefix 的测试中显式使用 stableSource。对分支本地楼层测试模拟 StoryTheaterSession 的 metadata stamp（originMessageId / originBranchId / confidence=stable / inheritedFloor=false）。PersonGraph confirmed projection 测试改为两个都有来源证据的 source_verified 人物，确认无证据人物被降级，并验证只有有效端点的关系边进入 prompt。
- 修复测试提交：cb845e75832690e305db51a30b15eca03b08e064、67ecb44616744a6b5c16b489757345edbb4607f1、ca44ba6210fa40b5da0f0498e85388f9600d897b、e17a07136114c4090666a8d85aa8642184c4e006、0037e31e90bcca9db7de79b3e8bfb9b4e91565fc、19ca29ce3c6527aa26b4de6ced9651f1cec23d3c。
- 最新 Run #592 正在验证这些修复；不要把 #585/#587/#590 的失败隐藏，也不要把它们描述成生产代码 bug。若 #592 再失败，必须读取日志定位新的首个失败点。

### 本轮开源优先审计新增结论
- Kallamo / Umwelt（AGPL-3.0-only）：作为 nested timeline ancestor baseVersion、per-holder Holding、Fact/Holding 分离、统一 read/search visibility 与 conformance 参考；不整套移植 Rust / SQLite runtime。
- Bragi（MIT）：作为 scene-present vs mentioned actors、每个角色独立 knowledge edge、source message visibility、restrictive edge 优先与 fail-closed 参考；不整套移植 Python runtime。
- SullyOS 原生 GroupChat Round-Robin 是 Story Theater 多角色流程的第一复用目标：apps/GroupChat.tsx、utils/groupChat/orchestrate.ts、utils/groupChat/requestPipeline.ts。复用每角色独立草稿、编排、点名补话和公开时间线机制；不能直接复用 recallForGroupMember，因为其 entryPoint='group_chat'，Story Theater 必须使用自己的 Story scope / Epistemic requester。
- 已把上述审计写入 docs/memory-feature-reuse-matrix.md；下一阶段实施计划写入 docs/memory-worldline-roadmap.md。

### 下一阶段优先级
1. 完成本轮 Run #592 及最新 PR HEAD 的 CI；失败即修复并重新验证。
2. Story-wide / Generation-wide Canon 的 fork-time snapshot 与后 fork revision boundary；优先参考 Umwelt 的 per-ancestor baseVersion，但在 SullyOS 现有 IndexedDB / StoryCanonArchive 中实现，不引入第二套 runtime。
3. 评估无 sourceRefs 的人工确认 Canon / PersonGraph 记录如何在分支 fork 时建立版本快照；不使用墙钟时间推断。
4. 抽取 GroupChat 原生 Round-Robin runner 为可注入共享函数；GroupChat 现有行为不变。
5. Story Theater 多演员改用每角色独立 StoryEpistemic recall / private history / draft，编排器只排列公开草稿，不得拼接角色私有上下文。
6. Story Theater 自己负责 central message metadata、witness/audience、origin marker 和按序落库；不复用 GroupChat dispatchMemberActions 写群聊数据库。
7. 继续 revision-level edit / reroll / delete 对 MemoryNode、EventBox、PersonGraph、Canon、vector、index、source link 与 per-holder high-water mark 的失效审计。

### 文档维护
- docs/DEVELOPMENT-HANDOFF.md 是唯一完整、可复制的新窗口交接命令；本文件历史章节与用户约束必须保留。
- docs/memory-worldline-roadmap.md 是长期路线图 / 架构规范。
- docs/memory-feature-reuse-matrix.md 记录源码级开源审计和适配决策。
- docs/third-party-license-obligations.md 记录许可证义务。
- PR #1 始终 Open / Draft / Unmerged；不做浏览器或 Android 实机验收，直到核心功能与统一测试集准备好。

==============================
本轮最新状态补记（2026-12-27）
==============================

本轮已重新核对 PR #1 与 GitHub Actions：
- PR：Open / Draft / 未合并；分支 feat/memory-organizer → master。
- 当前已核对 PR HEAD：0d45fbfe0a46e57c85cdf9ee7e6cb883a9985069。
- 当前 HEAD 对应类型检查 workflow Run #594，run ID 52071366217，结论 success。
- Job「产品代码类型检查」全部步骤 success：checkout、pnpm / Node 安装、依赖安装、TypeScript 检查、上游同步脚本语法检查、剧情分支与记忆来源回归测试、生产构建验证。自动贴标签 Run 52071366241 亦 success。
- 因此，前文关于 Run #594 仍 in_progress 的记录已被本补记取代。该 SHA 的 CI 检查全绿；仍不等于浏览器 / Android 实机验收完成。
- Run #594 实际验证 SHA：0d45fbfe0a46e57c85cdf9ee7e6cb883a9985069。不要将更早 SHA 的成功结果套用到后续提交；新提交会产生新的 CI。

下一阶段的首要架构任务：Story-wide / Generation-wide Canon 以及 PersonGraph 手工无来源记录的 fork-time 可见性边界。当前代码已对 branch-scoped inherited Canon 和带来源的祖先 PersonGraph 使用 exact forkOriginKeys allow-list；但全局范围和无来源手工记录没有可靠的 fork-time existence proof。禁止用 createdAt / updatedAt / 现实聊天时间推断记录是否早于 fork。必须先检查 StoryTheaterEntry / root-only archive 的写入路径、所有 create/update/delete 入口、forkStoryBranch 的复制语义和备份迁移，再设计可持久化的 per-ancestor baseVersion / snapshot。StoryCanonArchive 当前有记录级 version/revisions 但 archive 缺少可供分支读取的稳定 revision checkpoint；PersonGraph 当前仅有 graph.updatedAt 与记录时间戳，不能把时间戳当版本边界。不要贸然把 root-only archives 改成 branch-local copies，也不要新增平行数据库。

随后再推进 Story Theater 逐角色知情隔离与复用原生 GroupChat Round-Robin runner；不得把所有演员私有上下文合并进 narrator prompt，不得把 roster 当 witness，也不得直接复用 GroupChat 专属 recall 或 DB dispatch。

本轮下一助手必须先重新获取 PR HEAD 和 Actions，不能假定以上 SHA 仍是最新。继续保持 PR Draft / 未合并，用户端实机验收仍暂缓。


==============================
2026-12-27 源码生命周期审计补记
==============================

已核对当前 feature branch 的 types.ts、storyTheaterBranches.ts、storyCanon.ts、storyTheaterArchive.ts、StoryTheater.tsx、StoryCanonPanel.tsx、StoryPersonGraphPanel.tsx、db.ts 和相关测试。结论：
- StoryCanonArchive 只有 updatedAt；StoryCanonRecord 有 version + 最多 100 条 revisions，但没有 archive sequence。
- StoryPersonGraph 只有 updatedAt；人物和关系有 createdAt / updatedAt，没有历史 revision。不得将墙钟时间当 fork cutoff。
- 两种档案都由 root entry 保存。Canon 保存使用 IndexedDB transaction + expectedUpdatedAt CAS；PersonGraph 保存会 reread root 并保留其他字段，但没有 graph revision CAS。
- forkStoryBranch 的事务当前没有显式读取 root archive / graph 并捕获 snapshot；child 通过 spread parent 构造，因此会携带 root-only personGraph / storyCanon 的陈旧副本，尽管当前 UI 实际读取 root entry。
- Story-wide / Generation-wide Canon selector 目前无 fork-time 限制；PersonGraph 无来源人工记录则 fail closed。两者都缺显式存在性快照。
- storyTheaters entry 已进入 FullBackupData；Canon vectors 单独备份。无需新增 IndexedDB store，但 snapshot 必须覆盖 backup/restore、nested fork、delete 和 user import。

后续实施顺序已写入 docs/memory-architecture-decisions.md 与 docs/memory-worldline-roadmap.md：branch metadata 显式 snapshot；Canon recordId→version 并利用现有 revisions；PersonGraph immutable projection 或 graph revision ledger；在 fork transaction 内捕获；嵌套 fork 从 parent effective snapshot + parent-local facts 构建；所有 UI / semantic search / character prompt 使用同一 effective projection。旧 branch 无 snapshot 继续 fail closed。当前尚未实现 snapshot 运行时代码。


==============================
2026-12-27 最新进度覆盖记录（以本节为准）
==============================

### PR / CI 当前状态
- PR #1：Open / Draft / Unmerged；保持不合并，浏览器 / Android 实机验收继续等核心功能完成后统一进行。
- 最近一次已完整通过的 CI 是 Run #636（run ID 52074104397），验证 SHA：d341710240d64d30146fba0e5c9932810bc475ce。类型检查、上游同步脚本语法、剧情分支与记忆来源回归测试、生产构建全部 success；自动贴标签 Run #636 亦 success。
- 后续提交曾触发 Run #659（run ID 52075390098），验证 PR HEAD abed8d2e32cd8862cf60a7375fe287c4ad3e4702，类型检查失败：apps/GroupChat.tsx:1858 TS1109。首因是 orchestrator API URL 的正则误写成双反斜杠，已修复为标准的 /\/+$/，修复提交 a81621de530a33b6820188bfc3641394728e8bc。
- **修复提交 a81621d 的 CI 尚未取得结论**。不要把 Run #636 的绿色结果套用到 a81621d 或之后的 HEAD。接手后第一件事重新获取 PR HEAD / Actions，轮询当前 SHA 的完整 workflow；失败读取首个失败日志后修复。
- PR 描述与本文件如有旧 SHA / Run 编号，以本节和最新 GitHub PR HEAD 为准；后续提交必须继续更新本文件。

### 已落地：fork-time Canon 与 PersonGraph 自包含快照
- StoryTheaterBranch 增加 forkSnapshot（Canon）和 personGraphSnapshot（PersonGraph）。创建分支时在 forkStoryBranch 事务中读取 root-owned archives，和 fork-prefix 验证一起捕获，不使用墙钟时间或 createdAt / updatedAt 推断 fork 前后。
- Canon snapshot 记录 recordId → version，并携带冻结的 canonRecords 内容；快照不依赖 root archive 仍存在，也不依赖之后保留的 revision 历史。嵌套 fork 从父分支的自包含快照继承，再合入父分支本地且符合新 prefix 的记录。仅允许 inheritToDescendants 的 branch Canon 继续传递。
- StoryCanonPanel、prompt eligibility 和 semantic vector search 使用同一 effective archive / fork version；祖先快照只读。当前分支可建立自己的设定，不得直接改写祖先记录。旧分支缺 snapshot 时 fail closed。
- PersonGraph 使用不可变 projection，冻结人物、关系与明确确认的跨世身份链接；嵌套 fork 继承父快照并增加父分支本地且满足 prefix 的记录。source-backed facts 仍受 exact forkOriginKeys 检查；无来源人工记录只在分支创建事务捕获时进入快照。角色 recall 与 PersonGraph 面板均读取 branch snapshot；祖先人物 / 关系只读。
- root-owned personGraph / storyCanon 不再作为 stale duplicate 留在 child spread entry 上；child 保存的是明确的 branch snapshot。
- 新增 / 扩展 storyCanon.test.ts、storyPersonGraph.test.ts、storyTheaterBranches.test.ts 覆盖：全局 Canon fork 后编辑、nested fork、source prefix、legacy branch fail-closed、PersonGraph 手工记录与证据记录、跨世身份链接、root archive 删除后的 Canon 快照独立性。必须在后续完整 CI 中继续验证这些测试。

### 已落地：共享 Round-Robin runner 与 Story Theater 多演员路径
- 新增 utils/groupChat/roundRobinRunner.ts，并由 apps/GroupChat.tsx 的原生轮询模式实际调用；不是未接入的抽象工具。保留 GroupChat 原有 prepareMember、requestMember、编排、点名补话与 dispatchMemberActions 落库路径。
- Runner 的安全契约：每位成员独立 prepare / request；编排器只收到 drafts，不接触 context map；callback 通过 member ID 只拿对应角色自己的 context；dispatch 由调用方实现，不把 GroupChat 的 DB dispatch 迁入 Story Theater；结果对象不暴露 contexts。
- 新增 utils/groupChat/roundRobinRunner.test.ts，覆盖 orchestrator 不接触私有 contexts、callback 只拿本人 context、草稿失败时跳过该角色 callback、编排失败 fallback、中止不 dispatch、重复 member ID 预检。
- StoryTheaterSession.tsx 的多演员路径已使用同一个 runRoundRobinPipeline：每位 actor 独立调用 compilePayload（角色专属 actor context / recipient history / affinity inputs），独立生成草稿；director 只接收草稿和公开历史；Story Theater 自己负责最终 central writer / metadata / mirrors，不调用 GroupChat dispatchMemberActions。单演员路径保持原逻辑。
- StoryTheaterSession 的单角色 Epistemic recall 继续传入 branch PersonGraph snapshot；多角色共享场景只按 shared-scene 权限生成，不把 roster 当 witness。GroupChat 的 recallForGroupMember 没有被直接复用到 Story Theater。

### 下一步（必须继续自主推进）
1. 先验证修复提交 a81621de530a33b6820188bfc3641394728e8bc 对应 CI；若当前 PR HEAD 已更新，始终以最新 HEAD 为准。
2. 对 runRoundRobinPipeline 和 GroupChat / Story Theater 两个调用方做逐项兼容审计：取消时是否中断后续 callback / dispatch；草稿失败时 callback 是否跳过；callback 输出是否只包含该角色可见时间线；GroupChat 原行为是否保持；Story Theater director 输入是否只含公开历史和 drafts。
3. 审计 Story Theater central writer / mirror 的 witness 与 audience stamping。actor roster 不等于实际 witness；private draft / unspoken thought 不得作为他人已知事实或角色记忆；对每个收件人按可见楼层、witness、heard / reported / disclosed 来源建立过滤测试。
4. 继续 revision-level lifecycle：Message edit / reroll / delete 对 Story MemoryNode、EventBox、PersonGraph、Canon、vector、index、source link 和 per-holder high-water mark 的级联失效 / 重算。保留原始消息 revision / fingerprint，不得回退整个角色高水位。
5. 检查 fork snapshots 的 FullBackupData round-trip、restore、branch delete、root delete、导入旧 schema 与数据上限；必要时补 migration / normalize 测试。
6. 再检查 Story-wide / Generation-wide Canon 的 generation mismatch、record delete / deactivate / restore、手工 no-source records 与 nested snapshot。不可依赖墙钟时间。
7. 最后更新本文件、路线图、复用矩阵和 PR 描述。PR 继续 Draft / 未合并，实机验收仍暂缓。

### 新窗口交接执行要求
接手后不要向用户重复询问已知原则，也不要每完成一步就停下来。先核对 GitHub 最新 PR HEAD、CI 和代码文件，再按上述顺序持续执行；只有出现无法从仓库 / 测试 / 已确认约束解决的实质歧义或外部阻塞才提问。每次项目交接都必须保留本文件的全部历史背景和长期需求，并更新当前 SHA、CI、PR 状态、完成情况和下一步。

==============================
2026-12-27 最新进度覆盖记录（二次更新，以本节为准）
==============================

### 最新 PR / CI
- PR #1 仍为 Open / Draft / Unmerged，禁止合并；用户端浏览器 / Android 验收仍按约定暂缓。
- 当前最新 PR HEAD：17a915e909b7a6de5745bf543726e407e37d6146。
- 当前 HEAD 对应 Run #705（run ID 52076576470）正在排队 / 执行；必须等完整结果，不能提前说通过。
- 最近完整成功的 Run #636 验证 SHA d341710240d64d30146fba0e5c9932810bc475ce，类型检查、上游脚本语法、分支 / 记忆回归、生产构建全部成功；这只证明该 SHA，不代表当前 HEAD。
- 失败记录必须保留：Run #659（abed8d2e...）TS1109，GroupChat URL regex 双重转义，已修复；Run #678（98449471...）TS2304，StoryTheaterSession 使用未定义的 modelInput，当前代码已改用 promptModelInput；Run #690（832cd1e...）和 #695（ac4daa23...）TS1128 / TS1005，public-draft extractor 插入时产生截断代码，已重写为完整的 balanced-tag sanitizer。不可隐藏这些失败，也不可把它们描述成用户数据损坏。
- Run #705 完成后，如果失败必须取 job logs，定位首个失败点，再修复并重新触发。不要把 #636 或任何旧 SHA 的绿色状态套用到当前 HEAD。

### 多角色隐私隔离新增实现
- Story Theater 多演员路径与 GroupChat 原生轮询模式共用 utils/groupChat/roundRobinRunner.ts。每个 actor 独立 prepare / request；orchestrator 只收到 drafts；callback 只拿对应 actor 的私有 context；结果不暴露 contexts；dispatch 由业务调用方实现。
- Story Theater actor prompt 使用 actor 专属 private history、StoryEpistemic requester、actor memory 与 actor 自己挂载的 Worldbooks。总编排者只使用公开历史和草稿。
- Worldbook 现在有两层 gate：
  1. actor-specific prompt 只获得该 actor 自己挂载的书；
  2. director/shared-stage prompt 只获得所有 active actors 均挂载、且 ID / title / content 完全一致的书。仅 ID 相同但内容不同的书不算共享。
- 新增 selectSharedStoryTheaterWorldbooks 与 selectStoryTheaterWorldbooksForPrompt，并在 StoryTheaterSession compilePayload 中实际调用。测试覆盖 A 私有书不进入 B、B 私有书不进入 A、director 只收到共有书、同 ID 不同内容不得共享。
- actor 的私有上下文生成后，不再把整份原始响应交给 director。新增 extractStoryTheaterPublicDraft：
  - 仅保留可观察的 story / scene blocks；
  - backstage、mind_weather、mini_theater、reply_choices、affinity_panel、worldline、secret / hidden、true_monologue、voice、关系分数 / 私密 affinity 等标签内容被剔除；
  - 私有标签支持嵌套深度匹配；未闭合私有标签会 fail closed，丢弃该标签之后的全部文本；
  - 如果 actor 只生成了私密 backstage 内容，返回空草稿，不交给 director。
- 多演员 actor request 额外注入 MULTI_ACTOR_PUBLIC_DRAFT_GUARD，要求只输出可被其他在场者观察到的动作 / 台词；私密记忆可以影响行动，但不能被直接写进共享草稿。
- 新增 StoryTheater tests：公开草稿过滤、嵌套 private tag、同名嵌套 private tag、未闭合 tag、只含 backstage 时空草稿、actor-private Worldbook 和 same-ID different-content shared-book gate。
- 单演员路径保持原逻辑；Story Theater 仍使用自己的 central writer / metadata / mirror，不复用 GroupChat dispatchMemberActions。GroupChat 仍保留原生 dispatch 行为。

### Runner 中止安全修正
- runRoundRobinPipeline 在每个 actor/member 的 prepareMember 完成后重新检查 AbortSignal；用户在 memory / worldbook prepare 阶段停止时，不再启动新的模型请求。
- 并行 draft Promise.all 若因 AbortSignal 拒绝，返回 aborted result，不执行 orchestrator / callbacks / dispatch。
- 新增 runner 测试覆盖 prepare 阶段 abort，不发出任何 requestDraft，不 dispatch；既有测试继续覆盖 callback 只拿自己的 context、失败草稿跳过 callback、orchestration fallback、duplicate member IDs。

### 本轮完整代码边界
- Canon fork snapshot 自包含 recordId→version + 冻结 canonRecords；nested fork 继承 parent snapshot + parent-local allowed records；UI / prompt / semantic vector search 同一 effective projection；祖先记录只读。
- PersonGraph fork snapshot 自包含人物 / 关系 / 跨世身份链接 projection；nested fork 继承 parent snapshot + prefix 允许的 parent-local records；character recall / UI 同一 projection；祖先记录只读。
- forkStoryBranch 在同一 IndexedDB transaction 读取 parent / root / source prefix 并生成 snapshots；child 不保留 stale root-owned personGraph / storyCanon 副本。
- 以上数据随 StoryTheaterEntry 进入既有 FullBackupData.storyTheaters，不新增平行数据库或 object store；仍需补充 backup round-trip / restore / deletion 生命周期测试。

### 下一步执行顺序
1. 先等 Run #705 对 SHA 17a915e... 的完整 CI。失败即读取 logs 修复；通过后仍须核对当前 PR HEAD 是否又向前移动。
2. 审核 extractStoryTheaterPublicDraft 的所有 tag / malformed markup 边界；补充测试后，确认 director 的 payload 不含 actor private Worldbook、private history、backstage / mind-weather / affinity / mini-theater 内容。
3. 审核 StoryTheater knowledge stamp UI：public_story / recipients / participant / seen / heard / overheard / reported / inferred 的含义、收件人校验与旧消息 fail-closed。不得把 actor roster、被提及或在场当作 witness。
4. 审核 saveCentralAndMirrors / replaceStoryTheaterReply / archive pipeline 对 audience / witness / source / revision 的一致性，特别是 reroll / edit / delete 是否同步撤销旧镜像和派生记忆。
5. 完成 fork snapshots 的 FullBackupData round-trip、restore、branch / root delete、旧 schema normalize 与 size bounds。
6. 继续 revision-level invalidation：MemoryNode、EventBox、PersonGraph、Canon、vectors、indexes、source links、per-holder high-water marks；以 message revision / fingerprint 做 compare-and-swap，不回退整个角色高水位。
7. 每次里程碑更新完整交接、路线图、复用矩阵和 PR body；PR 保持 Draft / Unmerged，实机验收仍暂缓。

### 新窗口接手指令
先获取 PR #1 最新 HEAD、Draft 状态和 Actions，再继续。不要以本文件内的 SHA 作为永远最新；本文件只提供最近核对时点。不要每做一步就询问用户；持续推进可由源码、现有测试和用户已确认约束决定的工作。只有真实阻塞或无法从仓库证据解决的产品歧义才询问。任何代码变更后都要用当前 HEAD 的 CI 结果验证，不得借用旧 SHA 的成功记录。

==============================
十五、2026-12-27 最新续接：共享 Round-Robin、逐轮知情范围与 fork-tip 快照边界
==============================

### A. 共享 Round-Robin runner 已实现

新增：
- `utils/groupChat/roundRobinRunner.ts`
- `utils/groupChat/roundRobinRunner.test.ts`

核心契约：
1. 每位成员单独 prepare 私有上下文，再独立生成 draft；所有成员请求并行，但 drafts 按成员顺序返回。
2. Orchestrator 只接收 drafts，不接收内部 context map。
3. Callback 阶段逐个回调；每个 callback 只接收对应 speaker 自己的 context。
4. Dispatch 不接收 context map，由调用方持有持久化逻辑。
5. Context map 不从 result 返回；成员 ID 必须唯一并规范化；abort 时不 dispatch。

接入：
- `apps/GroupChat.tsx` 已改用 shared runner，保留 SullyOS 原生 orchestrator、timeline parser、callback view/ops 和 `dispatchMemberActions`。
- `components/date/story/StoryTheaterSession.tsx` 多角色模式已改为每个角色独立 prompt / private memory / private recent history，再由 director 仅依据公开历史、公共场景设定和 actor drafts 编排最终正文。Story Theater 的 central save / mirror 仍由原调用方负责。
- Story Theater 单角色与无角色模式保留单请求路径；多角色模式为 N 个 actor drafts + 1 次 director orchestration。

### B. Story Theater 角色知情边界

- 每位 actor 使用自己的 `loadStoryActorContext`、自己的 PersonGraph requester context、自己的 memory palace recall 与角色专属 worldbook / tags。
- 不再把多位 actor 的 private context 拼进一个共享 `actors` prompt slot。
- 多角色模式的 mask memory 仅保留 shared-scene 可见内容，不向所有 actor 注入 mask 的 private worldbook / recent history。
- actor prompt 的 affinity input / awareness reminder 只包含该 actor 自己的数据；director 不读取原始 affinity inputs。
- actor transcript 只包含具有有效 message-level knowledge stamp 且 recipient 包含该 actor 的 assistant messages；director transcript 只包含 `public_story` assistant messages。
- User messages 保留为 user-side prompt instructions，但显式标记为“不自动构成角色已知事实”。
- 历史 assistant 消息的获取方式会注入 prompt：participant / seen / heard / overheard / reported / inferred；reported 必须有合法 cast teller。

### C. 逐轮知情范围 UI / metadata

Story Theater composer 新增「本轮角色知情范围」控制：
- 未指定（默认，fail closed）；
- 公开给全部角色；
- 只给指定角色；
- 获取方式：亲自参与、亲眼看见、亲耳听见、旁听/偷听、被告知、依据证据推断；
- 被告知必须选择当前 story cast 内的告知者。

范围写入 assistant reply metadata，并由 `resolveStoryTheaterKnowledgeStamp` 校验。未指定、收件人为空、reported teller 无效、仅被提及等情况均不得形成有效知情 stamp。当前范围按整条 assistant message 生效；混合受众的长回复后续需要事件级分段标记。

新增纯选择器：
- `selectStoryTheaterMessagesVisibleToCharacter`
- `selectStoryTheaterPublicMessages`

测试覆盖角色 A / B 的 transcript 隔离、public director history、unknown / mentioned fail closed 和无效 reported teller。

### D. fork-tip 手工记录快照边界

新增 `includeUnreferencedManualRecords` 选项，由 `forkStoryBranch` 的 `atTip` 计算结果传入 PersonGraph / StoryCanon snapshot builders。
- Source-backed records：必须通过已验证的 origin key prefix。
- Source-less manual records：仅当 fork floor 等于父分支 tip 时纳入 snapshot；从历史楼层分叉时排除，不用墙钟时间猜测其故事时间。
- Nested fork：继承父分支已冻结的 snapshot；只对父分支自身新增的无来源记录应用 at-tip gate。
- PersonGraph snapshot 在 root archive 删除后仍可作为 epistemic recall 的 base graph。

新增测试：历史楼层排除无来源手工 PersonGraph / Canon；tip fork 可包含；nested historical fork 保留父快照但排除父分支后续无来源记录；root archive 删除后仍可从 PersonGraph snapshot 解析角色身份。

### E. 当前 CI 与下一步

当前 PR HEAD 与 Actions 状态必须以 GitHub 实时查询为准。最近已观察到的完整成功 Run #680（测试 SHA 早于本段全部后续改动）不代表当前 HEAD 通过；Run #700 的中间失败是重构时的 stale `modelInput` 引用，已在后续提交修正。最新 Run #705（run_id 52076576470，HEAD 17a915e909b7a6de5745bf543726e407e37d6146）最近轮询仍在安装依赖前阶段；后续代码 / 文档提交会触发更新 run。不要宣称当前 HEAD 绿色。

下一步顺序：
1. 轮询最新 HEAD 对应 Actions；如失败，先取日志定位首个失败并修复，不得放宽测试。
2. 继续审计 Story Theater message-level scope 的持久化、reroll、branch fork 与 root deletion 生命周期。
3. 为混合事件回复设计 event-level audience / acquisition segmentation，避免整条消息一个范围覆盖多种事件。
4. 完成 Revision / edit / reroll / delete 对 MemoryNode、EventBox、PersonGraph、Canon、vector、index、source link 和 per-holder high-water mark 的一致性失效 / 重算。
5. 完成 native GroupChat runner 的剩余回归测试与 Story Theater 多演员 prompt / persistence 测试。
6. 按用户既定顺序，核心功能完成后再统一做浏览器与 Android 实机验收；PR 保持 Draft，不合并。


==============================
2026-12-27 CI 纠错与最新核验（覆盖上一节的 Run #705 状态）
==============================

- Run #705（52076576470）验证 SHA 17a915e... 失败：utils/storyTheater.ts 仍残留一段旧 extractor 代码尾巴（在 downloadStoryPreset 之后出现孤立的逗号、gi 正则尾巴与 return block），不是 balanced scanner 本身的设计错误。
- 已在提交 be8f5e6ea889c59fb117affd621d49ffd9f1b22b 删除孤立尾巴，并核对当前文件只有一个 extractStoryTheaterPublicDraft 定义、没有 source.replace(unclosed) 孤立片段。
- 该修复后的代码 SHA be8f5e6... 对应 Run #710（52076725826），目前正在类型检查；需要等待完整步骤结论。
- 当前 PR HEAD 后续增加了交接 / 路线图 / 复用矩阵文档提交，最新 PR HEAD 请重新查询；文档-only HEAD 可引用 Run #710 对应的代码 SHA，但不得声称新 HEAD 有新的代码 CI。
- Run #710 应覆盖本轮的 balanced private-tag scanner、同名嵌套 tag 测试、私有 Worldbook exact-content gate、public draft filtering、runner prepare-abort tests。若失败读取 logs，修复首个失败点后重新验证。


==============================
2026-12-27 最新补充：reroll revision 与镜像重新生成
==============================

### 已落地的 reroll 版本化
- Story Theater central message 初次保存时写入 theaterRevision=1；每次成功 reroll 读取数据库当前版本并递增，不以 UI 旧对象覆盖新版本。
- createStoryTheaterMirrorMessage 将同一 revision 复制到每个 holder mirror；buildStoryMemorySourceRefs / buildStoryMirrorMemorySourceRefs 将它记录为 MemorySourceRef.sourceRevision。
- 带 entry 的 replaceStoryTheaterReply 不再原位复用旧 mirror ID：先 CAS 验证 central content / theaterRevision / mirror map 与所有旧 mirror 的 central ID / holder / revision，再在同一 IndexedDB transaction 中删除旧 mirror 并为新获准 recipients 创建新 mirror ID。新 mirror ID 可被每个 holder 的高水位管线看见。
- 中央消息的 theaterMirrorIds 只在所有新 mirror ID 已生成后更新；任何 add 失败都会 abort 整个事务。旧 recipients 不再保留旧镜像；新 recipients 只获得新版本。
- 带 entry 的 reroll CAS 检查 source revision 和 mirror mapping，避免同内容但 metadata 已变化的并发操作覆盖对方。
- 新增 storyTheaterReply.test.ts：recipient A → B 时删除 A 并创建 B；同一 recipient reroll 也创建新 ID 且 revision 从 1 增到 2；并发修改仍整笔回滚。新增 storyProvenance.test.ts 断言 sourceRevision 从 central / mirror message 传入 MemorySourceRef。
- utils/storyTheaterReply.test.ts 已加入 .github/workflows/typecheck.yml 的回归测试命令。

### CI
- Run #724（52077432344）验证 SHA 56755c1...：TypeScript、上游脚本语法、剧情 / 记忆回归测试、生产构建全部 success。该 run 包含最初的 reroll recipient mirror reconciliation，但不包含随后新增的 sourceRevision / fresh mirror ID / CAS 扩展。
- Run #734（52077751482）验证 SHA 611322c...：TypeScript、上游脚本语法、剧情 / 记忆回归测试均 success；生产构建仍在执行（以最新查询为准）。
- 当前最新 PR HEAD 9c261430da01b3acb7908de04d645dd6e9d63b8b 对应 Run #737（52077976502）正在执行；该 run 才包含 sourceRevision、初始镜像 revision 传播、fresh mirror ID 和 revision CAS 的最新修正。必须等 #737 完整结论。

### 明确未完成的生命周期边界
- sourceRevision 目前已进入 Message metadata 与 MemorySourceRef，但旧 MemoryNode / EventBox summary / daily archive / vector / link 的 supersession / re-extraction 仍未实现。
- 新 mirror ID 让最新版本进入每个 holder 的后续高水位处理；旧版本已生成的 MemoryNode 仍可能保留旧 sourceRevision，不能仅凭消息替换就声称旧记忆已撤销。
- 下一阶段必须使用 sourceRevision + sourceRefs 找到受影响 MemoryNode / EventBox / vector / links，并在不回退全角色 high-water mark 的情况下执行 supersede / rebuild。涉及已链接日度档案时必须遵循 deleteMemoryNode 的 archiveChoice 保护，不能静默删除用户档案备份。
- EventBox summary 可能包含多个 source message；只要一个来源 revision 过期，必须重建或安全停用 summary，不能把整盒其它有效事实一起误删，也不能继续召回含旧版本的 summary。
- 旧 sourceRefs 没有 sourceRevision 的记录应 fail closed / 进入待审核，不得推断为最新版本。



==============================
2026-12-27｜Revision-aware EventBox recall：第一阶段落地（CI 以最新 HEAD 为准）
==============================

### 本轮代码变更

- 提交 `5d112f7805c2ef2eec3ea0c45b934453daa1a283`：将 MemorySourceRef 的完整来源集合传递给 EventBox summary；Story Theater 的最终格式化阶段新增 source-scope gate，覆盖命中结果、便利贴、EventBox summary 与 live members；story-scoped 读取禁止从角色全量 DB 回退加载未通过 gate 的摘要或成员；增加 reroll 后旧来源使混合摘要失去召回资格的回归测试。
- 提交 `9efb8c40653c54d0c002517eb18e52b2472dc18f`：修正自动压缩路径的 summary provenance，自动压缩以 archived + live 全部原始成员聚合来源；手动重整路径以全部原始成员聚合来源。来源合并按原始楼层与 sourceRevision 去重，但**不折叠同一楼层的冲突 revision**，确保混合旧新版本摘要 fail closed。
- 提交 `a216b948550423182135b4b80a9f6378fc98979f`：新增 `canRecallMemoryStoryContainerScope`，把没有 sourceRefs 的 EventBox 容器可见性与具有来源证据的 MemoryNode 版本 gate 分离。容器只负责 Story / Generation / Branch 粗范围；摘要与每条成员仍必须通过完整 source revision / fork-prefix gate。避免给 EventBox 调用完整来源 gate 时因其本身没有 sourceRefs 而误拒全部盒子。
- 提交 `544afa1811090270c779ae3bc0c469ec54ed2458`：Story Theater 单角色和多角色上下文均不再注入没有 source-floor / holder scope 的全局 RoomPlate；RoomPlate 不具备逐楼层 revision 证据，不能绕过角色当前世界线 gate。

### 已形成的安全行为

1. 自动压缩和手动重整生成的 summary 都带有全部原始来源 refs；旧 summary 中只要有一个来源 revision 过期、缺失或无法在当前 scope 中证明，summary 就不会被注入。
2. Story Theater 的 MemoryNode 命中结果、置顶记忆、EventBox summary 和 live members 在最终 prompt formatter 再执行一次完整来源 gate；即使上游某个日期 / 实体 / EventBox 展开路径返回了候选，也不能绕过最终 gate。
3. story-scoped EventBox 展开只从已经通过 gate 的节点快照取 summary / members，不再为了填满盒子而从全角色 DB 读回未经筛选的节点。
4. 在 scoped 模式下隐藏 EventBox 名称与标签，因为这些元数据可能由已失效成员生成；仅保留中性容器标签与仍有效的成员正文。
5. 祖先 EventBox 容器使用粗范围可见性；其成员逐条核验来源楼层、origin key 与 active revision，不能因盒子可见就放行盒内所有记忆。
6. RoomPlate 暂时不进入 Story Theater actor / mask prompt。它的持久化仍未 source-aware，不能宣称 RoomPlate 已经按 revision 自动撤销。

### CI 纠错与当前状态

- Run #746（52079208749）验证 SHA `5d112f7805c2ef2eec3ea0c45b934453daa1a283` 失败，错误为 `eventBoxCompression.ts(437,48): TS2304 Cannot find name 'sourceNodes'`。这是自动压缩路径错误复用了手动重整局部变量；已在 `9efb8c4...` 修复为 archived + live 原料集合。
- Run #747（52079286347）验证 SHA `9efb8c4...`；Run #748（52079395338）验证 SHA `a216b94...`；Run #749（52079441592）验证当前代码 SHA `544afa1811090270c779ae3bc0c469ec54ed2458`。以上 run 必须分别以 GitHub Actions 最终结论为准；不能将较早 SHA 的成功结果转移到后续 HEAD。
- 当前 PR 仍为 Open / Draft / Unmerged；不合并。桌面浏览器与 Android 实机验收继续按用户要求暂缓。

### 尚未完成的 P0 生命周期工作

- 原始旧 MemoryNode 仍保存在本地；Story Theater scoped recall 会拒绝其旧 / 缺失 revision，但尚未执行 sourceRefs 局部 supersede、重提取或旧派生内容清理。
- MemoryVector、BM25 index、MemoryLink 仍没有统一 revision-aware invalidation ledger。它们在 scoped recall 中会随节点过滤而不进入当前结果，但底层向量 / 索引 / 关联边尚未物理清理或重建。
- Daily Archive 仍需按 sourceRefs 找出依赖记录，并沿用 `deleteMemoryNode` 的 `archiveChoice`：用户必须明确选择删除备份或保留快照并断开关联；不能静默删除。
- RoomPlate 的 Story Theater 注入已关闭，但其本身仍可能含旧剧情事实，且普通聊天的 RoomPlate 生命周期还没有 source provenance。下一步必须建立来源账本 / sourceRefs 或为旧内容提供明确安全隔离；不能把本轮的 prompt 禁用说成完成撤销。
- EventBox summary 当前采用安全停用策略：任一来源失效就整体不召回；还没有做到按来源局部重建摘要。下一步优先拆分多来源依赖、按有效来源重建；不得删除盒中其他有效成员。
- 旧 sourceRefs 无 revision 的故事记忆在启用 activeSourceRevisions 时 fail closed；需要后续提供待审核 / 重新提取路径，而不是猜成最新版本。
- 仍不得回退全角色 high-water mark；失效和重建必须限定于受影响 sourceRefs / derived node IDs。

### 下一步执行顺序

1. 建立 revision dependency index：从 `MemorySourceRef` 反查 MemoryNode、EventBox summary、RoomPlate、MemoryLink、Vector、Daily Archive；按 `[originBranchId, originMessageId, sourceRevision]` 精确定位，不全角色扫描回退高水位。
2. 做事务化 source supersession：在一次短 IndexedDB transaction 内将受影响 MemoryNode 标记为 superseded / 不可召回，移除或失效其向量与关联边，并登记需要重提取的 source window；网络与 LLM 调用必须在事务外。
3. EventBox 多来源处理：只有所有 summary 来源有效才允许召回；任一来源变化时安全停用旧 summary，并只使用有效原始成员重新生成，保留仍有效成员与原 EventBox 历史。
4. RoomPlate 与 Daily Archive 的来源依赖和撤销交互；Daily Archive 必须先取得用户 archiveChoice。
5. 增加 source revision lifecycle、并发 reroll / retry / delete、跨 tab、恢复备份、undo 与 RoomPlate / Daily Archive 的回归测试；最新 HEAD 的 CI 全绿后才继续下一层。
6. PR 保持 Draft，实机验收按用户要求延后。



### 2026-12-27 补充核验：summary provenance 必须完整

后续审查发现，仅聚合“存在的 sourceRefs”仍可能产生不完整 allow-list：如果一个故事 EventBox 成员缺少 sourceRefs，而另一个成员有有效 revision，简单跳过缺失项会让混合摘要看起来像全部来源都有效。已进一步收紧：

- `mergeSummarySourceRefs(sourceNodes, requireCompleteProvenance)` 在 scoped EventBox 中要求每个原料节点都有非空 sourceRefs；任一成员缺失来源 refs 时返回空 refs，完整摘要因此 fail closed。
- 自动增量压缩同时聚合 archived / live 原料与 previous summary 的来源 refs。旧 summary 自身没有可验证 refs 时，不会靠部分 archived refs 伪装为完整来源。
- 手动重新整合不使用旧 summary 内容，只从实际参与的新原始成员构建 refs；任一 scoped 成员缺失 refs 同样生成空 refs，不能获得召回许可。
- 新增 `eventBoxRegeneration.test.ts` 用例：一个成员有有效 sourceRevision、另一个成员缺失 sourceRefs 时，summary.sourceRefs 必须为空，`canRecallMemoryStoryScope` 必须拒绝该摘要。

最新功能提交：`51cef774bc24da93ccd64e40b93c2e86c96c7bd1`；回归测试提交：`ede9ff9633a6cf073ae11dcb72b5bee851b658b5`。Run #751 验证 SHA `51cef774...`，最新测试提交还需对应后续 Actions run 验证。Run #746 的 TS2304 错误已修复；Run #747（SHA 9efb8c4...）已 success。Run #748 / #749 / #750 / #751 仍需按各自 SHA 核验最终结论。

这一规则是 fail-closed 安全措施，不会自动补造旧来源。旧 EventBox summary / member provenance 不完整时，必须由后续受控重提取或用户审核修复，不能自动继承最新 revision。


### 2026-12-27｜中央剧情 revision 权威核验与手动编辑修复

#### 本轮实现

- 在 `utils/db.ts` 新增 `DB.getMessagesByIds`：按 sourceRefs 中的精确中央消息 ID，在单个只读 IndexedDB transaction 中取回原始剧情消息；不按角色扫描、不依赖聊天 high-water mark。
- 在 `storyProvenance.ts` 新增 `buildStorySourceRevisionSnapshot` 与 `isMemoryNodeSourceRevisionCurrent`。只有中央行仍存在、`metadata.source === 'story_theater'`、`theaterId` 与来源 branch 一致、且当前 `theaterRevision` 与记忆记录的 `sourceRevision` 完全相等时，节点才有效。缺行、缺 revision、错误分支、旧 revision、故事节点缺 sourceRefs 全部 fail closed。
- Memory Palace 多路检索与冷启动 fallback 都在排序前建立权威 revision snapshot；BM25 / 本地向量候选先按有效 MemoryNode ID 过滤。若一开始选中了远程向量路径、之后才发现故事来源节点，则切换到本地向量表，避免远程 Top-K 在 revision gate 前截断。
- 最终 formatter 再执行来源 revision gate，覆盖检索命中、置顶记忆和 EventBox 成员展开；rumination 候选也增加相同检查。检索阶段读取失败时使用空 snapshot，故事派生记忆不进入 prompt。
- 修复手动编辑剧情楼层的 revision 漏洞：此前 `saveMessageEdit` 只调用 `DB.updateMessage` 修改正文，不递增 revision。现在复用 `replaceStoryTheaterReply` 的 CAS + 单 IndexedDB transaction 路径，revision 递增、旧镜像删除、新获准角色镜像重建；原有 audience/acquisition/teller 校验继续生效。
- 新增中央消息 revision 回归测试，以及手动编辑后 revision / recipient mirrors 更新测试。

#### 提交与 CI 记录

- `d00bb3ac2bbc2c67bbf17bb0efcacc3c2dab6b81`：精确读取中央消息，构建权威 source revision snapshot，并将校验延伸到 Memory Palace 检索与最终 formatter。
- `ce3638143c3c70591ce55985d5260e47336b55f4`：覆盖 fallback / rerank / rumination，并处理远程向量切换；Run #754/#755 暴露 `recallOptions` 可选参数赋值问题，已在后续修复。
- `51bd62cb015b0ccb1227723b3f5876d9865bda2f`：初始化可选 `recallOptions`，Run #756（52080358592）对应 SHA 的 TypeScript、指定回归测试与生产构建均通过。
- `cad26b3aed22da1e3a5ba3e2f1c0475c4dba79ee`：手动编辑改用原子 revision 替换；Run #757 TypeScript 通过，但测试因新测试 fixture 与既有测试共用 `actor-a` 而发生数据残留，不是产品逻辑失败。
- `5ed16cc6d90f9696b8e002866f73e9edbb074645`：为手动编辑测试使用独立 recipient ID，避免跨测试共享假数据库数据。Run #758 正在验证该 SHA；只有此 SHA 的最终结果可作为本轮代码最终 CI 结论。
- PR 继续 Open / Draft / Unmerged，不合并；桌面浏览器与 Android 实机验收仍按用户要求暂缓。

#### P0 剩余边界

- 当前实现是**召回时权威 revision 校验**，不是物理删除或完整派生记忆撤销。旧 MemoryNode / Vector / BM25 index / MemoryLink 仍留在存储中，但在来源 snapshot 无法证明当前时不能进入 prompt。
- EventBox summary 已携带完整 sourceRefs；混合来源中任一 source revision 过期或成员来源不完整时整体 fail closed。尚未按有效来源局部重建。
- RoomPlate 没有 sourceRefs，Story Theater actor / mask prompt 已禁用其注入；普通聊天 RoomPlate 的 revision-aware 生命周期仍未完成。
- Daily Archive 必须沿用 `archiveChoice`：删除备份或保留快照并断开关联；不得因 reroll 静默删档。
- 下一步：最终 formatter 的近注入时刻 snapshot refresh / 并发重投边界；再做 sourceRefs dependency index 与局部 supersession；最后处理 EventBox 局部重建、RoomPlate 和 Daily Archive。


### 2026-12-27｜最终 prompt 注入前刷新来源版本

- `expandAndFormat` 不再完全信任检索阶段传入的 revision snapshot；在构建 prompt 前，重新读取可能被注入的中央 Story Theater 来源消息。
- 最终校验集合只包括当前检索命中、置顶节点、命中 EventBox 的全部成员。按 sourceRefs 精确读取中央 message IDs，不回退到全量角色扫描。
- 同时从 IndexedDB 重新读取最新 MemoryNode 行：如果检索期间节点已被删除，则丢弃旧 ScoredMemory 快照；若节点已更新，则以当前存储行的 sourceRefs 和正文进行最后校验。
- 中央消息在检索与 prompt 渲染之间被重投 / 手动编辑时，最终 revision mismatch 会阻止旧内容进入 prompt；来源读取失败时故事节点 fail closed。
- 新增 `utils/memoryPalace/formatter.test.ts`，模拟检索快照认为 revision=1，但中央消息已经是 revision=2，验证最终 formatter 重新读取中央消息并返回空结果。该测试已加入 `.github/workflows/typecheck.yml` 的指定回归测试列表。
- 本轮提交：`59a930ffa8331257bedce13fb7578ce475f74b4a`（final snapshot refresh）、`8618c7178d7bc8e78a803a9d69deb1aae84aea14`（prompt candidates 改用当前 DB 行）、`5ac949d2c6866589d6e62e3c3a5cfd024521e408`（formatter 回归测试初版）、`76ab438c252675214b7aa40b3ef4a3b5c2a40a93` 与 `258e1cb458212cada2d8ed624255560022a2f24c`（修正 workflow 多行命令续行）。
- Run #758（SHA `5ed16cc...`）已通过；Run #759 文档提交、Run #760/#761/#762/#763 的部分 job 已通过或仍在执行。Run #764 验证当前代码 SHA `258e1cb...`，其产品代码 job 最终结论尚待确认；文档提交后的 HEAD 也必须用自己的 run 验证。


### 2026-12-27｜CI 最终核验补记

- Run #764（ID `52081472197`）对功能代码 SHA `258e1cb458212cada2d8ed624255560022a2f24c` **全部通过**：TypeScript、上游同步脚本语法、指定回归测试（含新增 `formatter.test.ts`）、生产构建。
- 新增最终 formatter revision refresh 测试已纳入并通过 CI：检索阶段持有旧 revision snapshot，而中央消息已更新时，最终 prompt formatter 会重新读取中央行并拒绝旧记忆。
- 该 CI 结果只证明代码 SHA `258e1cb...`。PR 当前文档 HEAD `7b32e96...` 的 Run #765 仍需按其自身 SHA 完成；不能把 #764 的成功自动转移给后续文档提交。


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


## 2026-12-27 RoomPlate provenance P0 implementation update

- PlateEntry.sourceMemoryIds is now an optional exact-ID provenance field. Missing/empty provenance remains legacy/unknown and is never upgraded by inference.
- PlateMaterial.sourceMemoryIdsByLine keeps real MemoryNode IDs aligned with exact prompt lines. Local and Cloud Worker prompt paths share the same material representation.
- Local LLM output is filtered against a per-room source whitelist. Cloud job input round-trips aligned IDs; Worker output is filtered against the same per-room whitelist and the client validates the returned whitelist again. Invented and cross-room IDs are discarded.
- EventBox summary consolidation supplies the actual summary MemoryNode ID. Digestion internalize, synthesize_user, self_insight, and distill candidates carry the source node ID through guarded follow-ups and fallback submissions. Bootstrap and ordinary node materials preserve IDs and exclude superseded nodes.
- MemoryNodeDB.supersedeBySourceRefs now includes room_plates in the same IndexedDB transaction and removes only entries that cite an invalidated node ID. Other entries and legacy/unknown entries are retained.
- RoomPlateDB.save validates every explicitly tracked source in the same transaction as the plate write. This prevents a writer holding a pre-invalidation snapshot from resurrecting stale facts. mutatePlate returns the source-validated persisted value.
- Hard deletion through deleteMemoryNode removes directly dependent RoomPlate entries in the same transaction as node deletion.
- Regression tests added for source whitelist, cross-room rejection, source inheritance, fallback mapping, cloud round-trip, superseded material exclusion, atomic invalidation, stale-write protection, and hard-delete cleanup.
- CI now explicitly includes utils/amsgPlateJob.test.ts and worker/amsg/src/plateFire.test.ts in addition to the full utils/memoryPalace suite.

Remaining review items: verify TypeScript, new regression tests, worker build and production build on the exact PR #3 HEAD; inspect all direct RoomPlate write/read paths and ensure final prompt assembly cannot receive stale persisted entries; evaluate source invalidation for non-story deletion/edit flows and undo/restore semantics. This is an in-progress implementation, not a completed or merged feature.


==============================
十六、2026-12-28 最新工作状态覆盖（本节为当前权威记录）
==============================

### 最新 PR / 分支 / CI（2026-12-28）

仓库：`YSND1/SullyOS`

- PR #1：`feat/memory-organizer` → `master`，Open / Draft / Unmerged；HEAD `a196ce7afbac667777881f5754b81332e249758c`。仅保留为原始总集成参考。
- PR #2：`review/memory-story-core` → `master`，Open / Draft / Unmerged；HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef`。此前该 SHA 的自动标签、核心回归测试和类型检查成功。
- PR #3：`review/memory-story-integration` → `review/memory-story-core`，Open / Draft / Unmerged；当前 HEAD `56cbe86d76a65e10c20b3392e1a03f1530de400f`；95 commits、69 changed files。
- PR #3 相对 PR #2 当前 HEAD：ahead 95 / behind 119，merge base `f622ae139f7ea733cb11215932bfa2875942510f`。不要直接合并或强制 rebase；先保护 PR #2，再做依赖分析和选择性移植。
- 本轮查询 PR #3 当前 HEAD 没有对应的 pull_request workflow run。当前环境没有运行本地 pnpm tests / typecheck / build；新增测试仅代表已写入测试文件，不代表通过。
- PR #3 review thread 当前返回 40 条；本轮接口没有提供可用的 resolved 状态统计。不得批量关闭或把旧状态当作当前状态。

### 本轮新增提交

- `2b66fd0dcc1c66bd9fe6ff36f1e3b9a0fbf54467` — upstream sync 安全降级为只读验证；更新工作流、脚本和设计文档。
- `4dc296119fa047382727280161f53fe6e3bbd49a` — 虚构剧情重写保留楼层知情 stamp；仅在真实记忆写入模式下创建角色镜像；增加回归测试。
- `1581e2f695f9ae3ec6a1b3bd5b2efa827f77f12a` — 语义搜索命中只定位当前正式设定，不再把过期搜索快照写回档案；增加回归测试。
- `56cbe86d76a65e10c20b3392e1a03f1530de400f` — 修复“编辑设定”按钮进入编辑模式。

### upstream-sync 当前安全状态

- 仅保留 `workflow_dispatch` 手动验证，不再有 schedule。
- Workflow 和 job 均只有 `contents: read`；checkout 使用 `persist-credentials: false`。
- 移除了 Pages 写权限、OIDC 写权限、Pages artifact 上传和部署步骤。
- `scripts/upstream-sync.mjs` 不再执行 git push；baseline advance 只在临时 runner 工作区发生，不持久化到远端。
- 高风险路径新增 `utils/backupImportPolicy.ts`、`utils/backupTableRestore.ts` 和 `scripts/upstream-sync.mjs`。
- merge 调用显式设置 Git identity；构建设置 `GITHUB_PAGES=true`。
- 这是一项安全降级，不是完整的自动更新发布器。若要恢复自动发布，必须把候选验证和可信发布拆为两个 job：候选 job 无写凭据；发布 job 不执行候选代码，只把经校验的 commit/tree 当作数据导入。

### 本轮功能修复与测试

1. `utils/storyTheaterReply.ts`：知情 stamp 现在独立于 `writesToCharacterMemory` 解析。该开关只控制是否写角色镜像，不能清除虚构剧情中心楼层的 audience / recipient / teller 信息。
   - 新增 `utils/storyTheaterReply.test.ts` 用例：虚构剧情重写保留知情范围，但不创建角色镜像。
2. `utils/storyCanon.ts` / `StoryCanonPanel.tsx`：新增 `findCurrentStoryCanonRecord`，语义候选只用于定位当前 archive 中的正式记录；搜索快照不再覆盖当前版本、审核状态和 revision history。
   - 新增 `utils/storyCanon.test.ts` 回归用例，验证旧候选解析到当前版本。
3. `StoryCanonPanel.tsx`：编辑按钮调用 `openRecord(selected, true)`，真正进入编辑状态。
4. 以上测试尚未在 CI 或本地执行；等待正常 Git push 触发当前 HEAD 的 Actions。

### 已核实为当前代码中已有修复（不重复改动）

- BranchWorldIndex 已通过 `filterStoryBranchesByRoot(entries, root?.id)` 按主线 root 限定分支列表，避免跨故事家族使用错误分类 / 标签目录。
- RoomPlate 的 extra material 正文与 source IDs 已由 `normalizeExtraMaterialWithSources` 成对过滤。
- RoomPlate duplicate-text provenance 已通过 `provenanceChanged` 单独追踪，避免没有新增文本时丢失来源更新。
- scoped overwrite 已在同一事务内清理被删除节点的 RoomPlate 来源，并保留仍有效来源；导入 RoomPlate 来源 ID 已通过 node ID map 重映射。
- 上述 review threads 即使仍显示未解决，也必须先核对当前代码与测试，再决定是否回复或关闭。

### 下一步

1. 继续逐条核对 StoryTheater / StoryCanon / StoryPersonGraph / RoomPlate 未解决 review findings，优先修复真实的数据丢失、跨世界线泄漏、角色知情越权和并发覆盖。
2. 优先审查 `StoryTheaterSession.tsx`：character-mask-only sessions 的 worldbook、fictional floor reroll 的 stamp、summary-strategy actor continuity、图片 turn partial-save recovery、actor selectedWorldbookIds。
3. 审查 `StoryTheater.tsx` / `StoryPersonGraphPanel.tsx` 的 graph version CAS 与字段级更新，避免多标签页丢失新记录。
4. 继续检查 Memory Organizer graph 是否真正应用 generation / branch / query filters，以及 sharedWorldlines 的显式 opt-in 是否在写入路径被正确控制。
5. 从本地 `D:\Projects\SullyOS-PR3` 正常 Git 凭据 push 一个空提交以触发 PR3 当前 HEAD 的 CI；不要操作旧仓库 `D:\Projects\SullyOS`、`D:\sullyos\SullyOS` 或备份目录。
6. CI 通过前不做浏览器 / Android 实机验收，不合并 PR，不把 Draft 改为 Ready，不部署。


==============================
十七、2026-12-28 继续开发覆盖：世界书选择与人物关系图保存失败恢复
==============================

### 最新 PR / CI

- PR #3：Open / Draft / Unmerged；最近功能代码 HEAD `3427f850b4c10de324f0c9fe6c133e8cf20950eb`，随后有文档状态提交；当前精确 PR HEAD 请实时查询。
- 分支 `review/memory-story-integration`；98 commits、71 changed files。
- 相对 PR #2 当前 HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef`：ahead 98 / behind 119；merge base `f622ae139f7ea733cb11215932bfa2875942510f`。
- 当前 HEAD 没有对应的 pull_request workflow run；本轮没有执行本地测试、typecheck 或 build。不要把新增测试写成已通过。

### 新增修复

- `97140b17186adc3d2143bceff9ff3855c65eab46` — Story Theater Worldbook 选择与人物知情边界：
  - actor 专属 Prompt 只接收用户明确选中的世界书 ID，不再把角色挂载的全部私人世界书自动注入。
  - 世界书按实际接收角色过滤；不同角色的私人世界书不互相泄漏。
  - 将角色面具对应的角色卡纳入可选 Worldbook owner，修复无演员、仅角色面具会话无法解析该角色世界书的问题。
  - 新增 `utils/storyTheater.test.ts` 用例，覆盖选择 ID 限制与 mask-only 角色。
- `3427f850b4c10de324f0c9fe6c133e8cf20950eb` — Story Person Graph 保存失败时保留用户输入：
  - `persist` 现在返回明确的 boolean 成功结果。
  - 新增人物 / 新增关系只有在保存成功后才清空表单。
  - 角色卡绑定只有在图谱写入成功后才更新本地草稿状态。
  - 保存失败时保留表单内容，用户可以修正后重试。

### 仍需继续处理

1. Story Person Graph / Story Canon / Story Theater 的并发更新：当前字段级更新、版本号和 CAS 必须逐条审计，避免多标签页覆盖。
2. Summary strategy 的 actor continuity：当前对有演员的剧情不直接注入无 audience provenance 的 omniscient summary，避免泄漏；但需要设计逐角色摘要或安全回放方案，不能简单重新打开全局摘要。
3. sealed summary / archive revision 的失效与恢复。
4. 图片楼层部分保存、重掷、撤销和失败恢复。
5. Memory Organizer 的 sharedWorldlines 显式 opt-in、筛选器和召回范围必须贯通 UI、持久化、向量 topK 前过滤。
6. PR3 与 PR2 仍 diverged 98 / 119；禁止直接合并或强制重置 PR2。先分析 PR2 与 PR3 的依赖交集，再设计选择性 cherry-pick / rebase 方案。
7. 等待正常 Git push 触发当前 HEAD CI，再依据首个真实失败点修复。PR 仍保持 Draft，不合并、不部署。


==============================
十八、2026-12-28 当前状态校准（本节提交前最后一次核验）
==============================

- PR #3 仍 Open / Draft / Unmerged。
- 最近功能代码提交：`3427f850b4c10de324f0c9fe6c133e8cf20950eb`；本节前的最新文档状态提交：`af2fdde65a91e61a33639a5930157910f5732028`。
- PR #3 在本节提交前为 99 commits、71 changed files；相对 PR #2 当前 HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef` ahead 99 / behind 119，merge base `f622ae139f7ea733cb11215932bfa2875942510f`。
- 本节本身是一个文档更新提交；提交后 PR HEAD 和 ahead 计数各增加 1，最终值以 GitHub 实时查询为准。
- 对提交前 HEAD `af2fdde65a91e61a33639a5930157910f5732028` 查询，没有对应的 pull_request workflow run。
- 当前仍未执行本地 pnpm install / typecheck / tests / build；没有 CI 通过结论。
- 代码工作仍在 `review/memory-story-integration`，不改 PR base、不合并、不改 Draft 状态、不部署。


==============================
十九、2026-12-28 审查驱动修复批次（当前权威状态）
==============================

### PR / CI / Review 状态

- 仓库：`YSND1/SullyOS`；PR #3：`review/memory-story-integration` → `review/memory-story-core`。
- 本节文档更新前的代码 HEAD：`6a0acf45aedfb0f09dc3f44ab680b50efe0000a4`。
- 文档更新前 PR #3：Open / Draft / Unmerged；114 commits、78 changed files。
- 相对 PR #2 当前 HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef`：ahead 114 / behind 119；merge base `f622ae139f7ea733cb11215932bfa2875942510f`。
- 对代码 HEAD `6a0acf45aedfb0f09dc3f44ab680b50efe0000a4` 查询，没有对应的 pull_request workflow run；本轮没有本地 pnpm install / typecheck / tests / build。新增测试均为“已写入、未执行”，不得声称通过。
- PR 返回 40 条 review threads；GitHub Connector 本轮没有提供 `isResolved` 状态，不能准确统计已解决 / 未解决数量。未批量关闭、未擅自 resolve。
- 本节是代码 HEAD 之后的文档提交；提交后精确 PR HEAD 以 GitHub 实时查询为准。
- PR 保持 Draft；不合并、不改 base、不部署。

### 本轮审查后新增的修复提交

- `6b5f21f9ab32982c6bb113542822cd7de6d830e4` — Memory Organizer 图谱按 query / branch / generation 过滤；Canon 语义搜索请求增加 query / root / branch / generation / archive revision 失效保护；分支图谱脚本加载失败时移除失败 script；人物关系图使用稳定空 origin-key 常量。
- `9783c6db98614b31dd91f20407555696bf0a824a` — Story Theater 编辑器的身份锁检查改用 `storySummaryBoxes`，同时识别归档级和逐事件审核记录中的 memory conversion 回执。
- `89e1a3b5b94012c7501e3642dbae58ae8938c109` / `c6170c5d488d3a8088290d35064c15f2edb3fec6` — Story Person Graph 写入增加事务内 compare-and-swap：用 `personGraph.updatedAt` 对比打开时版本，拒绝旧标签页覆盖新人物 / 关系；面板把预期版本传到保存层。
- `2723d7c5a9ba3261219bf25cb585c00f28d59c33` / `c2d1d69607258ab2481cc4a9a45cb724af50b7c1` — 主线世界索引配置改为字段级事务补丁：只写本次实际变化的配置字段，保留并发更新的 Story Canon 与其他根记录数据；同一字段发生冲突时拒绝覆盖并提示重新打开。补充保留 Canon 与同字段冲突测试。
- `340e9d20f57cf76b5d323708ac32ec8099d86c7b` — 覆盖前备份改用 `shareOrDownloadFile`，兼容系统分享 / 下载；Group Chat 在草稿完成后、dispatch 前记录 draft / wait 统计；事件图异步创建后重新应用当前搜索词；旧门牌结果没有 provenance 字段时保持旧结构。
- `d1f35bfb3f62d4fabb2542df416252370834e570` / `9a5f24a9a410a01d0ae25bf1d243a096be16e855` / `6a0acf45aedfb0f09dc3f44ab680b50efe0000a4` — Story Theater 图片发送改为幂等分段保存：文本楼层、图片楼层、角色镜像分别使用稳定 delivery ID；文本行记录图片组 ID、文件描述和未完成标记；部分失败可用相同文本和相同文件重试，不重复创建已写入楼层；未完成图片组禁止只重试文字。
- `194f00daa1bc78f12338e716713217c8fbbd39af` / `f3e69915e2aff3574d7a329852ca80f1414e7f53` — Memory Organizer 将记忆加载错误与其他来源错误分开；成功重载会清除已恢复的记忆加载错误，但不会误清剧情索引 / 图谱错误。门牌结果 parser 保留真正缺少 `sourceMemoryIds` 的旧数据结构，同时把显式畸形 provenance 规范为空数组，并补测试。
- `492b492345664dc10c3d2fc38beb26634b57738b` — Timeline 与 Branch World Index 的删除回调先切回主列表，再显示共享删除确认弹窗，避免早退渲染导致确认弹窗根本不显示。

### 重要审查结论与边界

1. **Memory Organizer 跨世界线共享审查**：当前代码是显式 checkbox opt-in；默认范围严格，旧的共享值会经 `restrictLegacySharedRecallScope` 收紧。原 review 评论中“每次选择都会自动写入 sharedWorldlines=true”的描述与当前 HEAD 不符，不重复改造。召回过滤仍需进一步核对 UI / 持久化 / 向量 topK 前过滤是否完全一致。
2. **BranchWorldIndex 根范围**：当前已有 `filterStoryBranchesByRoot(entries, rootId)`，跨故事家族分类 / 标签不会混入当前根目录；不重复实现。
3. **RoomPlate 来源治理**：当前已有 extra material 与 source IDs 成对过滤、重复文本 provenance 更新、scoped overwrite 同事务清理失效来源、导入来源 ID remap、删除节点后触发 RoomPlate 刷新等实现。相关旧 review 必须以当前代码和测试为准，不能只按旧 diff 重复修复。
4. **Story Theater 分支世界写入**：当前世界状态使用 `patchStoryTheaterBranchWorld` 做字段级持久化；根目录配置另使用本节新增的 root trigger config patch。不能退回用 `saveStoryTheaterPreservingArchives` 覆盖完整旧 Entry。
5. **角色摘要连续性**：有演员的剧情继续 fail-closed，不把无 audience provenance 的全知 summary 注入任何角色。当前体验可能因归档摘要被封存而缺少角色专属连续性；必须设计逐角色、带来源和可见范围的 summary / replay 后再解决，不能为了“连续”重新打开全局摘要。
6. **图片发送**：新幂等逻辑仍需真实浏览器 / IndexedDB 故障注入验证，包括中心消息已写入、镜像部分写入、部分图片行已写入、元数据完成标记失败、用户停止生成等场景。
7. **上游同步**：当前仍是手动、只读候选验证器；不推送、不部署。不得把它描述成自动更新发布器。

### 尚未完成的审查项

- Story Theater sealed summary / archive revision 的恢复、失效传播与角色可见性。
- 角色专属摘要或按角色安全 replay 的设计与测试。
- Memory Organizer 严格 recall scope 在查询构建、来源校验、候选召回、向量 topK、最终注入各阶段的端到端验证。
- 图片部分保存的浏览器故障注入测试与 Android / iOS 实机测试。
- StoryPersonGraph CAS、root trigger config patch、image delivery idempotency、Organizer graph projection 等新增测试均尚未执行。
- Group Chat draft statistics、backup share/download、旧 provenance parser 的行为需要 CI 覆盖。
- PR #3 / PR #2 仍 diverged 114 / 119；继续做依赖图与选择性集成方案，不直接合并或强制 rebase。

### 下一步执行顺序

1. 从本地 `D:\Projects\SullyOS-PR3` 拉取远端最新分支，再正常 Git push 一个空提交触发当前 HEAD 的 PR CI；只操作 PR3 工作目录。
2. 先处理 CI 第一轮真实失败，跑完 typecheck、相关单测、全量单测与 build。
3. 对 Story Theater 图片幂等路径补充更细粒度单测 / 故障注入，确认 delivery ID、角色镜像和 incomplete marker 的恢复一致性。
4. 设计 per-character summary / replay，不向角色注入无知情来源的全知摘要。
5. 审查 Memory Organizer recall scope 到向量 topK 的完整链路，并补严格隔离正反例。
6. CI 稳定后再做浏览器 / Android / iOS 测试；PR 继续 Draft，不合并、不部署。


---

## 2026-12-28 增量审查记录｜Review Thread 复核与 sealed summary 设计边界

### GitHub 当前事实（本次重新读取）
- PR #3 当前 HEAD：`12399979ae2fff12a18ae1f464d74891d05e78af`；仍为 Open / Draft / Unmerged。
- PR #3 当前 HEAD 对应 `pull_request` workflow runs：0；不得报告 PR #3 CI 已通过。
- PR #2 当前 HEAD：`01e22111d43a32603ba2ab6c0fca30b9833124ef`；仍为 Open / Draft / Unmerged，Core 保持独立。
- PR #3 的 40 条 review threads：22 resolved、18 unresolved；其中 2 条 unresolved 且仍指向当前代码，16 条 unresolved 但 GitHub 标记为 outdated。outdated 不等于自动解决，仍需逐条归档原因或核验后处理。

### 本轮已按当前源码证据解决的 9 条 review threads
以下问题在当前 PR #3 HEAD 已有对应实现，已逐条核对代码后在 GitHub 标记 resolved：
- `StoryCanonPanel.tsx`：语义搜索请求使用 request ID、query 与 scope 快照，丢弃过期结果。
- `StoryPersonGraphPanel.tsx`：保存返回显式 boolean；保存失败不清空新增人物/关系表单。
- `StoryTheaterReply.ts`：知识 stamp 的解析与镜像写入开关分离；虚构剧情编辑/重掷保留有效 audience stamp。
- `.github/workflows/upstream-sync.yml`：已改为手动 workflow_dispatch、只读 contents 权限、checkout `persist-credentials: false`；候选工作区只验证，不推送、不部署。旧 critical finding 针对的是早期带写 token 的 workflow，不能套用到当前版本。
- `.github/workflows/upstream-sync.yml`：Pages build 已设置 `GITHUB_PAGES: 'true'`。
- `MemoryEventGraphPanel.tsx`：图实例创建完成时立即按 `queryRef.current` 应用搜索状态；搜索 effect 也会在 query / elements 变化时更新。
- `MemoryOrganizerPanel.tsx`：reload 成功时清除 `memoryReloadError`，避免旧错误遮挡新加载的数据。
- `scripts/upstream-sync.mjs`：高风险路径已覆盖 `backupFormat.ts`、`backupImportPolicy.ts`、`backupTableRestore.ts`。
- `utils/amsgPlateJob.test.ts`：legacy item 缺少 `sourceMemoryIds` 时 parser 保留原字段形态；malformed 字段才规范化为空数组，当前测试已覆盖该兼容行为。

以上 9 条已解决的 thread 不代表当前 HEAD 的 CI 已通过；它们是源码级问题核验和 review 状态清理。

### 当前仍需处理的 2 条有效 review threads

1. **角色专属 sealed summary / 归档连续性**
   - Thread：`PRRT_kwDOWhFowc7JTDb6`（路径 `components/date/story/StoryTheaterSession.tsx`，当前仍 unresolved）。
   - 当前实现：`StoryTheaterArchive` 只保存一个全局 `summary` 或逐条 reviewItems；没有 holder / audience / per-recipient summary / source revision manifest。
   - `StoryTheaterKnowledgeStamp` 已存在，字段包括 audience（public_story / recipients）、acquisition、recipientCharacterIds、tellerCharacterId；`selectStoryTheaterMessagesVisibleToCharacter` 与 `selectStoryTheaterPublicMessages` 已提供按角色和公共受众筛选助手楼层的基础规则。
   - `StoryTheaterSession` 当前仅在无 actors 且 user mask 的场景注入全局 summary；有 actors 时排除 summary，避免把未分级的全知摘要泄漏给角色。这一保护必须保留，不能通过重新打开全局摘要注入来“修复”连续性。
   - **建议的数据模型方向（尚未实现）：** 对每个归档事件保存按持有人隔离的 summary projection；每份 projection 至少包含 holderCharacterId / audience、Story / Generation / Branch scope、来源 message IDs 与各自 theaterRevision、source digest、生成 revision、失效状态。公共 projection 只从明确标记 public_story 的来源生成；角色 projection 只从明确授权该 holder 的来源生成。来源范围或 revision 改变时，失效对应 projection 及其派生记忆。
   - 生成时必须以原始来源楼层为输入做 projection-specific summarization，不能先生成全局摘要再按角色“裁剪”；摘要可能合并或改写多条事实，后置裁剪无法证明每个主张的来源权限。
   - 用户输入楼层是 prompt / 推进指令，不应仅因其存在于剧情历史就自动被当作角色已知事实；需要以助手叙事中明确呈现的内容或独立 acquisition evidence 为依据。
   - 多角色 prompt：角色 A 只接收 A 的 projection，角色 B 只接收 B 的 projection；共享导演上下文只接收公共 projection。用户侧旁白可保留独立的 narrator-only projection，但不得复用为角色知识。
   - 尚需决定 legacy archive（无 audience / revision provenance）的处理：默认不得提升为 public 或任何角色可知；保留给用户侧查看，或要求用户人工确认并生成新的可追溯 projection。
   - 这项工作需要 schema、archive generation / review、prompt compilation、source invalidation 和回归测试一起改，不能只改 `summaries` 条件。

2. **第三方代码授权与许可边界**
   - Thread：`PRRT_kwDOWhFowc7JTEEp`（路径 `docs/third-party-license-obligations.md`，当前仍 unresolved）。
   - 已确认的边界：用户对 SullyOS Fork 二改的授权，解决的是 SullyOS 本体 / fork 的授权前提；它本身不自动替第三方项目作者授予其代码复制或改编权限。
   - 继续做上游研究、架构比较、接口映射和测试规格不应被许可标签阻断；但真正复制或改编第三方代码时，仍需按该具体来源的适用许可证或明确书面授权处理，并保留版权、LICENSE、NOTICE、依赖和来源记录。
   - 后续文档措辞应区分“继续审查与技术评估”与“实际复制/分发第三方代码”，避免把用户的 SullyOS 授权扩大解释为第三方作者许可，也避免把 license review 写成停止研究的理由。

### PR #3 当前集成边界
- 不直接把 PR #3 整体合并到 PR #2；两个分支仍需以 PR #2 当前 HEAD 为 Core 基线建立新的 integration branch。
- 本轮只清理了有源码证据支持的 review 状态，没有修改产品代码，也没有运行测试。
- 当前 HEAD 的 CI 仍为空；下一步优先完成 sealed summary 数据模型 / 流程设计与 PR #3→PR #2 文件级移植矩阵，再选择可在 CI 证明的最小实现。


## 2026-12-28 第二轮 Review Thread 清理｜outdated finding 逐条复核

- 对 GitHub 标记为 outdated 的 16 条 unresolved threads 逐条对照 PR #3 当前 HEAD 的代码与调用链；其中 16 条均已找到当前实现或已移除的旧路径，并在核验后关闭。
- 其中 StoryTheater 删除确认框的旧 finding 曾指出 Timeline / World Index 的 early-return 绕过弹窗。当前两个 `onDelete` 回调均会在设置 `deletingEntry` 的同时切回 `list`，因此组件重新渲染时进入包含删除确认弹窗的主视图；该修复已在当前代码中，不需要再改动。
- upstream-sync 的“保留旧 Pages build assets” finding 对应的旧部署 / 上传步骤已从当前手动只读验证 workflow 中移除，不再适用。
- 其余逐条核验并关闭的项目包括：Round-Robin 草稿统计在 orchestrate / dispatch 前记录、Cytoscape 失败脚本移除后可重试、Canon 搜索候选回到当前权威记录、PersonGraph / Canon 并发版本 CAS、分支世界 root 字段级 patch、角色面具 Worldbook 归属、图片轮次幂等重试、演员请求尊重已选 Worldbook、覆盖前完整备份走 shareOrDownloadFile、Canon 编辑按钮、稳定空 origin-key 数组、已转化记忆参与 generation identity lock、Memory Organizer 图模式过滤、upstream-sync merge Git identity。
- 当前 PR #3 的 40 条 review threads：**38 resolved / 2 unresolved**。剩余两条当前有效项仍是角色专属 sealed summary 与第三方代码许可边界；不以关闭线程替代实现或 CI 验证。
- 本轮只更新 GitHub review thread 状态，没有修改产品代码；PR #3 HEAD 仍为 `19b0b008fc6f9e0615f477ed80f2febdfbd48087`，该 HEAD 的 PR Actions runs 仍为空。


---

## 2026-12-28 PR #2 Core 上的选择性集成分支

### Integration branch / draft PR
- 新建分支：`integration/pr2-core-pr3-ui`，严格从 PR #2 Core HEAD `01e22111d43a32603ba2ab6c0fca30b9833124ef` 创建；未改动 PR #2 或 PR #3 原分支。
- 新建 Draft PR #4：[Selective PR3 UI port on PR2 Core](https://github.com/YSND1/SullyOS/pull/4)，base `review/memory-story-core`，head `integration/pr2-core-pr3-ui`。
- PR #4 是暂存集成 / CI 验证 PR，不代表准备合并；保持 Draft / Unmerged。
- 当前集成分支 head：`afcc8aca89cc884629a8ce02539ed6fcc6e81861`；29 commits、23 changed files。
- PR #4 创建后 GitHub Actions workflow runs 与 combined status 均为空；不能声称类型检查已运行或通过。GitHub Contents API 创建的提交没有触发 pull_request workflow；需后续正常 push 触发。

### 已选择性移植到 integration branch
1. 项目文档 7 项：`DEVELOPMENT-HANDOFF.md`、`memory-architecture-decisions.md`、`memory-feature-reuse-matrix.md`、`memory-review-and-extras-design.md`、`memory-worldline-roadmap.md`、`third-party-license-obligations.md`、`upstream-update-design.md`。
2. 图谱静态资源与许可：`public/vendor/README.md`、Cytoscape-Dagre / Dagre LICENSE、Cytoscape / Dagre vendor JS。
3. UI 面板 10 项：BranchWorldIndexPanel、CompassWizard、MemoryEventGraphPanel、StoryBranchGraph、StoryCanonPanel、StoryPersonGraphPanel、StoryPlotSearchPanel、StoryTimelinePanel、MemoryOrganizerPanel、MemoryOrganizerRulesPanel。

### 仍未完成的集成
- 尚未将 PR #3 的 `StoryTheater.tsx` 导航与面板入口完整接入 PR #2 的现有 StoryTheaterSession。
- PR #3 的 `StoryTheaterSession.tsx` 与 PR #2 Core 版本存在大量差异（PR #2 文件约 104 KB，PR #3 文件约 169 KB），不得整文件覆盖。需要围绕 worldline navigation、Compass、Canon / PersonGraph、per-actor prompt 与图片持久化 helper 做逐段适配。
- PR #3 `storyTheaterArchive.ts` 有 PR #2 尚缺的 CAS / field-patch helper：`saveStoryPersonGraphAtomic`、`patchStoryTheaterRootTriggerConfig`、`patchStoryTheaterBranchWorld` 等；需逐个对照 PR #2 的事务与归档实现后移植，不可用 PR #3 整个文件覆盖 PR #2 Core。
- 需要核对所有 UI 面板在 PR #2 类型和 API 下的 TypeScript 兼容性；目前尚未获得 PR #4 CI 结果。
- sealed summary / per-holder archive projection 仍是未实现的独立阻断项。

### 下一步
1. 为 PR #2 Core 的 `storyTheaterArchive.ts` 逐个移植缺失的事务 helper，并新增并发 / 字段保留测试。
2. 以 PR #2 的 `StoryTheater.tsx` 为基线，选择性接入 Branch World Index、Canon、Person Graph UI；先不覆盖 Session。
3. 对 StoryTheaterSession 只移植单个经过审查的功能片段，每一片段都核对 PR #2 的 knowledge / provenance / source revision 契约。
4. 在可用的正常 Git push 环境触发 PR #4 typecheck、相关 Vitest 与 build；无 CI 前不把该分支标记为可合并。
5. 保持 PR #2 / PR #3 / PR #4 全部 Draft / Unmerged，直至集成和回归验收完成。


## 2026-12-28 Integration PR #4｜新增原子事务 helper

- 在 PR #2 Core 的 `utils/storyTheaterArchive.ts` 中选择性移植 PR #3 的 3 个 helper（没有替换整个 archive 文件）：
  - `patchStoryTheaterRootTriggerConfig`：仅合并本编辑器实际修改的 root trigger-config 字段；如果同一字段已被其他页面改成第三个值，则 fail closed，避免覆盖。
  - `saveStoryPersonGraphAtomic`：以 `personGraph.updatedAt` 做 compare-and-swap，校验 schema / storyId，在同一个 IndexedDB transaction 中保存。
  - `patchStoryTheaterBranchWorld`：在最新分支记录上做 field-level patch，保留其它并发修改的 world 字段。
- 新增依赖 imports：`StoryBranchTriggerConfig`、`StoryBranchWorldConfig`、`StoryPersonGraph`、`normalizeBranchWorldTriggerConfig`、`createDefaultBranchWorldTriggerConfig`、`normalizeStoryPersonGraph`；这些类型与 helper 在 PR #2 Core 上均已存在。
- 代码提交：`3de0b83df2e5ce0e000cb8656f55c77c69d29d4d`。
- 尚未运行 TypeScript / Vitest；PR #4 当前 HEAD 需重新读取，Actions 尚无结果。以上 helper 仍属于待 CI 验证的移植，不标记为已验证。
- 继续遵守：不覆盖 PR #2 的完整 `storyTheaterArchive.ts`，不整体替换 `StoryTheaterSession.tsx`；后者在 PR #2 与 PR #3 之间存在大量不兼容差异。


## 2026-12-28 PR #4｜新增原子事务回归测试（尚未执行）

- 从 PR #3 `utils/storyTheaterArchive.test.ts` 选择性移植 3 组测试到 PR #4 的 PR #2 Core 测试文件：
  1. 两个并发 field-level branch-world patch 不互相覆盖，且保留 archive。
  2. Person Graph CAS 拒绝 stale tab 覆盖另一个 tab 已保存的 graph。
  3. Root trigger config patch 保留更新后的 Story Canon，并拒绝同一字段的冲突编辑。
- 测试依赖与新增 helper imports 已加入；没有覆盖 PR #2 原有 archive tests。
- 提交：`1636d60133debbb8649805e332b3bb13a7a8b8f9`。
- 这些测试尚未执行；仍需在可运行的 pnpm / Vitest 环境和 PR CI 中验证。
