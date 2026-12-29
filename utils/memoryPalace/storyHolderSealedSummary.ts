import type { EventBox, MemoryNode, MemoryStoryScope } from './types';
import { hasCompleteStoryEpistemicSourceLineage } from './sourceDependency';
import { isEventBoxCompositionAuditCurrent } from './eventBoxComposition';
import {
    hasVersionedStoryEpistemicSourceAuthorization,
    isMemoryNodeSourceLineageEligibleForRecall,
    isStoryMemoryNodeEpistemicallyEligible,
    type StoryEpistemicRecallContext,
} from '../storyEpistemic';

export interface StoryHolderSealedSummaryPlan {
    version: 1;
    holderCharacterId: string;
    holderPersonId: string;
    eventBoxId: string;
    eventBoxSnapshot: string;
    scope: MemoryStoryScope;
    sourceMemoryIds: string[];
    /** Complete transitive parent closure, including sourceId and derivedFromMemoryIds. */
    lineageMemoryIds: string[];
    sourceSnapshot: string;
    sourceSnapshotFingerprint: string;
    promptRevisionFingerprint: string;
    summaryRevision: number;
    capturedAt: number;
}

export type StoryHolderSealedSummaryPlanResult =
    | { ok: true; plan: StoryHolderSealedSummaryPlan }
    | {
        ok: false;
        reason:
            | 'invalid_request'
            | 'requester_mismatch'
            | 'empty_sources'
            | 'duplicate_source'
            | 'holder_mismatch'
            | 'scope_mismatch'
            | 'inactive_source'
            | 'missing_provenance'
            | 'unauthorized_source'
            | 'incomplete_lineage';
    };

export interface PrepareStoryHolderSealedSummaryInput {
    holderCharacterId: string;
    holderPersonId: string;
    eventBox: EventBox;
    scope: MemoryStoryScope;
    sourceNodes: MemoryNode[];
    /** Full local node set used to verify derivedFromMemoryIds / sourceId ancestry. */
    lineageNodes: MemoryNode[];
    recallContext: StoryEpistemicRecallContext;
    promptRevisionFingerprint: string;
    previousSummaryRevision: number;
    capturedAt: number;
}

function nonEmpty(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function sameScope(a: MemoryStoryScope | undefined, b: MemoryStoryScope): boolean {
    return !!a && a.storyId === b.storyId
        && a.generationId === b.generationId
        && a.branchId === b.branchId
        && (a.confidence === 'user_confirmed' || a.confidence === 'source_verified');
}

function canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== 'object') return value;
    const input = value as Record<string, unknown>;
    return Object.keys(input).sort().reduce<Record<string, unknown>>((out, key) => {
        out[key] = canonicalize(input[key]);
        return out;
    }, {});
}

/**
 * Canonical security-relevant snapshot of selected nodes and their complete transitive
 * lineage. Volatile access counters are intentionally excluded; content, provenance,
 * authorization, scope, revision history and every parent edge are included.
 */
export function buildStoryHolderSealedSummarySourceSnapshot(
    sourceNodes: readonly MemoryNode[],
    lineageNodes: readonly MemoryNode[],
): { memoryIds: string[]; snapshot: string } | null {
    if (!Array.isArray(sourceNodes) || !Array.isArray(lineageNodes)) return null;
    const byId = new Map<string, MemoryNode>();
    for (const candidate of lineageNodes) {
        if (!candidate || typeof candidate !== 'object' || !nonEmpty(candidate.id) || byId.has(candidate.id)) return null;
        byId.set(candidate.id, candidate);
    }
    const closure = new Map<string, MemoryNode>();
    const pending = sourceNodes.map(node => node?.id);
    while (pending.length) {
        const id = pending.pop();
        if (!nonEmpty(id)) return null;
        if (closure.has(id)) continue;
        const node = byId.get(id);
        if (!node) return null;
        closure.set(id, node);
        const parents = [
            ...(Array.isArray(node.derivedFromMemoryIds) ? node.derivedFromMemoryIds : []),
            ...(nonEmpty(node.sourceId) ? [node.sourceId] : []),
        ];
        for (const parentId of parents) {
            if (!nonEmpty(parentId)) return null;
            pending.push(parentId);
        }
    }
    const rows = [...closure.values()].sort((a, b) => a.id.localeCompare(b.id)).map(node => ({
        id: node.id,
        charId: node.charId,
        content: node.content,
        room: node.room,
        tags: node.tags,
        entities: node.entities,
        importance: node.importance,
        mood: node.mood,
        valence: node.valence,
        arousal: node.arousal,
        createdAt: node.createdAt,
        relativeTimeAnchor: node.relativeTimeAnchor,
        origin: node.origin,
        organizerPromptRevision: node.organizerPromptRevision,
        sourceReviewHistory: node.sourceReviewHistory,
        sourceRefs: node.sourceRefs,
        storyScope: node.storyScope,
        epistemic: node.epistemic,
        sourceId: node.sourceId ?? null,
        eventBoxId: node.eventBoxId ?? null,
        isBoxSummary: node.isBoxSummary ?? false,
        storyHolderSealedSummary: node.storyHolderSealedSummary ?? null,
        derivedFromMemoryIds: node.derivedFromMemoryIds ?? [],
        revisionHistory: node.revisionHistory ?? [],
        supersededAt: node.supersededAt ?? null,
    }));
    return {
        memoryIds: [...closure.keys()].sort(),
        snapshot: JSON.stringify(canonicalize(rows)),
    };
}

/** Exact membership/scope snapshot used to prevent a box move or re-compression racing summary generation. */
export function buildStoryHolderSealedSummaryEventBoxSnapshot(box: EventBox): string | null {
    if (!box || !nonEmpty(box.id) || !nonEmpty(box.charId) || !nonEmpty(box.name)
        || !Array.isArray(box.tags)
        || !Array.isArray(box.liveMemoryIds) || !Array.isArray(box.archivedMemoryIds)) return null;
    const members = [...box.liveMemoryIds, ...box.archivedMemoryIds];
    if (members.some(id => !nonEmpty(id)) || new Set(members).size !== members.length) return null;
    return JSON.stringify(canonicalize({
        id: box.id,
        charId: box.charId,
        name: box.name,
        tags: box.tags,
        storyScope: box.storyScope ?? null,
        liveMemoryIds: box.liveMemoryIds,
        archivedMemoryIds: box.archivedMemoryIds,
    }));
}

/**
 * Read-time / review-time freshness gate. A sealed summary is usable only while
 * both its full transitive MemoryNode lineage and its EventBox membership are
 * byte-for-byte equivalent to the snapshots captured at generation time.
 */
export function isStoryHolderSealedSummaryCurrent(
    summaryNode: MemoryNode,
    allNodes: readonly MemoryNode[],
    currentBox: EventBox | undefined,
    recallContext: StoryEpistemicRecallContext | undefined,
): boolean {
    const metadata = summaryNode?.storyHolderSealedSummary;
    const compositionAudit = currentBox?.compositionAudit;
    const currentBoxSnapshot = currentBox ? buildStoryHolderSealedSummaryEventBoxSnapshot(currentBox) : null;
    if (!metadata || !currentBox || !currentBoxSnapshot || !metadata.eventBoxSnapshot
        || !Array.isArray(metadata.sourceMemoryIds) || !Array.isArray(metadata.lineageMemoryIds)
        || !compositionAudit || compositionAudit.status === 'mixed'
        || compositionAudit.reviewStatus !== 'user_confirmed'
        || !isEventBoxCompositionAuditCurrent(currentBox, allNodes)
        || !recallContext
        || recallContext.requester?.perspective !== 'character'
        || recallContext.requester.personId !== metadata.holderPersonId
        || recallContext.requester.scope?.storyId !== metadata.scope.storyId
        || recallContext.requester.scope?.generationId !== metadata.scope.generationId
        || recallContext.requester.scope?.branchId !== metadata.scope.branchId
        || summaryNode.supersededAt
        || summaryNode.charId !== metadata.holderCharacterId
        || summaryNode.eventBoxId !== metadata.eventBoxId
        || currentBox.id !== metadata.eventBoxId
        || currentBox.charId !== metadata.holderCharacterId
        || JSON.stringify([...currentBox.liveMemoryIds, ...currentBox.archivedMemoryIds].sort())
            !== JSON.stringify([...metadata.sourceMemoryIds].sort())
        || metadata.eventBoxSnapshot !== currentBoxSnapshot
        || !summaryNode.epistemic
        || !hasVersionedStoryEpistemicSourceAuthorization(summaryNode.epistemic)
        || !hasCompleteStoryEpistemicSourceLineage(summaryNode)
        || summaryNode.epistemic.holderPersonId !== metadata.holderPersonId
        || summaryNode.epistemic.audience !== 'holder_only'
        || summaryNode.epistemic.status !== 'active'
        || summaryNode.storyScope?.storyId !== metadata.scope.storyId
        || summaryNode.storyScope?.generationId !== metadata.scope.generationId
        || summaryNode.storyScope?.branchId !== metadata.scope.branchId
        || JSON.stringify([...(summaryNode.derivedFromMemoryIds || [])].sort())
            !== JSON.stringify([...metadata.sourceMemoryIds].sort())) return false;

    const byId = new Map(allNodes.map(node => [node.id, node]));
    const sources = metadata.sourceMemoryIds.map(id => byId.get(id));
    const lineage = metadata.lineageMemoryIds.map(id => byId.get(id));
    if (sources.some(node => !node) || lineage.some(node => !node)) return false;
    const sourceRows = sources as MemoryNode[];
    const lineageRows = lineage as MemoryNode[];
    if (lineageRows.some(source => source.charId !== metadata.holderCharacterId
        || source.supersededAt
        || !source.epistemic
        || !hasVersionedStoryEpistemicSourceAuthorization(source.epistemic)
        || !isStoryMemoryNodeEpistemicallyEligible(source, recallContext))
        || sourceRows.some(source => !isMemoryNodeSourceLineageEligibleForRecall(source, lineageRows, recallContext))) {
        return false;
    }
    const current = buildStoryHolderSealedSummarySourceSnapshot(sourceRows, lineageRows);
    return !!current
        && current.snapshot === metadata.sourceSnapshot
        && JSON.stringify(current.memoryIds) === JSON.stringify([...metadata.lineageMemoryIds].sort());
}

/** Non-cryptographic change detector only. Authorization is always checked from source records. */
function fnv1a32(value: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build a holder-local sealed-summary generation plan.
 *
 * This function performs no writes and does not authorize the resulting summary by itself.
 * Callers must persist the returned exact sourceSnapshot and re-check it in the same
 * IndexedDB transaction that commits the derived MemoryNode (compare-and-swap).
 */
export function prepareStoryHolderSealedSummary(
    input: PrepareStoryHolderSealedSummaryInput,
): StoryHolderSealedSummaryPlanResult {
    if (!input || !nonEmpty(input.holderCharacterId) || !nonEmpty(input.holderPersonId)
        || !input.eventBox || input.eventBox.charId !== input.holderCharacterId
        || !input.scope || !nonEmpty(input.scope.storyId)
        || (input.eventBox.storyScope && !sameScope(input.eventBox.storyScope, input.scope))
        || !nonEmpty(input.scope.generationId) || !nonEmpty(input.scope.branchId)
        || !['user_confirmed', 'source_verified'].includes(input.scope.confidence)
        || !Array.isArray(input.sourceNodes) || !Array.isArray(input.lineageNodes)
        || !nonEmpty(input.promptRevisionFingerprint)
        || !Number.isSafeInteger(input.previousSummaryRevision) || input.previousSummaryRevision < 0
        || !Number.isSafeInteger(input.previousSummaryRevision + 1)
        || !Number.isFinite(input.capturedAt) || input.capturedAt < 0) {
        return { ok: false, reason: 'invalid_request' };
    }

    const requester = input.recallContext?.requester;
    if (!requester || requester.perspective !== 'character'
        || requester.personId !== input.holderPersonId
        || !requester.scope || requester.scope.storyId !== input.scope.storyId
        || requester.scope.generationId !== input.scope.generationId
        || requester.scope.branchId !== input.scope.branchId) {
        return { ok: false, reason: 'requester_mismatch' };
    }
    if (input.sourceNodes.length === 0) return { ok: false, reason: 'empty_sources' };
    const eventBoxSnapshot = buildStoryHolderSealedSummaryEventBoxSnapshot(input.eventBox);
    if (!eventBoxSnapshot) return { ok: false, reason: 'invalid_request' };
    const eventBoxMemberIds = [...input.eventBox.liveMemoryIds, ...input.eventBox.archivedMemoryIds].slice().sort();
    if (JSON.stringify(eventBoxMemberIds) !== JSON.stringify(input.sourceNodes.map(node => node.id).slice().sort())) {
        return { ok: false, reason: 'scope_mismatch' };
    }
    if (input.sourceNodes.some(node => !node || typeof node !== 'object')) {
        return { ok: false, reason: 'invalid_request' };
    }

    const ids = input.sourceNodes.map(node => node?.id);
    if (ids.some(id => !nonEmpty(id)) || new Set(ids).size !== ids.length) {
        return { ok: false, reason: 'duplicate_source' };
    }

    for (const node of input.sourceNodes) {
        if (node.charId !== input.holderCharacterId
            || node.epistemic?.holderPersonId !== input.holderPersonId) {
            return { ok: false, reason: 'holder_mismatch' };
        }
        if (!sameScope(node.storyScope, input.scope)) {
            return { ok: false, reason: 'scope_mismatch' };
        }
        // IndexedDB and imported records are runtime input; do not dereference
        // optional legacy metadata before validating its presence and shape.
        if (!node.epistemic || typeof node.epistemic !== 'object') {
            return { ok: false, reason: 'missing_provenance' };
        }
        if (node.supersededAt || node.epistemic.status !== 'active') {
            return { ok: false, reason: 'inactive_source' };
        }
        if (!Array.isArray(node.sourceRefs) || node.sourceRefs.length === 0
            || !hasVersionedStoryEpistemicSourceAuthorization(node.epistemic)) {
            return { ok: false, reason: 'missing_provenance' };
        }
        if (!isStoryMemoryNodeEpistemicallyEligible(node, input.recallContext)) {
            return { ok: false, reason: 'unauthorized_source' };
        }
        if (!isMemoryNodeSourceLineageEligibleForRecall(node, input.lineageNodes, input.recallContext)) {
            return { ok: false, reason: 'incomplete_lineage' };
        }
    }

    const sourceMemoryIds = [...ids].sort();
    const lineageSnapshot = buildStoryHolderSealedSummarySourceSnapshot(input.sourceNodes, input.lineageNodes);
    if (!lineageSnapshot) return { ok: false, reason: 'incomplete_lineage' };
    const lineageById = new Map(input.lineageNodes.map(node => [node.id, node]));
    for (const lineageId of lineageSnapshot.memoryIds) {
        const ancestor = lineageById.get(lineageId);
        if (!ancestor || ancestor.charId !== input.holderCharacterId
            || !ancestor.epistemic || !hasVersionedStoryEpistemicSourceAuthorization(ancestor.epistemic)) {
            return { ok: false, reason: 'missing_provenance' };
        }
        if (ancestor.supersededAt || ancestor.epistemic.status !== 'active') {
            return { ok: false, reason: 'inactive_source' };
        }
        if (!isStoryMemoryNodeEpistemicallyEligible(ancestor, input.recallContext)) {
            return { ok: false, reason: 'unauthorized_source' };
        }
    }
    const compositionAudit = input.eventBox.compositionAudit;
    if (!compositionAudit || compositionAudit.status === 'mixed'
        || compositionAudit.reviewStatus !== 'user_confirmed'
        || !isEventBoxCompositionAuditCurrent(input.eventBox, input.lineageNodes)) {
        return { ok: false, reason: 'composition_unreviewed' };
    }
    const sourceSnapshot = lineageSnapshot.snapshot;

    return {
        ok: true,
        plan: {
            version: 1,
            holderCharacterId: input.holderCharacterId,
            holderPersonId: input.holderPersonId,
            eventBoxId: input.eventBox.id,
            eventBoxSnapshot,
            scope: { ...input.scope },
            sourceMemoryIds,
            lineageMemoryIds: lineageSnapshot.memoryIds,
            sourceSnapshot,
            sourceSnapshotFingerprint: fnv1a32(sourceSnapshot),
            promptRevisionFingerprint: input.promptRevisionFingerprint,
            summaryRevision: input.previousSummaryRevision + 1,
            capturedAt: input.capturedAt,
        },
    };
}

/** Exact compare token; never use the short FNV fingerprint as an authorization proof. */
export function isStoryHolderSealedSummaryPlanSnapshotCurrent(
    plan: StoryHolderSealedSummaryPlan,
    currentSourceSnapshot: string,
): boolean {
    return !!plan && plan.version === 1
        && typeof currentSourceSnapshot === 'string'
        && plan.sourceSnapshot === currentSourceSnapshot;
}
