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

/** Clone visible EventBoxes so graph counts, members, and undo history respect Organizer filters. */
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
