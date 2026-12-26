import type {
    StoryCanonArchive,
    StoryCanonCategory,
    StoryCanonEvidenceRef,
    StoryCanonRecord,
    StoryCanonRevision,
    StoryCanonReviewStatus,
    StoryCanonScope,
} from '../types';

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
): boolean {
    const scope = record.scope;
    if (!requested.storyId || scope.storyId !== requested.storyId) return false;

    if (scope.level === 'story') return true;

    if (scope.level === 'generation') {
        return Boolean(requested.generationId && scope.generationId === requested.generationId);
    }

    const sameBranch = scope.branchId === requested.branchId;
    const inheritedBranch = scope.inheritToDescendants === true && Boolean(scope.branchId) && ancestorBranchIds.includes(scope.branchId!);
    if (!sameBranch && !inheritedBranch) return false;

    // An unclassified branch canon is not a wildcard and cannot leak into a
    // later-confirmed generation (or vice versa).
    return (scope.generationId || undefined) === (requested.generationId || undefined);
}

export function selectVisibleStoryCanonRecords(
    archive: StoryCanonArchive,
    requested: StoryCanonRecallScope,
    ancestorBranchIds: string[] = [],
): StoryCanonRecord[] {
    if (archive.storyId !== requested.storyId) return [];
    return archive.records
        .filter(record => canSeeStoryCanonRecord(record, requested, ancestorBranchIds))
        .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Only user-confirmed or evidence-backed, active canon can enter the prompt. */
export function selectPromptEligibleStoryCanonRecords(
    archive: StoryCanonArchive,
    requested: StoryCanonRecallScope,
    ancestorBranchIds: string[] = [],
): StoryCanonRecord[] {
    return selectVisibleStoryCanonRecords(archive, requested, ancestorBranchIds)
        .filter(record => record.active && (
            record.reviewStatus === 'user_confirmed'
            || (record.reviewStatus === 'source_verified' && record.sourceRefs.length > 0)
        ));
}

/**
 * Multi-term AND lookup for the Canon list. Each term may match the title,
 * category, body, or a tag; every term must be present somewhere in the record.
 *
 * Adapted from the pure cross-book search predicate in:
 * XaYS-101/Lorebook-Manager-Silly-Tavern, src/search.js,
 * main @ 8c476bc364a8820f156c1bae5baa0639003c51d6 (MIT).
 * Only the search predicate is adapted; SillyTavern book/cache/UI runtime is not used.
 * See docs/THIRD_PARTY_NOTICES.md for the retained MIT notice.
 */
export function matchesStoryCanonRecordQuery(record: StoryCanonRecord, query: string): boolean {
    const terms = String(query ?? '')
        .normalize('NFKC')
        .toLocaleLowerCase()
        .split(/\\s+/u)
        .filter(Boolean);
    if (terms.length === 0) return true;

    const fields = [
        record.title,
        record.category,
        record.content,
        ...record.tags,
    ].map(value => String(value ?? '').normalize('NFKC').toLocaleLowerCase());

    return terms.every(term => fields.some(field => field.includes(term)));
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
    input: Omit<StoryCanonRevision, 'version' | 'updatedAt' | 'active'> & { id: string; active?: boolean },
    now: number = Date.now(),
): StoryCanonRecord {
    return {
        ...input,
        version: 1,
        updatedAt: now,
        createdAt: now,
        revisions: [],
        active: input.active !== false,
    };
}
