import { describe, expect, it } from 'vitest';
import type { StoryCanonArchive, StoryCanonRecord, StoryCanonScope } from '../types';
import {
    canSeeStoryCanonRecord,
    createEmptyStoryCanonArchive,
    createStoryCanonRecord,
    normalizeStoryCanonArchive,
    matchesStoryCanonRecordQuery,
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

function canon(
    id: string,
    scope: StoryCanonScope,
    reviewStatus: StoryCanonRecord['reviewStatus'] = 'user_confirmed',
): StoryCanonRecord {
    return createStoryCanonRecord({
        id,
        title: id,
        category: 'world_rule',
        content: 'This is a confirmed story rule.',
        tags: [],
        scope,
        reviewStatus,
        sourceRefs: [],
    }, 10);
}

describe('Story Canon search', () => {
    it('uses multi-term AND matching across title, category, content and tags', () => {
        const record = {
            ...canon('tower-rule', secondLife),
            title: '白塔入口规则',
            content: '谢寻确认只有获得许可的人可以离开。',
            tags: ['北境', '世界规则'],
        };
        expect(matchesStoryCanonRecordQuery(record, '白塔 谢寻')).toBe(true);
        expect(matchesStoryCanonRecordQuery(record, '入口 许可 北境')).toBe(true);
        expect(matchesStoryCanonRecordQuery(record, '白塔 不存在的关键词')).toBe(false);
    });

    it('normalizes whitespace and full-width forms, and treats an empty query as no filter', () => {
        const record = { ...canon('query-rule', secondLife), title: '白塔入口' };
        expect(matchesStoryCanonRecordQuery(record, '  白塔　入口  ')).toBe(true);
        expect(matchesStoryCanonRecordQuery(record, '   ')).toBe(true);
    });
});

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
            canon('mainline-inherited', branchScope),
        ];
        const archive: StoryCanonArchive = {
            ...createEmptyStoryCanonArchive('story-1', 20),
            records,
        };
        expect(selectVisibleStoryCanonRecords(archive, branchRecall, ['mainline']).map(row => row.id))
            .toEqual(['story-wide', 'second-life', 'mainline-inherited']);
        expect(selectVisibleStoryCanonRecords(archive, {
            storyId: 'story-1', generationId: 'first-life', branchId: 'mainline',
        }).map(row => row.id)).toEqual(['story-wide', 'first-life']);
    });

    it('does not let child-branch canon leak to siblings or unclassified generations', () => {
        const branch = canon('branch-only', { ...branchScope, branchId: 'white-tower' });
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, branchId: 'sibling' }, ['mainline'])).toBe(false);
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, generationId: undefined }, ['mainline'])).toBe(false);
        expect(canSeeStoryCanonRecord(branch, { ...branchRecall, generationId: 'first-life' }, ['mainline'])).toBe(false);
    });

    it('requires explicit inheritance before a branch record is visible to descendants', () => {
        const nonInherited = canon('private-branch', {
            storyId: 'story-1', level: 'branch', generationId: 'second-life', branchId: 'mainline',
        });
        expect(canSeeStoryCanonRecord(nonInherited, branchRecall, ['mainline'])).toBe(false);
        expect(canSeeStoryCanonRecord(nonInherited, { ...branchRecall, branchId: 'mainline' })).toBe(true);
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
