import { afterEach, describe, expect, it } from 'vitest';
import type { MemoryNode, MemoryStoryRecallScope, ScoredMemory } from './types';
import { DB } from '../db';
import { MemoryNodeDB } from './db';
import { expandAndFormat } from './formatter';

const charId = 'formatter-source-revision-test';
const nodeId = 'formatter-stale-source-node';
const supersededNodeId = 'formatter-superseded-node';
const staleAncestorId = 'formatter-stale-ancestor';
const staleDescendantId = 'formatter-stale-descendant';
const supersededAncestorId = 'formatter-superseded-ancestor';
const supersededDescendantId = 'formatter-superseded-descendant';
let centralMessageId = 0;

const scope: MemoryStoryRecallScope = {
    storyId: 'story-root',
    generationId: 'generation-a',
    branchId: 'branch-a',
    confidence: 'user_confirmed',
};

const makeNode = (messageId: number): MemoryNode => ({
    id: nodeId,
    charId,
    content: '这条内容来自已被重投覆盖的旧剧情版本。',
    room: 'living_room',
    tags: ['revision-test'],
    importance: 7,
    mood: 'neutral',
    embedded: true,
    createdAt: 100,
    lastAccessedAt: 100,
    accessCount: 0,
    storyScope: scope,
    sourceRefs: [{
        kind: 'story_theater',
        storyId: scope.storyId,
        generationId: scope.generationId,
        branchId: scope.branchId,
        messageId,
        originMessageId: messageId,
        originBranchId: scope.branchId,
        originConfidence: 'stable',
        sourceRevision: 1,
        recordedAt: 100,
    }],
});

afterEach(async () => {
    await MemoryNodeDB.delete(nodeId);
    await MemoryNodeDB.delete(supersededNodeId);
    await MemoryNodeDB.delete(staleAncestorId);
    await MemoryNodeDB.delete(staleDescendantId);
    await MemoryNodeDB.delete(supersededAncestorId);
    await MemoryNodeDB.delete(supersededDescendantId);
    if (centralMessageId) await DB.deleteMessages([centralMessageId]);
    centralMessageId = 0;
});

describe('final prompt formatter source revision gate', () => {
    it('refreshes central revisions immediately before rendering and rejects a rerolled source', async () => {
        centralMessageId = await DB.saveMessage({
            charId: 'story-theater:branch-a',
            role: 'assistant',
            type: 'text',
            content: '重投后的新剧情正文。',
            metadata: {
                source: 'story_theater',
                theaterId: 'branch-a',
                theaterRevision: 2,
            },
        });
        const node = makeNode(centralMessageId);
        await MemoryNodeDB.save(node);

        const stalePipelineSnapshot = new Map([
            [centralMessageId, { revision: 1, theaterId: 'branch-a' }],
        ]);
        const formatted = await expandAndFormat(
            [{
                node,
                finalScore: 1,
                similarity: 1,
                bm25Score: 0,
                roomScore: 1,
            } as ScoredMemory],
            charId,
            [],
            undefined,
            15,
            { storyScope: scope, sourceRevisionSnapshot: stalePipelineSnapshot },
        );

        expect(formatted).toBe('');
        expect(formatted).not.toContain('已被重投覆盖的旧剧情版本');
    });

    it('never renders a superseded node even when it has no story provenance fields', async () => {
        const node: MemoryNode = {
            id: supersededNodeId,
            charId,
            content: '这条派生记忆已被上游来源变更作废。',
            room: 'living_room',
            tags: [],
            importance: 8,
            mood: 'neutral',
            embedded: false,
            createdAt: 100,
            lastAccessedAt: 100,
            accessCount: 0,
            supersededAt: 200,
        };
        await MemoryNodeDB.save(node);
        const formatted = await expandAndFormat([{
            node,
            finalScore: 1,
            similarity: 1,
            bm25Score: 0,
            roomScore: 1,
        }], charId);
        expect(formatted).toBe('');
        expect(formatted).not.toContain('上游来源变更作废');
    });

    it('blocks a sourceId descendant when its stale story ancestor is no longer a direct hit', async () => {
        centralMessageId = await DB.saveMessage({
            charId: 'story-theater:branch-a',
            role: 'assistant',
            type: 'text',
            content: '当前版本的剧情正文。',
            metadata: { source: 'story_theater', theaterId: 'branch-a', theaterRevision: 2 },
        });
        const ancestor = {
            ...makeNode(centralMessageId),
            id: staleAncestorId,
            content: '旧版本剧情的直接记忆。',
        };
        const descendant: MemoryNode = {
            ...ancestor,
            id: staleDescendantId,
            content: '由旧版本直接记忆再次消化产生的后代。',
            sourceRefs: [],
            sourceId: staleAncestorId,
            storyScope: undefined,
        };
        await MemoryNodeDB.saveMany([ancestor, descendant]);
        const formatted = await expandAndFormat([{
            node: descendant,
            finalScore: 1,
            similarity: 1,
            bm25Score: 0,
            roomScore: 1,
        }], charId);
        expect(formatted).toBe('');
        expect(formatted).not.toContain('后代');
    });

    it('blocks a child whose sourceId ancestor is already superseded', async () => {
        const ancestor: MemoryNode = {
            ...makeNode(centralMessageId),
            id: supersededAncestorId,
            content: '已作废的祖先记忆',
            supersededAt: 200,
            sourceRefs: [],
            storyScope: undefined,
        };
        const descendant: MemoryNode = {
            ...ancestor,
            id: supersededDescendantId,
            content: '祖先作废后仍残留的派生记忆',
            supersededAt: undefined,
            sourceId: supersededAncestorId,
        };
        await MemoryNodeDB.saveMany([ancestor, descendant]);
        const formatted = await expandAndFormat([{
            node: descendant,
            finalScore: 1,
            similarity: 1,
            bm25Score: 0,
            roomScore: 1,
        }], charId);
        expect(formatted).toBe('');
    });
});
