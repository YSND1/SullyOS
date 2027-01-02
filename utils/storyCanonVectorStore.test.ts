import { afterEach, describe, expect, it } from 'vitest';
import type { StoryCanonVector, StoryTheaterEntry } from '../types';
import { DB } from './db';

let storyId: string | undefined;

function vector(
    recordId: string,
    chunkIndex: number,
    value: number,
    story: string,
    recordVersion = 1,
): StoryCanonVector {
    return {
        id: `${story}:${recordId}:v${recordVersion}:c${chunkIndex}`,
        storyId: story,
        recordId,
        recordVersion,
        chunkIndex,
        chunkCount: 1,
        contentHash: `fingerprint-${recordId}-v${recordVersion}`,
        model: 'test-embedding',
        dimensions: 2,
        vector: [value, 1 - value],
        createdAt: 100 + chunkIndex,
    };
}

afterEach(async () => {
    if (storyId) await DB.deleteStoryTheater(storyId);
    storyId = undefined;
});

describe('Story Canon vector store', () => {
    it('replaces only one Canon record index and preserves other records', async () => {
        storyId = `canon-vector-store-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        await DB.saveStoryTheater({ id: storyId } as StoryTheaterEntry);

        const oldChunks = [vector('rule-1', 0, 0.1, storyId), vector('rule-1', 1, 0.2, storyId)];
        const otherRecord = vector('rule-2', 0, 0.3, storyId);
        await DB.replaceStoryCanonVectors(storyId, 'rule-1', oldChunks);
        await DB.replaceStoryCanonVectors(storyId, 'rule-2', [otherRecord]);

        const replacement = vector('rule-1', 0, 0.9, storyId, 2);
        await DB.replaceStoryCanonVectors(storyId, 'rule-1', [replacement]);

        const rows = await DB.getStoryCanonVectors(storyId);
        expect(rows.filter(row => row.recordId === 'rule-1')).toEqual([replacement]);
        expect(rows.filter(row => row.recordId === 'rule-2')).toEqual([otherRecord]);
    });

    it('rejects vectors whose story or record ownership does not match the replacement key', async () => {
        storyId = `canon-vector-owner-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        await DB.saveStoryTheater({ id: storyId } as StoryTheaterEntry);
        const foreign = vector('different-record', 0, 0.5, storyId);
        await expect(DB.replaceStoryCanonVectors(storyId, 'expected-record', [foreign]))
            .rejects.toThrow('数据无效');
        expect(await DB.getStoryCanonVectors(storyId)).toEqual([]);
    });

    it('removes all derived Canon vectors when the Story Theater family is deleted', async () => {
        storyId = `canon-vector-delete-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        await DB.saveStoryTheater({ id: storyId } as StoryTheaterEntry);
        await DB.replaceStoryCanonVectors(storyId, 'rule-1', [vector('rule-1', 0, 0.4, storyId)]);
        expect(await DB.getStoryCanonVectors(storyId)).toHaveLength(1);

        await DB.deleteStoryTheater(storyId);
        expect(await DB.getStoryCanonVectors(storyId)).toEqual([]);
        storyId = undefined;
    });
});
