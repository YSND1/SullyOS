import { sourceRefsBelongToOriginKeySet } from './memoryPalace/storyLineage';
import type {
    StoryPersonEvidenceRef,
    StoryPersonGraph,
    StoryPersonIdentityLink,
    StoryPersonRecord,
    StoryPersonRelationship,
    StoryPersonReviewStatus,
    StoryPersonScope,
} from '../types';
import type { StoryEpistemicIdentityLink, StoryEpistemicRecallContext } from './storyEpistemic';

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
        if (!raw || safeId(raw.storyId) !== storyId) return [];
        const branchId = safeId(raw.branchId);
        const generationId = safeId(raw.generationId);
        if (scope && (branchId !== scope.branchId || generationId !== (scope.generationId || ''))) return [];
        const messageId = Number(raw.messageId);
        const originMessageId = Number(raw.originMessageId);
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
        const firstSeenRefs = normalizeEvidenceRefs(item.firstSeenRefs, targetStoryId, scope);
        const sourceRefs = normalizeEvidenceRefs(item.sourceRefs, targetStoryId, scope);
        const reviewStatus = normalizeReviewStatus(item.reviewStatus);
        const record: StoryPersonRecord = {
            id, scope, name, aliases,
            ...(safeText(item.role, 300) ? { role: safeText(item.role, 300) } : {}),
            ...(safeText(item.identitySummary, 2000) ? { identitySummary: safeText(item.identitySummary, 2000) } : {}),
            state,
            firstSeenRefs,
            sourceRefs,
            reviewStatus: reviewStatus === 'source_verified' && !firstSeenRefs.length && !sourceRefs.length ? 'pending_review' : reviewStatus,
            ...(safeId(item.characterProfileId) ? {
                characterProfileId: safeId(item.characterProfileId),
                characterProfileLinkStatus: ['user_confirmed', 'pending_review', 'rejected'].includes(item.characterProfileLinkStatus)
                    ? item.characterProfileLinkStatus
                    : 'pending_review',
            } : {}),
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
        const sourceRefs = normalizeEvidenceRefs(item.sourceRefs, targetStoryId, scope);
        const reviewStatus = normalizeReviewStatus(item.reviewStatus);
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
            sourceRefs,
            reviewStatus: reviewStatus === 'source_verified' && !sourceRefs.length ? 'pending_review' : reviewStatus,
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
        const sourceRefs = normalizeEvidenceRefs(item.sourceRefs, targetStoryId);
        const reviewStatus = normalizeReviewStatus(item.reviewStatus);
        return [{
            id, fromPersonId, toPersonId,
            type: item.type,
            sourceRefs,
            reviewStatus: reviewStatus === 'source_verified' && !sourceRefs.length ? 'pending_review' : reviewStatus,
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
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryPersonRecord[] {
    if (graph.storyId !== target.storyId) return [];
    const ancestors = new Set(visibleAncestorBranchIds.map(safeId).filter(Boolean));
    return graph.people.filter(person => {
        if (person.scope.storyId !== target.storyId
            || person.scope.generationId !== target.generationId) return false;
        if (person.scope.branchId === target.branchId) return true;
        if (!ancestors.has(person.scope.branchId)) return false;
        return sourceRefsBelongToOriginKeySet(person.sourceRefs, target.storyId, verifiedAncestorOriginKeys, originKeyStoryId)
            && (!person.firstSeenRefs.length
                || sourceRefsBelongToOriginKeySet(person.firstSeenRefs, target.storyId, verifiedAncestorOriginKeys, originKeyStoryId));
    });
}

/** A sibling branch is never included unless the caller explicitly places it in the allowed ancestry set. */
export function selectVisibleStoryRelationships(
    graph: StoryPersonGraph,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryPersonRelationship[] {
    if (graph.storyId !== target.storyId) return [];
    const ancestors = new Set(visibleAncestorBranchIds.map(safeId).filter(Boolean));
    const visiblePersonIds = new Set(
        selectVisibleStoryPeople(graph, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId)
            .map(person => person.id),
    );
    return graph.relationships.filter(relationship => {
        if (relationship.scope.storyId !== target.storyId
            || relationship.scope.generationId !== target.generationId
            || !visiblePersonIds.has(relationship.fromPersonId)
            || !visiblePersonIds.has(relationship.toPersonId)) return false;
        if (relationship.scope.branchId === target.branchId) return true;
        return ancestors.has(relationship.scope.branchId)
            && sourceRefsBelongToOriginKeySet(relationship.sourceRefs, target.storyId, verifiedAncestorOriginKeys, originKeyStoryId);
    });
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


/**
 * Build a fail-closed recall context from an explicitly user-confirmed CharacterProfile link.
 * The caller receives an empty personId when no exact mapping exists, so omission cannot
 * accidentally fall back to the legacy unscoped recall path.
 */
export function buildStoryEpistemicRecallContextForCharacter(
    graph: StoryPersonGraph | undefined,
    characterProfileId: string,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryEpistemicRecallContext {
    const person = graph
        ? selectUserConfirmedPersonForCharacter(graph, characterProfileId, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId)
        : undefined;
    const identityLinks: StoryEpistemicIdentityLink[] = person && graph
        ? graph.identityLinks
            .filter(link => link.fromPersonId === person.id || link.toPersonId === person.id)
            .map(link => ({
                fromPersonId: link.fromPersonId,
                toPersonId: link.toPersonId,
                type: link.type,
                reviewStatus: link.reviewStatus,
            }))
        : [];
    return {
        requester: {
            perspective: 'character',
            personId: person?.id || '',
            scope: {
                storyId: target.storyId,
                generationId: target.generationId || '',
                branchId: target.branchId,
            },
        },
        identityLinks,
    };
}

/**
 * Resolve a profile to a StoryPersonRecord only when the user explicitly linked it.
 * Exact branch + generation scope is intentional: ancestor inheritance must carry its own
 * fork-floor proof before a mapping can be reused in a descendant branch.
 */
export function selectUserConfirmedPersonForCharacter(
    graph: StoryPersonGraph,
    characterProfileId: string,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryPersonRecord | undefined {
    const profileId = safeId(characterProfileId);
    if (!profileId || graph.storyId !== target.storyId || !target.generationId) return undefined;
    const visiblePeople = selectVisibleStoryPeople(graph, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId);
    const matches = visiblePeople.filter(person =>
        person.characterProfileId === profileId
        && person.characterProfileLinkStatus === 'user_confirmed'
    );
    return matches.length === 1 ? matches[0] : undefined;
}

/** Prompt-safe people: only user-confirmed or source-backed records are returned. */
export function selectConfirmedStoryPeople(
    graph: StoryPersonGraph,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryPersonRecord[] {
    return selectVisibleStoryPeople(graph, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId).filter(person =>
        person.reviewStatus === 'user_confirmed' || person.reviewStatus === 'source_verified'
    );
}

/** Prompt-safe relationships: only active, user-confirmed or source-backed edges are returned. */
export function selectConfirmedStoryRelationships(
    graph: StoryPersonGraph,
    target: StoryPersonScope,
    visibleAncestorBranchIds: string[] = [],
    verifiedAncestorOriginKeys: readonly string[] = [],
    originKeyStoryId: string = target.storyId,
): StoryPersonRelationship[] {
    const confirmedPersonIds = new Set(
        selectConfirmedStoryPeople(graph, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId).map(person => person.id),
    );
    return selectVisibleStoryRelationships(graph, target, visibleAncestorBranchIds, verifiedAncestorOriginKeys, originKeyStoryId).filter(relationship =>
        relationship.state === 'active'
        && (relationship.reviewStatus === 'user_confirmed' || relationship.reviewStatus === 'source_verified')
        && confirmedPersonIds.has(relationship.fromPersonId)
        && confirmedPersonIds.has(relationship.toPersonId)
    );
}

const RELATIONSHIP_DISPLAY_LABELS: Record<string, string> = {
    parent: '父母',
    child: '子女',
    sibling: '兄弟姐妹',
    relative: '亲属',
    friend: '朋友',
    lover: '恋人',
    spouse: '夫妻',
    mentor: '师徒·师长',
    student: '师徒·学生',
    superior: '上级',
    subordinate: '下级',
    master: '主从·主方',
    servant: '主从·从属',
    colleague: '同事',
    ally: '盟友',
    enemy: '敌对',
    rival: '竞争',
    other: '其他',
};

/** Cytoscape-ready graph elements built from the already scope-filtered people and relationships. */
export function buildStoryPersonGraphElements(
    people: StoryPersonRecord[],
    relationships: StoryPersonRelationship[],
): { nodes: Array<{ data: Record<string, string>; classes: string }>; edges: Array<{ data: Record<string, string>; classes: string }> } {
    const visibleIds = new Set(people.map(person => person.id));
    return {
        nodes: people.map(person => ({
            data: {
                id: `person::${person.id}`,
                personId: person.id,
                displayLabel: person.role ? `${person.name}\\n${person.role}` : person.name,
                name: person.name,
                role: person.role || '',
                state: person.state,
                reviewStatus: person.reviewStatus,
            },
            classes: person.reviewStatus,
        })),
        edges: relationships.filter(relationship =>
            visibleIds.has(relationship.fromPersonId) && visibleIds.has(relationship.toPersonId)
        ).map(relationship => ({
            data: {
                id: `relationship::${relationship.id}`,
                relationshipId: relationship.id,
                source: `person::${relationship.fromPersonId}`,
                target: `person::${relationship.toPersonId}`,
                label: relationship.type === 'other'
                    ? relationship.customLabel || '其他'
                    : RELATIONSHIP_DISPLAY_LABELS[relationship.type] || relationship.type,
                type: relationship.type,
                direction: relationship.direction,
                state: relationship.state,
                reviewStatus: relationship.reviewStatus,
            },
            classes: [relationship.type, relationship.direction, relationship.state, relationship.reviewStatus].join(' '),
        })),
    };
}
