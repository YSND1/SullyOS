import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const mode = process.argv[2] || 'prepare';
const configPath = '.github/upstream-base.json';

function git(args, options = {}) {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
}

function output(name, value) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${String(value)}\n`);
}

function summary(value) {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${value}\n\n`);
}

function block(title, details) {
    summary(`## Upstream sync: ${title}\n\n${details}`);
    output('needs_tests', 'false');
    output('status', 'blocked');
}

const config = JSON.parse(readFileSync(configPath, 'utf8'));
const upstreamRemote = 'upstream';
const upstreamRef = `${upstreamRemote}/${config.branch}`;

if (mode === 'prepare') {
    const currentBranch = git(['branch', '--show-current']);
    if (currentBranch !== 'master') {
        block('停止：当前分支不是 master', `工作流只会自动更新默认分支 master；当前分支为 \`${currentBranch}\`。`);
        process.exit(0);
    }

    try {
        git(['remote', 'get-url', upstreamRemote]);
    } catch {
        git(['remote', 'add', upstreamRemote, `https://github.com/${config.upstream}.git`]);
    }
    git(['fetch', '--no-tags', upstreamRemote, config.branch]);

    const upstreamSha = git(['rev-parse', upstreamRef]);
    const headSha = git(['rev-parse', 'HEAD']);
    if (upstreamSha === config.baseSha) {
        summary(`## Upstream sync: 已是最新\n\n上游 \`${config.upstream}/${config.branch}\` 当前没有新提交。`);
        output('needs_tests', 'false');
        output('status', 'current');
        process.exit(0);
    }

    const baseIsLocalAncestor = (() => {
        try { git(['merge-base', '--is-ancestor', config.baseSha, headSha]); return true; }
        catch { return false; }
    })();
    const baseIsUpstreamAncestor = (() => {
        try { git(['merge-base', '--is-ancestor', config.baseSha, upstreamSha]); return true; }
        catch { return false; }
    })();
    if (!baseIsLocalAncestor || !baseIsUpstreamAncestor) {
        block('需要人工处理：同步基线不再是共同祖先', `记录的上游基线 \`${config.baseSha}\` 不是当前 Fork 与上游的共同祖先。为避免错误三方合并，本次没有修改任何代码。`);
        process.exit(0);
    }

    // A manual sync may already have brought this upstream commit into the Fork
    // while the stored baseline lagged behind. Advance the baseline without
    // attempting an empty merge commit.
    const alreadyIncludesUpstream = (() => {
        try { git(['merge-base', '--is-ancestor', upstreamSha, headSha]); return true; }
        catch { return false; }
    })();
    if (alreadyIncludesUpstream) {
        config.baseSha = upstreamSha;
        writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
        git(['add', configPath]);
        git(['-c', 'user.name=SullyOS Upstream Sync', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-m', `chore(upstream): advance base to ${upstreamSha.slice(0, 12)}`]);
        summary(`## Upstream sync: 基线已追平（仅本次验证环境）\n\nFork 已经包含上游提交 \`${upstreamSha}\`。本次只在临时工作区更新同步基线，不推送、不部署；如需持久化基线，须由可信维护者单独审核提交。`);
        output('needs_tests', 'false');
        output('status', 'baseline_advanced_unpublished');
        process.exit(0);
    }

    const localPaths = new Set(git(['diff', '--name-only', config.baseSha, 'HEAD']).split('\n').filter(Boolean));
    const upstreamPaths = git(['diff', '--name-only', config.baseSha, upstreamSha]).split('\n').filter(Boolean);
    const overlap = upstreamPaths.filter(path => localPaths.has(path)).sort();
    const highRiskPatterns = [
        /^types\.ts$/,
        /^package\.json$/,
        /^pnpm-lock\.yaml$/,
        /^utils\/db\.ts$/,
        /^utils\/memoryPalace\//,
        /^utils\/backupFormat\.ts$/,
        /^utils\/backupImportPolicy\.ts$/,
        /^utils\/backupTableRestore\.ts$/,
        /^scripts\/upstream-sync\.mjs$/,
        /^utils\/storyTheater/,
        /^utils\/storyChronology\.ts$/,
        /^utils\/characterMemory/,
        /^\.github\/workflows\//,
    ];
    const highRisk = upstreamPaths.filter(path => highRiskPatterns.some(pattern => pattern.test(path))).sort();

    if (overlap.length || highRisk.length) {
        const rows = [
            overlap.length ? `### 与本地自改重叠的文件\n${overlap.map(path => `- \`${path}\``).join('\n')}` : '',
            highRisk.length ? `### 高风险上游文件（需人工复核）\n${highRisk.map(path => `- \`${path}\``).join('\n')}` : '',
            `上游新提交：\`${upstreamSha}\`。本次已停止自动应用，当前运行版本保持不变。`,
        ].filter(Boolean).join('\n\n');
        block('检测到冲突风险，等待人工审核', rows);
        process.exit(0);
    }

    try {
        git(['-c', 'user.name=SullyOS Upstream Validation', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'merge', '--no-commit', '--no-ff', upstreamRef]);
    } catch (error) {
        try { git(['merge', '--abort']); } catch { /* no merge state to abort */ }
        block('三方合并失败', `尝试合并上游提交 \`${upstreamSha}\` 失败。Git 已尝试中止合并；没有推送任何更新。请查看本次 Actions 日志。`);
        process.exit(0);
    }

    writeFileSync('.git/upstream-sync-pending.json', JSON.stringify({ upstreamSha, baseSha: config.baseSha }, null, 2) + '\n');
    summary(`## Upstream sync: 无重叠变更，进入验证\n\n上游提交 \`${upstreamSha}\` 已在临时工作区合并。接下来将运行类型检查、单元测试和正式构建；全部通过后才会推送。`);
    output('needs_tests', 'true');
    output('status', 'ready');
    process.exit(0);
}

if (mode === 'finalize') {
    let pending;
    try { pending = JSON.parse(readFileSync('.git/upstream-sync-pending.json', 'utf8')); }
    catch { throw new Error('找不到待验证的上游同步记录；拒绝推送。'); }

    config.baseSha = pending.upstreamSha;
    writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
    git(['add', '-A']);
    git(['-c', 'user.name=SullyOS Upstream Sync', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-m', `chore(upstream): sync ${config.upstream} at ${pending.upstreamSha.slice(0, 12)}`]);
    summary(`## Upstream sync: 候选验证通过（未发布）\n\n上游 \`${config.upstream}/${config.branch}\` 的候选提交 \`${pending.upstreamSha}\` 已通过类型检查、单元测试与构建。本工作流仅验证，不推送、不部署；请由可信维护者审查候选差异后另行发布。`);
    output('status', 'verified_unpublished');
    process.exit(0);
}

throw new Error(`未知模式：${mode}`);
