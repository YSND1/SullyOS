import { describe, it, expect } from 'vitest';
import { MemoryNodeDB, MemoryVectorDB, MemoryLinkDB, EventBoxDB, AnticipationDB, RoomPlateDB, plateId } from './db';
import { exportMemoryPalace, importMemoryPalace, isMemoryPalaceExportFile } from './export';
import type { MemoryNode, EventBox, Anticipation, MemoryVector, RoomPlate, StoryHolderSealedSummaryMetadata } from './types';
import type { StoryEpistemicRecallContext } from '../storyEpistemic';
import { createStoryEpistemicAuthorizationSnapshot } from '../storyEpistemic';
import { buildHolderOnlyDerivedStoryEpistemicRecord } from './sourceDependency';
import { buildStoryHolderSealedSummaryEventBoxSnapshot, buildStoryHolderSealedSummarySourceSnapshot, isStoryHolderSealedSummaryCurrent } from './storyHolderSealedSummary';
import { PLATE_ENTRY_CAPS } from './types';
import { MEMORY_NODES_CHANGED } from './nodeChanges';

// fake-indexeddb 已通过 test-setup.ts 注入。
// 这组用例锁住记忆宫殿「导出 → 导入」往返：内容、向量、以及事件盒↔节点的内部引用
// 必须在重映射 ID 后依然自洽。

function makeNode(id: string, charId: string, over: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id, charId,
        content: `记忆 ${id}`,
        room: 'living_room',
        tags: ['t1', 't2'],
        importance: 5,
        mood: 'happy',
        embedded: false,
        createdAt: 1000,
        lastAccessedAt: 1000,
        accessCount: 0,
        ...over,
    };
}

async function seedChar(charId: string) {
    // 两条节点 + 一个把它们装在一起的事件盒（n1 是 summary，n2 是 live 成员）
    const n1 = makeNode('n1', charId, { embedded: true, content: '整合回忆', isBoxSummary: true, eventBoxId: 'box1' });
    const n2 = makeNode('n2', charId, { eventBoxId: 'box1', sourceId: 'n1' });
    await MemoryNodeDB.saveMany([n1, n2]);

    // n1 带向量（embedded=true）
    const vec: MemoryVector = {
        memoryId: 'n1', charId,
        vector: new Float32Array([0.1, 0.2, 0.3, 0.4]),
        dimensions: 4, model: 'test-embed',
    };
    await MemoryVectorDB.save(vec);

    const box: EventBox = {
        id: 'box1', charId, name: '一次出游', tags: ['trip'],
        summaryNodeId: 'n1', liveMemoryIds: ['n2'], archivedMemoryIds: [],
        summaryCoveredMemoryIds: ['n2'], // revived live member may remain represented by the summary
        compressionCount: 1, createdAt: 1000, updatedAt: 2000, lastCompressedAt: 2000,
    };
    await EventBoxDB.save(box);
    await MemoryLinkDB.save({
        id: 'link1', sourceId: 'n1', targetId: 'n2', type: 'temporal', strength: 0.8,
    });

    const ant: Anticipation = {
        id: 'ant1', charId, content: '想再去一次', status: 'active',
        createdAt: 1000, anchoredAt: null, resolvedAt: null,
    };
    await AnticipationDB.save(ant);
}

describe('记忆宫殿导出 / 导入', () => {
    it('带向量导出后再导入到新角色：内容、向量、事件盒引用都自洽', async () => {
        const src = 'char_src_1';
        await seedChar(src);

        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: true });
        expect(isMemoryPalaceExportFile(file)).toBe(true);
        expect(file.includeVectors).toBe(true);
        expect(file.characters[0].counts).toMatchObject({ nodes: 2, eventBoxes: 1, links: 1, anticipations: 1, vectors: 1 });
        expect(file.characters[0].links).toHaveLength(1);
        // 导出节点带人类可读房间名
        expect((file.characters[0].nodes[0] as any).roomLabel).toBeTruthy();

        const dst = 'char_dst_1';
        const refreshEvents: string[] = [];
        const onNodesChanged = (event: Event) => {
            const detail = (event as CustomEvent<{ charId?: string }>).detail;
            if (detail?.charId) refreshEvents.push(detail.charId);
        };
        // Vitest uses Node, not jsdom. Provide the smallest browser event surface
        // needed to verify the organizer invalidation emitted by a completed import.
        const previousWindow = (globalThis as { window?: Window }).window;
        const testWindow = new EventTarget();
        Object.defineProperty(globalThis, 'window', {
            configurable: true,
            value: testWindow,
        });
        testWindow.addEventListener(MEMORY_NODES_CHANGED, onNodesChanged);
        let result: Awaited<ReturnType<typeof importMemoryPalace>>;
        try {
            result = await importMemoryPalace(file, dst, { expectedEmbeddingModel: 'test-embed' });
        } finally {
            testWindow.removeEventListener(MEMORY_NODES_CHANGED, onNodesChanged);
            if (previousWindow) {
                Object.defineProperty(globalThis, 'window', { configurable: true, value: previousWindow });
            } else {
                delete (globalThis as { window?: Window }).window;
            }
        }
        expect(refreshEvents.filter(charId => charId === dst).length).toBeGreaterThanOrEqual(2);
        expect(result).toMatchObject({ nodes: 2, eventBoxes: 1, links: 1, skippedLinks: 0, anticipations: 1, vectors: 1 });

        const nodes = await MemoryNodeDB.getByCharId(dst);
        expect(nodes).toHaveLength(2);
        // ID 全部重生成（不再是 n1/n2），且 charId 改挂到目标角色
        expect(nodes.every(n => n.id !== 'n1' && n.id !== 'n2')).toBe(true);
        expect(nodes.every(n => n.charId === dst)).toBe(true);
        // roomLabel 这种导出附加字段不应落库
        expect(nodes.every(n => !('roomLabel' in n))).toBe(true);

        const boxes = await EventBoxDB.getByCharId(dst);
        expect(boxes).toHaveLength(1);
        const box = boxes[0];
        // 事件盒的 summary / live 引用指向的是导入后新生成的节点 ID，且确实存在
        const ids = new Set(nodes.map(n => n.id));
        expect(box.summaryNodeId && ids.has(box.summaryNodeId)).toBe(true);
        expect(box.liveMemoryIds.every(id => ids.has(id))).toBe(true);
        expect(box.summaryCoveredMemoryIds?.every(id => ids.has(id))).toBe(true);
        // 节点反向指回新盒
        const summaryNode = nodes.find(n => n.id === box.summaryNodeId)!;
        const liveNode = nodes.find(n => n.id === box.liveMemoryIds[0])!;
        expect(liveNode.eventBoxId).toBe(box.id);
        expect(summaryNode.eventBoxId).toBe(box.id);
        // sourceId 也按映射重写到 summary 节点
        expect(liveNode.sourceId).toBe(summaryNode.id);

        // 向量随 summary 节点一起迁移、改挂目标角色、内容不变
        const vecs = await MemoryVectorDB.getAllByCharId(dst);
        expect(vecs).toHaveLength(1);
        expect(vecs[0].memoryId).toBe(summaryNode.id);
        expect(Array.from(vecs[0].vector as Float32Array)).toEqual([
            expect.closeTo(0.1, 5), expect.closeTo(0.2, 5), expect.closeTo(0.3, 5), expect.closeTo(0.4, 5),
        ]);
        // 带向量的节点 embedded=true，另一条未带向量的 embedded=false
        expect(summaryNode.embedded).toBe(true);
        expect(liveNode.embedded).toBe(false);

        const importedLinks = await MemoryLinkDB.getByNodeIds(nodes.map(node => node.id));
        expect(importedLinks).toHaveLength(1);
        expect(importedLinks[0]).toMatchObject({
            sourceId: summaryNode.id,
            targetId: liveNode.id,
            type: 'temporal',
            strength: 0.8,
        });
        expect(importedLinks[0].id).not.toBe('link1');
    });

    it('导出导入会保留世代隔离字段、事件盒范围和原始来源时间', async () => {
        const src = 'char_src_worldline';
        await seedChar(src);
        const scope = {
            storyId: 'suyu-mainline',
            generationId: 'second-life',
            branchId: 'branch-modern',
            generationLabel: '第二世',
            confidence: 'user_confirmed' as const,
        };
        const sourceRef = {
            kind: 'story_theater' as const,
            storyId: 'suyu-mainline',
            generationId: 'second-life',
            branchId: 'branch-modern',
            messageId: 28,
            originMessageId: 12,
            originBranchId: 'mainline',
            originConfidence: 'stable' as const,
            recordedAt: 1_790_000_000_000,
            storyTime: { label: '兰历三十二年六月', confidence: 'explicit' as const },
        };
        const originalNodes = await MemoryNodeDB.getByCharId(src);
        await MemoryNodeDB.saveMany(originalNodes.map(node => ({
            ...node,
            storyScope: scope,
            sourceRefs: [sourceRef],
        })));
        const [originalBox] = await EventBoxDB.getByCharId(src);
        await EventBoxDB.save({ ...originalBox, storyScope: scope });

        const file = await exportMemoryPalace([{ id: src, name: '苏予' }], { includeVectors: true });
        const dst = 'char_dst_worldline';
        await importMemoryPalace(file, dst);

        const importedNodes = await MemoryNodeDB.getByCharId(dst);
        expect(importedNodes).toHaveLength(2);
        expect(importedNodes.every(node => node.storyScope?.generationId === 'second-life')).toBe(true);
        expect(importedNodes[0].sourceRefs?.[0]).toMatchObject({
            storyId: 'suyu-mainline',
            generationId: 'second-life',
            branchId: 'branch-modern',
            originMessageId: 12,
            recordedAt: 1_790_000_000_000,
            storyTime: { label: '兰历三十二年六月', confidence: 'explicit' },
        });
        const [importedBox] = await EventBoxDB.getByCharId(dst);
        expect(importedBox.storyScope).toEqual(scope);
    });

    it('后继事件盒的 summaryCovered 可引用前序盒节点，但不夺走其 eventBoxId', async () => {
        const src = 'char_src_inherited_summary_coverage';
        await seedChar(src);

        await MemoryNodeDB.save(makeNode('n3', src, {
            content: '前序事件盒中的原始事实',
            eventBoxId: 'box2',
            isBoxSummary: true,
        }));
        await EventBoxDB.save({
            id: 'box2', charId: src, name: '前序事件盒', tags: [],
            summaryNodeId: 'n3', liveMemoryIds: [], archivedMemoryIds: [],
            summaryCoveredMemoryIds: ['n2'],
            predecessorBoxId: 'box1',
            compressionCount: 1, createdAt: 2000, updatedAt: 2000, lastCompressedAt: 2000,
        });
        await MemoryNodeDB.save(makeNode('n4', src, {
            content: '后续摘要节点',
            eventBoxId: 'box3',
            isBoxSummary: true,
        }));
        await EventBoxDB.save({
            id: 'box3', charId: src, name: '后续事件盒', tags: [],
            summaryNodeId: 'n4', liveMemoryIds: [], archivedMemoryIds: [],
            summaryCoveredMemoryIds: ['n2', 'n3'],
            predecessorBoxId: 'box2',
            compressionCount: 1, createdAt: 3000, updatedAt: 3000, lastCompressedAt: 3000,
        });

        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        const dst = 'char_dst_inherited_summary_coverage';
        await importMemoryPalace(file, dst);

        const importedNodes = await MemoryNodeDB.getByCharId(dst);
        const importedBoxes = await EventBoxDB.getByCharId(dst);
        const firstBox = importedBoxes.find(box => box.name === '一次出游')!;
        const previousBox = importedBoxes.find(box => box.name === '前序事件盒')!;
        const successorBox = importedBoxes.find(box => box.name === '后续事件盒')!;
        const inheritedNode = importedNodes.find(node => node.content === '前序事件盒中的原始事实')!;
        const successorSummary = importedNodes.find(node => node.content === '后续摘要节点')!;
        const originalLiveNode = importedNodes.find(node => node.content === '记忆 n2')!;

        expect(importedBoxes).toHaveLength(3);
        expect(originalLiveNode.eventBoxId).toBe(firstBox.id);
        expect(inheritedNode.eventBoxId).toBe(previousBox.id);
        expect(successorSummary.eventBoxId).toBe(successorBox.id);
        expect(previousBox.predecessorBoxId).toBe(firstBox.id);
        expect(successorBox.predecessorBoxId).toBe(previousBox.id);
        expect(successorBox.summaryCoveredMemoryIds).toEqual(
            expect.arrayContaining([originalLiveNode.id, inheritedNode.id]),
        );
    });

    it('旧事件盒成员清单唯一归属时，可补齐缺失的节点反向 eventBoxId', async () => {
        const src = 'char_src_legacy_event_backref';
        await seedChar(src);
        const sourceNodes = await MemoryNodeDB.getByCharId(src);
        await MemoryNodeDB.saveMany(sourceNodes.map(node =>
            node.id === 'n1' ? { ...node, eventBoxId: undefined } : node,
        ));
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        const dst = 'char_dst_legacy_event_backref';

        await importMemoryPalace(file, dst);
        const importedNodes = await MemoryNodeDB.getByCharId(dst);
        const importedBox = (await EventBoxDB.getByCharId(dst))[0];
        const summary = importedNodes.find(node => node.id === importedBox.summaryNodeId);

        expect(summary?.eventBoxId).toBe(importedBox.id);
    });

    it('目标 Embedding 模型不匹配时保留正文，但不复用来源向量', async () => {
        const src = 'char_src_vector_mismatch';
        await seedChar(src);
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: true });

        const result = await importMemoryPalace(file, 'char_dst_vector_mismatch', {
            expectedEmbeddingModel: 'different-embed',
        });
        expect(result.nodes).toBe(2);
        expect(result.vectors).toBe(0);
        expect(result.skippedVectors).toBe(1);

        const importedNodes = await MemoryNodeDB.getByCharId('char_dst_vector_mismatch');
        expect(importedNodes.every(node => !node.embedded)).toBe(true);
        expect(await MemoryVectorDB.getAllByCharId('char_dst_vector_mismatch')).toHaveLength(0);
    });

    it('不带向量导出：vectors 字段省略，导入后节点 embedded=false', async () => {
        const src = 'char_src_2';
        await seedChar(src);

        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        expect(file.includeVectors).toBe(false);
        expect(file.characters[0].vectors).toBeUndefined();
        expect(file.characters[0].counts.vectors).toBe(0);

        const dst = 'char_dst_2';
        const result = await importMemoryPalace(file, dst);
        expect(result.vectors).toBe(0);

        const nodes = await MemoryNodeDB.getByCharId(dst);
        expect(nodes.every(n => n.embedded === false)).toBe(true);
        const vecs = await MemoryVectorDB.getAllByCharId(dst);
        expect(vecs).toHaveLength(0);
    });

    it('同一文件导入两次得到两份独立副本，不互相覆盖', async () => {
        const src = 'char_src_3';
        await seedChar(src);
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: true });

        const dst = 'char_dst_3';
        await importMemoryPalace(file, dst);
        await importMemoryPalace(file, dst);

        const nodes = await MemoryNodeDB.getByCharId(dst);
        expect(nodes).toHaveLength(4);
        const boxes = await EventBoxDB.getByCharId(dst);
        expect(boxes).toHaveLength(2);
        const nodesForLinks = await MemoryNodeDB.getByCharId(dst);
        const importedLinks = await MemoryLinkDB.getByNodeIds(nodesForLinks.map(node => node.id));
        expect(importedLinks).toHaveLength(2);
        // 两个盒子的成员集合互不相交（各自指向自己那批新节点）
        const [b0, b1] = boxes;
        const members = (b: typeof b0) => [b.summaryNodeId, ...b.liveMemoryIds].filter(Boolean) as string[];
        const overlap = members(b0).filter(id => members(b1).includes(id));
        expect(overlap).toHaveLength(0);
    });

    it('导入同一文件两次时，每份副本都拥有独立重映射的关系边', async () => {
        const src = 'char_src_relationship_copies';
        await seedChar(src);
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        const dst = 'char_dst_relationship_copies';

        await importMemoryPalace(file, dst);
        await importMemoryPalace(file, dst);

        const nodes = await MemoryNodeDB.getByCharId(dst);
        const links = await MemoryLinkDB.getByNodeIds(nodes.map(node => node.id));
        expect(nodes).toHaveLength(4);
        expect(links).toHaveLength(2);
        expect(new Set(links.map(link => link.id)).size).toBe(2);
        for (const link of links) {
            expect(nodes.some(node => node.id === link.sourceId)).toBe(true);
            expect(nodes.some(node => node.id === link.targetId)).toBe(true);
        }
        expect(links[0].sourceId).not.toBe(links[1].sourceId);
        expect(links[0].targetId).not.toBe(links[1].targetId);
    });

    it('关系边不能通过合并导入跨越不同 Story / Generation / Branch', async () => {
        const src = 'char_src_cross_scope_link';
        await seedChar(src);
        const nodes = await MemoryNodeDB.getByCharId(src);
        await MemoryNodeDB.saveMany(nodes.map((node, index) => ({
            ...node,
            storyScope: {
                storyId: 'story-a',
                generationId: index === 0 ? 'generation-a' : 'generation-b',
                branchId: index === 0 ? 'branch-a' : 'branch-b',
                confidence: 'user_confirmed' as const,
            },
        })));
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        expect(file.characters[0].links).toHaveLength(1);

        const result = await importMemoryPalace(file, 'char_dst_cross_scope_link');
        expect(result.links).toBe(0);
        expect(result.skippedLinks).toBe(1);
        expect(result.eventBoxes).toBe(0);
        expect(result.skippedEventBoxes).toBe(1);
        const importedNodes = await MemoryNodeDB.getByCharId('char_dst_cross_scope_link');
        expect(importedNodes.every(node => !node.eventBoxId)).toBe(true);
    });

    it('房间门牌随导出走、导入按合并语义并入目标角色（去重 + 容量上限 + 重生成条目 ID）', async () => {
        const src = 'char_src_plate';
        await seedChar(src);
        const sourceNodes = await MemoryNodeDB.getByCharId(src);
        const srcPlate: RoomPlate = {
            id: plateId(src, 'user_room'), charId: src, room: 'user_room',
            entries: [
                { id: 'pe_a', text: '父母离异，和男友同居', tag: '家庭', firstLearnedAt: 500, updatedAt: 900, sourceCount: 3, sourceMemoryIds: [sourceNodes[0].id] },
                { id: 'pe_b', text: '做设计相关的工作', tag: '工作', firstLearnedAt: 600, updatedAt: 900, sourceCount: 1 },
            ],
            updatedAt: 900, version: 2,
        };
        await RoomPlateDB.save(srcPlate);

        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        expect(file.characters[0].counts.roomPlateEntries).toBe(2);
        expect(file.characters[0].roomPlates).toHaveLength(1);

        // 目标角色已有一块门牌：一条与导入重复、一条独有
        const dst = 'char_dst_plate';
        await RoomPlateDB.save({
            id: plateId(dst, 'user_room'), charId: dst, room: 'user_room',
            entries: [
                { id: 'pe_x', text: '父母离异，和男友同居', tag: '家庭', firstLearnedAt: 100, updatedAt: 100, sourceCount: 5 },
                { id: 'pe_y', text: '养了两只猫', firstLearnedAt: 200, updatedAt: 200, sourceCount: 2 },
            ],
            updatedAt: 200, version: 1,
        });

        const result = await importMemoryPalace(file, dst);
        expect(result.roomPlateEntries).toBe(1); // 只有"工作"那条是新的

        const merged = (await RoomPlateDB.get(dst, 'user_room'))!;
        expect(merged.entries).toHaveLength(3);
        expect(merged.entries.length).toBeLessThanOrEqual(PLATE_ENTRY_CAPS.user_room);
        // 原有条目原样保留（重复文本没被导入覆盖，sourceCount 还是目标侧的 5）
        const dup = merged.entries.find(e => e.text === '父母离异，和男友同居')!;
        expect(dup.id).toBe('pe_x');
        expect(dup.sourceCount).toBe(5);
        expect(dup.sourceMemoryIds).toHaveLength(1);
        const remappedSource = await MemoryNodeDB.getById(dup.sourceMemoryIds![0]);
        expect(remappedSource?.charId).toBe(dst);
        // 新并入的条目重生成了 ID，但 firstLearnedAt/sourceCount/tag 原样带过来
        const added = merged.entries.find(e => e.text === '做设计相关的工作')!;
        expect(added.id).not.toBe('pe_b');
        expect(added.firstLearnedAt).toBe(600);
        expect(added.tag).toBe('工作');
    });

    it('旧版导出文件（无 roomPlates 字段）导入不报错', async () => {
        const src = 'char_src_legacy';
        await seedChar(src);
        const file = await exportMemoryPalace([{ id: src, name: '糯米机' }], { includeVectors: false });
        delete (file.characters[0] as any).roomPlates; // 模拟旧文件没有门牌字段
        delete (file.characters[0] as any).links; // 更早版本也没有关系边字段
        const result = await importMemoryPalace(file, 'char_dst_legacy');
        expect(result.roomPlateEntries).toBe(0);
        expect(result.links).toBe(0);
        expect(result.skippedLinks).toBe(0);
        expect(result.nodes).toBe(2);
    });

    it('非法文件被 isMemoryPalaceExportFile 拒绝，importMemoryPalace 抛错', async () => {
        expect(isMemoryPalaceExportFile({ foo: 'bar' })).toBe(false);
        expect(isMemoryPalaceExportFile(null)).toBe(false);
        await expect(importMemoryPalace({ type: 'nope' } as any, 'whatever')).rejects.toThrow();
    });
    it('导入时隔离角色专属封存摘要，避免 ID 重映射后继续召回', async () => {
        const src = 'char_src_sealed_summary';
        await seedChar(src);
        const scope = {
            storyId: 'sealed-story',
            generationId: 'sealed-generation',
            branchId: 'main',
            confidence: 'user_confirmed' as const,
        };
        const sourceId = 'story-theater:main:12:r1';
        const sourceRef = {
            kind: 'story_theater' as const,
            storyId: scope.storyId,
            generationId: scope.generationId,
            branchId: scope.branchId,
            messageId: 12,
            originMessageId: 12,
            originBranchId: 'main',
            sourceFloor: 12,
            sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const,
            sourceRevision: 1,
            recordedAt: 1000,
        };
        const source = makeNode('n2', src, {
            eventBoxId: 'box1',
            sourceRefs: [sourceRef],
            storyScope: scope,
            epistemic: {
                id: 'ep-source',
                kind: 'knowledge',
                holderPersonId: 'sealed-person',
                scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
                acquisition: 'seen',
                audience: 'holder_only',
                recipientPersonIds: [],
                source: {
                    kind: 'story_message',
                    sourceId,
                    sourceBranchId: 'main',
                    sourceFloor: 12,
                    sourceFloorBasis: 'branch_ordinal_v1',
                    authorization: {
                        holderPersonId: 'sealed-person',
                        audience: 'holder_only',
                        recipientPersonIds: [],
                        acquisition: 'seen',
                        snapshot: createStoryEpistemicAuthorizationSnapshot(sourceId, 1, 1000),
                    },
                    generationRevisionId: 'generation-r1',
                    createdBy: 'assistant',
                    evidenceHash: 'sealed-source-evidence',
                },
                reviewStatus: 'source_verified',
                status: 'active',
                createdAt: 1000,
                updatedAt: 1000,
            },
        });
        const box: EventBox = {
            id: 'box1', charId: src, name: '一次出游', tags: ['trip'],
            summaryNodeId: 'n1', liveMemoryIds: ['n2'], archivedMemoryIds: [],
            summaryCoveredMemoryIds: ['n2'], compressionCount: 1, createdAt: 1000, updatedAt: 2000,
            lastCompressedAt: 2000, storyScope: scope,
        };
        const summaryEpistemic = buildHolderOnlyDerivedStoryEpistemicRecord(
            [source], { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
            'ep-sealed-summary', 2000,
        );
        expect(summaryEpistemic).toBeTruthy();
        const lineage = buildStoryHolderSealedSummarySourceSnapshot([source], [source]);
        const eventBoxSnapshot = buildStoryHolderSealedSummaryEventBoxSnapshot(box);
        expect(lineage).toBeTruthy();
        expect(eventBoxSnapshot).toBeTruthy();
        const metadata: StoryHolderSealedSummaryMetadata = {
            version: 1,
            holderCharacterId: src,
            holderPersonId: 'sealed-person',
            eventBoxId: box.id,
            eventBoxSnapshot: eventBoxSnapshot!,
            scope,
            sourceMemoryIds: ['n2'],
            lineageMemoryIds: ['n2'],
            sourceSnapshot: lineage!.snapshot,
            sourceSnapshotFingerprint: lineage!.fingerprint,
            promptRevisionFingerprint: 'prompt-fingerprint',
            summaryRevision: 1,
            createdAt: 2000,
        };
        await MemoryNodeDB.saveMany([
            source,
            makeNode('n1', src, {
                content: '角色专属封存摘要正文',
                eventBoxId: 'box1',
                isBoxSummary: true,
                sourceRefs: [sourceRef],
                storyScope: scope,
                derivedFromMemoryIds: ['n2'],
                epistemic: summaryEpistemic!,
                storyHolderSealedSummary: metadata,
            }),
        ]);
        await EventBoxDB.save(box);

        const file = await exportMemoryPalace([{ id: src, name: '苏予' }], { includeVectors: false });
        const dst = 'char_dst_sealed_summary';
        const result = await importMemoryPalace(file, dst);
        expect(result.quarantinedSealedSummaries).toBe(1);
        expect(result.warning).toContain('重新生成并核验');

        const importedNodes = await MemoryNodeDB.getByCharId(dst);
        const importedSummary = importedNodes.find(node => node.content === '角色专属封存摘要正文')!;
        const importedBox = (await EventBoxDB.getByCharId(dst)).find(item => item.name === '一次出游')!;
        expect(importedSummary.storyHolderSealedSummary).toEqual(metadata);
        expect(importedSummary.eventBoxId).toBe(importedBox.id);
        expect(importedSummary.eventBoxId).not.toBe(metadata.eventBoxId);
        expect(importedSummary.epistemic?.status).toBe('revoked');
        const recallContext: StoryEpistemicRecallContext = {
            requester: {
                perspective: 'character',
                personId: 'sealed-person',
                scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
            },
            identityLinks: [],
        };
        expect(isStoryHolderSealedSummaryCurrent(importedSummary, importedNodes, importedBox, recallContext)).toBe(false);
    });

});

describe('窗台期盼人工纠错', () => {
    it('可修改正文并删除，不影响期盼的生命周期字段', async () => {
        const ant: Anticipation = {
            id: 'ant_crud_1',
            charId: 'char_ant_crud',
            content: '原来的期盼',
            status: 'anchor',
            createdAt: 1000,
            anchoredAt: 2000,
            resolvedAt: null,
        };
        await AnticipationDB.save(ant);
        await AnticipationDB.save({ ...ant, content: '修改后的期盼' });

        expect(await AnticipationDB.getById(ant.id)).toMatchObject({
            content: '修改后的期盼',
            status: 'anchor',
            createdAt: 1000,
            anchoredAt: 2000,
        });

        await AnticipationDB.delete(ant.id);
        expect(await AnticipationDB.getById(ant.id)).toBeUndefined();
    });
});
