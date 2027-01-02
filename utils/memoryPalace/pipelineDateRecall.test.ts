import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { MemoryNodeDB } from './db';
import { loadMemoriesByDateRanges } from './pipeline';

describe('loadMemoriesByDateRanges', () => {
    it('applies eligibility before the per-range importance limit', async () => {
        const charId = `date-recall-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const nodes = Array.from({ length: 5 }, (_, index) => ({
            id: `ineligible-${index}`,
            charId,
            room: 'user_room',
            content: `sibling branch ${index}`,
            importance: 100 - index,
            createdAt: 100,
            updatedAt: 100,
            lastAccessedAt: 100,
            accessCount: 0,
            embedded: true,
            archived: false,
        }));
        nodes.push({
            id: 'eligible-current-branch',
            charId,
            room: 'user_room',
            content: 'current branch fact',
            importance: 1,
            createdAt: 100,
            updatedAt: 100,
            lastAccessedAt: 100,
            accessCount: 0,
            embedded: true,
            archived: false,
        });
        await MemoryNodeDB.saveMany(nodes as any);

        const hits = await loadMemoriesByDateRanges(
            charId,
            [{ start: 0, end: 200 }],
            node => node.id === 'eligible-current-branch',
        );
        expect(hits.map(node => node.id)).toEqual(['eligible-current-branch']);
    });
});
