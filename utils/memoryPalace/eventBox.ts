/**
 * Memory Palace — EventBox 创建/合并/管理
 *
 * EventBox 把"同一件事"的多条记忆绑在一起。
 * 创建源：
 *  ① extraction LLM 输出 relatedTo + eventName/eventTags 时（自动）
 *  ② 用户在 UI 里"+ 添加关联"（手动）
 *
 * 召回时一旦命中盒内任一活节点，整盒（summary + 所有活节点）作为 1 个名额输出。
 * 见 ./formatter.ts 的 expandAndFormat。
 *
 * 压缩逻辑独立在 ./eventBoxCompression.ts。
 */

import type { EventBox, MemoryDateRange, MemoryMembershipAudit, MemoryNode } from './types';
import { EVENT_BOX_LIVE_HARD_CAP } from './types';
import type { EventBoxHint } from './extraction';
import { EventBoxDB, MemoryNodeDB, runMemoryTransaction, txRequest } from './db';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { computeNodesDateRange, isValidMemoryDateRange, normalizeMemoryDateRange } from './memoryDate';
import {
    auditEventBoxStoryScopes,
    canContinueEventBoxScopeOperation,
    canShareMemoryNodeStoryScope,
    canShareMemoryStoryScope,
    canShareMemoryStoryScopeWithNode,
    resolveMemoryNodeStoryScopeForGrouping,
} from './storyScope';

// ─── ID 生成 ───────────────────────────────────────────

function generateBoxId(): string {
    return `eb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ─── 内部 helpers ──────────────────────────────────────

function newEventBox(charId: string, name: string, tags: string[], storyScope?: MemoryNode['storyScope']): EventBox {
    const now = Date.now();
    return {
        id: generateBoxId(),
        charId,
        ...(storyScope ? { storyScope: { ...storyScope } } : {}),
        name: name || '未命名事件',
        tags: tags.slice(0, 20),
        summaryNodeId: null,
        liveMemoryIds: [],
        archivedMemoryIds: [],
        compressionCount: 0,
        createdAt: now,
        updatedAt: now,
        lastCompressedAt: null,
    };
}

/**
 * 把一组 memoryId 加入 box。会更新对应 MemoryNode.eventBoxId 并保存。
 * 已在 box 内（live 或 archived）的 ID 自动跳过。
 * 返回真实新增的 memoryId 列表。
 */
async function addMemoriesToBox(box: EventBox, memoryIds: string[]): Promise<string[]> {
    const inBox = new Set([...box.liveMemoryIds, ...box.archivedMemoryIds]);
    if (box.summaryNodeId) inBox.add(box.summaryNodeId);

    const newIds = memoryIds.filter(id => !inBox.has(id));
    if (newIds.length === 0) return [];

    // Validate the complete current box plus proposed members before any write.
    // A node may carry Story refs without a redundant storyScope field.
    const auditIds = [...new Set([
        ...inBox,
        ...newIds,
        ...(box.summaryCoveredMemoryIds || []),
    ])];
    const auditRows = (await Promise.all(auditIds.map(id => MemoryNodeDB.getById(id))))
        .filter((node): node is MemoryNode => Boolean(node));
    const audit = auditEventBoxStoryScopes(box, auditRows);
    if (!canContinueEventBoxScopeOperation(box.storyScope, audit)) {
        console.warn(`📦 [EventBox] 拒绝向范围不一致的事件盒写入：${box.id} (${audit.status})`);
        return [];
    }

    const added: string[] = [];
    for (const id of newIds) {
        const node = auditRows.find(row => row.id === id);
        if (!node) continue;
        if (!canShareMemoryStoryScopeWithNode(box.storyScope, node)) continue;
        // 跳过已被其他 box 占用的（理论上调用方应已处理跨 box）
        if (node.eventBoxId && node.eventBoxId !== box.id) continue;
        node.eventBoxId = box.id;
        if (!node.isBoxSummary && !node.archived) {
            box.liveMemoryIds.push(id);
        } else if (node.archived) {
            box.archivedMemoryIds.push(id);
        }
        await MemoryNodeDB.save(node);
        added.push(id);
    }

    if (added.length === 0) return [];
    // Keep structural revisions monotonic even if the wall clock moves backwards or
    // a prior batch detach deliberately advanced updatedAt within the same millisecond.
    box.updatedAt = Math.max(Date.now(), box.updatedAt + 1);
    await EventBoxDB.save(box);
    return added;
}

// loadNode 必须显式传：事务里调用要传事务内的读法，默认另开事务的话会让调用方的事务提前提交。
async function resolveBoxSummaryRangeFromDB(
    box: EventBox,
    summaryNode: MemoryNode,
    loadNode: (id: string) => Promise<MemoryNode | undefined>,
): Promise<MemoryDateRange | null> {
    if (summaryNode.summaryDateRange === null) return null;
    if (isValidMemoryDateRange(summaryNode.summaryDateRange)) {
        return normalizeMemoryDateRange(summaryNode.summaryDateRange);
    }
    // Newer EventBoxes carry the exact member IDs represented by the summary.
    // Legacy boxes have no coverage index, so preserve the historical archive-list fallback.
    const coveredIds = box.summaryCoveredMemoryIds ?? box.archivedMemoryIds ?? [];
    if (coveredIds.length === 0) return null;
    const loaded = await Promise.all(coveredIds.map(id => loadNode(id)));
    if (loaded.some((node): node is undefined => !node)) return null;
    return computeNodesDateRange(loaded as MemoryNode[]);
}

/**
 * 合并多个 box → 一个主 box。
 * 主 box 选取：compressionCount 多者优先，同则 createdAt 早者。
 * 其他 box 的 summaryNode（如有）会被降级为主 box 的活节点（去掉 isBoxSummary 标记），
 * 并保留其原始归档成员的事件日期区间（缺源时记 null），避免召回时误用整理当天日期。
 * 返回主 box。
 */
async function mergeBoxes(boxes: EventBox[]): Promise<EventBox> {
    if (boxes.length === 0) throw new Error('mergeBoxes: empty input');
    if (boxes.length === 1) return boxes[0];
    const scope = boxes[0].storyScope;
    if (boxes.some(box => !canShareMemoryStoryScope(scope, box.storyScope))) {
        throw new Error('不能合并属于不同故事、世代或分支的事件盒');
    }
    // Audit every member (including summaries and covered IDs) before the first
    // mutation. This prevents a sourceRefs-only legacy node from hiding a
    // cross-branch EventBox behind an absent outer storyScope.
    for (const box of boxes) {
        const memberIds = [...new Set([
            ...box.liveMemoryIds,
            ...box.archivedMemoryIds,
            ...(box.summaryNodeId ? [box.summaryNodeId] : []),
            ...(box.summaryCoveredMemoryIds || []),
        ])];
        const rows = (await Promise.all(memberIds.map(id => MemoryNodeDB.getById(id))))
            .filter((node): node is MemoryNode => Boolean(node));
        const audit = auditEventBoxStoryScopes(box, rows);
        if (!canContinueEventBoxScopeOperation(box.storyScope, audit)) {
            throw new Error(`事件盒包含混合或未验证的剧情范围，拒绝合并：${box.id} (${audit.status})`);
        }
    }

    const sorted = [...boxes].sort((a, b) => {
        if (b.compressionCount !== a.compressionCount) return b.compressionCount - a.compressionCount;
        return a.createdAt - b.createdAt;
    });
    const primary = sorted[0];
    const others = sorted.slice(1);
    // 合并副盒的 archivedMemoryIds 之前，先固化主盒旧摘要原本覆盖的事件日期区间，
    // 避免主摘要在尚未重新整合前被副盒的归档日期拉宽。
    if (primary.summaryNodeId) {
        const primarySum = await MemoryNodeDB.getById(primary.summaryNodeId);
        if (primarySum && primarySum.summaryDateRange === undefined) {
            primarySum.summaryDateRange = await resolveBoxSummaryRangeFromDB(primary, primarySum, MemoryNodeDB.getById);
            await MemoryNodeDB.save(primarySum);
        }
    }

    // A secondary summary is demoted to a live member, not discarded. Keep the
    // IDs it covered in the merged primary box so those facts cannot be moved
    // out while the demoted summary still carries them.
    const primaryCovered = new Set(primary.summaryCoveredMemoryIds
        ?? (primary.summaryNodeId ? primary.archivedMemoryIds : []));
    for (const other of others) {
        // The secondary summary covers its archived members. Live members were
        // added after its last compression and must remain individually editable.
        const inheritedCoverage = other.summaryCoveredMemoryIds
            ?? (other.summaryNodeId ? other.archivedMemoryIds : []);
        for (const id of inheritedCoverage) primaryCovered.add(id);
    }
    if (primaryCovered.size) primary.summaryCoveredMemoryIds = [...primaryCovered];

    for (const other of others) {
        // 1. summary 节点：降级为主 box 的活节点，同时保留副盒原本的真实事件日期区间
        if (other.summaryNodeId) {
            const sumNode = await MemoryNodeDB.getById(other.summaryNodeId);
            if (sumNode) {
                const summaryRange = await resolveBoxSummaryRangeFromDB(other, sumNode, MemoryNodeDB.getById);
                sumNode.isBoxSummary = false;
                sumNode.archived = false;
                sumNode.eventBoxId = primary.id;
                sumNode.summaryDateRange = summaryRange;
                await MemoryNodeDB.save(sumNode);
                if (!primary.liveMemoryIds.includes(sumNode.id)) {
                    primary.liveMemoryIds.push(sumNode.id);
                }
            }
        }
        // 2. archived 节点
        for (const aId of other.archivedMemoryIds) {
            const n = await MemoryNodeDB.getById(aId);
            if (n) {
                n.eventBoxId = primary.id;
                await MemoryNodeDB.save(n);
            }
            if (!primary.archivedMemoryIds.includes(aId)) {
                primary.archivedMemoryIds.push(aId);
            }
        }
        // 3. live 节点
        for (const lId of other.liveMemoryIds) {
            const n = await MemoryNodeDB.getById(lId);
            if (n) {
                n.eventBoxId = primary.id;
                await MemoryNodeDB.save(n);
            }
            if (!primary.liveMemoryIds.includes(lId)) {
                primary.liveMemoryIds.push(lId);
            }
        }
        // 4. 删除 secondary
        await EventBoxDB.delete(other.id);
        console.log(`🔀 [EventBox] 合并 ${other.id} → ${primary.id}`);
    }

    // 主 box 保留原 name/tags（不被合并方覆盖；下次 compression 时 LLM 可重命名）
    primary.updatedAt = Date.now();
    await EventBoxDB.save(primary);
    return primary;
}

// ─── 公共 API ──────────────────────────────────────────

/**
 * 把一批 (newMemory, existingMemory) 关联整理成 EventBox。
 *
 * 处理规则（按 newMemoryId 分组逐个处理）：
 *  - 收集 newMemory 自身和所有 existingMemory 当前所属的 box（去重）
 *  - 0 个 box → 用 hint 创建新 box，把 newMemory + 所有 existing 都加进去
 *  - 1 个 box → 加入该 box（缺的成员补齐）
 *  - 2+ 个 box → 合并为 1 个，再加齐成员
 *
 * @returns 被触达（创建/加入/合并）的 box ID 集合（用于后续压缩判断）
 */
export async function bindMemoriesIntoEventBox(
    charId: string,
    links: { newMemoryId: string; existingMemoryId: string }[],
    hints: EventBoxHint[],
): Promise<Set<string>> {
    const touched = new Set<string>();
    if (links.length === 0) return touched;

    // 按 newMemoryId 分组
    const grouped = new Map<string, string[]>();
    for (const { newMemoryId, existingMemoryId } of links) {
        const arr = grouped.get(newMemoryId) || [];
        if (!arr.includes(existingMemoryId)) arr.push(existingMemoryId);
        grouped.set(newMemoryId, arr);
    }

    // 索引 hints
    const hintByNew = new Map<string, EventBoxHint>();
    for (const h of hints) hintByNew.set(h.newMemoryId, h);

    for (const [newId, existingIds] of grouped) {
        const newNode = await MemoryNodeDB.getById(newId);
        if (!newNode) continue;
        const newNodeScopeResolution = resolveMemoryNodeStoryScopeForGrouping(newNode);
        if (newNodeScopeResolution.status === 'invalid'
            || newNodeScopeResolution.status === 'legacy_story_unresolved') {
            console.warn(`📦 [EventBox] 节点剧情范围未核或来源冲突，拒绝自动关联：${newId}`);
            continue;
        }
        const newNodeStoryScope = newNodeScopeResolution.status === 'resolved'
            ? newNodeScopeResolution.scope : undefined;

        // 收集所有相关 box ID（含 newNode 自己的）
        const boxIds = new Set<string>();
        if (newNode.eventBoxId) boxIds.add(newNode.eventBoxId);
        const existingNodes: MemoryNode[] = [];
        for (const eId of existingIds) {
            const n = await MemoryNodeDB.getById(eId);
            if (n) {
                existingNodes.push(n);
                if (n.eventBoxId) boxIds.add(n.eventBoxId);
            }
        }

        // 故事世代是硬边界：缺少 scope 的旧节点不能自动混入已分类的剧情记忆。
        if (existingNodes.some(node => !canShareMemoryNodeStoryScope(newNode, node))) {
            console.warn(`📦 [EventBox] 拒绝跨故事世代/分支关联：${newId}`);
            continue;
        }

        // 加载候选 box，区分"可写（未封盒且未满活节点硬上限）"和"已封盒/满员"
        // 活节点硬上限：LLM 压缩连续失败会让盒子无限膨胀到 40+ 条，后果是再也压不动
        //（token 爆、LLM 卡、UI 冻）。到硬上限就当成封盒处理，后续记忆开新盒。
        const openBoxes: EventBox[] = [];
        const sealedBoxes: EventBox[] = [];
        const overflowBoxes: EventBox[] = [];
        for (const id of boxIds) {
            const b = await EventBoxDB.getById(id);
            if (!b) continue;
            if (b.sealed) sealedBoxes.push(b);
            else if (b.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP) overflowBoxes.push(b);
            else openBoxes.push(b);
        }

        const candidateBoxes = [...openBoxes, ...sealedBoxes, ...overflowBoxes];
        if (candidateBoxes.some(box => !canShareMemoryStoryScopeWithNode(box.storyScope, newNode))) {
            console.warn(`📦 [EventBox] 拒绝并入 scope 不一致的已有事件盒：${newId}`);
            continue;
        }

        let target: EventBox;
        if (openBoxes.length === 0) {
            // 全部相关 box 都已封盒/满员（或本来就没盒）→ 新建一个盒
            // predecessorBoxId 优先取 sealed，其次 overflow（两者都算"前任"）
            const hint = hintByNew.get(newId);
            const prevPool = [...sealedBoxes, ...overflowBoxes];
            const predecessor = prevPool.length > 0
                ? prevPool.sort((a, b) => (b.lastCompressedAt || b.updatedAt) - (a.lastCompressedAt || a.updatedAt))[0]
                : null;
            target = newEventBox(
                charId,
                hint?.eventName || (predecessor?.name || ''),
                hint?.eventTags || (predecessor?.tags || []),
                newNodeStoryScope,
            );
            if (predecessor) {
                target.predecessorBoxId = predecessor.id;
                const reason = predecessor.sealed ? '已封盒' : `活节点达硬上限 ${EVENT_BOX_LIVE_HARD_CAP}`;
                console.log(`📦 [EventBox] 前任 ${predecessor.id} ${reason}，${target.id} 作为延续新建`);
            }
            await EventBoxDB.save(target);
            console.log(`📦 [EventBox] 新建 ${target.id} "${target.name}"（${existingNodes.length + 1} 条初始成员）`);
        } else if (openBoxes.length === 1) {
            target = openBoxes[0];
        } else {
            target = await mergeBoxes(openBoxes);
        }

        // 把 newNode + existing 全部加入（existing 里已在 sealed box 的那些跳过）
        const allIds = [newId, ...existingNodes
            .filter(n => !n.eventBoxId || !sealedBoxes.some(b => b.id === n.eventBoxId))
            .map(n => n.id)];
        await addMemoriesToBox(target, allIds);
        touched.add(target.id);
    }

    return touched;
}

/**
 * 用户手动把两条记忆绑成同一个 EventBox（替代旧的 causal MemoryLink 创建）。
 * 一条已在 box → 加入；两条都没 box → 建新盒；两条在不同 box → 合并。
 */
export async function manuallyBindMemories(
    charId: string,
    idA: string,
    idB: string,
    name?: string,
    tags?: string[],
): Promise<EventBox | null> {
    const touched = await bindMemoriesIntoEventBox(
        charId,
        [{ newMemoryId: idA, existingMemoryId: idB }],
        name ? [{ newMemoryId: idA, eventName: name, eventTags: tags || [] }] : [],
    );
    const [boxId] = touched;
    if (!boxId) return null;
    return (await EventBoxDB.getById(boxId)) || null;
}

/**
 * 把一条记忆从某 EventBox 中移出（恢复为独立记忆）。
 * 用于 UI 的"解除关联"或"复活归档项"场景。
 */
export async function removeMemoryFromBox(memoryId: string): Promise<void> {
    let detached = null as DetachedFromBox | null;
    await runMemoryTransaction(['memory_nodes', 'event_boxes'], async tx => {
        const node = await txRequest<MemoryNode | undefined>(tx.objectStore('memory_nodes').get(memoryId));
        if (!node) return;
        if (node.isBoxSummary) {
            throw new Error('事件盒摘要不能直接解除关联；请先重新整合事件盒或删除整个事件盒。');
        }
        // This user-facing unlink is reversible. Permanent deletion continues to use
        // detachFromEventBoxInTx(..., false) so it cannot leave an undo record for a dead node.
        detached = await detachFromEventBoxInTx(tx, node, true);
        if (detached) tx.objectStore('memory_nodes').put(detached.node);
    });
    if (!detached) return;
    const { node, summary } = detached;
    MemoryNodeDB.syncRemoteMetadataMany(summary ? [node, summary] : [node]);
    notifyMemoryNodesChanged(node.charId);
}

export interface DetachedFromBox {
    /** 摘出后的节点副本（还没写回，由调用方决定写回或直接删掉） */
    node: MemoryNode;
    /** 为保住原事件日期而改写过的盒摘要节点，已在事务里写回；提交后需同步远端元数据 */
    summary: MemoryNode | null;
}

/**
 * 在调用方的读写事务里把节点从所属事件盒摘出（事务需含 memory_nodes 和 event_boxes）。
 * 会改写盒子（空了就删盒）和必要时的盒摘要节点；节点本身只返回摘出后的副本、不写回，
 * 这样「解除关联」和「删除记忆」共用同一套摘出规则。节点不在任何盒里时返回 null。
 */
export async function detachFromEventBoxInTx(
    tx: IDBTransaction, node: MemoryNode, auditMove = false,
): Promise<DetachedFromBox | null> {
    if (!node.eventBoxId) return null;
    const nodes = tx.objectStore('memory_nodes');
    const boxes = tx.objectStore('event_boxes');
    const loadNode = (id: string) => txRequest<MemoryNode | undefined>(nodes.get(id));
    const box = await txRequest<EventBox | undefined>(boxes.get(node.eventBoxId));
    if (!box) {
        if (auditMove) throw new Error('来源事件盒已不存在，无法创建可撤销的移出记录');
        return { node: { ...node, eventBoxId: null }, summary: null };
    }

    const memoryId = node.id;
    const next: MemoryNode = { ...node };
    const isSummaryNode = box.summaryNodeId === memoryId || node.isBoxSummary === true;
    let sourceCollection: 'live' | 'archived' | null = null;
    let sourceIndex = -1;
    if (auditMove) {
        if (node.charId !== box.charId) {
            throw new Error('记忆与来源事件盒不属于同一角色，已停止移出');
        }
        if (isSummaryNode) {
            throw new Error('整合回忆是事件盒的摘要节点，不能单独移出');
        }
        if (!canShareMemoryStoryScope(node.storyScope, box.storyScope)) {
            throw new Error('这条记忆的故事/世代/分支范围与事件盒不一致，已阻止移出');
        }
        // The summary is a separate pointer, not a live/archived member. It may be
        // explicitly detached and demoted while preserving its original event range.
        if (!isSummaryNode) {
            if (box.summaryNodeId && box.summaryCoveredMemoryIds === undefined) {
                throw new Error('此旧事件盒尚未记录摘要覆盖范围；请先重新整合摘要，再移出');
            }
            if (box.summaryCoveredMemoryIds?.includes(memoryId)) {
                throw new Error('这条记忆已纳入事件盒摘要；请先重新整合摘要，再移出');
            }
            const liveIndex = box.liveMemoryIds.indexOf(memoryId);
            const archivedIndex = box.archivedMemoryIds.indexOf(memoryId);
            if ((liveIndex >= 0) === (archivedIndex >= 0)) {
                throw new Error('事件盒成员列表状态不唯一或已变化，请刷新后重试');
            }
            sourceCollection = liveIndex >= 0 ? 'live' : 'archived';
            sourceIndex = liveIndex >= 0 ? liveIndex : archivedIndex;
            if (sourceCollection === 'live' && node.archived === true) {
                throw new Error('这条记忆已归档，但仍在近期列表中；已停止移出');
            }
            if (sourceCollection === 'archived' && node.archived === false) {
                throw new Error('这条记忆已恢复生效，但仍在归档列表中；已停止移出');
            }
        }
    }
    let summary: MemoryNode | null = null;
    if (box.summaryNodeId === memoryId || node.isBoxSummary) {
        next.summaryDateRange = await resolveBoxSummaryRangeFromDB(box, node, loadNode);
    } else if (box.summaryNodeId && box.archivedMemoryIds.includes(memoryId)) {
        // 归档成员离盒前先固化摘要原本覆盖的事件日期，免得摘要日期随成员减少而漂移
        const sumNode = await loadNode(box.summaryNodeId);
        if (sumNode && sumNode.summaryDateRange === undefined) {
            summary = { ...sumNode, summaryDateRange: await resolveBoxSummaryRangeFromDB(box, sumNode, loadNode) };
            nodes.put(summary);
        }
    }
    box.liveMemoryIds = box.liveMemoryIds.filter(id => id !== memoryId);
    box.archivedMemoryIds = box.archivedMemoryIds.filter(id => id !== memoryId);
    const updatedAt = Math.max(Date.now(), box.updatedAt + 1);
    box.updatedAt = updatedAt;
    if (box.summaryNodeId === memoryId) box.summaryNodeId = null;
    next.eventBoxId = null;
    next.archived = false;
    next.isBoxSummary = false;

    if (auditMove && sourceCollection) {
        const audit: MemoryMembershipAudit = {
            id: `mma_${updatedAt}_${Math.random().toString(36).slice(2, 9)}`,
            at: updatedAt,
            action: 'detach',
            sourceBoxId: box.id,
            targetBoxId: null,
            memoryNodeId: memoryId,
            sourceCollection,
            sourceIndex,
            ...(node.archived !== undefined ? { previousArchived: node.archived } : {}),
            sourceWasSealed: Boolean(box.sealed),
            sourceLiveMemoryIdsAfterMove: [...box.liveMemoryIds],
            sourceArchivedMemoryIdsAfterMove: [...box.archivedMemoryIds],
        };
        box.membershipHistory = [...(box.membershipHistory || []), audit].slice(-100);
    }

    // Keep an otherwise-empty box when a user unlink has a reversible audit trail.
    const empty = box.liveMemoryIds.length === 0
        && box.archivedMemoryIds.length === 0
        && !box.summaryNodeId;
    if (empty && !auditMove) boxes.delete(box.id);
    else boxes.put(box);
    return { node: next, summary };
}

/**
 * 一键把某 box 的**所有活节点**移出，变成独立记忆（archived/summary 不动）。
 * 应急出口：LLM 压缩连续失败导致活节点堆到几十条时，用户可以一键清空活池，
 * 让那些记忆回到"地上"各自独立参与召回。
 *
 * 不删记忆本身。summary / archived 保持不动（它们已经是这段事件的历史印记）。
 * 如果清完后盒里啥也没剩（summary 也没有），会把空盒删掉。
 *
 * @returns 被移出的 memoryId 列表
 */
export async function unbindAllLiveMemories(boxId: string, expectedLiveMemoryIds: string[]): Promise<string[]> {
    const box = await EventBoxDB.getById(boxId);
    if (!box) return [];
    const result = await EventBoxDB.detachAllLiveMemories(box.charId, boxId, expectedLiveMemoryIds);
    if (result.changed) {
        console.log(`🧹 [EventBox] ${boxId} 清空活池：移出 ${result.memoryIds.length} 条活节点；已保留逐条撤销历史`);
    }
    // Keep even an otherwise empty source box while its membership audit is available.
    return result.memoryIds;
}

/**
 * 复活一条 archived 记忆（重新参与召回）。
 * 不会自动重压缩，下次 4 条阈值时会再次触发。
 */
export async function reviveArchivedMemory(memoryId: string): Promise<void> {
    const node = await MemoryNodeDB.getById(memoryId);
    if (!node || !node.archived) return;
    node.archived = false;
    await MemoryNodeDB.save(node);
    if (node.eventBoxId) {
        const box = await EventBoxDB.getById(node.eventBoxId);
        if (box) {
            // 复活不会立即重做摘要；先把摘要原本覆盖的事件日期区间固化下来，避免日期范围悄悄缩窄。
            if (box.summaryNodeId && box.archivedMemoryIds.includes(memoryId)) {
                const sumNode = await MemoryNodeDB.getById(box.summaryNodeId);
                if (sumNode && sumNode.summaryDateRange === undefined) {
                    sumNode.summaryDateRange = await resolveBoxSummaryRangeFromDB(box, sumNode, MemoryNodeDB.getById);
                    await MemoryNodeDB.save(sumNode);
                }
            }
            box.archivedMemoryIds = box.archivedMemoryIds.filter(id => id !== memoryId);
            if (!box.liveMemoryIds.includes(memoryId)) {
                box.liveMemoryIds.push(memoryId);
            }
            box.updatedAt = Date.now();
            await EventBoxDB.save(box);
        }
    }
}
