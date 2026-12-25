import { describe, expect, it } from 'vitest';
import type { EventBox, MemoryLink, MemoryNode } from './types';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB } from './db';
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


describe('audited EventBox relationship edits', () => {
    const charId = () => `event_graph_relation_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const storedBox = (id: string, owner: string): EventBox => ({
        id, charId: owner, name: id, tags: [], summaryNodeId: `${id}-summary`,
        liveMemoryIds: [`${id}-live`], archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null,
    });
    const storedNode = (id: string, owner: string): MemoryNode => ({
        id, charId: owner, content: id, room: 'living_room', tags: [], importance: 5,
        mood: 'neutral', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0,
    });

    it('stores an added directed relation and undo removes only that relation', async () => {
        const owner = charId();
        const a = storedBox(`${owner}-a`, owner);
        const b = storedBox(`${owner}-b`, owner);
        for (const box of [a, b]) await EventBoxDB.save(box);
        for (const id of [a.summaryNodeId!, b.summaryNodeId!]) await MemoryNodeDB.save(storedNode(id, owner));

        const added = await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'causal', 'add');
        expect(added.changed).toBe(true);
        const savedLinks = await MemoryLinkDB.getByNodeId(a.summaryNodeId!);
        expect(savedLinks).toMatchObject([{ sourceId: a.summaryNodeId, targetId: b.summaryNodeId, type: 'causal' }]);
        const withHistory = await EventBoxDB.getById(a.id);
        expect(withHistory?.relationHistory?.[0]).toMatchObject({
            action: 'add', sourceBoxId: a.id, targetBoxId: b.id, relationType: 'causal',
        });

        const undone = await MemoryLinkDB.undoEventBoxRelation(owner, a.id, added.audit!.id);
        expect(undone.undone).toBe(true);
        expect(await MemoryLinkDB.getByNodeId(a.summaryNodeId!)).toEqual([]);
        expect((await EventBoxDB.getById(a.id))?.relationHistory?.[0]?.undoneAt).toBeTypeOf('number');
    });

    it('removes every matching member-level link and restores them on undo', async () => {
        const owner = charId();
        const a = storedBox(`${owner}-a`, owner);
        const b = storedBox(`${owner}-b`, owner);
        a.liveMemoryIds = [`${a.id}-live-1`, `${a.id}-live-2`];
        b.liveMemoryIds = [`${b.id}-live-1`, `${b.id}-live-2`];
        for (const box of [a, b]) await EventBoxDB.save(box);
        for (const id of [...a.liveMemoryIds, ...b.liveMemoryIds]) await MemoryNodeDB.save(storedNode(id, owner));
        const original: MemoryLink[] = [
            { id: `${owner}-l1`, sourceId: a.liveMemoryIds[0], targetId: b.liveMemoryIds[0], type: 'person', strength: 0.5 },
            { id: `${owner}-l2`, sourceId: a.liveMemoryIds[1], targetId: b.liveMemoryIds[1], type: 'person', strength: 0.8 },
        ];
        for (const link of original) await MemoryLinkDB.save(link);

        const removed = await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'person', 'remove');
        expect(removed.changed).toBe(true);
        expect(await MemoryLinkDB.getByNodeId(a.liveMemoryIds[0])).toEqual([]);
        expect(removed.audit?.removedLinks).toHaveLength(2);

        const undone = await MemoryLinkDB.undoEventBoxRelation(owner, a.id, removed.audit!.id);
        expect(undone).toMatchObject({ undone: true, restored: 2 });
        const restored = (await Promise.all(a.liveMemoryIds.map(id => MemoryLinkDB.getByNodeId(id)))).flat();
        expect(restored.map(link => link.id).sort()).toEqual(original.map(link => link.id).sort());
        const history = (await EventBoxDB.getById(a.id))?.relationHistory;
        expect(history?.[0]?.undoneAt).toBeTypeOf('number');
    });
    it('loads links for multiple member nodes in one batched IndexedDB read and deduplicates them', async () => {
        const owner = `event_graph_batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const [a, b, c] = ['a', 'b', 'c'].map(id => `${owner}-${id}`);
        const links: MemoryLink[] = [
            { id: `${owner}-ab`, sourceId: a, targetId: b, type: 'person', strength: 0.5 },
            { id: `${owner}-ca`, sourceId: c, targetId: a, type: 'causal', strength: 0.7 },
            { id: `${owner}-ac`, sourceId: a, targetId: c, type: 'temporal', strength: 0.6 },
        ];
        await MemoryLinkDB.saveMany(links);
        const found = await MemoryLinkDB.getByNodeIds([a, c, a]);
        expect(found.map(link => link.id).sort()).toEqual(links.map(link => link.id).sort());
        expect(await MemoryLinkDB.getByNodeIds([])).toEqual([]);
    });

    it('preserves relationship audits when stale EventBox snapshots are saved singly or in batches', async () => {
        const owner = charId();
        const a = storedBox(`${owner}-a`, owner);
        const b = storedBox(`${owner}-b`, owner);
        await EventBoxDB.save(a);
        await EventBoxDB.save(b);
        await MemoryNodeDB.save(storedNode(a.summaryNodeId!, owner));
        await MemoryNodeDB.save(storedNode(b.summaryNodeId!, owner));
        const staleSnapshot = { ...a, name: '旧界面快照' };

        await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'causal', 'add');
        await EventBoxDB.save(staleSnapshot);
        expect((await EventBoxDB.getById(a.id))?.relationHistory).toHaveLength(1);

        await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'person', 'add');
        await EventBoxDB.saveMany([staleSnapshot]);
        const history = (await EventBoxDB.getById(a.id))?.relationHistory;
        expect(history?.map(item => item.relationType).sort()).toEqual(['causal', 'person']);
    });

    it('refuses to restore removed relations after the target EventBox was deleted', async () => {
        const owner = charId();
        const a = storedBox(`${owner}-a`, owner);
        const b = storedBox(`${owner}-b`, owner);
        await EventBoxDB.save(a);
        await EventBoxDB.save(b);
        await MemoryNodeDB.save(storedNode(a.summaryNodeId!, owner));
        await MemoryNodeDB.save(storedNode(b.summaryNodeId!, owner));
        const link: MemoryLink = {
            id: `${owner}-orphan-check`, sourceId: a.summaryNodeId!, targetId: b.summaryNodeId!,
            type: 'person', strength: 0.7,
        };
        await MemoryLinkDB.save(link);
        const removed = await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'person', 'remove');
        expect(removed.changed).toBe(true);
        await EventBoxDB.delete(b.id);

        await expect(MemoryLinkDB.undoEventBoxRelation(owner, a.id, removed.audit!.id))
            .rejects.toThrow('目标事件盒已不存在');
        expect(await MemoryLinkDB.getByNodeId(a.summaryNodeId!)).toEqual([]);
        expect((await EventBoxDB.getById(a.id))?.relationHistory?.[0]?.undoneAt).toBeUndefined();
    });

});
