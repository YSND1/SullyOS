import { describe, expect, it } from 'vitest';
import type { Message } from '../../types';
import {
    buildStoryEpistemicRecordFromMirrorBatch,
    filterExtractionContextForScope,
    groupMessagesByStoryEpistemicScope,
    hasStoryScopedExtractionSource,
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
        theaterKnowledgeRecipientCharacterIds: ['char-a', 'char-b'],
        theaterKnowledgeRecipientPersonIds: ['person-a', 'person-b'],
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
    it('fails closed on same-scope memories when no holder-aware requester is supplied', () => {
        const sameBranchOtherHolder = {
            id: 'private-other-holder',
            content: '另一持有人的私密事实',
            storyScope: scope,
            sourceRefs: [{ kind: 'story_theater', storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId, messageId: 99 }],
            epistemic: { holderPersonId: 'person-b' },
        };
        const epistemicOnlyLegacy = {
            id: 'epistemic-only-legacy',
            content: '只有 Epistemic 的旧剧情记忆',
            epistemic: { holderPersonId: 'person-c' },
        };
        const legacySourceOnly = {
            id: 'legacy-story-node',
            content: '缺少 storyScope 的旧剧情记忆',
            sourceRefs: [{ kind: 'story_theater', storyId: scope.storyId, branchId: scope.branchId, messageId: 100 }],
        };
        const ordinary = { id: 'ordinary', content: '普通记忆' };

        expect(filterExtractionContextForScope(scope, [sameBranchOtherHolder, ordinary])).toEqual([]);
        expect(filterExtractionContextForScope(undefined, [sameBranchOtherHolder, epistemicOnlyLegacy, legacySourceOnly, ordinary])).toEqual([ordinary]);
    });

    it('recognizes both central and mirrored Story sources as requiring isolated extraction context', () => {
        expect(hasStoryScopedExtractionSource([mirror(1)])).toBe(true);
        const central = mirror(2);
        central.metadata = { ...central.metadata, source: 'story_theater' };
        expect(hasStoryScopedExtractionSource([central])).toBe(true);
        const ordinary = mirror(3);
        ordinary.metadata = { source: 'ordinary_chat' };
        expect(hasStoryScopedExtractionSource([ordinary])).toBe(false);
    });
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

    it('rejects a recipients mirror when its holder is absent from the explicit recipient allow-list', () => {
        const notActuallyAddressed = mirror(9, {
            theaterKnowledgeRecipientCharacterIds: ['char-b'],
            theaterKnowledgeRecipientPersonIds: ['person-b'],
        });
        expect(buildStoryEpistemicRecordFromMirrorBatch([notActuallyAddressed], 500)).toBeUndefined();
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
            recipientPersonIds: ['person-a', 'person-b'],
            tellerPersonId: 'person-c',
            reviewStatus: 'user_confirmed',
            status: 'active',
            createdAt: 500,
            updatedAt: 500,
        });
        expect(record?.sources).toHaveLength(2);
        expect(record?.sources?.[0]).toMatchObject({
            authorization: { holderPersonId: 'person-a', audience: 'recipients', recipientPersonIds: ['person-a', 'person-b'], acquisition: 'reported', tellerPersonId: 'person-c' },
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
        expect(record?.sources?.[0]?.authorization.snapshot).toEqual({
            snapshotId: 'story-theater:branch-parent:101:r2:authorization:2',
            revision: 2,
            capturedAt: assistantSource.timestamp,
            sourceRevisionId: 'story-theater:branch-parent:101:r2',
        });
        expect(record?.sources?.[1]?.authorization.snapshot).toMatchObject({
            revision: 1,
            capturedAt: userSource.timestamp,
            sourceRevisionId: 'story-theater:branch-child:202:r1',
        });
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
