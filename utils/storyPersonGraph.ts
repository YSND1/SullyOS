import type {
    StoryPersonEvidenceRef,
    StoryPersonGraph,
    StoryPersonIdentityLink,
    StoryPersonRecord,
    StoryPersonRelationship,
    StoryPersonReviewStatus,
    StoryPersonScope,
} from '../types';

const REVIEW_STATUSES: StoryPersonReviewStatus[] = [
    'user_confirmed', 'source_verified', 'ai_inferred', 'pending_review', 'rejected',
];

const safeText = (value: unknown, max = 4000): string =>
    typeof value === 'string' ? value.trim().slice(0, max) : '';

const safeId = (value: unknown): string => safeText(value, 120);

const safeTime = (value: unknown, fallback = 0): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

function normalizeScope(value: any, storyId: string): StoryPersonScope | undefined {
    if (!value || safeId(value.storyId) !== storyId) return undefined;
    const branchId = safeId(value.branchId);
    if (!branchId) return undefined;
    const generationId = safeId(value.generationId);
    return { storyId, branchId, ...(generationId ? { generationId } : {}) };
}

function normalizeEvidenceRefs(value: unknown, storyId: string, scope?: StoryPersonScope): StoryPersonEvidenceRef[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.flatMap((raw: any) => {
        if (!raw || safeId(raw.storyId || storyId) !== storyId) return [];
        const branchId = safeId(raw.branchId);
        const generationId = safeId(raw.generationId);
        if (scope && (branchId !== scope.branchId || generationId !== (scope.generationId || ''))) return [];
        const messageId = Number(raw.messageId);
        const originMessageId = Number(raw.originMessageId ?? raw.messageId);
        const recordedAt = Number(raw.recordedAt);
        if (!branchId || !Number.isSafeInteger(messageId) || messageId <= 0
            || !Number.isSafeInteger(originMessageId) || originMessageId <= 0
            || !Number.isFinite(recordedAt) || recordedAt < 0) return [];
        const key = `${branchId}:${messageId}:${originMessageId}`;
        if (seen.has(key)) return [];
        seen.add(key);
        const label = safeText(raw.storyTime?.label, 120);
        const confidence: 'explicit' | 'inherited' = raw.storyTime?.confidence === 'inherited' ? 'inherited' : 'explicit';
        const originBranchId = safeId(raw.originBranchId);
        return [{
            kind: 'story_theater' as const,
            storyId,
            branchId,
            messageId,
            originMessageId,
            recordedAt,
            ...(generationId ? { generationId } : {}),
            ...(originBranchId ? { originBranchId } : {}),
            ...(label ? { storyTime: { label, confidence } } : {}),
        }];
    }).slice(0, 500);
}

function normalizeReviewStatus(value: unknown): StoryPersonReviewStatus {
    return REVIEW_STATUSES.includes(value as StoryPersonReviewStatus)
        ? value as StoryPersonReviewStatus
        : 'pending_review';
}

/** Create an empty graph for a confirmed story-family root. */
export function createEmptyStoryPersonGraph(storyId: string, now = Date.now()): StoryPersonGraph {
    const id = safeId(storyId);
    return {
        schema: 'sullyos.story-person-graph',
        version: 1,
        storyId: id,
        people: [],
        relationships: [],
        identityLinks: [],
        updatedAt: safeTime(now),
    };
}

/**
 * Normalize imported/local graph data without guessing identities or widening scope.
 * Records with another story ID, missing stable IDs, or missing branch scope are discarded.
 */
export function normalizeStoryPersonGraph(value: unknown, storyId: string, now = Date.now()): StoryPersonGraph {
    const targetStoryId = safeId(storyId);
    const fallback = createEmptyStoryPersonGraph(targetStoryId, now);
    if (!targetStoryId || !value || typeof value !== 'object') return fallback;
    const raw = value as any;
    if (raw.schema !== 'sullyos.story-person-graph' || raw.version !== 1 || safeId(raw.storyId) !== targetStoryId) return fallback;

    const peopleById = new Map<string, StoryPersonRecord>();
    const people = (Array.isArray(raw.people) ? raw.people : []).flatMap((item: any) => {
        const id = safeId(item?.id);
        const name = safeText(item?.name, 160);
        const scope = normalizeScope(item?.scope, targetStoryId);
        if (!id || !name || !scope || peopleById.has(id)) return [];
        const aliases: string[] = Array.from(new Set<string>((Array.isArray(item.aliases) ? item.aliases : [])
            .map((alias: unknown): string => safeText(alias, 160))
            .filter((alias: string) => alias && alias.toLocaleLowerCase() !== name.toLocaleLowerCase()))).slice(0, 100);
        const state = ['active', 'deceased', 'missing', 'unknown'].includes(item.state) ? item.state : 'unknown';
        const record: StoryPersonRecord = {
            id, scope, name, aliases,
            ...(safeText(item.role, 300) ? { role: safeText(item.role, 300) } : {}),
            ...(safeText(item.identitySummary, 2000) ? { identitySummary: safeText(item.identitySummary, 2000) } : {}),
            state,
            firstSeenRefs: normalizeEvidenceRefs(item.firstSeenRefs, targetStoryId, scope),
            sourceRefs: normalizeEvidenceRefs(item.sourceRefs, targetStoryId, scope),
            reviewStatus: normalizeReviewStatus(item.reviewStatus),
            createdAt: safeTime(item.createdAt, now),
            updatedAt: safeTime(item.updatedAt, now),
        };
        peopleById.set(id, record);
        return [record];
    }).slice(0, 10000);

    const seenRelationshipIds = new Set<string>();
    const relationships = (Array.isArray(raw.relationships) ? raw.relationships : []).flatMap((item: any) => {
        const id = safeId(item?.id);
        const scope = normalizeScope(item?.scope, targetStoryId);
        const fromPersonId = safeId(item?.fromPersonId);
        const toPersonId = safeId(item?.toPersonId);
        const from = peopleById.get(fromPersonId);
        const to = peopleById.get(toPersonId);
        if (!id || seenRelationshipIds.has(id) || !scope || !from || !to || fromPersonId === toPersonId
            || from.scope.generationId !== to.scope.generationId
            || scope.generationId !== from.scope.generationId
            || scope.generationId !== to.scope.generationId) return [];
        const types = ['parent','child','sibling','relative','friend','lover','spouse','mentor','student','superior','subordinate','master','servant','colleague','ally','enemy','rival','other'];
        if (!types.includes(item.type)) return [];
        const customLabel = safeText(item.customLabel, 120);
        if (item.type === 'other' && !customLabel) return [];
        seenRelationshipIds.add(id);
        const validFromLabel = safeText(item.validFrom?.label, 120);
        const validToLabel = safeText(item.validTo?.label, 120);
        const storyTimeConfidence = (v: any) => v?.confidence === 'inherited' || v?.confidence === 'unknown' ? v.confidence : 'explicit';
        const state = ['active','ended','uncertain'].includes(item.state) ? item.state : 'uncertain';
        return [{
            id, scope, fromPersonId, toPersonId,
            type: item.type,
            ...(customLabel ? { customLabel } : {}),
            direction: item.direction === 'mutual' ? 'mutual' as const : 'directed' as const,
            state,
            ...(validFromLabel ? { validFrom: { label: validFromLabel, confidence: storyTimeConfidence(item.validFrom) } } : {}),
            ...(validToLabel ? { validTo: { label: validToLabel, confidence: storyTimeConfidence(item.validTo) } } : {}),
            sourceRefs: normalizeEvidenceRefs(item.sourceRefs, targetStoryId, scope),
            reviewStatus: normalizeReviewStatus(item.reviewStatus),
            ...(safeId(item.supersedesRelationshipId) ? { supersedesRelationshipId: safeId(item.supersedesRelationshipId) } : {}),
            createdAt: safeTime(item.createdAt, now),
            updatedAt: safeTime(item.updatedAt, now),
        } as StoryPersonRelationship];
    }).slice(0, 20000);

    const seenIdentityLinkIds = new Set<string>();
    const identityLinks = (Array.isArray(raw.identityLinks) ? raw.identityLinks : []).flatMap((item: any) => {
        const id = safeId(item?.id);
        const fromPersonId = safeId(item?.fromPersonId);
        const toPersonId = safeId(item?.toPersonId);
        if (!id || seenIdentityLinkIds.has(id) || !peopleById.has(fromPersonId) || !peopleById.has(toPersonId) || fromPersonId === toPersonId) return [];
        const types = ['same_person','reincarnation_of','parallel_version_of','same_name_only'];
        if (!types.includes(item.type)) return [];
        seenIdentityLinkIds.add(id);
        return [{
            id, fromPersonId, toPersonId,
            type: item.type,
            sourceRefs: normalizeEvidenceRefs(item.sourceRefs, targetStoryId),
            reviewStatus: normalizeReviewStatus(item.reviewStatus),
            createdAt: safeTime(item.createdAt, now),
            updatedAt: safeTime(item.updatedAt, now),
        } as StoryPersonIdentityLink];
    }).slice(0, 10000);

    return {
        schema: 'sullyos.story-person-graph',
        version: 1,
        storyId: targetStoryId,
        people,
        relationships,
        identityLinks,
        updatedAt: safeTime(raw.updatedAt, now),
    };
}

/** Only same-generation records in the current branch or explicitly supplied ancestors are visible. */
export function selectVisibleStoryPeople(
    graph: StoryPersonGraph,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
): StoryPersonRecord[] {
    if (graph.storyId !== target.storyId) return [];
    const allowedBranches = new Set([target.branchId, ...visibleAncestorBranchIds].map(safeId).filter(Boolean));
    return graph.people.filter(person =>
        person.scope.storyId === target.storyId
        && person.scope.generationId === target.generationId
        && allowedBranches.has(person.scope.branchId)
    );
}

/** A sibling branch is never included unless the caller explicitly places it in the allowed ancestry set. */
export function selectVisibleStoryRelationships(
    graph: StoryPersonGraph,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
): StoryPersonRelationship[] {
    if (graph.storyId !== target.storyId) return [];
    const allowedBranches = new Set([target.branchId, ...visibleAncestorBranchIds].map(safeId).filter(Boolean));
    const visiblePersonIds = new Set(selectVisibleStoryPeople(graph, target, visibleAncestorBranchIds).map(person => person.id));
    return graph.relationships.filter(relationship =>
        relationship.scope.storyId === target.storyId
        && relationship.scope.generationId === target.generationId
        && allowedBranches.has(relationship.scope.branchId)
        && visiblePersonIds.has(relationship.fromPersonId)
        && visiblePersonIds.has(relationship.toPersonId)
    );
}

/** Cross-generation/world identity mappings are only surfaced after explicit user or source confirmation. */
export function selectConfirmedPersonIdentityLinks(
    graph: StoryPersonGraph,
    personId: string,
): StoryPersonIdentityLink[] {
    return graph.identityLinks.filter(link =>
        (link.fromPersonId === personId || link.toPersonId === personId)
        && (link.reviewStatus === 'user_confirmed' || link.reviewStatus === 'source_verified')
    );
}
