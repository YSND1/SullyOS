import type { Message, StoryTheaterEntry } from '../../types';
import { storyFloorOriginKey } from './storyLineage';
import type { MemoryNode, MemoryStoryRecallScope, MemoryStoryScope, MemoryVector } from './types';

/**
 * Legacy/unclassified memories may still be linked to each other by the existing
 * event-box rules. Once either side has an explicit story scope, both sides must
 * carry the same complete story + generation + branch key.
 */
export function canShareMemoryStoryScope(
    left?: MemoryStoryScope,
    right?: MemoryStoryScope,
): boolean {
    if (!left && !right) return true;
    if (!left || !right) return false;

    const required = [left.storyId, left.generationId, left.branchId, right.storyId, right.generationId, right.branchId];
    if (required.some(value => typeof value !== 'string' || !value.trim())) return false;

    return left.storyId === right.storyId
        && left.generationId === right.generationId
        && left.branchId === right.branchId;
}

export function canGroupStoryScopedMemories(scopes: Array<MemoryStoryScope | undefined>): boolean {
    if (scopes.length < 2) return true;
    const first = scopes[0];
    return scopes.slice(1).every(scope => canShareMemoryStoryScope(first, scope));
}

export type MemoryNodeStoryScopeInput = Pick<MemoryNode, 'storyScope' | 'sourceRefs'> & {
    content?: string;
    tags?: readonly string[];
    legacyStoryScopeStatus?: MemoryNode['legacyStoryScopeStatus'];
    legacyStoryScopeReviewFingerprint?: string;
    epistemic?: MemoryNode['epistemic'];
};

export type MemoryNodeStoryScopeResolution =
    | { status: 'unclassified' }
    | { status: 'legacy_story_unresolved' }
    | { status: 'resolved'; scope: MemoryStoryScope }
    | { status: 'invalid' };

/**
 * Resolve the grouping boundary from both the node's explicit scope and every
 * Story Theater source ref. A missing/partial generation or conflicting ref is
 * not treated as an unclassified ordinary memory.
 */
const LEGACY_STORY_SCOPE_TAG_PREFIXES = [
    '剧情', 'story', 'if', 'if线', 'if世界线', '主线', '支线', '梦境线', '梦线',
    '世界线', '世次', '体验分支', '现代阶段分支',
    '第一世', '第二世', '第三世', '大兰朝',
    '独立体验分支', '独立角色扮演世界线',
    '药王谷独立世界线', '药王谷新的一世',
] as const;

const LEGACY_STORY_SCOPE_EXACT_TAGS = new Set([
    '第一世体验分支', '第二世体验分支', '第三世体验分支',
    '第一世现实主线', '大兰朝主线', 'AI连续剧情正文',
    '原始来源摘录', '《养父》来源已标记', 'ai连续剧情正文',
]);

export function hasExplicitLegacyStoryScopeMarker(
    tags: readonly unknown[] | undefined,
    content?: string,
): boolean {
    const contentText = String(content || '').normalize('NFKC').trimStart().toLocaleLowerCase();
    if (contentText.startsWith('【剧情《') || contentText.startsWith('【剧情事件盒')
        || contentText.startsWith('【storytheater') || contentText.startsWith('【story theater')) return true;
    if (!Array.isArray(tags)) return false;
    return tags.some(tag => {
        if (typeof tag !== 'string') return false;
        const normalized = tag.normalize('NFKC').trim().toLocaleLowerCase();
        return LEGACY_STORY_SCOPE_TAG_PREFIXES.some(prefix => normalized.startsWith(prefix))
            || LEGACY_STORY_SCOPE_EXACT_TAGS.has(normalized)
            || normalized.includes('跨世次')
            || normalized.includes('跨世界线');
    });
}

export function buildLegacyStoryScopeReviewFingerprint(
    node: { content?: string; tags?: readonly unknown[]; sourceRefs?: readonly unknown[] },
): string {
    return JSON.stringify({
        content: String(node.content || ''),
        tags: [...(node.tags || [])].map(tag => String(tag || '').normalize('NFKC').trim()).sort(),
        sourceRefs: node.sourceRefs || [],
    });
}

export function resolveMemoryNodeStoryScopeForGrouping(
    node: MemoryNodeStoryScopeInput,
): MemoryNodeStoryScopeResolution {
    const declared = node.storyScope;
    const refs = Array.isArray(node.sourceRefs) ? node.sourceRefs : [];
    const refScopes: MemoryStoryScope[] = [];
    if (node.epistemic && !declared && refs.length === 0) {
        return { status: 'legacy_story_unresolved' };
    }
    if (!declared && refs.length === 0) {
        if (node.legacyStoryScopeStatus === 'confirmed_general'
            && node.legacyStoryScopeReviewFingerprint === buildLegacyStoryScopeReviewFingerprint(node)) {
            return { status: 'unclassified' };
        }
        if (node.legacyStoryScopeStatus === 'confirmed_story'
            || (node.legacyStoryScopeStatus === 'confirmed_general'
                && node.legacyStoryScopeReviewFingerprint !== buildLegacyStoryScopeReviewFingerprint(node))) {
            return { status: 'legacy_story_unresolved' };
        }
    }

    for (const ref of refs) {
        if (!ref || ref.kind !== 'story_theater'
            || typeof ref.storyId !== 'string' || !ref.storyId.trim()
            || typeof ref.generationId !== 'string' || !ref.generationId.trim()
            || typeof ref.branchId !== 'string' || !ref.branchId.trim()) return { status: 'invalid' };
        refScopes.push({
            storyId: ref.storyId,
            generationId: ref.generationId,
            branchId: ref.branchId,
            confidence: 'source_verified',
        });
    }

    if (declared) {
        if (![declared.storyId, declared.generationId, declared.branchId]
            .every(value => typeof value === 'string' && value.trim())) return { status: 'invalid' };
        if (refScopes.some(scope => !canShareMemoryStoryScope(declared, scope))) return { status: 'invalid' };
        return { status: 'resolved', scope: { ...declared } };
    }

    if (!refScopes.length) {
        return hasExplicitLegacyStoryScopeMarker(node.tags, node.content)
            ? { status: 'legacy_story_unresolved' }
            : { status: 'unclassified' };
    }
    const first = refScopes[0];
    if (refScopes.some(scope => !canShareMemoryStoryScope(first, scope))) return { status: 'invalid' };
    return { status: 'resolved', scope: first };
}

/** Compare full node lineage, not only the optional storyScope field. */
export function canShareMemoryNodeStoryScope(
    left: MemoryNodeStoryScopeInput,
    right: MemoryNodeStoryScopeInput,
): boolean {
    const a = resolveMemoryNodeStoryScopeForGrouping(left);
    const b = resolveMemoryNodeStoryScopeForGrouping(right);
    if (a.status === 'invalid' || b.status === 'invalid'
        || a.status === 'legacy_story_unresolved' || b.status === 'legacy_story_unresolved') return false;
    if (a.status === 'unclassified' || b.status === 'unclassified') {
        return a.status === 'unclassified' && b.status === 'unclassified';
    }
    return canShareMemoryStoryScope(a.scope, b.scope);
}

/** Compare a node's complete provenance with an EventBox container's declared scope. */
export function canShareMemoryStoryScopeWithNode(
    boxScope: MemoryStoryScope | undefined,
    node: MemoryNodeStoryScopeInput,
): boolean {
    const resolved = resolveMemoryNodeStoryScopeForGrouping(node);
    if (resolved.status === 'invalid' || resolved.status === 'legacy_story_unresolved') return false;
    if (resolved.status === 'unclassified') return !boxScope;
    return Boolean(boxScope && canShareMemoryStoryScope(boxScope, resolved.scope));
}

export interface EventBoxStoryScopeAudit {
    status:
        | 'legacy_unclassified'
        | 'consistent'
        | 'mixed_classification'
        | 'mixed_scope'
        | 'invalid_node_provenance'
        | 'legacy_story_unresolved'
        | 'box_scope_mismatch'
        | 'missing_members';
    memberCount: number;
    scopedMemoryIds: string[];
    unclassifiedMemoryIds: string[];
    invalidMemoryIds: string[];
    legacyStoryUnresolvedMemoryIds: string[];
    missingMemoryIds: string[];
    resolvedScope?: MemoryStoryScope;
}

/**
 * Missing legacy IDs can be tolerated only for an unscoped legacy box whose
 * surviving rows are all unclassified. Missing rows are not rendered; any known
 * scoped/invalid member or declared box scope keeps the operation blocked.
 */
export function canContinueEventBoxScopeOperation(
    boxScope: MemoryStoryScope | undefined,
    audit: EventBoxStoryScopeAudit,
): boolean {
    if (audit.status === 'legacy_unclassified' || audit.status === 'consistent') return true;
    return audit.status === 'missing_members'
        && !boxScope
        && audit.scopedMemoryIds.length === 0
        && audit.invalidMemoryIds.length === 0
        && audit.legacyStoryUnresolvedMemoryIds.length === 0;
}

/** Read-only audit; never modifies an EventBox or any MemoryNode. */
export function auditEventBoxStoryScopes(
    box: {
        storyScope?: MemoryStoryScope;
        liveMemoryIds: string[];
        archivedMemoryIds: string[];
        summaryNodeId?: string | null;
        summaryCoveredMemoryIds?: string[];
    },
    members: readonly (Pick<MemoryNode, 'id'> & MemoryNodeStoryScopeInput)[],
): EventBoxStoryScopeAudit {
    const expectedIds = [...new Set([
        ...(box.liveMemoryIds || []),
        ...(box.archivedMemoryIds || []),
        ...(box.summaryNodeId ? [box.summaryNodeId] : []),
        ...(box.summaryCoveredMemoryIds || []),
    ])];
    const byId = new Map(members.map(member => [member.id, member]));
    const missingMemoryIds = expectedIds.filter(id => !byId.has(id));
    const scopedMemoryIds: string[] = [];
    const unclassifiedMemoryIds: string[] = [];
    const invalidMemoryIds: string[] = [];
    const legacyStoryUnresolvedMemoryIds: string[] = [];
    const scopes = new Map<string, MemoryStoryScope>();

    for (const id of expectedIds) {
        const member = byId.get(id);
        if (!member) continue;
        const resolution = resolveMemoryNodeStoryScopeForGrouping(member);
        if (resolution.status === 'invalid') invalidMemoryIds.push(id);
        else if (resolution.status === 'legacy_story_unresolved') legacyStoryUnresolvedMemoryIds.push(id);
        else if (resolution.status === 'unclassified') unclassifiedMemoryIds.push(id);
        else {
            scopedMemoryIds.push(id);
            const key = JSON.stringify([
                resolution.scope.storyId, resolution.scope.generationId, resolution.scope.branchId,
            ]);
            scopes.set(key, resolution.scope);
        }
    }

    const base = {
        memberCount: expectedIds.length,
        scopedMemoryIds,
        unclassifiedMemoryIds,
        invalidMemoryIds,
        legacyStoryUnresolvedMemoryIds,
        missingMemoryIds,
    };
    if (invalidMemoryIds.length) return { ...base, status: 'invalid_node_provenance' };
    if (legacyStoryUnresolvedMemoryIds.length) return { ...base, status: 'legacy_story_unresolved' };
    if (scopes.size > 1) return { ...base, status: 'mixed_scope' };
    if (scopedMemoryIds.length && unclassifiedMemoryIds.length) return { ...base, status: 'mixed_classification' };
    if (missingMemoryIds.length) return { ...base, status: 'missing_members' };

    const resolvedScope = scopes.values().next().value as MemoryStoryScope | undefined;
    if (!resolvedScope && !box.storyScope) return { ...base, status: 'legacy_unclassified' };
    if (!resolvedScope || !box.storyScope || !canShareMemoryStoryScope(box.storyScope, resolvedScope)) {
        return { ...base, status: 'box_scope_mismatch' };
    }
    return { ...base, status: 'consistent', resolvedScope };
}

/** Coarse visibility for containers; member nodes still pass the full source/revision gate. */
export function restrictLegacySharedRecallScope(
    scope?: MemoryStoryRecallScope,
): MemoryStoryRecallScope | undefined {
    if (!scope || scope.sharedWorldlines !== true) return scope;
    return { ...scope, sharedWorldlines: false };
}

export function canRecallMemoryStoryContainerScope(
    requested?: MemoryStoryRecallScope,
    candidate?: MemoryStoryScope,
): boolean {
    if (!requested) return !candidate;
    if (!candidate) return false;
    if (!requested.storyId || !requested.generationId || !requested.branchId
        || !candidate.storyId || !candidate.generationId || !candidate.branchId) return false;
    if (requested.storyId !== candidate.storyId) return false;
    if (requested.sharedWorldlines === true) return true;
    if (requested.generationId !== candidate.generationId) return false;
    return candidate.branchId === requested.branchId
        || (requested.allowedBranchIds || []).includes(candidate.branchId);
}

/**
 * Keep vector ranking inside the active story scope.
 *
 * This must run BEFORE vectorSearch applies its topK limit. Filtering the
 * returned topK afterwards lets high-similarity sibling branches or other
 * generations consume candidate slots and hide valid memories.
 *
 * The node list is the authoritative source for scope and lifecycle state;
 * vectors only provide the derived ranking index.
 */
export function filterMemoryVectorsForStoryRecallScope(
    vectors: MemoryVector[],
    nodes: Pick<MemoryNode, 'id' | 'embedded' | 'archived' | 'storyScope' | 'sourceRefs'>[],
    requested: MemoryStoryRecallScope,
): MemoryVector[] {
    const eligibleMemoryIds = new Set(
        nodes
            .filter(node => node.embedded && !node.archived)
            .filter(node => canRecallMemoryStoryScope(requested, node.storyScope, node.sourceRefs))
            .map(node => node.id),
    );
    return vectors.filter(vector => eligibleMemoryIds.has(vector.memoryId));
}


function readMessageStoryScope(message: Pick<Message, 'metadata'>): MemoryStoryScope | undefined {
    if (message.metadata?.source !== 'story_theater_memory') return undefined;
    const value = message.metadata?.memoryStoryScope;
    if (!value || typeof value !== 'object') return undefined;
    if (value.confidence !== 'user_confirmed' && value.confidence !== 'source_verified') return undefined;
    if (typeof value.storyId !== 'string' || !value.storyId.trim()
        || typeof value.generationId !== 'string' || !value.generationId.trim()
        || typeof value.branchId !== 'string' || !value.branchId.trim()) return undefined;
    return {
        storyId: value.storyId,
        ...(typeof value.storyLabel === 'string' ? { storyLabel: value.storyLabel } : {}),
        generationId: value.generationId,
        ...(typeof value.generationLabel === 'string' ? { generationLabel: value.generationLabel } : {}),
        branchId: value.branchId,
        confidence: value.confidence,
    } as MemoryStoryScope;
}

/**
 * Keep message order but split whenever the confirmed story scope changes.
 * Ordinary messages and legacy mirrors form their own unclassified groups.
 */
export function groupMessagesByMemoryStoryScope<T extends Pick<Message, 'metadata'>>(messages: T[]): T[][] {
    const groups: T[][] = [];
    let currentKey: string | null = null;
    for (const message of messages) {
        const scope = readMessageStoryScope(message);
        const key = scope
            ? JSON.stringify([scope.storyId, scope.generationId, scope.branchId])
            : 'unclassified';
        if (key !== currentKey) {
            groups.push([]);
            currentKey = key;
        }
        groups[groups.length - 1].push(message);
    }
    return groups;
}

/**
 * Assign a scope only when every input message belongs to the exact same
 * user-confirmed narrative scope. Mixed, legacy, or ordinary chat batches stay
 * unclassified rather than inheriting whichever world happened to be last.
 */
export function resolveMemoryStoryScopeFromMessages(messages: Pick<Message, 'metadata'>[]): MemoryStoryScope | undefined {
    if (messages.length === 0) return undefined;
    const scopes = messages.map(readMessageStoryScope);
    const first = scopes[0];
    if (!first || scopes.some(scope => !scope || !canShareMemoryStoryScope(first, scope))) return undefined;
    return { ...first };
}


/**
 * Retrieval may include an explicitly permitted ancestor branch, but never a
 * sibling branch. Event-box binding continues to use canShareMemoryStoryScope
 * and therefore remains exact-branch only.
 */
export function canRecallMemoryStoryScope(
    requested?: MemoryStoryRecallScope,
    candidate?: MemoryStoryScope,
    sourceRefs?: MemoryNode['sourceRefs'],
): boolean {
    if (!requested) return !candidate && (!Array.isArray(sourceRefs) || sourceRefs.length === 0);
    if (!candidate) return false;
    const required = [requested.storyId, requested.generationId, requested.branchId,
        candidate.storyId, candidate.generationId, candidate.branchId];
    if (required.some(value => typeof value !== 'string' || !value.trim())) return false;
    if (requested.storyId !== candidate.storyId) return false;

    const isCurrentBranch = candidate.branchId === requested.branchId;
    const allowedAncestors = new Set(requested.allowedBranchIds || []);
    const isAncestor = allowedAncestors.has(candidate.branchId);

    // Rerolls preserve the message floor but increment its source revision.
    // Current-branch and ancestor memories must match the exact revision visible
    // in this branch's copied message history; legacy unversioned refs fail closed.
    if (requested.activeSourceRevisions && (isCurrentBranch || isAncestor)) {
        if (!Array.isArray(sourceRefs) || sourceRefs.length === 0) return false;
        for (const source of sourceRefs) {
            if (source.kind !== 'story_theater' || !source.originBranchId
                || !Number.isSafeInteger(source.originMessageId) || source.originMessageId <= 0
                || !Number.isSafeInteger(source.sourceRevision) || Number(source.sourceRevision) < 1) return false;
            const revisionKey = JSON.stringify([source.originBranchId, source.originMessageId]);
            const activeRevision = requested.activeSourceRevisions[revisionKey];
            if (!Number.isSafeInteger(activeRevision) || Number(activeRevision) !== Number(source.sourceRevision)) return false;
        }
    }

    // Ancestors are never granted wholesale access: every source floor must be
    // stable and fall within a verified original-branch cutoff from the fork.
    if (isAncestor) {
        if (!Array.isArray(sourceRefs) || sourceRefs.length === 0) return false;
        const allowedOriginKeys = new Set(requested.ancestorOriginKeys || []);
        if (!allowedOriginKeys.size || !sourceRefs.every(source => {
            if (source.kind !== 'story_theater' || source.storyId !== requested.storyId
                || source.originConfidence !== 'stable' || !source.originBranchId
                || !Number.isSafeInteger(source.originMessageId) || source.originMessageId <= 0) return false;
            const key = storyFloorOriginKey(source.storyId, {
                originMessageId: source.originMessageId,
                originBranchId: source.originBranchId,
                confidence: 'stable',
            });
            return !!key && allowedOriginKeys.has(key);
        })) return false;
    }

    // Story-wide opt-in can include sibling branches and generations, but it
    // does not bypass the verified cutoff when reading an ancestor branch.
    if (requested.sharedWorldlines === true) return true;
    if (requested.generationId !== candidate.generationId) return false;
    return isCurrentBranch || isAncestor;
}


/**
 * Build a fail-closed recall boundary for one independent Story Theater entry.
 * Ancestors are admitted only when the active child carries a verified fork
 * origin-key snapshot. Missing story identity means no recall scope is granted.
 */
export function buildStoryTheaterRecallScope(
    entry: StoryTheaterEntry,
    familyEntries: StoryTheaterEntry[],
    activeMessages: Message[] = [],
    allowCharacterMemoryWrite = false,
): MemoryStoryRecallScope | undefined {
    if (entry.writesToCharacterMemory && !allowCharacterMemoryWrite) return undefined;
    const identity = entry.memoryIdentity;
    if (!identity?.storyId?.trim() || !identity.generationId?.trim()) return undefined;

    const byId = new Map(familyEntries.map(item => [item.id, item]));
    const ancestorBranchIds = new Set<string>();
    const ancestorVisited = new Set([entry.id]);
    let ancestorCursor: StoryTheaterEntry | undefined = entry;
    while (ancestorCursor?.branch?.parentId) {
        const parentId = ancestorCursor.branch.parentId;
        if (ancestorVisited.has(parentId)) break;
        ancestorVisited.add(parentId);
        ancestorBranchIds.add(parentId);
        ancestorCursor = byId.get(parentId);
        if (!ancestorCursor) break;
    }
    const allowedBranchIds: string[] = [];
    const visited = new Set([entry.id]);
    const ancestorOriginKeys = new Set<string>();
    let current: StoryTheaterEntry | undefined = entry;
    while (current?.branch?.parentId) {
        const parentId = current.branch.parentId;
        if (visited.has(parentId)) break;
        const verifiedOriginKeys = current.branch.forkOriginKeys || [];
        // Old branches without verifiable origin identities do not inherit
        // ancestor recall permission by guesswork.
        if (!verifiedOriginKeys.length) break;
        allowedBranchIds.push(parentId);
        visited.add(parentId);
        verifiedOriginKeys.forEach(key => ancestorOriginKeys.add(key));
        current = byId.get(parentId);
    }

    const sharedBranchIds = entry.memoryRecallMode === 'shared_story'
        ? familyEntries.filter(item => item.id !== entry.id
            && item.memoryIdentity?.storyId === identity.storyId
            && item.memoryIdentity?.generationId === identity.generationId
            && !ancestorBranchIds.has(item.id))
            .map(item => item.id)
        : [];
    const sharedBranchAncestorCutoffs = Object.fromEntries(sharedBranchIds.map(branchId => {
        const sharedEntry = byId.get(branchId);
        return [branchId, sharedEntry ? buildStoryTheaterAncestorCutoffs(sharedEntry, familyEntries) : {}];
    }));
    const revisionBranchIds = new Set([entry.id, ...sharedBranchIds]);
    const activeSourceRevisions: Record<string, number> = {};
    for (const message of activeMessages) {
        const ownerBranchId = typeof message.metadata?.theaterId === 'string' ? message.metadata.theaterId : '';
        if (message.groupId || message.metadata?.source !== 'story_theater'
            || !revisionBranchIds.has(ownerBranchId)) continue;
        const revision = Number(message.metadata?.theaterRevision);
        if (!Number.isSafeInteger(revision) || revision < 1) continue;
        const originBranchId = typeof message.metadata?.theaterOriginBranchId === 'string'
            ? message.metadata.theaterOriginBranchId : entry.id;
        const originMessageId = Number.isSafeInteger(message.metadata?.theaterOriginMessageId)
            ? Number(message.metadata?.theaterOriginMessageId) : message.id;
        if (!originBranchId || !Number.isSafeInteger(originMessageId) || originMessageId <= 0) continue;
        const pairKey = JSON.stringify([originBranchId, originMessageId]);
        const branchKey = JSON.stringify([ownerBranchId, originBranchId, originMessageId]);
        activeSourceRevisions[branchKey] = revision;
        if (ownerBranchId === entry.id) activeSourceRevisions[pairKey] = revision;
    }

    return {
        storyId: identity.storyId,
        storyLabel: identity.storyLabel,
        generationId: identity.generationId,
        generationLabel: identity.generationLabel,
        branchId: entry.id,
        confidence: 'user_confirmed',
        allowedBranchIds,
        ancestorOriginKeys: [...ancestorOriginKeys],
        sharedWorldlines: entry.memoryRecallMode === 'shared_story',
        sharedBranchIds,
        sharedBranchAncestorCutoffs,
        activeSourceRevisions,
    };
}

/**
 * Restrict a participant's Story recall to the active branch.
 *
 * sealed/custom modes may read memories acquired inside this branch, but do not
 * inherit mainline floors or sibling/shared branches. Identity resolution may
 * still use the fork snapshot; memory visibility does not.
 */
export function restrictStoryRecallScopeForParticipant(
    scope: MemoryStoryRecallScope,
    memoryMode: 'retain' | 'sealed' | 'custom',
): MemoryStoryRecallScope {
    if (memoryMode === 'retain') return scope;
    return {
        ...scope,
        allowedBranchIds: [],
        ancestorOriginKeys: [],
        sharedWorldlines: false,
        sharedBranchIds: [],
        sharedBranchAncestorCutoffs: {},
    };
}

/** Per-ancestor source-floor cutoffs for the epistemic gate; never infer them from names or dates. */
export function buildStoryTheaterAncestorCutoffs(
    entry: StoryTheaterEntry,
    familyEntries: StoryTheaterEntry[],
): Record<string, number> {
    const byId = new Map(familyEntries.map(item => [item.id, item]));
    const cutoffs: Record<string, number> = {};
    const visited = new Set([entry.id]);
    let current: StoryTheaterEntry | undefined = entry;
    while (current?.branch?.parentId) {
        const parentId = current.branch.parentId;
        const forkFloor = current.branch.forkFloorOrdinal;
        if (visited.has(parentId) || typeof forkFloor !== 'number' || !Number.isSafeInteger(forkFloor) || forkFloor < 0) break;
        if (!(current.branch.forkOriginKeys || []).length) break;
        visited.add(parentId);
        cutoffs[parentId] = forkFloor;
        current = byId.get(parentId);
        if (!current) break;
    }
    return cutoffs;
}

/** Holder-specific mirror history. Unknown audience, unscoped legacy rows and sibling branches are never inferred as knowledge. */
export function filterStoryMessagesForCharacter(
    messages: Message[],
    requested: MemoryStoryRecallScope | undefined,
    characterId: string,
): Message[] {
    if (!requested || !characterId) return [];
    const allowedAncestors = new Set(requested.allowedBranchIds || []);
    const allowedOriginKeys = new Set(requested.ancestorOriginKeys || []);
    const validAcquisitions = new Set(['participant', 'seen', 'heard', 'overheard', 'reported', 'inferred']);
    return messages.filter(message => {
        const metadata = message.metadata;
        if (message.groupId || metadata?.source !== 'story_theater_memory') return false;
        const scope = metadata.memoryStoryScope;
        if (!scope || scope.storyId !== requested.storyId
            || scope.generationId !== requested.generationId
            || typeof scope.branchId !== 'string') return false;
        const audience = metadata.theaterKnowledgeAudience;
        const acquisition = metadata.theaterKnowledgeAcquisition;
        if (!validAcquisitions.has(String(acquisition))) return false;
        const recipientIds = Array.isArray(metadata.theaterKnowledgeRecipientCharacterIds)
            ? metadata.theaterKnowledgeRecipientCharacterIds.filter((id: unknown): id is string => typeof id === 'string')
            : [];
        if (audience !== 'public_story' && !(audience === 'recipients' && recipientIds.includes(characterId))) return false;

        const isCurrent = scope.branchId === requested.branchId;
        const isSharedSibling = requested.sharedWorldlines === true
            && (requested.sharedBranchIds || []).includes(scope.branchId);
        if (isSharedSibling && audience !== 'public_story') return false;
        if (!isCurrent && !allowedAncestors.has(scope.branchId) && !isSharedSibling) return false;
        const revision = Number(metadata.theaterRevision);
        const originBranchId = typeof metadata.theaterOriginBranchId === 'string'
            ? metadata.theaterOriginBranchId : scope.branchId;
        const originMessageId = Number.isSafeInteger(metadata.theaterOriginMessageId)
            ? Number(metadata.theaterOriginMessageId) : Number(metadata.theaterCentralId);
        if (requested.activeSourceRevisions) {
            const key = isSharedSibling
                ? JSON.stringify([scope.branchId, originBranchId, originMessageId])
                : JSON.stringify([originBranchId, originMessageId]);
            if (!Number.isSafeInteger(revision) || revision < 1
                || requested.activeSourceRevisions[key] !== revision) return false;
        }
        if (isCurrent) return true;
        if (metadata.theaterOriginConfidence !== 'stable'
            || typeof metadata.theaterOriginBranchId !== 'string'
            || !Number.isSafeInteger(metadata.theaterOriginMessageId)) return false;
        if (isSharedSibling) {
            const sourceFloor = Number(metadata.theaterOriginFloor);
            if (!Number.isSafeInteger(sourceFloor) || sourceFloor < 1) return false;
            const siblingCutoff = requested.sharedBranchAncestorCutoffs?.[scope.branchId]?.[originBranchId];
            if (siblingCutoff !== undefined) return sourceFloor <= siblingCutoff;
            return originBranchId === scope.branchId
                || originBranchId === requested.branchId
                || (requested.sharedBranchIds || []).includes(originBranchId);
        }
        const key = storyFloorOriginKey(requested.storyId, {
            originMessageId: Number(metadata.theaterOriginMessageId),
            originBranchId: metadata.theaterOriginBranchId,
            confidence: 'stable',
        });
        return !!key && allowedOriginKeys.has(key);
    });
}

/** Only explicitly public_story mirror floors may enter a shared multi-character request. */
export function filterStoryMessagesForSharedScene(
    messages: Message[],
    requested?: MemoryStoryRecallScope,
): Message[] {
    if (!requested) return [];
    const allowedAncestors = new Set(requested.allowedBranchIds || []);
    const allowedOriginKeys = new Set(requested.ancestorOriginKeys || []);
    const validAcquisitions = new Set(['participant', 'seen', 'heard', 'overheard', 'reported', 'inferred']);
    return messages.filter(message => {
        const metadata = message.metadata;
        if (message.groupId || metadata?.source !== 'story_theater_memory'
            || metadata?.theaterKnowledgeAudience !== 'public_story'
            || !validAcquisitions.has(String(metadata.theaterKnowledgeAcquisition))) return false;
        const scope = metadata.memoryStoryScope;
        if (!scope || scope.storyId !== requested.storyId
            || scope.generationId !== requested.generationId
            || typeof scope.branchId !== 'string') return false;
        const isCurrent = scope.branchId === requested.branchId;
        const isSharedSibling = requested.sharedWorldlines === true
            && (requested.sharedBranchIds || []).includes(scope.branchId);
        if (!isCurrent && !allowedAncestors.has(scope.branchId) && !isSharedSibling) return false;

        const revision = Number(metadata.theaterRevision);
        const originBranchId = typeof metadata.theaterOriginBranchId === 'string'
            ? metadata.theaterOriginBranchId : scope.branchId;
        const originMessageId = Number.isSafeInteger(metadata.theaterOriginMessageId)
            ? Number(metadata.theaterOriginMessageId) : Number(metadata.theaterCentralId);
        if (requested.activeSourceRevisions) {
            const key = isSharedSibling
                ? JSON.stringify([scope.branchId, originBranchId, originMessageId])
                : JSON.stringify([originBranchId, originMessageId]);
            if (!Number.isSafeInteger(revision) || revision < 1
                || requested.activeSourceRevisions[key] !== revision) return false;
        }
        if (isCurrent) return true;

        if (metadata.theaterOriginConfidence !== 'stable'
            || typeof metadata.theaterOriginBranchId !== 'string'
            || !Number.isSafeInteger(metadata.theaterOriginMessageId)) return false;
        if (isSharedSibling) {
            const sourceFloor = Number(metadata.theaterOriginFloor);
            if (!Number.isSafeInteger(sourceFloor) || sourceFloor < 1) return false;
            const siblingCutoff = requested.sharedBranchAncestorCutoffs?.[scope.branchId]?.[originBranchId];
            if (siblingCutoff !== undefined) return sourceFloor <= siblingCutoff;
            return originBranchId === scope.branchId
                || originBranchId === requested.branchId
                || (requested.sharedBranchIds || []).includes(originBranchId);
        }
        const key = storyFloorOriginKey(requested.storyId, {
            originMessageId: Number(metadata.theaterOriginMessageId),
            originBranchId: metadata.theaterOriginBranchId,
            confidence: 'stable',
        });
        return !!key && allowedOriginKeys.has(key);
    });
}
