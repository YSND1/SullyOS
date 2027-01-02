import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { StoryBranchWorldConfig, StoryTheaterArchive, StoryTheaterEntry } from '../types';
import { DB, openDB } from './db';
import { encodeVectorsForBackup, EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { assembleV2Backup, writeV2Backup } from './backupFormat';
import type { MemoryNode } from './memoryPalace/types';
import { memorySourceDependencyKey } from './memoryPalace/sourceDependency';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { saveStoryTheaterPreservingArchives } from './storyTheaterArchive';
import { forkStoryBranch, getStoryBranchFamily } from './storyTheaterBranches';
import { deleteStoryTheaterData } from './storyTheaterDeletion';
import { remapIndependentUser } from './independentUserImport';
import { currentStoryAnchor } from './storyChronology';
import { createEmptyStoryCanonArchive, createStoryCanonRecord, reviseStoryCanonRecord, selectVisibleStoryCanonRecords } from './storyCanon';
import { buildStoryEpistemicRecallContextForCharacter, createEmptyStoryPersonGraph, selectVisibleStoryPeople } from './storyPersonGraph';

async function seed(legacy = false) {
    const entry = createStoryTheaterDraft();
    const threadId = storyTheaterThreadId(entry.id);
    const ids: number[] = [];
    for (let i = 0; i < 7; i++) {
        ids.push(await DB.saveMessage({ role: i % 2 ? 'assistant' : 'user', type: 'text',
            charId: threadId, content: String(i + 1), metadata: { source: 'story_theater', theaterId: entry.id,
                ...(i < 6 ? { theaterArchived: true, theaterArchiveStrategy: i < 2 ? 'summary' : 'vector' } : {}),
                ...(i === 1 ? { theaterStoryDate: '上元节' } : {}),
            },
        }));
    }
    const boxId = entry.id + '-box';
    const memories: MemoryNode[] = ['shared', 'future'].map((kind, index) => ({
        id: entry.id + kind, charId: threadId, room: 'living_room', content: kind, importance: 5, tags: [],
        mood: 'neutral', embedded: true, createdAt: 100, lastAccessedAt: 100, accessCount: 0,
        eventBoxId: boxId, archived: index === 0,
        storyScope: { storyId: entry.id, branchId: entry.id, confidence: 'user_confirmed' },
        sourceRefs: [{
            kind: 'story_theater', storyId: entry.id, branchId: entry.id,
            messageId: ids[index === 0 ? 2 : 4], originMessageId: ids[index === 0 ? 2 : 4],
            originBranchId: entry.id, originConfidence: 'stable', recordedAt: 100,
        }],
    }));
    const vectors = memories.map(node => ({
        charId: threadId, memoryId: node.id, dimensions: 2, vector: new Float32Array([1, 2]), model: 'test',
    }));
    for (const [index, node] of memories.entries()) {
        await MemoryNodeDB.save(node);
        await MemoryVectorDB.save(vectors[index]);
    }
    await EventBoxDB.save({ id: boxId, charId: threadId, name: '全局盒', tags: [],
        summaryNodeId: null, liveMemoryIds: [memories[1].id], archivedMemoryIds: [memories[0].id],
        compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null });
    const archive = (start: number, strategy: StoryTheaterArchive['strategy']): StoryTheaterArchive => ({
        id: entry.id + '-archive-' + start, strategy, fromMessageId: ids[start], toMessageId: ids[start + 1],
        messageCount: 2, createdAt: 2,
        ...(strategy === 'summary' ? { summary: '已知前情' }
            : !legacy ? { memoryNodeIds: [memories[start / 2 - 1].id] } : {}),
    });
    entry.archives = [archive(0, 'summary'), archive(2, 'vector'), archive(4, 'vector')];
    await DB.saveStoryTheater(entry);
    return { entry, ids, memories };
}
const floors = (entry: StoryTheaterEntry) => DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);

describe('fictional story branches', () => {
    it('forks a historical floor with only complete prefix summaries and vectors; a partial box remains original text', async () => {
        const { entry, ids } = await seed();
        const parentRows = await floors(entry);
        const sourceOrdinals = [2, 4, 7, 9, 12, 14, 17];
        for (const [index, row] of parentRows.entries()) {
            await DB.updateMessageMetadata(row.id, previous => ({ ...previous, theaterBranchFloor: sourceOrdinals[index] }));
        }
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '梦境' });
        const rows = await floors(fork);
        expect(fork.branch).toMatchObject({ parentId: entry.id, rootId: entry.id, forkFloor: 5, forkFloorOrdinal: 12, storyDate: '上元节', forkOriginKeys: [JSON.stringify([entry.id, entry.id, ids[0]]), JSON.stringify([entry.id, entry.id, ids[1]]), JSON.stringify([entry.id, entry.id, ids[2]]), JSON.stringify([entry.id, entry.id, ids[3]]), JSON.stringify([entry.id, entry.id, ids[4]])] });
        expect(rows.map(row => row.content)).toEqual(['1', '2', '3', '4', '5']);
        expect(rows.every(row => row.metadata.theaterId === fork.id && row.metadata.theaterInheritedFloor)).toBe(true);
        expect(rows.map(row => row.metadata.theaterBranchFloor)).toEqual([1, 2, 3, 4, 5]);
        expect(rows.map(row => row.metadata.theaterOriginFloor)).toEqual([2, 4, 7, 9, 12]);
        expect(rows[2].metadata).toMatchObject({
            theaterOriginMessageId: ids[2],
            theaterOriginBranchId: entry.id,
            theaterOriginFloor: 7,
            theaterOriginConfidence: 'stable',
        });
        expect(rows.at(-1)?.metadata.theaterArchived).toBeUndefined();
        expect(fork.archives.map(item => [item.fromMessageId, item.toMessageId])).toEqual([[rows[0].id, rows[1].id], [rows[2].id, rows[3].id]]);
        const nodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(fork.id));
        expect(nodes).toHaveLength(1);
        expect(nodes[0]).toMatchObject({ content: 'shared', archived: false, eventBoxId: null });
        expect(fork.archives[1].memoryNodeIds).toEqual([nodes[0].id]);
        expect((await MemoryVectorDB.getByMemoryId(nodes[0].id))?.charId).toBe(storyTheaterThreadId(fork.id));
        await deleteStoryTheaterData(entry);
        expect((await floors(fork)).length).toBe(5);
        expect((await MemoryNodeDB.getById(nodes[0].id))?.content).toBe('shared');
    });

    it('rebases source dependency keys when copying a parent memory into a fork snapshot', async () => {
        const { entry, ids } = await seed();
        const parentThread = storyTheaterThreadId(entry.id);
        const parentNode = (await MemoryNodeDB.getByCharId(parentThread)).find(node => node.content === 'shared')!;
        await MemoryNodeDB.save({
            ...parentNode,
            storyScope: { storyId: entry.id, generationId: 'generation-a', branchId: entry.id, confidence: 'user_confirmed' },
            sourceRefs: [{
                kind: 'story_theater', storyId: entry.id, generationId: 'generation-a',
                branchId: entry.id, messageId: ids[2], originMessageId: ids[2],
                originBranchId: entry.id, originConfidence: 'stable', sourceRevision: 1, recordedAt: 1000,
            }],
        });

        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '来源索引快照' });
        const childRows = await floors(fork);
        const childNode = (await MemoryNodeDB.getByCharId(storyTheaterThreadId(fork.id))).find(node => node.content === 'shared')!;
        const childRef = childNode.sourceRefs![0];
        expect(childRef).toMatchObject({
            storyId: entry.id, generationId: 'generation-a', branchId: fork.id, messageId: childRows[2].id,
        });
        expect(childNode.sourceDependencyKeys).toContain(memorySourceDependencyKey(childRef));

        const parentMatches = await MemoryNodeDB.getBySourceRef({
            kind: 'story_theater', storyId: entry.id, generationId: 'generation-a',
            branchId: entry.id, messageId: ids[2],
        });
        const childMatches = await MemoryNodeDB.getBySourceRef({
            kind: 'story_theater', storyId: entry.id, generationId: 'generation-a',
            branchId: fork.id, messageId: childRows[2].id,
        });
        expect(parentMatches.map(node => node.charId)).toContain(parentThread);
        expect(parentMatches.map(node => node.charId)).not.toContain(storyTheaterThreadId(fork.id));
        expect(childMatches.map(node => node.id)).toEqual([childNode.id]);
    });

    it('keeps source-less memory records out of historical forks but allows an at-tip snapshot', async () => {
        const { entry, ids } = await seed();
        const manualId = 'source-less-manual-memory-at-tip';
        await MemoryNodeDB.save({
            id: manualId,
            charId: storyTheaterThreadId(entry.id),
            room: 'living_room',
            content: '用户手工记录，没有原始楼层来源。',
            importance: 5,
            tags: [],
            mood: 'neutral',
            embedded: false,
            createdAt: 100,
            lastAccessedAt: 100,
            accessCount: 0,
        });
        entry.archives = entry.archives.map((archive, index) => index === 1
            ? { ...archive, memoryNodeIds: [...(archive.memoryNodeIds || []), manualId] }
            : archive);
        await DB.saveStoryTheater(entry);

        const historical = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '不带无来源记忆' });
        const historicalNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(historical.id));
        expect(historicalNodes.some(node => node.content === '用户手工记录，没有原始楼层来源。')).toBe(false);

        const atTip = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '保留当前手工记忆' });
        const atTipNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(atTip.id));
        expect(atTipNodes.some(node => node.content === '用户手工记录，没有原始楼层来源。')).toBe(true);

        await deleteStoryTheaterData(historical);
        await deleteStoryTheaterData(atTip);
        await deleteStoryTheaterData(entry);
    });

    it('captures root Canon versions at fork and does not copy root-owned archives onto the child', async () => {
        const { entry, ids } = await seed();
        const sourceRef = {
            kind: 'story_theater' as const, storyId: entry.id, branchId: entry.id, messageId: ids[2],
            originMessageId: ids[2], originBranchId: entry.id, recordedAt: 1000 + ids[2],
        };
        const record = createStoryCanonRecord({
            id: 'root-backed-global', title: 'Global rule', category: 'world_rule', content: 'Rule at fork time.',
            tags: [], scope: { storyId: entry.id, level: 'story' }, reviewStatus: 'user_confirmed', sourceRefs: [sourceRef],
            createdInBranchId: entry.id,
        }, 10);
        entry.storyCanon = { ...createEmptyStoryCanonArchive(entry.id, 10), records: [record] };
        entry.personGraph = {
            schema: 'sullyos.story-person-graph', version: 1, storyId: entry.id,
            people: [], relationships: [], identityLinks: [], updatedAt: 10,
        };
        await DB.saveStoryTheater(entry);

        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: '快照分支' });
        expect(fork.branch?.forkSnapshot?.canonRecordVersions).toEqual({ 'root-backed-global': 1 });
        expect(fork.storyCanon).toBeUndefined();
        expect(fork.personGraph).toBeUndefined();

        const edited = reviseStoryCanonRecord(record, { content: 'Changed after the fork.' }, 30);
        const latestRoot = (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
        await DB.saveStoryTheater({ ...latestRoot, storyCanon: { ...latestRoot.storyCanon!, records: [edited], updatedAt: 30 } });
        const archive = (await DB.getStoryTheaters()).find(item => item.id === entry.id)!.storyCanon!;
        const visible = selectVisibleStoryCanonRecords(archive, { storyId: entry.id, branchId: fork.id }, [entry.id], [], entry.id,
            fork.branch!.forkSnapshot!.canonRecordVersions);
        expect(visible).toHaveLength(1);
        expect(visible[0].content).toBe('Rule at fork time.');
    });

    it('captures an immutable PersonGraph projection at fork and excludes post-fork root edits', async () => {
        const { entry, ids } = await seed();
        const stableRef = (messageId: number) => ({
            kind: 'story_theater' as const, storyId: entry.id, branchId: entry.id, messageId,
            originMessageId: messageId, originBranchId: entry.id, generationId: undefined, recordedAt: 1000 + messageId,
        });
        const manual = {
            id: 'manual-person', scope: { storyId: entry.id, branchId: entry.id }, name: 'Manual at fork', aliases: [],
            state: 'active' as const, firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const, createdAt: 1, updatedAt: 1,
        };
        const before = {
            id: 'before-person', scope: { storyId: entry.id, branchId: entry.id }, name: 'Before fork', aliases: [],
            state: 'active' as const, firstSeenRefs: [stableRef(ids[1])], sourceRefs: [stableRef(ids[1])],
            reviewStatus: 'source_verified' as const, createdAt: 1, updatedAt: 1,
        };
        const future = {
            id: 'future-person', scope: { storyId: entry.id, branchId: entry.id }, name: 'After fork', aliases: [],
            state: 'active' as const, firstSeenRefs: [stableRef(ids[6])], sourceRefs: [stableRef(ids[6])],
            reviewStatus: 'source_verified' as const, createdAt: 1, updatedAt: 1,
        };
        entry.personGraph = { ...createEmptyStoryPersonGraph(entry.id, 10), people: [manual, before, future] };
        await DB.saveStoryTheater(entry);

        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: '人物快照分支' });
        expect(fork.branch?.personGraphSnapshot?.people.map(item => item.id).sort()).toEqual(['before-person']);
        expect(fork.personGraph).toBeUndefined();

        const latestRoot = (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
        const latestGraph = { ...latestRoot.personGraph!, people: latestRoot.personGraph!.people.map(item => item.id === 'before-person' ? { ...item, name: 'Changed later' } : item) };
        await DB.saveStoryTheater({ ...latestRoot, personGraph: latestGraph });
        const visible = selectVisibleStoryPeople(latestGraph, { storyId: entry.id, branchId: fork.id }, [entry.id], [], entry.id, fork.branch!.personGraphSnapshot);
        expect(visible.find(item => item.id === 'before-person')?.name).toBe('Before fork');
        expect(visible.find(item => item.id === 'manual-person')).toBeUndefined();
    });

    it('includes source-less manual Canon and PersonGraph records only when forking at the parent tip', async () => {
        const { entry, ids } = await seed();
        const manualCanon = createStoryCanonRecord({
            id: 'manual-at-tip', title: 'Manual rule', category: 'world_rule', content: 'Manual at current tip.',
            tags: [], scope: { storyId: entry.id, level: 'story' }, reviewStatus: 'user_confirmed', sourceRefs: [],
            createdInBranchId: entry.id,
        }, 10);
        const manualPerson = {
            id: 'manual-at-tip-person', scope: { storyId: entry.id, branchId: entry.id }, name: 'Manual person at tip', aliases: [],
            state: 'active' as const, firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const, createdAt: 1, updatedAt: 1,
        };
        entry.storyCanon = { ...createEmptyStoryCanonArchive(entry.id, 10), records: [manualCanon] };
        entry.personGraph = { ...createEmptyStoryPersonGraph(entry.id, 10), people: [manualPerson] };
        await DB.saveStoryTheater(entry);

        const historical = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: '历史楼层' });
        expect(historical.branch?.forkSnapshot?.canonRecords).toEqual([]);
        expect(historical.branch?.personGraphSnapshot?.people).toEqual([]);

        const atTip = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '当前楼层' });
        expect(atTip.branch?.forkSnapshot?.canonRecordVersions).toEqual({ 'manual-at-tip': 1 });
        expect(atTip.branch?.personGraphSnapshot?.people.map(item => item.id)).toEqual(['manual-at-tip-person']);
    });

    it('carries verified original-floor cutoffs through nested forks', async () => {
        const { entry, ids } = await seed();
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '第一层分支' });
        const childRows = await floors(child);
        const grandchild = await forkStoryBranch({
            entryId: child.id,
            afterMessageId: childRows.at(-1)!.id,
            name: '第二层分支',
        });
        expect(grandchild.branch?.forkOriginKeys).toEqual(child.branch?.forkOriginKeys);
        await deleteStoryTheaterData(grandchild);
        await deleteStoryTheaterData(child);
        await deleteStoryTheaterData(entry);
    });

    it('preserves stable provenance for new floors written inside a branch and its descendants', async () => {
        const { entry, ids } = await seed();
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[2], name: '第一层分支' });
        const nativeFloorId = await DB.saveMessage({
            role: 'assistant',
            type: 'text',
            charId: storyTheaterThreadId(child.id),
            content: '分支内新发生的事件。',
            metadata: { source: 'story_theater', theaterId: child.id },
        });
        await DB.updateMessageMetadata(nativeFloorId, previous => ({
            ...previous,
            theaterOriginMessageId: nativeFloorId,
            theaterOriginBranchId: child.id,
            theaterOriginConfidence: 'stable',
            theaterInheritedFloor: false,
        }));
        const grandchild = await forkStoryBranch({
            entryId: child.id,
            afterMessageId: nativeFloorId,
            name: '第二层分支',
        });
        expect(grandchild.branch?.forkOriginKeys).toContain(JSON.stringify([entry.id, child.id, nativeFloorId]));
        const copied = await floors(grandchild);
        expect(copied.at(-1)?.metadata).toMatchObject({
            theaterOriginMessageId: nativeFloorId,
            theaterOriginBranchId: child.id,
            theaterOriginConfidence: 'stable',
        });
        await deleteStoryTheaterData(grandchild);
        await deleteStoryTheaterData(child);
        await deleteStoryTheaterData(entry);
    });

    it('keeps the inherited Canon snapshot self-contained when the root archive is deleted', async () => {
        const { entry, ids } = await seed();
        const record = createStoryCanonRecord({
            id: 'surviving-global', title: 'Surviving rule', category: 'world_rule', content: 'Frozen before root deletion.',
            tags: [], scope: { storyId: entry.id, level: 'story' }, reviewStatus: 'user_confirmed', sourceRefs: [],
            createdInBranchId: entry.id,
        }, 10);
        entry.storyCanon = { ...createEmptyStoryCanonArchive(entry.id, 10), records: [record] };
        await DB.saveStoryTheater(entry);
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '保留设定快照' });
        await deleteStoryTheaterData(entry);
        const surviving = (await DB.getStoryTheaters()).find(item => item.id === fork.id)!;
        expect(surviving.branch?.forkSnapshot?.canonRecords).toHaveLength(1);
        expect(surviving.branch?.forkSnapshot?.canonRecords[0].content).toBe('Frozen before root deletion.');
        expect(selectVisibleStoryCanonRecords(
            { ...createEmptyStoryCanonArchive(entry.id, 20), records: surviving.branch!.forkSnapshot!.canonRecords },
            { storyId: entry.id, branchId: fork.id }, [entry.id], [], entry.id,
            surviving.branch!.forkSnapshot!.canonRecordVersions,
        ).map(item => item.id)).toEqual(['surviving-global']);
    });

    it('keeps the branch PersonGraph snapshot usable after the root archive is deleted', async () => {
        const { entry, ids } = await seed();
        const person = {
            id: 'snapshot-person', scope: { storyId: entry.id, branchId: entry.id, generationId: 'life-1' },
            name: 'Frozen person', aliases: [], state: 'active' as const, firstSeenRefs: [], sourceRefs: [],
            reviewStatus: 'user_confirmed' as const, characterProfileId: 'char-1',
            characterProfileLinkStatus: 'user_confirmed' as const, createdAt: 1, updatedAt: 1,
        };
        entry.personGraph = { ...createEmptyStoryPersonGraph(entry.id, 10), people: [person] };
        await DB.saveStoryTheater(entry);
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '独立人物快照' });
        await deleteStoryTheaterData(entry);
        const surviving = (await DB.getStoryTheaters()).find(item => item.id === fork.id)!;
        const context = buildStoryEpistemicRecallContextForCharacter(
            undefined, 'char-1', { storyId: entry.id, branchId: fork.id, generationId: 'life-1' },
            [], [], entry.id, surviving.branch?.personGraphSnapshot,
        );
        expect(context.requester.personId).toBe('snapshot-person');
    });

    it('deleting one branch preserves its root, sibling branches and their private memories', async () => {
        const { entry, ids } = await seed();
        const removed = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '待删除分支' });
        const sibling = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '保留分支' });
        const removedRows = await floors(removed);
        const descendant = await forkStoryBranch({
            entryId: removed.id,
            afterMessageId: removedRows.at(-1)?.id ?? null,
            name: '保留的后续支线',
        });
        const removedNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(removed.id));
        const siblingNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(sibling.id));
        expect(removedNodes.length).toBeGreaterThan(0);
        expect(siblingNodes.length).toBeGreaterThan(0);

        await deleteStoryTheaterData(removed);

        const remaining = await DB.getStoryTheaters();
        expect(remaining.map(item => item.id)).toContain(entry.id);
        expect(remaining.map(item => item.id)).toContain(sibling.id);
        expect(remaining.map(item => item.id)).toContain(descendant.id);
        expect(remaining.map(item => item.id)).not.toContain(removed.id);
        expect(descendant.branch?.parentId).toBe(removed.id);
        expect((await floors(entry)).map(row => row.content)).toHaveLength(7);
        expect(await floors(removed)).toEqual([]);
        expect((await floors(sibling)).map(row => row.content)).toEqual(['1', '2', '3', '4', '5']);
        expect((await floors(descendant)).map(row => row.content)).toEqual(['1', '2', '3', '4', '5']);
        expect(await MemoryNodeDB.getByCharId(storyTheaterThreadId(removed.id))).toEqual([]);
        expect((await MemoryNodeDB.getByCharId(storyTheaterThreadId(sibling.id))).length).toBe(siblingNodes.length);

        await deleteStoryTheaterData(descendant);
        await deleteStoryTheaterData(sibling);
        await deleteStoryTheaterData(entry);
    });

    it('keeps legacy vector boxes at the tip; restores original floors at an earlier fork with uncertain provenance', async () => {
        const { entry, ids } = await seed(true);
        const tip = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '续篇', storyDate: '前世' });
        const early = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: '过去' });
        expect(tip.branch?.storyDate).toBe('前世');
        expect(tip.archives).toHaveLength(3);
        const tipNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(tip.id));
        const [box] = await EventBoxDB.getByCharId(storyTheaterThreadId(tip.id));
        expect(tipNodes).toHaveLength(2);
        expect(tipNodes.every(node => node.eventBoxId === box.id)).toBe(true);
        expect(early.archives).toHaveLength(1);
        expect((await floors(early)).filter(row => !row.metadata.theaterArchived).map(row => row.content)).toEqual(['3','4']);
        expect(await MemoryNodeDB.getByCharId(storyTheaterThreadId(early.id))).toEqual([]);
        const grandchild = await forkStoryBranch({ entryId: early.id, afterMessageId: null, name: '另一场梦' });
        expect(getStoryBranchFamily(grandchild, await DB.getStoryTheaters()).map(item => item.id).sort())
            .toEqual([entry, tip, early, grandchild].map(item => item.id).sort());
        expect(grandchild.archives).toEqual([]);
        expect(await floors(grandchild)).toEqual([]);
    });

    it('shares an ancestor date exactly at its fork, before a later fork or new floor, and at a zero-floor origin', async () => {
        const { entry, ids } = await seed();
        const parent = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[1], name: '第一次', storyDate: '第三年' });
        const endpoint = await DB.saveMessage({ charId: storyTheaterThreadId(parent.id), role: 'assistant', type: 'text',
            content: '离城。', metadata: { source: 'story_theater', theaterId: parent.id } });
        const later = await forkStoryBranch({ entryId: parent.id, afterMessageId: endpoint, name: '第二次', storyDate: '第十年' });
        const rows = await floors(later);
        expect(currentStoryAnchor(later, rows.slice(0, 2))).toBe('第三年');
        expect(currentStoryAnchor(later, rows)).toBe('第十年');
        expect(rows[1].metadata.theaterStoryDate).toBe('上元节');
        const boundary = await forkStoryBranch({ entryId: later.id, afterMessageId: rows[1].id, name: '分叉当天' });
        expect(boundary.branch?.storyDate).toBe('第三年');
        const fromBeginning = await forkStoryBranch({ entryId: entry.id, afterMessageId: null, name: '轮回', storyDate: '洪荒' });
        const unchanged = await forkStoryBranch({ entryId: fromBeginning.id, afterMessageId: null, name: '还没落笔' });
        expect(unchanged.branch?.storyDate).toBe('洪荒');
        const floor = await DB.saveMessage({ charId: storyTheaterThreadId(fromBeginning.id), role: 'assistant', type: 'text',
            content: '天开了。', metadata: { source: 'story_theater', theaterId: fromBeginning.id } });
        const after = await forkStoryBranch({ entryId: fromBeginning.id, afterMessageId: floor, name: '重生', storyDate: '十万年后' });
        expect(currentStoryAnchor(after, [])).toBe('洪荒');
    });

    it('refuses real-time stories, wrong-thread floors and mode changes; rolls back the entire snapshot on write failure', async () => {
        const { entry, ids } = await seed();
        const real = { ...createStoryTheaterDraft(), writesToCharacterMemory: true };
        await DB.saveStoryTheater(real);
        await expect(forkStoryBranch({ entryId: real.id, afterMessageId: null, name: 'X' })).rejects.toThrow('虚构剧情');
        await expect(forkStoryBranch({ entryId: entry.id, afterMessageId: -1, name: 'X' })).rejects.toThrow('分叉点');
        const beforeStories = (await DB.getStoryTheaters()).length;
        const db = await openDB();
        const countMessages = async () => new Promise<number>(resolve => {
            const count = db.transaction('messages').objectStore('messages').count();
            count.onsuccess = () => resolve(count.result);
        });
        const before = await countMessages();
        const orig = IDBObjectStore.prototype.add;
        const fail = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) {
            if (this.name === 'story_theaters') throw new Error('simulated quota failure');
            return orig.apply(this, args);
        });
        try {
            await expect(forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '失败' })).rejects.toThrow('quota');
        } finally { fail.mockRestore(); }
        expect(await countMessages()).toBe(before);
        expect((await DB.getStoryTheaters()).length).toBe(beforeStories);
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: null, name: '空白' });
        await expect(saveStoryTheaterPreservingArchives({ ...child, writesToCharacterMemory: true })).rejects.toThrow('分支');
        await expect(saveStoryTheaterPreservingArchives({ ...entry, writesToCharacterMemory: true })).rejects.toThrow('分支');
    });

    it('migrates branch lineage, message ranges and new vector node IDs together into an independent user', async () => {
        const { entry, ids } = await seed();
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: 'if 线' });
        const nodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(child.id));
        const tables = { story_theaters: [entry, child], messages: await floors(child), memory_nodes: nodes };
        const migrated = remapIndependentUser(tables, {}, {}, new Map()).tables;
        const copy = migrated.story_theaters[1];
        expect(copy.id).not.toBe(child.id);
        expect(migrated.story_theaters[0].id).not.toBe(entry.id);
        expect(copy.branch).toEqual({ ...child.branch, rootId: migrated.story_theaters[0].id, parentId: migrated.story_theaters[0].id });
        expect(migrated.memory_nodes[0].charId).toBe(storyTheaterThreadId(copy.id));
        expect(migrated.messages[0].charId).toBe(storyTheaterThreadId(copy.id));
        expect(migrated.messages[0].metadata.theaterId).toBe(copy.id);
        expect(copy.archives[1].toMessageId).toBe(migrated.messages.at(-1).id);
        expect(copy.archives[1].memoryNodeIds).toEqual([migrated.memory_nodes[0].id]);
        expect(migrated.memory_nodes[0].id).not.toBe(nodes[0].id);
    });

    it('restores a saved family, private vector, inherited floor dates and unconfirmed edits from a real ZIP', async () => {
        const { entry, ids } = await seed();
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '梦回', storyDate: '除夕' });
        const rows = await floors(fork);
        const last = rows.at(-1)!;
        fork.archiveReviewEnabled = true;
        fork.pendingArchiveReview = { id: '待确认', revision: 3, strategy: 'summary', items: [
            { id: '草稿', content: '她认出了那枚玉佩', storyDate: '初雪' },
        ], fromMessageId: last.id, toMessageId: last.id, messageCount: 1, sourceDigest: 'persisted-digest' };
        await DB.saveStoryTheater(fork);
        const zip = new JSZip();
        const exported = {
            ...await DB.exportFullData(), memoryNodes: await DB.getRawStoreData('memory_nodes'),
            eventBoxes: await DB.getRawStoreData('event_boxes'),
        };
        const vectors = encodeVectorsForBackup(await DB.getRawStoreData('memory_vectors'));
        const manifest = await writeV2Backup(zip as any, exported, { mode: 'full', vectors });
        const saved = await zip.generateAsync({ type: 'uint8array' });
        await deleteStoryTheaterData(entry);
        await deleteStoryTheaterData(fork);
        const archive = await JSZip.loadAsync(saved);
        const restored = await assembleV2Backup(archive as any, manifest);
        await DB.importFullData(restored as any);
        const family = getStoryBranchFamily(fork, await DB.getStoryTheaters());
        expect(family.map(item => item.id)).toEqual([entry.id, fork.id]);
        expect(family[1].pendingArchiveReview).toEqual(fork.pendingArchiveReview);
        expect((await floors(fork))[1].metadata.theaterStoryDate).toBe('上元节');
        expect(family[1].branch?.storyDate).toBe('除夕');
        const restoredId = family[1].archives[1].memoryNodeIds![0];
        expect((await MemoryNodeDB.getById(restoredId))?.charId).toBe(storyTheaterThreadId(fork.id));
        expect(Array.from((await MemoryVectorDB.getByMemoryId(restoredId))!.vector)).toEqual([1, 2]);
    });
    it('remaps source references to the copied child floor while preserving the original floor identity', async () => {
        const { entry, ids, memories } = await seed();
        const parentRows = await floors(entry);
        const sourceRow = parentRows.find(row => row.id === ids[2])!;
        await MemoryNodeDB.save({
            ...memories[0],
            storyScope: {
                storyId: entry.id,
                generationId: 'second-life',
                branchId: entry.id,
                generationLabel: '第二世',
                confidence: 'user_confirmed',
            },
            sourceRefs: [{
                kind: 'story_theater',
                storyId: entry.id,
                generationId: 'second-life',
                branchId: entry.id,
                messageId: ids[2],
                originMessageId: ids[2],
                originConfidence: 'stable',
                recordedAt: sourceRow.timestamp,
                storyTime: { label: '上元节', confidence: 'inherited' },
            }],
        });

        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '溯源分支' });
        const childRows = await floors(fork);
        const childNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(fork.id));
        const copied = childNodes.find(node => node.content === 'shared')!;
        const [source] = copied.sourceRefs!;

        expect(copied.storyScope).toEqual({
            storyId: entry.id,
            generationId: 'second-life',
            branchId: fork.id,
            generationLabel: '第二世',
            confidence: 'user_confirmed',
        });
        expect(source).toMatchObject({
            storyId: entry.id,
            branchId: fork.id,
            messageId: childRows[2].id,
            originMessageId: ids[2],
            originConfidence: 'stable',
            recordedAt: sourceRow.timestamp,
            storyTime: { label: '上元节', confidence: 'inherited' },
        });
        expect((await MemoryNodeDB.getById(memories[0].id))?.sourceRefs?.[0].messageId).toBe(ids[2]);
    });

    it('keeps a confirmed compass world config on its own child branch without changing the parent', async () => {
        const { entry, ids } = await seed();
        const world: StoryBranchWorldConfig = {
            version: 1,
            kind: 'compass',
            worldName: '白塔与恶魔',
            worldNameAuthor: 'user',
            creator: 'character',
            characterAuthorId: 'actor-su',
            settingAuthor: 'user',
            setting: '白塔由圣子守护，恶魔试图进入。',
            eraAuthor: 'character',
            era: '',
            sceneAuthor: 'user',
            scene: '白塔的藏书室。',
            rulesAuthor: 'character',
            rules: '',
            participants: [
                { participantId: 'actor-su', participantName: '苏予', identityAuthor: 'character', memoryMode: 'sealed', appearanceAuthor: 'preserve', personalityAuthor: 'preserve', genderAuthor: 'preserve' },
                { participantId: 'user', participantName: '谢寻', identityAuthor: 'user', identityText: '白塔守夜骑士', memoryMode: 'retain', appearanceAuthor: 'preserve', personalityAuthor: 'preserve', genderAuthor: 'preserve' },
            ],
            allowMidCourseChanges: true,
            allowedChanges: {
                cognition: true, hypnosis: true, appearance: true, personality: true,
                gender: true, compulsions: true, worldRules: true,
            },
            worldEditor: 'character',
            endControl: 'either',
            exitCarryover: 'review',
            entryRequest: '打开造梦罗盘，进入白塔与恶魔的世界。',
            status: 'active',
            createdAt: 99,
        };
        const branch = await forkStoryBranch({
            entryId: entry.id,
            afterMessageId: ids[3],
            name: '白塔与恶魔',
            world,
        });

        expect(branch.branch?.world).toEqual(world);
        expect(branch.branchWorldStatusTags).toEqual([]);
        expect(branch.openingMode).toBe('assistant');
        expect((await DB.getStoryTheaters()).find(item => item.id === entry.id)?.branch).toBeUndefined();
        expect(branch.id).not.toBe(entry.id);
    });

});
