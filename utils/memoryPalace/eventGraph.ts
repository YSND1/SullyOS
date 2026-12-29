import type { EventBox, LinkType, MemoryLink, MemoryNode } from './types';

export interface MemoryEventGraphNode {
    data: { id: string; boxId: string; label: string; displayLabel: string; searchText: string };
}
export interface MemoryEventGraphEdge {
    data: {
        id: string;
        source: string;
        target: string;
        sourceBoxId: string;
        targetBoxId: string;
        relationType: LinkType | 'predecessor';
        label: string;
        weight: number;
        linkIds: string[];
    };
    classes?: string;
}
export interface MemoryEventGraphElements {
    nodes: MemoryEventGraphNode[];
    edges: MemoryEventGraphEdge[];
}
export interface EventBoxSplitSuggestionGroup {
    id: string;
    label: string;
    memoryNodeIds: string[];
    kind: 'story_scope' | 'disconnected_links';
    confidence: 'structural' | 'review_only';
    reason: string;
    canSplit: boolean;
}

export interface EventBoxSplitSuggestionReport {
    groups: EventBoxSplitSuggestionGroup[];
    warnings: string[];
}

/**
 * Identify possible mixed EventBoxes without changing membership.
 * Scope conflicts are structural evidence; disconnected MemoryLink clusters are
 * weaker review hints and must never be auto-split.
 */
export function suggestEventBoxSplitGroups(
    box: EventBox,
    movableMembers: MemoryNode[],
    links: MemoryLink[],
): EventBoxSplitSuggestionReport {
    const warnings: string[] = [];
    const identityKey = (node: MemoryNode): string | undefined => {
        const scope = node.storyScope;
        const refs = (node.sourceRefs || []).filter(ref =>
            ref.kind === 'story_theater' && ref.storyId && ref.branchId,
        );
        if (scope) {
            const mismatch = refs.some(ref => ref.storyId !== scope.storyId
                || ref.branchId !== scope.branchId
                || (!!ref.generationId && ref.generationId !== scope.generationId));
            if (mismatch) return undefined;
            return JSON.stringify([scope.storyId, scope.generationId, scope.branchId]);
        }
        if (refs.length === 0) return 'unclassified';
        const stories = new Set(refs.map(ref => JSON.stringify([ref.storyId, ref.branchId])));
        const generations = new Set(refs.map(ref => ref.generationId).filter((id): id is string => Boolean(id)));
        if (stories.size !== 1 || generations.size > 1) return undefined;
        const [storyId, branchId] = JSON.parse([...stories][0]) as [string, string];
        return JSON.stringify([storyId, generations.values().next().value || '', branchId]);
    };

    const scopedGroups = new Map<string, MemoryNode[]>();
    const conflicts: MemoryNode[] = [];
    for (const node of movableMembers) {
        const key = identityKey(node);
        if (!key) {
            conflicts.push(node);
            continue;
        }
        const bucket = scopedGroups.get(key) || [];
        bucket.push(node);
        scopedGroups.set(key, bucket);
    }
    if (conflicts.length > 0) {
        warnings.push(`${conflicts.length} 条成员自身包含相互冲突的故事范围引用，不能作为一个组直接拆出；需要先核对它们各自的来源。`);
    }

    const boxScopeKey = box.storyScope
        ? JSON.stringify([box.storyScope.storyId, box.storyScope.generationId, box.storyScope.branchId])
        : undefined;
    const hasScopeMismatch = scopedGroups.size > 1
        || [...scopedGroups.keys()].some(key => boxScopeKey ? key !== boxScopeKey : key !== 'unclassified');

    const suggestions: EventBoxSplitSuggestionGroup[] = [];
    if (hasScopeMismatch) {
        for (const [key, nodes] of scopedGroups) {
            let label = '未分类范围';
            if (key !== 'unclassified') {
                const [storyId, generationId, branchId] = JSON.parse(key) as [string, string, string];
                label = generationId
                    ? `${storyId} / ${generationId} / ${branchId}`
                    : `${storyId} / 世代待核 / ${branchId}`;
            }
            suggestions.push({
                id: `scope:${key}`,
                label,
                memoryNodeIds: nodes.map(node => node.id),
                kind: 'story_scope',
                confidence: 'structural',
                reason: '成员的故事、世代或分支范围与同盒其他成员或事件盒范围不一致。',
                canSplit: true,
            });
        }
    }

    // Link-connected components are only a weak hint: no semantic similarity or
    // missing link is treated as proof that two scenes are separate events.
    if (!hasScopeMismatch && conflicts.length === 0 && movableMembers.length >= 4) {
        const ids = new Set(movableMembers.map(node => node.id));
        const parent = new Map<string, string>(movableMembers.map(node => [node.id, node.id]));
        const find = (id: string): string => {
            const current = parent.get(id);
            if (!current || current === id) return id;
            const root = find(current);
            parent.set(id, root);
            return root;
        };
        const unite = (left: string, right: string) => {
            if (!ids.has(left) || !ids.has(right)) return;
            const a = find(left), b = find(right);
            if (a !== b) parent.set(b, a);
        };
        for (const link of links) {
            if (link.strength >= 0.25) unite(link.sourceId, link.targetId);
        }
        const components = new Map<string, string[]>();
        for (const id of ids) {
            const root = find(id);
            const bucket = components.get(root) || [];
            bucket.push(id);
            components.set(root, bucket);
        }
        const clusters = [...components.values()].filter(group => group.length >= 2)
            .sort((a, b) => b.length - a.length);
        if (clusters.length >= 2) {
            for (const [index, idsInCluster] of clusters.entries()) {
                suggestions.push({
                    id: `links:${index}:${idsInCluster.join('|')}`,
                    label: `第 ${index + 1} 组关联簇（${idsInCluster.length} 条）`,
                    memoryNodeIds: idsInCluster,
                    kind: 'disconnected_links',
                    confidence: 'review_only',
                    reason: '这些成员在当前记忆关联图中只与本组相连；这只是待复核线索，不代表事实不同。',
                    canSplit: true,
                });
            }
        }
    }

    return { groups: suggestions, warnings };
}


/**
 * Keep a source EventBox visible while its member is being reviewed/moved.
 * A box can be temporarily empty after the last member is detached, but the
 * audit still points to a visible MemoryNode and must remain reachable for undo.
 */
export function selectVisibleMemoryEventBoxes(boxes: EventBox[], visibleMemoryNodeIds: string[]): EventBox[] {
    const visibleIds = new Set(visibleMemoryNodeIds);
    return boxes.filter(box => [
        ...box.liveMemoryIds,
        ...box.archivedMemoryIds,
        ...(box.summaryNodeId ? [box.summaryNodeId] : []),
        ...(box.membershipHistory || []).map(audit => audit.memoryNodeId),
    ].some(id => visibleIds.has(id)));
}

/** Project existing EventBoxes and typed MemoryLinks into an event-level graph. */
export function filterMemoryEventBoxesToVisibleNodes(
    boxes: EventBox[],
    visibleMemoryNodeIds: string[],
): EventBox[] {
    const visibleIds = new Set(visibleMemoryNodeIds);
    return selectVisibleMemoryEventBoxes(boxes, visibleMemoryNodeIds).map(box => ({
        ...box,
        liveMemoryIds: box.liveMemoryIds.filter(id => visibleIds.has(id)),
        archivedMemoryIds: box.archivedMemoryIds.filter(id => visibleIds.has(id)),
        summaryNodeId: box.summaryNodeId && visibleIds.has(box.summaryNodeId) ? box.summaryNodeId : null,
        ...(Array.isArray(box.summaryCoveredMemoryIds)
            ? { summaryCoveredMemoryIds: box.summaryCoveredMemoryIds.filter(id => visibleIds.has(id)) }
            : {}),
        ...(Array.isArray(box.membershipHistory)
            ? { membershipHistory: box.membershipHistory.filter(item => visibleIds.has(item.memoryNodeId)) }
            : {}),
    }));
}

export function buildMemoryEventGraphElements(
    boxes: EventBox[], memories: MemoryNode[], links: MemoryLink[],
): MemoryEventGraphElements {
    const boxIds = new Set(boxes.map(box => box.id));
    const memoryById = new Map(memories.map(node => [node.id, node]));
    const boxByMemoryId = new Map<string, string>();
    for (const box of boxes) {
        const ids = new Set([...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : [])]);
        for (const id of ids) if (!boxByMemoryId.has(id)) boxByMemoryId.set(id, box.id);
    }

    const nodes = boxes.map(box => {
        const memberIds = [...new Set([...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : [])])];
        const summary = box.summaryNodeId ? memoryById.get(box.summaryNodeId)?.content || '' : '';
        const memberText = memberIds.map(id => memoryById.get(id)?.content || '').join(' ');
        return { data: {
            id: `event-box:${box.id}`,
            boxId: box.id,
            label: box.name || '未命名事件盒',
            displayLabel: `${box.name || '未命名事件盒'}\n${memberIds.length} 条记忆 · ${box.tags.slice(0, 3).join('、')}`,
            searchText: [box.name, ...box.tags, summary, memberText].filter(Boolean).join(' ').toLocaleLowerCase(),
        } };
    });

    const edgeMap = new Map<string, MemoryEventGraphEdge>();
    const addEdge = (
        sourceBoxId: string, targetBoxId: string, relationType: LinkType | 'predecessor',
        weight: number, linkId?: string,
    ) => {
        if (sourceBoxId === targetBoxId || !boxIds.has(sourceBoxId) || !boxIds.has(targetBoxId)) return;
        const id = `event-edge:${sourceBoxId}:${targetBoxId}:${relationType}`;
        const existing = edgeMap.get(id);
        if (existing) {
            if (linkId) existing.data.linkIds.push(linkId);
            existing.data.weight = Math.max(existing.data.weight, weight);
            return;
        }
        edgeMap.set(id, { data: {
            id,
            source: `event-box:${sourceBoxId}`,
            target: `event-box:${targetBoxId}`,
            sourceBoxId,
            targetBoxId,
            relationType,
            label: relationType,
            weight: Math.max(0, Math.min(1, Number(weight) || 0)),
            linkIds: linkId ? [linkId] : [],
        }, classes: relationType });
    };

    for (const box of boxes) {
        if (box.predecessorBoxId) addEdge(box.predecessorBoxId, box.id, 'predecessor', 1);
    }
    for (const link of links) {
        const sourceBoxId = boxByMemoryId.get(link.sourceId);
        const targetBoxId = boxByMemoryId.get(link.targetId);
        if (sourceBoxId && targetBoxId) addEdge(sourceBoxId, targetBoxId, link.type, link.strength, link.id);
    }
    return { nodes, edges: [...edgeMap.values()] };
}
