// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MemoryNodeDB } from './db';
import type { MemoryNode, MemorySourceRef } from './types';

const makeRef = (branchId: string, messageId: number, sourceRevision: number): MemorySourceRef => ({
    kind: 'story_theater',
    storyId: 'dependency-index-story',
    generationId: 'generation-a',
    branchId,
    messageId,
    originMessageId: messageId,
    originConfidence: 'stable',
    sourceRevision,
    recordedAt: 1_700_000_000_000 + messageId,
});

const makeNode = (id: string, sourceRef: MemorySourceRef): MemoryNode => ({
    id,
    charId: 'dependency-index-character',
    content: id,
    room: 'living_room',
    tags: [],
    importance: 5,
    mood: '',
    embedded: false,
    createdAt: 1,
    lastAccessedAt: 1,
    accessCount: 0,
    sourceRefs: [sourceRef],
});

describe('MemoryNodeDB source dependency index', () => {
    it('finds all revisions for one exact source floor and updates the index on replacement', async () => {
        const original = makeRef('branch-a', 101, 1);
        const laterRevision = makeRef('branch-a', 101, 4);
        const siblingBranch = makeRef('branch-b', 101, 1);
        const first = makeNode('dependency-first', original);
        const second = makeNode('dependency-second', laterRevision);
        const sibling = makeNode('dependency-sibling', siblingBranch);

        await MemoryNodeDB.saveMany([first, second, sibling]);

        expect((await MemoryNodeDB.getBySourceRef(original)).map(node => node.id).sort())
            .toEqual(['dependency-first', 'dependency-second']);

        await MemoryNodeDB.save({ ...first, sourceRefs: [makeRef('branch-a', 202, 1)] });

        expect((await MemoryNodeDB.getBySourceRef(original)).map(node => node.id))
            .toEqual(['dependency-second']);
        expect((await MemoryNodeDB.getBySourceRef(makeRef('branch-a', 202, 1))).map(node => node.id))
            .toEqual(['dependency-first']);
        expect((await MemoryNodeDB.getBySourceRef(siblingBranch)).map(node => node.id))
            .toEqual(['dependency-sibling']);
    });


    it('walks multi-generation sourceId descendants without leaking siblings or looping', async () => {
        const root = makeNode('lineage-root', makeRef('branch-a', 301, 1));
        const child = { ...makeNode('lineage-child', makeRef('branch-a', 302, 1)), sourceId: root.id };
        const grandchild = { ...makeNode('lineage-grandchild', makeRef('branch-a', 303, 1)), sourceId: child.id };
        const greatGrandchild = { ...makeNode('lineage-great-grandchild', makeRef('branch-a', 304, 1)), sourceId: grandchild.id };
        const sibling = { ...makeNode('lineage-sibling', makeRef('branch-b', 305, 1)), sourceId: 'another-root' };
        const foreignCharacter = { ...makeNode('lineage-foreign', makeRef('branch-a', 306, 1)), charId: 'another-character', sourceId: child.id };
        // Deliberately corrupt cycle: the root points back to its own descendant.
        const cyclicRoot = { ...root, sourceId: greatGrandchild.id };

        await MemoryNodeDB.saveMany([cyclicRoot, child, grandchild, greatGrandchild, sibling, foreignCharacter]);

        const descendants = await MemoryNodeDB.getDescendantsBySourceIds([root.id, root.id], 'dependency-index-character');
        expect(descendants.map(node => node.id).sort()).toEqual([
            'lineage-child',
            'lineage-grandchild',
            'lineage-great-grandchild',
        ]);
    });
});
