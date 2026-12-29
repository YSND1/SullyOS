import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryNodeDB, MemoryVectorDB } from './db';
import type { MemoryNode, MemorySourceRef, MemoryStoryScope } from './types';
import * as RoomPlates from './roomPlates';
import { filterDuplicateStorySourceNodes, storySourceContentDedupKey, vectorizeAndStore } from './vectorStore';

vi.mock('./memoryEmbeddings', () => ({
    getMemoryEmbeddings: vi.fn(async (nodes: unknown[]) => nodes.map(() => Float32Array.from([1, 0]))),
}));

afterEach(() => vi.restoreAllMocks());

const scope: MemoryStoryScope = {
    storyId: 'story-1',
    generationId: 'life-1',
    branchId: 'branch-a',
    confidence: 'user_confirmed',
};

const source = (messageId: number, revision = 1): MemorySourceRef => ({
    kind: 'story_theater',
    storyId: scope.storyId,
    generationId: scope.generationId,
    branchId: scope.branchId,
    messageId,
    originMessageId: messageId,
    originBranchId: scope.branchId,
    originConfidence: 'stable',
    sourceRevision: revision,
    sourceFloor: messageId,
    sourceFloorBasis: 'branch_ordinal_v1',
    recordedAt: messageId,
});

const node = (id: string, content: string, refs: MemorySourceRef[] = [source(10)]): MemoryNode => ({
    id,
    charId: 'character-a',
    content,
    room: 'user_room',
    tags: [],
    importance: 5,
    mood: 'neutral',
    createdAt: 10,
    lastAccessedAt: 10,
    accessCount: 0,
    embedded: false,
    storyScope: scope,
    sourceRefs: refs,
} as MemoryNode);

describe('Story source/content retry dedup', () => {
    it('skips exact same source set and normalized content on retry', () => {
        const existing = [node('old', '她在雨天离开了。')];
        const retry = node('retry', '她在雨天\n离开了。');
        const result = filterDuplicateStorySourceNodes([retry], existing);
        expect(result.nodes).toEqual([]);
        expect(result.skippedIds).toEqual(['retry']);
    });

    it('keeps distinct facts from the same source batch', () => {
        const existing = [node('old', '她在雨天离开了。')];
        const distinct = node('new', '她后来回来了。');
        const result = filterDuplicateStorySourceNodes([distinct], existing);
        expect(result.nodes).toEqual([distinct]);
        expect(result.skippedIds).toEqual([]);
    });

    it('does not deduplicate the same source/content across different holder authorizations', () => {
        const holderA = node('holder-a', '同一来源事实');
        holderA.epistemic = {
            id: 'ep-a', kind: 'observation', holderPersonId: 'person-a',
            scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
            acquisition: 'seen', audience: 'public_story', recipientPersonIds: [],
            source: { kind: 'story_message', sourceId: 'story-theater:branch-a:10:r1', sourceBranchId: 'branch-a',
                sourceFloor: 10, sourceFloorBasis: 'branch_ordinal_v1',
                authorization: { holderPersonId: 'person-a', audience: 'public_story', recipientPersonIds: [], acquisition: 'seen' },
                generationRevisionId: 'r1', createdBy: 'assistant' },
            reviewStatus: 'source_verified', status: 'active', createdAt: 10, updatedAt: 10,
        } as any;
        const holderB = { ...holderA, id: 'holder-b', epistemic: { ...holderA.epistemic!, holderPersonId: 'person-b' } };
        expect(storySourceContentDedupKey(holderA)).not.toBe(storySourceContentDedupKey(holderB));
        const changedAuthorization = filterDuplicateStorySourceNodes([holderB], [holderA]);
        expect(changedAuthorization.nodes).toEqual([holderB]);
        expect(changedAuthorization.supersededIds).toEqual(['holder-a']);
    });

    it('invalidates descendants and RoomPlate entries when a source projection changes authorization', async () => {
        const oldNode = node('old-holder-projection', '同一来源事实');
        oldNode.epistemic = {
            id: 'old-epistemic',
            kind: 'observation',
            holderPersonId: 'person-a',
            scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
            acquisition: 'seen',
            audience: 'public_story',
            recipientPersonIds: [],
            source: {
                kind: 'story_message',
                sourceId: 'story-theater:branch-a:10:r1',
                sourceBranchId: 'branch-a',
                sourceFloor: 10,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: { holderPersonId: 'person-a', audience: 'public_story', recipientPersonIds: [], acquisition: 'seen' },
                generationRevisionId: 'revision-1',
                createdBy: 'assistant',
            },
            reviewStatus: 'source_verified',
            status: 'active',
            createdAt: 10,
            updatedAt: 10,
        } as any;
        const newNode = {
            ...oldNode,
            id: 'new-holder-projection',
            epistemic: { ...oldNode.epistemic!, holderPersonId: 'person-b' },
        };
        const supersede = vi.spyOn(MemoryNodeDB, 'supersedeBySourceRefs').mockResolvedValue([
            oldNode.id, 'old-derived-child-a', 'old-derived-child-b',
        ]);
        vi.spyOn(MemoryNodeDB, 'getByCharId').mockResolvedValue([oldNode]);
        vi.spyOn(MemoryNodeDB, 'getById').mockImplementation(async id => ({
            ...(id === oldNode.id ? oldNode : { ...oldNode, id, charId: id.endsWith('-b') ? 'character-b' : 'character-a' }),
        }));
        vi.spyOn(MemoryVectorDB, 'getAllByCharId').mockResolvedValue([]);
        const invalidatePlate = vi.spyOn(RoomPlates, 'invalidateRoomPlateEntriesForMemoryIds').mockResolvedValue(1);

        const result = await vectorizeAndStore(
            [newNode],
            { baseUrl: 'https://embedding.invalid/v1', apiKey: 'test', model: 'test-model', dimensions: 2 },
            undefined,
            { dedupBySourceRefs: true, commit: async () => undefined },
        );

        expect(supersede).toHaveBeenCalledWith(oldNode.sourceRefs, expect.any(Number));
        expect(invalidatePlate).toHaveBeenCalledWith(
            'character-a',
            [oldNode.id, 'old-derived-child-a'],
            expect.any(Number),
        );
        expect(invalidatePlate).toHaveBeenCalledWith(
            'character-b',
            ['old-derived-child-b'],
            expect.any(Number),
        );
        expect(result.storedIds).toEqual([newNode.id]);
    });

    it('treats a new source revision as a new extraction identity', () => {
        const existing = [node('old', '她在雨天离开了。', [source(10, 1)])];
        const revised = node('new', '她在雨天离开了。', [source(10, 2)]);
        expect(filterDuplicateStorySourceNodes([revised], existing).nodes).toEqual([revised]);
    });

    it('fails open for dedup only when provenance is incomplete; access remains fail-closed elsewhere', () => {
        const legacy = node('legacy', '未稳定标记的剧情记忆', [{
            kind: 'story_theater', storyId: scope.storyId, generationId: scope.generationId,
            branchId: scope.branchId, messageId: 10, recordedAt: 10,
        } as MemorySourceRef]);
        expect(storySourceContentDedupKey(legacy)).toBeUndefined();
        expect(filterDuplicateStorySourceNodes([legacy], [legacy]).nodes).toEqual([legacy]);
    });

    it('deduplicates exact duplicates inside the same pending batch', () => {
        const first = node('first', '同一来源同一事实');
        const second = node('second', '同一来源同一事实');
        const result = filterDuplicateStorySourceNodes([first, second], []);
        expect(result.nodes).toEqual([first]);
        expect(result.skippedIds).toEqual(['second']);
    });
});
