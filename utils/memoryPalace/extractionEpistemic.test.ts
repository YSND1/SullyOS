import { describe, expect, it } from 'vitest';
import type { Message } from '../../types';
import {
    buildStoryEpistemicRecordFromMirrorBatch,
    groupMessagesByStoryEpistemicScope,
} from './extraction';

const scope = {
    storyId: 'story-1',
    generationId: 'life-1',
    branchId: 'branch-child',
    confidence: 'user_confirmed',
} as const;

const mirror = (id: number, overrides: Record<string, unknown> = {}, role: 'user' | 'assistant' = 'assistant') => ({
    id,
    charId: 'character-a',
    role,
    type: 'text',
    content: `mirror-${id}`,
    timestamp: id * 100,
    metadata: {
        source: 'story_theater_memory',
        memoryStoryScope: scope,
        theaterCentralId: id,
        theaterKnowledgeHolderCharacterId: 'char-a',
        theaterKnowledgeHolderPersonId: 'person-a',
        theaterKnowledgeAudience: 'recipients',
        theaterKnowledgeAcquisition: 'reported',
        theaterKnowledgeRecipientCharacterIds: ['char-b'],
        theaterKnowledgeRecipientPersonIds: ['person-b'],
        theaterKnowledgeTellerCharacterId: 'char-c',
        theaterKnowledgeTellerPersonId: 'person-c',
        theaterOriginMessageId: id + 100,
        theaterOriginFloor: id + 10,
        theaterOriginBranchId: 'branch-parent',
        theaterOriginConfidence: 'stable',
        theaterRevision: 2,
        ...overrides,
    },
}) as Message;

describe('Story Theater mirror Epistemic extraction', () => {
    it('splits extraction batches when holder, audience, acquisition, or recipient authorization differs', () => {
        const publicMessage = mirror(1, {
            theaterKnowledgeAudience: 'public_story',
            theaterKnowledgeAcquisition: 'seen',
            theaterKnowledgeRecipientCharacterIds: [],
            theaterKnowledgeRecipientPersonIds: [],
            theaterKnowledgeTellerCharacterId: undefined,
            theaterKnowledgeTellerPersonId: undefined,
        });
        const privateMessage = mirror(2);
        const otherHolder = mirror(3, { theaterKnowledgeHolderPersonId: 'person-c' });
        const groups = groupMessagesByStoryEpistemicScope([publicMessage, privateMessage, otherHolder]);
        expect(groups).toHaveLength(3);
    });

    it('records every source floor and immutable assistant revision in a homogeneous batch', () => {
        const assistantSource = mirror(1);
        const userSource = mirror(2, {
            theaterOriginBranchId: 'branch-child',
            theaterOriginMessageId: 202,
            theaterOriginFloor: 3,
            theaterRevision: 1,
        }, 'user');
        const record = buildStoryEpistemicRecordFromMirrorBatch([assistantSource, userSource], 500);
        expect(record).toMatchObject({
            holderPersonId: 'person-a',
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-child' },
            audience: 'recipients',
            acquisition: 'reported',
            recipientPersonIds: ['person-b'],
            tellerPersonId: 'person-c',
            reviewStatus: 'user_confirmed',
            status: 'active',
            createdAt: 500,
            updatedAt: 500,
        });
        expect(record?.sources).toHaveLength(2);
        expect(record?.sources?.[0]).toMatchObject({
            authorization: { holderPersonId: 'person-a', audience: 'recipients', recipientPersonIds: ['person-b'], acquisition: 'reported', tellerPersonId: 'person-c' },
            sourceBranchId: 'branch-parent',
            sourceFloor: 11,
            sourceFloorBasis: 'branch_ordinal_v1',
            createdBy: 'assistant',
            generationRevisionId: 'story-theater:branch-parent:101:r2',
        });
        expect(record?.sources?.[1]).toMatchObject({
            authorization: { holderPersonId: 'person-a', audience: 'recipients', recipientPersonIds: ['person-b'], acquisition: 'reported', tellerPersonId: 'person-c' },
            sourceBranchId: 'branch-child',
            sourceFloor: 3,
            sourceFloorBasis: 'branch_ordinal_v1',
            createdBy: 'user',
        });
        expect(record?.sources?.[1]?.generationRevisionId).toBeUndefined();
    });

    it('fails closed when holder, teller, or stable source provenance is missing', () => {
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1, { theaterKnowledgeHolderPersonId: '' }),
        ])).toBeUndefined();
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1, { theaterKnowledgeTellerPersonId: undefined }),
        ])).toBeUndefined();
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1, { theaterOriginConfidence: 'legacy_fallback' }),
        ])).toBeUndefined();
    });

    it('does not substitute Message.id when the stable origin floor ordinal is missing', () => {
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1, { theaterOriginFloor: undefined }),
        ])).toBeUndefined();
    });

    it('fails closed when a source pointer is missing or the same central floor appears twice', () => {
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1, { theaterCentralId: undefined }),
        ])).toBeUndefined();
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1),
            mirror(1, { theaterRevision: 3 }),
        ])).toBeUndefined();
    });

    it('refuses to combine different knowledge stamps into one Epistemic record', () => {
        expect(buildStoryEpistemicRecordFromMirrorBatch([
            mirror(1),
            mirror(2, { theaterKnowledgeAudience: 'public_story' }),
        ])).toBeUndefined();
    });
});
