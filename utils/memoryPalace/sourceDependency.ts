import type { MemoryNode, MemorySourceRef } from './types';

/**
 * IndexedDB multiEntry lookup key for a source floor.
 *
 * Revision is intentionally excluded: when a floor is edited or rerolled,
 * invalidation must find memories derived from every prior revision.
 */
export function memorySourceDependencyKey(
    ref: Pick<MemorySourceRef, 'kind' | 'storyId' | 'branchId' | 'messageId'>,
): string | null {
    if (!ref || typeof ref !== 'object' || ref.kind !== 'story_theater'
        || typeof ref.storyId !== 'string' || !ref.storyId
        || typeof ref.branchId !== 'string' || !ref.branchId
        || !Number.isSafeInteger(ref.messageId) || ref.messageId <= 0) return null;
    return JSON.stringify([ref.kind, ref.storyId, ref.branchId, ref.messageId]);
}

/** Canonicalize the derived index field on every MemoryNode write path. */
export function withMemorySourceDependencyKeys<T extends Pick<MemoryNode, 'sourceRefs'>>(
    node: T,
): T & { sourceDependencyKeys: string[] } {
    const keys = [...new Set((Array.isArray(node.sourceRefs) ? node.sourceRefs : [])
        .filter((ref): ref is MemorySourceRef => Boolean(ref && typeof ref === 'object'))
        .map(ref => memorySourceDependencyKey(ref))
        .filter((key): key is string => Boolean(key)))].sort();
    return { ...node, sourceDependencyKeys: keys };
}
