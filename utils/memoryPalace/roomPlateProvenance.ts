import type { PlateEntry } from './types';

export interface RoomPlateProvenanceOptions {
    /** Sources invalidated by hard deletion or story-floor supersession. */
    invalidatedSourceIds?: ReadonlySet<string>;
    /** When supplied, only these sources are accepted (same-character, live nodes). */
    validSourceIds?: ReadonlySet<string>;
}

export interface RoomPlateProvenanceResult {
    entries: PlateEntry[];
    changed: boolean;
    removedEntries: number;
    prunedSourceIds: number;
}

/**
 * Reconcile tracked RoomPlate provenance without discarding independently
 * supported facts. A tracked source list is an OR-set of supporting sources:
 * remove invalid IDs, retain the entry while at least one support survives.
 *
 * Missing sourceMemoryIds is legacy/unknown provenance and is preserved as
 * unknown. An explicit empty list is not legacy provenance and cannot support
 * a durable entry, so it is removed.
 *
 * This helper only checks source liveness/ownership. It does not decide whether
 * a rewritten claim is still semantically supported by its old evidence; that
 * claim-to-source decision belongs in the consolidation merge layer.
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
