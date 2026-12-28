import { describe, expect, it } from 'vitest';
import type { MemoryNode } from './types';
import { filterMemoryOrganizerNodes, matchesMemoryOrganizerFilters, splitMemoryOrganizerNodes } from './organizer';

const node = (id: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
    id,
    charId: 'suyu',
    content: `记忆 ${id}`,
    room: 'living_room',
    tags: [],
    importance: 5,
    mood: 'neutral',
    embedded: false,
    createdAt: 1,
    lastAccessedAt: 1,
    accessCount: 0,
    ...extra,
});

describe('Memory Organizer imported / pending-provenance memories', () => {
    it('shows imported nodes with no source floors in the unlinked group, without inventing provenance', () => {
        const imported = node('imported', {
            storyScope: {
                storyId: 'suyu-mainline',
                storyLabel: '苏予主线',
                generationId: 'second-life',
                branchId: 'modern',
                generationLabel: '第二世',
                confidence: 'user_confirmed',
            },
        });
        const sourced = node('sourced', {
            sourceRefs: [{
                kind: 'story_theater',
                storyId: 'suyu-mainline',
                generationId: 'second-life',
                branchId: 'modern',
                messageId: 12,
                originMessageId: 12,
                originConfidence: 'stable',
                recordedAt: 100,
            }],
        });
        const groups = splitMemoryOrganizerNodes([imported, sourced]);
        expect(groups.sourced.map(item => item.id)).toEqual(['sourced']);
        expect(groups.unlinked.map(item => item.id)).toEqual(['imported']);
        expect(groups.unlinked[0].sourceRefs).toBeUndefined();
        expect(groups.unlinked[0].storyScope?.generationLabel).toBe('第二世');
    });

    it('keeps plain imported memories visible under all filters, but filters only on existing metadata', () => {
        const imported = node('old-import');
        expect(matchesMemoryOrganizerFilters(imported, {})).toBe(true);
        expect(matchesMemoryOrganizerFilters(imported, { branchId: 'all', generationId: 'all' })).toBe(true);
        expect(matchesMemoryOrganizerFilters(imported, { branchId: 'branch-a' })).toBe(false);
        expect(matchesMemoryOrganizerFilters(imported, { generationId: 'unclassified' })).toBe(true);
    });

    it('filters scoped imported memories by their existing Story / Generation / Branch metadata', () => {
        const imported = node('suyu-second-life', {
            content: '苏予在现代生活',
            tags: ['苏予', '现代'],
            storyScope: {
                storyId: 'suyu-mainline',
                storyLabel: '苏予主线',
                generationId: 'second-life',
                branchId: 'modern',
                generationLabel: '第二世',
                confidence: 'user_confirmed',
            },
        });
        expect(matchesMemoryOrganizerFilters(imported, { branchId: 'modern', generationId: 'second-life' })).toBe(true);
        expect(matchesMemoryOrganizerFilters(imported, { branchId: 'first-life' })).toBe(false);
        expect(matchesMemoryOrganizerFilters(imported, { generationId: 'first-life' })).toBe(false);
        expect(matchesMemoryOrganizerFilters(imported, { query: '苏予' })).toBe(true);
        expect(matchesMemoryOrganizerFilters(imported, { query: '没有的关键词' })).toBe(false);
    });

    it('applies the same query, branch, and generation filters before graph projection', () => {
        const current = node('current', {
            content: '白塔的夜晚',
            storyScope: { storyId: 'suyu', generationId: 'second-life', branchId: 'white-tower', confidence: 'user_confirmed' },
        });
        const sibling = node('sibling', {
            content: '白塔的夜晚',
            storyScope: { storyId: 'suyu', generationId: 'second-life', branchId: 'other-branch', confidence: 'user_confirmed' },
        });
        const otherGeneration = node('other-generation', {
            content: '白塔的夜晚',
            storyScope: { storyId: 'suyu', generationId: 'first-life', branchId: 'white-tower', confidence: 'user_confirmed' },
        });
        const unrelatedQuery = node('unrelated', {
            content: '另一处场景',
            storyScope: { storyId: 'suyu', generationId: 'second-life', branchId: 'white-tower', confidence: 'user_confirmed' },
        });

        expect(filterMemoryOrganizerNodes([current, sibling, otherGeneration, unrelatedQuery], {
            query: '白塔', branchId: 'white-tower', generationId: 'second-life',
        }).map(item => item.id)).toEqual(['current']);
    });

});
