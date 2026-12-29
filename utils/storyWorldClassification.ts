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

export function matchesWorldPrimaryCategory(world: { categoryId?: string | null } | undefined, filter: WorldPrimaryCategoryFilter, categories: readonly WorldPrimaryCategoryDefinition[]): boolean {
    if (filter === 'all') return true;
    return resolveWorldPrimaryCategoryId(world?.categoryId, categories) === filter;
}
