import { describe, expect, it } from 'vitest';
import { filterExtractionContextForScope } from './extraction';

const scopeA = { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a', confidence: 'user_confirmed' as const };
const scopeB = { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-b', confidence: 'user_confirmed' as const };

describe('filterExtractionContextForScope', () => {
    it('keeps only the requested branch context and unscoped context never receives story-scoped refs', () => {
        const refs = [
            { id: 'same-branch', storyScope: scopeA },
            { id: 'sibling-branch', storyScope: scopeB },
            { id: 'ordinary-memory' },
        ];
        expect(filterExtractionContextForScope(scopeA, refs).map(item => item.id)).toEqual(['same-branch']);
        expect(filterExtractionContextForScope(undefined, refs).map(item => item.id)).toEqual(['ordinary-memory']);
    });
});
