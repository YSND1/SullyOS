import type { Message } from '../../types';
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
    nodes: Pick<MemoryNode, 'id' | 'embedded' | 'archived' | 'storyScope'>[],
    requested: MemoryStoryRecallScope,
): MemoryVector[] {
    const eligibleMemoryIds = new Set(
        nodes
            .filter(node => node.embedded && !node.archived)
            .filter(node => canRecallMemoryStoryScope(requested, node.storyScope))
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
): boolean {
    if (!requested) return true;
    if (!candidate) return false;
    const required = [requested.storyId, requested.generationId, requested.branchId,
        candidate.storyId, candidate.generationId, candidate.branchId];
    if (required.some(value => typeof value !== 'string' || !value.trim())) return false;
    if (requested.storyId !== candidate.storyId) return false;
    // One character can accumulate experiences across every branch and life
    // generation. Source facts remain tagged with their original worldline;
    // this flag only makes them eligible for recall in the same story family.
    if (requested.sharedWorldlines === true) return true;
    if (requested.generationId !== candidate.generationId) return false;
    const allowed = new Set([requested.branchId, ...(requested.allowedBranchIds || [])]);
    return allowed.has(candidate.branchId);
}
