/**
 * Memory Palace — 导出
 *
 * 把某个角色（或全部角色）的记忆宫殿数据打包成可读 + 可机读的 JSON，
 * 方便用户接入自己的外置记忆库。
 *
 * 导出内容：记忆节点（content/room/importance/mood/tags/时间…）、事件盒、关系边、期盼与门牌。
 *
 * 关系边随节点范围导出，导入时重新映射节点 ID 并拒绝跨世代 / 分支连接；旧版备份没有 links 字段时仍可读取。
 * 向量（includeVectors）：可选。
 *   - 关掉：文件小，但目标侧需自行重新向量化。
 *   - 打开：连 embedding 向量一起导出。**只要继续用同一个 embedding 模型 +
 *     维度**，向量可直接复用，省掉重新向量化的钱和时间、检索结果完全一致；
 *     换了模型则向量作废（vector.model / dimensions 已随每条一起导出，便于核对）。
 */

import { MemoryNodeDB, AnticipationDB, EventBoxDB, MemoryVectorDB, MemoryLinkDB, RoomPlateDB, plateId } from './db';
import type { MemoryNode, Anticipation, EventBox, MemoryVector, MemoryLink, MemoryStoryScope, LinkType, RoomPlate, PlateRoom } from './types';
import { getRoomLabel, PLATE_ROOMS, PLATE_ENTRY_CAPS } from './types';
import { memoryContentWithDates, relativeTimeEnabled } from './relativeTime';
import { notifyMemoryNodesChanged } from './nodeChanges';

type ReadableExportNode = MemoryNode & { relativeTimeExport?: { version: 1; originalContent: string } };

/** 导出时随向量一起带上的元信息（便于接入方判断能否复用） */
export interface ExportedVector {
    memoryId: string;
    /** 普通 number[]，长度 = dimensions */
    vector: number[];
    dimensions: number;
    /** 生成该向量的 embedding 模型；与目标侧模型一致才可直接复用 */
    model?: string;
}

/** 单个角色的导出结构 */
export interface CharacterMemoryPalaceExport {
    charId: string;
    charName: string;
    counts: { nodes: number; eventBoxes: number; anticipations: number; vectors: number; links?: number; roomPlateEntries?: number };
    /** 该角色向量统一用的 embedding 模型/维度（多数情况下整库一致，便于接入方一眼确认） */
    embeddingModels: string[];
    nodes: MemoryNode[];
    eventBoxes: EventBox[];
    /** Explicit memory-to-memory relationship edges; optional for older exports. */
    links?: MemoryLink[];
    anticipations: Anticipation[];
    /** 房间门牌（常驻语义层）。旧导出文件没有此字段，导入端按可选处理 */
    roomPlates?: RoomPlate[];
    /** includeVectors=false 时为 undefined */
    vectors?: ExportedVector[];
}

/** 顶层导出文件结构 */
export interface MemoryPalaceExportFile {
    type: 'sully_memory_palace_export';
    version: 1;
    exportedAt: number;
    exportedAtISO: string;
    includeVectors: boolean;
    note: string;
    characters: CharacterMemoryPalaceExport[];
}

const NOTE_WITH_VECTORS =
    'nodes 即每一条记忆，content 为正文，room 为所属房间（含义见 roomLabel）；eventBoxes 为事件盒（summaryNodeId 指向整合回忆节点）；links 为记忆关系图关联边。' +
    'vectors 为 embedding 向量，按 memoryId 与 nodes 对应：只要接入方继续用同一个 embedding 模型 + 维度即可直接复用，无需重新向量化；换模型则向量作废（每条带 model/dimensions 便于核对）。';

const NOTE_NO_VECTORS =
    'nodes 即每一条记忆，content 为正文，room 为所属房间（含义见 roomLabel）；eventBoxes 为事件盒（summaryNodeId 指向整合回忆节点）；links 为记忆关系图关联边。' +
    '本次未导出向量（仅文本与关系结构），接入方需要语义检索时请在目标侧自行重新向量化。';

/** 收集单个角色的记忆宫殿数据 */
async function collectCharacter(
    charId: string,
    charName: string,
    includeVectors: boolean,
): Promise<CharacterMemoryPalaceExport> {
    const [nodes, eventBoxes, anticipations, roomPlates] = await Promise.all([
        MemoryNodeDB.getByCharId(charId),
        EventBoxDB.getByCharId(charId),
        AnticipationDB.getByCharId(charId),
        RoomPlateDB.getByCharId(charId),
    ]);
    const nodeIds = new Set(nodes.map(node => node.id));
    // Export only edges whose two endpoints are part of this character's snapshot.
    const links = (await MemoryLinkDB.getByNodeIds([...nodeIds]))
        .filter(link => nodeIds.has(link.sourceId) && nodeIds.has(link.targetId));

    let vectors: ExportedVector[] | undefined;
    const modelSet = new Set<string>();
    if (includeVectors) {
        // getAllByCharId 出 DB 层后向量一律是 Float32Array，转成普通 number[] 才能进 JSON
        const raw = await MemoryVectorDB.getAllByCharId(charId);
        vectors = raw.map(v => {
            if (v.model) modelSet.add(`${v.model}@${v.dimensions}d`);
            return {
                memoryId: v.memoryId,
                vector: Array.from(v.vector as Float32Array),
                dimensions: v.dimensions,
                model: v.model,
            };
        });
    }

    // 给每条记忆补一个人类可读的房间名，外置库无需自己映射枚举
    const annotate = relativeTimeEnabled();
    const enrichedNodes = nodes.map(n => {
        const content = memoryContentWithDates(n, annotate);
        return { ...n, content, roomLabel: getRoomLabel(n.room),
            ...(content !== n.content ? { relativeTimeExport: { version: 1, originalContent: n.content } } : {}),
        };
    });
    return {
        charId,
        charName,
        counts: {
            nodes: nodes.length,
            eventBoxes: eventBoxes.length,
            links: links.length,
            anticipations: anticipations.length,
            vectors: vectors?.length ?? 0,
            roomPlateEntries: roomPlates.reduce((s, p) => s + p.entries.length, 0),
        },
        embeddingModels: [...modelSet],
        nodes: enrichedNodes as MemoryNode[],
        eventBoxes,
        links,
        anticipations,
        roomPlates,
        vectors,
    };
}

/** 导出一个或多个角色的记忆宫殿数据为 JSON 文件结构 */
export async function exportMemoryPalace(
    chars: { id: string; name: string }[],
    options: { includeVectors?: boolean } = {},
): Promise<MemoryPalaceExportFile> {
    const includeVectors = options.includeVectors ?? false;
    const characters: CharacterMemoryPalaceExport[] = [];
    for (const c of chars) {
        characters.push(await collectCharacter(c.id, c.name, includeVectors));
    }
    const now = Date.now();
    return {
        type: 'sully_memory_palace_export',
        version: 1,
        exportedAt: now,
        exportedAtISO: new Date(now).toISOString(),
        includeVectors,
        note: (includeVectors ? NOTE_WITH_VECTORS : NOTE_NO_VECTORS) + (relativeTimeEnabled()
            ? '相对时间补注已开启：content 包含可读日期；relativeTimeExport.originalContent 保留原文，向量对应原文。重新导入时恢复原文和日期来源，避免重复补注。' : ''),
        characters,
    };
}

// ─── 导入 ─────────────────────────────────────────────
//
// 把一份导出 JSON 灌回某个目标角色的记忆宫殿（合并，不清空已有数据）。
// 所有节点/事件盒/期盼都会重新生成 ID 并改挂到目标角色，内部引用
// （事件盒↔节点、summary、predecessor、sourceId）按 ID 映射表同步重写，
// 因此同一份文件导入两次会得到两份独立副本，不会互相覆盖。

/** 导入结果统计 */
export interface ImportResult {
    nodes: number;
    eventBoxes: number;
    skippedEventBoxes: number;
    /** Missing member IDs pruned from otherwise valid EventBoxes during import. */
    prunedEventBoxReferences: number;
    links: number;
    skippedLinks: number;
    skippedVectors: number;
    anticipations: number;
    vectors: number;
    /** 并入目标角色门牌的新条目数（受各门牌容量上限约束，同文本去重） */
    roomPlateEntries: number;
    /** 因来源 ID 缺失或不属于导出角色而拒绝的门牌条目数。 */
    skippedRoomPlateEntries: number;
    /** 合并到目标侧同文本条目的新增来源数量。 */
    roomPlateSourcesAdded: number;
    /** 文件里带了向量但本次因模型不符等原因未启用语义检索时的提示（保留字段，当前恒空） */
    warning?: string;
}

function genNodeId(): string {
    return `mn_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function genBoxId(): string {
    return `eb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function genAntId(): string {
    return `ant_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
function genLinkId(): string {
    return `ml_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sameMemoryStoryScope(a?: MemoryStoryScope, b?: MemoryStoryScope): boolean {
    if (!a || !b) return !a && !b;
    return a.storyId === b.storyId
        && a.generationId === b.generationId
        && a.branchId === b.branchId;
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

const VALID_MEMORY_LINK_TYPES = new Set<LinkType>([
    'temporal', 'emotional', 'causal', 'person', 'metaphor',
]);

/** 运行时校验：是不是一份记忆宫殿导出文件 */
export function isMemoryPalaceExportFile(data: any): data is MemoryPalaceExportFile {
    return !!data
        && data.type === 'sully_memory_palace_export'
        && Array.isArray(data.characters);
}

/**
 * 把导出文件导入到目标角色（合并）。文件里可能含多个角色，全部并入同一个
 * 目标角色。已有数据不动，新数据以全新 ID 追加。
 */
export async function importMemoryPalace(
    file: MemoryPalaceExportFile,
    targetCharId: string,
    options: { expectedEmbeddingModel?: string } = {},
): Promise<ImportResult> {
    if (!isMemoryPalaceExportFile(file)) {
        throw new Error('文件格式不对：不是 SullyOS·糯米机 记忆宫殿导出文件');
    }

    // 跨全部角色收集老 ID → 新 ID 映射（节点 / 事件盒）
    const nodeIdMap = new Map<string, string>();
    const boxIdMap = new Map<string, string>();
    // 老 memoryId → 导出的向量，用于判断节点是否带向量
    const vectorByOldId = new Map<string, ExportedVector>();

    for (const c of file.characters) {
        for (const n of c.nodes || []) {
            if (!nodeIdMap.has(n.id)) nodeIdMap.set(n.id, genNodeId());
        }
        for (const b of c.eventBoxes || []) {
            if (!boxIdMap.has(b.id)) boxIdMap.set(b.id, genBoxId());
        }
        for (const v of c.vectors || []) {
            vectorByOldId.set(v.memoryId, v);
        }
    }

    const nodesToSave: MemoryNode[] = [];
    const vectorsToSave: MemoryVector[] = [];
    const boxesToSave: EventBox[] = [];
    const linksToSave: MemoryLink[] = [];
    let skippedEventBoxes = 0;
    let prunedEventBoxReferences = 0;
    let skippedLinks = 0;
    let skippedVectors = 0;
    const antsToSave: Anticipation[] = [];

    const remapId = (map: Map<string, string>, old?: string | null): string | undefined =>
        (old && map.has(old)) ? map.get(old)! : undefined;

    for (const c of file.characters) {
        const sourceNodes = c.nodes || [];
        const sourceNodeById = new Map(sourceNodes.map(node => [node.id, node]));
        // Full backups can retain stale member IDs after a source node was deleted.
        // Prune only missing non-empty references; malformed lists, missing summaries,
        // cross-scope members and reverse-ownership conflicts still invalidate the box.
        const prunedReferencesByBoxId = new Map<string, number>();
        const sourceBoxes = (c.eventBoxes || []).map(box => {
            if (hasMalformedEventBoxMembership(box)) return box;
            const liveMemoryIds = (box.liveMemoryIds || []).filter(id => sourceNodeById.has(id));
            const archivedMemoryIds = (box.archivedMemoryIds || []).filter(id => sourceNodeById.has(id));
            const summaryCoveredMemoryIds = box.summaryCoveredMemoryIds
                ?.filter(id => sourceNodeById.has(id));
            const prunedCount = (box.liveMemoryIds || []).length - liveMemoryIds.length
                + (box.archivedMemoryIds || []).length - archivedMemoryIds.length
                + (box.summaryCoveredMemoryIds || []).length - (summaryCoveredMemoryIds || []).length;
            if (prunedCount > 0) prunedReferencesByBoxId.set(box.id, prunedCount);
            return {
                ...box,
                liveMemoryIds,
                archivedMemoryIds,
                ...(box.summaryCoveredMemoryIds ? { summaryCoveredMemoryIds } : {}),
            };
        });
        const sourceBoxById = new Map(sourceBoxes.map(box => [box.id, box]));
        // Ownership is defined only by live / archived members and the summary node.
        // summaryCoveredMemoryIds is a coverage reference and may point to nodes owned
        // by a predecessor EventBox; never use it to infer or overwrite eventBoxId.
        const ownerBoxesByMemberId = new Map<string, Set<string>>();
        const invalidBoxIds = new Set<string>();

        for (const box of sourceBoxes) {
            const ownedIds = [
                ...(box.liveMemoryIds || []),
                ...(box.archivedMemoryIds || []),
                ...(box.summaryNodeId ? [box.summaryNodeId] : []),
            ];
            const coveredIds = [
                ...ownedIds,
                ...(box.summaryCoveredMemoryIds || []),
            ];
            if (hasMalformedEventBoxMembership(box)) invalidBoxIds.add(box.id);

            for (const id of new Set(coveredIds.filter(
                (value): value is string => typeof value === 'string' && value.length > 0,
            ))) {
                const node = sourceNodeById.get(id);
                if (!node || !sameMemoryStoryScope(node.storyScope, box.storyScope)) {
                    invalidBoxIds.add(box.id);
                }
            }

            for (const id of new Set(ownedIds.filter(
                (value): value is string => typeof value === 'string' && value.length > 0,
            ))) {
                const node = sourceNodeById.get(id);
                const ownerBoxIds = ownerBoxesByMemberId.get(id) || new Set<string>();
                ownerBoxIds.add(box.id);
                ownerBoxesByMemberId.set(id, ownerBoxIds);
                if (!node || (node.eventBoxId && node.eventBoxId !== box.id)
                    || !sameMemoryStoryScope(node.storyScope, box.storyScope)) {
                    invalidBoxIds.add(box.id);
                }
            }
        }

        // A node with eventBoxId must be structurally owned by that box.
        // summary-covered-only references do not qualify as ownership.
        for (const node of sourceNodes) {
            if (!node.eventBoxId) continue;
            if (!sourceBoxById.has(node.eventBoxId)
                || !ownerBoxesByMemberId.get(node.id)?.has(node.eventBoxId)) {
                if (sourceBoxById.has(node.eventBoxId)) invalidBoxIds.add(node.eventBoxId);
            }
        }

        // One node cannot be structurally owned by multiple EventBoxes. Summary
        // coverage references may overlap across a successor and its predecessor.
        for (const ownerBoxIds of ownerBoxesByMemberId.values()) {
            if (ownerBoxIds.size > 1) {
                for (const boxId of ownerBoxIds) invalidBoxIds.add(boxId);
            }
        }

        const validBoxIds = new Set(sourceBoxes
            .filter(box => !invalidBoxIds.has(box.id))
            .map(box => box.id));
        for (const boxId of validBoxIds) {
            prunedEventBoxReferences += prunedReferencesByBoxId.get(boxId) || 0;
        }
        skippedEventBoxes += invalidBoxIds.size;

        // Legacy exports may have complete EventBox member lists but missing node.eventBoxId.
        // Infer the reverse reference only from exactly one valid ownership box.
        const uniqueBoxByMemberId = new Map<string, string>();
        for (const [nodeId, ownerBoxIds] of ownerBoxesByMemberId) {
            if (ownerBoxIds.size !== 1) continue;
            const [boxId] = ownerBoxIds;
            if (boxId && validBoxIds.has(boxId)) uniqueBoxByMemberId.set(nodeId, boxId);
        }

        // 节点
        for (const n of c.nodes || []) {
            const newId = nodeIdMap.get(n.id)!;
            const exportedVector = vectorByOldId.get(n.id);
            let hasVector = !!exportedVector
                && !!options.expectedEmbeddingModel
                && !!exportedVector.model
                && exportedVector.model === options.expectedEmbeddingModel
                && Number.isInteger(exportedVector.dimensions)
                && exportedVector.dimensions > 0
                && exportedVector.vector.length === exportedVector.dimensions
                && exportedVector.vector.every(value =>
                    Number.isFinite(value) && Number.isFinite(Math.fround(value)),
                );
            // 去掉导出时附加的 roomLabel 字段，只保留 MemoryNode 自身的字段
            const { roomLabel, relativeTimeExport, ...rest } = n as ReadableExportNode & { roomLabel?: string };
            if (relativeTimeExport) {
                const original = relativeTimeExport.originalContent;
                if (relativeTimeExport.version === 1 && typeof original === 'string'
                    && memoryContentWithDates({ ...rest, content: original }, true) === n.content) {
                    rest.content = original;
                } else {
                    // The exported readable text was edited: preserve it, never silently replace it or reuse stale vectors.
                    delete rest.relativeTimeAnchor;
                    hasVector = false;
                }
            }
            if (exportedVector && !hasVector) skippedVectors++;
            nodesToSave.push({
                ...rest,
                id: newId,
                charId: targetCharId,
                eventBoxId: remapId(
                    boxIdMap,
                    n.eventBoxId && validBoxIds.has(n.eventBoxId)
                        ? n.eventBoxId
                        : uniqueBoxByMemberId.get(n.id),
                ),
                sourceId: remapId(nodeIdMap, n.sourceId),
                // 带向量才算已嵌入；不带向量的节点标记未嵌入，等后续重建向量
                embedded: hasVector,
            });

            if (hasVector && exportedVector) {
                vectorsToSave.push({
                    memoryId: newId,
                    charId: targetCharId,
                    vector: Float32Array.from(exportedVector.vector),
                    dimensions: exportedVector.dimensions,
                    model: exportedVector.model,
                });
            }
        }

        // 事件盒
        for (const b of c.eventBoxes || []) {
            if (!validBoxIds.has(b.id)) continue;
            const newBoxId = boxIdMap.get(b.id)!;
            boxesToSave.push({
                ...b,
                id: newBoxId,
                charId: targetCharId,
                summaryNodeId: remapId(nodeIdMap, b.summaryNodeId) ?? null,
                liveMemoryIds: (b.liveMemoryIds || []).map(id => nodeIdMap.get(id)).filter(Boolean) as string[],
                archivedMemoryIds: (b.archivedMemoryIds || []).map(id => nodeIdMap.get(id)).filter(Boolean) as string[],
                summaryCoveredMemoryIds: b.summaryCoveredMemoryIds
                    ?.map(id => nodeIdMap.get(id)).filter((id): id is string => !!id),
                predecessorBoxId: b.predecessorBoxId && validBoxIds.has(b.predecessorBoxId)
                    ? remapId(boxIdMap, b.predecessorBoxId)
                    : undefined,
                // Undo records contain source database IDs and cannot be replayed after identity remapping.
                relationHistory: undefined,
                membershipHistory: undefined,
            });
        }

        const characterNodeById = new Map((c.nodes || []).map(node => [node.id, node]));
        const seenLinkKeys = new Set<string>();
        for (const link of c.links || []) {
            const sourceId = remapId(nodeIdMap, link.sourceId);
            const targetId = remapId(nodeIdMap, link.targetId);
            const sourceNode = characterNodeById.get(link.sourceId);
            const targetNode = characterNodeById.get(link.targetId);
            if (!sourceId || !targetId || sourceId === targetId || !sourceNode || !targetNode
                || !sameMemoryStoryScope(sourceNode.storyScope, targetNode.storyScope)
                || !VALID_MEMORY_LINK_TYPES.has(link.type)
                || !Number.isFinite(link.strength) || link.strength < 0 || link.strength > 1) {
                skippedLinks++;
                continue;
            }
            const key = JSON.stringify([sourceId, targetId, link.type]);
            if (seenLinkKeys.has(key)) {
                skippedLinks++;
                continue;
            }
            seenLinkKeys.add(key);
            linksToSave.push({ ...link, id: genLinkId(), sourceId, targetId });
        }

        // 期盼
        for (const a of c.anticipations || []) {
            antsToSave.push({ ...a, id: genAntId(), charId: targetCharId });
        }
    }

    // 批量写入（MemoryNodeDB.saveMany 会顺带建 BM25 倒排索引）
    if (nodesToSave.length) await MemoryNodeDB.saveMany(nodesToSave);
    if (vectorsToSave.length) await MemoryVectorDB.saveMany(vectorsToSave);
    if (boxesToSave.length) await EventBoxDB.saveMany(boxesToSave);
    if (linksToSave.length) await MemoryLinkDB.saveMany(linksToSave);
    for (const a of antsToSave) await AnticipationDB.save(a);

    // RoomPlates are imported only after the corresponding nodes have been saved.
    // Remap tracked provenance per source character; never turn missing/empty provenance into
    // legacy-unknown by dropping IDs.
    let plateEntriesImported = 0;
    let skippedRoomPlateEntries = 0;
    let roomPlateSourcesAdded = 0;
    for (const c of file.characters) {
        const sourceNodeIds = new Set((c.nodes || []).map(node => node.id));
        for (const p of c.roomPlates || []) {
            if (!(PLATE_ROOMS as string[]).includes(p.room)) continue;
            const room = p.room as PlateRoom;
            const target: RoomPlate = (await RoomPlateDB.get(targetCharId, room)) || {
                id: plateId(targetCharId, room),
                charId: targetCharId,
                room,
                entries: [],
                updatedAt: Date.now(),
                version: 0,
            };
            const cap = PLATE_ENTRY_CAPS[room];
            let added = 0;
            let provenanceChanged = false;
            for (const entry of p.entries || []) {
                const text = (entry.text || '').trim();
                if (!text) continue;
                let remappedSources: string[] | undefined;
                if (Array.isArray(entry.sourceMemoryIds)) {
                    if (entry.sourceMemoryIds.length === 0
                        || !entry.sourceMemoryIds.every(id => sourceNodeIds.has(id) && nodeIdMap.has(id))) {
                        skippedRoomPlateEntries++;
                        continue;
                    }
                    remappedSources = [...new Set(entry.sourceMemoryIds.map(id => nodeIdMap.get(id)!))];
                }
                const existingIndex = target.entries.findIndex(item => item.text === text);
                if (existingIndex >= 0) {
                    if (remappedSources?.length) {
                        const current = target.entries[existingIndex];
                        const currentSources = current.sourceMemoryIds || [];
                        const sources = [...new Set([...currentSources, ...remappedSources])];
                        const sourceDelta = sources.length - currentSources.length;
                        if (sourceDelta > 0) {
                            target.entries[existingIndex] = { ...current, sourceMemoryIds: sources };
                            roomPlateSourcesAdded += sourceDelta;
                            provenanceChanged = true;
                        }
                    }
                    continue;
                }
                if (target.entries.length >= cap) continue;
                target.entries.push({
                    ...entry,
                    text,
                    id: `pe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    ...(remappedSources ? { sourceMemoryIds: remappedSources } : {}),
                });
                added++;
            }
            if (added > 0 || provenanceChanged) {
                target.updatedAt = Date.now();
                target.version += 1;
                await RoomPlateDB.save(target);
                plateEntriesImported += added;
            }
        }
    }

    // The organizer may be open while an import finishes. Emit one final
    // invalidation only after nodes, vectors, boxes, anticipations and plates
    // have all been persisted, so readers never refresh against a half-import.
    if (nodesToSave.length || boxesToSave.length || linksToSave.length || antsToSave.length || plateEntriesImported) {
        notifyMemoryNodesChanged(targetCharId);
    }

    return {
        nodes: nodesToSave.length,
        eventBoxes: boxesToSave.length,
        skippedEventBoxes,
        prunedEventBoxReferences,
        links: linksToSave.length,
        skippedLinks,
        skippedVectors,
        anticipations: antsToSave.length,
        vectors: vectorsToSave.length,
        roomPlateEntries: plateEntriesImported,
        skippedRoomPlateEntries,
        roomPlateSourcesAdded,
    };
}
