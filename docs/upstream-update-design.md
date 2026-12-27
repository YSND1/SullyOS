# 上游 SullyOS 安全更新器

上游仓库：qegj567-cloud/SullyOS  
本 Fork：YSND1/SullyOS  
开发分支：feat/memory-organizer

## 当前工作方式

- GitHub Actions 每 12 小时检查一次上游 master，也允许从 Actions 页面手动触发。
- 检查器保存上次成功同步的 upstream commit SHA。
- 以该 SHA 为共同基线，对比 Fork 与上游两边各自修改了哪些文件。
- 上游更新文件与 Fork 自改文件完全不重叠，且没有触及核心路径时，才自动进行三方合并。
- 合并后运行 pnpm typecheck、pnpm test:run、pnpm build；全部成功才提交并推送 Fork master。
- 使用同一次工作流部署已验证的 Pages 构建产物，避免 GITHUB_TOKEN 推送不会触发其他 push 工作流的问题。

## 自动停下的情况

以下文件/变更属于高风险，检测到就只生成报告，不自动应用：
- types.ts、utils/db.ts、IndexedDB 与记忆宫殿数据库；
- MemoryNode、EventBox、记忆提取/召回/压缩；
- Story Theater、剧情时间、分支模型；
- backup、export、import、migration；
- package.json、pnpm-lock.yaml 和依赖变更；
- GitHub Actions workflows；
- 同一文件被 Fork 与上游同时修改；
- 同步基线不再是共同祖先，或三方合并失败。

这比简单按版本号自动覆盖更保守。上游对记忆系统的改动非常可能触碰上述高风险路径，因此这类更新需要人工看差异后再决定怎么移植。

## 启用与操作

1. 先将 feat/memory-organizer 的 PR #1 审核通过并合入 master。
2. 合并后到 GitHub 仓库 Actions 页，确认 “Safe upstream SullyOS sync” 工作流已启用。
3. 可以等待计划任务，或手动选择 Run workflow。
4. 低风险更新完成后，工作流摘要会显示上游 SHA 和检查结果；高风险/冲突则会列出文件并保持当前版本不变。

## 当前限制

- 这是仓库级 GitHub Actions 自动更新器，不是应用内设置页。
- 目前没有“只提醒”/“低风险自动合并”两个 GUI 开关；要改变行为需修改工作流或停用该 workflow。
- GitHub Actions 需要仓库允许 workflow 写入 contents，Pages environment 允许部署。若仓库启用了 branch protection / required approvals，推送会失败且不会覆盖受保护分支。
- 自动同步只同步程序源码和静态资源；绝不上传用户聊天、记忆、向量、API Key 或角色资料。
- 它不做用户数据 schema 自动迁移；凡涉及核心 schema/备份路径的上游更新均停止，留给人工处理。

## 安全回滚

- 同步失败的合并会中止，不推送到 master。
- 自动更新只会在验证通过后创建同步提交。
- 若部署步骤失败，源码提交可能已经成功推送，但网站仍保持上一个已部署版本；工作流会显示部署失败，需要手动重试部署。
- 上游基线文件只记录 commit SHA，不保存用户数据。
