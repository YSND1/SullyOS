import { describe, expect, it } from 'vitest';
import type { StoryCanonArchive, StoryCanonRecord, StoryCanonScope } from '../types';
import {
    canSeeStoryCanonRecord,
    createStoryCanonForkSnapshot,
    createEmptyStoryCanonArchive,
    createStoryCanonRecord,
    normalizeStoryCanonArchive,
    reviseStoryCanonRecord,
    selectPromptEligibleStoryCanonRecords,
    selectVisibleStoryCanonRecords,
} from './storyCanon';

const firstLife: StoryCanonScope = {
    storyId: 'story-1',
    level: 'generation',
    generationId: 'first-life',
};
const secondLife: StoryCanonScope = {
    storyId: 'story-1',
    level: 'generation',
    generationId: 'second-life',
};
const storyWide: StoryCanonScope = {
    storyId: 'story-1',
    level: 'story',
};
const branchScope: StoryCanonScope = {
    storyId: 'story-1',
    level: 'branch',
    generationId: 'second-life',
    branchId: 'mainline',
    inheritToDescendants: true,
};
const branchRecall = { storyId: 'story-1', generationId: 'second-life', branchId: 'white-tower' };
const source = (branchId: string, messageId = 1) => ({
    kind: 'story_theater' as const, storyId: 'story-1', generationId: 'second-life',
    branchId, messageId, originMessageId: messageId, originBranchId: branchId, recordedAt: 1000 + messageId,
});

function canon(
    id: string,
    scope: StoryCanonScope,
    reviewStatus: StoryCanonRecord['reviewStatus'] = 'user_confirmed',
    sourceRefs: StoryCanonRecord['sourceRefs'] = [],
): StoryCanonRecord {
    return createStoryCanonRecord({
        id,
        title: id,
        category: 'world_rule',
        content: 'This is a confirmed story rule.',
        tags: [],
        scope,
        reviewStatus,
        sourceRefs,
    }, 10);
}

describe('Story Canon archive', () => {
    it('creates a versioned archive tied to one Story Theater family', () => {
        expect(createEmptyStoryCanonArchive('story-1', 15)).toEqual({
            schema: 'sullyos.story-canon',
            version: 1,
            storyId: 'story-1',
            records: [],
            updatedAt: 15,
        });
    });

    it('keeps Story-wide, generation-wide and branch-scoped visibility distinct', () => {
        const records = [
            canon('story-wide', storyWide),
            canon('first-life', firstLife),
            canon('second-life', secondLife),
            canon('mainline-inherited', branchScope, 'user_confirmed', [source('mainline')]),
        ];
        const archive: StoryCanonArchive = {
            ...createEmptyStoryCanonArchive('story-1', 20),
            records,
        };
        const forkKeys = [JSON.stringify(['story-1', 'mainline', 1])];
        expect(selectVisibleStoryCanonRecords(archive, branchRecall, ['mainline'], forkKeys).map(row => row.id))
            .toEqual(['story-wide', 'second-life', 'mainline-inherited']);
        expect(selectVisibleStoryCanonRecords(archive, branchRecall, ['mainline'], []).map(row => row.id))
            .toEqual(['story-wide', 'second-life']);
        expect(selectVisibleStoryCanonRecords(archive, {
            storyId: 'story-1', generationId: 'first-life', branchId: 'mainline',
        }).map(row => row.id)).toEqual(['story-wide', 'first-life']);
    });

    it('does not let child-branch canon leak to siblings or unclassified generations', () => {
        const branch = canon('branch-only', { ...branchScope, branchId: 'white-tower' });
        const forkKeys = [JSON.stringify(['story-1', 'mainline', 1])];
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, branchId: 'sibling' }, ['mainline'], forkKeys)).toBe(false);
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, generationId: undefined }, ['mainline'], forkKeys)).toBe(false);
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, generationId: 'first-life' }, ['mainline'], forkKeys)).toBe(false);
    });

    it('requires explicit inheritance before a branch record is visible to descendants', () => {
        const nonInherited = canon('private-branch', {
            storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'mainline',
        });
        const inherited = { ...nonInherited, scope: { ...nonInherited.scope, inheritToDescendants: true }, sourceRefs: [source('mainline')] };
        const forkKeys = [JSON.stringify(['story-1', 'mainline', 1])];
        expect(canSeeStoryCanonRecord(nonInherited, branchRecall, ['mainline'], forkKeys)).toBe(false);
        expect(canSeeStoryCanonRecord(inherited, branchRecall, ['mainline'], [])).toBe(false);
        expect(canSeeStoryCanonRecord(inherited, branchRecall, ['mainline'], forkKeys)).toBe(true);
        expect(canSeeStoryCanonRecord(nonInherited, { ...branchRecall, branchId: 'mainline' })).toBe(true);
    });

    it('rejects ancestor canon from after the fork and legacy evidence without origin identity', () => {
        const future = canon('future-parent', branchScope, 'user_confirmed', [source('mainline', 9)]);
        const legacy = canon('legacy-parent', branchScope, 'user_confirmed', [{
            kind: 'story_theater', storyId: 'story-1', generationId: 'second-life',
            branchId: 'mainline', messageId: 2, originMessageId: 2, recordedAt: 1002,
        }]);
        const allowed = canon('fork-prefix', branchScope, 'user_confirmed', [source('mainline', 1)]);
        const archive = { ...createEmptyStoryCanonArchive('story-1', 20), records: [future, legacy, allowed] };
        const keys = [JSON.stringify(['story-1', 'mainline', 1])];
        expect(selectPromptEligibleStoryCanonRecords(archive, branchRecall, ['mainline'], keys).map(row => row.id))
            .toEqual(['fork-prefix']);
    });

    it('uses the confirmed story identity namespace for root-scoped canon evidence', () => {
        const record = canon('identity-keyed', branchScope, 'user_confirmed', [source('mainline')]);
        const keys = [JSON.stringify(['confirmed-story-identity', 'mainline', 1])];
        expect(canSeeStoryCanonRecord(record, branchRecall, ['mainline'], keys, 'confirmed-story-identity')).toBe(true);
        expect(canSeeStoryCanonRecord(record, branchRecall, ['mainline'], keys)).toBe(false);
    });

    it('drops malformed, duplicate and foreign-story records without guessing scope', () => {
        const valid = canon('valid', secondLife);
        const malformed = { ...valid, id: 'missing-scope', scope: { storyId: 'story-1', level: 'generation' } };
        const foreign = { ...valid, id: 'foreign', scope: { ...valid.scope, storyId: 'other-story' } };
        const normalized = normalizeStoryCanonArchive({
            schema: 'sullyos.story-canon',
            version: 1,
            storyId: 'story-1',
            records: [valid, { ...valid, title: 'duplicate' }, malformed, foreign],
        }, 'story-1', 20);
        expect(normalized.records.map(row => row.id)).toEqual(['valid']);
    });

    it('demotes source-verified records with no usable evidence to pending review', () => {
        const record = canon('unproven', secondLife, 'source_verified');
        const normalized = normalizeStoryCanonArchive({
            schema: 'sullyos.story-canon',
            version: 1,
            storyId: 'story-1',
            records: [record],
        }, 'story-1', 20);
        expect(normalized.records[0].reviewStatus).toBe('pending_review');
        expect(selectPromptEligibleStoryCanonRecords(normalized, branchRecall)).toEqual([]);
    });

    it('never sends AI-inferred, pending, rejected or inactive canon to the prompt', () => {
        const archive: StoryCanonArchive = {
            ...createEmptyStoryCanonArchive('story-1', 20),
            records: [
                canon('confirmed', secondLife, 'user_confirmed'),
                canon('inferred', secondLife, 'ai_inferred'),
                canon('pending', secondLife, 'pending_review'),
                canon('rejected', secondLife, 'rejected'),
                { ...canon('inactive', secondLife), active: false },
            ],
        };
        expect(selectPromptEligibleStoryCanonRecords(archive, branchRecall).map(row => row.id)).toEqual(['confirmed']);
        const sourceVerifiedWithoutEvidence = canon('source-no-evidence', secondLife, 'source_verified');
        expect(selectPromptEligibleStoryCanonRecords({
            ...archive,
            records: [...archive.records, sourceVerifiedWithoutEvidence],
        }, branchRecall).map(row => row.id)).toEqual(['confirmed']);
    });

    it('keeps a previous version snapshot when an approved record is edited', () => {
        const original = canon('rule-1', secondLife);
        const edited = reviseStoryCanonRecord(original, { content: 'The revised world rule.' }, 30);
        expect(edited.version).toBe(2);
        expect(edited.content).toBe('The revised world rule.');
        expect(edited.revisions).toHaveLength(1);
        expect(edited.revisions[0].content).toBe(original.content);
        expect(edited.revisions[0].version).toBe(1);
    });

    it('normalizes stable person/entity IDs and keeps them in revision history', () => {
        const original = {
            ...canon('linked-rule', secondLife),
            personIds: ['person-1', 'person-1', '  ', 42],
            entityIds: ['white-tower', 'white-tower'],
        };
        const normalized = normalizeStoryCanonArchive({
            schema: 'sullyos.story-canon',
            version: 1,
            storyId: 'story-1',
            records: [original],
        }, 'story-1', 20);
        expect(normalized.records[0].personIds).toEqual(['person-1']);
        expect(normalized.records[0].entityIds).toEqual(['white-tower']);

        const edited = reviseStoryCanonRecord(normalized.records[0], {
            personIds: ['person-2'],
            entityIds: ['north-gate'],
        }, 30);
        expect(edited.personIds).toEqual(['person-2']);
        expect(edited.entityIds).toEqual(['north-gate']);
        expect(edited.revisions[0].personIds).toEqual(['person-1']);
        expect(edited.revisions[0].entityIds).toEqual(['white-tower']);
    });

    it('captures global Canon versions at fork and restores the historical revision after later edits', () => {
        const original = canon('global-before-fork', storyWide);
        const editedAfterFork = reviseStoryCanonRecord(original, {
            content: 'Edited after the branch fork.',
            scope: { storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'later-branch', inheritToDescendants: true },
        }, 30);
        const addedAfterFork = { ...canon('global-after-fork', storyWide), createdInBranchId: 'later-branch' };
        const archive = { ...createEmptyStoryCanonArchive('story-1', 40), records: [editedAfterFork, addedAfterFork] };
        const snapshot = { schema: 'sullyos.story-canon-fork-snapshot' as const, version: 1 as const, canonRecordVersions: { 'global-before-fork': 1 } };
        const visible = selectVisibleStoryCanonRecords(archive, branchRecall, ['mainline'], [], 'story-1', snapshot.canonRecordVersions);
        expect(visible.map(record => record.id)).toEqual(['global-before-fork']);
        expect(visible[0].content).toBe(original.content);
        expect(visible[0].version).toBe(1);
    });

    it('fails closed for legacy branches without a snapshot but keeps current-branch global facts visible', () => {
        const rootGlobal = canon('root-global', storyWide);
        const localGlobal = { ...canon('local-global', storyWide), createdInBranchId: 'white-tower' };
        const archive = { ...createEmptyStoryCanonArchive('story-1', 20), records: [rootGlobal, localGlobal] };
        expect(selectVisibleStoryCanonRecords(archive, branchRecall, ['mainline'], [], 'story-1', {}).map(row => row.id))
            .toEqual(['local-global']);
    });

    it('captures only parent-authored global facts and explicitly inherited branch facts for nested forks', () => {
        const rootFact = canon('root-fact', storyWide);
        const parentGlobal = { ...canon('parent-global', storyWide), createdInBranchId: 'parent-branch' };
        const parentInheritedManual = canon('parent-inherited-manual', {
            storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'parent-branch', inheritToDescendants: true,
        });
        const parentPrivate = canon('parent-private', {
            storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'parent-branch', inheritToDescendants: false,
        });
        const siblingGlobal = { ...canon('sibling-global', storyWide), createdInBranchId: 'sibling-branch' };
        const archive = { ...createEmptyStoryCanonArchive('story-1', 50), records: [rootFact, parentGlobal, parentInheritedManual, parentPrivate, siblingGlobal] };
        const snapshot = createStoryCanonForkSnapshot(archive, {
            parentBranchId: 'parent-branch', rootBranchId: 'story-1',
            inheritedRecordVersions: { 'root-fact': 1 }, verifiedOriginKeys: [],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: true,
        });
        expect(snapshot.canonRecordVersions).toEqual({ 'root-fact': 1, 'parent-global': 1, 'parent-inherited-manual': 1 });
        const historical = createStoryCanonForkSnapshot(archive, {
            parentBranchId: 'parent-branch', rootBranchId: 'story-1',
            inheritedRecordVersions: { 'root-fact': 1 }, verifiedOriginKeys: [],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: false,
        });
        expect(historical.canonRecordVersions).toEqual({ 'root-fact': 1 });
    });

    it('revalidates inherited records against a shorter nested fork prefix', () => {
        const inheritedFact = canon('inherited-floor-four', storyWide, 'source_verified', [{ ...source('story-1', 4), originBranchId: 'story-1' }]);
        const parentSnapshot = createStoryCanonForkSnapshot(
            { ...createEmptyStoryCanonArchive('story-1', 70), records: [inheritedFact] },
            {
                parentBranchId: 'story-1',
                rootBranchId: 'story-1',
                verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1]), JSON.stringify(['story-1', 'story-1', 4])],
                originKeyStoryId: 'story-1',
                parentPrefixVerified: true,
            },
        );
        expect(parentSnapshot.canonRecordVersions).toEqual({ 'inherited-floor-four': 1 });

        const nested = createStoryCanonForkSnapshot(
            createEmptyStoryCanonArchive('story-1', 80),
            {
                parentBranchId: 'parent-branch',
                rootBranchId: 'story-1',
                inheritedRecordVersions: parentSnapshot.canonRecordVersions,
                inheritedRecords: parentSnapshot.canonRecords,
                verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1]), JSON.stringify(['story-1', 'parent-branch', 2])],
                originKeyStoryId: 'story-1',
                parentPrefixVerified: true,
            },
        );
        expect(nested.canonRecordVersions).toEqual({});
        expect(nested.canonRecords).toEqual([]);
    });

    it('keeps source-backed parent facts behind exact prefix proof even when a snapshot is being created', () => {
        const rootScope: StoryCanonScope = { storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'story-1', inheritToDescendants: true };
        const before = canon('before', rootScope, 'user_confirmed', [source('story-1', 1)]);
        const after = canon('after', rootScope, 'user_confirmed', [source('story-1', 9)]);
        const archive = { ...createEmptyStoryCanonArchive('story-1', 60), records: [before, after] };
        const snapshot = createStoryCanonForkSnapshot(archive, {
            parentBranchId: 'story-1', rootBranchId: 'story-1', verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true,
        });
        expect(snapshot.canonRecordVersions).toEqual({ before: 1 });
        const manual = canon('manual-no-source', { storyId: 'story-1', level: 'story' }, 'user_confirmed', []);
        const historical = createStoryCanonForkSnapshot({ ...archive, records: [...archive.records, manual] }, {
            parentBranchId: 'story-1', rootBranchId: 'story-1',
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: false,
        });
        expect(historical.canonRecordVersions).toEqual({ before: 1 });
    });

    it('preserves lifecycle fields in revision snapshots and allows story-time bounds to be cleared', () => {
        const original = {
            ...canon('dated-rule', secondLife),
            validFrom: '兰历 32 年',
            validTo: '兰历 35 年',
        };
        const retired = reviseStoryCanonRecord(original, { active: false }, 40);
        expect(retired.active).toBe(false);
        expect(retired.revisions[0].active).toBe(true);
        const cleared = reviseStoryCanonRecord(retired, { validTo: undefined }, 50);
        expect(cleared.validTo).toBeUndefined();
        expect(cleared.revisions[1].active).toBe(false);
        expect(cleared.revisions[1].validTo).toBe('兰历 35 年');
    });
});
