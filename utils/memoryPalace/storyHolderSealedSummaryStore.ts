import type { StoryEpistemicRecallContext } from '../storyEpistemic';
import {
    hasVersionedStoryEpistemicSourceAuthorization,
    isMemoryNodeSourceLineageEligibleForRecall,
    isStoryMemoryNodeEpistemicallyEligible,
} from '../storyEpistemic';
import { runMemoryTransaction, txRequest } from './db';
import { bm25Index } from './bm25Index';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { hasCompleteStoryEpistemicSourceLineage, withMemorySourceDependencyKeys } from './sourceDependency';
import type { EventBox, MemoryNode, StoryHolderSealedSummaryMetadata } from './types';
import {
    buildStoryHolderSealedSummaryEventBoxSnapshot,
    buildStoryHolderSealedSummarySourceSnapshot,
    type StoryHolderSealedSummaryPlan,
} from './storyHolderSealedSummary';

export type CommitStoryHolderSealedSummaryResult =
    | { committed: true; supersededIds: string[]; node: MemoryNode }
    | {
        committed: false;
        reason: 'invalid_input' | 'missing_source' | 'stale_snapshot'
            | 'unauthorized_source' | 'invalid_summary' | 'revision_conflict';
    };

function sameSummaryKey(
    node: MemoryNode,
    metadata: StoryHolderSealedSummaryMetadata,
): boolean {
    const current = node.storyHolderSealedSummary;
    return !!current
        && current.holderCharacterId === metadata.holderCharacterId
        && current.holderPersonId === metadata.holderPersonId
        && current.eventBoxId === metadata.eventBoxId
        && current.scope.storyId === metadata.scope.storyId
        && current.scope.generationId === metadata.scope.generationId
        && current.scope.branchId === metadata.scope.branchId;
}

/**
 * Commit a generated holder-only summary with exact transitive-lineage CAS.
 * All reads, current authorization checks, prior-revision supersession and the
 * new write happen in one IndexedDB transaction. No network/LLM work occurs here.
 */
export async function commitStoryHolderSealedSummary(input: {
    plan: StoryHolderSealedSummaryPlan;
    node: MemoryNode;
    recallContext: StoryEpistemicRecallContext;
}): Promise<CommitStoryHolderSealedSummaryResult> {
    const { plan, node, recallContext } = input || {};
    if (!plan || plan.version !== 1 || !node || !recallContext
        || recallContext.requester?.perspective !== 'character'
        || recallContext.requester.personId !== plan.holderPersonId
        || recallContext.requester.scope?.storyId !== plan.scope.storyId
        || recallContext.requester.scope?.generationId !== plan.scope.generationId
        || recallContext.requester.scope?.branchId !== plan.scope.branchId
        || !Array.isArray(plan.sourceMemoryIds) || !Array.isArray(plan.lineageMemoryIds)
        || !plan.sourceMemoryIds.length || !plan.lineageMemoryIds.length
        || !plan.eventBoxId || !plan.eventBoxSnapshot || !plan.sourceSnapshot || !plan.promptRevisionFingerprint
        || node.charId !== plan.holderCharacterId
        || node.storyScope?.storyId !== plan.scope.storyId
        || node.storyScope?.generationId !== plan.scope.generationId
        || node.storyScope?.branchId !== plan.scope.branchId
        || !node.storyHolderSealedSummary
        || !sameSummaryKey(node, {
            version: 1,
            holderCharacterId: plan.holderCharacterId,
            holderPersonId: plan.holderPersonId,
            eventBoxId: plan.eventBoxId,
            scope: plan.scope,
            sourceMemoryIds: plan.sourceMemoryIds,
            lineageMemoryIds: plan.lineageMemoryIds,
            sourceSnapshot: plan.sourceSnapshot,
            sourceSnapshotFingerprint: plan.sourceSnapshotFingerprint,
            promptRevisionFingerprint: plan.promptRevisionFingerprint,
            summaryRevision: plan.summaryRevision,
            createdAt: plan.capturedAt,
        })) {
        return { committed: false, reason: 'invalid_input' };
    }

    const metadata = node.storyHolderSealedSummary;
    if (metadata.summaryRevision !== plan.summaryRevision
        || metadata.sourceSnapshot !== plan.sourceSnapshot
        || metadata.sourceSnapshotFingerprint !== plan.sourceSnapshotFingerprint
        || metadata.promptRevisionFingerprint !== plan.promptRevisionFingerprint
        || metadata.createdAt !== plan.capturedAt
        || JSON.stringify(metadata.sourceMemoryIds) !== JSON.stringify(plan.sourceMemoryIds)
        || JSON.stringify(metadata.lineageMemoryIds) !== JSON.stringify(plan.lineageMemoryIds)
        || metadata.holderPersonId !== plan.holderPersonId
        || metadata.holderCharacterId !== plan.holderCharacterId
        || metadata.eventBoxId !== plan.eventBoxId
        || metadata.eventBoxSnapshot !== plan.eventBoxSnapshot
        || node.eventBoxId !== plan.eventBoxId
        || !node.epistemic || node.epistemic.holderPersonId !== plan.holderPersonId
        || node.epistemic.scope?.storyId !== plan.scope.storyId
        || node.epistemic.scope?.generationId !== plan.scope.generationId
        || node.epistemic.scope?.branchId !== plan.scope.branchId
        || !hasVersionedStoryEpistemicSourceAuthorization(node.epistemic)
        || node.epistemic.audience !== 'holder_only'
        || node.epistemic.status !== 'active'
        || (node.epistemic.reviewStatus !== 'ai_inferred' && node.epistemic.reviewStatus !== 'pending_review')
        || !Array.isArray(node.sourceRefs) || node.sourceRefs.length === 0
        || !hasCompleteStoryEpistemicSourceLineage(node)) {
        return { committed: false, reason: 'invalid_summary' };
    }

    const savedNode = withMemorySourceDependencyKeys({
        ...node,
        sourceId: null,
        derivedFromMemoryIds: [...plan.sourceMemoryIds],
        embedded: false,
        storyHolderSealedSummary: metadata,
    });
    const superseded: MemoryNode[] = [];

    try {
    await runMemoryTransaction(['memory_nodes', 'event_boxes'], async tx => {
        const store = tx.objectStore('memory_nodes');
        const boxStore = tx.objectStore('event_boxes');
        const currentBox = await txRequest<EventBox | undefined>(boxStore.get(plan.eventBoxId));
        if (!currentBox || currentBox.charId !== plan.holderCharacterId
            || buildStoryHolderSealedSummaryEventBoxSnapshot(currentBox) !== plan.eventBoxSnapshot) {
            throw new Error('SEALED_SUMMARY_STALE_EVENT_BOX');
        }
        const sourceRows = await Promise.all(plan.sourceMemoryIds.map(id =>
            txRequest<MemoryNode | undefined>(store.get(id)),
        ));
        const lineageRows = await Promise.all(plan.lineageMemoryIds.map(id =>
            txRequest<MemoryNode | undefined>(store.get(id)),
        ));
        if (sourceRows.some(row => !row) || lineageRows.some(row => !row)) {
            throw new Error('SEALED_SUMMARY_MISSING_SOURCE');
        }
        const sources = sourceRows as MemoryNode[];
        const lineage = lineageRows as MemoryNode[];
        const sourceById = new Map(sources.map(row => [row.id, row]));
        if (sourceById.size !== plan.sourceMemoryIds.length
            || sources.some(source => source.charId !== plan.holderCharacterId
                || (source.eventBoxId && source.eventBoxId !== plan.eventBoxId)
                || source.storyScope?.storyId !== plan.scope.storyId
                || source.storyScope?.generationId !== plan.scope.generationId
                || source.storyScope?.branchId !== plan.scope.branchId
                || source.supersededAt
                || !source.epistemic || source.epistemic.holderPersonId !== plan.holderPersonId
                || !hasVersionedStoryEpistemicSourceAuthorization(source.epistemic)
                || !isStoryMemoryNodeEpistemicallyEligible(source, recallContext)
                || !isMemoryNodeSourceLineageEligibleForRecall(source, lineage, recallContext))) {
            throw new Error('SEALED_SUMMARY_UNAUTHORIZED_SOURCE');
        }
        const current = buildStoryHolderSealedSummarySourceSnapshot(sources, lineage);
        if (!current || JSON.stringify(current.memoryIds) !== JSON.stringify(plan.lineageMemoryIds)
            || current.snapshot !== plan.sourceSnapshot) {
            throw new Error('SEALED_SUMMARY_STALE_SNAPSHOT');
        }

        const allForHolder = await txRequest<MemoryNode[]>(store.index('charId').getAll(plan.holderCharacterId));
        const activePrevious = allForHolder.filter(candidate =>
            candidate.id !== savedNode.id && sameSummaryKey(candidate, metadata) && !candidate.supersededAt,
        );
        const latestRevision = allForHolder.filter(candidate => sameSummaryKey(candidate, metadata)).reduce((max, candidate) =>
            Math.max(max, candidate.storyHolderSealedSummary?.summaryRevision || 0), 0);
        if (plan.summaryRevision !== latestRevision + 1) {
            throw new Error('SEALED_SUMMARY_REVISION_CONFLICT');
        }
        for (const previous of activePrevious) {
            const next = withMemorySourceDependencyKeys({
                ...previous,
                supersededAt: plan.capturedAt,
                epistemic: previous.epistemic
                    ? { ...previous.epistemic, status: 'superseded' as const, updatedAt: plan.capturedAt }
                    : previous.epistemic,
            });
            store.put(next);
            superseded.push(next);
        }
        store.put(savedNode);
    });
    } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'SEALED_SUMMARY_MISSING_SOURCE') return { committed: false, reason: 'missing_source' };
        if (message === 'SEALED_SUMMARY_UNAUTHORIZED_SOURCE') return { committed: false, reason: 'unauthorized_source' };
        if (message === 'SEALED_SUMMARY_STALE_SNAPSHOT' || message === 'SEALED_SUMMARY_STALE_EVENT_BOX') return { committed: false, reason: 'stale_snapshot' };
        if (message === 'SEALED_SUMMARY_REVISION_CONFLICT') return { committed: false, reason: 'revision_conflict' };
        throw error;
    }

    bm25Index.onNodesSaved([...superseded, savedNode]);
    notifyMemoryNodesChanged(savedNode.charId);
    return { committed: true, supersededIds: superseded.map(row => row.id), node: savedNode };
}
