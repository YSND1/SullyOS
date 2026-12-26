import type { CharacterMemoryPalaceExport, ExportedVector, MemoryPalaceExportFile } from './export';
import type { Anticipation, EventBox, MemoryLink, MemoryNode, MemoryVector, RoomPlate } from './types';
import type { MemoryStoryScope } from './types';
import type { CharacterProfile } from '../../types';
import { openDB } from '../db';
import { bm25Index } from './bm25Index';
import { vecForStorage } from './db';
import { notifyMemoryNodesChanged } from './nodeChanges';

export type MemoryPalaceOverwriteScope =
    | { mode: 'character' }
    | { mode: 'story_generation_branch'; storyId: string; generationId: string; branchId: string };

export interface MemoryPalaceOverwriteSnapshot {
    nodes: MemoryNode[];
    eventBoxes: EventBox[];
    vectors: MemoryVector[];
    links: MemoryLink[];
    anticipations: Anticipation[];
    roomPlates: RoomPlate[];
    character?: Pick<CharacterProfile, 'memories'>;
}

export interface OverwriteProtectedItem {
    id: string;
    reason: string;
}

export interface MemoryPalaceOverwritePlan {
    targetCharId: string;
    scope: MemoryPalaceOverwriteScope;
    deleteNodeIds: string[];
    deleteEventBoxIds: string[];
    deleteLinkIds: string[];
    replaceAnticipations: boolean;
    replaceRoomPlates: boolean;
    importNodes: MemoryNode[];
    importVectors: MemoryVector[];
    importEventBoxes: EventBox[];
    importAnticipations: Anticipation[];
    importRoomPlates: RoomPlate[];
    protectedNodes: OverwriteProtectedItem[];
    protectedEventBoxes: OverwriteProtectedItem[];
    skippedIncoming: OverwriteProtectedItem[];
    counts: {
        deleteNodes: number;
        deleteVectors: number;
        deleteEventBoxes: number;
        deleteLinks: number;
        replaceAnticipations: number;
        replaceRoomPlates: number;
        importNodes: number;
        importVectors: number;
        importEventBoxes: number;
        importAnticipations: number;
        importRoomPlateEntries: number;
    };
    notes: string[];
}

function matchesScope(scope: MemoryPalaceOverwriteScope, candidate?: MemoryStoryScope): boolean {
    if (scope.mode === 'character') return true;
    return !!candidate
        && candidate.storyId === scope.storyId
        && candidate.generationId === scope.generationId
        && candidate.branchId === scope.branchId;
}

function uniqueIds(values: Array<string | null | undefined>): string[] {
    return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

function nodeIdsInBox(box: EventBox): string[] {
    return uniqueIds([
        ...box.liveMemoryIds,
        ...box.archivedMemoryIds,
        box.summaryNodeId,
        ...(box.summaryCoveredMemoryIds || []),
    ]);
}

function vectorByMemoryId(vectors: ExportedVector[] | undefined): Map<string, ExportedVector> {
    return new Map((vectors || []).map(vector => [vector.memoryId, vector]));
}

function makeId(prefix: string): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

interface PreparedImport {
    nodes: MemoryNode[];
    vectors: MemoryVector[];
    boxes: EventBox[];
    anticipations: Anticipation[];
    plates: RoomPlate[];
    skipped: OverwriteProtectedItem[];
}

/**
 * Prepare a replacement set with fresh IDs. A scoped import only accepts rows whose
 * Story / Generation / Branch exactly match the requested scope. Missing scopes are
 * intentionally skipped instead of being guessed.
 */
function prepareIncoming(
    file: MemoryPalaceExportFile,
    targetCharId: string,
    scope: MemoryPalaceOverwriteScope,
    expectedEmbeddingModel?: string,
): PreparedImport {
    const nodes: MemoryNode[] = [];
    const vectors: MemoryVector[] = [];
    const boxes: EventBox[] = [];
    const anticipations: Anticipation[] = [];
    const plates: RoomPlate[] = [];
    const skipped: OverwriteProtectedItem[] = [];

    for (const source of file.characters) {
        const sourceNodes = source.nodes || [];
        const sourceBoxes = source.eventBoxes || [];
        const sourceNodeById = new Map(sourceNodes.map(node => [node.id, node]));
        const sourceBoxById = new Map(sourceBoxes.map(box => [box.id, box]));
        const selectedNodes = sourceNodes.filter(node => matchesScope(scope, node.storyScope));
        const selectedNodeIds = new Set(selectedNodes.map(node => node.id));
        const selectedBoxes = sourceBoxes.filter(box => matchesScope(scope, box.storyScope));
        const selectedBoxIds = new Set(selectedBoxes.map(box => box.id));
        const incomingVectors = vectorByMemoryId(source.vectors);

        const acceptedNodeIds = new Set<string>();
        for (const node of selectedNodes) {
            if (node.sourceId && !selectedNodeIds.has(node.sourceId)) {
                skipped.push({ id: node.id, reason: '派生记忆的来源记忆不在本次覆盖范围内；保留在待处理清单' });
                continue;
            }
            if (node.eventBoxId && !selectedBoxIds.has(node.eventBoxId)) {
                skipped.push({ id: node.id, reason: '关联事件盒不在本次覆盖范围内或来源不完整；为避免悬空引用而跳过' });
                continue;
            }
            acceptedNodeIds.add(node.id);
        }

        const acceptedBoxIds = new Set<string>();
        for (const box of selectedBoxes) {
            const members = nodeIdsInBox(box);
            if (members.some(id => !acceptedNodeIds.has(id))) {
                skipped.push({ id: box.id, reason: '事件盒含有本次未导入的成员 / 摘要来源；为避免断链而跳过' });
                continue;
            }
            acceptedBoxIds.add(box.id);
        }

        // If an accepted node points to a box rejected because of incomplete coverage, do not import it unboxed.
        for (const node of selectedNodes) {
            if (acceptedNodeIds.has(node.id) && node.eventBoxId && !acceptedBoxIds.has(node.eventBoxId)) {
                acceptedNodeIds.delete(node.id);
                skipped.push({ id: node.id, reason: '所属事件盒未通过完整性检查；记忆本身也暂不导入' });
            }
        }

        const nodeMap = new Map<string, string>();
        const boxMap = new Map<string, string>();
        for (const id of acceptedNodeIds) nodeMap.set(id, makeId('mn'));
        for (const id of acceptedBoxIds) boxMap.set(id, makeId('eb'));

        for (const node of selectedNodes) {
            const newId = nodeMap.get(node.id);
            if (!newId) continue;
            const exportedVector = incomingVectors.get(node.id);
            const vectorCompatible = !!exportedVector
                && (!expectedEmbeddingModel || exportedVector.model === expectedEmbeddingModel)
                && exportedVector.dimensions > 0
                && exportedVector.vector.length === exportedVector.dimensions;
            const { roomLabel: _roomLabel, relativeTimeExport: _relativeTimeExport, ...rest } =
                node as MemoryNode & { roomLabel?: string; relativeTimeExport?: unknown };
            nodes.push({
                ...rest,
                id: newId,
                charId: targetCharId,
                sourceId: node.sourceId ? nodeMap.get(node.sourceId) : node.sourceId,
                eventBoxId: node.eventBoxId ? boxMap.get(node.eventBoxId) : undefined,
                embedded: vectorCompatible,
            });
            if (vectorCompatible && exportedVector) {
                vectors.push({
                    memoryId: newId,
                    charId: targetCharId,
                    vector: Float32Array.from(exportedVector.vector),
                    dimensions: exportedVector.dimensions,
                    model: exportedVector.model,
                });
            } else if (exportedVector) {
                skipped.push({ id: node.id, reason: '向量模型 / 维度与当前配置不匹配；已导入正文但不沿用该向量，需重新向量化' });
            }
        }

        for (const box of selectedBoxes) {
            const newId = boxMap.get(box.id);
            if (!newId || !acceptedBoxIds.has(box.id)) continue;
            boxes.push({
                ...box,
                id: newId,
                charId: targetCharId,
                summaryNodeId: box.summaryNodeId ? nodeMap.get(box.summaryNodeId) || null : null,
                liveMemoryIds: box.liveMemoryIds.map(id => nodeMap.get(id)).filter((id): id is string => !!id),
                archivedMemoryIds: box.archivedMemoryIds.map(id => nodeMap.get(id)).filter((id): id is string => !!id),
                summaryCoveredMemoryIds: box.summaryCoveredMemoryIds?.map(id => nodeMap.get(id)).filter((id): id is string => !!id),
                predecessorBoxId: box.predecessorBoxId ? boxMap.get(box.predecessorBoxId) : undefined,
            });
        }

        if (scope.mode === 'character') {
            for (const anticipation of source.anticipations || []) {
                anticipations.push({ ...anticipation, id: makeId('ant'), charId: targetCharId });
            }
            for (const plate of source.roomPlates || []) {
                plates.push({
                    ...plate,
                    id: `${targetCharId}:${plate.room}`,
                    charId: targetCharId,
                    entries: (plate.entries || []).map(entry => ({ ...entry, id: makeId('pe') })),
                });
            }
        } else {
            if ((source.anticipations || []).length) {
                skipped.push({ id: source.charId, reason: '期盼没有 Story / Generation / Branch 字段；局部覆盖时必须保留，不能猜测归属' });
            }
            if ((source.roomPlates || []).length) {
                skipped.push({ id: source.charId, reason: 'RoomPlate 目前是角色 / 房间级数据；局部覆盖时必须保留' });
            }
        }

        // Keep unused source maps visible to reviewers and make missing links explicit.
        for (const node of selectedNodes) {
            if (node.sourceId && !sourceNodeById.has(node.sourceId)) {
                skipped.push({ id: node.id, reason: '派生记忆引用了导出文件中不存在的源记忆' });
            }
            if (node.eventBoxId && !sourceBoxById.has(node.eventBoxId)) {
                skipped.push({ id: node.id, reason: '记忆引用了导出文件中不存在的事件盒' });
            }
        }
    }

    return { nodes, vectors, boxes, anticipations, plates, skipped };
}

/**
 * Pure dry-run planner. It protects profile-linked memories, derived-memory
 * dependencies, mixed-scope event boxes, and cross-scope links. It never mutates DB.
 */
export function planMemoryPalaceOverwrite(
    file: MemoryPalaceExportFile,
    targetCharId: string,
    scope: MemoryPalaceOverwriteScope,
    snapshot: MemoryPalaceOverwriteSnapshot,
    options: { expectedEmbeddingModel?: string } = {},
): MemoryPalaceOverwritePlan {
    const currentNodes = snapshot.nodes.filter(node => node.charId === targetCharId);
    const targetIds = new Set(currentNodes.filter(node => matchesScope(scope, node.storyScope)).map(node => node.id));
    const protectedReasons = new Map<string, string>();
    const protectedBoxReasons = new Map<string, string>();
    const protect = (id: string, reason: string) => {
        if (targetIds.has(id) && !protectedReasons.has(id)) protectedReasons.set(id, reason);
    };

    const profileLinks = new Set((snapshot.character?.memories || [])
        .map(memory => (memory as { palaceMemoryId?: string }).palaceMemoryId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0));
    for (const id of profileLinks) protect(id, '角色档案仍引用这条记忆；为防止日度档案失去来源，先保留');

    const nodeById = new Map(currentNodes.map(node => [node.id, node]));
    const boxById = new Map(snapshot.eventBoxes.filter(box => box.charId === targetCharId).map(box => [box.id, box]));
    const candidateBoxes = new Set(snapshot.eventBoxes
        .filter(box => box.charId === targetCharId && matchesScope(scope, box.storyScope))
        .map(box => box.id));

    for (const node of currentNodes) {
        const selected = targetIds.has(node.id);
        if (selected && node.sourceId && !targetIds.has(node.sourceId)) {
            protect(node.id, '这条记忆依赖覆盖范围外 / 不存在的源记忆；为保留来源链而保护');
        }
        if (!selected && node.sourceId && targetIds.has(node.sourceId)) {
            protect(node.sourceId, '覆盖范围外的派生记忆仍依赖此源节点；为保留依赖而保护');
        }
    }

    for (const link of snapshot.links) {
        const sourceIn = targetIds.has(link.sourceId);
        const targetIn = targetIds.has(link.targetId);
        if (sourceIn !== targetIn) {
            protect(sourceIn ? link.sourceId : link.targetId, '存在跨覆盖范围的关系边；为避免断开其他世代 / 分支而保护');
        }
    }

    const boxMembers = new Map<string, string[]>();
    for (const box of snapshot.eventBoxes.filter(item => item.charId === targetCharId)) {
        const members = nodeIdsInBox(box);
        boxMembers.set(box.id, members);
        const targetMembers = members.filter(id => targetIds.has(id));
        if (targetMembers.length && !candidateBoxes.has(box.id)) {
            for (const id of targetMembers) protect(id, '范围外或未分类事件盒仍引用这条记忆；为避免事件盒断链而保护');
        }
        if (candidateBoxes.has(box.id) && members.some(id => !targetIds.has(id) || !nodeById.has(id))) {
            protectedBoxReasons.set(box.id, '事件盒包含范围外 / 缺失成员；为防止摘要与成员引用损坏，保留整个事件盒');
            for (const id of targetMembers) protect(id, '所属事件盒含有范围外 / 缺失成员；需要整体审核');
        }
    }

    for (const node of currentNodes) {
        if (!targetIds.has(node.id) || !node.eventBoxId) continue;
        const box = boxById.get(node.eventBoxId);
        if (!box || !candidateBoxes.has(box.id)) {
            protect(node.id, '节点指向范围外 / 缺失事件盒；为避免悬空引用而保护');
        }
    }

    // Protection propagates through source chains, links and event-box membership until stable.
    let changed = true;
    while (changed) {
        changed = false;
        for (const node of currentNodes) {
            if (!targetIds.has(node.id)) continue;
            if (node.sourceId && protectedReasons.has(node.sourceId) && !protectedReasons.has(node.id)) {
                protect(node.id, '其源记忆被保护；保留完整的派生记忆链');
                changed = true;
            }
        }
        for (const link of snapshot.links) {
            const sourceProtected = protectedReasons.has(link.sourceId);
            const targetProtected = protectedReasons.has(link.targetId);
            if (sourceProtected && targetIds.has(link.targetId) && !targetProtected) {
                protect(link.targetId, '与受保护记忆存在关系边；为维持关系图完整而保护');
                changed = true;
            }
            if (targetProtected && targetIds.has(link.sourceId) && !sourceProtected) {
                protect(link.sourceId, '与受保护记忆存在关系边；为维持关系图完整而保护');
                changed = true;
            }
        }
        for (const [boxId, members] of boxMembers) {
            if (!candidateBoxes.has(boxId) || !members.some(id => protectedReasons.has(id))) continue;
            for (const id of members) {
                if (targetIds.has(id) && !protectedReasons.has(id)) {
                    protect(id, '同一事件盒内有成员必须保留；事件盒整体保留');
                    changed = true;
                }
            }
            if (!protectedBoxReasons.has(boxId)) {
                protectedBoxReasons.set(boxId, '事件盒内有受保护成员；保留整个事件盒');
                changed = true;
            }
        }
    }

    const deleteNodeIds = [...targetIds].filter(id => !protectedReasons.has(id));
    const deletable = new Set(deleteNodeIds);
    const deleteEventBoxIds = [...candidateBoxes].filter(id => {
        if (protectedBoxReasons.has(id)) return false;
        const members = boxMembers.get(id) || [];
        return members.every(memberId => deletable.has(memberId));
    });
    for (const id of candidateBoxes) {
        if (!deleteEventBoxIds.includes(id) && !protectedBoxReasons.has(id)) {
            protectedBoxReasons.set(id, '事件盒成员未能全部纳入安全替换范围；保留');
        }
    }
    const deleteLinkIds = snapshot.links
        .filter(link => deletable.has(link.sourceId) && deletable.has(link.targetId))
        .map(link => link.id);

    const prepared = prepareIncoming(file, targetCharId, scope, options.expectedEmbeddingModel);
    const notes = [
        '覆盖仅作用于记忆宫殿导入数据；角色档案 memories、DigestReport、MemoryBatch、旧 TopicBox 和聊天水位线不会被清空。',
        scope.mode === 'story_generation_branch'
            ? '局部覆盖会保留没有世代 / 分支元数据的旧记忆、所有 RoomPlate 和没有世代范围的期盼。'
            : '全角色覆盖仍会保护被角色档案引用、依赖链不完整或跨范围关联的记忆。',
        '覆盖前必须先导出并验证完整目标角色备份；实际替换须在单笔 IndexedDB 事务中完成。',
    ];

    return {
        targetCharId,
        scope,
        deleteNodeIds,
        deleteEventBoxIds,
        deleteLinkIds,
        replaceAnticipations: scope.mode === 'character',
        replaceRoomPlates: scope.mode === 'character',
        importNodes: prepared.nodes,
        importVectors: prepared.vectors,
        importEventBoxes: prepared.boxes,
        importAnticipations: prepared.anticipations,
        importRoomPlates: prepared.plates,
        protectedNodes: [...protectedReasons].map(([id, reason]) => ({ id, reason })),
        protectedEventBoxes: [...protectedBoxReasons].map(([id, reason]) => ({ id, reason })),
        skippedIncoming: prepared.skipped,
        counts: {
            deleteNodes: deleteNodeIds.length,
            deleteVectors: deleteNodeIds.filter(id => snapshot.vectors.some(vector => vector.memoryId === id)).length,
            deleteEventBoxes: deleteEventBoxIds.length,
            deleteLinks: deleteLinkIds.length,
            replaceAnticipations: scope.mode === 'character' ? snapshot.anticipations.filter(item => item.charId === targetCharId).length : 0,
            replaceRoomPlates: scope.mode === 'character' ? snapshot.roomPlates.filter(item => item.charId === targetCharId).length : 0,
            importNodes: prepared.nodes.length,
            importVectors: prepared.vectors.length,
            importEventBoxes: prepared.boxes.length,
            importAnticipations: prepared.anticipations.length,
            importRoomPlateEntries: prepared.plates.reduce((sum, plate) => sum + plate.entries.length, 0),
        },
        notes,
    };
}
