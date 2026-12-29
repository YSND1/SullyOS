import { describe, expect, it } from 'vitest';
import type { MemoryNode, MemorySourceRef } from './types';
import { inheritMemorySourceLineage, memorySourceDependencyKey, memorySourceDependencyLookupKeys, withMemorySourceDependencyKeys } from './sourceDependency';

const ref = (overrides: Partial<MemorySourceRef> = {}): MemorySourceRef => ({
    kind: 'story_theater',
    storyId: 'story-root',
    generationId: 'generation-a',
    branchId: 'branch-a',
    messageId: 42,
    originMessageId: 42,
    originConfidence: 'stable',
    sourceRevision: 1,
    recordedAt: 100,
    ...overrides,
});

describe('memory source dependency keys', () => {
    it('uses stable floor identity and deliberately ignores source revision', () => {
        expect(memorySourceDependencyKey(ref({ sourceRevision: 1 })))
            .toBe(memorySourceDependencyKey(ref({ sourceRevision: 9 })));
    });

    it('distinguishes story, branch and message identities without delimiter collisions', () => {
        const key = memorySourceDependencyKey(ref());
        expect(key).not.toBe(memorySourceDependencyKey(ref({ branchId: 'branch-b' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ storyId: 'story-other' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ generationId: 'generation-b' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ messageId: 43 })));
        expect(memorySourceDependencyKey(ref({ branchId: 'a:b', messageId: 4 })))
            .not.toBe(memorySourceDependencyKey(ref({ branchId: 'a', messageId: 4 })));
    });

    it('looks up legacy generation-less refs without crossing explicit generations', () => {
        const explicit = ref({ generationId: 'generation-a' });
        const legacy = ref({ generationId: undefined });
        expect(memorySourceDependencyLookupKeys(explicit)).toEqual([
            memorySourceDependencyKey(explicit),
            memorySourceDependencyKey(legacy),
        ]);
        expect(memorySourceDependencyLookupKeys(legacy)).toEqual([
            JSON.stringify(['story_theater', 'story-root', '*', 'branch-a', 42]),
            memorySourceDependencyKey(legacy),
        ]);
    });

    it('drops malformed references and deduplicates keys deterministically', () => {
        const node = withMemorySourceDependencyKeys({
            sourceRefs: [ref(), ref({ sourceRevision: 2 }), ref({ messageId: 0 }), null as unknown as MemorySourceRef],
            id: 'node-a',
        });
        expect(node.sourceDependencyKeys).toEqual([
            memorySourceDependencyKey(ref()),
            JSON.stringify(['story_theater', 'story-root', '*', 'branch-a', 42]),
        ].sort());
    });

    it('returns an empty key list for legacy nodes without source refs', () => {
        expect(withMemorySourceDependencyKeys({ id: 'legacy', sourceRefs: undefined }).sourceDependencyKeys).toEqual([]);
    });

    it('rejects derivation when the parent lineage spans generations or an unknown generation', () => {
        const generationA = ref({ generationId: 'generation-a', messageId: 81 });
        const generationB = ref({ generationId: 'generation-b', messageId: 82 });
        const childScope = {
            storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a',
            confidence: 'user_confirmed' as const,
        };
        expect(inheritMemorySourceLineage(
            { id: 'ambiguous-parent-child', sourceRefs: [], storyScope: childScope },
            { id: 'multi-generation-parent', sourceRefs: [generationA, generationB] },
        )).toBeNull();

        const legacyGeneration = ref({ generationId: undefined, messageId: 83 });
        expect(inheritMemorySourceLineage(
            { id: 'unknown-generation-child', sourceRefs: [], storyScope: childScope },
            { id: 'unknown-generation-parent', sourceRefs: [legacyGeneration] },
        )).toBeNull();
    });

    it('does not collapse source refs from different generations during derivation', () => {
        const generationA = ref({ generationId: 'generation-a', messageId: 77, sourceRevision: 3 });
        const generationB = ref({ generationId: 'generation-b', messageId: 77, sourceRevision: 3 });
        const derived = inheritMemorySourceLineage(
            { id: 'cross-generation-lineage', sourceRefs: [] },
            { id: 'multi-generation-parent', sourceRefs: [generationA, generationB] },
        );
        expect(derived?.sourceRefs).toHaveLength(2);
        expect(new Set(derived?.sourceRefs?.map(source => source.generationId))).toEqual(
            new Set(['generation-a', 'generation-b']),
        );
    });

    it('narrows derived cognition to the holder and preserves source authorization evidence', () => {
        const storyScope = {
            storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a',
            confidence: 'user_confirmed',
        } as NonNullable<MemoryNode['storyScope']>;
        const epistemic = {
            id: 'epistemic-parent',
            kind: 'narrative_memory',
            holderPersonId: 'person-a',
            scope: { storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a' },
            acquisition: 'seen',
            audience: 'recipients',
            recipientPersonIds: ['person-b'],
            source: {
                kind: 'story_message',
                sourceId: 'source-1',
                sourceBranchId: 'branch-a',
                sourceFloor: 1,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId: 'person-a',
                    audience: 'recipients',
                    recipientPersonIds: ['person-b'],
                    acquisition: 'seen',
                },
                generationRevisionId: 'revision-1',
                createdBy: 'assistant',
            },
            reviewStatus: 'source_verified',
            status: 'active',
            createdAt: 100,
            updatedAt: 100,
        } as NonNullable<MemoryNode['epistemic']>;
        const parent = { sourceRefs: [ref()], storyScope, epistemic };
        const child = inheritMemorySourceLineage({ id: 'derived-child', createdAt: 200, sourceRefs: [], storyScope }, parent);
        expect(child?.epistemic).toMatchObject({
            holderPersonId: 'person-a',
            audience: 'holder_only',
            recipientPersonIds: [],
            acquisition: 'inferred',
            reviewStatus: 'ai_inferred',
            source: { authorization: { holderPersonId: 'person-a', audience: 'recipients', recipientPersonIds: ['person-b'] } },
        });
        expect(child?.epistemic?.sources).toEqual(undefined);

        const mixedChild = inheritMemorySourceLineage({
            id: 'mixed-child', sourceRefs: [ref({ messageId: 99 })], storyScope,
        }, parent);
        expect(mixedChild).toBeNull();

        const pendingParent = { ...parent, epistemic: { ...epistemic, reviewStatus: 'pending_review' as const } };
        const pendingChild = inheritMemorySourceLineage({ id: 'pending-child', sourceRefs: [], storyScope }, pendingParent);
        expect(pendingChild?.epistemic).toBeUndefined();
    });

    it('does not propagate incomplete source authorization into derived cognition', () => {
        const storyScope = {
            storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a',
            confidence: 'user_confirmed',
        } as NonNullable<MemoryNode['storyScope']>;
        const validParent = {
            sourceRefs: [ref()],
            storyScope,
            epistemic: {
                id: 'epistemic-parent',
                kind: 'narrative_memory',
                holderPersonId: 'person-a',
                scope: { storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a' },
                acquisition: 'seen',
                audience: 'holder_only',
                recipientPersonIds: [],
                source: {
                    kind: 'story_message',
                    sourceId: 'source-1',
                    sourceBranchId: 'branch-a',
                    sourceFloor: 1,
                    sourceFloorBasis: 'branch_ordinal_v1',
                    authorization: {
                        holderPersonId: 'person-a',
                        audience: 'public_story',
                        recipientPersonIds: [],
                        acquisition: 'seen',
                    },
                    generationRevisionId: 'revision-1',
                    createdBy: 'assistant',
                },
                reviewStatus: 'source_verified',
                status: 'active',
                createdAt: 100,
                updatedAt: 100,
            } as NonNullable<MemoryNode['epistemic']>,
        };
        const malformedParent = {
            ...validParent,
            epistemic: {
                ...validParent.epistemic,
                source: { ...validParent.epistemic.source, authorization: undefined },
            } as unknown as NonNullable<MemoryNode['epistemic']>,
        };
        const child = inheritMemorySourceLineage({ id: 'derived-safe', createdAt: 200, sourceRefs: [], storyScope }, validParent);
        const malformedChild = inheritMemorySourceLineage({ id: 'derived-unsafe', createdAt: 200, sourceRefs: [], storyScope }, malformedParent);
        expect(child?.epistemic).toMatchObject({ audience: 'holder_only', reviewStatus: 'ai_inferred' });
        expect(malformedChild?.epistemic).toBeUndefined();
    });

    it('inherits Story/Generation/Branch provenance for digestion descendants and rejects conflicting scopes', () => {
        const parentScope = {
            storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a',
            confidence: 'user_confirmed',
        } as NonNullable<MemoryNode['storyScope']>;
        const parent: Pick<MemoryNode, 'sourceRefs' | 'storyScope'> = {
            storyScope: parentScope,
            sourceRefs: [ref()],
        };
        const child = inheritMemorySourceLineage({ sourceRefs: [], storyScope: undefined }, parent);
        expect(child?.storyScope).toEqual(parentScope);
        expect(child?.sourceRefs).toEqual([ref()]);

        const conflicting = inheritMemorySourceLineage({
            sourceRefs: [],
            storyScope: { ...parentScope, branchId: 'branch-b' },
        }, parent);
        expect(conflicting).toBeNull();
    });
});
