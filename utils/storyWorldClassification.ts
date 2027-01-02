export interface WorldPrimaryCategoryDefinition {
    id: string;
    label: string;
}

export type WorldPrimaryCategoryFilter = 'all' | 'unclassified' | string;

/** Resolve only explicit user-managed categoryId; internal world.kind is not a category. */
export function resolveWorldPrimaryCategoryId(categoryId: string | null | undefined, categories: readonly WorldPrimaryCategoryDefinition[]): string {
    if (!categoryId || categoryId === 'unclassified') return 'unclassified';
    return categories.some(category => category.id === categoryId) ? categoryId : 'unclassified';
}

/** Return true only for an explicit categoryId that was removed from the user's category catalog. Missing legacy IDs stay unclassified; world.kind is never consulted. */
export function isRemovedWorldPrimaryCategory(categoryId: string | null | undefined, categories: readonly WorldPrimaryCategoryDefinition[]): boolean {
    if (!categoryId || categoryId === 'unclassified') return false;
    return !categories.some(category => category.id === categoryId);
}

export function matchesWorldPrimaryCategory(world: { categoryId?: string | null } | undefined, filter: WorldPrimaryCategoryFilter, categories: readonly WorldPrimaryCategoryDefinition[]): boolean {
    if (filter === 'all') return true;
    return resolveWorldPrimaryCategoryId(world?.categoryId, categories) === filter;
}
