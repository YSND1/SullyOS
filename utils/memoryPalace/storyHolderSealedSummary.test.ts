import { describe, expect, it } from 'vitest';
import type { MemoryNode, MemoryStoryScope } from './types';
import type { StoryEpistemicRecord, StoryEpistemicRecallContext } from '../storyEpistemic';
import {
    buildStoryHolderSealedSummarySourceSnapshot,
    isStoryHolderSealedSummaryCurrent as isSummaryFresh,
    prepareStoryHolderSealedSummary,
} from './storyHolderSealedSummary';

const scope: MemoryStoryScope = {
    storyId: 'story-1',
    generationId: 'life-1',
    branchId: 'main',
    confidence: 'user_confirmed',
};

function sourceNode(overrides: Partial<MemoryNode> = {}): MemoryNode {
    const epistemic: StoryEpistemicRecord = {
        id: 'epistemic-1',
        kind: 'knowledge',
        holderPersonId: 'person-a',
        scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main' },
        acquisition: 'seen',
        audience: 'holder_only',
        recipientPersonIds: [],
        source: {
            kind: 'story_message',
            sourceId: 'message-1',
            sourceBranchId: 'main',
            sourceFloor: 1,
            sourceFloorBasis: 'branch_ordinal_v1',
            authorization: {
                holderPersonId: 'person-a',
                audience: 'holder_only',
                recipientPersonIds: [],
                acquisition: 'seen',
                snapshot: { snapshotId: 'message-1:authorization:1', revision: 1, capturedAt: 1, sourceRevisionId: 'message-1' },
            },
            generationRevisionId: 'generation-revision-1',
            createdBy: 'assistant',
            evidenceHash: 'source-window-1',
        },
        reviewStatus: 'source_verified',
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
    };
    return {
        id: 'memory-1',
        charId: 'character-a',
        content: '苏予亲眼看见谢寻将信件放回桌上。',
        room: 'living_room',
        tags: ['信件'],
        importance: 7,
        mood: 'calm',
        embedded: false,
        createdAt: 1,
        lastAccessedAt: 1,
        accessCount: 0,
        sourceRefs: [{
            kind: 'story_theater',
            storyId: 'story-1',
            generationId: 'life-1',
            branchId: 'main',
            messageId: 1,
            originMessageId: 1,
            originBranchId: 'main',
            sourceFloor: 1,
            sourceFloorBasis: 'branch_ordinal_v1',
            originConfidence: 'stable',
            sourceRevision: 1,
            recordedAt: 1,
        }],
        storyScope: scope,
        epistemic,
        origin: 'extraction',
        ...overrides,
    } as MemoryNode;
}

function recallContext(overrides: Partial<StoryEpistemicRecallContext['requester']> = {}): StoryEpistemicRecallContext {
    return {
        requester: {
            perspective: 'character',
            personId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main' },
            ...overrides,
        },
        identityLinks: [],
    };
}

function prepareFor(
    nodes: MemoryNode[],
    activeScope: MemoryStoryScope = scope,
    context = recallContext(),
    lineageNodes: MemoryNode[] = nodes,
) {
    const eventBox: EventBox = {
        id: 'box-1', charId: 'character-a', name: 'test', tags: [], summaryNodeId: null,
        liveMemoryIds: nodes.map(node => node.id), archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null, storyScope: activeScope,
    };
    const compositionSnapshot = buildEventBoxCompositionSnapshot(eventBox, lineageNodes);
    if (compositionSnapshot) {
        eventBox.compositionAudit = {
            version: 1,
            status: 'coherent',
            confidence: 1,
            clusters: [{ id: 'all', label: 'single event', rationale: 'test fixture', memberIds: [...compositionSnapshot.memberIds] }],
            memberIds: compositionSnapshot.memberIds,
            eventBoxSnapshot: compositionSnapshot.eventBoxSnapshot,
            sourceSnapshot: compositionSnapshot.sourceSnapshot,
            promptRevisionFingerprint: 'test-prompt',
            model: 'test-model',
            createdAt: 1,
            reviewStatus: 'user_confirmed',
            reviewedAt: 1,
        };
    }
    return prepareStoryHolderSealedSummary({
        holderCharacterId: 'character-a',
        holderPersonId: 'person-a',
        eventBox,
        scope: activeScope,
        sourceNodes: nodes,
        lineageNodes,
        recallContext: context,
        promptRevisionFingerprint: 'fnv1a32:prompt-v1',
        previousSummaryRevision: 3,
        capturedAt: 100,
    });
}

function prepare(nodes: MemoryNode[] = [sourceNode()], context = recallContext()) {
    return prepareFor(nodes, scope, context);
}

describe('holder-sealed summary source planning', () => {
    it('creates a holder-local plan only from fully authorized source nodes', () => {
        const result = prepare();
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.plan.holderCharacterId).toBe('character-a');
        expect(result.plan.holderPersonId).toBe('person-a');
        expect(result.plan.summaryRevision).toBe(4);
        expect(result.plan.sourceMemoryIds).toEqual(['memory-1']);
        expect(result.plan.sourceSnapshotFingerprint).toMatch(/^[0-9a-f]{8}$/);
    });

    it('rejects a requester whose stable person ID is not the summary holder', () => {
        expect(prepare([sourceNode()], recallContext({ personId: 'person-b' }))).toEqual({
            ok: false, reason: 'requester_mismatch',
        });
    });

    it('rejects a source from another character even when its story scope matches', () => {
        expect(prepare([sourceNode({ charId: 'character-b' })])).toEqual({
            ok: false, reason: 'holder_mismatch',
        });
    });

    it('rejects a source from another generation or branch', () => {
        expect(prepare([sourceNode({
            storyScope: { ...scope, generationId: 'life-2' },
        })])).toEqual({ ok: false, reason: 'scope_mismatch' });
    });

    it('rejects superseded sources', () => {
        expect(prepare([sourceNode({ supersededAt: 99 })])).toEqual({
            ok: false, reason: 'inactive_source',
        });
    });

    it('rejects sources without source references', () => {
        expect(prepare([sourceNode({ sourceRefs: [] })])).toEqual({
            ok: false, reason: 'missing_provenance',
        });
    });

    it('fails closed for a legacy source node without Epistemic metadata', () => {
        expect(prepare([sourceNode({ epistemic: undefined })])).toEqual({
            ok: false, reason: 'missing_provenance',
        });
    });

    it('rejects revoked epistemic evidence', () => {
        const node = sourceNode();
        node.epistemic = { ...node.epistemic!, status: 'revoked' };
        expect(prepare([node])).toEqual({ ok: false, reason: 'inactive_source' });
    });

    it('rejects duplicate source IDs rather than silently collapsing them', () => {
        expect(prepare([sourceNode(), sourceNode()])).toEqual({
            ok: false, reason: 'duplicate_source',
        });
    });

    it('produces the same snapshot independent of source input order', () => {
        const a = sourceNode();
        const b = sourceNode({ id: 'memory-2', content: '另一条已授权的原始记忆。' });
        const first = prepare([a, b]);
        const second = prepare([b, a]);
        expect(first.ok && second.ok ? first.plan.sourceSnapshot : null)
            .toBe(first.ok && second.ok ? second.plan.sourceSnapshot : undefined);
    });


    it('rejects a derived source with a missing parent', () => {
        expect(prepare([sourceNode({ derivedFromMemoryIds: ['missing-parent'] })])).toEqual({
            ok: false, reason: 'incomplete_lineage',
        });
    });

    it('rejects cyclic source ancestry', () => {
        const a = sourceNode({ id: 'memory-a', derivedFromMemoryIds: ['memory-b'] });
        const b = sourceNode({ id: 'memory-b', derivedFromMemoryIds: ['memory-a'] });
        expect(prepareFor([a], scope, recallContext(), [a, b])).toEqual({
            ok: false, reason: 'incomplete_lineage',
        });
    });

    it('rejects a cross-branch source whose floor has no branch ordinal basis', () => {
        const childScope = { ...scope, branchId: 'child' };
        const node = sourceNode({
            storyScope: childScope,
            sourceRefs: [{
                ...sourceNode().sourceRefs![0],
                branchId: 'child',
                originBranchId: 'parent',
                sourceFloor: 5,
                sourceFloorBasis: undefined,
            }],
            epistemic: {
                ...sourceNode().epistemic!,
                scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
                source: {
                    ...sourceNode().epistemic!.source,
                    sourceBranchId: 'parent',
                    sourceFloor: 5,
                    sourceFloorBasis: undefined,
                },
            },
        });
        const context = recallContext({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { parent: 4 },
        });
        expect(prepareFor([node], childScope, context)).toEqual({
            ok: false, reason: 'unauthorized_source',
        });
    });

    it('uses AND authorization: one unauthorized source rejects the whole plan', () => {
        const unauthorized = sourceNode({
            id: 'memory-2',
            epistemic: {
                ...sourceNode().epistemic!,
                source: {
                    ...sourceNode().epistemic!.source,
                    authorization: {
                        holderPersonId: 'person-a',
                        audience: 'narrator_only',
                        recipientPersonIds: [],
                        acquisition: 'seen',
                    },
                },
            },
        });
        expect(prepare([sourceNode(), unauthorized])).toEqual({
            ok: false, reason: 'unauthorized_source',
        });
    });

    it('rejects revision overflow instead of producing an unsafe revision number', () => {
        const result = prepareStoryHolderSealedSummary({
            holderCharacterId: 'character-a',
            holderPersonId: 'person-a',
            scope,
            sourceNodes: [sourceNode()],
            lineageNodes: [sourceNode()],
            recallContext: recallContext(),
            promptRevisionFingerprint: 'fnv1a32:prompt-v1',
            previousSummaryRevision: Number.MAX_SAFE_INTEGER,
            capturedAt: 100,
        });
        expect(result).toEqual({ ok: false, reason: 'invalid_request' });
    });

    it('detects source content changes using the exact snapshot, not the short fingerprint', () => {
        const first = prepare([sourceNode()]);
        const changed = prepare([sourceNode({ content: '来源正文已经被修订。' })]);
        expect(first.ok && changed.ok).toBe(true);
        if (!first.ok || !changed.ok) return;
        expect(first.plan.sourceSnapshotFingerprint).not.toBe(changed.plan.sourceSnapshotFingerprint);
        expect(isStoryHolderSealedSummarySnapshotCurrent(first.plan, changed.plan.sourceSnapshot)).toBe(false);
    });

    it('uses exact snapshot comparison; the short fingerprint is not the CAS token', () => {
        const result = prepare();
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(isStoryHolderSealedSummarySnapshotCurrent(result.plan, result.plan.sourceSnapshot)).toBe(true);
        expect(isStoryHolderSealedSummarySnapshotCurrent(result.plan, result.plan.sourceSnapshot + ' ')).toBe(false);
    });
    it('includes the complete transitive ancestor closure in the exact CAS snapshot', () => {
        const parent = sourceNode({ id: 'memory-parent', content: '祖先原文。' });
        const child = sourceNode({ id: 'memory-child', content: '派生摘要。', sourceId: 'memory-parent' });
        const result = prepareFor([child], scope, recallContext(), [child, parent]);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.plan.lineageMemoryIds).toEqual(['memory-child', 'memory-parent']);
        const changedParent = { ...parent, content: '祖先原文被修订。' };
        const changed = buildStoryHolderSealedSummarySourceSnapshot([child], [child, changedParent]);
        expect(changed).not.toBeNull();
        expect(isStoryHolderSealedSummarySnapshotCurrent(result.plan, changed!.snapshot)).toBe(false);
    });

    it('rejects null or duplicate runtime rows in the lineage snapshot', () => {
        const source = sourceNode();
        expect(buildStoryHolderSealedSummarySourceSnapshot([source], [source, null as unknown as MemoryNode])).toBeNull();
        expect(buildStoryHolderSealedSummarySourceSnapshot([source], [source, { ...source }])).toBeNull();
    });

    it('tracks organizer revision changes but ignores volatile access counters', () => {
        const source = sourceNode();
        const first = buildStoryHolderSealedSummarySourceSnapshot([source], [source]);
        const touched = buildStoryHolderSealedSummarySourceSnapshot([{
            ...source, lastAccessedAt: 999, accessCount: 100,
        }], [{ ...source, lastAccessedAt: 999, accessCount: 100 }]);
        const revised = buildStoryHolderSealedSummarySourceSnapshot([{
            ...source,
            organizerPromptRevision: {
                fingerprint: 'fnv1a32:12345678',
                algorithm: 'fnv1a32',
                capturedAt: 2,
                purpose: 'extraction',
            },
        }], [{
            ...source,
            organizerPromptRevision: {
                fingerprint: 'fnv1a32:12345678',
                algorithm: 'fnv1a32',
                capturedAt: 2,
                purpose: 'extraction',
            },
        }]);
        expect(first?.snapshot).toBe(touched?.snapshot);
        expect(first?.snapshot).not.toBe(revised?.snapshot);
    });

    it('rejects a legacy ancestor without a versioned authorization snapshot', () => {
        const parent = sourceNode({ id: 'memory-parent' });
        const legacyParent = {
            ...parent,
            epistemic: {
                ...parent.epistemic!,
                source: {
                    ...parent.epistemic!.source,
                    authorization: {
                        holderPersonId: 'person-a',
                        audience: 'holder_only',
                        recipientPersonIds: [],
                        acquisition: 'seen',
                    },
                },
            },
        };
        const child = sourceNode({ id: 'memory-child', sourceId: 'memory-parent' });
        const result = prepareFor([child], scope, recallContext(), [child, legacyParent]);
        expect(result).toEqual({ ok: false, reason: 'missing_provenance' });
    });

    it('fails the read-time gate when a source ancestor or EventBox membership changes', () => {
        const source = sourceNode({ id: 'memory-source' });
        const box = {
            id: 'box-1', charId: 'character-a', name: 'test', tags: [], summaryNodeId: null,
            liveMemoryIds: [source.id], archivedMemoryIds: [], compressionCount: 0,
            createdAt: 1, updatedAt: 1, lastCompressedAt: null, storyScope: activeScope,
        };
        const prepared = prepareFor([source], activeScope, recallContext(), [source]);
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;
        const plan = prepared.plan;
        const summary = {
            ...source,
            id: 'sealed-summary',
            eventBoxId: box.id,
            derivedFromMemoryIds: plan.sourceMemoryIds,
            storyHolderSealedSummary: {
                version: 1 as const,
                holderCharacterId: plan.holderCharacterId,
                holderPersonId: plan.holderPersonId,
                eventBoxId: plan.eventBoxId,
                eventBoxSnapshot: plan.eventBoxSnapshot,
                scope: plan.scope,
                sourceMemoryIds: plan.sourceMemoryIds,
                lineageMemoryIds: plan.lineageMemoryIds,
                sourceSnapshot: plan.sourceSnapshot,
                sourceSnapshotFingerprint: plan.sourceSnapshotFingerprint,
                promptRevisionFingerprint: plan.promptRevisionFingerprint,
                summaryRevision: plan.summaryRevision,
                createdAt: plan.capturedAt,
            },
        } as MemoryNode;
        expect(isSummaryFresh(summary, [source], box, recallContext())).toBe(true);
        expect(isSummaryFresh(summary, [{ ...source, content: 'edited' }], box, recallContext())).toBe(false);
        expect(isSummaryFresh(summary, [source], { ...box, name: 'renamed' }, recallContext())).toBe(false);
    });

});
