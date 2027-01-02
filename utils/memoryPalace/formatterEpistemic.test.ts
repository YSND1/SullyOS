import { describe, expect, it } from 'vitest';
import type { StoryEpistemicRecord } from '../storyEpistemic';
import { formatStoryEpistemicQualifier } from './formatter';

const base = {
    id: 'e', holderPersonId: 'person-a',
    scope: { storyId: 's', generationId: 'g', branchId: 'b' },
    acquisition: 'seen' as const, audience: 'public_story' as const, recipientPersonIds: [],
    source: {
        kind: 'story_message' as const, sourceId: 'm', sourceBranchId: 'b', sourceFloor: 1,
        sourceFloorBasis: 'branch_ordinal_v1' as const, createdBy: 'user' as const,
        authorization: { holderPersonId: 'person-a', audience: 'public_story' as const, recipientPersonIds: [], acquisition: 'seen' as const },
    },
    reviewStatus: 'user_confirmed' as const, status: 'active' as const, createdAt: 1, updatedAt: 1,
} satisfies Omit<StoryEpistemicRecord, 'kind'>;

describe('Story Epistemic prompt labels', () => {
    it('labels beliefs, narrative memories and observations distinctly', () => {
        expect(formatStoryEpistemicQualifier({ ...base, kind: 'belief' })).toBe('【角色个人信念】 ');
        expect(formatStoryEpistemicQualifier({ ...base, kind: 'narrative_memory' })).toBe('【剧情记忆】 ');
        expect(formatStoryEpistemicQualifier({ ...base, kind: 'observation' })).toBe('【角色观察】 ');
        expect(formatStoryEpistemicQualifier(undefined)).toBe('');
    });
});
