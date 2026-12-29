// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MemoryLinkDB, MemoryNodeDB, MemoryVectorDB } from './db';
import type { MemoryNode, MemorySourceRef } from './types';

const makeRef = (branchId: string, messageId: number, sourceRevision: number, overrides: Partial<MemorySourceRef> = {}): MemorySourceRef => ({
    kind: 'story_theater',
    storyId: 'dependency-index-story',
    generationId: 'generation-a',
    branchId,
    messageId,
    originMessageId: messageId,
    originConfidence: 'stable',
    sourceRevision,
    recordedAt: 1_700_000_000_000 + messageId,
    ...overrides,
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
        const otherGeneration = makeNode('dependency-other-generation', makeRef('branch-a', 101, 1, { generationId: 'generation-b' }));
        const legacyGeneration = makeNode('dependency-legacy-generation', makeRef('branch-a', 101, 1, { generationId: undefined }));

        await MemoryNodeDB.saveMany([first, second, sibling, otherGeneration, legacyGeneration]);

        expect((await MemoryNodeDB.getBySourceRef(original)).map(node => node.id).sort())
            .toEqual(['dependency-first', 'dependency-legacy-generation', 'dependency-second']);
        expect((await MemoryNodeDB.getBySourceRef(makeRef('branch-a', 101, 1, { generationId: 'generation-b' }))).map(node => node.id).sort())
            .toEqual(['dependency-legacy-generation', 'dependency-other-generation']);
        expect((await MemoryNodeDB.getBySourceRef(makeRef('branch-a', 101, 1, { generationId: undefined }))).map(node => node.id).sort())
            .toEqual(['dependency-first', 'dependency-legacy-generation', 'dependency-other-generation', 'dependency-second']);

        await MemoryNodeDB.save({ ...first, sourceRefs: [makeRef('branch-a', 202, 1)] });

        expect((await MemoryNodeDB.getBySourceRef(original)).map(node => node.id).sort())
            .toEqual(['dependency-legacy-generation', 'dependency-second']);
        expect((await MemoryNodeDB.getBySourceRef(makeRef('branch-a', 202, 1))).map(node => node.id))
            .toEqual(['dependency-first']);
        expect((await MemoryNodeDB.getBySourceRef({ ...makeRef('branch-a', 101, 1), generationId: undefined })).map(node => node.id))
            .toEqual(['dependency-legacy-generation', 'dependency-other-generation', 'dependency-second']);
        expect((await MemoryNodeDB.getBySourceRef(siblingBranch)).map(node => node.id))
            .toEqual(['dependency-sibling']);
    });


    it('walks multi-generation sourceId descendants without leaking siblings or looping', async () => {
        const root = makeNode('lineage-root', makeRef('branch-a', 301, 1));
        const child = { ...makeNode('lineage-child', makeRef('branch-a', 302, 1)), sourceId: root.id };
        const grandchild = { ...makeNode('lineage-grandchild', makeRef('branch-a', 303, 1)), sourceId: child.id };
        const greatGrandchild = { ...makeNode('lineage-great-grandchild', makeRef('branch-a', 304, 1)), sourceId: grandchild.id };
        const sibling = { ...makeNode('lineage-sibling', makeRef('branch-b', 305, 1)), sourceId: 'another-root' };
        const crossBranchChild = { ...makeNode('lineage-cross-branch-child', makeRef('branch-b', 307, 1)), sourceId: root.id };
        const crossBranchGrandchild = { ...makeNode('lineage-cross-branch-grandchild', makeRef('branch-b', 308, 1)), sourceId: crossBranchChild.id };
        const otherGenerationChild = { ...makeNode('lineage-other-generation-child', { ...makeRef('branch-a', 309, 1), generationId: 'generation-b' }), sourceId: root.id };
        const foreignCharacter = { ...makeNode('lineage-foreign', makeRef('branch-a', 306, 1)), charId: 'another-character', sourceId: child.id };
        // Deliberately corrupt cycle: the root points back to its own descendant.
        const cyclicRoot = { ...root, sourceId: greatGrandchild.id };

        await MemoryNodeDB.saveMany([cyclicRoot, child, grandchild, greatGrandchild, sibling, crossBranchChild, crossBranchGrandchild, otherGenerationChild, foreignCharacter]);

        const descendants = await MemoryNodeDB.getDescendantsBySourceIds([root.id, root.id], 'dependency-index-character');
        expect(descendants.map(node => node.id).sort()).toEqual([
            'lineage-child',
            'lineage-grandchild',
            'lineage-great-grandchild',
        ]);
    });

    it('walks and invalidates multi-source derivedFromMemoryIds descendants', async () => {
        const root = makeNode('derived-root', makeRef('branch-a', 501, 1));
        const unrelatedParent = makeNode('derived-other-parent', makeRef('branch-b', 502, 1));
        const summary = {
            ...makeNode('derived-summary', makeRef('branch-a', 503, 1)),
            derivedFromMemoryIds: [root.id, unrelatedParent.id],
            isBoxSummary: true,
        };
        const grandSummary = {
            ...makeNode('derived-grand-summary', makeRef('branch-a', 504, 1)),
            derivedFromMemoryIds: [summary.id],
            isBoxSummary: true,
        };
        await MemoryNodeDB.saveMany([root, unrelatedParent, summary, grandSummary]);

        const descendants = await MemoryNodeDB.getDescendantsBySourceIds([root.id], root.charId);
        expect(descendants.map(node => node.id).sort()).toEqual(['derived-grand-summary', 'derived-summary']);
        const crossScopeDescendants = await MemoryNodeDB.getDescendantsBySourceIds([unrelatedParent.id], root.charId);
        expect(crossScopeDescendants.map(node => node.id).sort()).toEqual(['derived-grand-summary', 'derived-summary']);

        for (const node of [root, unrelatedParent, summary, grandSummary]) {
            await MemoryVectorDB.save({ memoryId: node.id, charId: node.charId, vector: [1, 0], dimensions: 2, model: 'test' });
        }
        const invalidated = await MemoryNodeDB.supersedeBySourceRefs(root.sourceRefs || []);
        expect(invalidated.sort()).toEqual(['derived-grand-summary', 'derived-root', 'derived-summary']);
        expect((await MemoryNodeDB.getById(root.id))?.supersededAt).toBeTruthy();
        expect((await MemoryNodeDB.getById(summary.id))?.supersededAt).toBeTruthy();
        expect((await MemoryNodeDB.getById(grandSummary.id))?.supersededAt).toBeTruthy();
        expect(await MemoryVectorDB.getByMemoryId(root.id)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(summary.id)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(grandSummary.id)).toBeUndefined();
        expect((await MemoryNodeDB.getById(unrelatedParent.id))?.supersededAt).toBeUndefined();
        for (const id of [root.id, unrelatedParent.id, summary.id, grandSummary.id]) {
            await MemoryNodeDB.delete(id);
            await MemoryVectorDB.delete(id);
        }
    });

    it('supersedes direct and transitive descendants while removing only their vectors and links', async () => {
        const source = makeRef('branch-a', 401, 1);
        const direct = makeNode('invalidate-direct', source);
        const legacyGenerationDirect = makeNode('invalidate-legacy-generation-direct', { ...makeRef('branch-a', 401, 1), generationId: undefined });
        const child = { ...makeNode('invalidate-child', makeRef('branch-a', 402, 1)), sourceId: direct.id };
        const grandchild = { ...makeNode('invalidate-grandchild', makeRef('branch-a', 403, 1)), sourceId: child.id };
        const legacyChild = { ...makeNode('invalidate-legacy-child', makeRef('branch-a', 405, 1)), sourceRefs: undefined, sourceId: direct.id };
        const crossBranchChild = { ...makeNode('invalidate-cross-branch-child', makeRef('branch-b', 406, 1)), sourceId: direct.id };
        const otherGenerationChild = { ...makeNode('invalidate-other-generation-child', { ...makeRef('branch-a', 407, 1), generationId: 'generation-b' }), sourceId: direct.id };
        const unrelated = makeNode('invalidate-unrelated', makeRef('branch-b', 404, 1));
        await MemoryNodeDB.saveMany([direct, legacyGenerationDirect, child, grandchild, legacyChild, crossBranchChild, otherGenerationChild, unrelated]);
        for (const node of [direct, legacyGenerationDirect, child, grandchild, legacyChild, crossBranchChild, otherGenerationChild, unrelated]) {
            await MemoryVectorDB.save({ memoryId: node.id, charId: node.charId, vector: [1, 0], dimensions: 2, model: 'test' });
        }
        await MemoryLinkDB.saveMany([
            { id: 'invalidate-edge-a', sourceId: child.id, targetId: unrelated.id, type: 'temporal', strength: 0.5 },
            { id: 'invalidate-edge-b', sourceId: unrelated.id, targetId: grandchild.id, type: 'causal', strength: 0.5 },
            { id: 'invalidate-edge-safe', sourceId: unrelated.id, targetId: 'unrelated-target', type: 'person', strength: 0.5 },
            { id: 'invalidate-edge-cross-branch', sourceId: crossBranchChild.id, targetId: unrelated.id, type: 'person', strength: 0.5 },
        ]);

        const at = 1_800_000_000_000;
        const invalidated = await MemoryNodeDB.supersedeBySourceRefs([source, source], at);
        expect(invalidated.sort()).toEqual([direct.id, legacyGenerationDirect.id, child.id, grandchild.id, legacyChild.id].sort());
        for (const id of invalidated) {
            expect((await MemoryNodeDB.getById(id))?.supersededAt).toBe(at);
            expect(await MemoryVectorDB.getByMemoryId(id)).toBeUndefined();
        }
        expect((await MemoryNodeDB.getById(unrelated.id))?.supersededAt).toBeUndefined();
        expect((await MemoryNodeDB.getById(crossBranchChild.id))?.supersededAt).toBeUndefined();
        expect((await MemoryNodeDB.getById(otherGenerationChild.id))?.supersededAt).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(unrelated.id)).toBeDefined();
        expect(await MemoryVectorDB.getByMemoryId(crossBranchChild.id)).toBeDefined();
        expect(await MemoryVectorDB.getByMemoryId(otherGenerationChild.id)).toBeDefined();
        expect(await MemoryLinkDB.getByNodeIds([direct.id, child.id, grandchild.id])).toEqual([]);
        expect((await MemoryLinkDB.getByNodeIds([unrelated.id])).map(link => link.id).sort()).toEqual(['invalidate-edge-cross-branch', 'invalidate-edge-safe']);

        // Stale generic save snapshots cannot clear the invalidation marker.
        await MemoryNodeDB.save({ ...direct, supersededAt: undefined });
        await MemoryNodeDB.saveMany([{ ...child, supersededAt: undefined }]);
        expect((await MemoryNodeDB.getById(direct.id))?.supersededAt).toBe(at);
        expect((await MemoryNodeDB.getById(child.id))?.supersededAt).toBe(at);
    });

    it('rejects a guarded extraction mutation when the target story scope changes', async () => {
        const original = makeNode('scope-guarded-mutation', makeRef('branch-a', 501, 1));
        original.storyScope = { storyId: 'story-a', generationId: 'generation-a', branchId: 'branch-a', confidence: 'user_confirmed' };
        await MemoryNodeDB.save(original);
        const moved = {
            ...original,
            storyScope: { storyId: 'story-a', generationId: 'generation-a', branchId: 'branch-b', confidence: 'user_confirmed' as const },
        };
        await MemoryNodeDB.save(moved);

        const result = await MemoryNodeDB.commitGuarded([{
            snapshot: original,
            patch: { pinnedUntil: null },
            check: 'scope',
        }]);
        expect(result.written).toEqual([]);
        expect((await MemoryNodeDB.getById(original.id))?.storyScope?.branchId).toBe('branch-b');
    });

    it('rejects an in-flight digestion commit whose source was superseded after the snapshot', async () => {
        const sourceRef = makeRef('branch-a', 501, 1);
        const source = makeNode('inflight-digest-source', sourceRef);
        const derived = {
            ...makeNode('inflight-digest-derived', makeRef('branch-a', 502, 1)),
            sourceRefs: [],
            sourceId: source.id,
            origin: 'digestion' as const,
        };
        await MemoryNodeDB.save(source);
        await MemoryNodeDB.supersedeBySourceRefs([sourceRef]);

        const committed = await MemoryNodeDB.commitGuarded(
            [{ snapshot: source, patch: { digestedAt: 1_800_000_000_000 } }],
            [{ sourceIds: [source.id], node: derived }],
        );
        expect(committed.intactIds.size).toBe(0);
        expect(await MemoryNodeDB.getById(derived.id)).toBeUndefined();
        expect((await MemoryNodeDB.getById(source.id))?.supersededAt).toBeGreaterThan(0);

        await MemoryNodeDB.saveVectorizedMany([{
            node: source,
            vector: { memoryId: source.id, charId: source.charId, vector: [1, 0], dimensions: 2, model: 'test' },
        }]);
        expect(await MemoryVectorDB.getByMemoryId(source.id)).toBeUndefined();
    });

    it('keeps multiple roots from sibling branches on separate lineage paths', async () => {
        const rootA = makeNode('scope-root-a', makeRef('branch-a', 701, 1));
        const rootB = makeNode('scope-root-b', makeRef('branch-b', 702, 1));
        const wronglyCrossedChild = {
            ...makeNode('scope-child-crossed', makeRef('branch-b', 703, 1)),
            sourceId: rootA.id,
        };
        const validBranchChild = {
            ...makeNode('scope-child-valid', makeRef('branch-b', 704, 1)),
            sourceId: rootB.id,
        };
        await MemoryNodeDB.saveMany([rootA, rootB, wronglyCrossedChild, validBranchChild]);

        const descendants = await MemoryNodeDB.getDescendantsBySourceIds([rootA.id, rootB.id], 'dependency-index-character');
        expect(descendants.map(node => node.id)).toEqual(['scope-child-valid']);
    });

    it('does not supersede an explicitly scoped sibling-branch descendant', async () => {
        const sourceA = makeRef('branch-a', 801, 1);
        const sourceB = makeRef('branch-b', 802, 1);
        const root = makeNode('scope-invalidation-root-a', sourceA);
        const siblingScopedChild = {
            ...makeNode('scope-invalidation-child-b', sourceB),
            sourceId: root.id,
        };
        await MemoryNodeDB.saveMany([root, siblingScopedChild]);

        const invalidated = await MemoryNodeDB.supersedeBySourceRefs([sourceA]);
        expect(invalidated).toContain(root.id);
        expect(invalidated).not.toContain(siblingScopedChild.id);
        expect((await MemoryNodeDB.getById(root.id))?.supersededAt).toBeGreaterThan(0);
        expect((await MemoryNodeDB.getById(siblingScopedChild.id))?.supersededAt).toBeUndefined();
    });

    it('uses generation-aware direct lookup while conservatively including legacy refs without generation', async () => {
        const generationA = makeRef('branch-shared', 901, 1, { generationId: 'generation-a' });
        const generationB = makeRef('branch-shared', 901, 1, { generationId: 'generation-b' });
        const legacy = makeRef('branch-shared', 901, 1, { generationId: undefined });
        const nodeA = makeNode('generation-direct-a', generationA);
        const nodeB = makeNode('generation-direct-b', generationB);
        const legacyNode = makeNode('generation-direct-legacy', legacy);
        await MemoryNodeDB.saveMany([nodeA, nodeB, legacyNode]);

        const invalidated = await MemoryNodeDB.supersedeBySourceRefs([generationA]);
        expect(invalidated.sort()).toEqual([nodeA.id, legacyNode.id].sort());
        expect((await MemoryNodeDB.getById(nodeA.id))?.supersededAt).toBeGreaterThan(0);
        expect((await MemoryNodeDB.getById(legacyNode.id))?.supersededAt).toBeGreaterThan(0);
        expect((await MemoryNodeDB.getById(nodeB.id))?.supersededAt).toBeUndefined();
    });

    it('does not traverse a foreign-character root into the requested character', async () => {
        const foreignRoot = {
            ...makeNode('foreign-lineage-root', makeRef('branch-a', 1001, 1)),
            charId: 'foreign-character',
        };
        const localChild = {
            ...makeNode('local-child-of-foreign-root', makeRef('branch-a', 1002, 1)),
            sourceId: foreignRoot.id,
        };
        await MemoryNodeDB.saveMany([foreignRoot, localChild]);
        expect(await MemoryNodeDB.getDescendantsBySourceIds([foreignRoot.id], 'dependency-index-character'))
            .toEqual([]);
    });

    it('conservatively invalidates every generation when the source identity lacks generationId', async () => {
        const nodeA = makeNode('ambiguous-generation-a', makeRef('branch-shared', 951, 1, { generationId: 'generation-a' }));
        const nodeB = makeNode('ambiguous-generation-b', makeRef('branch-shared', 951, 1, { generationId: 'generation-b' }));
        const legacy = makeNode('ambiguous-generation-legacy', makeRef('branch-shared', 951, 1, { generationId: undefined }));
        await MemoryNodeDB.saveMany([nodeA, nodeB, legacy]);

        const invalidated = await MemoryNodeDB.supersedeBySourceRefs([
            makeRef('branch-shared', 951, 1, { generationId: undefined }),
        ]);
        expect(invalidated.sort()).toEqual([nodeA.id, nodeB.id, legacy.id].sort());
    });

    it('rejects a source-review decision if content or provenance changes after the review snapshot', async () => {
        const node = makeNode('source-review-cas', makeRef('main', 41, 1));
        await MemoryNodeDB.save(node);
        const snapshot = (await MemoryNodeDB.getById(node.id))!;

        await MemoryNodeDB.save({
            ...snapshot,
            sourceRefs: [makeRef('main', 41, 2)],
        });
        const stale = await MemoryNodeDB.commitGuarded([{
            snapshot,
            check: 'source_review',
            patch: {
                sourceReviewHistory: [{
                    at: 10,
                    decision: 'source_confirmed',
                    basis: 'explicit_node_pointer',
                    pairStatus: 'exact_pair_verified',
                    mirrorMessageId: 99,
                    centralMessageId: 41,
                    scopeStatus: 'unresolved',
                }],
            },
        }]);
        expect(stale.written).toHaveLength(0);
        expect((await MemoryNodeDB.getById(node.id))?.sourceReviewHistory).toBeUndefined();
    });

    it('commits a source-review decision only against the exact unchanged provenance snapshot', async () => {
        const node = makeNode('source-review-cas-valid', makeRef('main', 42, 3));
        await MemoryNodeDB.save(node);
        const snapshot = (await MemoryNodeDB.getById(node.id))!;
        const result = await MemoryNodeDB.commitGuarded([{
            snapshot,
            check: 'source_review',
            patch: {
                sourceReviewHistory: [{
                    at: 20,
                    decision: 'source_confirmed',
                    basis: 'mirror_pair',
                    pairStatus: 'exact_pair_verified',
                    mirrorMessageId: 100,
                    centralMessageId: 42,
                    scopeStatus: 'unresolved',
                }],
            },
        }]);
        expect(result.written).toHaveLength(1);
        expect((await MemoryNodeDB.getById(node.id))?.sourceReviewHistory).toHaveLength(1);
    });

});
