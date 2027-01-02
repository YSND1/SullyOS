import type { StoryTheaterEntry } from '../types';

/**
 * Build a safe child-first deletion order for one Story Theater branch subtree
 * or an entire mainline family. The caller must finish this validation before
 * deleting any source messages, memories, vectors, or story rows.
 */
export function buildStoryTheaterDeletionOrder(
    selected: StoryTheaterEntry,
    entries: StoryTheaterEntry[],
): StoryTheaterEntry[] {
    const rootId = selected.branch?.rootId || selected.id;
    if (!selected.id || !rootId || (selected.branch && selected.id === rootId)) {
        throw new Error('剧情分支归属不完整，无法安全计算删除范围');
    }

    const seenIds = new Set<string>();
    for (const entry of entries) {
        if (!entry.id || seenIds.has(entry.id)) {
            throw new Error('剧情记录 ID 重复或缺失，已拒绝删除以避免误删');
        }
        seenIds.add(entry.id);
    }

    const selectedMatches = entries.filter(entry => entry.id === selected.id);
    if (selectedMatches.length !== 1) {
        throw new Error('目标剧情记录已不存在或 ID 不唯一，已拒绝删除');
    }
    const currentSelected = selectedMatches[0];
    if ((currentSelected.branch?.rootId || currentSelected.id) !== rootId
        || Boolean(currentSelected.branch) !== Boolean(selected.branch)
        || (currentSelected.branch?.parentId || '') !== (selected.branch?.parentId || '')) {
        throw new Error('目标剧情记录已变化，请刷新后重新确认删除范围');
    }

    const familyBranches = entries.filter(entry => entry.branch?.rootId === rootId);
    const familyById = new Map(familyBranches.map(entry => [entry.id, entry]));

    let targets: StoryTheaterEntry[];
    if (!selected.branch) {
        if (selected.id !== rootId) throw new Error('主线 ID 与故事家族 ID 不一致');
        targets = [selected, ...familyBranches.filter(entry => entry.id !== selected.id)];
    } else {
        const start = familyById.get(selected.id) || selected;
        if (start.branch?.rootId !== rootId) {
            throw new Error('目标分支不属于所声明的主线，已拒绝删除');
        }
        const reached = new Set<string>([start.id]);
        const descendants: StoryTheaterEntry[] = [];
        const childrenByParent = new Map<string, StoryTheaterEntry[]>();
        for (const child of familyBranches) {
            const parentId = child.branch?.parentId || child.branch?.rootId;
            if (!parentId) continue;
            const siblings = childrenByParent.get(parentId) || [];
            siblings.push(child);
            childrenByParent.set(parentId, siblings);
        }
        const queue = [start.id];
        for (let index = 0; index < queue.length; index += 1) {
            const parentId = queue[index];
            for (const child of childrenByParent.get(parentId) || []) {
                if (reached.has(child.id)) continue;
                reached.add(child.id);
                descendants.push(child);
                queue.push(child.id);
            }
        }
        targets = [start, ...descendants];
    }

    const targetIds = new Set(targets.map(entry => entry.id));
    if (targetIds.size !== targets.length) {
        throw new Error('删除范围内存在重复剧情 ID，已拒绝删除');
    }

    // Repeatedly remove leaves. This guarantees descendants are deleted before
    // parents; a cycle yields no leaf and fails closed before destructive work.
    const remaining = new Map(targets.map(entry => [entry.id, entry]));
    const order: StoryTheaterEntry[] = [];
    while (remaining.size > 0) {
        const leaves = [...remaining.values()].filter(candidate =>
            ![...remaining.values()].some(other =>
                other.id !== candidate.id
                && other.branch?.rootId === rootId
                && (other.branch?.parentId || other.branch?.rootId) === candidate.id,
            ),
        ).sort((a, b) => a.id.localeCompare(b.id));

        if (leaves.length === 0) {
            throw new Error('分支父子关系存在循环，已拒绝执行删除');
        }
        for (const leaf of leaves) {
            order.push(leaf);
            remaining.delete(leaf.id);
        }
    }

    return order;
}
