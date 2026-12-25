# 第三方项目移植与社区义务清单

这份清单区分“可借鉴交互”“可以复制的代码”和“复制后要承担的许可证义务”。公开可下载不代表允许任意复制；必须按每个项目当前 LICENSE 原文执行。

## 可考虑直接移植的宽松许可项目

| 项目 | 已核实许可 | 对 SullyOS 有用的能力 | 移植时要做什么 |
|---|---|---|---|
| [SillyTavern User Persona Forge](https://github.com/unfallen-314/SillyTavern-UserPersonaForge) | MIT | 身份模板、留空交给 AI 生成、生成后编辑与重生成 | 保留原作者版权声明和 MIT LICENSE；只移植与罗盘身份字段相关的小块 |
| [SillyTavern Timelines](https://github.com/SillyTavern/SillyTavern-Timelines) | MIT | 分支时间轴、跳转来源、分支搜索交互 | 保留版权和 LICENSE；适配 SullyOS 的 IndexedDB 与 Story Theater，不直接依赖酒馆运行时 |
| [Lorebook Manager](https://github.com/XaYS-101/Lorebook-Manager-Silly-Tavern) | MIT | 搜索过滤、高亮、定位导航 | 保留版权和 LICENSE；只借鉴搜索/导航实现，不把世界书搜索当剧情搜索引擎 |
| [BetterSimTracker](https://github.com/ghostd93/BetterSimTracker) | MIT | 状态变化追踪的实现参考 | 项目 README 标注维护状态不活跃；不作为核心依赖，采用前先检查当前代码与许可证 |

## 需要先完成许可核验 / 不直接复制

| 项目 | 已知情况 | 当前策略 |
|---|---|---|
| [StatefulLore](https://github.com/cgstever/StatefulLore) | 结构化状态、状态快照和 HUD 的架构值得参考；本次没有可靠取得其 LICENSE 原文 | 暂时只借鉴概念，不复制代码、不打包依赖；拿到明确 LICENSE 再评估 |
| [Another Universe](https://github.com/mangkoodkung/another-universe) | 定制许可；要求衍生项目持续免费、开源、不得闭源/商业分发，并承担署名及源码可得义务 | 不把它当作标准 MIT/BSD 许可；除非明确接受并履行其完整定制条款，否则只借鉴高层交互思路 |

## Copyleft 代码：暂不直接移植

| 项目 | 已核实许可 | 风险与策略 |
|---|---|---|
| [SillyTavern CharacterStats](https://github.com/khangdh0202/SillyTavern-CharacterStats) | GPL-3.0 | 可参考状态模型，不复制实现；如要复制，先审查整个衍生作品的许可与对应源码提供义务 |
| [NPC State Delta](https://github.com/kohz87/npc_state_delta) | AGPL-3.0 | 暂不复制代码；网络提供服务时的对应源码义务需要特别评估 |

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
