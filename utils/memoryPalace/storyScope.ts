import type { MemoryStoryScope } from './types';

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
