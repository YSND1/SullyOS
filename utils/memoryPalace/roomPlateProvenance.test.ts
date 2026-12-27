import { describe, expect, it } from 'vitest';
import { reconcileRoomPlateProvenance } from './roomPlateProvenance';
import type { PlateEntry } from './types';

const entry = (id: string, sourceMemoryIds?: string[]): PlateEntry => ({
    id,
    text: id,
    firstLearnedAt: 1,
    updatedAt: 1,
    sourceCount: 1,
    ...(sourceMemoryIds === undefined ? {} : { sourceMemoryIds }),
});

describe('reconcileRoomPlateProvenance', () => {
    it('keeps a fact when one of multiple independent supporting sources survives', () => {
        const result = reconcileRoomPlateProvenance(
            [entry('mixed', ['invalid', 'safe'])],
            { invalidatedSourceIds: new Set(['invalid']) },
        );
        expect(result.entries).toEqual([entry('mixed', ['safe'])]);
        expect(result.changed).toBe(true);
        expect(result.removedEntries).toBe(0);
        expect(result.prunedSourceIds).toBe(1);
    });

    it('removes a fact only when every tracked source is invalidated', () => {
        const result = reconcileRoomPlateProvenance(
            [entry('single', ['a']), entry('mixed', ['a', 'b'])],
            { invalidatedSourceIds: new Set(['a', 'b']) },
        );
        expect(result.entries).toEqual([]);
        expect(result.removedEntries).toBe(2);
    });

    it('preserves legacy unknown provenance without treating it as verified', () => {
        const legacy = entry('legacy');
        const result = reconcileRoomPlateProvenance([legacy], { validSourceIds: new Set() });
        expect(result.entries).toEqual([legacy]);
        expect(result.changed).toBe(false);
    });

    it('rejects explicit empty and cross-character or otherwise invalid tracked sources', () => {
        const result = reconcileRoomPlateProvenance(
            [entry('empty', []), entry('foreign', ['foreign']), entry('safe', ['safe'])],
            { validSourceIds: new Set(['safe']) },
        );
        expect(result.entries.map(item => item.id)).toEqual(['safe']);
        expect(result.removedEntries).toBe(2);
    });

    it('deduplicates surviving source IDs', () => {
        const result = reconcileRoomPlateProvenance(
            [entry('duplicate', ['safe', 'safe'])],
            { validSourceIds: new Set(['safe']) },
        );
        expect(result.entries[0].sourceMemoryIds).toEqual(['safe']);
        expect(result.changed).toBe(true);
    });
});
