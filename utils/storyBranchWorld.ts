import type {
    StoryTheaterEntry,
    StoryBranchStatusTag,
    StoryBranchTriggerConfig,
    StoryBranchTriggerKeyword,
    StoryBranchWorldCategory,
    StoryBranchWorldTag,
    StoryBranchWorldConfig,
    StoryBranchWorldKind,
    StoryBranchMemoryMode,
} from '../types';

/** Return only branches owned by the selected root; never mix catalogs across story families. */
export function filterStoryBranchesByRoot(
    entries: StoryTheaterEntry[],
    rootId?: string,
): StoryTheaterEntry[] {
    if (!rootId) return [];
    return entries.filter(entry => entry.branch?.rootId === rootId);
}

/** Resolve a branch's visual depth inside its own root. Invalid, orphaned or cyclic
 * parent chains fail closed to depth 0 instead of being displayed as trusted nesting. */
export function getStoryBranchDepth(
    entry: StoryTheaterEntry,
    entries: StoryTheaterEntry[],
    rootId?: string,
): number {
    const expectedRootId = rootId || entry.branch?.rootId;
    if (!expectedRootId || entry.id === expectedRootId || entry.branch?.rootId !== expectedRootId) return 0;
    const byId = new Map<string, StoryTheaterEntry>();
    const ambiguousIds = new Set<string>();
    for (const item of entries) {
        if (byId.has(item.id)) ambiguousIds.add(item.id);
        else byId.set(item.id, item);
    }
    // Both the requested entry and its root anchor must be unique. A duplicated
    // root ID makes even a direct child ambiguous, so never trust that shortcut.
    if (ambiguousIds.has(entry.id) || ambiguousIds.has(expectedRootId)) return 0;
    const root = byId.get(expectedRootId);
    if (!root || root.branch) return 0;
    const visited = new Set<string>([entry.id]);
    let current = entry;
    let depth = 0;

    while (current.branch) {
        if (current.branch.rootId !== expectedRootId) return 0;
        const parentId: string = String(current.branch.parentId || current.branch.rootId);
        if (parentId === expectedRootId) return depth + 1;
        if (visited.has(parentId) || ambiguousIds.has(parentId)) return 0;
        visited.add(parentId);
        const parent = byId.get(parentId);
        if (!parent) return 0;
        if (!parent.branch) return parent.id === expectedRootId ? depth + 1 : 0;
        if (parent.branch.rootId !== expectedRootId) return 0;
        depth += 1;
        current = parent;
    }
    return 0;
}

export const DEFAULT_BRANCH_WORLD_CATEGORIES: StoryBranchWorldCategory[] = [
    { id: 'compass', label: '造梦罗盘世界' },
    { id: 'natural_dream', label: '自然梦境' },
    { id: 'roleplay', label: '临时角色扮演' },
    { id: 'hypothesis', label: '假设体验' },
    { id: 'other', label: '其他分支世界' },
];

export const BRANCH_WORLD_KIND_LABELS: Record<StoryBranchWorldKind, string> = {
    compass: '造梦罗盘世界',
    natural_dream: '自然梦境',
    roleplay: '临时角色扮演',
    hypothesis: '假设体验',
    other: '其他分支世界',
};

/** High precision by default: generic words such as “做梦” are deliberately excluded. */
export const DEFAULT_BRANCH_WORLD_TRIGGERS: StoryBranchTriggerKeyword[] = [
    { id: 'compass-open-1', phrase: '打开造梦罗盘', kind: 'compass' },
    { id: 'compass-open-2', phrase: '开启造梦罗盘', kind: 'compass' },
    { id: 'compass-open-3', phrase: '使用造梦罗盘', kind: 'compass' },
    { id: 'compass-enter-1', phrase: '进入罗盘世界', kind: 'compass' },
    { id: 'compass-enter-2', phrase: '通过造梦罗盘进入', kind: 'compass' },
    { id: 'branch-world-1', phrase: '进入一个平行世界', kind: 'compass' },
    { id: 'branch-world-2', phrase: '开启一个新世界', kind: 'compass' },
    { id: 'dream-enter-1', phrase: '进入自然梦境', kind: 'natural_dream' },
    { id: 'dream-enter-2', phrase: '开始一场梦魇', kind: 'natural_dream' },
    { id: 'roleplay-enter-1', phrase: '开始临时角色扮演', kind: 'roleplay' },
    { id: 'roleplay-enter-2', phrase: '进入角色扮演情境', kind: 'roleplay' },
    { id: 'hypothesis-enter-1', phrase: '体验一个假设世界', kind: 'hypothesis' },
];

export function createLegacyBranchWorldConfig(
    entry: { id: string; title: string; branch?: { name?: string } },
    kind: StoryBranchWorldKind,
): StoryBranchWorldConfig {
    return {
        version: 1,
        kind,
        worldName: entry.branch?.name || entry.title || '',
        worldNameAuthor: 'user',
        creator: 'user',
        settingAuthor: 'user',
        setting: '',
        eraAuthor: 'user',
        era: '',
        sceneAuthor: 'user',
        scene: '',
        rulesAuthor: 'user',
        rules: '',
        participants: [],
        allowMidCourseChanges: true,
        allowedChanges: {
            cognition: false,
            hypnosis: false,
            appearance: false,
            personality: false,
            gender: false,
            compulsions: false,
            worldRules: false,
        },
        worldEditor: 'user',
        endControl: 'user',
        exitCarryover: 'none',
        entryRequest: '',
        entryRequestSent: true,
        status: 'active',
        categoryId: kind,
        createdAt: Date.now(),
    };
}

export function createDefaultBranchWorldTriggerConfig(): StoryBranchTriggerConfig {
    return {
        enabled: true,
        keywords: DEFAULT_BRANCH_WORLD_TRIGGERS.map(item => ({ ...item })),
        allowNestedWorlds: false,
        categories: DEFAULT_BRANCH_WORLD_CATEGORIES.map(item => ({ ...item })),
        tags: [],
    };
}

export function normalizeBranchWorldTriggerConfig(
    value?: Partial<StoryBranchTriggerConfig> | null,
): StoryBranchTriggerConfig {
    const source = Array.isArray(value?.keywords) ? value!.keywords! : DEFAULT_BRANCH_WORLD_TRIGGERS;
    const keywords = source.flatMap((item, index) => {
        const phrase = String(item?.phrase || '').trim().slice(0, 80);
        if (!phrase) return [];
        const kind = (['compass', 'natural_dream', 'roleplay', 'hypothesis', 'other'] as string[]).includes(item.kind)
            ? item.kind : 'compass';
        return [{ id: String(item.id || `world-trigger-${index + 1}`), phrase, kind }];
    }).slice(0, 40);
    const categorySource = Array.isArray(value?.categories) ? value.categories : DEFAULT_BRANCH_WORLD_CATEGORIES;
    const seenCategoryIds = new Set<string>();
    const categories = categorySource.flatMap((item, index) => {
        const id = String(item?.id || `world-category-${index + 1}`).trim().slice(0, 80);
        const label = String(item?.label || '').trim().slice(0, 40);
        if (!id || id === 'unclassified' || !label || seenCategoryIds.has(id)) return [];
        seenCategoryIds.add(id);
        // Ignore legacy category.kind metadata. World behavior belongs to world.kind.
        return [{ id, label }];
    }).slice(0, 40);
    const tagSource = Array.isArray(value?.tags) ? value.tags : [];
    const seenTagIds = new Set<string>();
    const tags = tagSource.flatMap(item => {
        // Unlike legacy category migration, tags have no historical fixed IDs:
        // malformed records without an explicit stable ID must be discarded.
        const id = String(item?.id || '').trim().slice(0, 80);
        const label = String(item?.label || '').trim().slice(0, 40);
        if (!id || !label || seenTagIds.has(id)) return [];
        seenTagIds.add(id);
        return [{ id, label }];
    }).slice(0, 100);
    return {
        enabled: value?.enabled !== false,
        keywords,
        allowNestedWorlds: value?.allowNestedWorlds === true,
        categories,
        tags,
    };
}

export function normalizeBranchWorldTagIds(value: unknown, tags: StoryBranchWorldTag[] = []): string[] {
    if (!Array.isArray(value)) return [];
    const validIds = new Set(tags.map(tag => tag.id));
    return [...new Set(value.map(item => String(item || '').trim()).filter(id => id && validIds.has(id)))].slice(0, 30);
}

function isNegatedOccurrence(text: string, index: number): boolean {
    const prefix = text.slice(Math.max(0, index - 12), index);
    return /(?:不|不要|别|无需|不用|不想|暂时不|取消|停止)\s*$/.test(prefix);
}

/** Return the first configured high-precision trigger in a user message. */
export function matchBranchWorldTrigger(
    message: string,
    config?: Partial<StoryBranchTriggerConfig> | null,
    currentlyInWorld = false,
): StoryBranchTriggerKeyword | undefined {
    const normalized = normalizeBranchWorldTriggerConfig(config);
    if (!normalized.enabled || (currentlyInWorld && !normalized.allowNestedWorlds)) return undefined;
    const text = String(message || '');
    for (const keyword of normalized.keywords) {
        const at = text.toLocaleLowerCase().indexOf(keyword.phrase.toLocaleLowerCase());
        if (at < 0 || isNegatedOccurrence(text, at)) continue;
        return keyword;
    }
    return undefined;
}

const authorLabel = (value: string) => value === 'user' ? '用户' : value === 'character' ? '角色' : value === 'shared' ? '双方共同' : '沿用主线';

/** Missing participant setup fails closed; legacy worlds without this config keep legacy behavior. */
export function resolveBranchParticipantMemoryMode(
    world: StoryBranchWorldConfig | undefined,
    participantId: string,
): StoryBranchMemoryMode {
    if (!world) return 'retain';
    return world.participants.find(person => person.participantId === participantId)?.memoryMode || 'sealed';
}

function participantPrompt(world: StoryBranchWorldConfig): string {
    return world.participants.map(person => {
        const lines = [`#### ${person.participantName}（participantId: ${person.participantId}）`];
        lines.push(person.identityAuthor === 'character'
            ? '身份：由角色自主随机创作，结合新世界观生成独立且自洽的身份，不向用户追问。'
            : person.identityAuthor === 'preserve'
                ? '身份：沿用进入前的稳定身份，不擅自改写。'
                : person.identityAuthor === 'shared'
                    ? `身份方向：${person.identityText?.trim() || '由角色补全'}。用户提供方向，角色需要补齐具体姓名、经历、社会身份和关系细节。`
                    : `身份（由用户设定）：${person.identityText?.trim() || '由当前创建设定补全'}`);
        lines.push(person.memoryMode === 'retain'
            ? '记忆：保留本人主线记忆。仅在该角色独立草稿请求中使用本人有权访问的记忆；不得把私密记忆写入公开草稿，导演与其他角色不会收到该角色的私密上下文。'
            : person.memoryMode === 'sealed'
                ? '记忆：进入时封存主线记忆。该角色独立请求不会注入其主线记忆；即使其他角色或导演看见相关前情，该参与者也不知情、不能回忆、不能据此作出反应；只允许使用本分支中亲身经历或明确告知给该角色的内容。'
                : '记忆：自定义规则。用户明确列出的白名单只注入该角色自己的独立草稿请求，不会进入其他角色或导演请求；不得把未授权内容写进公开草稿。');
        for (const [label, mode, text] of [
            ['外貌', person.appearanceAuthor, person.appearanceText],
            ['性格', person.personalityAuthor, person.personalityText],
            ['性别/身体设定', person.genderAuthor, person.genderText],
        ] as const) {
            lines.push(mode === 'character' ? `${label}：由角色根据世界观自行随机设定。`
                : mode === 'preserve' ? `${label}：沿用主线，不作改变。`
                    : mode === 'shared' ? `${label}方向：${text?.trim() || '由角色补全'}。用户提供方向，角色补齐细节。`
                        : `${label}（由用户设定）：${text?.trim() || '必须保留当前原始设定，不得自行改写。'}`);
        }
        return lines.join('\n');
    }).join('\n\n');
}

/** A compact, explicit system block for the active branch only. */
export function buildBranchWorldPrompt(
    world?: StoryBranchWorldConfig,
    statusTags: StoryBranchStatusTag[] = [],
    categories: StoryBranchWorldCategory[] = [],
    tags: StoryBranchWorldTag[] = [],
): string {
    if (!world) return '';
    // A missing user-managed category is unknown; world.kind is behavior metadata, not a category.
    const categoryId = world.categoryId || 'unclassified';
    const categoryLabel = categoryId === 'unclassified'
        ? '未分类'
        : categories.find(category => category.id === categoryId)?.label || '未分类';
    const allowed = [
        ['认知/记忆认知变化', world.allowedChanges.cognition],
        ['催眠或精神影响', world.allowedChanges.hypnosis],
        ['外貌变化', world.allowedChanges.appearance],
        ['性格变化', world.allowedChanges.personality],
        ['性别或身体形态变化', world.allowedChanges.gender],
        ['习惯、执念或上瘾倾向变化', world.allowedChanges.compulsions],
        ['世界法则修改', world.allowedChanges.worldRules],
    ].filter(([, yes]) => yes).map(([label]) => label as string);
    const state = statusTags.filter(item => item.active)
        .map(item => `- ${item.participantName}｜${item.label}${item.detail ? '：' + item.detail : ''}（${item.source === 'ai' ? 'AI识别' : '用户标注'}）`)
        .join('\n');
    const lines = [
        '### 当前分支世界设定（仅本分支有效，不得反向覆盖主线或其他分支）',
        `世界主要分类：${categoryLabel}`,
        `世界特征标签：${tags.filter(tag => (world.tagIds || []).includes(tag.id)).map(tag => tag.label).join('、') || '无'}`,
        ...(world.kind === 'compass' ? ['造梦罗盘用于浏览、创建、进入和管理分支世界。罗盘世界是独立分支，进入和退出都不得自动改写主线。'] : []),
        `世界名称：${world.worldName.trim() || (world.worldNameAuthor === 'character' ? '由角色在正文中自然命名' : '待用户命名')}`,
        `造世主导者：${authorLabel(world.creator)}${world.creator === 'character' && world.characterAuthorId ? `（${world.participants.find(person => person.participantId === world.characterAuthorId)?.participantName || '指定角色'}）` : ''}`,
        world.creator === 'user' ? '造世权限：用户决定新世界的核心方向；AI 仅补全被明确授权由角色创作的字段，不得擅自改写用户设定。' : world.creator === 'character' ? '造世权限：角色依照用户授权自主创作；用户明确填写的字段始终优先。' : '造世权限：用户和角色共同创作；用户约束优先，角色补齐细节。',
        `世界观设定作者：${authorLabel(world.settingAuthor)}`,
        world.settingAuthor === 'character' ? '世界观：请角色自主随机构思，建立新颖且自洽的时代、地点、社会制度和核心冲突。' : world.settingAuthor === 'shared' ? `世界观方向：${world.setting.trim() || '由角色补全'}。用户提供约束，角色负责补齐时代、地点、制度和冲突细节。` : `世界观：${world.setting.trim() || '由用户输入的起始要求发展。'}`,
        `时代：${world.eraAuthor === 'character' ? '由角色随机构思' : world.eraAuthor === 'shared' ? `用户方向：${world.era.trim() || '角色补全'}；角色补全背景细节` : world.era.trim() || '由故事自然确定'}`,
        `初始场景：${world.sceneAuthor === 'character' ? '由角色随机构思' : world.sceneAuthor === 'shared' ? `用户方向：${world.scene.trim() || '角色补全'}；角色补全场景细节` : world.scene.trim() || '由故事自然确定'}`,
        `世界规则作者：${authorLabel(world.rulesAuthor)}`,
        world.rulesAuthor === 'character' ? '世界规则：由角色自主补全，前后一致。' : world.rulesAuthor === 'shared' ? `世界规则方向：${world.rules.trim() || '由角色补全'}。角色负责补齐规则，不得与用户写明的规则冲突。` : `世界规则：${world.rules.trim() || '遵循用户后续明确设定。'}`,
        '### 参与者身份、外貌与记忆',
        participantPrompt(world),
        `造世控制权：${authorLabel(world.worldEditor)}；允许中途修改世界：${world.allowMidCourseChanges ? '是' : '否'}。`,
        `允许的变化范围：${allowed.length ? allowed.join('、') : '未授权任何认知、身体或世界规则修改；保持当前设定。'}。`,
        `结束权：${world.endControl === 'user' ? '仅用户' : world.endControl === 'character' ? '角色' : '用户或角色'}。`,
        `返回主线时的后果：${world.exitCarryover === 'review' ? '先列出候选记忆、关系、身体或现实状态变化，等待用户确认后才带回主线。' : '不自动带回任何分支身份、记忆或状态。'}`,
        world.entryRequest.trim() && !world.entryRequestSent ? `用户此次开启分支的原始要求：${world.entryRequest.trim()}` : '',
        state ? `### 本分支当前状态标签\n${state}` : '',
        '严格隔离规则：叙事上下文中保留的共同前情是供叙述者理解因果的资料，不等于每位参与者都记得这些内容。必须逐人遵守 memoryMode：retain 可回忆；sealed 角色视为不知道且不能暗示知道；custom 只使用用户列明的记忆白名单。人物只能按自己被允许知道的内容说话和行动。分支身份、记忆、认知、身体与状态都属于本分支；除非返回主线并经用户确认，否则不得写回主线。不要把未授权变化当作既定事实。',
        '### 隐藏状态更新协议',
        '如果本轮确实出现角色状态变化，请在回复末尾附加一个 <STORY_STATE_UPDATE>{JSON}</STORY_STATE_UPDATE> 块。JSON 只允许包含 add 与 resolve 两个数组。add 项格式为 {"participantId":"参与者ID","label":"短标签","detail":"可选说明"}；resolve 项格式为 {"participantId":"参与者ID","label":"要结束的现有标签"}。只记录正文中明确发生的变化，不要推测；没有变化就不要输出该块。该块是控制元数据，不是故事正文。',
        ...(world.endControl === 'character' || world.endControl === 'either' ? [
            '### 世界结束协议',
            '当故事确实走到结束、且角色决定使用自己的结束权时，在回复末尾附加 <STORY_WORLD_CONTROL>{"action":"end","summary":"可选的候选回归摘要"}</STORY_WORLD_CONTROL>。不得仅因用户提到结束、暂停或返回就自动输出；必须是剧情中真实发生的结束决定。若用户没有确认，系统会先向用户展示返回审核。',
        ] : []),
    ].filter(Boolean);
    return lines.join('\n');
}

export function buildBranchWorldReturnContext(notes: { worldName: string; summary: string; createdAt: number }[] = [], isMainline = true): string {
    if (!isMainline || !notes.length) return '';
    return [
        '### 已由用户确认带回主线的分支世界经历',
        '以下内容是已结束分支返回主线后，经用户明确审核允许保留的经历摘要。它们是真实发生过的共同经历，但分支中的身份与世界规则不会自动成为主线事实。',
        ...notes.slice(-12).map(note => `- 世界「${note.worldName || '未命名'}」：${note.summary}`),
        '请在必要时承认这些共同经历带来的记忆和关系影响，但不要把分支身份或临时身体规则误当成主线设定。',
    ].join('\n');
}

export interface ParsedStoryWorldControl {
    action: 'end';
    summary?: string;
}

export function extractStoryWorldControl(content: string): { content: string; control?: ParsedStoryWorldControl } {
    const pattern = /<STORY_WORLD_CONTROL>\s*([\s\S]*?)\s*<\/STORY_WORLD_CONTROL>/gi;
    let control: ParsedStoryWorldControl | undefined;
    const clean = String(content || '').replace(pattern, (_whole, raw: string) => {
        try {
            const parsed = JSON.parse(raw);
            if (parsed?.action === 'end') {
                control = { action: 'end', ...(parsed.summary ? { summary: String(parsed.summary).trim().slice(0, 4000) } : {}) };
            }
        } catch (error) {
            console.warn('[StoryBranchWorld] invalid STORY_WORLD_CONTROL metadata; state change ignored', error);
        }
        return '';
    }).trim();
    return { content: clean, control };
}

export interface ParsedBranchStateUpdate {
    participantId: string;
    label: string;
    detail?: string;
}
export interface ParsedBranchStateUpdates {
    add: ParsedBranchStateUpdate[];
    resolve: ParsedBranchStateUpdate[];
}

export function extractBranchStateUpdates(content: string): { content: string; updates: ParsedBranchStateUpdates } {
    const pattern = /<STORY_STATE_UPDATE>\s*([\s\S]*?)\s*<\/STORY_STATE_UPDATE>/gi;
    let updates: ParsedBranchStateUpdates = { add: [], resolve: [] };
    const clean = String(content || '').replace(pattern, (_whole, raw: string) => {
        try {
            const parsed = JSON.parse(raw);
            const normalize = (rows: unknown): ParsedBranchStateUpdate[] => Array.isArray(rows)
                ? rows.flatMap((row: any) => {
                    const participantId = String(row?.participantId || '').trim().slice(0, 128);
                    const label = String(row?.label || '').trim().slice(0, 32);
                    if (!participantId || !label) return [];
                    return [{ participantId, label, ...(row.detail ? { detail: String(row.detail).trim().slice(0, 160) } : {}) }];
                }).slice(0, 20)
                : [];
            updates = { add: normalize(parsed?.add), resolve: normalize(parsed?.resolve) };
        } catch (error) {
            console.warn('[StoryBranchWorld] invalid STORY_STATE_UPDATE metadata; state change ignored', error);
        }
        return '';
    }).trim();
    return { content: clean, updates };
}

export interface BranchStateRevisionContext {
    messageId: number;
    revision: number;
    /** Previous revision of the same logical reply, when this is a reroll/edit. */
    supersedesRevision?: number;
}

export function applyBranchStateUpdates(
    existing: StoryBranchStatusTag[] = [],
    updates: ParsedBranchStateUpdates,
    participants: { id: string; name: string }[],
    now = Date.now(),
    revision?: BranchStateRevisionContext,
): StoryBranchStatusTag[] {
    const allowed = new Map(participants.map(person => [person.id, person.name]));
    const next = existing.map(item => ({ ...item }));

    // Roll back only effects produced by the exact prior revision of this reply.
    // User-authored tags and effects from other replies remain untouched.
    if (revision && Number.isSafeInteger(revision.messageId) && revision.messageId > 0
        && Number.isSafeInteger(revision.revision) && revision.revision > 0
        && Number.isSafeInteger(revision.supersedesRevision) && (revision.supersedesRevision || 0) > 0) {
        for (const item of next) {
            if (item.source === 'ai'
                && item.resolvedByMessageId === revision.messageId
                && item.resolvedByRevision === revision.supersedesRevision) {
                item.active = true;
                item.updatedAt = now;
                delete item.resolvedByMessageId;
                delete item.resolvedByRevision;
            }
        }
        for (const item of next) {
            if (item.source === 'ai'
                && item.sourceMessageId === revision.messageId
                && item.sourceRevision === revision.supersedesRevision) {
                item.active = false;
                item.updatedAt = now;
            }
        }
    }

    for (const update of updates.add) {
        const participantName = allowed.get(update.participantId);
        if (!participantName) continue;
        const current = next.find(item => item.active && item.participantId === update.participantId
            && item.label.toLocaleLowerCase() === update.label.toLocaleLowerCase());
        if (current) {
            // Manual labels remain user-owned. Do not let a later reply rewrite
            // the detail or provenance of a state established by another reply.
            if (current.source === 'ai'
                && (!revision || current.sourceMessageId === revision.messageId)) {
                current.detail = update.detail || current.detail;
                current.updatedAt = now;
                if (revision) {
                    current.sourceMessageId = revision.messageId;
                    current.sourceRevision = revision.revision;
                }
            }
            continue;
        }
        next.push({
            id: `ai-${now}-${Math.random().toString(36).slice(2, 8)}`,
            participantId: update.participantId,
            participantName,
            label: update.label,
            ...(update.detail ? { detail: update.detail } : {}),
            source: 'ai',
            ...(revision ? { sourceMessageId: revision.messageId, sourceRevision: revision.revision } : {}),
            active: true,
            createdAt: now,
            updatedAt: now,
        });
    }
    for (const update of updates.resolve) {
        const existingTag = next.find(item => item.active && item.source === 'ai'
            && item.participantId === update.participantId
            && item.label.toLocaleLowerCase() === update.label.toLocaleLowerCase());
        if (existingTag) {
            existingTag.active = false;
            existingTag.updatedAt = now;
            if (revision) {
                existingTag.resolvedByMessageId = revision.messageId;
                existingTag.resolvedByRevision = revision.revision;
            }
        }
    }
    return next.slice(-100);
}
