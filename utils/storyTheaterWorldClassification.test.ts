import { describe, expect, it } from 'vitest';
import { matchesWorldPrimaryCategory, resolveWorldPrimaryCategoryId } from './storyWorldClassification';

const categories = [{ id: 'fantasy', label: '奇幻' }, { id: 'modern', label: '现代' }];

describe('world primary category is independent from behavior kind', () => {
    it('keeps a valid explicit user category', () => { expect(resolveWorldPrimaryCategoryId('fantasy', categories)).toBe('fantasy'); });
    it('places legacy worlds without categoryId into unclassified', () => {
        expect(resolveWorldPrimaryCategoryId(undefined, categories)).toBe('unclassified');
        expect(resolveWorldPrimaryCategoryId(null, categories)).toBe('unclassified');
    });
    it('places stale category references into unclassified without mutating source', () => {
        const categoryId = 'deleted-category';
        expect(resolveWorldPrimaryCategoryId(categoryId, categories)).toBe('unclassified');
        expect(categoryId).toBe('deleted-category');
    });
    it('never infers a category from behavior kind', () => {
        const world = { kind: 'compass', categoryId: undefined };
        expect(matchesWorldPrimaryCategory(world, 'compass', categories)).toBe(false);
        expect(matchesWorldPrimaryCategory(world, 'unclassified', categories)).toBe(true);
    });
    it('keeps all inclusive and filters only by explicit categoryId', () => {
        expect(matchesWorldPrimaryCategory({ categoryId: undefined }, 'all', categories)).toBe(true);
        expect(matchesWorldPrimaryCategory({ categoryId: 'modern' }, 'modern', categories)).toBe(true);
        expect(matchesWorldPrimaryCategory({ categoryId: 'modern' }, 'fantasy', categories)).toBe(false);
    });
});
