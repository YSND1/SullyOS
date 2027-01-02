import type { PlateEntry } from './types';

export interface RoomPlateProvenanceOptions {
    invalidatedSourceIds?: ReadonlySet<string>;
    validSourceIds?: ReadonlySet<string>;
}

export interface RoomPlateProvenanceResult {
    entries: PlateEntry[];
    changed: boolean;
    removedEntries: number;
    prunedSourceIds: number;
}

/**
 * Reconcile tracked source IDs without discarding independently supported facts.
 * Missing provenance is legacy/unknown and is preserved; an explicit empty list
 * has no support and is removed. Semantic claim-to-source validation belongs to
 * the consolidation layer, not this liveness/ownership helper.
 */
export function reconcileRoomPlateProvenance(
    entries: PlateEntry[],
    options: RoomPlateProvenanceOptions,
): RoomPlateProvenanceResult {
    const invalidated = options.invalidatedSourceIds;
    const valid = options.validSourceIds;
    const result: PlateEntry[] = [];
    let changed = false;
    let removedEntries = 0;
    let prunedSourceIds = 0;

    for (const entry of entries) {
        if (!Array.isArray(entry.sourceMemoryIds)) {
            result.push(entry);
            continue;
        }
        const original = entry.sourceMemoryIds;
        const normalized = [...new Set(original.filter((id): id is string =>
            typeof id === 'string' && id.length > 0,
        ))];
        const surviving = normalized.filter(id =>
            (!invalidated || !invalidated.has(id))
            && (!valid || valid.has(id)),
        );
        prunedSourceIds += original.length - surviving.length;
        if (surviving.length === 0) {
            changed = true;
            removedEntries += 1;
            continue;
        }
        const same = original.length === surviving.length
            && original.every((id, index) => id === surviving[index]);
        if (!same) changed = true;
        result.push(same ? entry : { ...entry, sourceMemoryIds: surviving });
    }
    return { entries: result, changed, removedEntries, prunedSourceIds };
}
