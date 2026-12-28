import type { MemoryNode } from './types';

/**
 * Memory Organizer separates records that can be opened at a verified source floor
 * from imported / legacy records that have no floor provenance yet. The latter are
 * still visible and editable, but must never receive an invented source reference.
 */
export function splitMemoryOrganizerNodes(nodes: MemoryNode[]): {
    sourced: MemoryNode[];
    unlinked: MemoryNode[];
} {
    const sourced: MemoryNode[] = [];
    const unlinked: MemoryNode[] = [];
    for (const node of nodes) {
        if (Array.isArray(node.sourceRefs) && node.sourceRefs.length > 0) sourced.push(node);
        else unlinked.push(node);
    }
    return { sourced, unlinked };
}

/** Match an imported / legacy memory against only metadata already present on the node. */
export function matchesMemoryOrganizerFilters(
    node: MemoryNode,
    options: { query?: string; branchId?: string; generationId?: string },
): boolean {
    const query = options.query?.trim().toLocaleLowerCase() || '';
    const branchId = options.branchId || 'all';
    const generationId = options.generationId || 'all';
    if (branchId !== 'all' && node.storyScope?.branchId !== branchId
        && !node.sourceRefs?.some(source => source.branchId === branchId)) return false;
    if (generationId !== 'all') {
        const nodeGeneration = node.storyScope?.generationId || node.sourceRefs?.find(source => source.generationId)?.generationId;
        if (generationId === 'unclassified' ? Boolean(nodeGeneration) : nodeGeneration !== generationId) return false;
    }
    if (!query) return true;
    return node.content.toLocaleLowerCase().includes(query)
        || (node.tags || []).some(tag => tag.toLocaleLowerCase().includes(query))
        || (node.storyScope?.storyId || '').toLocaleLowerCase().includes(query)
        || (node.storyScope?.storyLabel || '').toLocaleLowerCase().includes(query)
        || (node.storyScope?.branchId || '').toLocaleLowerCase().includes(query)
        || (node.sourceRefs || []).some(source =>
            source.storyId.toLocaleLowerCase().includes(query)
            || source.branchId.toLocaleLowerCase().includes(query)
            || (source.storyTime?.label || '').toLocaleLowerCase().includes(query)
        );
}

/** Apply the Organizer's active filters before projecting memories into graph mode. */
export function filterMemoryOrganizerNodes(
    nodes: MemoryNode[],
    filters: { query?: string; branchId?: string; generationId?: string },
): MemoryNode[] {
    return nodes.filter(node => matchesMemoryOrganizerFilters(node, filters));
}
