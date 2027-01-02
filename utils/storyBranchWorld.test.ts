import { describe, expect, it } from 'vitest';
import type { StoryBranchStatusTag, StoryBranchWorldConfig } from '../types';
import {
    applyBranchStateUpdates,
    buildBranchWorldPrompt,
    buildBranchWorldReturnContext,
    extractStoryWorldControl,
    createDefaultBranchWorldTriggerConfig,
    normalizeBranchWorldTriggerConfig,
    normalizeBranchWorldTagIds,
    resolveBranchParticipantMemoryMode,
    extractBranchStateUpdates,
    getStoryBranchDepth,
    matchBranchWorldTrigger,
} from './storyBranchWorld';

const world = (): StoryBranchWorldConfig => ({
    version: 1,
    kind: 'compass',
    worldName: '',
    worldNameAuthor: 'character',
    creator: 'character',
    characterAuthorId: 'char-1',
    settingAuthor: 'character',
    setting: '',
    eraAuthor: 'character',
    era: '',
    sceneAuthor: 'character',
    scene: '',
    rulesAuthor: 'character',
    rules: '',
    participants: [
        {
            participantId: 'char-1',
            participantName: '苏予',
            identityAuthor: 'character',
            memoryMode: 'sealed',
            appearanceAuthor: 'character',
            personalityAuthor: 'character',
            genderAuthor: 'character',
        },
        {
            participantId: 'user',
            participantName: '谢寻',
            identityAuthor: 'user',
            identityText: '白塔的巡夜骑士',
            memoryMode: 'retain',
            appearanceAuthor: 'preserve',
            personalityAuthor: 'preserve',
            genderAuthor: 'preserve',
        },
    ],
    allowMidCourseChanges: true,
    allowedChanges: {
        cognition: true, hypnosis: true, appearance: true, personality: true,
        gender: true, compulsions: true, worldRules: true,
    },
    worldEditor: 'character',
    endControl: 'either',
    exitCarryover: 'review',
    entryRequest: '请开一个有白塔和恶魔的平行世界。',
    createdAt: 123,
});

describe('branch world creation and status protocol', () => {
    it('uses precise defaults and does not treat a generic dream mention as a branch trigger', () => {
        const config = createDefaultBranchWorldTriggerConfig();
        expect(matchBranchWorldTrigger('我们来聊聊造梦罗盘的来历。', config)).toBeUndefined();
        expect(matchBranchWorldTrigger('打开造梦罗盘，进入一个新世界。', config)?.kind).toBe('compass');
    });

    it('keeps user-managed categories, preserves stable IDs on rename, and safely normalizes malformed categories', () => {
        const config = createDefaultBranchWorldTriggerConfig();
        expect(config.categories?.map(item => item.id)).toEqual(['compass', 'natural_dream', 'roleplay', 'hypothesis', 'other']);
        const custom = normalizeBranchWorldTriggerConfig({ categories: [
            { id: 'my-worlds', label: '我的架空世界', kind: 'compass' },
            { id: 'my-worlds', label: '重复 ID', kind: 'other' },
            { id: 'unclassified', label: '保留字', kind: 'other' },
            { id: 'dreams', label: '梦境合集', kind: 'natural_dream' },
        ] });
        expect(custom.categories).toEqual([
            { id: 'my-worlds', label: '我的架空世界' },
            { id: 'dreams', label: '梦境合集' },
        ]);
        expect(normalizeBranchWorldTriggerConfig({ categories: [] }).categories).toEqual([]);
    });

    it('normalizes a user-managed tag catalogue and filters duplicate or unknown world tag IDs', () => {
        const config = normalizeBranchWorldTriggerConfig({ tags: [
            { id: 'white-tower', label: '白塔' },
            { id: 'white-tower', label: '重复标签' },
            { id: 'memory-seal', label: '记忆封印' },
            { id: '', label: '无效标签' },
        ] });
        expect(config.tags).toEqual([
            { id: 'white-tower', label: '白塔' },
            { id: 'memory-seal', label: '记忆封印' },
        ]);
        expect(normalizeBranchWorldTagIds(['white-tower', 'white-tower', 'missing', 'memory-seal'], config.tags)).toEqual([
            'white-tower', 'memory-seal',
        ]);
    });

    it('keeps user-defined classification independent from the internal world behavior kind', () => {
        const config = normalizeBranchWorldTriggerConfig({
            categories: [{ id: 'cyber', label: '赛博都市', kind: 'compass' } as any],
        });
        const customWorld = { ...world(), kind: 'natural_dream' as const, categoryId: 'cyber' };
        const prompt = buildBranchWorldPrompt(customWorld, [], config.categories);
        expect(prompt).toContain('世界主要分类：赛博都市');
        expect(prompt).not.toContain('造梦罗盘的设定');
    });

    it('does not infer a user category from the internal world kind for legacy worlds', () => {
        const legacyWorld = { ...world(), kind: 'compass' as const };
        delete (legacyWorld as Partial<StoryBranchWorldConfig>).categoryId;
        const prompt = buildBranchWorldPrompt(legacyWorld, [], [
            { id: 'compass', label: '造梦罗盘世界' },
        ]);
        expect(prompt).toContain('世界主要分类：未分类');
        expect(prompt).not.toContain('世界主要分类：造梦罗盘世界');
    });

    it('respects negation and nested-world settings', () => {
        const config = createDefaultBranchWorldTriggerConfig();
        expect(matchBranchWorldTrigger('今天先不要打开造梦罗盘。', config)).toBeUndefined();
        expect(matchBranchWorldTrigger('进入罗盘世界', config, true)).toBeUndefined();
        config.allowNestedWorlds = true;
        expect(matchBranchWorldTrigger('进入罗盘世界', config, true)?.phrase).toBe('进入罗盘世界');
    });

    it('keeps user-written fields separate from character-generated fields in the system prompt', () => {
        const prompt = buildBranchWorldPrompt(world());
        expect(prompt).toContain('由角色自主随机创作');
        expect(prompt).toContain('白塔的巡夜骑士');
        expect(prompt).toContain('进入时封存主线记忆');
        expect(prompt).toContain('等待用户确认后才带回主线');
        expect(prompt).toContain('允许中途修改世界：是');
        expect(prompt).toContain('造梦罗盘用于浏览、创建、进入和管理分支世界');
        expect(prompt).not.toContain('天道赠予苏予的礼物');
        expect(prompt).toContain('造世主导者：角色（苏予）');
    });

    it('adds user-managed category and tag labels to the active world prompt', () => {
        const customWorld = { ...world(), categoryId: 'fantasy', tagIds: ['white-tower', 'memory-seal'] };
        const prompt = buildBranchWorldPrompt(customWorld, [], [
            { id: 'fantasy', label: '奇幻' },
        ], [
            { id: 'white-tower', label: '白塔' },
            { id: 'memory-seal', label: '记忆封印' },
            { id: 'unselected', label: '校园' },
        ]);
        expect(prompt).toContain('世界主要分类：奇幻');
        expect(prompt).toContain('世界特征标签：白塔、记忆封印');
        expect(prompt).not.toContain('世界特征标签：白塔、记忆封印、校园');
    });

    it('extracts only structured control metadata and removes it from visible story text', () => {
        const source = '苏予抬眼看向白塔。\n<STORY_STATE_UPDATE>{"add":[{"participantId":"char-1","label":"失忆","detail":"不记得主线经历"}],"resolve":[]}<\/STORY_STATE_UPDATE>';
        const parsed = extractBranchStateUpdates(source);
        expect(parsed.content).toBe('苏予抬眼看向白塔。');
        expect(parsed.updates.add).toEqual([{ participantId: 'char-1', label: '失忆', detail: '不记得主线经历' }]);
    });

    it('injects only user-confirmed return notes into the mainline', () => {
        const notes = [{ worldName: '白塔与恶魔', summary: '苏予和谢寻共同完成白塔历险。', createdAt: 10 }];
        expect(buildBranchWorldReturnContext(notes, true)).toContain('白塔与恶魔');
        expect(buildBranchWorldReturnContext(notes, false)).toBe('');
    });

    it('parses character-authorized world ending without leaking control metadata into story text', () => {
        const parsed = extractStoryWorldControl(
            '天地归于寂静。<STORY_WORLD_CONTROL>{"action":"end","summary":"苏予与谢寻完成白塔历险。"}<\/STORY_WORLD_CONTROL>',
        );
        expect(parsed.content).toBe('天地归于寂静。');
        expect(parsed.control).toEqual({ action: 'end', summary: '苏予与谢寻完成白塔历险。' });
        expect(extractStoryWorldControl('苏予望向窗外。<STORY_WORLD_CONTROL>{"action":"stay"}<\/STORY_WORLD_CONTROL>')).toMatchObject({
            content: '苏予望向窗外。',
            control: undefined,
        });
    });

    it('adds AI state tags only to allowed participants and never overrides manual tags', () => {
        const manual: StoryBranchStatusTag = {
            id: 'manual-1', participantId: 'char-1', participantName: '苏予',
            label: '失忆', detail: '用户手工标注', source: 'user',
            active: true, createdAt: 1, updatedAt: 1,
        };
        const next = applyBranchStateUpdates(
            [manual],
            {
                add: [
                    { participantId: 'char-1', label: '失忆', detail: 'AI 不得覆盖' },
                    { participantId: 'char-1', label: '身份封印' },
                    { participantId: 'other-story-char', label: '不应写入' },
                ],
                resolve: [{ participantId: 'char-1', label: '失忆' }],
            },
            [{ id: 'char-1', name: '苏予' }],
            100,
        );
        expect(next).toHaveLength(2);
        expect(next[0].detail).toBe('用户手工标注');
        expect(next[0].active).toBe(true);
        expect(next[1]).toMatchObject({ label: '身份封印', source: 'ai', active: true });
    });

    it('fails closed for missing participant memory configuration and keeps custom/sealed modes distinct', () => {
        const config = world();
        expect(resolveBranchParticipantMemoryMode(config, 'char-1')).toBe('sealed');
        expect(resolveBranchParticipantMemoryMode(config, 'user')).toBe('retain');
        expect(resolveBranchParticipantMemoryMode(config, 'missing-character')).toBe('sealed');
        expect(resolveBranchParticipantMemoryMode(undefined, 'legacy-character')).toBe('retain');
        const custom = {
            ...config,
            participants: config.participants.map(person => person.participantId === 'char-1'
                ? { ...person, memoryMode: 'custom' as const, memoryText: '只记得白塔的钟声' }
                : person),
        };
        expect(resolveBranchParticipantMemoryMode(custom, 'char-1')).toBe('custom');
        const prompt = buildBranchWorldPrompt(custom);
        expect(prompt).toContain('私有自定义记忆在独立角色上下文实现前不会注入共享请求');
        expect(prompt).not.toContain('只记得白塔的钟声');
    });

});


describe('nested branch tree depth', () => {
    const branch = (id: string, parentId: string) => ({
        id,
        branch: { rootId: 'root', parentId, name: id, forkFloor: 1 },
    } as unknown as import('../types').StoryTheaterEntry);

    it('distinguishes root children, nested children and sibling branches', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const first = branch('first', 'root');
        const sibling = branch('sibling', 'root');
        const nested = branch('nested', 'first');
        const third = branch('third', 'nested');
        const fourth = branch('fourth', 'third');
        const entries = [root, first, sibling, nested, third, fourth];

        expect(getStoryBranchDepth(first, entries, 'root')).toBe(1);
        expect(getStoryBranchDepth(sibling, entries, 'root')).toBe(1);
        expect(getStoryBranchDepth(nested, entries, 'root')).toBe(2);
        expect(getStoryBranchDepth(third, entries, 'root')).toBe(3);
        expect(getStoryBranchDepth(fourth, entries, 'root')).toBe(4);
        expect(getStoryBranchDepth(root, entries, 'root')).toBe(0);
    });

    it('does not trust orphaned or cyclic parent chains', () => {
        const orphan = branch('orphan', 'missing-parent');
        const cycleA = branch('cycle-a', 'cycle-b');
        const cycleB = branch('cycle-b', 'cycle-a');
        const entries = [orphan, cycleA, cycleB];

        expect(getStoryBranchDepth(orphan, entries, 'root')).toBe(0);
        expect(getStoryBranchDepth(cycleA, entries, 'root')).toBe(0);
        expect(getStoryBranchDepth(cycleB, entries, 'root')).toBe(0);
    });

    it('fails closed when a parent ID is duplicated and ancestry is ambiguous', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const validParent = branch('shared-parent', 'root');
        const conflictingParent = branch('shared-parent', 'missing-root');
        const child = branch('child-with-ambiguous-parent', 'shared-parent');
        const entries = [root, validParent, conflictingParent, child];

        expect(getStoryBranchDepth(child, entries, 'root')).toBe(0);
    });

    it('fails closed when the requested branch ID itself is duplicated', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const first = branch('duplicate-child', 'root');
        const conflicting = branch('duplicate-child', 'missing-root');
        expect(getStoryBranchDepth(first, [root, first, conflicting], 'root')).toBe(0);
    });

    it('fails closed when the root anchor ID is duplicated', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const conflictingRoot = { id: 'root', title: 'duplicate root' } as import('../types').StoryTheaterEntry;
        const child = branch('child-of-ambiguous-root', 'root');
        expect(getStoryBranchDepth(child, [root, conflictingRoot, child], 'root')).toBe(0);
    });

    it('rejects a branch that names itself as its parent', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const selfParent = branch('self-parent', 'self-parent');
        expect(getStoryBranchDepth(selfParent, [root, selfParent], 'root')).toBe(0);
    });

    it('rejects a parent chain that crosses into another root world', () => {
        const root = { id: 'root' } as import('../types').StoryTheaterEntry;
        const foreignRoot = { id: 'foreign-root' } as import('../types').StoryTheaterEntry;
        const foreignParent = {
            id: 'foreign-parent',
            branch: { rootId: 'foreign-root', parentId: 'foreign-root', name: 'foreign', forkFloor: 1 },
        } as unknown as import('../types').StoryTheaterEntry;
        const child = branch('cross-root-child', 'foreign-parent');
        const entries = [root, foreignRoot, foreignParent, child];

        expect(getStoryBranchDepth(child, entries, 'root')).toBe(0);
    });
});


describe('branch state update revision provenance', () => {
    const participants = [{ id: 'char-1', name: '苏予' }];
    const empty = { add: [], resolve: [] };

    it('reverses only the rerolled reply revision and preserves unrelated and user-authored state', () => {
        const manual: StoryBranchStatusTag = {
            id: 'manual', participantId: 'char-1', participantName: '苏予',
            label: '用户确认状态', source: 'user', active: true, createdAt: 1, updatedAt: 1,
        };
        const unrelated = applyBranchStateUpdates([], {
            add: [{ participantId: 'char-1', label: '旧有状态' }], resolve: [],
        }, participants, 10, { messageId: 20, revision: 1 });
        const originalReply = applyBranchStateUpdates([manual, ...unrelated], {
            add: [{ participantId: 'char-1', label: '本轮新增状态' }],
            resolve: [{ participantId: 'char-1', label: '旧有状态' }],
        }, participants, 30, { messageId: 30, revision: 1 });

        const rerolled = applyBranchStateUpdates(originalReply, empty, participants, 40, {
            messageId: 30, revision: 2, supersedesRevision: 1,
        });

        expect(rerolled.find(tag => tag.id === 'manual')).toMatchObject({ source: 'user', active: true });
        expect(rerolled.find(tag => tag.label === '旧有状态')).toMatchObject({ sourceMessageId: 20, active: true });
        expect(rerolled.find(tag => tag.label === '本轮新增状态')).toMatchObject({ sourceMessageId: 30, sourceRevision: 1, active: false });
    });

    it('attributes new state to the replacement revision and can later reverse its resolution', () => {
        const first = applyBranchStateUpdates([], {
            add: [{ participantId: 'char-1', label: '失忆' }], resolve: [],
        }, participants, 100, { messageId: 50, revision: 1 });
        const second = applyBranchStateUpdates(first, {
            add: [], resolve: [{ participantId: 'char-1', label: '失忆' }],
        }, participants, 200, { messageId: 51, revision: 1 });
        const secondRerolled = applyBranchStateUpdates(second, empty, participants, 300, {
            messageId: 51, revision: 2, supersedesRevision: 1,
        });
        expect(secondRerolled.find(tag => tag.label === '失忆')).toMatchObject({
            sourceMessageId: 50, sourceRevision: 1, active: true,
        });
        const replacement = applyBranchStateUpdates(secondRerolled, {
            add: [{ participantId: 'char-1', label: '失忆', detail: '新版本重新确立' }], resolve: [],
        }, participants, 400, { messageId: 51, revision: 2 });
        expect(replacement.find(tag => tag.label === '失忆')).toMatchObject({
            sourceMessageId: 50, active: true,
        });
    });
});
