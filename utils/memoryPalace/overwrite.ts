import type { ExportedVector, MemoryPalaceExportFile } from './export';
import type {
    Anticipation, EventBox, MemoryLink, MemoryNode, MemoryVector, MemoryStoryScope,
    RemoteVectorConfig, RoomPlate,
} from './types';
import type { CharacterProfile } from '../../types';
import {
    AnticipationDB, EventBoxDB, MemoryLinkDB, MemoryNodeDB, MemoryVectorDB,
    RoomPlateDB, runMemoryTransaction, txRequest, vecForStorage, ROOM_PLATES_UPDATED_EVENT,
} from './db';
import { deleteVector } from './supabaseVector';
import { bm25Index } from './bm25Index';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { PLATE_ENTRY_CAPS, PLATE_ROOMS } from './types';
import { withMemorySourceDependencyKeys } from './sourceDependency';
import { reconcileRoomPlateProvenance } from './roomPlateProvenance';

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
    snapshotFingerprint: string;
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
    importLinks: MemoryLink[];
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
        importLinks: number;
        importAnticipations: number;
        importRoomPlateEntries: number;
        reconcileRoomPlates: number;
        prunedRoomPlateSources: number;
        removedRoomPlateEntries: number;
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

function sameMemoryStoryScope(a?: MemoryStoryScope, b?: MemoryStoryScope): boolean {
    if (!a || !b) return !a && !b;
    return a.storyId === b.storyId
        && a.generationId === b.generationId
        && a.branchId === b.branchId;
}

function uniqueIds(values: Array<string | null | undefined>): string[] {
    return [...new Set(values.filter((value): value is string => typeof value === 'string' && value.length > 0))];
}

function rawNodeIdsInBox(box: EventBox): Array<string | null | undefined> {
    return [
        ...(box.liveMemoryIds || []),
        ...(box.archivedMemoryIds || []),
        box.summaryNodeId,
        ...(box.summaryCoveredMemoryIds || []),
    ];
}

function nodeIdsInBox(box: EventBox): string[] {
    return uniqueIds(rawNodeIdsInBox(box));
}

/** Nodes structurally owned by the box; summary coverage may reference predecessor-box nodes. */
function ownedNodeIdsInBox(box: EventBox): string[] {
    return uniqueIds([
        ...(box.liveMemoryIds || []),
        ...(box.archivedMemoryIds || []),
        box.summaryNodeId,
    ]);
}

function hasMalformedEventBoxMembership(box: EventBox): boolean {
    const live = box.liveMemoryIds || [];
    const archived = box.archivedMemoryIds || [];
    const covered = box.summaryCoveredMemoryIds || [];
    const hasDuplicates = (ids: string[]) => new Set(ids).size !== ids.length;
    const archivedIds = new Set(archived);
    return live.some(id => !id)
        || archived.some(id => !id)
        || covered.some(id => !id)
        || (typeof box.summaryNodeId === 'string' && !box.summaryNodeId)
        || hasDuplicates(live)
        || hasDuplicates(archived)
        || hasDuplicates(covered)
        || live.some(id => archivedIds.has(id));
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
    links: MemoryLink[];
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
    const links: MemoryLink[] = [];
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
        if (scope.mode !== 'character') {
            for (const node of sourceNodes) {
                if (selectedNodeIds.has(node.id)) continue;
                skipped.push({
                    id: node.id,
                    reason: '记忆没有与当前所选 Story / Generation / Branch 完全匹配的范围标记；为避免猜测世代或混入其他剧情，未导入',
                });
            }
        }
        const selectedBoxes = sourceBoxes.filter(box => matchesScope(scope, box.storyScope));
        const selectedBoxIds = new Set(selectedBoxes.map(box => box.id));
        const incomingVectors = vectorByMemoryId(source.vectors);
        const membershipBoxByNodeId = new Map<string, string>();
        const invalidBoxIds = new Set<string>();
        const invalidMemberIds = new Set<string>();
        for (const box of selectedBoxes) {
            const coveredNodeIds = nodeIdsInBox(box);
            const ownedNodeIds = ownedNodeIdsInBox(box);
            // summaryCoveredMemoryIds may overlap live / archived members or refer to
            // predecessor-box nodes; they are coverage references, not ownership claims.
            if (hasMalformedEventBoxMembership(box)) invalidBoxIds.add(box.id);
            for (const id of coveredNodeIds) {
                const node = sourceNodeById.get(id);
                if (!node || !selectedNodeIds.has(id)
                    || !sameMemoryStoryScope(node.storyScope, box.storyScope)) {
                    invalidBoxIds.add(box.id);
                }
            }
            for (const id of ownedNodeIds) {
                const node = sourceNodeById.get(id);
                const previousBoxId = membershipBoxByNodeId.get(id);
                if (!node || !selectedNodeIds.has(id)
                    || (node.eventBoxId && node.eventBoxId !== box.id)
                    || !sameMemoryStoryScope(node.storyScope, box.storyScope)) {
                    invalidBoxIds.add(box.id);
                    invalidMemberIds.add(id);
                    continue;
                }
                if (previousBoxId && previousBoxId !== box.id) {
                    invalidBoxIds.add(box.id);
                    invalidBoxIds.add(previousBoxId);
                    invalidMemberIds.add(id);
                } else {
                    membershipBoxByNodeId.set(id, box.id);
                }
            }
        }
        // A malformed box cannot be imported piecemeal: all of its members stay out.
        for (const box of selectedBoxes) {
            if (!invalidBoxIds.has(box.id)) continue;
            for (const id of ownedNodeIdsInBox(box)) invalidMemberIds.add(id);
            skipped.push({ id: box.id, reason: '事件盒成员、节点反向绑定或 Story / Generation / Branch 范围不一致；为避免导入断裂关系而跳过整盒' });
        }

        const acceptedNodeIds = new Set<string>(selectedNodeIds);
        const skippedIds = new Set<string>();
        const skip = (id: string, reason: string) => {
            if (skippedIds.has(id)) return;
            skippedIds.add(id);
            skipped.push({ id, reason });
        };
        let acceptedBoxIds = new Set<string>();
        let changed = true;
        while (changed) {
            changed = false;
            acceptedBoxIds = new Set(selectedBoxes.filter(box =>
                !invalidBoxIds.has(box.id)
                && nodeIdsInBox(box).every(id => acceptedNodeIds.has(id)),
            ).map(box => box.id));

            for (const node of selectedNodes) {
                if (!acceptedNodeIds.has(node.id)) continue;
                if (invalidMemberIds.has(node.id)) {
                    acceptedNodeIds.delete(node.id);
                    skip(node.id, '所属事件盒结构不一致；为避免导入错误归属而跳过');
                    changed = true;
                    continue;
                }
                if (node.sourceId && !acceptedNodeIds.has(node.sourceId)) {
                    acceptedNodeIds.delete(node.id);
                    skip(node.id, '派生记忆的源记忆未能完整导入；为避免丢失来源链而跳过');
                    changed = true;
                    continue;
                }
                const membershipBoxId = membershipBoxByNodeId.get(node.id);
                if (node.eventBoxId && node.eventBoxId !== membershipBoxId) {
                    acceptedNodeIds.delete(node.id);
                    skip(node.id, '节点的 eventBoxId 与事件盒成员清单不一致；为避免悬空引用而跳过');
                    changed = true;
                    continue;
                }
                const effectiveBoxId = node.eventBoxId || membershipBoxId;
                if (effectiveBoxId) {
                    const linkedBox = sourceBoxById.get(effectiveBoxId);
                    if (!selectedBoxIds.has(effectiveBoxId) || invalidBoxIds.has(effectiveBoxId)
                        || !acceptedBoxIds.has(effectiveBoxId) || !linkedBox
                        || !ownedNodeIdsInBox(linkedBox).includes(node.id)) {
                        acceptedNodeIds.delete(node.id);
                        skip(node.id, '节点和事件盒成员清单不一致或事件盒未通过完整性检查；为避免悬空引用而跳过');
                        changed = true;
                    }
                }
            }
        }
        // Any box whose full membership is not inside the final accepted node set stays out.
        acceptedBoxIds = new Set(selectedBoxes.filter(box =>
            !invalidBoxIds.has(box.id)
            && nodeIdsInBox(box).every(id => acceptedNodeIds.has(id)),
        ).map(box => box.id));
        for (const box of selectedBoxes) {
            if (!acceptedBoxIds.has(box.id)) {
                skip(box.id, '事件盒含有本次未导入的成员 / 摘要来源；为避免断链而跳过');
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
            // A vector is reusable only when the destination has an explicit model
            // and the export records the exact same model + a consistent dimension.
            const vectorCompatible = !!exportedVector
                && !!expectedEmbeddingModel
                && !!exportedVector.model
                && exportedVector.model === expectedEmbeddingModel
                && exportedVector.dimensions > 0
                && exportedVector.vector.length === exportedVector.dimensions
                && exportedVector.vector.every(value => Number.isFinite(value) && Number.isFinite(Math.fround(value)));
            const { roomLabel: _roomLabel, relativeTimeExport: _relativeTimeExport, ...rest } =
                node as MemoryNode & { roomLabel?: string; relativeTimeExport?: unknown };
            nodes.push({
                ...rest,
                id: newId,
                charId: targetCharId,
                sourceId: node.sourceId ? nodeMap.get(node.sourceId) : node.sourceId,
                eventBoxId: (node.eventBoxId || membershipBoxByNodeId.get(node.id))
                    ? boxMap.get((node.eventBoxId || membershipBoxByNodeId.get(node.id))!)
                    : undefined,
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
                // Undo/audit records retain IDs from the source database and are not portable.
                relationHistory: undefined,
                membershipHistory: undefined,
            });
        }

        const seenLinks = new Set<string>();
        for (const link of source.links || []) {
            const sourceId = nodeMap.get(link.sourceId);
            const targetId = nodeMap.get(link.targetId);
            const sourceNode = sourceNodeById.get(link.sourceId);
            const targetNode = sourceNodeById.get(link.targetId);
            if (!sourceId || !targetId || sourceId === targetId || !sourceNode || !targetNode) {
                skipped.push({ id: link.id, reason: '关联边引用了本次未完整导入的节点；为避免悬空关系而跳过' });
                continue;
            }
            if (!sameMemoryStoryScope(sourceNode.storyScope, targetNode.storyScope)) {
                skipped.push({ id: link.id, reason: '关联边跨越不同 Story / Generation / Branch；为保持剧情隔离而跳过' });
                continue;
            }
            const key = JSON.stringify([sourceId, targetId, link.type]);
            if (seenLinks.has(key)) {
                skipped.push({ id: link.id, reason: '重复的关联边已去重' });
                continue;
            }
            seenLinks.add(key);
            links.push({ ...link, id: makeId('ml'), sourceId, targetId });
        }

        if (scope.mode === 'character') {
            for (const anticipation of source.anticipations || []) {
                anticipations.push({ ...anticipation, id: makeId('ant'), charId: targetCharId });
            }
            for (const plate of source.roomPlates || []) {
                const entries: RoomPlate['entries'] = [];
                for (const entry of plate.entries || []) {
                    let sourceMemoryIds: string[] | undefined;
                    if (Array.isArray(entry.sourceMemoryIds)) {
                        if (entry.sourceMemoryIds.length === 0
                            || !entry.sourceMemoryIds.every(id => acceptedNodeIds.has(id) && nodeMap.has(id))) {
                            skip(entry.id, '门牌认知的来源节点未完整纳入本次覆盖；为避免留下无证据正文而跳过');
                            continue;
                        }
                        sourceMemoryIds = [...new Set(entry.sourceMemoryIds.map(id => nodeMap.get(id)!))];
                    }
                    entries.push({
                        ...entry,
                        id: makeId('pe'),
                        ...(sourceMemoryIds ? { sourceMemoryIds } : {}),
                    });
                }
                plates.push({
                    ...plate,
                    id: `${targetCharId}:${plate.room}`,
                    charId: targetCharId,
                    entries,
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

    if (plates.length > 0) {
        const merged = new Map<RoomPlate['room'], RoomPlate>();
        for (const plate of plates) {
            if (!(PLATE_ROOMS as string[]).includes(plate.room)) continue;
            const current = merged.get(plate.room);
            if (!current) {
                merged.set(plate.room, plate);
                continue;
            }
            const seen = new Set(current.entries.map(entry => entry.text.trim()));
            for (const entry of plate.entries) {
                const text = entry.text.trim();
                if (!text || seen.has(text) || current.entries.length >= PLATE_ENTRY_CAPS[plate.room]) continue;
                seen.add(text);
                current.entries.push({ ...entry, text, id: makeId('pe') });
            }
            current.updatedAt = Math.max(current.updatedAt, plate.updatedAt);
            current.version = Math.max(current.version, plate.version);
        }
        plates.splice(0, plates.length, ...merged.values());
    }
    return { nodes, vectors, boxes, links, anticipations, plates, skipped };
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
        const memberIds = new Set(members);
        boxMembers.set(box.id, members);
        const targetMembers = members.filter(id => targetIds.has(id));
        if (targetMembers.length && !candidateBoxes.has(box.id)) {
            for (const id of targetMembers) protect(id, '范围外或未分类事件盒仍引用这条记忆；为避免事件盒断链而保护');
        }
        if (!candidateBoxes.has(box.id)) continue;

        // Validate both directions. A sibling-scope node can still point at this
        // box even when a stale box member array forgot to list it.
        const ownedMemberIds = new Set(ownedNodeIdsInBox(box));
        const unlistedBackReferences = currentNodes.filter(node =>
            node.eventBoxId === box.id && !ownedMemberIds.has(node.id),
        );
        const conflictingMemberBackReferences = [...ownedMemberIds].some(id => {
            const member = nodeById.get(id);
            return !!member?.eventBoxId && member.eventBoxId !== box.id;
        });
        const malformedMembership = unlistedBackReferences.length > 0
            || conflictingMemberBackReferences
            || hasMalformedEventBoxMembership(box);

        if (members.some(id => !targetIds.has(id) || !nodeById.has(id)) || malformedMembership) {
            protectedBoxReasons.set(
                box.id,
                malformedMembership
                    ? '事件盒与记忆节点的双向成员关系不一致；为避免遗留悬空引用，保留整个事件盒'
                    : '事件盒包含范围外 / 缺失成员；为防止摘要与成员引用损坏，保留整个事件盒',
            );
            for (const id of targetMembers) {
                protect(id, '所属事件盒含有范围外 / 缺失成员或成员绑定冲突；需要整体审核');
            }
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
    const replaceAnticipations = scope.mode === 'character'
        && file.characters.every(item => Array.isArray(item.anticipations));
    const replaceRoomPlates = scope.mode === 'character'
        && file.characters.every(item => Array.isArray(item.roomPlates));
    const scopedPlateReconciliations = replaceRoomPlates ? [] : snapshot.roomPlates
        .filter(plate => plate.charId === targetCharId)
        .map(plate => reconcileRoomPlateProvenance(plate.entries, {
            invalidatedSourceIds: new Set(deleteNodeIds),
        }));
    const notes = [
        '覆盖仅作用于记忆宫殿导入数据；角色档案 memories、DigestReport、MemoryBatch、旧 TopicBox 和聊天水位线不会被清空。',
        scope.mode === 'story_generation_branch'
            ? `局部覆盖会保留没有世代 / 分支元数据的旧记忆和没有世代范围的期盼；RoomPlate 仍是角色级数据，但会逐条清理被删除节点的来源。预计更新 ${scopedPlateReconciliations.filter(item => item.changed).length} 块门牌，剔除 ${scopedPlateReconciliations.reduce((sum, item) => sum + item.prunedSourceIds, 0)} 个失效来源，删除 ${scopedPlateReconciliations.reduce((sum, item) => sum + item.removedEntries, 0)} 条失去全部来源的认知。`
            : '全角色覆盖仍会保护被角色档案引用、依赖链不完整或跨范围关联的记忆。',
        prepared.links.length
            ? `本次将导入 ${prepared.links.length} 条来源关联边；旧版备份若没有 links 字段，则无法恢复其原始关系图。`
            : '本次导入文件没有可完整恢复的关联边；如覆盖范围内旧记忆存在关系边，替换后这些旧边将随旧节点删除。',
        '事件盒的成员关系会按导出成员清单校验；来源库中的撤销审计历史不跨新 ID 导入。',
        '覆盖前必须先导出并验证完整目标角色备份；实际替换须在单笔 IndexedDB 事务中完成。',
    ];

    return {
        targetCharId,
        scope,
        snapshotFingerprint: fingerprintMemoryPalaceOverwriteSnapshot(snapshot),
        deleteNodeIds,
        deleteEventBoxIds,
        deleteLinkIds,
        replaceAnticipations,
        replaceRoomPlates,
        importNodes: prepared.nodes,
        importVectors: prepared.vectors,
        importEventBoxes: prepared.boxes,
        importLinks: prepared.links,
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
            replaceAnticipations: replaceAnticipations ? snapshot.anticipations.filter(item => item.charId === targetCharId).length : 0,
            replaceRoomPlates: replaceRoomPlates ? snapshot.roomPlates.filter(item => item.charId === targetCharId).length : 0,
            importNodes: prepared.nodes.length,
            importVectors: prepared.vectors.length,
            importEventBoxes: prepared.boxes.length,
            importLinks: prepared.links.length,
            importAnticipations: prepared.anticipations.length,
            importRoomPlateEntries: prepared.plates.reduce((sum, plate) => sum + plate.entries.length, 0),
            reconcileRoomPlates: scopedPlateReconciliations.filter(item => item.changed).length,
            prunedRoomPlateSources: scopedPlateReconciliations.reduce((sum, item) => sum + item.prunedSourceIds, 0),
            removedRoomPlateEntries: scopedPlateReconciliations.reduce((sum, item) => sum + item.removedEntries, 0),
        },
        notes,
    };
}


function fingerprintWords(values: Iterable<number>): string {
    // Four independent 32-bit lanes make an accidental stale-preview collision
    // substantially less likely than a single 32-bit checksum.
    let a = 0x811c9dc5;
    let b = 0x9e3779b9;
    let c = 0x85ebca6b;
    let d = 0xc2b2ae35;
    for (const value of values) {
        a = Math.imul(a ^ value, 0x01000193);
        b = Math.imul(b ^ value, 0x27d4eb2d);
        c = Math.imul(c ^ value, 0x165667b1);
        d = Math.imul(d ^ value, 0x9e3779b1);
        a ^= a >>> 13;
        b ^= b >>> 15;
        c ^= c >>> 16;
        d ^= d >>> 14;
    }
    return [a, b, c, d].map(value => (value >>> 0).toString(16).padStart(8, '0')).join('');
}

function fingerprintValue(value: string): string {
    const units: number[] = [];
    for (let index = 0; index < value.length; index++) {
        const code = value.charCodeAt(index);
        units.push(code & 0xff, code >>> 8);
    }
    return fingerprintWords(units);
}

function fingerprintVector(vector: MemoryVector): string {
    // Hash the actual Float32 bytes without serializing thousands of decimal numbers.
    const bytes = vector.vector instanceof Uint8Array
        ? vector.vector
        : new Uint8Array(new Float32Array(vector.vector as number[] | Float32Array).buffer);
    return fingerprintWords(bytes);
}

export function fingerprintMemoryPalaceOverwriteSnapshot(snapshot: MemoryPalaceOverwriteSnapshot): string {
    // Include every persisted field that replacement could delete or that can change
    // the protection plan. Metadata-only edits must invalidate an old preview too.
    const nodes = [...snapshot.nodes].sort((a, b) => a.id.localeCompare(b.id));
    const boxes = [...snapshot.eventBoxes].sort((a, b) => a.id.localeCompare(b.id));
    const vectors = [...snapshot.vectors].sort((a, b) => a.memoryId.localeCompare(b.memoryId))
        .map(vector => ({
            memoryId: vector.memoryId, charId: vector.charId, dimensions: vector.dimensions,
            model: vector.model, vectorFingerprint: fingerprintVector(vector),
        }));
    const links = [...snapshot.links].sort((a, b) => a.id.localeCompare(b.id));
    const anticipations = [...snapshot.anticipations].sort((a, b) => a.id.localeCompare(b.id));
    const plates = [...snapshot.roomPlates].sort((a, b) => a.id.localeCompare(b.id));
    const characterLinks = (snapshot.character?.memories || [])
        .map(memory => (memory as { palaceMemoryId?: string }).palaceMemoryId)
        .filter(Boolean).sort();
    return fingerprintValue(JSON.stringify({ nodes, boxes, vectors, links, anticipations, plates, characterLinks }));
}

export async function loadMemoryPalaceOverwriteSnapshot(
    charId: string,
    character?: Pick<CharacterProfile, 'memories'>,
): Promise<MemoryPalaceOverwriteSnapshot> {
    const [nodes, eventBoxes, vectors, anticipations, roomPlates] = await Promise.all([
        MemoryNodeDB.getByCharId(charId),
        EventBoxDB.getByCharId(charId),
        MemoryVectorDB.getAllByCharId(charId),
        AnticipationDB.getByCharId(charId),
        RoomPlateDB.getByCharId(charId),
    ]);
    const links = await MemoryLinkDB.getByNodeIds(nodes.map(node => node.id));
    return { nodes, eventBoxes, vectors, links, anticipations, roomPlates, character };
}

export interface ExecuteMemoryPalaceOverwriteOptions {
    targetCharId: string;
    file: MemoryPalaceExportFile;
    scope: MemoryPalaceOverwriteScope;
    expectedSnapshotFingerprint: string;
    expectedEmbeddingModel?: string;
}

export interface ExecuteMemoryPalaceOverwriteResult {
    deletedNodes: number;
    deletedEventBoxes: number;
    deletedLinks: number;
    importedNodes: number;
    importedVectors: number;
    importedEventBoxes: number;
    importedLinks: number;
    importedAnticipations: number;
    importedRoomPlateEntries: number;
    protectedNodes: OverwriteProtectedItem[];
    protectedEventBoxes: OverwriteProtectedItem[];
    skippedIncoming: OverwriteProtectedItem[];
    reconciledRoomPlates: number;
    prunedRoomPlateSources: number;
    removedRoomPlateEntries: number;
}

/** Execute only after a full backup has been exported and the user confirms the preview. */
export async function executeMemoryPalaceOverwrite(
    options: ExecuteMemoryPalaceOverwriteOptions,
): Promise<ExecuteMemoryPalaceOverwriteResult> {
    const { targetCharId, file, scope, expectedSnapshotFingerprint, expectedEmbeddingModel } = options;
    let result: ExecuteMemoryPalaceOverwriteResult | undefined;
    let deletedIds: string[] = [];
    let savedNodes: MemoryNode[] = [];
    let changedPlateRooms = new Set<string>();
    let prunedRoomPlateSources = 0;
    let removedRoomPlateEntries = 0;

    await runMemoryTransaction([
        'memory_nodes', 'memory_vectors', 'memory_links', 'event_boxes',
        'anticipations', 'room_plates', 'characters',
    ], async tx => {
        const nodesStore = tx.objectStore('memory_nodes');
        const vectorsStore = tx.objectStore('memory_vectors');
        const linksStore = tx.objectStore('memory_links');
        const boxesStore = tx.objectStore('event_boxes');
        const anticipationsStore = tx.objectStore('anticipations');
        const platesStore = tx.objectStore('room_plates');
        const charactersStore = tx.objectStore('characters');

        const [nodes, boxes, vectors, links, anticipations, plates, character] = await Promise.all([
            txRequest<MemoryNode[]>(nodesStore.index('charId').getAll(targetCharId)),
            txRequest<EventBox[]>(boxesStore.index('charId').getAll(targetCharId)),
            txRequest<MemoryVector[]>(vectorsStore.index('charId').getAll(targetCharId)),
            txRequest<MemoryLink[]>(linksStore.getAll()),
            txRequest<Anticipation[]>(anticipationsStore.index('charId').getAll(targetCharId)),
            txRequest<RoomPlate[]>(platesStore.index('charId').getAll(targetCharId)),
            txRequest<CharacterProfile | undefined>(charactersStore.get(targetCharId)),
        ]);
        const nodeIds = new Set(nodes.map(node => node.id));
        const relevantLinks = links.filter(link => nodeIds.has(link.sourceId) || nodeIds.has(link.targetId));
        const snapshot: MemoryPalaceOverwriteSnapshot = {
            nodes, eventBoxes: boxes, vectors, links: relevantLinks,
            anticipations, roomPlates: plates, character,
        };
        if (fingerprintMemoryPalaceOverwriteSnapshot(snapshot) !== expectedSnapshotFingerprint) {
            throw new Error('预览后目标数据发生了变化。为保护新记忆，本次覆盖已取消，请重新生成差异预览。');
        }

        const plan = planMemoryPalaceOverwrite(file, targetCharId, scope, snapshot, { expectedEmbeddingModel });
        deletedIds = plan.deleteNodeIds;
        for (const id of plan.deleteNodeIds) {
            nodesStore.delete(id);
            vectorsStore.delete(id);
        }
        for (const id of plan.deleteEventBoxIds) boxesStore.delete(id);
        for (const id of plan.deleteLinkIds) linksStore.delete(id);
        if (plan.replaceAnticipations) {
            for (const item of anticipations) anticipationsStore.delete(item.id);
        }
        if (plan.replaceRoomPlates) {
            for (const item of plates) platesStore.delete(item.id);
            for (const room of PLATE_ROOMS) changedPlateRooms.add(room);
        } else {
            const invalidatedSourceIds = new Set(plan.deleteNodeIds);
            for (const plate of plates) {
                const reconciled = reconcileRoomPlateProvenance(plate.entries, { invalidatedSourceIds });
                if (!reconciled.changed) continue;
                platesStore.put({
                    ...plate,
                    entries: reconciled.entries,
                    updatedAt: Date.now(),
                    version: plate.version + 1,
                });
                changedPlateRooms.add(plate.room);
                prunedRoomPlateSources += reconciled.prunedSourceIds;
                removedRoomPlateEntries += reconciled.removedEntries;
            }
        }

        const normalizedImportNodes = plan.importNodes.map(withMemorySourceDependencyKeys);
        for (const node of normalizedImportNodes) nodesStore.put(node);
        for (const vector of plan.importVectors) {
            vectorsStore.put({ ...vector, vector: vecForStorage(vector.vector) });
        }
        for (const box of plan.importEventBoxes) boxesStore.put(box);
        for (const link of plan.importLinks) linksStore.put(link);
        for (const anticipation of plan.importAnticipations) anticipationsStore.put(anticipation);
        for (const plate of plan.importRoomPlates) platesStore.put(plate);
        savedNodes = normalizedImportNodes;

        result = {
            deletedNodes: plan.deleteNodeIds.length,
            deletedEventBoxes: plan.deleteEventBoxIds.length,
            deletedLinks: plan.deleteLinkIds.length,
            importedNodes: plan.importNodes.length,
            importedVectors: plan.importVectors.length,
            importedEventBoxes: plan.importEventBoxes.length,
            importedLinks: plan.importLinks.length,
            importedAnticipations: plan.importAnticipations.length,
            importedRoomPlateEntries: plan.counts.importRoomPlateEntries,
            protectedNodes: plan.protectedNodes,
            protectedEventBoxes: plan.protectedEventBoxes,
            skippedIncoming: plan.skippedIncoming,
            reconciledRoomPlates: changedPlateRooms.size,
            prunedRoomPlateSources,
            removedRoomPlateEntries,
        };
    });

    for (const id of deletedIds) bm25Index.onNodeDeleted(id);
    if (savedNodes.length) bm25Index.onNodesSaved(savedNodes);
    notifyMemoryNodesChanged(targetCharId);
    if (changedPlateRooms.size && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(ROOM_PLATES_UPDATED_EVENT, {
            detail: { charId: targetCharId, rooms: [...changedPlateRooms] },
        }));
    }

    // Remote vectors are a derived cache. Delete only IDs removed from local truth.
    try {
        const raw = localStorage.getItem('os_remote_vector_config');
        const remoteConfig = raw ? JSON.parse(raw) as RemoteVectorConfig : undefined;
        if (remoteConfig?.enabled && remoteConfig.initialized && deletedIds.length) {
            // Bound concurrency so large character replacements do not fan out thousands of requests.
            void (async () => {
                for (let offset = 0; offset < deletedIds.length; offset += 20) {
                    const batch = deletedIds.slice(offset, offset + 20);
                    await Promise.all(batch.map(id => deleteVector(remoteConfig, id).catch(() => false)));
                }
            })().catch(() => { /* Local database remains authoritative; remote cache cleanup can be retried. */ });
        }
    } catch { /* Local database is authoritative; remote cleanup can be retried. */ }

    return result!;
}
