import { sourceRefsBelongToOriginKeySet } from './memoryPalace/storyLineage';
import type {
    StoryCanonArchive,
    StoryCanonCategory,
    StoryCanonEvidenceRef,
    StoryCanonRecord,
    StoryCanonRevision,
    StoryCanonReviewStatus,
    StoryCanonScope,
} from '../types';

/** Resolve a semantic hit to the current authoritative archive row; search snapshots are never write sources. */
export function findCurrentStoryCanonRecord(
    records: StoryCanonRecord[],
    candidateId: string,
): StoryCanonRecord | undefined {
    return records.find(record => record.id === candidateId);
}

const CATEGORIES = new Set<StoryCanonCategory>([
    'worldview', 'world_rule', 'character', 'relationship', 'location',
    'organization', 'item', 'ability', 'timeline', 'agreement', 'other',
]);
const REVIEW_STATUSES = new Set<StoryCanonReviewStatus>([
    'user_confirmed', 'source_verified', 'ai_inferred', 'pending_review', 'rejected',
]);

export interface StoryCanonRecallScope {
    storyId: string;
    branchId: string;
    generationId?: string;
}

export function normalizeStoryCanonForkSnapshot(value: unknown): import('../types').StoryCanonForkSnapshot | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const raw = value as Record<string, unknown>;
    const storyId = nonEmptyString(raw.storyId);
    if (raw.schema !== 'sullyos.story-canon-fork-snapshot' || raw.version !== 1 || !storyId
        || !raw.canonRecordVersions || typeof raw.canonRecordVersions !== 'object' || Array.isArray(raw.canonRecordVersions)) return undefined;
    const archive = normalizeStoryCanonArchive({
        schema: 'sullyos.story-canon', version: 1, storyId,
        records: Array.isArray(raw.canonRecords) ? raw.canonRecords : [],
    }, storyId);
    const recordsById = new Map(archive.records.map(record => [record.id, record]));
    const versions: Record<string, number> = {};
    for (const [id, version] of Object.entries(raw.canonRecordVersions as Record<string, unknown>).slice(0, 20000)) {
        const record = recordsById.get(id);
        if (!id.trim() || id.length > 160 || !Number.isSafeInteger(version) || Number(version) < 1
            || !record || record.version !== Number(version)) continue;
        versions[id] = Number(version);
    }
    return {
        schema: 'sullyos.story-canon-fork-snapshot', version: 1, storyId,
        canonRecordVersions: versions,
        canonRecords: [...recordsById.values()].filter(record => versions[record.id] === record.version),
    };
}

/** Resolve the exact immutable record revision captured by a branch snapshot. */
export function storyCanonRecordAtVersion(record: StoryCanonRecord, version: number): StoryCanonRecord | undefined {
    if (!Number.isSafeInteger(version) || version < 1) return undefined;
    if (record.version === version) return record;
    const revision = record.revisions.find(item => item.version === version);
    if (!revision) return undefined;
    return {
        ...revision,
        id: record.id,
        createdAt: record.createdAt,
        ...(record.createdInBranchId ? { createdInBranchId: record.createdInBranchId } : {}),
        revisions: record.revisions.filter(item => item.version < version),
    };
}

/**
 * Capture only facts the parent branch is entitled to pass on. For nested forks,
 * carry forward its previous snapshot and add facts authored on the parent branch.
 * Source-backed additions still need exact origin-prefix proof; source-less manual
 * facts are admitted only because this snapshot is captured inside the fork transaction.
 */
/** Source-less manual Canon is only anchored when the selected fork floor is the parent's tip; historical cuts fail closed without message evidence. */
export function createStoryCanonForkSnapshot(
    archiveValue: StoryCanonArchive | undefined,
    options: {
        parentBranchId: string;
        rootBranchId: string;
        inheritedRecordVersions?: Record<string, number>;
        inheritedRecords?: StoryCanonRecord[];
        verifiedOriginKeys: readonly string[];
        originKeyStoryId: string;
        parentPrefixVerified: boolean;
        includeUnreferencedManualRecords?: boolean;
    },
): import('../types').StoryCanonForkSnapshot {
    const archive = archiveValue ? normalizeStoryCanonArchive(archiveValue, options.rootBranchId) : createEmptyStoryCanonArchive(options.rootBranchId);
    const versions: Record<string, number> = {};
    const snapshotRecords = new Map<string, StoryCanonRecord>();
    const byId = new Map(archive.records.map(record => [record.id, record]));
    const inheritedById = new Map((options.inheritedRecords || []).map(record => [record.id, record]));
    const isRootFork = options.parentBranchId === options.rootBranchId;

    if (isRootFork) {
        for (const record of archive.records) {
            if (record.scope.level === 'branch'
                && (record.scope.branchId !== options.parentBranchId || record.scope.inheritToDescendants !== true)) continue;
            if (record.sourceRefs.length
                ? !sourceRefsBelongToOriginKeySet(record.sourceRefs, options.rootBranchId, options.verifiedOriginKeys, options.originKeyStoryId)
                : options.includeUnreferencedManualRecords !== true) continue;
            versions[record.id] = record.version;
            snapshotRecords.set(record.id, { ...record, revisions: [] });
        }
    } else if (options.parentPrefixVerified) {
        for (const [id, version] of Object.entries(options.inheritedRecordVersions || {})) {
            const current = byId.get(id);
            const fromCurrent = current ? storyCanonRecordAtVersion(current, version) : undefined;
            const fromParentSnapshot = inheritedById.get(id);
            const inherited = fromCurrent || (fromParentSnapshot?.version === version ? fromParentSnapshot : undefined);
            if (!inherited) continue;
            // An inherited snapshot can contain evidence beyond this nested fork's
            // shorter floor. Revalidate it against the newly verified origin prefix.
            const evidenceAllowed = inherited.sourceRefs.length
                ? sourceRefsBelongToOriginKeySet(
                    inherited.sourceRefs, options.rootBranchId, options.verifiedOriginKeys, options.originKeyStoryId,
                )
                : true;
            if (!evidenceAllowed) continue;
            versions[id] = version;
            snapshotRecords.set(id, { ...inherited, revisions: [] });
        }
        for (const record of archive.records) {
            const authoredHere = record.createdInBranchId === options.parentBranchId
                || (record.scope.level === 'branch' && record.scope.branchId === options.parentBranchId);
            if (!authoredHere) continue;
            if (record.scope.level === 'branch'
                && (record.scope.branchId !== options.parentBranchId || record.scope.inheritToDescendants !== true)) continue;
            if (record.sourceRefs.length
                ? !sourceRefsBelongToOriginKeySet(record.sourceRefs, options.rootBranchId, options.verifiedOriginKeys, options.originKeyStoryId)
                : options.includeUnreferencedManualRecords !== true) continue;
            versions[record.id] = record.version;
            snapshotRecords.set(record.id, record);
        }
    }
    return {
        schema: 'sullyos.story-canon-fork-snapshot', version: 1, storyId: options.rootBranchId,
        canonRecordVersions: versions, canonRecords: [...snapshotRecords.values()],
    };
}

export function createEmptyStoryCanonArchive(storyId: string, now: number = Date.now()): StoryCanonArchive {
    return {
        schema: 'sullyos.story-canon',
        version: 1,
        storyId,
        records: [],
        updatedAt: now,
    };
}

function asObject(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function nonEmptyString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function stableIdList(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value
        .filter((item): item is string => typeof item === 'string')
        .map(item => item.trim())
        .filter(Boolean))];
}

function safeTimestamp(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeScope(value: unknown, storyId: string): StoryCanonScope | undefined {
    const raw = asObject(value);
    if (!raw || nonEmptyString(raw.storyId) !== storyId) return undefined;

    const level = raw.level;
    if (level !== 'story' && level !== 'generation' && level !== 'branch') return undefined;

    if (level === 'story') {
        return { storyId, level: 'story' };
    }

    const generationId = nonEmptyString(raw.generationId);
    if (level === 'generation') {
        if (!generationId) return undefined;
        return { storyId, level: 'generation', generationId };
    }

    const branchId = nonEmptyString(raw.branchId);
    if (!branchId) return undefined;
    return {
        storyId,
        level: 'branch',
        ...(generationId ? { generationId } : {}),
        branchId,
        inheritToDescendants: raw.inheritToDescendants === true,
    };
}

function normalizeEvidenceRefs(value: unknown, storyId: string): StoryCanonEvidenceRef[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const refs: StoryCanonEvidenceRef[] = [];
    for (const candidate of value) {
        const raw = asObject(candidate);
        if (!raw || raw.kind !== 'story_theater') continue;
        const refStoryId = nonEmptyString(raw.storyId);
        const branchId = nonEmptyString(raw.branchId);
        const messageId = raw.messageId;
        const originMessageId = raw.originMessageId;
        const recordedAt = raw.recordedAt;
        if (refStoryId !== storyId || !branchId
            || !Number.isSafeInteger(messageId) || Number(messageId) <= 0
            || !Number.isSafeInteger(originMessageId) || Number(originMessageId) <= 0
            || typeof recordedAt !== 'number' || !Number.isFinite(recordedAt) || recordedAt <= 0) continue;

        const generationId = nonEmptyString(raw.generationId);
        const originBranchId = nonEmptyString(raw.originBranchId);
        const storyTimeRaw = asObject(raw.storyTime);
        const storyTimeLabel = nonEmptyString(storyTimeRaw?.label);
        const storyTimeConfidence = storyTimeRaw?.confidence;
        const key = [refStoryId, branchId, generationId || '', messageId, originMessageId].join(':');
        if (seen.has(key)) continue;
        seen.add(key);
        refs.push({
            kind: 'story_theater',
            storyId,
            ...(generationId ? { generationId } : {}),
            branchId,
            messageId: Number(messageId),
            originMessageId: Number(originMessageId),
            ...(originBranchId ? { originBranchId } : {}),
            recordedAt,
            ...(storyTimeLabel && (storyTimeConfidence === 'explicit' || storyTimeConfidence === 'inherited')
                ? { storyTime: { label: storyTimeLabel, confidence: storyTimeConfidence } }
                : {}),
        });
    }
    return refs;
}

function normalizeRevision(value: unknown, storyId: string): StoryCanonRevision | undefined {
    const raw = asObject(value);
    if (!raw) return undefined;
    const title = nonEmptyString(raw.title);
    const content = nonEmptyString(raw.content);
    const scope = normalizeScope(raw.scope, storyId);
    const category = CATEGORIES.has(raw.category as StoryCanonCategory) ? raw.category as StoryCanonCategory : undefined;
    const reviewStatus = REVIEW_STATUSES.has(raw.reviewStatus as StoryCanonReviewStatus)
        ? raw.reviewStatus as StoryCanonReviewStatus
        : 'pending_review';
    if (!title || !content || !scope || !category) return undefined;
    const sourceRefs = normalizeEvidenceRefs(raw.sourceRefs, storyId);
    return {
        version: Math.max(1, Math.floor(Number(raw.version) || 1)),
        title,
        category,
        content,
        tags: Array.isArray(raw.tags)
            ? [...new Set(raw.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))]
            : [],
        scope,
        reviewStatus: reviewStatus === 'source_verified' && sourceRefs.length === 0 ? 'pending_review' : reviewStatus,
        ...(stableIdList(raw.personIds).length ? { personIds: stableIdList(raw.personIds) } : {}),
        ...(stableIdList(raw.entityIds).length ? { entityIds: stableIdList(raw.entityIds) } : {}),
        sourceRefs,
        ...(nonEmptyString(raw.validFrom) ? { validFrom: nonEmptyString(raw.validFrom) } : {}),
        ...(nonEmptyString(raw.validTo) ? { validTo: nonEmptyString(raw.validTo) } : {}),
        active: raw.active !== false,
        ...(nonEmptyString(raw.supersedesId) ? { supersedesId: nonEmptyString(raw.supersedesId) } : {}),
        updatedAt: safeTimestamp(raw.updatedAt, Date.now()),
    };
}

/**
 * Normalize untrusted or imported Canon data without guessing its worldline.
 * Invalid IDs/scopes are dropped; source-verified claims without evidence are
 * demoted to pending review and never become prompt-eligible.
 */
export function normalizeStoryCanonArchive(
    value: unknown,
    storyId: string,
    now: number = Date.now(),
): StoryCanonArchive {
    const raw = asObject(value);
    const sourceRecords = Array.isArray(raw?.records) ? raw.records : [];
    const seen = new Set<string>();
    const records: StoryCanonRecord[] = [];

    for (const candidate of sourceRecords) {
        const item = asObject(candidate);
        if (!item) continue;
        const id = nonEmptyString(item.id);
        const revision = normalizeRevision(item, storyId);
        if (!id || seen.has(id) || !revision) continue;
        seen.add(id);

        const revisions = Array.isArray(item.revisions)
            ? item.revisions
                .map(row => normalizeRevision(row, storyId))
                .filter((row): row is StoryCanonRevision => Boolean(row))
                .slice(-100)
            : [];
        records.push({
            ...revision,
            id,
            createdAt: safeTimestamp(item.createdAt, now),
            ...(nonEmptyString(item.createdInBranchId) ? { createdInBranchId: nonEmptyString(item.createdInBranchId) } : {}),
            revisions,
        });
    }

    return {
        schema: 'sullyos.story-canon',
        version: 1,
        storyId,
        records,
        updatedAt: safeTimestamp(raw?.updatedAt, now),
    };
}

/** Records remain visible in the archive even when rejected or pending; prompt eligibility is a separate selector. */
export function canSeeStoryCanonRecord(
    record: StoryCanonRecord,
    requested: StoryCanonRecallScope,
    ancestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = requested.storyId,
    forkSnapshotRecordVersions?: Record<string, number>,
): boolean {
    const snapshotVersion = forkSnapshotRecordVersions?.[record.id];
    const effectiveRecord = snapshotVersion === undefined ? record : storyCanonRecordAtVersion(record, snapshotVersion);
    if (!effectiveRecord) return false;
    const scope = effectiveRecord.scope;
    if (!requested.storyId || scope.storyId !== requested.storyId) return false;

    if (scope.level === 'story') {
        return forkSnapshotRecordVersions === undefined
            || Object.prototype.hasOwnProperty.call(forkSnapshotRecordVersions, record.id)
            || effectiveRecord.createdInBranchId === requested.branchId;
    }

    if (scope.level === 'generation') {
        return Boolean(requested.generationId && scope.generationId === requested.generationId)
            && (forkSnapshotRecordVersions === undefined
                || Object.prototype.hasOwnProperty.call(forkSnapshotRecordVersions, record.id)
                || effectiveRecord.createdInBranchId === requested.branchId);
    }

    const sameBranch = scope.branchId === requested.branchId;
    const inheritedBranch = scope.inheritToDescendants === true && Boolean(scope.branchId) && ancestorBranchIds.includes(scope.branchId!);
    if (!sameBranch && !inheritedBranch) return false;
    if (!sameBranch && forkSnapshotRecordVersions !== undefined
        && !Object.prototype.hasOwnProperty.call(forkSnapshotRecordVersions, record.id)) return false;

    // An unclassified branch canon is not a wildcard and cannot leak into a
    // later-confirmed generation (or vice versa).
    if ((scope.generationId || undefined) !== (requested.generationId || undefined)) return false;
    if (!inheritedBranch) return true;
    return (scope.generationId || undefined) === (requested.generationId || undefined)
        && effectiveRecord.sourceRefs.every(ref => (ref.generationId || undefined) === (scope.generationId || undefined))
        && (effectiveRecord.sourceRefs.length === 0
            ? forkSnapshotRecordVersions !== undefined && Object.prototype.hasOwnProperty.call(forkSnapshotRecordVersions, effectiveRecord.id)
            : sourceRefsBelongToOriginKeySet(effectiveRecord.sourceRefs, requested.storyId, verifiedAncestorOriginKeys, originKeyStoryId));
}

export function selectVisibleStoryCanonRecords(
    archive: StoryCanonArchive,
    requested: StoryCanonRecallScope,
    ancestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = requested.storyId,
    forkSnapshotRecordVersions?: Record<string, number>,
): StoryCanonRecord[] {
    if (archive.storyId !== requested.storyId) return [];
    return archive.records.flatMap(record => {
        const isCurrentBranchRecord = record.createdInBranchId
            ? record.createdInBranchId === requested.branchId
            : record.scope.level === 'branch' && record.scope.branchId === requested.branchId;
        const snapshotVersion = !isCurrentBranchRecord ? forkSnapshotRecordVersions?.[record.id] : undefined;
        const visibleRecord = snapshotVersion === undefined ? record : storyCanonRecordAtVersion(record, snapshotVersion);
        if (!visibleRecord || !canSeeStoryCanonRecord(visibleRecord, requested, ancestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions)) return [];
        return [visibleRecord];
    }).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Only user-confirmed or evidence-backed, active canon can enter the prompt. */
export function selectPromptEligibleStoryCanonRecords(
    archive: StoryCanonArchive,
    requested: StoryCanonRecallScope,
    ancestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = requested.storyId,
    forkSnapshotRecordVersions?: Record<string, number>,
): StoryCanonRecord[] {
    return selectVisibleStoryCanonRecords(archive, requested, ancestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions)
        .filter(record => record.active && (
            record.reviewStatus === 'user_confirmed'
            || (record.reviewStatus === 'source_verified' && record.sourceRefs.length > 0)
        ));
}

export function snapshotStoryCanonRecord(record: StoryCanonRecord): StoryCanonRevision {
    return {
        version: record.version,
        title: record.title,
        category: record.category,
        content: record.content,
        tags: [...record.tags],
        scope: { ...record.scope },
        reviewStatus: record.reviewStatus,
        ...(record.personIds?.length ? { personIds: [...record.personIds] } : {}),
        ...(record.entityIds?.length ? { entityIds: [...record.entityIds] } : {}),
        sourceRefs: record.sourceRefs.map(ref => ({ ...ref, ...(ref.storyTime ? { storyTime: { ...ref.storyTime } } : {}) })),
        ...(record.validFrom ? { validFrom: record.validFrom } : {}),
        ...(record.validTo ? { validTo: record.validTo } : {}),
        active: record.active,
        ...(record.supersedesId ? { supersedesId: record.supersedesId } : {}),
        updatedAt: record.updatedAt,
    };
}

export function reviseStoryCanonRecord(
    record: StoryCanonRecord,
    updates: Partial<Pick<StoryCanonRecord,
        'title' | 'category' | 'content' | 'tags' | 'scope' | 'reviewStatus' | 'personIds' | 'entityIds' | 'sourceRefs' | 'validFrom' | 'validTo' | 'active' | 'supersedesId'>>,
    now: number = Date.now(),
): StoryCanonRecord {
    // Optional fields such as validFrom / validTo can be explicitly cleared.
    const nextValidFrom = Object.prototype.hasOwnProperty.call(updates, 'validFrom') ? updates.validFrom : record.validFrom;
    const nextValidTo = Object.prototype.hasOwnProperty.call(updates, 'validTo') ? updates.validTo : record.validTo;
    const nextSupersedesId = Object.prototype.hasOwnProperty.call(updates, 'supersedesId') ? updates.supersedesId : record.supersedesId;
    const changed = JSON.stringify({
        title: record.title, category: record.category, content: record.content, tags: record.tags,
        scope: record.scope, reviewStatus: record.reviewStatus, personIds: record.personIds, entityIds: record.entityIds, sourceRefs: record.sourceRefs,
        validFrom: record.validFrom, validTo: record.validTo, active: record.active, supersedesId: record.supersedesId,
    }) !== JSON.stringify({
        title: updates.title ?? record.title,
        category: updates.category ?? record.category,
        content: updates.content ?? record.content,
        tags: updates.tags ?? record.tags,
        scope: updates.scope ?? record.scope,
        reviewStatus: updates.reviewStatus ?? record.reviewStatus,
        personIds: updates.personIds ?? record.personIds,
        entityIds: updates.entityIds ?? record.entityIds,
        sourceRefs: updates.sourceRefs ?? record.sourceRefs,
        validFrom: nextValidFrom,
        validTo: nextValidTo,
        active: updates.active ?? record.active,
        supersedesId: nextSupersedesId,
    });
    if (!changed) return record;
    return {
        ...record,
        ...updates,
        version: record.version + 1,
        revisions: [...record.revisions, snapshotStoryCanonRecord(record)].slice(-100),
        updatedAt: now,
    };
}

export function createStoryCanonRecord(
    input: Omit<StoryCanonRevision, 'version' | 'updatedAt' | 'active'> & { id: string; active?: boolean; createdInBranchId?: string },
    now: number = Date.now(),
): StoryCanonRecord {
    return {
        ...input,
        version: 1,
        updatedAt: now,
        createdAt: now,
        ...(input.createdInBranchId ? { createdInBranchId: input.createdInBranchId } : {}),
        revisions: [],
        active: input.active !== false,
    };
}
