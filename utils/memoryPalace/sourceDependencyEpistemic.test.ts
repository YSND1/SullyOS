import { describe, expect, it } from 'vitest';
import type { MemoryNode } from './types';
import { inheritMemorySourceLineage } from './sourceDependency';

const storyScope = { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a', confidence: 'user_confirmed' as const };
const source = {
    kind: 'story_message' as const,
    sourceId: 'story-theater:branch-a:10:r2',
    sourceBranchId: 'branch-a',
    sourceFloor: 10,
    createdBy: 'assistant' as const,
    generationRevisionId: 'story-theater:branch-a:10:r2',
};
const epistemic = {
    id: 'epistemic-parent',
    kind: 'narrative_memory' as const,
    holderPersonId: 'person-a',
    scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a' },
    acquisition: 'seen' as const,
    audience: 'public_story' as const,
    recipientPersonIds: ['person-b'],
    source,
    sources: [source],
    reviewStatus: 'user_confirmed' as const,
    status: 'active' as const,
    createdAt: 10,
    updatedAt: 10,
};

describe('derived MemoryNode Epistemic lineage', () => {
    it('narrows derived interpretations to the holder while preserving all source evidence', () => {
        const parent = {
            id: 'parent',
            createdAt: 10,
            storyScope,
            sourceRefs: [{ kind: 'story_theater', storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a', messageId: 10, sourceRevision: 2 }],
            epistemic,
        } as MemoryNode;
        const child = {
            id: 'derived-1',
            createdAt: 20,
            storyScope,
            sourceRefs: [],
        } as MemoryNode;
        const result = inheritMemorySourceLineage(child, parent);
        expect(result?.epistemic).toMatchObject({
            id: 'derived:derived-1',
            kind: 'belief',
            holderPersonId: 'person-a',
            acquisition: 'inferred',
            audience: 'holder_only',
            recipientPersonIds: [],
            reviewStatus: 'ai_inferred',
            status: 'active',
            sources: [source],
        });
        expect(result?.epistemic?.tellerPersonId).toBeUndefined();
        expect(result?.sourceRefs).toHaveLength(1);
    });

    it('does not inherit narrator-only, unknown, pending, or revoked authorization', () => {
        const parent = { id: 'parent', storyScope, sourceRefs: [], epistemic } as MemoryNode;
        const narratorOnly = inheritMemorySourceLineage(
            { id: 'derived-2', storyScope, sourceRefs: [] } as MemoryNode,
            { ...parent, epistemic: { ...epistemic, audience: 'narrator_only' } } as MemoryNode,
        );
        const unknown = inheritMemorySourceLineage(
            { id: 'derived-3', storyScope, sourceRefs: [] } as MemoryNode,
            { ...parent, epistemic: { ...epistemic, audience: 'unknown' } } as MemoryNode,
        );
        const revoked = inheritMemorySourceLineage(
            { id: 'derived-4', storyScope, sourceRefs: [] } as MemoryNode,
            { ...parent, epistemic: { ...epistemic, status: 'revoked' } } as MemoryNode,
        );
        expect(narratorOnly?.epistemic).toBeUndefined();
        expect(unknown?.epistemic).toBeUndefined();
        expect(revoked?.epistemic).toBeUndefined();
    });

    it('refuses to merge a child that already has an independent Epistemic record', () => {
        const parent = { id: 'parent', storyScope, sourceRefs: [], epistemic } as MemoryNode;
        const child = { id: 'child', storyScope, sourceRefs: [], epistemic } as MemoryNode;
        expect(inheritMemorySourceLineage(child, parent)).toBeNull();
    });
});
