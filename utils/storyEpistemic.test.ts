import { describe, expect, it } from 'vitest';
import { buildLegacyStoryScopeReviewFingerprint } from './memoryPalace/storyScope';
import {
    canShareStoryEpistemicAcrossGenerations,
    evaluateStoryEpistemicAccess,
    isStoryMemoryNodeEpistemicallyEligible,
    isMemoryNodeSourceLineageEligibleForRecall,
    hasCompleteStoryEpistemicSourceAuthorization,
    hasVersionedStoryEpistemicSourceAuthorization,
    createStoryEpistemicAuthorizationSnapshot,
    revokeStoryEpistemicSourceAuthorization,
    filterStoryEpistemicRecordsForRequester,
    type StoryEpistemicIdentityLink,
    type StoryEpistemicRecord,
    type StoryEpistemicRequester,
} from './storyEpistemic';

const record = (overrides: Partial<StoryEpistemicRecord> = {}): StoryEpistemicRecord => {
    const holderPersonId = overrides.holderPersonId ?? 'person-a';
    const audience = overrides.audience ?? 'holder_only';
    const recipientPersonIds = overrides.recipientPersonIds ?? [];
    const acquisition = overrides.acquisition ?? 'seen';
    const tellerPersonId = overrides.tellerPersonId;
    return {
        id: 'knowledge-1',
        kind: 'knowledge',
        holderPersonId,
        scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main' },
        acquisition,
        audience,
        recipientPersonIds,
        ...(tellerPersonId ? { tellerPersonId } : {}),
        source: {
            kind: 'story_message',
            sourceId: 'message-10',
            sourceBranchId: 'main',
            sourceFloor: 10,
            sourceFloorBasis: 'branch_ordinal_v1',
            authorization: {
                holderPersonId,
                audience,
                recipientPersonIds: [...recipientPersonIds],
                acquisition,
                ...(tellerPersonId ? { tellerPersonId } : {}),
            },
            generationRevisionId: 'revision-1',
            createdBy: 'assistant',
            evidenceHash: 'sha256:source-window',
        },
        reviewStatus: 'source_verified',
        status: 'active',
        createdAt: 10,
        updatedAt: 10,
        ...overrides,
    };
};

const requester = (overrides: Partial<StoryEpistemicRequester> = {}): StoryEpistemicRequester => ({
    perspective: 'character',
    personId: 'person-a',
    scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main' },
    ...overrides,
});

const confirmedLink: StoryEpistemicIdentityLink = {
    fromPersonId: 'person-a',
    toPersonId: 'person-a-life-2',
    type: 'reincarnation_of',
    reviewStatus: 'user_confirmed',
};

describe('Story-derived memory lineage recall gate', () => {
    const storySource = {
        id: 'story-source',
        storyScope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main', confidence: 'source_verified' },
        sourceRefs: [{ kind: 'story_theater', storyId: 'story-1', generationId: 'life-1', branchId: 'main' }],
        epistemic: record(),
    };
    const summary = {
        id: 'legacy-summary',
        isBoxSummary: true,
        derivedFromMemoryIds: ['story-source'],
    };

    it('allows a derived summary only when the requester can read every Story source', () => {
        const all = [storySource, summary];
        expect(isMemoryNodeSourceLineageEligibleForRecall(summary, all, {
            requester: requester(), identityLinks: [],
        })).toBe(true);
        expect(isMemoryNodeSourceLineageEligibleForRecall(summary, all, {
            requester: requester({ personId: 'person-b' }), identityLinks: [],
        })).toBe(false);
        expect(isMemoryNodeSourceLineageEligibleForRecall(summary, all)).toBe(false);
    });

    it('rejects summaries with missing parents, cycles, or no recorded source chain', () => {
        expect(isMemoryNodeSourceLineageEligibleForRecall({
            id: 'missing-parent', isBoxSummary: true, derivedFromMemoryIds: ['deleted-source'],
        }, [])).toBe(false);
        const cyclic = {
            id: 'cycle', isBoxSummary: true, derivedFromMemoryIds: ['cycle'],
        };
        expect(isMemoryNodeSourceLineageEligibleForRecall(cyclic, [cyclic])).toBe(false);
        expect(isMemoryNodeSourceLineageEligibleForRecall({
            id: 'untraceable-summary',
            charId: 'story-theater:entry-1',
            isBoxSummary: true,
        }, [])).toBe(false);
    });

    it('keeps an untraceable legacy non-Story EventBox summary in ordinary recall but blocks it in Story recall', () => {
        const legacySummary = {
            id: 'legacy-event-box-summary',
            charId: 'character-1',
            isBoxSummary: true,
        };
        expect(isMemoryNodeSourceLineageEligibleForRecall(legacySummary, [legacySummary])).toBe(true);
        expect(isMemoryNodeSourceLineageEligibleForRecall(legacySummary, [legacySummary], {
            requester: requester(), identityLinks: [],
        })).toBe(false);
    });

    it('keeps a fully traceable ordinary summary available', () => {
        const parent = { id: 'ordinary-parent' };
        const summaryNode = { id: 'ordinary-summary', isBoxSummary: true, derivedFromMemoryIds: ['ordinary-parent'] };
        expect(isMemoryNodeSourceLineageEligibleForRecall(summaryNode, [parent, summaryNode])).toBe(true);
    });
});

describe('Story Epistemic access gate', () => {
    it('allows the record holder in the same Story / Generation / Branch', () => {
        expect(evaluateStoryEpistemicAccess(record(), requester()).allowed).toBe(true);
    });

    it('does not treat a cast member or another person as the holder', () => {
        const result = evaluateStoryEpistemicAccess(record(), requester({ personId: 'person-b' }));
        expect(result).toEqual({ allowed: false, reason: 'audience_denied' });
    });

    it('fails closed when holder identity is missing', () => {
        const result = evaluateStoryEpistemicAccess(record({ holderPersonId: '' }), requester());
        expect(result).toEqual({ allowed: false, reason: 'missing_holder' });
    });

    it('fails closed when source evidence or branch provenance is missing', () => {
        expect(evaluateStoryEpistemicAccess(record({
            source: { kind: 'story_message', sourceId: '', sourceBranchId: 'main', createdBy: 'user', authorization: { holderPersonId: 'person-a', audience: 'holder_only', recipientPersonIds: [], acquisition: 'seen' } },
        }), requester())).toEqual({ allowed: false, reason: 'missing_source' });
        expect(evaluateStoryEpistemicAccess(record({
            source: { kind: 'story_message', sourceId: 'm1', sourceBranchId: '', createdBy: 'user', authorization: { holderPersonId: 'person-a', audience: 'holder_only', recipientPersonIds: [], acquisition: 'seen' } },
        }), requester())).toEqual({ allowed: false, reason: 'missing_source' });
    });

    it('requires immutable generation revision provenance for assistant-derived records', () => {
        const value = record({ source: {
            kind: 'story_message',
            sourceId: 'message-10',
            sourceBranchId: 'main',
            authorization: { holderPersonId: 'person-a', audience: 'holder_only', recipientPersonIds: [], acquisition: 'seen' },
            createdBy: 'assistant',
        } });
        expect(evaluateStoryEpistemicAccess(value, requester())).toEqual({
            allowed: false,
            reason: 'missing_generation_revision',
        });
    });

    it('allows user-authored source records without an AI generation revision', () => {
        const value = record({ source: {
            kind: 'user_assertion',
            sourceId: 'user-confirmed-fact-1',
            sourceBranchId: 'main',
            authorization: { holderPersonId: 'person-a', audience: 'holder_only', recipientPersonIds: [], acquisition: 'seen' },
            createdBy: 'user',
        }, reviewStatus: 'user_confirmed' });
        expect(evaluateStoryEpistemicAccess(value, requester()).allowed).toBe(true);
    });

    it('requires every source authorization snapshot to cover the record audience', () => {
        const publicRecord = record({ audience: 'public_story' });
        const restrictedSource = {
            ...publicRecord.source,
            authorization: {
                ...publicRecord.source.authorization,
                audience: 'recipients' as const,
                recipientPersonIds: ['person-a'],
            },
        };
        expect(evaluateStoryEpistemicAccess({
            ...publicRecord,
            source: restrictedSource,
            sources: [restrictedSource],
        }, requester())).toEqual({ allowed: false, reason: 'source_authorization_mismatch' });

        const holderProjection = record({
            audience: 'holder_only',
            source: {
                ...record().source,
                authorization: {
                    ...record().source.authorization,
                    audience: 'recipients',
                    recipientPersonIds: ['person-a'],
                },
            },
        });
        expect(evaluateStoryEpistemicAccess(holderProjection, requester()).allowed).toBe(true);
        const holderFromRecipientSource = record({
            audience: 'holder_only',
            source: {
                ...record().source,
                authorization: {
                    ...record().source.authorization,
                    audience: 'recipients',
                    recipientPersonIds: ['person-b'],
                },
            },
        });
        // The holder retains access to their own knowledge even when the explicit
        // recipient list names only other characters.
        expect(evaluateStoryEpistemicAccess(holderFromRecipientSource, requester()).allowed).toBe(true);
        expect(hasCompleteStoryEpistemicSourceAuthorization(holderFromRecipientSource)).toBe(true);
    });

    it('keeps story-derived memory out of ordinary recall without a holder context', () => {
        const storyContext = { requester: requester(), identityLinks: [] };
        expect(isStoryMemoryNodeEpistemicallyEligible({})).toBe(true);
        expect(isStoryMemoryNodeEpistemicallyEligible({ tags: ['家庭', '工作'] })).toBe(true);
        expect(isStoryMemoryNodeEpistemicallyEligible({}, storyContext)).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ tags: ['家庭', '工作'] }, storyContext)).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ tags: ['世界线：第三世'] })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ tags: ['体验分支：2019光华大学时空支线'] })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ tags: ['世界线归属待核'] })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ content: '【剧情《大兰朝》】旧事件' })).toBe(false);
        const reviewedGeneral = {
            content: '【剧情《大兰朝》】用户已核验为普通内容',
            tags: [],
            sourceRefs: [],
            legacyStoryScopeStatus: 'confirmed_general' as const,
        };
        expect(isStoryMemoryNodeEpistemicallyEligible({
            ...reviewedGeneral,
            legacyStoryScopeReviewFingerprint: buildLegacyStoryScopeReviewFingerprint(reviewedGeneral),
        })).toBe(true);
        expect(isStoryMemoryNodeEpistemicallyEligible({
            ...reviewedGeneral,
            legacyStoryScopeReviewFingerprint: 'stale-fingerprint',
        })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ storyScope: { storyId: 's', generationId: 'g', branchId: 'b' } })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ sourceRefs: [{ kind: 'story_theater' }] })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ epistemic: record() })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({ storyScope: {}, epistemic: record() }, { requester: requester(), identityLinks: [] })).toBe(false);
        expect(isStoryMemoryNodeEpistemicallyEligible({
            storyScope: { storyId: 'story-1', generationId: 'life-1', branchId: 'main' },
            epistemic: record(),
        }, { requester: requester(), identityLinks: [] })).toBe(true);
        expect(isStoryMemoryNodeEpistemicallyEligible({
            storyScope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            epistemic: record(),
        }, { requester: requester(), identityLinks: [] })).toBe(false);
    });

    it('quarantines explicitly tagged legacy summaries until their source chain is reconstructed', () => {
        const legacyStorySummary = {
            id: 'legacy-story-summary',
            isBoxSummary: true,
            tags: ['第三世', '世界线归属待核'],
        };
        expect(isMemoryNodeSourceLineageEligibleForRecall(legacyStorySummary, [legacyStorySummary])).toBe(false);
    });

    it('keeps ordinary legacy memory available in an incomplete companion context but still quarantines explicit Story markers', () => {
        const companionContext = {
            requester: requester({
                scope: { storyId: 'companion-entry', generationId: '', branchId: 'companion-entry' },
            }),
            identityLinks: [],
        };
        const ordinaryLegacyNode = { id: 'ordinary-legacy-node', tags: ['家庭', '工作'] };
        const explicitStoryNode = { id: 'legacy-third-life-node', tags: ['世界线：第三世'] };
        const ordinaryLegacySummary = {
            id: 'ordinary-legacy-summary',
            isBoxSummary: true,
        };

        expect(isStoryMemoryNodeEpistemicallyEligible(ordinaryLegacyNode, companionContext)).toBe(true);
        expect(isStoryMemoryNodeEpistemicallyEligible(explicitStoryNode, companionContext)).toBe(false);
        expect(isMemoryNodeSourceLineageEligibleForRecall(
            ordinaryLegacySummary, [ordinaryLegacySummary], companionContext,
        )).toBe(true);
    });

    it('does not make pending or inferred records prompt-eligible', () => {
        for (const reviewStatus of ['ai_inferred', 'pending_review', 'rejected'] as const) {
            expect(evaluateStoryEpistemicAccess(record({ reviewStatus }), requester())).toEqual({
                allowed: false,
                reason: 'unreviewed',
            });
        }
    });

    it('does not expose forgotten, revoked or superseded records', () => {
        for (const status of ['forgotten', 'revoked', 'superseded'] as const) {
            expect(evaluateStoryEpistemicAccess(record({ status }), requester())).toEqual({
                allowed: false,
                reason: 'inactive',
            });
        }
    });

    it('requires an explicit teller for reported knowledge', () => {
        const noTeller = record({ acquisition: 'reported', source: {
            ...record().source,
            authorization: { ...record().source.authorization, acquisition: 'seen' },
        } });
        expect(evaluateStoryEpistemicAccess(noTeller, requester())).toEqual({
            allowed: false,
            reason: 'report_without_teller',
        });
        expect(evaluateStoryEpistemicAccess(record({
            acquisition: 'reported',
            tellerPersonId: 'person-c',
        }), requester()).allowed).toBe(true);
    });

    it('requires a per-ancestor fork cutoff and rejects future parent facts', () => {
        const parentFact = record();
        const child = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
        });
        expect(evaluateStoryEpistemicAccess(parentFact, child).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record({
            source: { ...parentFact.source, sourceFloor: 11 },
        }), child)).toEqual({ allowed: false, reason: 'branch_cutoff_exceeded' });
        expect(evaluateStoryEpistemicAccess(parentFact, requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
    });

    it('applies each nested ancestor edge cutoff to the original source branch', () => {
        const inheritedThroughParent = record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a' },
            source: { ...record().source, sourceBranchId: 'main', sourceFloor: 5 },
        });
        const child = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-b' },
            ancestorCutoffs: { 'branch-a': 100, main: 20 },
        });
        expect(evaluateStoryEpistemicAccess(inheritedThroughParent, child).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(inheritedThroughParent, requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-b' },
            ancestorCutoffs: { 'branch-a': 100, main: 4 },
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_exceeded' });
        expect(evaluateStoryEpistemicAccess(inheritedThroughParent, requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-b' },
            ancestorCutoffs: { 'branch-a': 100 },
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
    });

    it('checks original parent source floor when an inherited memory has been copied into the child scope', () => {
        const copiedToChild = record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            source: {
                ...record().source,
                sourceBranchId: 'main', sourceFloor: 11,
                authorization: { ...record().source.authorization, audience: 'public_story' },
            },
        });
        const childRequester = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
        });
        expect(evaluateStoryEpistemicAccess({
            ...copiedToChild,
            source: { ...copiedToChild.source, sourceFloor: 9 },
        }, childRequester).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(copiedToChild, childRequester)).toEqual({
            allowed: false,
            reason: 'branch_cutoff_exceeded',
        });
    });

    it('allows only public facts from explicitly shared sibling branches while preserving ancestor fork floors', () => {
        const siblingPublic = record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            source: {
                ...record().source,
                sourceBranchId: 'sibling', sourceFloor: 5,
                authorization: { ...record().source.authorization, audience: 'public_story' },
            },
            audience: 'public_story',
        });
        const child = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
            sharedBranchIds: ['sibling'],
        });
        expect(evaluateStoryEpistemicAccess(siblingPublic, child).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(siblingPublic, requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
        expect(evaluateStoryEpistemicAccess(record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            source: {
                ...record().source,
                sourceBranchId: 'sibling', sourceFloor: 5,
                authorization: { ...record().source.authorization, holderPersonId: 'person-b' },
            },
            audience: 'holder_only',
            holderPersonId: 'person-b',
        }), child)).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
        expect(evaluateStoryEpistemicAccess(record({
            audience: 'public_story',
            source: {
                ...record().source,
                sourceBranchId: 'main', sourceFloor: 11,
                authorization: { ...record().source.authorization, audience: 'public_story' },
            },
        }), child)).toEqual({ allowed: false, reason: 'branch_cutoff_exceeded' });

        const siblingAncestorFact = record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            source: {
                ...record().source,
                sourceBranchId: 'main', sourceFloor: 8,
                authorization: { ...record().source.authorization, audience: 'public_story' },
            },
            audience: 'public_story',
        });
        const sharedWithSiblingHistory = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 4 },
            sharedBranchIds: ['sibling'],
            sharedBranchAncestorCutoffs: { sibling: { main: 10 } },
        });
        expect(evaluateStoryEpistemicAccess(siblingAncestorFact, sharedWithSiblingHistory).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(siblingAncestorFact, requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 4 },
            sharedBranchIds: ['sibling'],
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
        expect(evaluateStoryEpistemicAccess(record({
            ...siblingAncestorFact,
            source: { ...siblingAncestorFact.source, sourceFloor: 11 },
        }), sharedWithSiblingHistory)).toEqual({ allowed: false, reason: 'branch_cutoff_exceeded' });
    });

    it('checks every source floor in a multi-source record independently', () => {
        const combined = record({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            source: { ...record().source, sourceId: 'm5', sourceBranchId: 'main', sourceFloor: 5 },
            sources: [
                { ...record().source, sourceId: 'm5', sourceBranchId: 'main', sourceFloor: 5 },
                { ...record().source, sourceId: 'm11', sourceBranchId: 'main', sourceFloor: 11 },
            ],
        });
        const child = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
        });
        expect(evaluateStoryEpistemicAccess(combined, child)).toEqual({
            allowed: false,
            reason: 'branch_cutoff_exceeded',
        });
        expect(evaluateStoryEpistemicAccess({
            ...combined,
            sources: combined.sources?.map(source => ({ ...source, sourceFloor: 9 })),
            source: { ...combined.source, sourceFloor: 9 },
        }, child).allowed).toBe(true);
    });

    it('requires generation revisions for every assistant-authored source', () => {
        const combined = record({
            sources: [
                record().source,
                { ...record().source, sourceId: 'm11', generationRevisionId: '' },
            ],
        });
        expect(evaluateStoryEpistemicAccess(combined, requester())).toEqual({
            allowed: false,
            reason: 'missing_generation_revision',
        });
    });

    it('rejects legacy message-id source floors without an ordinal basis', () => {
        const child = requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: 12 },
        });
        const legacy = record({
            source: { ...record().source, sourceFloorBasis: undefined },
        });
        expect(evaluateStoryEpistemicAccess(legacy, child)).toEqual({
            allowed: false,
            reason: 'branch_cutoff_missing',
        });
    });

    it('does not infer branch ancestry from Story membership alone', () => {
        const result = evaluateStoryEpistemicAccess(record(), requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            ancestorCutoffs: {},
        }));
        expect(result).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
    });

    it('allows cross-generation personal recall only through a user-confirmed identity link', () => {
        const secondLifeRequester = requester({
            personId: 'person-a-life-2',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
        });
        expect(evaluateStoryEpistemicAccess(record(), secondLifeRequester, [confirmedLink]).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record(), secondLifeRequester, [{
            ...confirmedLink,
            reviewStatus: 'source_verified',
        }])).toEqual({ allowed: false, reason: 'cross_generation_unconfirmed' });
    });

    it('does not let a confirmed reincarnation link bypass the active branch fork floor', () => {
        const secondLifeChild = requester({
            personId: 'person-a-life-2',
            scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'child' },
            ancestorCutoffs: { main: 10 },
        });
        expect(evaluateStoryEpistemicAccess(record(), secondLifeChild, [confirmedLink]).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record({
            source: { ...record().source, sourceFloor: 11 },
        }), secondLifeChild, [confirmedLink])).toEqual({
            allowed: false,
            reason: 'branch_cutoff_exceeded',
        });
    });

    it('does not authorize cross-generation recall for parallel versions or same-name links', () => {
        const secondLifePerson = 'person-a-life-2';
        for (const type of ['parallel_version_of', 'same_name_only'] as const) {
            const link = { ...confirmedLink, type };
            expect(canShareStoryEpistemicAcrossGenerations(secondLifePerson, 'person-a', [link])).toBe(false);
            expect(evaluateStoryEpistemicAccess(record(), requester({
                personId: secondLifePerson,
                scope: { storyId: 'story-1', generationId: 'life-2', branchId: 'main' },
            }), [link]).allowed).toBe(false);
        }
    });

    it('keeps narrator-only and character-only audiences separate', () => {
        const narrator = requester({ perspective: 'narrator', personId: undefined });
        expect(evaluateStoryEpistemicAccess(record({ audience: 'public_story' }), narrator).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record({ audience: 'narrator_only' }), narrator).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record({ audience: 'holder_only' }), narrator).allowed).toBe(false);
        expect(evaluateStoryEpistemicAccess(record({ audience: 'narrator_only' }), requester()).allowed).toBe(false);
    });

    it('keeps shared-scene context public-only and separate from narrator-only knowledge', () => {
        const shared = requester({ perspective: 'shared_scene', personId: undefined });
        expect(evaluateStoryEpistemicAccess(record({ audience: 'public_story' }), shared).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(record({ audience: 'narrator_only' }), shared).allowed).toBe(false);
        expect(evaluateStoryEpistemicAccess(record({ audience: 'holder_only' }), shared).allowed).toBe(false);
    });

    it('grants recipient-only records to explicit recipients, not the whole cast', () => {
        const value = record({ audience: 'recipients', recipientPersonIds: ['person-b'] });
        expect(evaluateStoryEpistemicAccess(value, requester({ personId: 'person-b' })).allowed).toBe(true);
        expect(evaluateStoryEpistemicAccess(value, requester({ personId: 'person-c' })).allowed).toBe(false);
    });

    it('does not allow unknown audience metadata', () => {
        expect(evaluateStoryEpistemicAccess(record({ audience: 'unknown' }), requester()).allowed).toBe(false);
    });

    it('fails closed for malformed persisted enum, recipient, timestamp and source-floor fields', () => {
        expect(evaluateStoryEpistemicAccess(record({ kind: 'unrecognized' as any }), requester())).toEqual({
            allowed: false, reason: 'invalid_record',
        });
        expect(evaluateStoryEpistemicAccess(record({ acquisition: 'telepathy' as any }), requester())).toEqual({
            allowed: false, reason: 'invalid_record',
        });
        expect(evaluateStoryEpistemicAccess(record({ recipientPersonIds: null as any }), requester())).toEqual({
            allowed: false, reason: 'invalid_record',
        });
        expect(evaluateStoryEpistemicAccess(record({ createdAt: Number.NaN }), requester())).toEqual({
            allowed: false, reason: 'invalid_record',
        });
        expect(evaluateStoryEpistemicAccess(record({
            source: { ...record().source, sourceFloor: 1.5 },
        }), requester())).toEqual({ allowed: false, reason: 'missing_source' });
    });

    it('rejects incomplete requester scope and invalid ancestor cutoffs', () => {
        expect(evaluateStoryEpistemicAccess(record(), requester({
            scope: { storyId: 'story-1', generationId: '', branchId: 'main' },
        }))).toEqual({ allowed: false, reason: 'scope_mismatch' });
        expect(evaluateStoryEpistemicAccess(record(), requester({
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'child' },
            ancestorCutoffs: { main: -1 },
        }))).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
    });

    it('filters unauthorized records before callers perform Top-K ranking', () => {
        const candidates = Array.from({ length: 20 }, (_, index) => record({
            id: 'private-' + index,
            holderPersonId: 'other-' + index,
        }));
        candidates.push(record({ id: 'visible', holderPersonId: 'person-a' }));
        const allowed = filterStoryEpistemicRecordsForRequester(candidates, requester());
        expect(allowed.map(item => item.id)).toEqual(['visible']);
    });
});

describe('cross-branch source floor coordinate integrity', () => {
    it('rejects a legacy floor without a coordinate basis even when the sibling branch is explicitly shared', () => {
        const base = record({
            audience: 'public_story',
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            source: {
                ...record({ audience: 'public_story' }).source,
                sourceBranchId: 'sibling',
                sourceFloor: 10,
                sourceFloorBasis: undefined,
                authorization: {
                    holderPersonId: 'person-a',
                    audience: 'public_story',
                    recipientPersonIds: [],
                    acquisition: 'seen',
                },
            },
        });
        const result = evaluateStoryEpistemicAccess(base, requester({
            sharedBranchIds: ['sibling'],
            sharedBranchAncestorCutoffs: { sibling: {} },
        }));
        expect(result).toEqual({ allowed: false, reason: 'branch_cutoff_missing' });
    });

    it('allows a shared sibling source only when its floor is explicitly a branch ordinal', () => {
        const base = record({
            audience: 'public_story',
            scope: { storyId: 'story-1', generationId: 'life-1', branchId: 'sibling' },
            source: {
                ...record({ audience: 'public_story' }).source,
                sourceBranchId: 'sibling',
                sourceFloor: 10,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId: 'person-a',
                    audience: 'public_story',
                    recipientPersonIds: [],
                    acquisition: 'seen',
                },
            },
        });
        const result = evaluateStoryEpistemicAccess(base, requester({
            sharedBranchIds: ['sibling'],
            sharedBranchAncestorCutoffs: { sibling: {} },
        }));
        expect(result).toEqual({ allowed: true, reason: 'allowed' });
    });
});


describe('Story Epistemic versioned source authorization snapshots', () => {
    it('accepts a valid source-bound snapshot and rejects a mismatched source revision', () => {
        const source = {
            ...record().source,
            authorization: {
                ...record().source.authorization,
                snapshot: createStoryEpistemicAuthorizationSnapshot('message-10', 1, 12),
            },
        };
        const value = record({ source });
        expect(hasCompleteStoryEpistemicSourceAuthorization(value)).toBe(true);
        expect(hasVersionedStoryEpistemicSourceAuthorization(value)).toBe(true);
        expect(evaluateStoryEpistemicAccess(value, requester()).allowed).toBe(true);
        const mismatched = record({
            source: { ...source, authorization: {
                ...source.authorization,
                snapshot: { ...source.authorization.snapshot!, sourceRevisionId: 'different-source' },
            } },
        });
        expect(hasCompleteStoryEpistemicSourceAuthorization(mismatched)).toBe(false);
        expect(evaluateStoryEpistemicAccess(mismatched, requester())).toEqual({
            allowed: false, reason: 'missing_source',
        });
    });

    it('fails closed on malformed snapshots and partial revocation metadata', () => {
        const malformed = record({
            source: { ...record().source, authorization: {
                ...record().source.authorization,
                snapshot: { snapshotId: '', revision: 0, capturedAt: -1 },
            } },
        });
        expect(hasCompleteStoryEpistemicSourceAuthorization(malformed)).toBe(false);
        expect(evaluateStoryEpistemicAccess(malformed, requester()).reason).toBe('missing_source');
        const partial = record({
            source: { ...record().source, authorization: {
                ...record().source.authorization,
                snapshot: { snapshotId: 'partial', revision: 2, capturedAt: 20, revokedAt: 21 },
            } },
        });
        expect(evaluateStoryEpistemicAccess(partial, requester()).reason).toBe('missing_source');
    });

    it('revokes a source immutably and denies a derived record when any source is revoked', () => {
        const base = record({ audience: 'public_story' });
        const activeSource = {
            ...base.source,
            authorization: {
                ...base.source.authorization,
                snapshot: createStoryEpistemicAuthorizationSnapshot(base.source.sourceId, 1, 10),
            },
        };
        const revokedSource = revokeStoryEpistemicSourceAuthorization(
            { ...activeSource, sourceId: 'message-11', authorization: {
                ...activeSource.authorization,
                snapshot: createStoryEpistemicAuthorizationSnapshot('message-11', 1, 10),
            } },
            'moderator-person',
            'source audience withdrawn',
            30,
        );
        const value = { ...base, source: activeSource, sources: [revokedSource] };
        expect(revokedSource.authorization.history).toHaveLength(1);
        expect(revokedSource.authorization.history?.[0]).toMatchObject({
            revision: 1, sourceRevisionId: 'message-11',
        });
        expect(revokedSource.authorization.snapshot).toMatchObject({
            revision: 2, capturedAt: 30, revokedAt: 30,
            revokedByPersonId: 'moderator-person', revocationReason: 'source audience withdrawn',
        });
        expect(evaluateStoryEpistemicAccess(value, requester())).toEqual({
            allowed: false, reason: 'source_revoked',
        });
        expect(hasVersionedStoryEpistemicSourceAuthorization(value)).toBe(false);
    });
});
