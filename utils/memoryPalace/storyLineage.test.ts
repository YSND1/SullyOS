import { describe, expect, it } from 'vitest';
import type { Message, StoryTheaterEntry } from '../../types';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../storyTheater';
import { buildStorySourceBatchId, findVerifiedStoryCommonPrefix, getStoryFloorOrigin, sourceRefBelongsToOriginKeySet, sourceRefsBelongToOriginKeySet, sourceRefBelongsToVerifiedPrefix } from './storyLineage';

const root = (): StoryTheaterEntry => ({ ...createStoryTheaterDraft(1), id: 'root', title: '长篇主线' });
const child = (parentId = 'root'): StoryTheaterEntry => ({
    ...root(),
    id: 'child',
    branch: { rootId: 'root', parentId, name: 'IF', forkFloor: 3 },
});
const floor = (entry: StoryTheaterEntry, id: number, metadata: Record<string, unknown> = {}): Message => ({
    id,
    charId: storyTheaterThreadId(entry.id),
    role: 'assistant',
    type: 'text',
    timestamp: 1000 + id,
    content: `楼层 ${id}`,
    metadata: { source: 'story_theater', theaterId: entry.id, ...metadata },
});

describe('verified Story Theater lineage', () => {
    it('requires exact stable origin keys for persisted ancestor evidence', () => {
        const allowed = [JSON.stringify(['root', 'root', 4])];
        expect(sourceRefBelongsToOriginKeySet({
            storyId: 'root', originBranchId: 'root', originMessageId: 4,
        }, allowed)).toBe(true);
        expect(sourceRefBelongsToOriginKeySet({
            storyId: 'root', originBranchId: 'root', originMessageId: 5,
        }, allowed)).toBe(false);
        expect(sourceRefBelongsToOriginKeySet({
            storyId: 'root', originMessageId: 4,
        }, allowed)).toBe(false);
        expect(sourceRefsBelongToOriginKeySet([
            { storyId: 'root', originBranchId: 'root', originMessageId: 4 },
            { storyId: 'root', originBranchId: 'root', originMessageId: 5 },
        ], 'root', allowed)).toBe(false);
        expect(sourceRefsBelongToOriginKeySet([], 'root', allowed)).toBe(false);
    });

    it('matches fork-origin keys when the persisted story ID differs from the confirmed story identity', () => {
        const keys = [JSON.stringify(['confirmed-story-identity', 'root', 4])];
        const evidence = [{ storyId: 'root-record-id', originBranchId: 'root', originMessageId: 4 }];
        expect(sourceRefsBelongToOriginKeySet(evidence, 'root-record-id', keys, 'confirmed-story-identity')).toBe(true);
        expect(sourceRefsBelongToOriginKeySet(evidence, 'root-record-id', keys)).toBe(false);
    });

    it('recognizes only copied floors with the same stable original identity', () => {
        const parent = root();
        const fork = child();
        const parentRows = [floor(parent, 1), floor(parent, 2), floor(parent, 3)];
        const childRows = [
            floor(fork, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(fork, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(fork, 103),
        ];
        const prefix = findVerifiedStoryCommonPrefix(parent, fork, parentRows, childRows);
        expect(prefix).toMatchObject({ verified: true, commonPrefixLength: 2, parentPrefixEndId: 2, childPrefixEndId: 102 });
        expect(sourceRefBelongsToVerifiedPrefix({
            storyId: 'root', originBranchId: 'root', originMessageId: 2, originConfidence: 'stable',
        }, prefix)).toBe(true);
        expect(sourceRefBelongsToVerifiedPrefix({
            storyId: 'root', originBranchId: 'root', originMessageId: 3, originConfidence: 'stable',
        }, prefix)).toBe(false);
    });

    it('uses the confirmed story identity consistently when verifying a child prefix', () => {
        const parent = {
            ...root(),
            memoryIdentity: {
                storyId: 'user-confirmed-story-id',
                storyLabel: '用户确认的故事',
                generationId: 'first-life',
                generationLabel: '第一世',
                confirmedBy: 'user' as const,
                updatedAt: 1,
            },
        };
        const fork: StoryTheaterEntry = {
            ...parent,
            id: 'child',
            branch: { rootId: 'root', parentId: 'root', name: 'IF', forkFloor: 2 },
        };
        const parentRows = [floor(parent, 1), floor(parent, 2)];
        const childRows = [
            floor(fork, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(fork, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
        ];
        const prefix = findVerifiedStoryCommonPrefix(parent, fork, parentRows, childRows);
        expect(prefix.verified).toBe(true);
        expect(prefix.originKeys).toEqual([
            JSON.stringify(['user-confirmed-story-id', 'root', 1]),
            JSON.stringify(['user-confirmed-story-id', 'root', 2]),
        ]);
    });

    it('stamps a newly written branch floor as a stable origin in that branch', () => {
        const branch = child();
        const origin = getStoryFloorOrigin(floor(branch, 103, {
            theaterOriginMessageId: 103,
            theaterOriginBranchId: 'child',
            theaterOriginConfidence: 'stable',
            theaterInheritedFloor: false,
        }), branch);
        expect(origin).toEqual({
            originMessageId: 103,
            originBranchId: 'child',
            confidence: 'stable',
        });
        expect(getStoryFloorOrigin(floor(branch, 104), branch).confidence).toBe('legacy_fallback');
    });

    it('recognizes newly created floors in a branch as stable origins for a later fork', () => {
        const parent = child();
        const grandchild: StoryTheaterEntry = {
            ...parent,
            id: 'grandchild',
            branch: { rootId: 'root', parentId: 'child', name: '二次分支', forkFloor: 4 },
        };
        const parentRows = [
            floor(parent, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(parent, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(parent, 103, {
                theaterOriginMessageId: 103,
                theaterOriginBranchId: 'child',
                theaterOriginConfidence: 'stable',
                theaterInheritedFloor: false,
            }),
        ];
        const grandchildRows = [
            floor(grandchild, 201, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(grandchild, 202, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
            floor(grandchild, 203, { theaterOriginMessageId: 103, theaterOriginBranchId: 'child', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }),
        ];
        const prefix = findVerifiedStoryCommonPrefix(parent, grandchild, parentRows, grandchildRows);
        expect(prefix).toMatchObject({ verified: true, commonPrefixLength: 3 });
        expect(prefix.originKeys[2]).toBe(JSON.stringify(['root', 'child', 103]));
    });

    it('assigns the same source-window key to an unchanged copied prefix', () => {
        const parent = root();
        const fork = child();
        const parentRows = [floor(parent, 1), floor(parent, 2)];
        const childRows = [
            { ...floor(fork, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }), content: parentRows[0].content },
            { ...floor(fork, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable', theaterInheritedFloor: true }), content: parentRows[1].content },
        ];
        expect(buildStorySourceBatchId(parent, parentRows)).toBe(buildStorySourceBatchId(fork, childRows));
        expect(buildStorySourceBatchId(fork, childRows.map((row, index) => index === 1 ? { ...row, content: '编辑过的楼层' } : row)))
            .not.toBe(buildStorySourceBatchId(parent, parentRows));
    });

    it('uses the confirmed story identity for source-window deduplication', () => {
        const identity = {
            storyId: 'user-confirmed-story-id',
            storyLabel: '用户确认的故事',
            generationId: 'first-life',
            generationLabel: '第一世',
            confirmedBy: 'user' as const,
            updatedAt: 1,
        };
        const parent = { ...root(), memoryIdentity: identity };
        const fork: StoryTheaterEntry = { ...child(), memoryIdentity: identity };
        const parentRows = [floor(parent, 1), floor(parent, 2)];
        const childRows = [
            { ...floor(fork, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable' }), content: parentRows[0].content },
            { ...floor(fork, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable' }), content: parentRows[1].content },
        ];
        expect(buildStorySourceBatchId(parent, parentRows)).toBe(buildStorySourceBatchId(fork, childRows));
    });

    it('quarantines an old branch prefix without origin markers rather than guessing', () => {
        const parent = root();
        const fork = child();
        const prefix = findVerifiedStoryCommonPrefix(
            parent,
            fork,
            [floor(parent, 1), floor(parent, 2)],
            [floor(fork, 201), floor(fork, 202)],
        );
        expect(prefix.verified).toBe(false);
        expect(prefix.commonPrefixLength).toBe(0);
        expect(getStoryFloorOrigin(floor(fork, 201), fork).confidence).toBe('legacy_fallback');
    });

    it('rejects a child whose declared parent or story family does not match', () => {
        const parent = root();
        const fork = child('not-root');
        const prefix = findVerifiedStoryCommonPrefix(parent, fork, [floor(parent, 1)], [floor(fork, 101)]);
        expect(prefix.verified).toBe(false);
    });
});
