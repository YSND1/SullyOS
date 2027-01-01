import type { MemoryNode } from './memoryPalace/types';
import { buildLegacyStoryScopeReviewFingerprint, hasExplicitLegacyStoryScopeMarker } from './memoryPalace/storyScope';

export { hasExplicitLegacyStoryScopeMarker };

/**
 * Holder-scoped narrative knowledge access.
 *
 * This module is deliberately pure: callers must run it before retrieval ranking
 * and before prompt assembly. Missing provenance or audience metadata fails closed.
 * Storage / UI adapters must not infer a holder from a cast roster or display name.
 */

export type StoryEpistemicKind =
    | 'fact'
    | 'observation'
    | 'awareness'
    | 'knowledge'
    | 'belief'
    | 'narrative_memory';

export type StoryEpistemicAcquisition =
    | 'participant'
    | 'seen'
    | 'heard'
    | 'overheard'
    | 'reported'
    | 'inferred';

export type StoryEpistemicAudience =
    | 'public_story'
    | 'holder_only'
    | 'recipients'
    | 'narrator_only'
    | 'unknown';

export type StoryEpistemicReviewStatus =
    | 'user_confirmed'
    | 'source_verified'
    | 'ai_inferred'
    | 'pending_review'
    | 'rejected';

export type StoryEpistemicStatus =
    | 'active'
    | 'forgotten'
    | 'revoked'
    | 'superseded';

export interface StoryEpistemicScope {
    storyId: string;
    generationId: string;
    branchId: string;
}

export interface StoryEpistemicAuthorizationSnapshot {
    snapshotId: string;
    revision: number;
    capturedAt: number;
    sourceRevisionId?: string;
    revokedAt?: number;
    revokedByPersonId?: string;
    revocationReason?: string;
}

export interface StoryEpistemicSourceAuthorization {
    holderPersonId: string;
    audience: StoryEpistemicAudience;
    recipientPersonIds: string[];
    acquisition: StoryEpistemicAcquisition;
    tellerPersonId?: string;
    /** Optional only for legacy rows; every new Story message adapter writes a snapshot. */
    snapshot?: StoryEpistemicAuthorizationSnapshot;
    /** Prior immutable authorization revisions, oldest first. */
    history?: StoryEpistemicAuthorizationSnapshot[];
}

export interface StoryEpistemicSource {
    /** Authorization snapshot for this source, not merely the aggregate record audience. */
    authorization: StoryEpistemicSourceAuthorization;
    kind: 'story_message' | 'story_canon' | 'user_assertion' | 'imported_record';
    sourceId: string;
    sourceBranchId: string;
    /** Original message floor in sourceBranchId; required when inherited through an ancestor branch. */
    sourceFloor?: number;
    /** Coordinate system for sourceFloor; legacy message-ID values are not comparable to fork cutoffs. */
    sourceFloorBasis?: 'branch_ordinal_v1';
    /** AI-derived records must bind to the immutable generation revision that produced them. */
    generationRevisionId?: string;
    createdBy: 'user' | 'assistant' | 'import';
    /** Optional stable fingerprint for evidence text / source content. */
    evidenceHash?: string;
}

export interface StoryEpistemicRecord {
    id: string;
    kind: StoryEpistemicKind;
    holderPersonId: string;
    scope: StoryEpistemicScope;
    acquisition: StoryEpistemicAcquisition;
    audience: StoryEpistemicAudience;
    recipientPersonIds: string[];
    /** A report must identify who disclosed the information. */
    tellerPersonId?: string;
    source: StoryEpistemicSource;
    /** Complete source evidence for summaries derived from more than one floor. */
    sources?: StoryEpistemicSource[];
    reviewStatus: StoryEpistemicReviewStatus;
    status: StoryEpistemicStatus;
    createdAt: number;
    updatedAt: number;
}

export interface StoryEpistemicIdentityLink {
    fromPersonId: string;
    toPersonId: string;
    type: 'same_person' | 'reincarnation_of' | 'parallel_version_of' | 'same_name_only';
    reviewStatus: StoryEpistemicReviewStatus;
}

export interface StoryEpistemicRequester {
    perspective: 'character' | 'narrator' | 'shared_scene';
    /** Stable StoryPersonRecord.id; names and CharacterProfile IDs are not substitutes. */
    personId?: string;
    scope: StoryEpistemicScope;
    /**
     * Per-ancestor maximum visible source floor, resolved along the branch lineage.
     * A bare ancestor branch ID is insufficient because it loses the fork cutoff.
     */
    ancestorCutoffs?: Record<string, number>;
    /** Explicitly shared sibling/other branches; this never grants private audiences. */
    sharedBranchIds?: string[];
    /** Per-shared-branch ancestor fork cutoffs, not the current branch's cutoffs. */
    sharedBranchAncestorCutoffs?: Record<string, Record<string, number>>;
}

export interface StoryEpistemicRecallContext {
    requester: StoryEpistemicRequester;
    identityLinks?: StoryEpistemicIdentityLink[];
}

export type StoryEpistemicDenialReason =
    | 'invalid_record'
    | 'missing_holder'
    | 'missing_scope'
    | 'missing_source'
    | 'missing_generation_revision'
    | 'unreviewed'
    | 'inactive'
    | 'scope_mismatch'
    | 'missing_requester'
    | 'branch_cutoff_missing'
    | 'branch_cutoff_exceeded'
    | 'cross_generation_unconfirmed'
    | 'audience_denied'
    | 'report_without_teller'
    | 'source_authorization_mismatch'
    | 'source_revoked';

export type StoryEpistemicAccess =
    | { allowed: true; reason: 'allowed' }
    | { allowed: false; reason: StoryEpistemicDenialReason };

const nonEmpty = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length > 0;

function isValidAuthorizationSnapshot(snapshot: StoryEpistemicAuthorizationSnapshot | undefined): boolean {
    if (snapshot === undefined) return true; // Preserve the legacy read path.
    if (!snapshot || !nonEmpty(snapshot.snapshotId)
        || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1
        || !Number.isFinite(snapshot.capturedAt) || snapshot.capturedAt < 0
        || (snapshot.sourceRevisionId !== undefined && !nonEmpty(snapshot.sourceRevisionId))) return false;
    const hasRevocation = snapshot.revokedAt !== undefined
        || snapshot.revokedByPersonId !== undefined
        || snapshot.revocationReason !== undefined;
    if (!hasRevocation) return true;
    return Number.isFinite(snapshot.revokedAt) && (snapshot.revokedAt as number) >= snapshot.capturedAt
        && nonEmpty(snapshot.revokedByPersonId) && nonEmpty(snapshot.revocationReason);
}

function isValidAuthorizationVersioning(authorization: StoryEpistemicSourceAuthorization): boolean {
    if (!isValidAuthorizationSnapshot(authorization.snapshot)) return false;
    if (authorization.history === undefined) return true;
    if (!Array.isArray(authorization.history) || authorization.snapshot === undefined) return false;
    if (authorization.history.length === 0) return true;
    let previousRevision: number | undefined;
    const seen = new Set<string>();
    for (const item of authorization.history) {
        if (!isValidAuthorizationSnapshot(item)
            || (previousRevision !== undefined && item.revision !== previousRevision + 1)
            || seen.has(item.snapshotId)) return false;
        previousRevision = item.revision;
        seen.add(item.snapshotId);
    }
    return previousRevision !== undefined
        && authorization.snapshot.revision === previousRevision + 1
        && !seen.has(authorization.snapshot.snapshotId);
}

/** Deterministic source-local authorization version; revocation creates a later snapshot. */
export function createStoryEpistemicAuthorizationSnapshot(
    sourceId: string,
    revision: number,
    capturedAt: number,
): StoryEpistemicAuthorizationSnapshot {
    if (!nonEmpty(sourceId) || !Number.isSafeInteger(revision) || revision < 1
        || !Number.isFinite(capturedAt) || capturedAt < 0) {
        throw new Error('Invalid Story Epistemic authorization snapshot input');
    }
    return {
        snapshotId: `${sourceId}:authorization:${revision}`,
        revision,
        capturedAt,
        sourceRevisionId: sourceId,
    };
}

/**
 * Return a new immutable source-local authorization revision that revokes access.
 * Callers must persist this new source snapshot and propagate invalidation separately.
 */
export function revokeStoryEpistemicSourceAuthorization(
    source: StoryEpistemicSource,
    revokedByPersonId: string,
    revocationReason: string,
    revokedAt: number,
): StoryEpistemicSource {
    const previous = source?.authorization?.snapshot;
    if (!source || !source.authorization || !previous
        || !isValidAuthorizationSnapshot(previous)
        || previous.revokedAt !== undefined
        || !nonEmpty(revokedByPersonId) || !nonEmpty(revocationReason)
        || !Number.isFinite(revokedAt) || revokedAt < previous.capturedAt
        || !Number.isSafeInteger(previous.revision + 1)) {
        throw new Error('Cannot revoke an invalid or already-revoked source authorization');
    }
    const revision = previous.revision + 1;
    return {
        ...source,
        authorization: {
            ...source.authorization,
            history: [...(source.authorization.history || []), previous],
            snapshot: {
                snapshotId: `${source.sourceId}:authorization:${revision}`,
                revision,
                capturedAt: revokedAt,
                sourceRevisionId: source.sourceId,
                revokedAt,
                revokedByPersonId,
                revocationReason,
            },
        },
    };
}

/** New derived workflows require every contributing source to carry a valid versioned decision. */
export function hasVersionedStoryEpistemicSourceAuthorization(record: StoryEpistemicRecord): boolean {
    if (!hasCompleteStoryEpistemicSourceAuthorization(record)) return false;
    const evidence = record.sources ? [record.source, ...record.sources] : [record.source];
    return evidence.every(source => source.authorization.snapshot !== undefined
        && isValidAuthorizationSnapshot(source.authorization.snapshot)
        && source.authorization.snapshot.revokedAt === undefined);
}

function matchesEpistemicRecordScope(scope: unknown, record: StoryEpistemicRecord): boolean {
    if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return false;
    const candidate = scope as Record<string, unknown>;
    return nonEmpty(candidate.storyId)
        && nonEmpty(candidate.generationId)
        && nonEmpty(candidate.branchId)
        && candidate.storyId === record.scope?.storyId
        && candidate.generationId === record.scope?.generationId
        && candidate.branchId === record.scope?.branchId;
}

function sourceRefsMatchEpistemicScope(
    sourceRefs: readonly unknown[],
    record: StoryEpistemicRecord,
): boolean {
    return sourceRefs.every(ref => {
        if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return false;
        const candidate = ref as Record<string, unknown>;
        return candidate.kind === 'story_theater'
            && candidate.storyId === record.scope?.storyId
            && candidate.generationId === record.scope?.generationId
            && candidate.branchId === record.scope?.branchId;
    });
}

const EPISTEMIC_KINDS: StoryEpistemicKind[] = ['fact', 'observation', 'awareness', 'knowledge', 'belief', 'narrative_memory'];
const ACQUISITIONS: StoryEpistemicAcquisition[] = ['participant', 'seen', 'heard', 'overheard', 'reported', 'inferred'];
const AUDIENCES: StoryEpistemicAudience[] = ['public_story', 'holder_only', 'recipients', 'narrator_only', 'unknown'];
const REVIEW_STATUSES: StoryEpistemicReviewStatus[] = ['user_confirmed', 'source_verified', 'ai_inferred', 'pending_review', 'rejected'];
const RECORD_STATUSES: StoryEpistemicStatus[] = ['active', 'forgotten', 'revoked', 'superseded'];

function isValidRequesterScope(value: StoryEpistemicScope | undefined): value is StoryEpistemicScope {
    return !!value && nonEmpty(value.storyId) && nonEmpty(value.generationId) && nonEmpty(value.branchId);
}

function hasConfirmedIdentityLink(
    requesterPersonId: string,
    holderOrRecipientId: string,
    identityLinks: StoryEpistemicIdentityLink[],
): boolean {
    return identityLinks.some(link =>
        link.reviewStatus === 'user_confirmed'
        && (link.type === 'same_person' || link.type === 'reincarnation_of')
        && (
            (link.fromPersonId === requesterPersonId && link.toPersonId === holderOrRecipientId)
            || (link.toPersonId === requesterPersonId && link.fromPersonId === holderOrRecipientId)
        )
    );
}

function requesterMatchesPerson(
    requesterPersonId: string,
    targetPersonId: string,
    identityLinks: StoryEpistemicIdentityLink[],
): boolean {
    return requesterPersonId === targetPersonId
        || hasConfirmedIdentityLink(requesterPersonId, targetPersonId, identityLinks);
}

/** Cross-generation access is never granted by source_verified, a shared Story ID or a matching name. */
export function canShareStoryEpistemicAcrossGenerations(
    requesterPersonId: string,
    holderPersonId: string,
    identityLinks: StoryEpistemicIdentityLink[],
): boolean {
    return hasConfirmedIdentityLink(requesterPersonId, holderPersonId, identityLinks);
}

export function storyEpistemicSourceAuthorizationCoversRecord(
    source: StoryEpistemicSource,
    record: StoryEpistemicRecord,
): boolean {
    const authorization = source?.authorization;
    if (!authorization || !Array.isArray(authorization.recipientPersonIds) || authorization.holderPersonId !== record.holderPersonId) return false;
    switch (record.audience) {
        case 'holder_only':
            return authorization.audience === 'public_story'
                || authorization.audience === 'holder_only'
                || authorization.audience === 'recipients';
        case 'recipients':
            return authorization.audience === 'public_story'
                || (authorization.audience === 'recipients'
                    && record.recipientPersonIds.every(id => authorization.recipientPersonIds.includes(id)));
        case 'public_story':
            return authorization.audience === 'public_story';
        case 'narrator_only':
            return authorization.audience === 'narrator_only' || authorization.audience === 'public_story';
        case 'unknown':
            return authorization.audience === 'unknown';
        default:
            return false;
    }
}

export function hasCompleteStoryEpistemicSourceAuthorization(record: StoryEpistemicRecord): boolean {
    if (!record || !nonEmpty(record.holderPersonId) || !AUDIENCES.includes(record.audience)
        || !Array.isArray(record.recipientPersonIds) || !record.source) return false;
    if (record.sources !== undefined && (!Array.isArray(record.sources) || record.sources.length === 0)) return false;
    const evidence = record.sources ? [record.source, ...record.sources] : [record.source];
    return evidence.every(source => {
        const authorization = source?.authorization;
        return !!authorization
            && nonEmpty(authorization.holderPersonId)
            && AUDIENCES.includes(authorization.audience)
            && ACQUISITIONS.includes(authorization.acquisition)
            && Array.isArray(authorization.recipientPersonIds)
            && authorization.recipientPersonIds.every(nonEmpty)
            && (authorization.tellerPersonId === undefined || nonEmpty(authorization.tellerPersonId))
            && (authorization.acquisition !== 'reported' || nonEmpty(authorization.tellerPersonId))
            && isValidAuthorizationVersioning(authorization)
            && (authorization.snapshot === undefined || authorization.snapshot.sourceRevisionId === source.sourceId)
            && storyEpistemicSourceAuthorizationCoversRecord(source, record);
    });
}

export function evaluateStoryEpistemicAccess(
    record: StoryEpistemicRecord,
    requester: StoryEpistemicRequester,
    identityLinks: StoryEpistemicIdentityLink[] = [],
): StoryEpistemicAccess {
    if (!record || typeof record !== 'object' || !nonEmpty(record.id)) {
        return { allowed: false, reason: 'invalid_record' };
    }
    // Persisted IndexedDB / imported records are runtime input, not trusted TypeScript values.
    // Validate every enum and collection before evaluating access so malformed metadata
    // cannot accidentally acquire a permissive default.
    if (!EPISTEMIC_KINDS.includes(record.kind)
        || !ACQUISITIONS.includes(record.acquisition)
        || !AUDIENCES.includes(record.audience)
        || !REVIEW_STATUSES.includes(record.reviewStatus)
        || !RECORD_STATUSES.includes(record.status)
        || !Array.isArray(record.recipientPersonIds)
        || record.recipientPersonIds.some(id => !nonEmpty(id))
        || (record.audience === 'recipients' && record.recipientPersonIds.length === 0)
        || !Number.isFinite(record.createdAt) || record.createdAt < 0
        || !Number.isFinite(record.updatedAt) || record.updatedAt < 0) {
        return { allowed: false, reason: 'invalid_record' };
    }
    if (!nonEmpty(record.holderPersonId)) {
        return { allowed: false, reason: 'missing_holder' };
    }
    if (!record.scope || !nonEmpty(record.scope.storyId)
        || !nonEmpty(record.scope.generationId) || !nonEmpty(record.scope.branchId)) {
        return { allowed: false, reason: 'missing_scope' };
    }
    const validSource = (source: StoryEpistemicSource): boolean => {
        const authorization = source?.authorization;
        return !!source
            && nonEmpty(source.sourceId)
            && nonEmpty(source.sourceBranchId)
            && ['story_message', 'story_canon', 'user_assertion', 'imported_record'].includes(source.kind)
            && ['user', 'assistant', 'import'].includes(source.createdBy)
            && (source.sourceFloor === undefined
                || (Number.isSafeInteger(source.sourceFloor) && source.sourceFloor >= 0))
            && (source.sourceFloorBasis === undefined || source.sourceFloorBasis === 'branch_ordinal_v1')
            && !!authorization
            && nonEmpty(authorization.holderPersonId)
            && AUDIENCES.includes(authorization.audience)
            && ACQUISITIONS.includes(authorization.acquisition)
            && Array.isArray(authorization.recipientPersonIds)
            && authorization.recipientPersonIds.every(nonEmpty)
            && (authorization.tellerPersonId === undefined || nonEmpty(authorization.tellerPersonId))
            && (authorization.acquisition !== 'reported' || nonEmpty(authorization.tellerPersonId))
            && isValidAuthorizationVersioning(authorization)
            && (authorization.snapshot === undefined || authorization.snapshot.sourceRevisionId === source.sourceId);
    };
    if (!validSource(record.source)
        || (record.sources !== undefined && (!Array.isArray(record.sources)
            || record.sources.length === 0 || record.sources.some(source => !validSource(source))))) {
        return { allowed: false, reason: 'missing_source' };
    }
    const sourceEvidence = record.sources ? [record.source, ...record.sources] : [record.source];
    if (sourceEvidence.some(source => source.authorization.snapshot?.revokedAt !== undefined)) {
        return { allowed: false, reason: 'source_revoked' };
    }
    if (sourceEvidence.some(source => !storyEpistemicSourceAuthorizationCoversRecord(source, record))) {
        return { allowed: false, reason: 'source_authorization_mismatch' };
    }
    if (sourceEvidence.some(source => source.createdBy === 'assistant' && !nonEmpty(source.generationRevisionId))) {
        return { allowed: false, reason: 'missing_generation_revision' };
    }
    if (record.reviewStatus !== 'user_confirmed' && record.reviewStatus !== 'source_verified') {
        return { allowed: false, reason: 'unreviewed' };
    }
    if (record.status !== 'active') {
        return { allowed: false, reason: 'inactive' };
    }
    if (!requester || !['character', 'narrator', 'shared_scene'].includes(requester.perspective)
        || !isValidRequesterScope(requester.scope)
        || requester.scope.storyId !== record.scope.storyId) {
        return { allowed: false, reason: 'scope_mismatch' };
    }
    if (requester.ancestorCutoffs && Object.values(requester.ancestorCutoffs).some(floor =>
        !Number.isSafeInteger(floor) || floor < 0
    )) {
        return { allowed: false, reason: 'branch_cutoff_missing' };
    }
    if (requester.sharedBranchIds !== undefined && (!Array.isArray(requester.sharedBranchIds)
        || requester.sharedBranchIds.some(id => !nonEmpty(id)))) {
        return { allowed: false, reason: 'branch_cutoff_missing' };
    }
    if (requester.sharedBranchAncestorCutoffs !== undefined) {
        const maps = requester.sharedBranchAncestorCutoffs;
        if (!maps || typeof maps !== 'object' || Array.isArray(maps)
            || Object.entries(maps).some(([branchId, cutoffs]) => !nonEmpty(branchId)
                || !cutoffs || typeof cutoffs !== 'object' || Array.isArray(cutoffs)
                || Object.values(cutoffs).some(floor => typeof floor !== 'number'
                    || !Number.isSafeInteger(floor) || floor < 0))) {
            return { allowed: false, reason: 'branch_cutoff_missing' };
        }
    }

    const sameGeneration = requester.scope.generationId === record.scope.generationId;
    if (!sameGeneration) {
        if (requester.perspective !== 'character' || !nonEmpty(requester.personId)
            || !canShareStoryEpistemicAcrossGenerations(requester.personId, record.holderPersonId, identityLinks)) {
            return { allowed: false, reason: 'cross_generation_unconfirmed' };
        }
    }
    // Generation identity never bypasses branch history. A confirmed reincarnation link
    // authorizes personal continuity, not facts created after this branch forked.
    const recordIsInherited = requester.scope.branchId !== record.scope.branchId;
    const sharedPublicBranches = record.audience === 'public_story'
        ? new Set(requester.sharedBranchIds || [])
        : new Set<string>();
    const sharedRecordBranchId = recordIsInherited && sharedPublicBranches.has(record.scope.branchId)
        ? record.scope.branchId : undefined;
    const sourceAncestorCutoffs = sharedRecordBranchId
        ? requester.sharedBranchAncestorCutoffs?.[sharedRecordBranchId]
        : requester.ancestorCutoffs;
    const hasRecordBranchCutoff = !recordIsInherited
        || Number.isFinite(requester.ancestorCutoffs?.[record.scope.branchId]);
    if (recordIsInherited && !hasRecordBranchCutoff
        && !sharedPublicBranches.has(record.scope.branchId)) {
        return { allowed: false, reason: 'branch_cutoff_missing' };
    }
    // Every source floor is checked independently. A summary cannot inherit the
    // maximum visibility of one source and thereby smuggle another source past its fork.
    for (const source of sourceEvidence) {
        if (requester.scope.branchId === source.sourceBranchId) continue;
        if (!Number.isSafeInteger(source.sourceFloor) || (source.sourceFloor as number) < 0) {
            return { allowed: false, reason: 'branch_cutoff_missing' };
        }
        // Cross-branch floors are coordinates, not plain integers. Validate the
        // coordinate basis even when an explicit shared-branch opt-in means no
        // ancestor cutoff exists; otherwise legacy message IDs could masquerade
        // as branch ordinals on the permissive shared-branch path.
        if (source.sourceFloorBasis !== 'branch_ordinal_v1') {
            return { allowed: false, reason: 'branch_cutoff_missing' };
        }
        const cutoff = sourceAncestorCutoffs?.[source.sourceBranchId];
        if (Number.isFinite(cutoff)) {
            if ((source.sourceFloor as number) > (cutoff as number)) {
                return { allowed: false, reason: 'branch_cutoff_exceeded' };
            }
        } else if (!sharedPublicBranches.has(source.sourceBranchId)) {
            return { allowed: false, reason: 'branch_cutoff_missing' };
        }
    }

    if (record.acquisition === 'reported' && !nonEmpty(record.tellerPersonId)) {
        return { allowed: false, reason: 'report_without_teller' };
    }

    if (requester.perspective === 'shared_scene') {
        return record.audience === 'public_story'
            ? { allowed: true, reason: 'allowed' }
            : { allowed: false, reason: 'audience_denied' };
    }
    if (requester.perspective === 'narrator') {
        return record.audience === 'public_story' || record.audience === 'narrator_only'
            ? { allowed: true, reason: 'allowed' }
            : { allowed: false, reason: 'audience_denied' };
    }
    if (!nonEmpty(requester.personId)) {
        return { allowed: false, reason: 'missing_requester' };
    }

    const isHolder = requesterMatchesPerson(requester.personId, record.holderPersonId, identityLinks);
    const isRecipient = Array.isArray(record.recipientPersonIds) && record.recipientPersonIds.some(id =>
        nonEmpty(id) && requesterMatchesPerson(requester.personId as string, id, identityLinks)
    );

    switch (record.audience) {
        case 'public_story':
            return { allowed: true, reason: 'allowed' };
        case 'holder_only':
            return isHolder ? { allowed: true, reason: 'allowed' } : { allowed: false, reason: 'audience_denied' };
        case 'recipients':
            return isHolder || isRecipient
                ? { allowed: true, reason: 'allowed' }
                : { allowed: false, reason: 'audience_denied' };
        case 'narrator_only':
        case 'unknown':
        default:
            return { allowed: false, reason: 'audience_denied' };
    }
}

/**
 * Apply this to the complete candidate set before BM25 / vector Top-K and reranking.
 * Never merge the result for several characters into one shared actor prompt.
 */
export function filterStoryEpistemicRecordsForRequester(
    records: StoryEpistemicRecord[],
    requester: StoryEpistemicRequester,
    identityLinks: StoryEpistemicIdentityLink[] = [],
): StoryEpistemicRecord[] {
    return records.filter(record => evaluateStoryEpistemicAccess(record, requester, identityLinks).allowed);
}


/**
 * Story-derived memories require both an explicit story scope and holder-level
 * Epistemic access. Ordinary memories remain available without either context.
 * Shared by retrieval, vector ranking and final prompt formatting.
 */
export type StoryMemoryLineageNode = Pick<
    MemoryNode,
    'id' | 'storyScope' | 'sourceRefs' | 'epistemic' | 'sourceId'
    | 'derivedFromMemoryIds' | 'isBoxSummary' | 'supersededAt'
> & { charId?: string; tags?: readonly string[] };

/**
 * Verify a derived memory against every known parent before it enters recall.
 * Missing parents, cycles, stale parents, and untraceable EventBox summaries fail closed.
 * Direct Story nodes are checked against the same holder/audience requester gate.
 */
function hasCompleteStoryRecallScope(context?: StoryEpistemicRecallContext): boolean {
    return Boolean(context && isValidRequesterScope(context.requester?.scope));
}

export function isMemoryNodeSourceLineageEligibleForRecall(
    node: StoryMemoryLineageNode | undefined,
    allNodes: readonly StoryMemoryLineageNode[],
    context?: StoryEpistemicRecallContext,
): boolean {
    if (!node || typeof node.id !== 'string' || !node.id || node.supersededAt) return false;
    const byId = new Map(allNodes.map(candidate => [candidate.id, candidate] as const));
    const visiting = new Set<string>();
    const memo = new Map<string, boolean>();

    const verify = (candidate: StoryMemoryLineageNode): boolean => {
        if (!candidate.id || candidate.supersededAt) return false;
        const cached = memo.get(candidate.id);
        if (cached !== undefined) return cached;
        if (visiting.has(candidate.id)) return false;
        visiting.add(candidate.id);

        const hasStoryProvenance = Boolean(candidate.storyScope)
            || (Array.isArray(candidate.sourceRefs) && candidate.sourceRefs.length > 0)
            || Boolean(candidate.epistemic)
            || hasExplicitLegacyStoryScopeMarker(candidate.tags);
        const parentIds = [...new Set([
            ...(candidate.derivedFromMemoryIds || []),
            ...(candidate.sourceId ? [candidate.sourceId] : []),
        ].filter(id => typeof id === 'string' && id.trim()))];

        // A Story request may admit an unscoped derived summary only when every
        // recorded parent is recursively verified. A summary with no source chain
        // is not presumed global merely because it predates provenance metadata.
        if (hasCompleteStoryRecallScope(context) && !hasStoryProvenance && parentIds.length === 0) {
            visiting.delete(candidate.id);
            memo.set(candidate.id, false);
            return false;
        }

        if (hasStoryProvenance && !isStoryMemoryNodeEpistemicallyEligible(candidate, context)) {
            visiting.delete(candidate.id);
            memo.set(candidate.id, false);
            return false;
        }
        // Ordinary pre-lineage EventBox summaries remain readable for backward
        // compatibility. Story-derived summaries, including central Story Theater
        // containers, must still prove an explicit source chain before recall.
        const isStoryContainer = candidate.charId?.startsWith('story-theater:') === true;
        if (candidate.isBoxSummary && parentIds.length === 0
            && (hasStoryProvenance || isStoryContainer)) {
            visiting.delete(candidate.id);
            memo.set(candidate.id, false);
            return false;
        }

        for (const parentId of parentIds) {
            const parent = byId.get(parentId);
            if (!parent || !verify(parent)) {
                visiting.delete(candidate.id);
                memo.set(candidate.id, false);
                return false;
            }
        }
        visiting.delete(candidate.id);
        memo.set(candidate.id, true);
        return true;
    };

    return verify(node);
}

export function isStoryMemoryNodeEpistemicallyEligible(
    node: {
        storyScope?: unknown;
        sourceRefs?: readonly unknown[];
        epistemic?: StoryEpistemicRecord;
        tags?: readonly string[];
        content?: string;
        legacyStoryScopeStatus?: 'confirmed_story' | 'confirmed_general';
        legacyStoryScopeReviewFingerprint?: string;
    } | undefined,
    context?: StoryEpistemicRecallContext,
): boolean {
    if (!node || typeof node !== 'object') return false;
    const hasConfirmedGeneralOverride = !node.storyScope && !node.epistemic
        && !(Array.isArray(node.sourceRefs) && node.sourceRefs.length > 0)
        && node.legacyStoryScopeStatus === 'confirmed_general'
        && node.legacyStoryScopeReviewFingerprint === buildLegacyStoryScopeReviewFingerprint(node);
    const hasStoryProvenance = Boolean(node.storyScope)
        || (Array.isArray(node.sourceRefs) && node.sourceRefs.length > 0)
        || Boolean(node.epistemic)
        || (!hasConfirmedGeneralOverride && hasExplicitLegacyStoryScopeMarker(node.tags, node.content));

    // A complete Story/generation/branch requester is a strict narrative recall:
    // without provenance, an old node cannot be presumed global. Story Theater's
    // character-memory write mode can also supply an incomplete holder context
    // (generationId is intentionally empty); that is not a scoped Story recall and
    // must retain ordinary long-term memories while still quarantining explicit
    // legacy Story markers below.
    if (!hasStoryProvenance) return !hasCompleteStoryRecallScope(context);

    // Legacy nodes with explicit story/worldline tags are known to be narrative
    // records, but do not have enough evidence to assign a safe generation/branch.
    // Quarantine them rather than treating missing provenance as ordinary memory.
    if (!context || !node.epistemic) return false;

    // The node-level isolation key and its holder-scoped record must describe the
    // same story/generation/branch. A valid Epistemic record cannot override a
    // conflicting or malformed outer scope.
    if (node.storyScope && !matchesEpistemicRecordScope(node.storyScope, node.epistemic)) return false;
    if (Array.isArray(node.sourceRefs) && node.sourceRefs.length > 0
        && !sourceRefsMatchEpistemicScope(node.sourceRefs, node.epistemic)) return false;

    return evaluateStoryEpistemicAccess(node.epistemic, context.requester, context.identityLinks || []).allowed;
}
