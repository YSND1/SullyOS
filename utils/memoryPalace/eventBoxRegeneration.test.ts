import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventBox, MemoryNode } from './types';

const mocks = vi.hoisted(() => ({
    responses: [] as any[],
    safeFetchJson: vi.fn(),
    getEmbeddings: vi.fn(),
}));

vi.mock('./embedding', () => ({ getEmbeddings: mocks.getEmbeddings, cosineSimilarity: vi.fn() }));

vi.mock('./supabaseVector', () => ({
    bulkSetArchived: vi.fn(async () => true),
    syncLatestLocalVectors: vi.fn(async () => true),
    upsertVector: vi.fn(async () => true),
}));

vi.mock('./roomPlates', () => ({
    isPlateRoom: vi.fn(() => false),
    updatePlateFromBoxSummary: vi.fn(async () => {}),
}));

vi.mock('../safeApi', () => ({
    safeFetchJson: mocks.safeFetchJson,
    extractContent: (data: any) => data?.choices?.[0]?.message?.content || '',
    extractJson: (raw: string) => {
        try { return JSON.parse(raw); } catch { return null; }
    },
}));

import {
    hasSummaryReasoningLeak,
    regenerateEventBoxSummary,
    regenerateEventBoxSummaryExcludingMembers,
    maybeCompressEventBoxes,
} from './eventBoxCompression';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './db';
import { bulkSetArchived } from './supabaseVector';
import { canRecallMemoryStoryScope } from './storyScope';
import { evaluateStoryEpistemicAccess } from '../storyEpistemic';

const llmConfig = { baseUrl: 'https://llm.example/v1', apiKey: 'key', model: 'flash' };
const embeddingConfig = {
    baseUrl: 'https://embedding.example/v1', apiKey: 'emb-key', model: 'embed', dimensions: 3,
};

function memory(id: string, content: string, overrides: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id,
        charId: 'char-1',
        content,
        room: 'living_room',
        tags: [id],
        importance: 6,
        mood: 'neutral',
        embedded: true,
        createdAt: id === 'archived-1' ? 100 : 200,
        lastAccessedAt: 200,
        accessCount: 0,
        eventBoxId: 'box-1',
        archived: id.startsWith('archived'),
        ...overrides,
    };
}

function box(): EventBox {
    return {
        id: 'box-1',
        charId: 'char-1',
        name: '旧盒名',
        tags: ['旧标签'],
        summaryNodeId: 'summary-1',
        liveMemoryIds: ['live-1'],
        archivedMemoryIds: ['archived-1'],
        compressionCount: 3,
        createdAt: 1,
        updatedAt: 2,
        lastCompressedAt: 2,
        sealed: true,
    };
}

function completion(content: string) {
    return {
        choices: [{
            message: {
                content: JSON.stringify({
                    content,
                    name: '干净盒名',
                    tags: ['人物甲', '地点乙'],
                    room: 'living_room',
                    importance: 8,
                    mood: 'tender',
                }),
            },
        }],
    };
}

afterEach(() => vi.restoreAllMocks());
beforeEach(async () => {
    await EventBoxDB.delete('box-1');
    for (const id of ['summary-1', 'archived-1', 'live-1', 'summary-supersession-race']) {
        await MemoryNodeDB.delete(id);
        await MemoryVectorDB.delete(id);
    }
    mocks.responses.length = 0;
    mocks.safeFetchJson.mockReset();
    mocks.safeFetchJson.mockImplementation(async () => mocks.responses.shift());
    mocks.getEmbeddings.mockReset();
    mocks.getEmbeddings.mockResolvedValue([new Float32Array([1, 0, 0])]);
    vi.mocked(bulkSetArchived).mockClear();

    await EventBoxDB.save(box());
    await MemoryNodeDB.save(memory('summary-1', 'Wait, let’s count...旧坏总结', {
        isBoxSummary: true,
        archived: false,
    }));
    await MemoryNodeDB.save(memory('archived-1', '第一条归档原始记忆'));
    await MemoryNodeDB.save(memory('live-1', '第二条活跃原始记忆', { archived: false }));
    await MemoryVectorDB.save({ memoryId: 'summary-1', charId: 'char-1', vector: new Float32Array([0, 1, 0]), dimensions: 3, model: 'embed' });
});

describe('hasSummaryReasoningLeak', () => {
    it('识别截图中的字数计算过程，但不误伤单个普通英文短语', () => {
        expect(hasSummaryReasoningLeak(
            "Wait, let's count: Paragraph 1: 31 chars. Still too long. Need to get under 700.",
        )).toBe(true);
        expect(hasSummaryReasoningLeak('那天他说「Let’s count together」，我笑了。')).toBe(false);
    });
});

describe('automatic EventBox summary provenance', () => {
    it('invalidates automatic compression when an archived source changes during the model call', async () => {
        await EventBoxDB.save({
            ...box(),
            liveMemoryIds: ['live-1', 'live-2', 'live-3', 'live-4'],
            summaryCoveredMemoryIds: ['archived-1'],
        });
        const archived = memory('archived-1', '此前摘要覆盖的归档来源', {
            archived: true, eventBoxId: 'box-1',
        });
        const previousSummary = memory('summary-1', '旧摘要', {
            archived: false, eventBoxId: 'box-1', isBoxSummary: true,
            derivedFromMemoryIds: ['archived-1'],
        });
        await MemoryNodeDB.saveMany([archived, previousSummary]);
        for (let i = 1; i <= 4; i += 1) {
            await MemoryNodeDB.save(memory(`live-${i}`, `新增普通事实 ${i}`, {
                archived: false, eventBoxId: 'box-1',
            }));
        }
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await MemoryNodeDB.save({
                ...archived,
                sourceRefs: [{
                    kind: 'story_theater',
                    storyId: 'story-a',
                    generationId: 'generation-a',
                    branchId: 'main',
                    messageId: 777,
                    sourceRevision: 2,
                } as any],
            });
            return completion('不应提交的自动摘要。');
        });

        const result = await maybeCompressEventBoxes(['box-1'], llmConfig, embeddingConfig, '角色甲');
        expect(result).toEqual({ compressed: 0, skipped: 1 });
        expect((await EventBoxDB.getById('box-1'))?.summaryNodeId).toBe('summary-1');
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe('旧摘要');
        for (let i = 1; i <= 4; i += 1) {
            expect((await MemoryNodeDB.getById(`live-${i}`))?.archived).toBe(false);
        }
    });

    it('stores all source member IDs on a newly compressed summary', async () => {
        await EventBoxDB.save({
            ...box(),
            summaryNodeId: '',
            liveMemoryIds: ['live-1', 'live-2', 'live-3', 'live-4'],
            archivedMemoryIds: [],
            sealed: false,
        });
        await MemoryNodeDB.delete('summary-1');
        for (let i = 1; i <= 4; i += 1) {
            await MemoryNodeDB.save(memory(`live-${i}`, `普通来源事实 ${i}`, {
                archived: false, eventBoxId: 'box-1',
            }));
        }
        mocks.responses.push(completion('四条普通来源的整合摘要。'));

        const result = await maybeCompressEventBoxes(['box-1'], llmConfig, embeddingConfig, '角色甲');
        expect(result.compressed).toBe(1);
        const updatedBox = await EventBoxDB.getById('box-1');
        expect(updatedBox?.summaryNodeId).toBeTruthy();
        const summary = await MemoryNodeDB.getById(updatedBox!.summaryNodeId!);
        expect(summary?.derivedFromMemoryIds).toEqual(expect.arrayContaining(['live-1', 'live-2', 'live-3', 'live-4']));
        expect(summary?.derivedFromMemoryIds).toHaveLength(4);
    });
});

describe('EventBox regeneration source CAS and covered-member restoration', () => {
    it('rejects regeneration when an archived source changes while the model is running', async () => {
        await EventBoxDB.save({
            ...box(),
            summaryCoveredMemoryIds: ['archived-1'],
        });
        const archived = memory('archived-1', '原始归档来源', {
            archived: true, eventBoxId: 'box-1',
        });
        const live = memory('live-1', '当前活跃来源', {
            archived: false, eventBoxId: 'box-1',
        });
        const previousSummary = memory('summary-1', '旧摘要', {
            archived: false, eventBoxId: 'box-1', isBoxSummary: true,
            derivedFromMemoryIds: ['archived-1', 'live-1'],
        });
        await MemoryNodeDB.saveMany([archived, live, previousSummary]);
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await MemoryNodeDB.save({ ...archived, content: '模型运行期间被修订的归档来源' });
            return completion('不应提交的旧快照摘要。');
        });

        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('原始记忆已被修改');
        expect((await EventBoxDB.getById('box-1'))?.summaryNodeId).toBe('summary-1');
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe('旧摘要');
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
    });

    it('does not overwrite EventBox metadata changed during summary generation', async () => {
        await EventBoxDB.save({
            ...box(),
            summaryCoveredMemoryIds: ['archived-1'],
        });
        await MemoryNodeDB.saveMany([
            memory('archived-1', '归档来源', { archived: true, eventBoxId: 'box-1' }),
            memory('live-1', '活跃来源', { archived: false, eventBoxId: 'box-1' }),
            memory('summary-1', '旧摘要', {
                archived: false, eventBoxId: 'box-1', isBoxSummary: true,
                derivedFromMemoryIds: ['archived-1', 'live-1'],
            }),
        ]);
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await EventBoxDB.save({ ...(await EventBoxDB.getById('box-1'))!, name: '用户刚修改的新名称' });
            return completion('基于旧名称生成的摘要。');
        });

        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('事件盒名称、剧情范围');
        expect((await EventBoxDB.getById('box-1'))?.name).toBe('用户刚修改的新名称');
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe('旧摘要');
    });

    it('rebuilds a summary without selected covered members, then allows their reviewed split', async () => {
        await EventBoxDB.save({
            ...box(),
            summaryCoveredMemoryIds: ['archived-1'],
        });
        const archived = memory('archived-1', '需要从旧摘要中恢复的原始事件', {
            archived: true, eventBoxId: 'box-1',
        });
        const live = memory('live-1', '保留在原事件盒中的事实', {
            archived: false, eventBoxId: 'box-1',
        });
        const previousSummary = memory('summary-1', '包含两条来源的旧摘要', {
            archived: false, eventBoxId: 'box-1', isBoxSummary: true,
            derivedFromMemoryIds: ['archived-1', 'live-1'],
        });
        await MemoryNodeDB.saveMany([archived, live, previousSummary]);
        mocks.responses.push(completion('只包含保留来源的新摘要。'));

        const result = await regenerateEventBoxSummaryExcludingMembers(
            'box-1', ['archived-1'], llmConfig, embeddingConfig, '角色甲',
        );
        expect(result.summary.derivedFromMemoryIds).toEqual(['live-1']);
        const updatedBox = await EventBoxDB.getById('box-1');
        expect(updatedBox?.archivedMemoryIds).toContain('archived-1');
        expect(updatedBox?.summaryCoveredMemoryIds).not.toContain('archived-1');
        expect(updatedBox?.summaryCoveredMemoryIds).toContain('live-1');
        expect((await MemoryNodeDB.getById('archived-1'))?.archived).toBe(true);

        const split = await EventBoxDB.splitMembers('char-1', 'box-1', ['archived-1'], '恢复的独立事件');
        expect(split.changed).toBe(true);
        expect(split.targetBox?.liveMemoryIds).toContain('archived-1');
        expect((await EventBoxDB.getById('box-1'))?.summaryCoveredMemoryIds).not.toContain('archived-1');
    });

    it('refuses to uncover a member whose coverage is unknown or whose source has changed', async () => {
        await EventBoxDB.save({ ...box(), summaryCoveredMemoryIds: undefined });
        await MemoryNodeDB.save(memory('archived-1', '旧来源', {
            archived: true, eventBoxId: 'box-1',
        }));
        await MemoryNodeDB.save(memory('live-1', '活跃来源', {
            archived: false, eventBoxId: 'box-1',
        }));
        await MemoryNodeDB.save(memory('summary-1', '旧摘要', {
            archived: false, eventBoxId: 'box-1', isBoxSummary: true,
            derivedFromMemoryIds: ['archived-1', 'live-1'],
        }));
        await expect(regenerateEventBoxSummaryExcludingMembers(
            'box-1', ['archived-1'], llmConfig, embeddingConfig, '角色甲',
        )).rejects.toThrow('覆盖范围未知');
    });
});

describe('regenerateEventBoxSummary', () => {
    it('将所有来源 revision 传递到 summary，过期来源使摘要整体失去召回资格', async () => {
        const scope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
            activeSourceRevisions: {
                [JSON.stringify(['main', 101])]: 1,
                [JSON.stringify(['main', 102])]: 3,
            },
        };
        const sourceRef = (messageId: number, sourceRevision: number) => ({
            kind: 'story_theater' as const, storyId: 'story-1', generationId: 'life-2',
            branchId: 'main', messageId, originMessageId: messageId,
            originBranchId: 'main', sourceFloor: messageId, sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const, sourceRevision, recordedAt: messageId,
        });
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const epistemic = (messageId: number, sourceRevision: number): NonNullable<MemoryNode['epistemic']> => ({
            id: `epistemic-${messageId}`, kind: 'observation', holderPersonId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            acquisition: 'seen', audience: 'public_story', recipientPersonIds: [],
            source: {
                kind: 'story_message', sourceId: `story-theater:main:${messageId}:r${sourceRevision}`,
                sourceBranchId: 'main', sourceFloor: messageId, sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId: 'person-a', audience: 'public_story',
                    recipientPersonIds: [], acquisition: 'seen',
                },
                generationRevisionId: `revision-${sourceRevision}`, createdBy: 'assistant',
            },
            reviewStatus: 'source_verified', status: 'active',
            createdAt: messageId, updatedAt: messageId,
        });
        await EventBoxDB.save({ ...box(), storyScope });
        await MemoryNodeDB.save(memory('archived-1', '原文 A', { storyScope, sourceRefs: [sourceRef(101, 1)], epistemic: epistemic(101, 1) }));
        await MemoryNodeDB.save(memory('live-1', '原文 B', { archived: false, storyScope, sourceRefs: [sourceRef(102, 3)], epistemic: epistemic(102, 3) }));
        mocks.responses.push(completion('同时覆盖 A 与 B 的摘要。'));

        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲');
        expect(result.summary.sourceRefs).toHaveLength(2);
        expect(result.summary.derivedFromMemoryIds).toEqual(['archived-1', 'live-1']);
        expect(canRecallMemoryStoryScope(scope, result.summary.storyScope, result.summary.sourceRefs)).toBe(true);

        const staleScope = {
            ...scope,
            activeSourceRevisions: {
                [JSON.stringify(['main', 101])]: 2,
                [JSON.stringify(['main', 102])]: 3,
            },
        };
        expect(canRecallMemoryStoryScope(staleScope, result.summary.storyScope, result.summary.sourceRefs)).toBe(false);

        const { expandAndFormat } = await import('./formatter');
        const recalled = await expandAndFormat(
            [{ node: result.summary, finalScore: 1 } as any],
            'char-1', [], undefined, 15, { storyScope: staleScope },
        );
        expect(recalled).not.toContain('同时覆盖 A 与 B 的摘要');
    });

    it('只把完整且同一持有人的多来源授权投影为待审核 holder-only 摘要', async () => {
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const sourceRef = (messageId: number) => ({
            kind: 'story_theater' as const, storyId: 'story-1', generationId: 'life-2',
            branchId: 'main', messageId, originMessageId: messageId,
            originBranchId: 'main', sourceFloor: messageId, sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const, sourceRevision: 1, recordedAt: messageId,
        });
        const epistemic = (messageId: number, audience: 'public_story' | 'recipients') => {
            const source = {
                kind: 'story_message' as const,
                sourceId: `story-theater:main:${messageId}:r1`,
                sourceBranchId: 'main',
                sourceFloor: messageId,
                sourceFloorBasis: 'branch_ordinal_v1' as const,
                authorization: {
                    holderPersonId: 'person-a',
                    audience,
                    recipientPersonIds: audience === 'recipients' ? ['person-b'] : [],
                    acquisition: 'seen' as const,
                },
                generationRevisionId: `revision-${messageId}`,
                createdBy: 'assistant' as const,
            };
            return {
                id: `epistemic-${messageId}`,
                kind: 'observation' as const,
                holderPersonId: 'person-a',
                scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
                acquisition: 'seen' as const,
                audience,
                recipientPersonIds: audience === 'recipients' ? ['person-b'] : [],
                source,
                reviewStatus: 'source_verified' as const,
                status: 'active' as const,
                createdAt: messageId,
                updatedAt: messageId,
            };
        };
        await EventBoxDB.save({ ...box(), storyScope });
        await MemoryNodeDB.save(memory('archived-1', '公开来源原文', {
            storyScope, sourceRefs: [sourceRef(1)], epistemic: epistemic(1, 'public_story'),
        }));
        await MemoryNodeDB.save(memory('live-1', '收件人来源原文', {
            archived: false, storyScope, sourceRefs: [sourceRef(2)], epistemic: epistemic(2, 'recipients'),
        }));
        mocks.responses.push(completion('融合后的角色专属回忆。'));

        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲');
        expect(result.summary.epistemic).toMatchObject({
            holderPersonId: 'person-a',
            audience: 'holder_only',
            recipientPersonIds: [],
            acquisition: 'inferred',
            reviewStatus: 'ai_inferred',
            source: { authorization: { audience: 'public_story' } },
            sources: [
                { authorization: { audience: 'recipients', recipientPersonIds: ['person-b'] } },
            ],
        });
        const requester = {
            perspective: 'character' as const,
            personId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
        };
        expect(evaluateStoryEpistemicAccess(result.summary.epistemic!, requester))
            .toEqual({ allowed: false, reason: 'unreviewed' });
        expect(evaluateStoryEpistemicAccess({
            ...result.summary.epistemic!,
            reviewStatus: 'user_confirmed',
        }, requester)).toEqual({ allowed: true, reason: 'allowed' });
    });

    it('refuses to summarize legacy Story-tagged members before provenance and scope review', async () => {
        await EventBoxDB.save({
            ...box(),
            storyScope: undefined,
            liveMemoryIds: ['live-1', 'live-2', 'live-3', 'live-4'],
            archivedMemoryIds: ['archived-1'],
        });
        await MemoryNodeDB.save(memory('archived-1', '旧第二世剧情事实', {
            archived: true,
            tags: ['第二世', '剧情'],
            legacyStoryScopeStatus: 'confirmed_story',
        }));
        for (let i = 1; i <= 4; i += 1) {
            await MemoryNodeDB.save(memory(`live-${i}`, `旧剧情分支记忆 ${i}`, {
                archived: false,
                tags: ['IF线'],
            }));
        }

        const automatic = await maybeCompressEventBoxes(['box-1'], llmConfig, embeddingConfig, '角色甲');
        expect(automatic).toEqual({ compressed: 0, skipped: 1 });
        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('事件盒来源授权不完整或跨人物');
        expect(mocks.safeFetchJson).not.toHaveBeenCalled();
        expect((await EventBoxDB.getById('box-1'))?.liveMemoryIds).toEqual(['live-1', 'live-2', 'live-3', 'live-4']);
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
    });

    it('refuses mixed-holder EventBox sources before either summary model path is called', async () => {
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const storySource = (id: string, holderPersonId: string, messageId: number, archived: boolean) => {
            const authorization = {
                holderPersonId, audience: 'holder_only' as const,
                recipientPersonIds: [], acquisition: 'seen' as const,
            };
            return memory(id, `private source ${id}`, {
                archived,
                storyScope,
                sourceRefs: [{
                    kind: 'story_theater', storyId: 'story-1', generationId: 'life-2',
                    branchId: 'main', messageId, originMessageId: messageId,
                    originBranchId: 'main', sourceFloor: messageId, sourceFloorBasis: 'branch_ordinal_v1',
                    originConfidence: 'stable', sourceRevision: 1, recordedAt: messageId,
                }] as any,
                epistemic: {
                    id: `ep-${id}`, kind: 'observation', holderPersonId,
                    scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
                    acquisition: 'seen', audience: 'holder_only', recipientPersonIds: [],
                    source: {
                        kind: 'story_message', sourceId: `story-theater:main:${messageId}:r1`,
                        sourceBranchId: 'main', sourceFloor: messageId,
                        sourceFloorBasis: 'branch_ordinal_v1', createdBy: 'user',
                        authorization,
                    },
                    reviewStatus: 'source_verified', status: 'active',
                    createdAt: messageId, updatedAt: messageId,
                } as any,
            });
        };
        await EventBoxDB.save({
            ...box(),
            storyScope,
            liveMemoryIds: ['live-1', 'live-2', 'live-3', 'live-4'],
        });
        await MemoryNodeDB.save(storySource('archived-1', 'person-a', 1, true));
        for (let i = 1; i <= 4; i += 1) {
            await MemoryNodeDB.save(storySource(`live-${i}`, 'person-b', i + 1, false));
        }

        const automatic = await maybeCompressEventBoxes(['box-1'], llmConfig, embeddingConfig, '角色甲');
        expect(automatic).toEqual({ compressed: 0, skipped: 1 });
        expect(mocks.safeFetchJson).not.toHaveBeenCalled();

        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('事件盒来源授权不完整或跨人物');
        expect(mocks.safeFetchJson).not.toHaveBeenCalled();
    });

    it('从剩余有效成员局部重建过期摘要，并从盒子覆盖范围移除失效成员', async () => {
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const staleRef = {
            kind: 'story_theater' as const, storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            messageId: 201, originMessageId: 201, originBranchId: 'main',
            sourceFloor: 201, sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const, sourceRevision: 1, recordedAt: 201,
        };
        const validRef = {
            kind: 'story_theater' as const, storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            messageId: 202, originMessageId: 202, originBranchId: 'main',
            sourceFloor: 202, sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const, sourceRevision: 2, recordedAt: 202,
        };
        const validEpistemic: NonNullable<MemoryNode['epistemic']> = {
            id: 'epistemic-202', kind: 'observation', holderPersonId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            acquisition: 'seen', audience: 'public_story', recipientPersonIds: [],
            source: {
                kind: 'story_message', sourceId: 'story-theater:main:202:r2',
                sourceBranchId: 'main', sourceFloor: 202, sourceFloorBasis: 'branch_ordinal_v1',
                authorization: { holderPersonId: 'person-a', audience: 'public_story', recipientPersonIds: [], acquisition: 'seen' },
                generationRevisionId: 'revision-2', createdBy: 'assistant',
            },
            reviewStatus: 'source_verified', status: 'active', createdAt: 202, updatedAt: 202,
        };
        await EventBoxDB.save({
            ...box(), storyScope,
            archivedMemoryIds: ['archived-1'],
            liveMemoryIds: ['live-1'],
        });
        await MemoryNodeDB.save(memory('archived-1', '来源已修订的旧原文', {
            sourceRefs: [staleRef], supersededAt: 300,
        }));
        await MemoryNodeDB.save(memory('live-1', '仍然有效的原文', {
            archived: false, storyScope, sourceRefs: [validRef], epistemic: validEpistemic,
        }));
        await MemoryNodeDB.save(memory('summary-1', '包含旧来源的过期摘要', {
            isBoxSummary: true, archived: false, supersededAt: 301,
            sourceRefs: [staleRef, validRef],
        }));
        mocks.responses.push(completion('只根据仍有效的原文重新整合。'));

        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲');
        const freshBox = await EventBoxDB.getById('box-1');

        expect(result.summary.id).not.toBe('summary-1');
        expect(result.summary.supersededAt).toBeUndefined();
        expect(result.summary.sourceRefs?.map(ref => ref.messageId)).toEqual([202]);
        expect((await MemoryNodeDB.getById('summary-1'))?.supersededAt).toBe(301);
        expect(freshBox?.archivedMemoryIds).toEqual(['live-1']);
        expect(freshBox?.liveMemoryIds).toEqual([]);
        expect(freshBox?.summaryCoveredMemoryIds).not.toContain('archived-1');
    });

    it('有任一 archived member 已不存在时，不得为剩余成员生成完整 Epistemic summary', async () => {
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const sourceRef = (messageId: number) => ({
            kind: 'story_theater' as const, storyId: 'story-1', generationId: 'life-2',
            branchId: 'main', messageId, originMessageId: messageId,
            originBranchId: 'main', sourceFloor: messageId, sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const, sourceRevision: 1, recordedAt: messageId,
        });
        const epistemic = (messageId: number): NonNullable<MemoryNode['epistemic']> => ({
            id: `epistemic-${messageId}`,
            kind: 'observation',
            holderPersonId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            acquisition: 'seen',
            audience: 'public_story',
            recipientPersonIds: [],
            source: {
                kind: 'story_message',
                sourceId: `source-${messageId}`,
                sourceBranchId: 'main',
                sourceFloor: messageId,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId: 'person-a', audience: 'public_story',
                    recipientPersonIds: [], acquisition: 'seen',
                },
                generationRevisionId: `revision-${messageId}`,
                createdBy: 'assistant',
            },
            reviewStatus: 'source_verified',
            status: 'active',
            createdAt: messageId,
            updatedAt: messageId,
        });
        await EventBoxDB.save({
            ...box(),
            storyScope,
            archivedMemoryIds: ['archived-1', 'missing-archived-member'],
            liveMemoryIds: ['live-1'],
        });
        await MemoryNodeDB.save(memory('archived-1', '仍存在的归档原文', {
            storyScope, sourceRefs: [sourceRef(101)], epistemic: epistemic(101),
        }));
        await MemoryNodeDB.save(memory('live-1', '仍存在的活跃原文', {
            archived: false, storyScope, sourceRefs: [sourceRef(102)], epistemic: epistemic(102),
        }));
        mocks.responses.push(completion('只覆盖了部分来源的摘要。'));

        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('事件盒来源授权不完整或跨人物');
        expect(mocks.safeFetchJson).not.toHaveBeenCalled();
    });

    it('有任一故事成员缺少来源 refs 时，summary 不得生成部分 allow-list', async () => {
        const storyScope = {
            storyId: 'story-1', generationId: 'life-2', branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const activeScope = {
            ...storyScope,
            activeSourceRevisions: { [JSON.stringify(['main', 101])]: 1 },
        };
        await EventBoxDB.save({ ...box(), storyScope });
        const sourceEpistemic = (messageId: number): NonNullable<MemoryNode['epistemic']> => ({
            id: `epistemic-${messageId}`,
            kind: 'observation',
            holderPersonId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            acquisition: 'seen',
            audience: 'public_story',
            recipientPersonIds: [],
            source: {
                kind: 'story_message',
                sourceId: `source-${messageId}`,
                sourceBranchId: 'main',
                sourceFloor: messageId,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId: 'person-a', audience: 'public_story',
                    recipientPersonIds: [], acquisition: 'seen',
                },
                generationRevisionId: `revision-${messageId}`,
                createdBy: 'assistant',
            },
            reviewStatus: 'source_verified',
            status: 'active',
            createdAt: messageId,
            updatedAt: messageId,
        });
        await MemoryNodeDB.save(memory('archived-1', '有来源的原文', {
            storyScope, sourceRefs: [{
                kind: 'story_theater', storyId: 'story-1', generationId: 'life-2',
                branchId: 'main', messageId: 101, originMessageId: 101,
                originBranchId: 'main', sourceFloor: 101, sourceFloorBasis: 'branch_ordinal_v1',
                originConfidence: 'stable', sourceRevision: 1, recordedAt: 101,
            }],
            epistemic: sourceEpistemic(101),
        }));
        // live-1 deliberately has no sourceRefs despite having a valid Epistemic record:
        // a partial provenance allow-list must not authorize the blended summary.
        await MemoryNodeDB.save(memory('live-1', '缺少来源版本的原文', {
            archived: false, storyScope, epistemic: sourceEpistemic(102),
        }));
        mocks.responses.push(completion('混合来源摘要。'));

        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('事件盒来源授权不完整或跨人物');
        expect(mocks.safeFetchJson).not.toHaveBeenCalled();
        expect(canRecallMemoryStoryScope(activeScope, storyScope, [])).toBe(false);
    });

    it('精简后仍超目标时完整保存、向量化，召回也包含末尾事实', async () => {
        const longSummary = '压缩后仍然超长'.repeat(150) + '末尾事实：我把钥匙交给了小林。';
        mocks.responses.push(completion('完整记忆'.repeat(400)), {
            choices: [{ message: { content: longSummary } }],
        });
        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲');
        expect(result.summary.content).toBe(longSummary);
        expect(mocks.getEmbeddings).toHaveBeenCalledWith([longSummary], embeddingConfig);
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe(longSummary);
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(true);
        expect((await MemoryNodeDB.getById('archived-1'))?.content).toBe('第一条归档原始记忆');
        const { expandAndFormat } = await import('./formatter');
        const recalled = await expandAndFormat([{ node: result.summary, finalScore: 1 } as any], 'char-1');
        expect(recalled).toContain(longSummary);
    });

    it('二次输出被 token 上限截断时保留首次完整长正文', async () => {
        const content = '长回忆'.repeat(400) + '完整结尾。';
        mocks.responses.push(completion(content), {
            choices: [{ finish_reason: 'length', message: { content: '被截断的一半' } }],
        });
        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲');
        expect(result.summary.content).toBe(content);
    });

    it('首次输出未完成时拒绝写入，即使返回的 JSON 恰好可解析', async () => {
        const truncated = completion('未完成的正文');
        (truncated.choices[0] as any).finish_reason = 'length';
        mocks.responses.push(truncated, truncated);
        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色甲'))
            .rejects.toThrow('原内容已保留');
        expect(mocks.getEmbeddings).not.toHaveBeenCalled();
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
    });

    it('用全部 archived + live 原文重做，覆盖同一 summary 并强制重新向量化', async () => {
        mocks.responses.push(completion('这是重新整合后的干净回忆。'));

        const result = await regenerateEventBoxSummary(
            'box-1', llmConfig, embeddingConfig, '角色甲', '用户乙',
        );

        expect(result.sourceCount).toBe(2);
        expect(result.summary.id).toBe('summary-1');
        expect(result.summary.content).toBe('这是重新整合后的干净回忆。');
        expect(result.summary.embedded).toBe(true);
        expect(mocks.getEmbeddings).toHaveBeenCalledTimes(1);
        expect(await MemoryNodeDB.getById('summary-1')).toMatchObject({
            id: 'summary-1',
            content: '这是重新整合后的干净回忆。',
            embedded: true,
        });

        const requestBody = JSON.parse(mocks.safeFetchJson.mock.calls[0][1].body);
        const sourcePrompt = requestBody.messages[1].content as string;
        expect(sourcePrompt).toContain('第一条归档原始记忆');
        expect(sourcePrompt).toContain('第二条活跃原始记忆');
        expect(sourcePrompt).not.toContain('旧坏总结');

        const savedBox = (await EventBoxDB.getById('box-1'))!;
        expect(savedBox.sealed).toBe(true);
        expect(savedBox.compressionCount).toBe(4);
        expect(savedBox.liveMemoryIds).toEqual([]);
        expect(savedBox.archivedMemoryIds).toEqual(['archived-1', 'live-1']);
        expect(savedBox.summaryCoveredMemoryIds).toEqual(['archived-1', 'live-1']);
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(true);
        expect(savedBox.name).toBe('干净盒名');
        expect(savedBox.tags).toEqual(['人物甲', '地点乙']);
    });

    it('拒绝推理泄漏并自动重试一次，只向量化干净结果', async () => {
        mocks.responses.push(
            completion("Wait, let's count: Paragraph 1: 31 chars. Still too long."),
            completion('第二次返回的干净回忆。'),
        );

        const result = await regenerateEventBoxSummary(
            'box-1', llmConfig, embeddingConfig, '角色甲', '用户乙',
        );

        expect(mocks.safeFetchJson).toHaveBeenCalledTimes(2);
        expect(mocks.getEmbeddings).toHaveBeenCalledTimes(1);
        expect(result.summary.content).toBe('第二次返回的干净回忆。');
    });

    it('Embedding 失败时不覆盖旧 summary 和事件盒元数据', async () => {
        mocks.responses.push(completion('本来准备写入的新回忆。'));
        mocks.getEmbeddings.mockRejectedValueOnce(new Error('embedding unavailable'));

        await expect(regenerateEventBoxSummary(
            'box-1', llmConfig, embeddingConfig, '角色甲', '用户乙',
        )).rejects.toThrow('embedding unavailable');

        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe('Wait, let’s count...旧坏总结');
        expect((await EventBoxDB.getById('box-1'))?.name).toBe('旧盒名');
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
    });

    it('复现 4 归档 + 8 活节点：成功后活 0 归档 12 并封盒，再重做不重复计数', async () => {
        const sources = Array.from({ length: 12 }, (_, i) => memory(`source-${i}`, `原始回忆 ${i}`, { archived: i < 4 }));
        for (const node of sources) await MemoryNodeDB.save(node);
        await EventBoxDB.save({ ...box(), sealed: false, compressionCount: 1,
            liveMemoryIds: sources.slice(4).map(n => n.id), archivedMemoryIds: sources.slice(0, 4).map(n => n.id) });
        const remote = { enabled: true, initialized: true, supabaseUrl: 'https://test.invalid', supabaseAnonKey: 'test' };
        // No real network: the summary upload and archive sync are both mocked.
        mocks.responses.push(completion('全部十二条的总结。'), completion('再次修订总结。'));
        const first = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色', '用户', remote);
        expect(first.sourceCount).toBe(12);
        expect(first.box).toMatchObject({ liveMemoryIds: [], sealed: true, compressionCount: 2 });
        expect(first.box.archivedMemoryIds).toHaveLength(12);
        expect(first.box.summaryCoveredMemoryIds).toHaveLength(12);
        expect((await Promise.all(sources.map(n => MemoryNodeDB.getById(n.id)))).every(n => n?.archived)).toBe(true);
        expect(bulkSetArchived).toHaveBeenCalledWith(remote, expect.arrayContaining(sources.map(n => n.id)), true);
        const second = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色');
        expect(second.box.compressionCount).toBe(2);
        expect(second.box.archivedMemoryIds).toHaveLength(12);
    });

    it('API 等待期间新进的节点不归档，不进入本次总结', async () => {
        mocks.responses.push(completion('只总结原来的两条。'));
        mocks.getEmbeddings.mockImplementationOnce(async () => {
            await MemoryNodeDB.save(memory('late', '后来加入的回忆', { archived: false }));
            const fresh = (await EventBoxDB.getById('box-1'))!;
            await EventBoxDB.save({ ...fresh, sealed: false, liveMemoryIds: [...fresh.liveMemoryIds, 'late'] });
            return [new Float32Array([1, 0, 0])];
        });
        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色');
        expect(result.box.liveMemoryIds).toEqual(['late']);
        expect(result.box.sealed).toBe(false);
        expect((await MemoryNodeDB.getById('late'))?.archived).toBe(false);
        expect(result.sourceCount).toBe(2);
    });

    it('没有旧总结也能手动整合，重复成员只归档一次，少于阈值不封盒', async () => {
        await EventBoxDB.save({ ...box(), summaryNodeId: null, sealed: false, compressionCount: 0,
            liveMemoryIds: ['live-1', 'live-1'], archivedMemoryIds: [] });
        mocks.responses.push(completion('首次整合。'));
        const result = await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色');
        expect(result.sourceCount).toBe(1);
        expect(result.box).toMatchObject({ liveMemoryIds: [], archivedMemoryIds: ['live-1'], sealed: false, compressionCount: 1 });
        expect(await MemoryVectorDB.getByMemoryId(result.summary.id)).toBeDefined();
    });

    it.each(['llm', 'vector'])('%s 返回无效结果时不归档、不覆盖总结', async stage => {
        if (stage === 'vector') {
            mocks.responses.push(completion('向量无效，不能保存。'));
            mocks.getEmbeddings.mockResolvedValueOnce([]);
        } else mocks.responses.push({}, {});
        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色')).rejects.toThrow();
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
        expect((await EventBoxDB.getById('box-1'))?.compressionCount).toBe(3);
        expect(bulkSetArchived).not.toHaveBeenCalled();
    });

    it.each(['edit', 'unbind', 'delete', 'delete-box', 'other-summary'])('并发 %s 拒绝旧结果，不改原总结和向量', async action => {
        mocks.responses.push(completion('不得写入的旧快照总结。'));
        mocks.getEmbeddings.mockImplementationOnce(async () => {
            const fresh = (await EventBoxDB.getById('box-1'))!;
            if (action === 'edit') await MemoryNodeDB.save({ ...(await MemoryNodeDB.getById('live-1'))!, content: '已编辑' });
            if (action === 'unbind') await EventBoxDB.save({ ...fresh, liveMemoryIds: [] });
            if (action === 'delete') await MemoryNodeDB.delete('live-1');
            if (action === 'delete-box') await EventBoxDB.delete('box-1');
            if (action === 'other-summary') await EventBoxDB.save({ ...fresh, lastCompressedAt: 999 });
            return [new Float32Array([1, 0, 0])];
        });
        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色')).rejects.toThrow();
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
        expect(Array.from((await MemoryVectorDB.getByMemoryId('summary-1'))!.vector)).toEqual([0, 1, 0]);
        expect(bulkSetArchived).not.toHaveBeenCalled();
    });

    it('事务最后写盒子失败时，总结、向量和已排队的归档全部回滚', async () => {
        mocks.responses.push(completion('不得部分保存的总结。'));
        const put = IDBObjectStore.prototype.put;
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
            if (this.name === 'event_boxes') throw new Error('模拟存储失败');
            return put.call(this, value, key);
        });
        await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色')).rejects.toThrow('模拟存储失败');
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
        expect((await MemoryNodeDB.getById('live-1'))?.archived).toBe(false);
        expect((await EventBoxDB.getById('box-1'))?.liveMemoryIds).toEqual(['live-1']);
        expect(Array.from((await MemoryVectorDB.getByMemoryId('summary-1'))!.vector)).toEqual([0, 1, 0]);
    });

    it('手动整合期间阻止重复点击和自动压缩，失败后释放锁允许重试', async () => {
        let release!: () => void;
        let started!: () => void;
        const entered = new Promise<void>(resolve => { started = resolve; });
        const pending = new Promise<void>(resolve => { release = resolve; });
        mocks.safeFetchJson.mockImplementationOnce(async () => { started(); await pending; return completion('单次整合。'); });
        mocks.getEmbeddings.mockRejectedValueOnce(new Error('embedding failed'));
        const first = regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色');
        const rejected = expect(first).rejects.toThrow('embedding failed');
        await entered;
        try {
            await expect(regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色')).rejects.toThrow('正在整合');
            expect(await maybeCompressEventBoxes(['box-1'], llmConfig, embeddingConfig, '角色')).toEqual({ compressed: 0, skipped: 1 });
            expect(mocks.safeFetchJson).toHaveBeenCalledTimes(1);
        } finally { release(); }
        await rejected;
        mocks.responses.push(completion('重试成功。'));
        expect((await regenerateEventBoxSummary('box-1', llmConfig, embeddingConfig, '角色')).summary.content).toBe('重试成功。');
    });
});

describe('supersession during EventBox regeneration', () => {
    it('rejects a summary commit when a source member was superseded during the LLM request', async () => {
        const sourceRef = {
            kind: 'story_theater' as const,
            storyId: 'story-eventbox',
            generationId: 'generation-a',
            branchId: 'branch-eventbox',
            messageId: 601,
            originMessageId: 601,
            originConfidence: 'stable' as const,
            sourceRevision: 1,
            recordedAt: 601,
        };
        const live = (await MemoryNodeDB.getById('live-1'))!;
        const sourceSnapshot = { ...live, sourceRefs: [sourceRef] };
        await MemoryNodeDB.save(sourceSnapshot);
        await MemoryNodeDB.supersedeBySourceRefs([sourceRef]);

        const freshBox = (await EventBoxDB.getById('box-1'))!;
        const previousSummary = (await MemoryNodeDB.getById('summary-1'))!;
        const nextSummary = memory('summary-supersession-race', '不应提交的旧来源摘要', {
            isBoxSummary: true,
            sourceRefs: [sourceRef],
        });
        const vector = {
            memoryId: nextSummary.id,
            charId: nextSummary.charId,
            vector: new Float32Array([1, 0, 0]),
            dimensions: 3,
            model: 'embed',
        };

        await expect(EventBoxDB.commitRegeneration(
            freshBox, [sourceSnapshot], { node: nextSummary, vector },
            '不应提交', Date.now(), previousSummary,
        )).rejects.toThrow('原始记忆已被修改');
        expect(await MemoryNodeDB.getById(nextSummary.id)).toBeUndefined();
        expect((await EventBoxDB.getById('box-1'))?.summaryNodeId).toBe('summary-1');
    });
});

describe('automatic compression rate-limit safety', () => {
    it('embedding failure leaves summary, vectors and live nodes unchanged', async () => {
        const current = box(); current.liveMemoryIds = ['live-1', 'live-2', 'live-3', 'live-4']; current.sealed = false;
        await EventBoxDB.save(current);
        for (const id of current.liveMemoryIds) await MemoryNodeDB.save(memory(id, '待压缩的原始记忆 ' + id, { archived: false }));
        mocks.responses.push(completion('新的摘要，不应在向量失败时保存。'));
        mocks.getEmbeddings.mockRejectedValue(new Error('Embedding API error 429'));
        const result = await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲', '用户乙');
        expect(result.compressed).toBe(0);
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
        expect((await EventBoxDB.getById(current.id))?.liveMemoryIds).toEqual(current.liveMemoryIds);
        for (const id of current.liveMemoryIds) expect((await MemoryNodeDB.getById(id))?.archived).toBe(false);
    });
});

// 回归守卫：压缩要等 LLM 和向量化，期间盒子和成员都可能被改。写回不能拿开始时读的盒子整份存回去。
describe('automatic compression vs. edits made while the LLM was running', () => {
    async function seedFourLive() {
        const current = box(); current.liveMemoryIds = ['live-1', 'live-2', 'live-3', 'live-4']; current.sealed = false;
        await EventBoxDB.save(current);
        for (const id of current.liveMemoryIds) await MemoryNodeDB.save(memory(id, '待压缩的原始记忆 ' + id, { archived: false }));
        return current;
    }

    it('includes surviving archived members when the previous summary was superseded', async () => {
        const current = await seedFourLive();
        await MemoryNodeDB.save(memory('summary-1', '已失效的旧总结', {
            isBoxSummary: true,
            archived: false,
            supersededAt: 999,
        }));
        let requestPayload = '';
        mocks.safeFetchJson.mockImplementationOnce(async (...args: any[]) => {
            requestPayload = JSON.stringify(args);
            return completion('从有效归档成员和活跃成员重新构建的摘要。');
        });

        const result = await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲', '用户乙');
        expect(result.compressed).toBe(1);
        expect(requestPayload).toContain('第一条归档原始记忆');
        expect(requestPayload).toContain('待压缩的原始记忆 live-1');
    });

    it('members added to the box during compression stay live instead of being dropped', async () => {
        const current = await seedFourLive();
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await MemoryNodeDB.save(memory('live-new', '压缩期间新加入的记忆', { archived: false }));
            const fresh = (await EventBoxDB.getById(current.id))!;
            await EventBoxDB.save({ ...fresh, liveMemoryIds: [...fresh.liveMemoryIds, 'live-new'] });
            return completion('新的整合回忆。');
        });
        expect((await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲')).compressed).toBe(1);
        const saved = (await EventBoxDB.getById(current.id))!;
        expect(saved.liveMemoryIds).toEqual(['live-new']);
        expect(saved.archivedMemoryIds).toEqual(expect.arrayContaining(['archived-1', 'live-1', 'live-2', 'live-3', 'live-4']));
        expect((await MemoryNodeDB.getById('live-new'))?.archived).toBe(false);
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toBe('新的整合回忆。');
    });

    it('a live member deleted during compression aborts the summary; nothing is resurrected', async () => {
        // 这是正常并发、下轮再压：不能走 console.error（会点亮状态栏的报错胶囊）
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const current = await seedFourLive();
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await MemoryNodeDB.delete('live-2');
            const fresh = (await EventBoxDB.getById(current.id))!;
            await EventBoxDB.save({ ...fresh, liveMemoryIds: fresh.liveMemoryIds.filter(id => id !== 'live-2') });
            return completion('包含了被删记忆的整合回忆。');
        });
        expect((await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲')).compressed).toBe(0);
        expect(await MemoryNodeDB.getById('live-2')).toBeUndefined();
        const saved = (await EventBoxDB.getById(current.id))!;
        expect(saved.liveMemoryIds).toEqual(['live-1', 'live-3', 'live-4']);
        expect(saved.archivedMemoryIds).toEqual(['archived-1']);
        expect((await MemoryNodeDB.getById('summary-1'))?.content).toContain('旧坏总结');
        for (const id of ['live-1', 'live-3', 'live-4']) expect((await MemoryNodeDB.getById(id))?.archived).toBe(false);
        expect(errorLog).not.toHaveBeenCalled();
    });

    it('stale live ids (deleted node / already archived node) leave the live pool after compression', async () => {
        const current = box();
        current.liveMemoryIds = ['live-1', 'gone-1', 'archived-stale', 'live-2'];
        current.sealed = false;
        await EventBoxDB.save(current);
        await MemoryNodeDB.save(memory('live-2', '待压缩的原始记忆 live-2', { archived: false }));
        await MemoryNodeDB.save(memory('archived-stale', '早已归档却还挂在活池里', { archived: true }));
        mocks.responses.push(completion('新的整合回忆。'));
        expect((await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲')).compressed).toBe(1);
        const saved = (await EventBoxDB.getById(current.id))!;
        expect(saved.liveMemoryIds).toEqual([]);
        expect(saved.archivedMemoryIds).toEqual(expect.arrayContaining(['archived-1', 'live-1', 'live-2', 'archived-stale']));
        expect(saved.archivedMemoryIds).not.toContain('gone-1');
        // This already-archived node was not sent to the LLM, so it is retired from the live pool but not covered by this new summary.
        expect(saved.summaryCoveredMemoryIds).not.toContain('archived-stale');
        expect(await MemoryNodeDB.getById('gone-1')).toBeUndefined();
    });

    it('a box deleted during compression is not brought back', async () => {
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
        const current = await seedFourLive();
        mocks.safeFetchJson.mockImplementationOnce(async () => {
            await EventBoxDB.delete(current.id);
            return completion('盒子已经没了。');
        });
        expect((await maybeCompressEventBoxes([current.id], llmConfig, embeddingConfig, '角色甲')).compressed).toBe(0);
        expect(await EventBoxDB.getById(current.id)).toBeUndefined();
        expect(errorLog).not.toHaveBeenCalled();
    });
});
