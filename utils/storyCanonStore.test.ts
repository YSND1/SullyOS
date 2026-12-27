import { afterEach, describe, expect, it } from 'vitest';
import type { StoryCanonArchive, StoryTheaterEntry } from '../types';
import { DB } from './db';
import { createEmptyStoryCanonArchive } from './storyCanon';
import { saveStoryCanonArchiveAtomic } from './storyTheaterArchive';
import { createStoryTheaterDraft } from './storyTheater';

let root: StoryTheaterEntry | undefined;

afterEach(async () => {
    if (root) await DB.deleteStoryTheater(root.id);
    root = undefined;
});

describe('Story Canon atomic persistence', () => {
    it('preserves concurrent Story Theater edits and rejects a stale Canon writer', async () => {
        const draft = createStoryTheaterDraft(100);
        root = {
            ...draft,
            id: `canon-atomic-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            title: 'Canon atomic test',
            premise: 'original premise',
            writesToCharacterMemory: false,
        };
        await DB.saveStoryTheater(root);

        // Another tab updates an unrelated Story Theater field after this editor
        // opened its Canon archive. The Canon transaction must preserve that edit.
        await DB.saveStoryTheater({ ...root, premise: 'concurrent premise edit' });
        const initialArchive: StoryCanonArchive = createEmptyStoryCanonArchive(root.id, root.createdAt);
        const saved = await saveStoryCanonArchiveAtomic(root.id, initialArchive, initialArchive.updatedAt);
        expect(saved.premise).toBe('concurrent premise edit');
        expect(saved.storyCanon).toEqual(initialArchive);

        // A second tab now changes the Canon archive version. The old editor must
        // not overwrite this newer Canon snapshot with its stale expected version.
        const newerArchive: StoryCanonArchive = {
            ...initialArchive,
            updatedAt: initialArchive.updatedAt + 1,
        };
        await DB.saveStoryTheater({ ...saved, storyCanon: newerArchive, premise: 'latest premise' });
        const staleArchive: StoryCanonArchive = {
            ...initialArchive,
            updatedAt: initialArchive.updatedAt + 2,
        };
        await expect(saveStoryCanonArchiveAtomic(root.id, staleArchive, initialArchive.updatedAt))
            .rejects.toThrow('已在其他页面更新');

        const latest = (await DB.getStoryTheaters()).find(item => item.id === root!.id);
        expect(latest?.premise).toBe('latest premise');
        expect(latest?.storyCanon).toEqual(newerArchive);
    });

    it('rejects an archive that belongs to another story family', async () => {
        const draft = createStoryTheaterDraft(200);
        root = {
            ...draft,
            id: `canon-owner-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            title: 'Canon owner test',
            writesToCharacterMemory: false,
        };
        await DB.saveStoryTheater(root);
        const foreign = createEmptyStoryCanonArchive('a-different-story', root.createdAt);
        await expect(saveStoryCanonArchiveAtomic(root.id, foreign, root.createdAt))
            .rejects.toThrow('与当前故事主线不匹配');
        const latest = (await DB.getStoryTheaters()).find(item => item.id === root!.id);
        expect(latest?.storyCanon).toBeUndefined();
    });
});
