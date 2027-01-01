import { describe, expect, it } from 'vitest';
import type { EventBox, MemoryNode } from './types';
import { buildEventBoxSplitSnapshot, parseEventBoxSemanticSplitProposal } from './eventSplitAnalysis';

const scope = { storyId: 'story-a', generationId: 'generation-1', branchId: 'main', confidence: 'user_confirmed' as const };
const box: EventBox = {
    id: 'box-a', charId: 'char-a', name: '一次出游', tags: ['trip'], summaryNodeId: null,
    liveMemoryIds: ['a', 'b', 'c', 'd'], archivedMemoryIds: [], compressionCount: 0,
    createdAt: 1, updatedAt: 2, lastCompressedAt: null, storyScope: scope,
};
const node = (id: string, content = id): MemoryNode => ({
    id, charId: 'char-a', content, room: 'living_room', tags: ['trip'], importance: 5,
    mood: 'neutral', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0,
    eventBoxId: box.id, storyScope: scope,
});
const members = ['a', 'b', 'c', 'd'].map(id => node(id));

describe('EventBox semantic split snapshot', () => {
    it('is deterministic regardless of member input order', () => {
        expect(buildEventBoxSplitSnapshot(box, members).snapshot)
            .toBe(buildEventBoxSplitSnapshot(box, [...members].reverse()).snapshot);
    });

    it('changes when source content or EventBox membership changes', () => {
        const original = buildEventBoxSplitSnapshot(box, members).snapshot;
        expect(buildEventBoxSplitSnapshot(box, [node('a', 'edited'), ...members.slice(1)]).snapshot).not.toBe(original);
        expect(buildEventBoxSplitSnapshot({ ...box, name: '另一件事' }, members).snapshot).not.toBe(original);
    });

    it('rejects duplicate IDs and members owned by another character', () => {
        expect(() => buildEventBoxSplitSnapshot(box, [members[0], members[0]])).toThrow('拆分快照');
        expect(() => buildEventBoxSplitSnapshot(box, [{ ...members[0], charId: 'other' }])).toThrow('其他角色');
    });

    it('rejects members outside the box, summary-covered members, and live/archive inconsistencies', () => {
        expect(() => buildEventBoxSplitSnapshot(box, [node('outside')])).toThrow('未归属');
        const coveredBox = { ...box, summaryCoveredMemoryIds: ['a'] };
        expect(() => buildEventBoxSplitSnapshot(coveredBox, members)).toThrow('摘要覆盖');
        const archivedBox = {
            ...box,
            liveMemoryIds: ['a', 'b', 'c'],
            archivedMemoryIds: ['d'],
        };
        expect(() => buildEventBoxSplitSnapshot(archivedBox, members)).toThrow('未归属');
    });

    it('binds source lineage pointers and time anchors into the exact snapshot', () => {
        const original = buildEventBoxSplitSnapshot(box, members).snapshot;
        const withParent = members.map((item, index) => index === 0 ? { ...item, sourceId: 'parent-a' } : item);
        expect(buildEventBoxSplitSnapshot(box, withParent).snapshot).not.toBe(original);
        const withTimeAnchor = members.map((item, index) => index === 0
            ? { ...item, relativeTimeAnchor: { dateKey: 'second-life-day-3', source: 'message' as const, messageId: 900 } }
            : item);
        expect(buildEventBoxSplitSnapshot(box, withTimeAnchor).snapshot).not.toBe(original);
    });
});

describe('strict semantic split proposal parser', () => {
    it('accepts a complete, non-overlapping partition of all supplied members', () => {
        const result = parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [
                { label: '旅途前段', reason: '一组成员围绕出发准备。', memoryNodeIds: ['a', 'b'] },
                { label: '旅途后段', reason: '另一组成员围绕返程。', memoryNodeIds: ['c', 'd'] },
            ],
        }), ['a', 'b', 'c', 'd']);
        expect(result.map(group => group.memoryNodeIds)).toEqual([['a', 'b'], ['c', 'd']]);
    });

    it('accepts explicit uncertainty only when every input member is accounted for exactly once', () => {
        const result = parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [{ label: '较明确的事件', reason: '存在共同事件线索。', memoryNodeIds: ['a', 'b'] }],
            uncertainMemoryNodeIds: ['c', 'd'],
            uncertaintyNote: '这两条来源不足以判断。',
        }), ['a', 'b', 'c', 'd']);
        expect(result).toHaveLength(2);
        expect(result[1]).toMatchObject({ uncertain: true, memoryNodeIds: ['c', 'd'] });
    });

    it('rejects missing, duplicated, or unknown IDs instead of returning a partial split', () => {
        expect(() => parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [{ memoryNodeIds: ['a'] }, { memoryNodeIds: ['b', 'c'] }],
        }), ['a', 'b', 'c', 'd'])).toThrow('没有为每条输入记忆分配');
        expect(() => parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [{ memoryNodeIds: ['a', 'b'] }, { memoryNodeIds: ['b', 'c', 'd'] }],
        }), ['a', 'b', 'c', 'd'])).toThrow('未知或重复');
        expect(() => parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [{ memoryNodeIds: ['a', 'b'] }, { memoryNodeIds: ['c', 'not-real'] }],
        }), ['a', 'b', 'c', 'd'])).toThrow('未知或重复');
    });

    it('rejects a response that does not actually propose multiple groups', () => {
        expect(() => parseEventBoxSemanticSplitProposal(JSON.stringify({
            groups: [{ memoryNodeIds: ['a', 'b', 'c', 'd'] }],
        }), ['a', 'b', 'c', 'd'])).toThrow('至少两个');
    });
});
