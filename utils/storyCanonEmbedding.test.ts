import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoryCanonArchive, StoryCanonRecord, StoryCanonScope, StoryTheaterEntry } from '../types';
import type { EmbeddingConfig } from './memoryPalace/types';
import * as embedding from './memoryPalace/embedding';
import { DB } from './db';
import {
    chunkStoryCanonRecord,
    indexStoryCanonRecord,
    searchStoryCanonRecords,
    storyCanonContentHash,
} from './storyCanonEmbedding';
import {
    createStoryCanonRecord,
    reviseStoryCanonRecord,
} from './storyCanon';

const config = {
    baseUrl: 'https://embedding.invalid/v1',
    apiKey: 'test-key',
    model: 'test-embedding',
} as EmbeddingConfig;

let storyId: string | undefined;

const secondLife: StoryCanonScope = {
    storyId: 'unused',
    level: 'generation',
    generationId: 'second-life',
};

async function saveCanonFamily(id: string, records: StoryCanonRecord[], updatedAt = 110): Promise<void> {
    const archive: StoryCanonArchive = {
        schema: 'sullyos.story-canon',
        version: 1,
        storyId: id,
        records,
        updatedAt,
    };
    await DB.saveStoryTheater({
        id,
        title: `Canon test ${id}`,
        premise: '',
        createdAt: 10,
        updatedAt,
        storyCanon: archive,
    } as StoryTheaterEntry);
}

async function getCanonFamily(id: string): Promise<StoryTheaterEntry> {
    const root = (await DB.getStoryTheaters()).find(entry => entry.id === id);
    if (!root) throw new Error('Canon test root missing');
    return root;
}

function makeRecord(
    id: string,
    scope: StoryCanonScope,
    reviewStatus: StoryCanonRecord['reviewStatus'] = 'user_confirmed',
): StoryCanonRecord {
    return createStoryCanonRecord({
        id,
        title: `设定 ${id}`,
        category: 'world_rule',
        content: '白塔的规则不因进入者的身份而改变。\n\n只有得到正式许可的人才能离开。',
        tags: ['白塔', '世界规则'],
        scope,
        reviewStatus,
        sourceRefs: [],
    }, 100);
}

afterEach(async () => {
    vi.restoreAllMocks();
    if (storyId) await DB.deleteStoryTheater(storyId);
    storyId = undefined;
});

describe('Story Canon vectorization and scoped semantic retrieval', () => {
    it('chunks long canon content with stable metadata and a content fingerprint', () => {
        const record = makeRecord('chunked', { ...secondLife, storyId: 'story-chunks' });
        const longRecord = {
            ...record,
            content: Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 段。${'这是白塔规则的连续说明。'.repeat(55)}`).join('\n\n'),
        };
        const chunks = chunkStoryCanonRecord(longRecord, 500);
        expect(chunks.length).toBeGreaterThan(1);
        expect(chunks.every(chunk => chunk.text.length <= 500)).toBe(true);
        expect(chunks[0].text).toContain(longRecord.title);
        expect(chunks[0].text).toContain('世界规则');
        expect(storyCanonContentHash(longRecord)).toBe(storyCanonContentHash(longRecord));
        expect(storyCanonContentHash(longRecord)).not.toBe(storyCanonContentHash({
            ...longRecord, content: longRecord.content + ' 后续修订。',
        }));
    });

    it('indexes only approved canon and filters scope before semantic ranking', async () => {
        storyId = `canon-semantic-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const visible = makeRecord('visible-rule', { storyId, level: 'generation', generationId: 'second-life' });
        const firstLife = makeRecord('first-life-rule', { storyId, level: 'generation', generationId: 'first-life' });
        const sibling = makeRecord('sibling-rule', {
            storyId, level: 'branch', generationId: 'second-life', branchId: 'sibling',
        });
        const pending = makeRecord('pending-rule', { storyId, level: 'generation', generationId: 'second-life' }, 'pending_review');
        await saveCanonFamily(storyId, [visible, firstLife, sibling, pending]);

        const embedSpy = vi.spyOn(embedding, 'getEmbeddings').mockImplementation(async texts =>
            texts.map(() => new Float32Array([1, 0])),
        );
        vi.spyOn(embedding, 'getEmbedding').mockResolvedValue(new Float32Array([1, 0]));

        const indexed = await Promise.all([visible, firstLife, sibling, pending]
            .map(record => indexStoryCanonRecord(record, config, 200)));
        expect(indexed.map(result => result.status)).toEqual(['indexed', 'indexed', 'indexed', 'skipped-unapproved']);
        expect(embedSpy).toHaveBeenCalledTimes(3);

        const results = await searchStoryCanonRecords('为什么白塔有离开限制？', {
            storyId,
            records: [visible, firstLife, sibling, pending],
        }, {
            storyId,
            branchId: 'mainline',
            generationId: 'second-life',
        }, { config, topK: 10 });
        expect(results.map(result => result.record.id)).toEqual(['visible-rule']);
        expect(results[0].similarity).toBeCloseTo(1);
    });

    it('ignores stale version/hash vectors until the revised record is re-indexed', async () => {
        storyId = `canon-version-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const original = makeRecord('versioned-rule', { storyId, level: 'generation', generationId: 'second-life' });
        await saveCanonFamily(storyId, [original]);
        vi.spyOn(embedding, 'getEmbeddings').mockResolvedValue([new Float32Array([1, 0])]);
        vi.spyOn(embedding, 'getEmbedding').mockResolvedValue(new Float32Array([1, 0]));

        await indexStoryCanonRecord(original, config, 300);
        const revised = reviseStoryCanonRecord(original, { content: '修订后的白塔规则。' }, 400);
        const root = await getCanonFamily(storyId);
        await DB.saveStoryTheater({ ...root, storyCanon: { ...root.storyCanon!, records: [revised], updatedAt: 400 }, updatedAt: 400 });
        const query = { storyId, records: [revised] };
        const scope = { storyId, branchId: 'mainline', generationId: 'second-life' };
        expect(await searchStoryCanonRecords('白塔规则', query, scope, { config })).toEqual([]);

        await indexStoryCanonRecord(revised, config, 500);
        const results = await searchStoryCanonRecords('白塔规则', query, scope, { config });
        expect(results.map(result => result.record.id)).toEqual(['versioned-rule']);
        expect(results[0].record.version).toBe(2);

        const retainedVersions = (await DB.getStoryCanonVectors(storyId))
            .filter(row => row.recordId === revised.id)
            .map(row => row.recordVersion)
            .sort();
        expect(retainedVersions).toEqual([1, 2]);
        const frozenResults = await searchStoryCanonRecords('白塔规则', query, scope, {
            config,
            forkSnapshotRecords: [original],
            forkSnapshotRecordVersions: { [original.id]: 1 },
        });
        expect(frozenResults.map(result => result.record.version)).toEqual([1]);
    });

    it('re-indexes dimension-aware models when the configured output dimensions change', async () => {
        storyId = `canon-dimensions-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const record = makeRecord('dimension-rule', { storyId, level: 'generation', generationId: 'second-life' });
        await saveCanonFamily(storyId, [record]);
        const embedSpy = vi.spyOn(embedding, 'getEmbeddings')
            .mockResolvedValueOnce([new Float32Array([1, 0])])
            .mockResolvedValueOnce([new Float32Array([1])]);
        const dimensionConfig = { ...config, model: 'Qwen3-Embedding-0.6B', dimensions: 2 } as EmbeddingConfig;

        expect((await indexStoryCanonRecord(record, dimensionConfig, 700)).status).toBe('indexed');
        const changedConfig = { ...dimensionConfig, dimensions: 1 };
        expect((await indexStoryCanonRecord(record, changedConfig, 800)).status).toBe('indexed');
        expect(embedSpy).toHaveBeenCalledTimes(2);
        const rows = (await DB.getStoryCanonVectors(storyId)).filter(row => row.recordId === record.id);
        expect(rows).toHaveLength(1);
        expect(rows[0].dimensions).toBe(1);
    });

    it('does not publish an embedding result after the Canon record changes in another tab', async () => {
        storyId = `canon-stale-write-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const original = makeRecord('race-rule', { storyId, level: 'generation', generationId: 'second-life' });
        await saveCanonFamily(storyId, [original]);
        const revised = reviseStoryCanonRecord(original, { content: '另一个页面保存的新设定。' }, 500);
        vi.spyOn(embedding, 'getEmbeddings').mockImplementation(async () => {
            const root = await getCanonFamily(storyId!);
            await DB.saveStoryTheater({
                ...root,
                storyCanon: { ...root.storyCanon!, records: [revised], updatedAt: 500 },
                updatedAt: 500,
            });
            return [new Float32Array([1, 0])];
        });
        await expect(indexStoryCanonRecord(original, config, 600)).rejects.toThrow('已被修改');
        expect(await DB.getStoryCanonVectors(storyId)).toEqual([]);
    });
});
