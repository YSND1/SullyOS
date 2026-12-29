import { describe, expect, it, vi } from 'vitest';
import type { EventBox, MemoryLink, MemoryNode } from './types';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB } from './db';
import { manuallyBindMemories, removeMemoryFromBox } from './eventBox';
import { buildMemoryEventGraphElements, suggestEventBoxMergeCandidates, suggestEventBoxSplitGroups } from './eventGraph';
import { buildEventBoxSplitSnapshot } from './eventSplitAnalysis';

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

    it('keeps new membership when the wall clock moves behind the box revision', async () => {
        const owner = charId();
        const box = storedBox(`${owner}-box`);
        box.updatedAt = 5_000;
        const existing = storedNode(`${owner}-existing`, owner);
        existing.eventBoxId = box.id;
        const incoming = storedNode(`${owner}-incoming`, owner);
        box.liveMemoryIds = [existing.id];
        await EventBoxDB.save(box);
        await MemoryNodeDB.saveMany([existing, incoming]);

        vi.spyOn(Date, 'now').mockReturnValue(1_000);
        await manuallyBindMemories(owner, incoming.id, existing.id);
        const saved = (await EventBoxDB.getById(box.id))!;
        expect(saved.liveMemoryIds).toEqual([existing.id, incoming.id]);
        expect(saved.updatedAt).toBeGreaterThan(5_000);
        expect((await MemoryNodeDB.getById(incoming.id))?.eventBoxId).toBe(box.id);
        vi.restoreAllMocks();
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
    it('loads links across bounded batches and both indexes without duplicates', async () => {
        const owner = `event_graph_batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const ids = Array.from({ length: 252 }, (_, index) => `${owner}-${index}`);
        const links: MemoryLink[] = [
            { id: `${owner}-first-last`, sourceId: ids[0], targetId: ids[251], type: 'person', strength: 0.5 },
            { id: `${owner}-last-first`, sourceId: ids[250], targetId: ids[1], type: 'causal', strength: 0.7 },
        ];
        await MemoryLinkDB.saveMany(links);
        const found = await MemoryLinkDB.getByNodeIds([...ids, ids[0]]);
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

    it('does not restore a removed relation after either endpoint leaves its recorded box', async () => {
        const owner = charId();
        const a = storedBox(`${owner}-a`, owner);
        const b = storedBox(`${owner}-b`, owner);
        const c = storedBox(`${owner}-c`, owner);
        a.liveMemoryIds = [`${a.id}-source`];
        b.liveMemoryIds = [`${b.id}-target`];
        c.liveMemoryIds = [];
        for (const box of [a, b, c]) await EventBoxDB.save(box);
        const sourceNode = storedNode(a.liveMemoryIds[0], owner);
        const targetNode = storedNode(b.liveMemoryIds[0], owner);
        await MemoryNodeDB.saveMany([sourceNode, targetNode]);
        await MemoryLinkDB.save({
            id: `${owner}-moved-endpoint`,
            sourceId: sourceNode.id,
            targetId: targetNode.id,
            type: 'person',
            strength: 0.7,
        });
        const removed = await MemoryLinkDB.changeEventBoxRelation(owner, a.id, b.id, 'person', 'remove');
        expect(removed.changed).toBe(true);

        // Move the source endpoint from A to C after the relation was removed.
        const freshA = (await EventBoxDB.getById(a.id))!;
        const freshC = (await EventBoxDB.getById(c.id))!;
        await EventBoxDB.save({ ...freshA, liveMemoryIds: [] });
        await EventBoxDB.save({ ...freshC, liveMemoryIds: [sourceNode.id] });
        await MemoryNodeDB.save({ ...sourceNode, eventBoxId: c.id });

        const undone = await MemoryLinkDB.undoEventBoxRelation(owner, a.id, removed.audit!.id);
        expect(undone).toMatchObject({ undone: true, restored: 0 });
        expect(await MemoryLinkDB.getByNodeId(sourceNode.id)).toEqual([]);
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


describe('EventBox summary coverage across merges', () => {
    it('inherits coverage from a demoted legacy secondary summary without using story timestamps', async () => {
        const charId = `event_box_merge_coverage_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const primary: EventBox = {
            id: `${charId}-primary`, charId, name: '主盒', tags: [], summaryNodeId: `${charId}-primary-summary`,
            liveMemoryIds: [`${charId}-primary-live`], archivedMemoryIds: [`${charId}-primary-old`],
            summaryCoveredMemoryIds: [`${charId}-primary-old`],
            compressionCount: 3, createdAt: 1, updatedAt: 1, lastCompressedAt: 10,
        };
        const secondary: EventBox = {
            id: `${charId}-secondary`, charId, name: '副盒', tags: [], summaryNodeId: `${charId}-secondary-summary`,
            liveMemoryIds: [`${charId}-secondary-live`], archivedMemoryIds: [`${charId}-secondary-old`],
            compressionCount: 1, createdAt: 2, updatedAt: 2, lastCompressedAt: 20,
        };
        const pSummary = makeNode(primary.summaryNodeId!, '主盒摘要');
        pSummary.isBoxSummary = true;
        pSummary.eventBoxId = primary.id;
        const sSummary = makeNode(secondary.summaryNodeId!, '副盒旧摘要');
        sSummary.isBoxSummary = true;
        sSummary.eventBoxId = secondary.id;
        const pLive = makeNode(primary.liveMemoryIds[0], '主盒新成员');
        pLive.eventBoxId = primary.id;
        const pOld = makeNode(primary.archivedMemoryIds[0], '主盒摘要覆盖成员');
        pOld.eventBoxId = primary.id;
        pOld.archived = true;
        const sLive = makeNode(secondary.liveMemoryIds[0], '副盒活动成员');
        sLive.eventBoxId = secondary.id;
        const sOld = makeNode(secondary.archivedMemoryIds[0], '副盒摘要覆盖成员');
        sOld.eventBoxId = secondary.id;
        sOld.archived = true;
        for (const item of [pSummary, sSummary, pLive, pOld, sLive, sOld]) await MemoryNodeDB.save(item);
        await EventBoxDB.save(primary);
        await EventBoxDB.save(secondary);

        const merged = await manuallyBindMemories(charId, pLive.id, sLive.id);
        expect(merged?.id).toBe(primary.id);
        expect(merged?.summaryNodeId).toBe(pSummary.id);
        expect(merged?.summaryCoveredMemoryIds).toEqual(expect.arrayContaining([
            pOld.id, sOld.id,
        ]));
        expect(merged?.summaryCoveredMemoryIds).not.toContain(pLive.id);
        expect(merged?.summaryCoveredMemoryIds).not.toContain(sLive.id);
        expect(merged?.liveMemoryIds).toEqual(expect.arrayContaining([pLive.id, sLive.id, sSummary.id]));
        expect(await EventBoxDB.getById(secondary.id)).toBeUndefined();
        expect(await MemoryNodeDB.getById(sSummary.id)).toMatchObject({ eventBoxId: primary.id, isBoxSummary: false });
    });
});

describe('audited EventBox member moves', () => {
    const owner = () => `event_graph_member_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const scope = (branchId = 'branch-a') => ({
        storyId: 'story-1', generationId: 'generation-1', branchId,
        confidence: 'user_confirmed' as const,
    });
    const box = (id: string, charId: string, storyScope?: ReturnType<typeof scope>): EventBox => ({
        id, charId, name: id, tags: [], summaryNodeId: null,
        liveMemoryIds: [], archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null, storyScope,
    });
    const node = (id: string, charId: string): MemoryNode => ({
        id, charId, content: id, room: 'living_room', tags: [], importance: 5,
        mood: 'neutral', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0,
    });

    it('moves an archived member atomically and restores its exact original position on undo', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const first = `${charId}-archived-before`;
        const movedId = `${charId}-moving`;
        const last = `${charId}-archived-after`;
        source.archivedMemoryIds = [first, movedId, last];
        const memory = node(movedId, charId);
        memory.eventBoxId = source.id;
        memory.archived = true;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);

        const moved = await EventBoxDB.moveMemory(charId, source.id, movedId, target.id);
        expect(moved.changed).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([first, last]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([movedId]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: target.id, archived: false });
        expect((await EventBoxDB.getById(source.id))?.membershipHistory?.[0]).toMatchObject({
            action: 'move', sourceCollection: 'archived', sourceIndex: 1, targetBoxId: target.id,
        });

        // A stale editor snapshot must not erase the audit produced by the atomic move.
        await EventBoxDB.save({ ...source, name: '旧界面快照' });
        expect((await EventBoxDB.getById(source.id))?.membershipHistory).toHaveLength(1);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([first, last]);
        await EventBoxDB.saveMany([{ ...source, name: '旧批量界面快照' }]);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([first, last]);

        const undone = await EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id);
        expect(undone.undone).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([first, movedId, last]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: source.id, archived: true });
        expect((await EventBoxDB.getById(source.id))?.membershipHistory?.[0]?.undoneAt).toBeTypeOf('number');
    });

    it('audits a single archived-member unlink while preserving the summary date range and undoing it', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const beforeId = `${charId}-before`;
        const removedId = `${charId}-removed`;
        const afterId = `${charId}-after`;
        const summaryId = `${charId}-summary`;
        source.summaryNodeId = summaryId;
        source.summaryCoveredMemoryIds = [beforeId, afterId];
        source.archivedMemoryIds = [beforeId, removedId, afterId];
        const summary = node(summaryId, charId);
        summary.eventBoxId = source.id;
        summary.isBoxSummary = true;
        const before = node(beforeId, charId);
        before.eventBoxId = source.id;
        before.archived = true;
        before.createdAt = 1000;
        const removed = node(removedId, charId);
        removed.eventBoxId = source.id;
        removed.archived = true;
        // This archived node is explicitly not part of the summary coverage.
        // Its event date must not widen the frozen summary date range.
        removed.createdAt = 500;
        const after = node(afterId, charId);
        after.eventBoxId = source.id;
        after.archived = true;
        after.createdAt = 9000;
        await EventBoxDB.save(source);
        for (const memory of [summary, before, removed, after]) await MemoryNodeDB.save(memory);

        await removeMemoryFromBox(removedId);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([beforeId, afterId]);
        expect(await MemoryNodeDB.getById(removedId)).toMatchObject({ eventBoxId: null, archived: false });
        expect(await MemoryNodeDB.getById(summaryId)).toMatchObject({
            summaryDateRange: { start: 1000, end: 9000 },
        });
        const audit = (await EventBoxDB.getById(source.id))?.membershipHistory?.[0];
        expect(audit).toMatchObject({
            action: 'detach', sourceCollection: 'archived', sourceIndex: 1, memoryNodeId: removedId,
        });

        const undone = await EventBoxDB.undoMemoryMove(charId, source.id, audit!.id);
        expect(undone.undone).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([beforeId, removedId, afterId]);
        expect(await MemoryNodeDB.getById(removedId)).toMatchObject({ eventBoxId: source.id, archived: true });
        expect(await MemoryNodeDB.getById(summaryId)).toMatchObject({
            summaryDateRange: { start: 1000, end: 9000 },
        });
    });

    it('blocks single unlink when the member is already covered by the EventBox summary', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const memberId = `${charId}-covered`;
        const summaryId = `${charId}-summary`;
        source.summaryNodeId = summaryId;
        source.summaryCoveredMemoryIds = [memberId];
        source.archivedMemoryIds = [memberId];
        const summary = node(summaryId, charId);
        summary.eventBoxId = source.id;
        summary.isBoxSummary = true;
        const member = node(memberId, charId);
        member.eventBoxId = source.id;
        member.archived = true;
        await EventBoxDB.save(source);
        await MemoryNodeDB.save(summary);
        await MemoryNodeDB.save(member);

        await expect(removeMemoryFromBox(memberId)).rejects.toThrow('已纳入事件盒摘要');
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([memberId]);
        expect((await EventBoxDB.getById(source.id))?.membershipHistory).toBeUndefined();
        expect(await MemoryNodeDB.getById(memberId)).toMatchObject({ eventBoxId: source.id, archived: true });
    });

    it('rejects a bulk-unbind confirmation if new live members appeared after the preview', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const firstId = `${charId}-first`;
        const laterId = `${charId}-arrived-later`;
        source.liveMemoryIds = [firstId];
        const first = node(firstId, charId);
        first.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await MemoryNodeDB.save(first);

        const later = node(laterId, charId);
        later.eventBoxId = source.id;
        const refreshed = (await EventBoxDB.getById(source.id))!;
        refreshed.liveMemoryIds = [...refreshed.liveMemoryIds, laterId];
        refreshed.updatedAt += 1;
        await MemoryNodeDB.save(later);
        await EventBoxDB.save(refreshed);

        await expect(EventBoxDB.detachAllLiveMemories(charId, source.id, [firstId]))
            .rejects.toThrow('确认后发生变化');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([firstId, laterId]);
        expect((await EventBoxDB.getById(source.id))?.membershipHistory).toBeUndefined();
        expect(await MemoryNodeDB.getById(firstId)).toMatchObject({ eventBoxId: source.id });
        expect(await MemoryNodeDB.getById(laterId)).toMatchObject({ eventBoxId: source.id });
    });

    it('detaches the whole live pool atomically and can restore it in reverse audit order', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const ids = [`${charId}-first`, `${charId}-second`, `${charId}-third`];
        source.liveMemoryIds = [...ids];
        await EventBoxDB.save(source);
        for (const id of ids) {
            const memory = node(id, charId);
            memory.eventBoxId = source.id;
            await MemoryNodeDB.save(memory);
        }

        const detached = await EventBoxDB.detachAllLiveMemories(charId, source.id, ids);
        expect(detached).toMatchObject({ changed: true, memoryIds: ids });
        expect(detached.audits).toHaveLength(3);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect((await EventBoxDB.getById(source.id))?.membershipHistory?.map(audit => audit.sourceLiveMemoryIdsAfterMove))
            .toEqual([[ids[1], ids[2]], [ids[2]], []]);
        for (const id of ids) expect(await MemoryNodeDB.getById(id)).toMatchObject({ eventBoxId: null, archived: false });

        for (const audit of [...detached.audits].reverse()) {
            const undone = await EventBoxDB.undoMemoryMove(charId, source.id, audit.id);
            expect(undone.undone).toBe(true);
        }
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual(ids);
        for (const id of ids) expect(await MemoryNodeDB.getById(id)).toMatchObject({ eventBoxId: source.id, archived: false });
        expect((await EventBoxDB.getById(source.id))?.membershipHistory?.every(audit => typeof audit.undoneAt === 'number')).toBe(true);
    });

    it('rejects a bulk unbind if one member is stale, without partially detaching the others', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const goodId = `${charId}-good`;
        const staleId = `${charId}-stale`;
        source.liveMemoryIds = [goodId, staleId];
        const good = node(goodId, charId);
        good.eventBoxId = source.id;
        good.archived = false;
        const stale = node(staleId, charId);
        stale.eventBoxId = source.id;
        stale.archived = true;
        await EventBoxDB.save(source);
        await MemoryNodeDB.save(good);
        await MemoryNodeDB.save(stale);

        await expect(EventBoxDB.detachAllLiveMemories(charId, source.id, [goodId, staleId]))
            .rejects.toThrow('已归档记忆');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([goodId, staleId]);
        expect((await EventBoxDB.getById(source.id))?.membershipHistory).toBeUndefined();
        expect(await MemoryNodeDB.getById(goodId)).toMatchObject({ eventBoxId: source.id, archived: false });
        expect(await MemoryNodeDB.getById(staleId)).toMatchObject({ eventBoxId: source.id, archived: true });
    });

    it('skips stale background patches after an EventBox member move', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const memoryId = `${charId}-node`;
        source.liveMemoryIds = [memoryId];
        const memory = node(memoryId, charId);
        memory.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);
        const staleSnapshot = await MemoryNodeDB.getById(memoryId);

        const moved = await EventBoxDB.moveMemory(charId, source.id, memoryId, target.id);
        expect(moved.changed).toBe(true);
        const commit = await MemoryNodeDB.commitGuarded([{
            snapshot: staleSnapshot!,
            patch: { content: '过期后台写入', embedded: false },
        }]);
        expect(commit.written).toEqual([]);
        expect(await MemoryNodeDB.getById(memoryId)).toMatchObject({
            eventBoxId: target.id, content: memoryId,
        });
    });

    it('detaches a live member as a standalone memory and can undo the change', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const movedId = `${charId}-live`;
        source.liveMemoryIds = [movedId];
        const memory = node(movedId, charId);
        memory.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await MemoryNodeDB.save(memory);

        const detached = await EventBoxDB.moveMemory(charId, source.id, movedId, null);
        expect(detached.changed).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: null, archived: false });

        await EventBoxDB.undoMemoryMove(charId, source.id, detached.audit!.id);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([movedId]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: source.id, archived: false });
    });

    it('blocks unclassified memories from moving between scoped EventBoxes', async () => {
        const charId = owner();
        const storyScope = scope('branch-a');
        const source = box(`${charId}-source`, charId, storyScope);
        const target = box(`${charId}-target`, charId, storyScope);
        const memoryId = `${charId}-unclassified`;
        source.liveMemoryIds = [memoryId];
        const memory = node(memoryId, charId);
        memory.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);

        await expect(EventBoxDB.moveMemory(charId, source.id, memoryId, target.id))
            .rejects.toThrow('记忆与来源事件盒的剧情范围不一致');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([memoryId]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
        expect((await MemoryNodeDB.getById(memoryId))?.eventBoxId).toBe(source.id);
    });

    it('blocks movement across different branches/generations before any write occurs', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId, scope('branch-a'));
        const target = box(`${charId}-target`, charId, scope('branch-b'));
        const movedId = `${charId}-node`;
        source.liveMemoryIds = [movedId];
        const memory = node(movedId, charId);
        memory.eventBoxId = source.id;
        memory.storyScope = scope('branch-a');
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);

        await expect(EventBoxDB.moveMemory(charId, source.id, movedId, target.id))
            .rejects.toThrow('相同故事、世代和分支');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([movedId]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: source.id });
    });

    it('blocks a scoped memory from entering unclassified EventBoxes', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const movedId = `${charId}-node`;
        source.liveMemoryIds = [movedId];
        const memory = node(movedId, charId);
        memory.eventBoxId = source.id;
        memory.storyScope = scope();
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);

        await expect(EventBoxDB.moveMemory(charId, source.id, movedId, target.id))
            .rejects.toThrow('来源事件盒的剧情范围');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([movedId]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
    });

    it('blocks moving members already covered by an existing summary but allows later additions', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const compressedId = `${charId}-compressed`;
        const laterId = `${charId}-later`;
        source.summaryNodeId = `${charId}-summary`;
        source.lastCompressedAt = 100;
        source.summaryCoveredMemoryIds = [compressedId];
        source.archivedMemoryIds = [compressedId];
        const compressed = node(compressedId, charId);
        compressed.eventBoxId = source.id;
        compressed.archived = true;
        compressed.createdAt = 50;
        const later = node(laterId, charId);
        later.eventBoxId = source.id;
        later.createdAt = 200;
        source.liveMemoryIds = [laterId];
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(compressed);
        await MemoryNodeDB.save(later);

        await expect(EventBoxDB.moveMemory(charId, source.id, compressedId, target.id))
            .rejects.toThrow('已纳入事件盒摘要');
        expect((await EventBoxDB.getById(source.id))?.archivedMemoryIds).toEqual([compressedId]);

        const moved = await EventBoxDB.moveMemory(charId, source.id, laterId, target.id);
        expect(moved.changed).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([laterId]);
    });

    it('blocks member moves from legacy summarized boxes until their coverage is rebuilt', async () => {
        const charId = owner();
        const source = storedBox(`${charId}-source`, charId);
        const target = storedBox(`${charId}-target`, charId);
        target.liveMemoryIds = [];
        const memberId = `${charId}-legacy-member`;
        source.summaryNodeId = `${charId}-legacy-summary`;
        source.liveMemoryIds = [memberId];
        const member = storedNode(memberId, charId);
        member.eventBoxId = source.id;
        member.createdAt = Date.now() + 100000; // Date is not evidence that the summary excludes it.
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(member);

        await expect(EventBoxDB.moveMemory(charId, source.id, memberId, target.id))
            .rejects.toThrow('尚未记录摘要覆盖范围');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([memberId]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
    });

    it('refuses to move a summary and rejects undo if its destination box was deleted', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const summaryId = `${charId}-summary`;
        source.summaryNodeId = summaryId;
        await EventBoxDB.save(source);
        const summary = node(summaryId, charId);
        summary.isBoxSummary = true;
        summary.eventBoxId = source.id;
        await MemoryNodeDB.save(summary);
        await expect(EventBoxDB.moveMemory(charId, source.id, summaryId, null))
            .rejects.toThrow('摘要不能单独移动');

        const target = box(`${charId}-target`, charId);
        const movingId = `${charId}-moving`;
        source.summaryCoveredMemoryIds = [];
        source.liveMemoryIds = [movingId];
        source.updatedAt += 1;
        const moving = node(movingId, charId);
        moving.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(moving);
        const moved = await EventBoxDB.moveMemory(charId, source.id, movingId, target.id);
        await EventBoxDB.delete(target.id);

        await expect(EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id))
            .rejects.toThrow('目标事件盒已不存在');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect(await MemoryNodeDB.getById(movingId)).toMatchObject({ eventBoxId: target.id });
    });

    it('refuses to undo after the destination archived the moved member into its summary', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const movedId = `${charId}-node`;
        source.liveMemoryIds = [movedId];
        const memory = node(movedId, charId);
        memory.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(memory);
        const moved = await EventBoxDB.moveMemory(charId, source.id, movedId, target.id);

        const compressedTarget = (await EventBoxDB.getById(target.id))!;
        compressedTarget.liveMemoryIds = [];
        compressedTarget.archivedMemoryIds = [movedId];
        compressedTarget.summaryNodeId = `${charId}-new-summary`;
        compressedTarget.sealed = true;
        compressedTarget.lastCompressedAt = Date.now();
        compressedTarget.updatedAt = Math.max(Date.now(), compressedTarget.updatedAt + 1);
        await EventBoxDB.save(compressedTarget);
        const archivedMemory = (await MemoryNodeDB.getById(movedId))!;
        archivedMemory.archived = true;
        await MemoryNodeDB.save(archivedMemory);

        await expect(EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id))
            .rejects.toThrow('已被归档');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect((await EventBoxDB.getById(target.id))?.archivedMemoryIds).toEqual([movedId]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: target.id, archived: true });
    });

    it('refuses to undo when the destination EventBox changed after the move', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const movedId = `${charId}-moved`;
        const laterId = `${charId}-later`;
        source.liveMemoryIds = [movedId];
        const moving = node(movedId, charId);
        moving.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(moving);
        const moved = await EventBoxDB.moveMemory(charId, source.id, movedId, target.id);

        const changedTarget = (await EventBoxDB.getById(target.id))!;
        changedTarget.liveMemoryIds = [...changedTarget.liveMemoryIds, laterId];
        changedTarget.updatedAt += 10;
        const later = node(laterId, charId);
        later.eventBoxId = target.id;
        await MemoryNodeDB.save(later);
        await EventBoxDB.save(changedTarget);

        await expect(EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id))
            .rejects.toThrow('目标事件盒在移动后又发生了成员或封盒变化');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([movedId, laterId]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: target.id });
    });

    it('undo restores the target EventBox seal state when the move crossed the seal threshold', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const movedId = `${charId}-moving`;
        source.liveMemoryIds = [movedId];
        target.archivedMemoryIds = Array.from({ length: 11 }, (_, index) => `${charId}-archived-${index}`);
        const moving = node(movedId, charId);
        moving.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(moving);

        const moved = await EventBoxDB.moveMemory(charId, source.id, movedId, target.id);
        expect((await EventBoxDB.getById(target.id))?.sealed).toBe(true);
        expect(moved.audit).toMatchObject({ targetWasSealed: false, targetSealedAfterMove: true });

        const undone = await EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id);
        expect(undone.undone).toBe(true);
        expect((await EventBoxDB.getById(target.id))?.sealed).toBe(false);
        expect((await EventBoxDB.getById(target.id))?.archivedMemoryIds).toHaveLength(11);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([]);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([movedId]);
    });

    it('refuses to undo when the source EventBox membership changed after the move', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId);
        const target = box(`${charId}-target`, charId);
        const movedId = `${charId}-moved`;
        const laterId = `${charId}-later`;
        source.liveMemoryIds = [movedId];
        const moving = node(movedId, charId);
        moving.eventBoxId = source.id;
        await EventBoxDB.save(source);
        await EventBoxDB.save(target);
        await MemoryNodeDB.save(moving);
        const moved = await EventBoxDB.moveMemory(charId, source.id, movedId, target.id);

        const changedSource = (await EventBoxDB.getById(source.id))!;
        changedSource.liveMemoryIds = [laterId];
        changedSource.updatedAt += 10;
        const later = node(laterId, charId);
        later.eventBoxId = source.id;
        await MemoryNodeDB.save(later);
        await EventBoxDB.save(changedSource);

        await expect(EventBoxDB.undoMemoryMove(charId, source.id, moved.audit!.id))
            .rejects.toThrow('成员或封盒变化');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([laterId]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([movedId]);
        expect(await MemoryNodeDB.getById(movedId)).toMatchObject({ eventBoxId: target.id });
    });


    it('merges same-scope EventBoxes atomically and preserves per-member undo history', async () => {
        const charId = owner();
        const sharedScope = scope();
        const source = box(`${charId}-merge-source`, charId, sharedScope);
        const target = box(`${charId}-merge-target`, charId, sharedScope);
        const sourceNode = node(`${charId}-merge-member`, charId);
        const targetNode = node(`${charId}-target-member`, charId);
        sourceNode.eventBoxId = source.id;
        targetNode.eventBoxId = target.id;
        sourceNode.storyScope = sharedScope;
        targetNode.storyScope = sharedScope;
        source.liveMemoryIds = [sourceNode.id];
        target.liveMemoryIds = [targetNode.id];
        await EventBoxDB.saveMany([source, target]);
        await MemoryNodeDB.saveMany([sourceNode, targetNode]);

        const merged = await EventBoxDB.mergeBoxes(charId, source.id, target.id);
        expect(merged.changed).toBe(true);
        expect(merged.movedMemoryIds).toEqual([sourceNode.id]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([targetNode.id, sourceNode.id]);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([]);
        expect((await MemoryNodeDB.getById(sourceNode.id))?.eventBoxId).toBe(target.id);

        const undone = await EventBoxDB.undoMemoryMove(charId, source.id, merged.auditIds[0]);
        expect(undone.undone).toBe(true);
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([sourceNode.id]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([targetNode.id]);
        expect((await MemoryNodeDB.getById(sourceNode.id))?.eventBoxId).toBe(source.id);
    });

});
});


describe('conservative mixed EventBox split suggestions', () => {
    const owner = () => `semantic_split_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const scope = (storyId: string, branchId = 'main') => ({
        storyId, generationId: 'generation-1', branchId, confidence: 'user_confirmed' as const,
    });
    const eventBox = (id: string, charId: string, storyScope?: EventBox['storyScope']): EventBox => ({
        id, charId, name: id, tags: [], summaryNodeId: null,
        liveMemoryIds: [], archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null, storyScope,
    });
    const member = (id: string, charId: string, boxId: string, storyScope?: MemoryNode['storyScope']): MemoryNode => ({
        ...makeNode(id, id), charId, eventBoxId: boxId, storyScope, archived: false,
    });
    const storyNode = (id: string, storyId: string, branchId: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
        ...makeNode(id, id),
        storyScope: { storyId, generationId: 'generation-1', branchId, confidence: 'user_confirmed' },
        ...extra,
    });

    it('groups explicit story-scope conflicts as structural evidence without mutating members', () => {
        const box = makeBox('mixed', { storyScope: { storyId: 'story-a', generationId: 'generation-1', branchId: 'main', confidence: 'user_confirmed' } });
        const members = [
            storyNode('a1', 'story-a', 'main'),
            storyNode('a2', 'story-a', 'main'),
            storyNode('b1', 'story-b', 'main'),
            storyNode('b2', 'story-b', 'main'),
        ];
        const before = JSON.stringify({ box, members });
        const report = suggestEventBoxSplitGroups(box, members, []);
        expect(report.groups).toHaveLength(2);
        expect(report.groups.every(group => group.kind === 'story_scope' && group.confidence === 'structural')).toBe(true);
        expect(report.groups.flatMap(group => group.memoryNodeIds).sort()).toEqual(members.map(node => node.id).sort());
        expect(JSON.stringify({ box, members })).toBe(before);
    });

    it('does not infer event boundaries from missing links or isolated memories', () => {
        const box = makeBox('one-event');
        const members = [
            makeNode('a', 'scene one'),
            makeNode('b', 'scene two'),
            makeNode('c', 'scene three'),
            makeNode('d', 'scene four'),
        ];
        const report = suggestEventBoxSplitGroups(box, members, []);
        expect(report.groups).toEqual([]);
    });

    it('offers disconnected link components only as review hints, never structural proof', () => {
        const box = makeBox('weak-hint');
        const members = [
            makeNode('a1', 'A1'), makeNode('a2', 'A2'),
            makeNode('b1', 'B1'), makeNode('b2', 'B2'),
        ];
        const links: MemoryLink[] = [
            { id: 'a-link', sourceId: 'a1', targetId: 'a2', type: 'causal', strength: 0.8 },
            { id: 'b-link', sourceId: 'b1', targetId: 'b2', type: 'causal', strength: 0.8 },
        ];
        const report = suggestEventBoxSplitGroups(box, members, links);
        expect(report.groups).toHaveLength(2);
        expect(report.groups.every(group => group.kind === 'disconnected_links'
            && group.confidence === 'review_only' && group.canSplit)).toBe(true);
    });

    it('keeps unresolved legacy Story markers out of structural split groups', () => {
        const box = makeBox('legacy-marked', { summaryNodeId: null });
        const members = [
            { ...makeNode('legacy-a', '旧剧情一'), tags: ['第二世'] },
            { ...makeNode('legacy-b', '旧剧情二'), tags: ['IF线'] },
        ];
        const report = suggestEventBoxSplitGroups(box, members, []);
        expect(report.groups).toEqual([]);
        expect(report.warnings.join(' ')).toContain('旧剧情标记');
    });

    it('does not cluster a member whose own Story Theater references conflict', () => {
        const box = makeBox('conflicting');
        const conflicting = makeNode('conflict', 'ambiguous');
        conflicting.sourceRefs = [
            { kind: 'story_theater', storyId: 'story-a', generationId: 'generation-1', branchId: 'main', messageId: 1, originMessageId: 1, originConfidence: 'stable', recordedAt: 1 },
            { kind: 'story_theater', storyId: 'story-b', generationId: 'generation-1', branchId: 'main', messageId: 2, originMessageId: 2, originConfidence: 'stable', recordedAt: 2 },
        ];
        const members = [
            conflicting,
            makeNode('a1', 'A1'), makeNode('a2', 'A2'),
            makeNode('b1', 'B1'), makeNode('b2', 'B2'),
        ];
        const links: MemoryLink[] = [
            { id: 'a-link', sourceId: 'a1', targetId: 'a2', type: 'causal', strength: 0.8 },
            { id: 'b-link', sourceId: 'b1', targetId: 'b2', type: 'causal', strength: 0.8 },
        ];
        const report = suggestEventBoxSplitGroups(box, members, links);
        expect(report.groups).toEqual([]);
        expect(report.warnings).toHaveLength(1);
        expect(report.warnings[0]).toContain('1 条成员');
    });
    it('commits one selected AI-proposed group only while the full analyzed snapshot is current', async () => {
        const charId = owner();
        const box = eventBox(`${charId}-ai-snapshot`, charId, scope('story-a'));
        const first = member(`${charId}-ai-first`, charId, box.id, box.storyScope);
        const second = member(`${charId}-ai-second`, charId, box.id, box.storyScope);
        const third = member(`${charId}-ai-third`, charId, box.id, box.storyScope);
        box.liveMemoryIds = [first.id, second.id, third.id];
        await EventBoxDB.save(box);
        await MemoryNodeDB.saveMany([first, second, third]);
        const storedBox = (await EventBoxDB.getById(box.id))!;
        const storedMembers = await Promise.all([first, second, third].map(node => MemoryNodeDB.getById(node.id)));
        const snapshot = buildEventBoxSplitSnapshot(storedBox, storedMembers as MemoryNode[]);

        const split = await EventBoxDB.splitMembers(
            charId, box.id, [first.id], 'AI 候选组', undefined, snapshot,
        );
        expect(split.changed).toBe(true);
        expect(split.targetBox?.liveMemoryIds).toEqual([first.id]);
        expect((await EventBoxDB.getById(box.id))?.liveMemoryIds).toEqual([second.id, third.id]);
    });

    it('rejects an AI split proposal when any analyzed member changed after analysis', async () => {
        const charId = owner();
        const box = eventBox(`${charId}-stale-ai-snapshot`, charId, scope('story-a'));
        const first = member(`${charId}-stale-first`, charId, box.id, box.storyScope);
        const second = member(`${charId}-stale-second`, charId, box.id, box.storyScope);
        box.liveMemoryIds = [first.id, second.id];
        await EventBoxDB.save(box);
        await MemoryNodeDB.saveMany([first, second]);
        const storedBox = (await EventBoxDB.getById(box.id))!;
        const storedMembers = await Promise.all([first, second].map(node => MemoryNodeDB.getById(node.id)));
        const snapshot = buildEventBoxSplitSnapshot(storedBox, storedMembers as MemoryNode[]);
        const freshSecond = (await MemoryNodeDB.getById(second.id))!;
        await MemoryNodeDB.save({ ...freshSecond, content: '成员正文在分析后发生变化' });

        await expect(EventBoxDB.splitMembers(
            charId, box.id, [first.id], '过期 AI 候选', undefined, snapshot,
        )).rejects.toThrow('AI 拆分建议已过期');
        expect((await EventBoxDB.getById(box.id))?.liveMemoryIds).toEqual([first.id, second.id]);
        expect((await MemoryNodeDB.getById(first.id))?.eventBoxId).toBe(box.id);
    });

});

describe('legacy Story scope guards for EventBox membership', () => {
    const owner = () => `legacy_unboxed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    it('refuses to create a general EventBox from unresolved legacy Story markers', async () => {
        const charId = owner();
        const storyTagged: MemoryNode = {
            ...makeNode(`${charId}-story`, '旧第二世剧情事实'),
            charId,
            tags: ['第二世'],
        };
        const general: MemoryNode = {
            ...makeNode(`${charId}-general`, '普通生活事实'),
            charId,
        };
        await MemoryNodeDB.saveMany([storyTagged, general]);

        await expect(EventBoxDB.createFromUnboxedMembers(charId, [storyTagged.id, general.id]))
            .rejects.toThrow('尚未核验的旧剧情标记');
        expect(await EventBoxDB.getByCharId(charId)).toEqual([]);
        expect((await MemoryNodeDB.getById(storyTagged.id))?.eventBoxId).toBeUndefined();
    });

    it('derives an explicit source-verified EventBox scope from complete source refs', async () => {
        const charId = owner();
        const scoped: MemoryNode = {
            ...makeNode(`${charId}-scoped`, '有明确楼层来源的剧情记忆'),
            charId,
            sourceRefs: [{
                kind: 'story_theater',
                storyId: 'story-a',
                generationId: 'generation-a',
                branchId: 'main',
                messageId: 42,
                originMessageId: 42,
                originBranchId: 'main',
                sourceFloor: 42,
                sourceFloorBasis: 'branch_ordinal_v1',
                originConfidence: 'stable',
                sourceRevision: 3,
                recordedAt: 100,
            }],
        };
        await MemoryNodeDB.save(scoped);
        const result = await EventBoxDB.createFromUnboxedMembers(charId, [scoped.id]);
        expect(result.changed).toBe(true);
        expect(result.targetBox?.storyScope).toMatchObject({
            storyId: 'story-a',
            generationId: 'generation-a',
            branchId: 'main',
            confidence: 'source_verified',
        });
    });

    it('refuses to split a member with unresolved legacy Story markers', async () => {
        const charId = owner();
        const source = {
            id: `${charId}-box`, charId, name: '旧混合盒', tags: [], summaryNodeId: null,
            liveMemoryIds: [], archivedMemoryIds: [], compressionCount: 0,
            createdAt: 1, updatedAt: 1, lastCompressedAt: null,
        } as EventBox;
        const marked: MemoryNode = {
            ...makeNode(`${charId}-marked`, '旧 IF 线事实'),
            charId, eventBoxId: source.id, tags: ['IF线'], archived: false,
        };
        const ordinary: MemoryNode = {
            ...makeNode(`${charId}-ordinary`, '普通记忆'),
            charId, eventBoxId: source.id, archived: false,
        };
        source.liveMemoryIds = [marked.id, ordinary.id];
        await EventBoxDB.save(source);
        await MemoryNodeDB.saveMany([marked, ordinary]);
        const storedSource = (await EventBoxDB.getById(source.id))!;
        const storedMarked = (await MemoryNodeDB.getById(marked.id))!;
        const storedOrdinary = (await MemoryNodeDB.getById(ordinary.id))!;
        const snapshot = buildEventBoxSplitSnapshot(storedSource, [storedMarked, storedOrdinary]);
        await expect(EventBoxDB.splitMembers(charId, source.id, [marked.id], '拆分旧剧情', undefined, snapshot))
            .rejects.toThrow('尚未核验的旧剧情标记');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([marked.id, ordinary.id]);
    });
});

describe('database guards for legacy Story membership edits', () => {
    const owner = () => `legacy_membership_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const box = (id: string, charId: string, memberId: string): EventBox => ({
        id, charId, name: id, tags: [], summaryNodeId: null,
        liveMemoryIds: [memberId], archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null,
    });

    it('refuses to detach or move an unresolved legacy Story member', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId, `${charId}-marked`);
        const target = box(`${charId}-target`, charId, `${charId}-ordinary`);
        const marked: MemoryNode = {
            ...makeNode(`${charId}-marked`, '旧剧情事实'),
            charId, eventBoxId: source.id, tags: ['大兰朝'],
        };
        const ordinary: MemoryNode = {
            ...makeNode(`${charId}-ordinary`, '普通事实'),
            charId, eventBoxId: target.id,
        };
        await EventBoxDB.saveMany([source, target]);
        await MemoryNodeDB.saveMany([marked, ordinary]);

        await expect(EventBoxDB.moveMemory(charId, source.id, marked.id, null))
            .rejects.toThrow('尚未核验的旧剧情标记');
        await expect(EventBoxDB.moveMemory(charId, source.id, marked.id, target.id))
            .rejects.toThrow('尚未核验的旧剧情标记');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([marked.id]);
        expect((await MemoryNodeDB.getById(marked.id))?.eventBoxId).toBe(source.id);
    });

    it('refuses direct database merges even when both EventBoxes have no declared scope', async () => {
        const charId = owner();
        const source = box(`${charId}-source`, charId, `${charId}-marked`);
        const target = box(`${charId}-target`, charId, `${charId}-ordinary`);
        const marked: MemoryNode = {
            ...makeNode(`${charId}-marked`, '旧 IF 线事实'),
            charId, eventBoxId: source.id, tags: ['IF线'],
        };
        const ordinary: MemoryNode = {
            ...makeNode(`${charId}-ordinary`, '普通事实'),
            charId, eventBoxId: target.id,
        };
        await EventBoxDB.saveMany([source, target]);
        await MemoryNodeDB.saveMany([marked, ordinary]);

        await expect(EventBoxDB.mergeBoxes(charId, source.id, target.id))
            .rejects.toThrow('尚未核验的旧剧情标记');
        expect((await EventBoxDB.getById(source.id))?.liveMemoryIds).toEqual([marked.id]);
        expect((await EventBoxDB.getById(target.id))?.liveMemoryIds).toEqual([ordinary.id]);
    });
});


describe('review-only EventBox merge candidates', () => {
    const scope = { storyId: 'story-a', generationId: 'generation-1', branchId: 'main', confidence: 'user_confirmed' as const };
    const box = (id: string, name: string, memberId: string, extra: Partial<EventBox> = {}): EventBox => ({
        id, charId: 'char', name, tags: [], summaryNodeId: null,
        liveMemoryIds: [memberId], archivedMemoryIds: [], compressionCount: 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: null, storyScope: scope, ...extra,
    });
    const member = (id: string, boxId: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
        ...makeNode(id, id), eventBoxId: boxId, storyScope: scope, archived: false, ...extra,
    });

    it('suggests exact normalized duplicate names only as manual-review candidates', () => {
        const left = box('left', '  百花宴 ', 'left-node');
        const right = box('right', '百花宴', 'right-node');
        const result = suggestEventBoxMergeCandidates(
            [left, right],
            [member('left-node', left.id), member('right-node', right.id)],
        );
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
            sourceBoxId: left.id, targetBoxId: right.id,
            confidence: 'review_only', evidence: 'same_name', sharedSourceCount: 0,
        });
        expect(result[0].reason).toContain('只是候选线索');
    });

    it('suggests shared exact source floors but does not infer that the two memories are identical', () => {
        const left = box('left', '一次见面', 'left-node');
        const right = box('right', '初次相遇', 'right-node');
        const sourceRef = {
            kind: 'story_theater' as const, storyId: scope.storyId, generationId: scope.generationId,
            branchId: scope.branchId, messageId: 42, originMessageId: 42,
            originBranchId: 'main', sourceFloor: 42, sourceFloorBasis: 'branch_ordinal_v1' as const,
            sourceRevision: 3, originConfidence: 'stable' as const, recordedAt: 100,
        };
        const result = suggestEventBoxMergeCandidates(
            [left, right],
            [
                member('left-node', left.id, { sourceRefs: [sourceRef] }),
                member('right-node', right.id, { sourceRefs: [sourceRef] }),
            ],
        );
        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({ evidence: 'shared_source', sharedSourceCount: 1 });
        expect(result[0].reason).toContain('仍需人工核对');
    });

    it('suppresses same-name merge candidates when either box contains unresolved legacy Story markers', () => {
        const left = box('left-legacy', '同名事件', 'left-legacy-node');
        const right = box('right-general', '同名事件', 'right-general-node');
        const nodes = [
            member('left-legacy-node', left.id, { storyScope: undefined, tags: ['第三世'] }),
            member('right-general-node', right.id),
        ];
        expect(suggestEventBoxMergeCandidates([left, right], nodes)).toEqual([]);
    });

    it('suppresses candidates across story scopes and boxes with summary coverage', () => {
        const left = box('left', '同名事件', 'left-node');
        const crossScope = box('cross', '同名事件', 'cross-node', {
            storyScope: { ...scope, storyId: 'story-b' },
        });
        const covered = box('covered', '同名事件', 'covered-node', { summaryCoveredMemoryIds: ['covered-node'] });
        const nodes = [
            member('left-node', left.id),
            member('cross-node', crossScope.id, { storyScope: { ...scope, storyId: 'story-b' } }),
            member('covered-node', covered.id),
        ];
        expect(suggestEventBoxMergeCandidates([left, crossScope], nodes)).toEqual([]);
        expect(suggestEventBoxMergeCandidates([left, covered], nodes)).toEqual([]);
    });
});
