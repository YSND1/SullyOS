import { describe, expect, it } from 'vitest';
import type { Message, StoryTheaterEntry } from '../../types';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../storyTheater';
import { findVerifiedStoryCommonPrefix, getStoryFloorOrigin, sourceRefBelongsToVerifiedPrefix } from './storyLineage';

const root = (): StoryTheaterEntry => ({ ...createStoryTheaterDraft(1), id: 'root', title: '长篇主线' });
const child = (parentId = 'root'): StoryTheaterEntry => ({
    ...root(),
    id: 'child',
    branch: { rootId: 'root', parentId, name: 'IF', forkFloor: 3 },
});
const floor = (entry: StoryTheaterEntry, id: number, metadata: Record<string, unknown> = {}): Message => ({
    id,
    charId: storyTheaterThreadId(entry.id),
    role: 'assistant',
    type: 'text',
    timestamp: 1000 + id,
    content: `楼层 ${id}`,
    metadata: { source: 'story_theater', theaterId: entry.id, ...metadata },
});

describe('verified Story Theater lineage', () => {
    it('recognizes only copied floors with the same stable original identity', () => {
        const parent = root();
        const fork = child();
        const parentRows = [floor(parent, 1), floor(parent, 2), floor(parent, 3)];
        const childRows = [
            floor(fork, 101, { theaterOriginMessageId: 1, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable' }),
            floor(fork, 102, { theaterOriginMessageId: 2, theaterOriginBranchId: 'root', theaterOriginConfidence: 'stable' }),
            floor(fork, 103),
        ];
        const prefix = findVerifiedStoryCommonPrefix(parent, fork, parentRows, childRows);
        expect(prefix).toMatchObject({ verified: true, commonPrefixLength: 2, parentPrefixEndId: 2, childPrefixEndId: 102 });
        expect(sourceRefBelongsToVerifiedPrefix({
            storyId: 'root', originBranchId: 'root', originMessageId: 2, originConfidence: 'stable',
        }, prefix)).toBe(true);
        expect(sourceRefBelongsToVerifiedPrefix({
            storyId: 'root', originBranchId: 'root', originMessageId: 3, originConfidence: 'stable',
        }, prefix)).toBe(false);
    });

    it('quarantines an old branch prefix without origin markers rather than guessing', () => {
        const parent = root();
        const fork = child();
        const prefix = findVerifiedStoryCommonPrefix(
            parent,
            fork,
            [floor(parent, 1), floor(parent, 2)],
            [floor(fork, 201), floor(fork, 202)],
        );
        expect(prefix.verified).toBe(false);
        expect(prefix.commonPrefixLength).toBe(0);
        expect(getStoryFloorOrigin(floor(fork, 201), fork).confidence).toBe('legacy_fallback');
    });

    it('rejects a child whose declared parent or story family does not match', () => {
        const parent = root();
        const fork = child('not-root');
        const prefix = findVerifiedStoryCommonPrefix(parent, fork, [floor(parent, 1)], [floor(fork, 101)]);
        expect(prefix.verified).toBe(false);
    });
});
