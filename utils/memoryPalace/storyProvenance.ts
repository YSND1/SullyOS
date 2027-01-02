import type { Message, StoryTheaterEntry } from '../../types';
import type { MemoryNode, MemorySourceRef, MemoryStoryScope } from './types';
import { buildStorySourceBatchId, getStoryFloorOrigin } from './storyLineage';
import { buildLegacyStoryScopeReviewFingerprint } from './storyScope';
export { buildLegacyStoryScopeReviewFingerprint } from './storyScope';

/**
 * Read-only evidence for restoring legacy character-chat mirrors to their
 * authoritative central Story Theater message. This intentionally does not
 * manufacture storyId / generationId / branchId or a MemorySourceRef.
 */
export interface LegacyStoryMirrorPairEvidence {
    mirrorMessageId: number;
    centralMessageId: number;
    theaterId: string;
    mirrorRecordedAt: number;
    centralRecordedAt: number;
    timestampsMatch: boolean;
    /** Numeric character/story clock from an explicitly versioned mirror, if available. */
    storyTimestamp?: number;
    scopeResolution: 'unresolved';
    revisionStatus: 'unversioned' | 'versioned';
    centralRevision?: number;
    originMessageId?: number;
    originBranchId?: string;
    sourceFloor?: number;
    originConfidence?: 'stable' | 'legacy_fallback';
}

export interface LegacyStoryCentralMessageEvidence {
    centralMessageId: number;
    theaterId: string;
    recordedAt: number;
    storyTimestamp?: number;
    revisionStatus: 'unversioned' | 'versioned';
    centralRevision?: number;
    originMessageId?: number;
    originBranchId?: string;
    sourceFloor?: number;
    originConfidence?: 'stable' | 'legacy_fallback';
}

export interface LegacyStoryMirrorPairRejection {
    mirrorMessageId: number;
    centralMessageId?: number;
    reason:
        | 'invalid_central_reference'
        | 'missing_central_message'
        | 'ambiguous_central_message'
        | 'central_message_not_story_theater'
        | 'missing_theater_id'
        | 'theater_mismatch'
        | 'invalid_recorded_at'
        | 'duplicate_mirror_reference';
}

export interface LegacyStoryMirrorPairAudit {
    matchedPairs: LegacyStoryMirrorPairEvidence[];
    rejectedMirrors: LegacyStoryMirrorPairRejection[];
    centralMessages: LegacyStoryCentralMessageEvidence[];
    unpairedCentralMessageIds: number[];
}

/**
 * Pair old mirror records to central Story Theater rows using only the explicit
 * theaterCentralId pointer and matching theaterId. Timestamp equality is reported
 * as corroborating evidence, not used to infer or replace message identity.
 *
 * A successful pair proves message provenance only. Scope and revision remain
 * independent: legacy rows without user-confirmed Story identity must stay
 * unclassified, even when the pointer is exact.
 */
export function auditLegacyStoryMirrorPairs(messages: Message[]): LegacyStoryMirrorPairAudit {
    const allById = new Map<number, Message[]>();
    const mirrors: Message[] = [];
    const centralRows: Message[] = [];

    for (const message of messages) {
        if (!Number.isSafeInteger(message.id) || message.id <= 0) continue;
        const bucket = allById.get(message.id) || [];
        bucket.push(message);
        allById.set(message.id, bucket);

        if (message.groupId) continue;
        if (message.metadata?.source === 'story_theater_memory') mirrors.push(message);
        if (message.metadata?.source === 'story_theater') centralRows.push(message);
    }

    const mirrorReferenceCounts = new Map<number, number>();
    for (const mirror of mirrors) {
        const centralId = mirror.metadata?.theaterCentralId;
        if (Number.isSafeInteger(centralId) && centralId > 0) {
            mirrorReferenceCounts.set(centralId, (mirrorReferenceCounts.get(centralId) || 0) + 1);
        }
    }

    const matchedPairs: LegacyStoryMirrorPairEvidence[] = [];
    const rejectedMirrors: LegacyStoryMirrorPairRejection[] = [];
    const successfullyPairedCentralIds = new Set<number>();

    for (const mirror of mirrors) {
        const centralId = mirror.metadata?.theaterCentralId;
        if (!Number.isSafeInteger(centralId) || centralId <= 0) {
            rejectedMirrors.push({ mirrorMessageId: mirror.id, reason: 'invalid_central_reference' });
            continue;
        }

        if ((mirrorReferenceCounts.get(centralId) || 0) > 1) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'duplicate_mirror_reference',
            });
            continue;
        }

        const candidates = allById.get(centralId) || [];
        if (candidates.length === 0) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'missing_central_message',
            });
            continue;
        }
        if (candidates.length !== 1) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'ambiguous_central_message',
            });
            continue;
        }

        const central = candidates[0];
        if (central.groupId || central.metadata?.source !== 'story_theater') {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'central_message_not_story_theater',
            });
            continue;
        }

        const mirrorTheaterId = mirror.metadata?.theaterId;
        const centralTheaterId = central.metadata?.theaterId;
        if (typeof mirrorTheaterId !== 'string' || !mirrorTheaterId
            || typeof centralTheaterId !== 'string' || !centralTheaterId) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'missing_theater_id',
            });
            continue;
        }
        if (mirrorTheaterId !== centralTheaterId) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'theater_mismatch',
            });
            continue;
        }
        if (!Number.isFinite(mirror.timestamp) || !Number.isFinite(central.timestamp)) {
            rejectedMirrors.push({
                mirrorMessageId: mirror.id,
                centralMessageId: centralId,
                reason: 'invalid_recorded_at',
            });
            continue;
        }

        const centralRevision = central.metadata?.theaterRevision;
        const hasVersionedRevision = Number.isSafeInteger(centralRevision) && centralRevision > 0;
        matchedPairs.push({
            mirrorMessageId: mirror.id,
            centralMessageId: central.id,
            theaterId: centralTheaterId,
            mirrorRecordedAt: mirror.timestamp,
            centralRecordedAt: central.timestamp,
            timestampsMatch: mirror.timestamp === central.timestamp,
            ...(mirror.metadata?.theaterTimestampVersion === 1
                && Number.isSafeInteger(mirror.metadata?.theaterTimelineTimestamp)
                ? { storyTimestamp: Number(mirror.metadata.theaterTimelineTimestamp) } : {}),
            scopeResolution: 'unresolved',
            revisionStatus: hasVersionedRevision ? 'versioned' : 'unversioned',
            ...(hasVersionedRevision ? { centralRevision: Number(centralRevision) } : {}),
            ...(Number.isSafeInteger(central.metadata?.theaterOriginMessageId) && Number(central.metadata.theaterOriginMessageId) > 0
                ? { originMessageId: Number(central.metadata.theaterOriginMessageId) } : {}),
            ...(typeof central.metadata?.theaterOriginBranchId === 'string' && central.metadata.theaterOriginBranchId.trim()
                ? { originBranchId: central.metadata.theaterOriginBranchId } : {}),
            ...(Number.isSafeInteger(central.metadata?.theaterOriginFloor) && Number(central.metadata.theaterOriginFloor) > 0
                ? { sourceFloor: Number(central.metadata.theaterOriginFloor) } : {}),
            ...(central.metadata?.theaterOriginConfidence === 'stable' || central.metadata?.theaterOriginConfidence === 'legacy_fallback'
                ? { originConfidence: central.metadata.theaterOriginConfidence } : {}),
        });
        successfullyPairedCentralIds.add(central.id);
    }

    const centralMessages: LegacyStoryCentralMessageEvidence[] = centralRows.flatMap(message => {
        if ((allById.get(message.id) || []).length !== 1) return [];
        const theaterId = message.metadata?.theaterId;
        if (typeof theaterId !== 'string' || !theaterId.trim() || !Number.isFinite(message.timestamp)) return [];
        const revision = message.metadata?.theaterRevision;
        const versioned = Number.isSafeInteger(revision) && Number(revision) > 0;
        return [{
            centralMessageId: message.id,
            theaterId,
            recordedAt: message.timestamp,
            ...(message.metadata?.theaterTimestampVersion === 1
                && Number.isSafeInteger(message.metadata?.theaterTimelineTimestamp)
                ? { storyTimestamp: Number(message.metadata.theaterTimelineTimestamp) } : {}),
            revisionStatus: versioned ? 'versioned' as const : 'unversioned' as const,
            ...(versioned ? { centralRevision: Number(revision) } : {}),
            ...(Number.isSafeInteger(message.metadata?.theaterOriginMessageId) && Number(message.metadata.theaterOriginMessageId) > 0
                ? { originMessageId: Number(message.metadata.theaterOriginMessageId) } : {}),
            ...(typeof message.metadata?.theaterOriginBranchId === 'string' && message.metadata.theaterOriginBranchId.trim()
                ? { originBranchId: message.metadata.theaterOriginBranchId } : {}),
            ...(Number.isSafeInteger(message.metadata?.theaterOriginFloor) && Number(message.metadata.theaterOriginFloor) > 0
                ? { sourceFloor: Number(message.metadata.theaterOriginFloor) } : {}),
            ...(message.metadata?.theaterOriginConfidence === 'stable' || message.metadata?.theaterOriginConfidence === 'legacy_fallback'
                ? { originConfidence: message.metadata.theaterOriginConfidence } : {}),
        }];
    }).sort((a, b) => a.centralMessageId - b.centralMessageId);

    return {
        matchedPairs: matchedPairs.sort((a, b) => a.mirrorMessageId - b.mirrorMessageId),
        rejectedMirrors: rejectedMirrors.sort((a, b) => a.mirrorMessageId - b.mirrorMessageId),
        centralMessages,
        // Not mirrored does not mean lost: some theaters intentionally do not write
        // character-memory mirrors, so callers must review this list rather than restore it.
        unpairedCentralMessageIds: centralRows
            .filter(message => !successfullyPairedCentralIds.has(message.id))
            .map(message => message.id)
            .sort((a, b) => a - b),
    };
}

const LEGACY_STORY_TAG_MARKERS = new Set([
    '剧情', '剧情记忆', '剧情模式', 'story', 'storytheater', 'story_theater', 'story-theater',
    'if', 'if线', 'if世界线', '主线', '支线', '世界线', '梦境线', '梦线',
    '第一世', '第二世', '第三世', '世次', '大兰朝',
]);

/**
 * Identify only high-confidence legacy Story Theater markers. Ambiguous tags are
 * deliberately not guessed; users can explicitly classify a detected record as
 * general or story-bound in the Memory Organizer.
 */

export function isLegacyStoryScopeUnverified(
    node: Pick<MemoryNode, 'content' | 'tags' | 'storyScope' | 'sourceRefs' | 'epistemic'
        | 'legacyStoryScopeStatus' | 'legacyStoryScopeReviewFingerprint'>,
): boolean {
    if (node.storyScope || node.epistemic) return false;
    if (node.legacyStoryScopeStatus === 'confirmed_general') {
        return node.legacyStoryScopeReviewFingerprint !== buildLegacyStoryScopeReviewFingerprint(node);
    }
    if (node.legacyStoryScopeStatus === 'confirmed_story') return true;
    const tags = (node.tags || []).map(tag => String(tag || '').normalize('NFKC').trim().toLocaleLowerCase());
    const markedTag = tags.some(tag => LEGACY_STORY_TAG_MARKERS.has(tag)
        || /^if(?:线|世界线|[-_])/i.test(tag));
    const content = String(node.content || '').normalize('NFKC').trimStart().toLocaleLowerCase();
    return markedTag
        || content.startsWith('【剧情《')
        || content.startsWith('【剧情事件盒')
        || content.startsWith('【storytheater')
        || content.startsWith('【story theater');
}

/** Include transitive sourceId / multi-source descendants of an unverified legacy Story root. */
export function getLegacyStoryScopeQuarantinedMemoryIds(
    nodes: readonly MemoryNode[],
): Set<string> {
    const blocked = new Set(nodes.filter(isLegacyStoryScopeUnverified).map(node => node.id));
    let changed = true;
    while (changed) {
        changed = false;
        for (const node of nodes) {
            if (blocked.has(node.id)) continue;
            const parents = [
                ...(node.sourceId ? [node.sourceId] : []),
                ...(node.derivedFromMemoryIds || []),
            ];
            if (parents.some(id => blocked.has(id))) {
                blocked.add(node.id);
                changed = true;
            }
        }
    }
    return blocked;
}

/**
 * A node still needs legacy-source review if it has no source refs, no
 * independently confirmed story scope, or any ref lacks stable floor/revision
 * coordinates. Merely having a non-empty sourceRefs array is not proof.
 */
export function needsLegacyMemorySourceReview(
    node: Pick<MemoryNode, 'sourceRefs' | 'storyScope'>,
): boolean {
    const scope = node.storyScope;
    const refs = node.sourceRefs || [];
    if (!scope || !['user_confirmed', 'source_verified'].includes(scope.confidence) || refs.length === 0) return true;
    return refs.some(ref => ref.kind !== 'story_theater'
        || ref.storyId !== scope.storyId
        || ref.generationId !== scope.generationId
        || ref.branchId !== scope.branchId
        || ref.originConfidence !== 'stable'
        || ref.sourceFloorBasis !== 'branch_ordinal_v1'
        || !Number.isSafeInteger(ref.sourceFloor) || Number(ref.sourceFloor) <= 0
        || !Number.isSafeInteger(ref.sourceRevision) || Number(ref.sourceRevision) <= 0
        || !Number.isSafeInteger(ref.originMessageId) || Number(ref.originMessageId) <= 0
        || !ref.originBranchId?.trim());
}

export type LegacyMemorySourceCandidateBasis =
    | 'explicit_node_pointer'
    | 'exact_content_match'
    | 'fuzzy_similarity'
    | 'timestamp_proximity'
    | 'manual_candidate';

export interface LegacyMemorySourceCandidate {
    memoryNodeId: string;
    mirrorMessageId?: number;
    centralMessageId?: number;
    basis: LegacyMemorySourceCandidateBasis;
    score?: number;
}

/**
 * Build ranked, review-only candidates from an old MemoryNode and original
 * character mirror rows. Text similarity and timestamp proximity are ranking
 * hints only; callers must still obtain exact central-pair evidence and a user
 * decision before linking a node.
 */
/**
 * Bind a legacy source candidate to the MemoryNode revision that produced it.
 * Deliberately excludes sourceReviewHistory so the fingerprint remains stable
 * when the review decision itself is appended to that history.
 */
export function buildLegacyMemorySourceCandidateFingerprint(node: MemoryNode): string {
    return JSON.stringify({
        id: node.id,
        charId: node.charId,
        content: node.content || '',
        tags: [...(node.tags || [])].map(tag => String(tag || '').normalize('NFKC').trim()).sort(),
        createdAt: node.createdAt,
        relativeTimeAnchor: node.relativeTimeAnchor ?? null,
        legacySourceMessageIds: [...(node.legacyCsy?.sourceMessageIds || [])],
        storyScope: node.storyScope ?? null,
        sourceRefs: node.sourceRefs ?? [],
        revisionHistory: node.revisionHistory ?? [],
        epistemic: node.epistemic ?? null,
        sourceId: node.sourceId ?? null,
        derivedFromMemoryIds: node.derivedFromMemoryIds ?? [],
        legacyStoryScopeStatus: node.legacyStoryScopeStatus ?? null,
        legacyStoryScopeReviewFingerprint: node.legacyStoryScopeReviewFingerprint ?? null,
    });
}

export function buildLegacyMemorySourceCandidates(
    node: MemoryNode,
    mirrorMessages: Message[],
    directMessagePointers: Message[] = [],
    limit = 8,
): LegacyMemorySourceCandidate[] {
    const normalize = (value: string) => value.normalize('NFKC')
        .toLocaleLowerCase('zh-CN')
        .replace(/[\s\p{P}\p{S}]+/gu, '');
    const grams = (value: string) => {
        const chars = [...value];
        if (chars.length < 2) return new Set(chars);
        const out = new Set<string>();
        for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1]);
        return out;
    };
    const similarity = (left: string, right: string) => {
        const a = grams(left), b = grams(right);
        if (!a.size || !b.size) return 0;
        let intersection = 0;
        for (const item of a) if (b.has(item)) intersection++;
        return intersection / (a.size + b.size - intersection);
    };
    const pointerIds = new Set<number>([
        ...(Number.isSafeInteger(node.relativeTimeAnchor?.messageId) ? [Number(node.relativeTimeAnchor?.messageId)] : []),
        ...(node.legacyCsy?.sourceMessageIds || []).filter(id => Number.isSafeInteger(id) && id > 0),
    ]);
    const nodeText = normalize(node.content || '');
    const candidates = new Map<string, LegacyMemorySourceCandidate>();

    for (const message of directMessagePointers) {
        if (message.groupId || message.metadata?.source !== 'story_theater'
            || !Number.isSafeInteger(message.id) || message.id <= 0) continue;
        candidates.set(`central:${message.id}`, {
            memoryNodeId: node.id,
            centralMessageId: message.id,
            basis: 'explicit_node_pointer',
            score: 100,
        });
    }

    const timeLimit = 14 * 24 * 60 * 60 * 1000;
    for (const message of mirrorMessages) {
        if (message.groupId || message.role !== 'assistant'
            || message.metadata?.source !== 'story_theater_memory'
            || !Number.isSafeInteger(message.id) || message.id <= 0
            || !Number.isFinite(message.timestamp)) continue;
        const centralId = message.metadata?.theaterCentralId;
        if (!Number.isSafeInteger(centralId) || Number(centralId) <= 0) continue;

        const isExplicitPointer = pointerIds.has(message.id) || pointerIds.has(Number(centralId));
        const mirrorText = normalize(message.content || '');
        const textScore = nodeText && mirrorText
            ? (nodeText === mirrorText ? 1 : similarity(nodeText, mirrorText))
            : 0;
        const distance = Math.abs(message.timestamp - node.createdAt);
        const timeScore = Number.isFinite(distance)
            ? Math.max(0, 1 - distance / timeLimit) : 0;
        if (!isExplicitPointer && textScore < 0.12 && timeScore <= 0) continue;

        const basis: LegacyMemorySourceCandidateBasis = isExplicitPointer
            ? 'explicit_node_pointer'
            : textScore === 1 ? 'exact_content_match'
                : textScore >= 0.12 ? 'fuzzy_similarity' : 'timestamp_proximity';
        const score = isExplicitPointer ? 100
            : Math.round(Math.min(99, textScore * 75 + timeScore * 25));
        const key = `mirror:${message.id}`;
        const existing = candidates.get(key);
        if (!existing || score > (existing.score || 0)) {
            candidates.set(key, {
                memoryNodeId: node.id,
                mirrorMessageId: message.id,
                basis,
                score,
            });
        }
    }

    return [...candidates.values()]
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .slice(0, Math.max(1, Math.min(20, limit)));
}

export type LegacyMemorySourcePairStatus = 'exact_pair_verified' | 'central_message_verified' | 'pair_unverified';
export type LegacyMemoryNodeLinkStatus = 'pending_review' | 'user_confirmed' | 'rejected';
export type LegacyMemoryStoryScopeStatus = 'unresolved' | 'user_confirmed';

export interface LegacyMemorySourceReviewItem {
    memoryNodeId: string;
    mirrorMessageId?: number;
    centralMessageId?: number;
    basis: LegacyMemorySourceCandidateBasis;
    score?: number;
    pairStatus: LegacyMemorySourcePairStatus;
    pairEvidence?: LegacyStoryMirrorPairEvidence;
    centralMessageEvidence?: LegacyStoryCentralMessageEvidence;
    pairRejectionReason?: LegacyStoryMirrorPairRejection['reason'];
    nodeLinkStatus: LegacyMemoryNodeLinkStatus;
    storyScopeStatus: LegacyMemoryStoryScopeStatus;
    /** Similarity, timestamps and exact message-pair evidence never auto-link a MemoryNode. */
    autoPromotion: 'forbidden';
    decision?: 'confirm_source' | 'reject_source' | 'defer';
    reviewedBy?: 'user';
    reviewedAt?: number;
    scope?: MemoryStoryScope;
}

export interface LegacyMemorySourceResolutionEvidence {
    originBranchId: string;
    originMessageId: number;
    sourceFloor: number;
    sourceFloorBasis: 'branch_ordinal_v1';
    sourceRevision: number;
    recordedAt: number;
}

/**
 * Keep old-node-to-message candidates in a review queue. An exact mirror↔central
 * pair proves only that those two message rows belong together; it does not prove
 * that the candidate MemoryNode came from them.
 */
export function buildLegacyMemorySourceReviewQueue(
    candidates: readonly LegacyMemorySourceCandidate[],
    pairAudit: LegacyStoryMirrorPairAudit,
): LegacyMemorySourceReviewItem[] {
    const pairs = new Map(pairAudit.matchedPairs.map(pair => [pair.mirrorMessageId, pair]));
    const centralMessages = new Map((pairAudit.centralMessages || []).map(message => [message.centralMessageId, message]));
    const rejections = new Map(pairAudit.rejectedMirrors.map(item => [item.mirrorMessageId, item]));
    const seen = new Set<string>();

    return candidates
        .filter(candidate => {
            const mirrorSpecified = candidate.mirrorMessageId !== undefined;
            const centralSpecified = candidate.centralMessageId !== undefined;
            const validMirror = Number.isSafeInteger(candidate.mirrorMessageId) && Number(candidate.mirrorMessageId) > 0;
            const validCentral = Number.isSafeInteger(candidate.centralMessageId) && Number(candidate.centralMessageId) > 0;
            return typeof candidate.memoryNodeId === 'string' && candidate.memoryNodeId.trim()
                && mirrorSpecified !== centralSpecified
                && (!mirrorSpecified || validMirror)
                && (!centralSpecified || validCentral);
        })
        .filter(candidate => candidate.score === undefined
            || (Number.isFinite(candidate.score) && candidate.score >= 0 && candidate.score <= 100))
        .filter(candidate => {
            const key = JSON.stringify([
                candidate.memoryNodeId,
                candidate.mirrorMessageId ?? null,
                candidate.centralMessageId ?? null,
            ]);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .map((candidate): LegacyMemorySourceReviewItem => {
            const pairEvidence = candidate.mirrorMessageId
                ? pairs.get(candidate.mirrorMessageId) : undefined;
            const centralMessageEvidence = candidate.centralMessageId
                ? centralMessages.get(candidate.centralMessageId) : undefined;
            const rejection = candidate.mirrorMessageId
                ? rejections.get(candidate.mirrorMessageId) : undefined;
            return {
                memoryNodeId: candidate.memoryNodeId,
                ...(candidate.mirrorMessageId ? { mirrorMessageId: candidate.mirrorMessageId } : {}),
                ...(candidate.centralMessageId ? { centralMessageId: candidate.centralMessageId } : {}),
                basis: candidate.basis,
                ...(candidate.score !== undefined ? { score: candidate.score } : {}),
                pairStatus: pairEvidence ? 'exact_pair_verified'
                    : centralMessageEvidence ? 'central_message_verified' : 'pair_unverified',
                ...(pairEvidence ? { pairEvidence } : {}),
                ...(centralMessageEvidence ? { centralMessageEvidence } : {}),
                ...(rejection ? { pairRejectionReason: rejection.reason } : {}),
                nodeLinkStatus: 'pending_review',
                storyScopeStatus: 'unresolved',
                autoPromotion: 'forbidden',
            };
        });
}

function getVerifiedLegacyCandidateMessageEvidence(item: LegacyMemorySourceReviewItem): {
    centralMessageId: number;
    theaterId: string;
    recordedAt: number;
    storyTimestamp?: number;
    revisionStatus: 'unversioned' | 'versioned';
    centralRevision?: number;
    originMessageId?: number;
    originBranchId?: string;
    sourceFloor?: number;
    originConfidence?: 'stable' | 'legacy_fallback';
} | undefined {
    if (item.pairStatus === 'exact_pair_verified' && item.pairEvidence) {
        return {
            centralMessageId: item.pairEvidence.centralMessageId,
            theaterId: item.pairEvidence.theaterId,
            recordedAt: item.pairEvidence.centralRecordedAt,
            ...(item.pairEvidence.storyTimestamp !== undefined
                ? { storyTimestamp: item.pairEvidence.storyTimestamp } : {}),
            revisionStatus: item.pairEvidence.revisionStatus,
            ...(item.pairEvidence.centralRevision ? { centralRevision: item.pairEvidence.centralRevision } : {}),
            ...(item.pairEvidence.originMessageId ? { originMessageId: item.pairEvidence.originMessageId } : {}),
            ...(item.pairEvidence.originBranchId ? { originBranchId: item.pairEvidence.originBranchId } : {}),
            ...(item.pairEvidence.sourceFloor ? { sourceFloor: item.pairEvidence.sourceFloor } : {}),
            ...(item.pairEvidence.originConfidence ? { originConfidence: item.pairEvidence.originConfidence } : {}),
        };
    }
    if (item.pairStatus === 'central_message_verified' && item.centralMessageEvidence) {
        return {
            centralMessageId: item.centralMessageEvidence.centralMessageId,
            theaterId: item.centralMessageEvidence.theaterId,
            recordedAt: item.centralMessageEvidence.recordedAt,
            ...(item.centralMessageEvidence.storyTimestamp !== undefined
                ? { storyTimestamp: item.centralMessageEvidence.storyTimestamp } : {}),
            revisionStatus: item.centralMessageEvidence.revisionStatus,
            ...(item.centralMessageEvidence.centralRevision
                ? { centralRevision: item.centralMessageEvidence.centralRevision } : {}),
            ...(item.centralMessageEvidence.originMessageId ? { originMessageId: item.centralMessageEvidence.originMessageId } : {}),
            ...(item.centralMessageEvidence.originBranchId ? { originBranchId: item.centralMessageEvidence.originBranchId } : {}),
            ...(item.centralMessageEvidence.sourceFloor ? { sourceFloor: item.centralMessageEvidence.sourceFloor } : {}),
            ...(item.centralMessageEvidence.originConfidence ? { originConfidence: item.centralMessageEvidence.originConfidence } : {}),
        };
    }
    return undefined;
}

/**
 * A legacy node may accumulate more than one reviewed source floor, but every
 * attached ref must belong to the exact same user-confirmed Story/Generation/Branch.
 * Unknown-generation refs cannot be silently upgraded into a confirmed generation.
 */
export function canAppendLegacySourceRefToScope(
    node: Pick<MemoryNode, 'sourceRefs' | 'storyScope'>,
    scope: MemoryStoryScope,
): boolean {
    if (!scope?.storyId?.trim() || !scope.generationId?.trim() || !scope.branchId?.trim()) return false;
    const sameScope = (value: MemoryStoryScope) =>
        value.storyId === scope.storyId
        && value.generationId === scope.generationId
        && value.branchId === scope.branchId;
    if (node.storyScope && !sameScope(node.storyScope)) return false;
    return (node.sourceRefs || []).every(ref =>
        ref.kind === 'story_theater'
        && ref.storyId === scope.storyId
        && ref.generationId === scope.generationId
        && ref.branchId === scope.branchId,
    );
}

/**
 * Apply an explicit human decision to the candidate link. Confirming a node link
 * never confirms its Story / Generation / Branch: that is a separate user decision.
 */
export function resolveLegacyMemorySourceReview(
    item: LegacyMemorySourceReviewItem,
    decision: 'confirm_source' | 'reject_source' | 'defer',
    reviewedBy: 'user',
    reviewedAt: number,
    scope?: MemoryStoryScope,
): LegacyMemorySourceReviewItem {
    if (!Number.isFinite(reviewedAt) || reviewedAt < 0) {
        throw new Error('来源审核时间无效');
    }
    const verifiedMessage = getVerifiedLegacyCandidateMessageEvidence(item);
    const sourceTheaterId = verifiedMessage?.theaterId;
    if (decision === 'confirm_source' && !verifiedMessage) {
        throw new Error('中央消息配对未通过核验，不能确认节点来源');
    }
    if (scope && (decision !== 'confirm_source'
        || !scope.storyId?.trim() || !scope.generationId?.trim() || !scope.branchId?.trim()
        || scope.confidence !== 'user_confirmed'
        || scope.branchId !== sourceTheaterId)) {
        throw new Error('剧情范围必须由用户独立确认，且分支必须对应已核验的剧场');
    }

    return {
        ...item,
        nodeLinkStatus: decision === 'confirm_source' ? 'user_confirmed'
            : decision === 'reject_source' ? 'rejected' : 'pending_review',
        storyScopeStatus: scope ? 'user_confirmed' : 'unresolved',
        decision,
        reviewedBy,
        reviewedAt,
        ...(scope ? { scope: { ...scope } } : { scope: undefined }),
    };
}

/**
 * Promote a manually confirmed review item to a MemorySourceRef only when the
 * central revision and origin floor are independently stable and complete.
 * This function does not mutate the MemoryNode; persistence remains a separate step.
 */
export function buildMemorySourceRefFromReviewedLegacyCandidate(
    item: LegacyMemorySourceReviewItem,
    evidence: LegacyMemorySourceResolutionEvidence,
): MemorySourceRef | undefined {
    const sourceMessage = getVerifiedLegacyCandidateMessageEvidence(item);
    const scope = item.scope;
    const centralMessageId = sourceMessage?.centralMessageId;
    const centralRevision = sourceMessage?.centralRevision;
    const revisionStatus = sourceMessage?.revisionStatus;
    const theaterId = sourceMessage?.theaterId;
    const recordedAt = sourceMessage?.recordedAt;
    if (item.nodeLinkStatus !== 'user_confirmed'
        || item.storyScopeStatus !== 'user_confirmed'
        || item.decision !== 'confirm_source'
        || item.autoPromotion !== 'forbidden'
        || !centralMessageId || !scope
        || revisionStatus !== 'versioned'
        || !Number.isSafeInteger(centralRevision) || Number(centralRevision) < 1
        || evidence.sourceRevision !== centralRevision
        || scope.branchId !== theaterId
        || !evidence.originBranchId?.trim()
        || !Number.isSafeInteger(evidence.originMessageId) || evidence.originMessageId <= 0
        || !Number.isSafeInteger(evidence.sourceFloor) || evidence.sourceFloor <= 0
        || evidence.sourceFloorBasis !== 'branch_ordinal_v1'
        || !Number.isFinite(evidence.recordedAt)
        || evidence.recordedAt !== recordedAt) return undefined;

    return {
        kind: 'story_theater',
        storyId: scope.storyId,
        generationId: scope.generationId,
        branchId: scope.branchId,
        messageId: centralMessageId,
        originMessageId: evidence.originMessageId,
        originBranchId: evidence.originBranchId,
        sourceFloor: evidence.sourceFloor,
        sourceFloorBasis: evidence.sourceFloorBasis,
        originConfidence: 'stable',
        sourceRevision: evidence.sourceRevision,
        recordedAt: evidence.recordedAt,
        ...(sourceMessage?.storyTimestamp !== undefined
            ? { storyTimestamp: sourceMessage.storyTimestamp } : {}),
    };
}

/**
 * Create a trace-only source reference after the user confirms both the
 * MemoryNode↔message link and its complete Story scope. Legacy rows without a
 * stable floor or revision remain originConfidence=legacy_fallback; such refs
 * are visible for audit but cannot pass current recall/revision gates.
 */
export function buildTraceOnlyMemorySourceRefFromReviewedCandidate(
    item: LegacyMemorySourceReviewItem,
): MemorySourceRef | undefined {
    const source = getVerifiedLegacyCandidateMessageEvidence(item);
    const scope = item.scope;
    if (item.nodeLinkStatus !== 'user_confirmed'
        || item.storyScopeStatus !== 'user_confirmed'
        || item.decision !== 'confirm_source'
        || item.autoPromotion !== 'forbidden'
        || !source || !scope
        || scope.branchId !== source.theaterId) return undefined;

    const originMessageId = source.originMessageId || source.centralMessageId;
    const originBranchId = source.originBranchId || source.theaterId;
    const hasStableOrigin = source.originConfidence === 'stable'
        && Number.isSafeInteger(source.sourceFloor) && Number(source.sourceFloor) > 0
        && source.revisionStatus === 'versioned'
        && Number.isSafeInteger(source.centralRevision) && Number(source.centralRevision) > 0;

    return {
        kind: 'story_theater',
        storyId: scope.storyId,
        generationId: scope.generationId,
        branchId: scope.branchId,
        messageId: source.centralMessageId,
        originMessageId,
        originBranchId,
        ...(hasStableOrigin ? {
            sourceFloor: Number(source.sourceFloor),
            sourceFloorBasis: 'branch_ordinal_v1' as const,
        } : {}),
        originConfidence: hasStableOrigin ? 'stable' : 'legacy_fallback',
        ...(source.revisionStatus === 'versioned' && source.centralRevision
            ? { sourceRevision: source.centralRevision } : {}),
        recordedAt: source.recordedAt,
        ...(source.storyTimestamp !== undefined ? { storyTimestamp: source.storyTimestamp } : {}),
    };
}

/** Snapshot of authoritative central Story Theater message revisions, keyed by message ID. */
export type StorySourceRevisionSnapshot = Map<number, { revision: number; theaterId: string }>;

/**
 * Build a revision snapshot only from the central Story Theater rows themselves.
 * A missing row, wrong theater, or unversioned row is intentionally absent.
 */
export function buildStorySourceRevisionSnapshot(
    nodes: Array<Pick<MemoryNode, 'sourceRefs' | 'storyScope'>>,
    messages: Message[],
): StorySourceRevisionSnapshot {
    const requested = new Set((nodes.flatMap(node => node.sourceRefs || []))
        .map(ref => ref.messageId)
        .filter(id => Number.isSafeInteger(id) && id > 0));
    const snapshot: StorySourceRevisionSnapshot = new Map();
    for (const message of messages) {
        if (!requested.has(message.id)
            || message.groupId
            || message.metadata?.source !== 'story_theater'
            || typeof message.metadata?.theaterId !== 'string'
            || !message.metadata.theaterId
            || !Number.isSafeInteger(message.metadata?.theaterRevision)
            || Number(message.metadata.theaterRevision) < 1) continue;
        snapshot.set(message.id, {
            revision: Number(message.metadata.theaterRevision),
            theaterId: message.metadata.theaterId,
        });
    }
    return snapshot;
}

/** A story-derived node is eligible only while every referenced central floor is current. */
export function isMemoryNodeSourceRevisionCurrent(
    node: Pick<MemoryNode, 'sourceRefs' | 'storyScope'>,
    snapshot: StorySourceRevisionSnapshot,
): boolean {
    const refs = node.sourceRefs;
    if (!node.storyScope && (!Array.isArray(refs) || refs.length === 0)) return true;
    if (!Array.isArray(refs) || refs.length === 0) return false;
    return refs.every(ref => {
        if (ref.kind !== 'story_theater'
            || !Number.isSafeInteger(ref.sourceRevision)
            || Number(ref.sourceRevision) < 1
            || !Number.isSafeInteger(ref.messageId)
            || !ref.storyId || !ref.branchId
            || (node.storyScope && !ref.generationId)) return false;
        if (node.storyScope && (ref.storyId !== node.storyScope.storyId
            || ref.generationId !== node.storyScope.generationId
            || ref.branchId !== node.storyScope.branchId)) return false;
        const current = snapshot.get(ref.messageId);
        return Boolean(current
            && current.revision === ref.sourceRevision
            && current.theaterId === ref.branchId);
    });
}

/**
 * Build stable source references for one archived story range.
 *
 * This deliberately records both message time and story time. The former comes
 * from Message.timestamp and is immutable; the latter is a narrative label and
 * may be user-corrected without changing the recorded timestamp.
 */
export function buildStoryMemorySourceRefs(
    entry: StoryTheaterEntry,
    messages: Message[],
    resolvedStoryTimes: ReadonlyMap<number, string> = new Map(),
): MemorySourceRef[] {
    const storyId = entry.memoryIdentity?.storyId || entry.branch?.rootId || entry.id;
    const sourceBatchId = buildStorySourceBatchId(entry, messages);
    const byMessage = new Map<string, MemorySourceRef>();

    for (const message of [...messages].sort((a, b) => a.id - b.id)) {
        if (message.groupId || message.metadata?.source !== 'story_theater') continue;
        if (message.metadata?.theaterId && message.metadata.theaterId !== entry.id) continue;
        if (!Number.isFinite(message.timestamp)) continue;

        // Shared-prefix identity follows Storyhold's lineage-proof approach:
        // only explicit inherited origin IDs or an original root floor are stable.
        // A legacy child floor without proof remains a local fallback.
        const origin = getStoryFloorOrigin(message, entry);
        const hasStableOrigin = origin.confidence === 'stable';
        const originBranchId = origin.originBranchId;
        const explicitStoryTime = typeof message.metadata?.theaterStoryDate === 'string'
            ? message.metadata.theaterStoryDate.trim() : '';
        const inheritedStoryTime = resolvedStoryTimes.get(message.id)?.trim() || '';
        const storyTime = explicitStoryTime || inheritedStoryTime;
        const branchId = entry.id;
        const ref: MemorySourceRef = {
            kind: 'story_theater',
            storyId,
            ...(entry.memoryIdentity?.generationId ? { generationId: entry.memoryIdentity.generationId } : {}),
            branchId,
            messageId: message.id,
            originMessageId: origin.originMessageId,
            ...(originBranchId ? { originBranchId } : {}),
            ...(Number.isSafeInteger(message.metadata?.theaterOriginFloor) && Number(message.metadata?.theaterOriginFloor) > 0
                ? { sourceFloor: Number(message.metadata.theaterOriginFloor), sourceFloorBasis: 'branch_ordinal_v1' as const } : {}),
            originConfidence: hasStableOrigin ? 'stable' : 'legacy_fallback',
            ...(sourceBatchId ? { sourceBatchId } : {}),
            ...(Number.isSafeInteger(message.metadata?.theaterRevision) && Number(message.metadata?.theaterRevision) > 0
                ? { sourceRevision: Number(message.metadata?.theaterRevision) } : {}),
            recordedAt: message.timestamp,
            ...(message.metadata?.theaterTimestampVersion === 1
                && Number.isSafeInteger(message.metadata?.theaterTimelineTimestamp)
                ? { storyTimestamp: Number(message.metadata.theaterTimelineTimestamp) } : {}),
            ...(storyTime ? {
                storyTime: {
                    label: storyTime,
                    confidence: explicitStoryTime ? 'explicit' : 'inherited',
                },
            } : {}),
        };
        byMessage.set(`${branchId}:${message.id}`, ref);
    }
    return [...byMessage.values()];
}


/**
 * Source references for real-time companion messages mirrored into a character's
 * chat thread. The original floor remains in Story Theater; the mirror only
 * supplies a pointer, dual-time metadata and the confirmed story scope.
 */
export function buildStoryMirrorMemorySourceRefs(
    messages: Message[],
    scope: MemoryStoryScope,
): MemorySourceRef[] {
    const refs = new Map<string, MemorySourceRef>();
    for (const message of messages) {
        const metadata = message.metadata;
        if (metadata?.source !== 'story_theater_memory') continue;
        if (metadata?.memoryStoryScope?.storyId !== scope.storyId
            || metadata?.memoryStoryScope?.generationId !== scope.generationId
            || metadata?.memoryStoryScope?.branchId !== scope.branchId) continue;
        const centralId = metadata?.theaterCentralId;
        if (!Number.isSafeInteger(centralId) || centralId <= 0 || !Number.isFinite(message.timestamp)) continue;

        const markedOriginId = metadata?.theaterOriginMessageId;
        const hasOriginMarker = Number.isSafeInteger(markedOriginId) && markedOriginId > 0;
        const originMessageId = hasOriginMarker ? markedOriginId : centralId;
        const originBranchId = typeof metadata?.theaterOriginBranchId === 'string' && metadata.theaterOriginBranchId
            ? metadata.theaterOriginBranchId : scope.branchId;
        // theaterTimelineTimestamp is a per-character companion clock derived from
        // a local anchor; it is not an explicit narrative date and must not be used
        // to invent story-time labels. Without a story marker, leave storyTime blank.
        const explicitStoryTime = typeof metadata?.theaterStoryDate === 'string' ? metadata.theaterStoryDate.trim() : '';
        const storyTime = explicitStoryTime;
        const ref: MemorySourceRef = {
            kind: 'story_theater',
            storyId: scope.storyId,
            generationId: scope.generationId,
            branchId: scope.branchId,
            messageId: centralId,
            originMessageId,
            originBranchId,
            ...(Number.isSafeInteger(metadata?.theaterOriginFloor) && Number(metadata?.theaterOriginFloor) > 0
                ? { sourceFloor: Number(metadata.theaterOriginFloor), sourceFloorBasis: 'branch_ordinal_v1' as const } : {}),
            originConfidence: metadata?.theaterOriginConfidence === 'stable' ? 'stable' : 'legacy_fallback',
            ...(Number.isSafeInteger(metadata?.theaterRevision) && Number(metadata?.theaterRevision) > 0
                ? { sourceRevision: Number(metadata?.theaterRevision) } : {}),
            recordedAt: message.timestamp,
            ...(message.metadata?.theaterTimestampVersion === 1
                && Number.isSafeInteger(message.metadata?.theaterTimelineTimestamp)
                ? { storyTimestamp: Number(message.metadata.theaterTimelineTimestamp) } : {}),
            ...(storyTime ? {
                storyTime: {
                    label: storyTime,
                    confidence: explicitStoryTime ? 'explicit' : 'inherited',
                },
            } : {}),
        };
        refs.set(`${scope.branchId}:${centralId}`, ref);
    }
    return [...refs.values()].sort((a, b) => a.messageId - b.messageId);
}
