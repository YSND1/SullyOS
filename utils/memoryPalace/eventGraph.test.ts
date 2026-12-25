import { describe, expect, it } from 'vitest';
import type { EventBox, MemoryLink, MemoryNode } from './types';
import { buildMemoryEventGraphElements } from './eventGraph';

const makeBox = (id: string, extra: Partial<EventBox> = {}): EventBox => ({
    id, charId: 'char', name: id, tags: [], summaryNodeId: `summary-${id}`,
    liveMemoryIds: [`memory-${id}`], archivedMemoryIds: [], compressionCount: 0,
    createdAt: 1, updatedAt: 1, lastCompressedAt: null, ...extra,
});
const makeNode = (id: string, content: string): MemoryNode => ({
    id, charId: 'char', content, room: 'living_room', tags: [], importance: 5,
    mood: 'neutral', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0,
});

describe('Memory EventBox graph projection', () => {
    it('projects predecessor chains and typed MemoryLinks to directed event edges', () => {
        const boxes = [makeBox('a'), makeBox('b', { predecessorBoxId: 'a' }), makeBox('c')];
        const memories = [makeNode('summary-a', '开端'), makeNode('memory-a', '第一次相遇'), makeNode('summary-b', '关系发展'), makeNode('memory-b', '开始信任'), makeNode('summary-c', '冲突'), makeNode('memory-c', '发生争执')];
        const links: MemoryLink[] = [{ id: 'link-1', sourceId: 'memory-a', targetId: 'memory-c', type: 'causal', strength: 0.8 }];
        const result = buildMemoryEventGraphElements(boxes, memories, links);
        expect(result.nodes).toHaveLength(3);
        expect(result.edges.map(edge => [edge.data.sourceBoxId, edge.data.targetBoxId, edge.data.relationType])).toEqual([
            ['a', 'b', 'predecessor'], ['a', 'c', 'causal'],
        ]);
        expect(result.edges[1].data.linkIds).toEqual(['link-1']);
    });

    it('aggregates multiple links of the same relation but preserves the real link IDs', () => {
        const links: MemoryLink[] = [
            { id: 'first', sourceId: 'memory-a', targetId: 'memory-b', type: 'person', strength: 0.4 },
            { id: 'second', sourceId: 'summary-a', targetId: 'summary-b', type: 'person', strength: 0.8 },
        ];
        const result = buildMemoryEventGraphElements([makeBox('a'), makeBox('b')], [], links);
        expect(result.edges).toHaveLength(1);
        expect(result.edges[0].data.linkIds).toEqual(['first', 'second']);
        expect(result.edges[0].data.weight).toBe(0.8);
    });

    it('does not create edges to boxes outside the current scope', () => {
        const result = buildMemoryEventGraphElements([makeBox('a')], [], [
            { id: 'link', sourceId: 'memory-a', targetId: 'memory-b', type: 'person', strength: 0.5 },
        ]);
        expect(result.edges).toHaveLength(0);
    });

    it('includes event summary and tags in graph search text', () => {
        const result = buildMemoryEventGraphElements(
            [makeBox('a', { name: '谢府宴', tags: ['初识', '宴会'] })],
            [makeNode('summary-a', '苏予在宴会上再次见到谢寻。')], [],
        );
        expect(result.nodes[0].data.searchText).toContain('谢府宴');
        expect(result.nodes[0].data.searchText).toContain('谢寻');
    });
});
