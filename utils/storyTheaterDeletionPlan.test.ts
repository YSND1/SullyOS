import { describe, expect, it } from 'vitest';
import type { StoryTheaterEntry } from '../types';
import { buildStoryTheaterDeletionOrder } from './storyTheaterDeletionPlan';

const root = (id: string): StoryTheaterEntry => ({ id } as StoryTheaterEntry);
const branch = (id: string, rootId: string, parentId: string): StoryTheaterEntry => ({
    id,
    branch: { rootId, parentId, name: id, forkFloor: 1 },
} as StoryTheaterEntry);

describe('Story Theater branch-family deletion planning', () => {
    it('deletes every descendant before its parent and the root last', () => {
        const main = root('root');
        const first = branch('first', 'root', 'root');
        const sibling = branch('sibling', 'root', 'root');
        const nested = branch('nested', 'root', 'first');
        const third = branch('third', 'root', 'nested');
        const fourth = branch('fourth', 'root', 'third');
        const plan = buildStoryTheaterDeletionOrder(main, [main, first, sibling, nested, third, fourth]);
        const ids = plan.map(entry => entry.id);
        expect(ids.indexOf('fourth')).toBeLessThan(ids.indexOf('third'));
        expect(ids.indexOf('third')).toBeLessThan(ids.indexOf('nested'));
        expect(ids.indexOf('nested')).toBeLessThan(ids.indexOf('first'));
        expect(ids.indexOf('first')).toBeLessThan(ids.indexOf('root'));
        expect(ids.indexOf('sibling')).toBeLessThan(ids.indexOf('root'));
        expect(ids.at(-1)).toBe('root');
        expect(new Set(ids)).toEqual(new Set(['root', 'first', 'sibling', 'nested', 'third', 'fourth']));
    });

    it('deletes only a selected branch subtree, preserving its ancestor and sibling branches', () => {
        const main = root('root');
        const ancestor = branch('ancestor', 'root', 'root');
        const selected = branch('selected', 'root', 'ancestor');
        const child = branch('child', 'root', 'selected');
        const grandchild = branch('grandchild', 'root', 'child');
        const sibling = branch('sibling', 'root', 'ancestor');
        const foreignRoot = root('foreign-root');
        const foreign = branch('foreign-child', 'foreign-root', 'selected');
        const plan = buildStoryTheaterDeletionOrder(
            selected,
            [main, ancestor, selected, child, grandchild, sibling, foreignRoot, foreign],
        );
        expect(plan.map(entry => entry.id)).toEqual(['grandchild', 'child', 'selected']);
        expect(plan.map(entry => entry.id)).not.toContain('ancestor');
        expect(plan.map(entry => entry.id)).not.toContain('sibling');
        expect(plan.map(entry => entry.id)).not.toContain('foreign-child');
    });

    it('includes same-family descendants linked through the selected branch but not unrelated orphans', () => {
        const selected = branch('selected', 'root', 'root');
        const child = branch('child', 'root', 'selected');
        const orphan = branch('orphan', 'root', 'missing-parent');
        const foreign = branch('foreign', 'elsewhere', 'selected');
        expect(buildStoryTheaterDeletionOrder(selected, [selected, child, orphan, foreign]).map(entry => entry.id))
            .toEqual(['child', 'selected']);
    });

    it('fails closed on duplicate IDs and cyclic parent chains before returning any order', () => {
        const main = root('root');
        const first = branch('first', 'root', 'second');
        const second = branch('second', 'root', 'first');
        expect(() => buildStoryTheaterDeletionOrder(main, [main, first, second]))
            .toThrow('循环');
        expect(() => buildStoryTheaterDeletionOrder(main, [main, first, { ...first }]))
            .toThrow('重复');
    });

    it('rejects a stale selected branch that is no longer present in the current entry snapshot', () => {
        const staleSelection = branch('selected', 'root', 'root');
        const remaining = [root('root'), branch('survivor', 'root', 'root')];
        expect(() => buildStoryTheaterDeletionOrder(staleSelection, remaining))
            .toThrow('已不存在');
    });

    it('rejects a selected branch whose parent changed after the selection snapshot', () => {
        const selectedSnapshot = branch('selected', 'root', 'old-parent');
        const currentSelected = branch('selected', 'root', 'new-parent');
        expect(() => buildStoryTheaterDeletionOrder(selectedSnapshot, [
            root('root'), branch('old-parent', 'root', 'root'), currentSelected,
        ])).toThrow('已变化');
    });

    it('can plan a remaining root family after a prior leaf was already deleted', () => {
        const main = root('root');
        const parent = branch('parent', 'root', 'root');
        const survivingChild = branch('surviving-child', 'root', 'parent');
        expect(buildStoryTheaterDeletionOrder(main, [main, parent, survivingChild]).map(entry => entry.id))
            .toEqual(['surviving-child', 'parent', 'root']);
    });

    it('returns the current root snapshot rather than the stale selected object', () => {
        const staleRoot = { ...root('root'), title: 'stale title' } as StoryTheaterEntry;
        const currentRoot = { ...root('root'), title: 'current title' } as StoryTheaterEntry;
        const plan = buildStoryTheaterDeletionOrder(staleRoot, [currentRoot]);
        expect(plan[0]).toBe(currentRoot);
    });

    it('returns the current branch snapshot rather than the stale selected object', () => {
        const staleSelection = { ...branch('selected', 'root', 'root'), title: 'stale title' } as StoryTheaterEntry;
        const currentSelection = { ...branch('selected', 'root', 'root'), title: 'current title' } as StoryTheaterEntry;
        const plan = buildStoryTheaterDeletionOrder(staleSelection, [root('root'), currentSelection]);
        expect(plan[0]).toBe(currentSelection);
    });


    it('rejects a selected branch whose parent points to itself', () => {
        const selfParent = branch('self-parent', 'root', 'self-parent');
        expect(() => buildStoryTheaterDeletionOrder(selfParent, [root('root'), selfParent]))
            .toThrow('循环');
    });


    it('returns current descendant snapshots throughout a selected subtree plan', () => {
        const selectedSnapshot = branch('selected', 'root', 'root');
        const currentSelected = { ...branch('selected', 'root', 'root'), title: 'current selected' } as StoryTheaterEntry;
        const currentChild = { ...branch('child', 'root', 'selected'), title: 'current child' } as StoryTheaterEntry;
        const plan = buildStoryTheaterDeletionOrder(selectedSnapshot, [
            root('root'),
            currentSelected,
            currentChild,
        ]);
        expect(plan).toHaveLength(2);
        expect(plan[0]).toBe(currentChild);
        expect(plan[1]).toBe(currentSelected);
    });

});
