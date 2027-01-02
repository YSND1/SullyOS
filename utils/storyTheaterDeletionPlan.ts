import type { StoryTheaterEntry } from '../types';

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
    const childrenByParent = new Map<string, StoryTheaterEntry[]>();
    for (const child of familyBranches) {
        const parentId = child.branch?.parentId || child.branch?.rootId;
        if (!parentId) continue;
        const children = childrenByParent.get(parentId) || [];
        children.push(child);
        childrenByParent.set(parentId, children);
    }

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
        const queue = [start.id];
        for (let index = 0; index < queue.length; index += 1) {
            for (const child of childrenByParent.get(queue[index]) || []) {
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

    // Kahn-style reverse traversal emits leaves first and releases each parent
    // only after every selected child has been emitted.
    const targetById = new Map(targets.map(entry => [entry.id, entry]));
    const remainingChildren = new Map<string, number>();
    const parentByChild = new Map<string, string>();
    for (const entry of targets) remainingChildren.set(entry.id, 0);
    for (const entry of targets) {
        if (!entry.branch) continue;
        const parentId = entry.branch.parentId || entry.branch.rootId;
        if (!parentId || !targetIds.has(parentId)) continue;
        remainingChildren.set(parentId, (remainingChildren.get(parentId) || 0) + 1);
        parentByChild.set(entry.id, parentId);
    }

    const queue = targets
        .filter(entry => remainingChildren.get(entry.id) === 0)
        .map(entry => entry.id)
        .sort((a, b) => a.localeCompare(b));
    const order: StoryTheaterEntry[] = [];
    for (let index = 0; index < queue.length; index += 1) {
        const id = queue[index];
        const entry = targetById.get(id);
        if (!entry) continue;
        order.push(entry);
        const parentId = parentByChild.get(id);
        if (!parentId) continue;
        const nextCount = (remainingChildren.get(parentId) || 0) - 1;
        remainingChildren.set(parentId, nextCount);
        if (nextCount === 0) queue.push(parentId);
    }

    if (order.length !== targets.length) {
        throw new Error('分支父子关系存在循环，已拒绝执行删除');
    }
    return order;
}
