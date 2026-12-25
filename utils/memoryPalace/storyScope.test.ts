import { describe, expect, it } from 'vitest';
import type { Message } from '../../types';
import type { MemoryStoryScope } from './types';
import { canGroupStoryScopedMemories, canRecallMemoryStoryScope, canShareMemoryStoryScope, groupMessagesByMemoryStoryScope, resolveMemoryStoryScopeFromMessages } from './storyScope';

const firstLife: MemoryStoryScope = {
    storyId: 'suyu-main',
    generationId: 'first-life',
    branchId: 'mainline',
    generationLabel: '第一世',
    confidence: 'user_confirmed',
};
const secondLife: MemoryStoryScope = {
    storyId: 'suyu-main',
    generationId: 'second-life',
    branchId: 'mainline',
    generationLabel: '第二世',
    confidence: 'user_confirmed',
};

describe('story memory isolation scope', () => {
    it('keeps First Life and Second Life separate even when they share one story continuity', () => {
        expect(canShareMemoryStoryScope(firstLife, secondLife)).toBe(false);
        expect(canGroupStoryScopedMemories([firstLife, secondLife])).toBe(false);
    });

    it('requires the same branch as well as the same generation', () => {
        expect(canShareMemoryStoryScope(firstLife, { ...firstLife, branchId: 'white-tower' })).toBe(false);
    });

    it('does not silently mix scoped memories with legacy/unclassified memories', () => {
        expect(canShareMemoryStoryScope(firstLife, undefined)).toBe(false);
        expect(canShareMemoryStoryScope(undefined, secondLife)).toBe(false);
        expect(canShareMemoryStoryScope(undefined, undefined)).toBe(true);
    });

    it('rejects incomplete scope keys', () => {
        expect(canShareMemoryStoryScope({ ...firstLife, generationId: ' ' }, firstLife)).toBe(false);
    });

    it('allows grouping when every memory has the same complete scope', () => {
        expect(canGroupStoryScopedMemories([firstLife, { ...firstLife }, { ...firstLife }])).toBe(true);
    });

    it('allows explicitly listed ancestors but rejects sibling branches in isolated recall mode', () => {
        const current = { ...secondLife, branchId: 'white-tower', allowedBranchIds: ['white-tower', 'mainline'] };
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'white-tower' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'other-branch' })).toBe(false);
        expect(canRecallMemoryStoryScope(current, firstLife)).toBe(false);
        expect(canRecallMemoryStoryScope(undefined, firstLife)).toBe(true);
    });

    it('recalls every confirmed generation and branch when shared-worldline mode is enabled', () => {
        const current = { ...secondLife, branchId: 'white-tower', sharedWorldlines: true };
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'another-if' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, firstLife)).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...firstLife, branchId: 'first-life-if' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, storyId: 'another-story' })).toBe(false);
        expect(canRecallMemoryStoryScope(current, undefined)).toBe(false);
    });

    it('splits extraction buffers at real-time companion generation boundaries without reordering messages', () => {
        const message = (id: string, scope?: MemoryStoryScope) => ({
            id,
            metadata: scope ? { source: 'story_theater_memory', memoryStoryScope: scope } : { source: 'chat' },
        });
        const grouped = groupMessagesByMemoryStoryScope([
            message('a1', firstLife),
            message('a2', firstLife),
            message('legacy'),
            message('b1', secondLife),
            message('b2', secondLife),
        ]);
        expect(grouped.map(group => group.map(row => row.id))).toEqual([
            ['a1', 'a2'],
            ['legacy'],
            ['b1', 'b2'],
        ]);
    });

    it('infers a scope only when an entire extraction batch contains the same confirmed Story Theater mirror scope', () => {
        const mirror = (scope: MemoryStoryScope): Pick<Message, 'metadata'> => ({
            metadata: { source: 'story_theater_memory', memoryStoryScope: scope },
        });
        expect(resolveMemoryStoryScopeFromMessages([mirror(secondLife), mirror({ ...secondLife })])).toEqual(secondLife);
        expect(resolveMemoryStoryScopeFromMessages([mirror(firstLife), mirror(secondLife)])).toBeUndefined();
        expect(resolveMemoryStoryScopeFromMessages([mirror(secondLife), { metadata: { source: 'chat' } }])).toBeUndefined();
        expect(resolveMemoryStoryScopeFromMessages([{ metadata: { source: 'story_theater_memory' } }])).toBeUndefined();
    });
});
