import type { StoryTheaterEntry } from '../../types';
import type { EventBox, MemoryNode, MemorySourceRef, MemoryStoryScope } from './types';
import { runMemoryTransaction, txRequest } from './db';

export interface StoryGenerationOption {
    storyId: string;
    generationId: string;
    label: string;
    aliases: string[];
    ordinal?: number;
}

const CHINESE_ORDINALS: Record<string, number> = {
    一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
    十一: 11, 十二: 12, 十三: 13, 十四: 14, 十五: 15, 十六: 16, 十七: 17, 十八: 18, 十九: 19, 二十: 20,
};

/** Normalize only typography and spacing; never guess that different words mean the same life. */
export function normalizeGenerationAlias(value: string): string {
    return value.normalize('NFKC').trim().toLocaleLowerCase()
        .replace(/[\s\u3000·•._—–-]+/g, '')
        .replace(/[，,。！？!?：:；;（）()【】\[\]{}「」『』]/g, '');
}

function readExplicitOrdinal(label: string): number | undefined {
    const match = label.normalize('NFKC').match(/第\s*(二十|十九|十八|十七|十六|十五|十四|十三|十二|十一|十|九|八|七|六|五|四|三|二|一|\d+)\s*(?:世|代)/);
    if (!match) return undefined;
    return /^\d+$/.test(match[1]) ? Number(match[1]) : CHINESE_ORDINALS[match[1]];
}

/**
 * Build a canonical picker from already user-confirmed StoryTheater identities.
 * Different labels attached to the same stable ID become aliases; labels shared by
 * different IDs remain ambiguous and are never merged automatically.
 */
export function buildStoryGenerationOptions(
    entries: StoryTheaterEntry[],
    storyId: string,
): StoryGenerationOption[] {
    const grouped = new Map<string, StoryTheaterEntry[]>();
    for (const entry of entries) {
        const identity = entry.memoryIdentity;
        if (!identity || identity.confirmedBy !== 'user' || identity.storyId !== storyId
            || !identity.generationId.trim() || !identity.generationLabel.trim()) continue;
        const rows = grouped.get(identity.generationId) || [];
        rows.push(entry);
        grouped.set(identity.generationId, rows);
    }

    const options: StoryGenerationOption[] = [];
    for (const [generationId, rows] of grouped) {
        // Prefer the continuity root's label; otherwise use the earliest saved canonical label.
        const ordered = [...rows].sort((a, b) =>
            Number((a.branch?.rootId || a.id) !== storyId) - Number((b.branch?.rootId || b.id) !== storyId)
            || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
        const labels = [...new Set(ordered.map(row => row.memoryIdentity!.generationLabel.trim()).filter(Boolean))];
        const label = labels[0];
        options.push({
            storyId,
            generationId,
            label,
            aliases: labels.slice(1),
            ...(readExplicitOrdinal(label) !== undefined ? { ordinal: readExplicitOrdinal(label) } : {}),
        });
    }

    return options.sort((a, b) => {
        if (a.ordinal !== undefined && b.ordinal !== undefined) return a.ordinal - b.ordinal;
        if (a.ordinal !== undefined) return -1;
        if (b.ordinal !== undefined) return 1;
        return a.label.localeCompare(b.label);
    });
}

/** Resolve only a unique exact canonical label, alias or ID; ambiguous names are not guesses. */
export function resolveGenerationAlias(
    value: string,
    options: StoryGenerationOption[],
    storyId: string,
): StoryGenerationOption | undefined {
    const key = normalizeGenerationAlias(value);
    if (!key) return undefined;
    const matches = options.filter(option => option.storyId === storyId
        && [option.generationId, option.label, ...option.aliases]
            .some(candidate => normalizeGenerationAlias(candidate) === key));
    return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Source-only migration for old MemoryNodes. This is intentionally not an LLM guess:
 * every source must point to one exact branch whose saved identity was explicitly
 * confirmed by the user. Mixed branches, legacy origin markers, conflicting IDs,
 * or missing identities remain unclassified for review.
 */
export function resolveGenerationFromVerifiedSourceRefs(
    sourceRefs: MemorySourceRef[] | undefined,
    entries: StoryTheaterEntry[],
): MemoryStoryScope | undefined {
    if (!sourceRefs?.length) return undefined;
    const first = sourceRefs[0];
    if (first.kind !== 'story_theater' || first.originConfidence !== 'stable'
        || !first.storyId.trim() || !first.branchId.trim()
        || !Number.isSafeInteger(first.messageId) || first.messageId <= 0
        || !Number.isSafeInteger(first.originMessageId) || first.originMessageId <= 0) return undefined;

    const branchId = first.branchId;
    const storyId = first.storyId;
    const sourceGenerationIds = new Set<string>();
    for (const source of sourceRefs) {
        if (source.kind !== 'story_theater' || source.originConfidence !== 'stable'
            || source.storyId !== storyId || source.branchId !== branchId
            || !Number.isSafeInteger(source.messageId) || source.messageId <= 0
            || !Number.isSafeInteger(source.originMessageId) || source.originMessageId <= 0) return undefined;
        if (source.generationId?.trim()) sourceGenerationIds.add(source.generationId.trim());
    }
    if (sourceGenerationIds.size > 1) return undefined;

    const branchEntry = entries.find(entry => entry.id === branchId);
    const identity = branchEntry?.memoryIdentity;
    if (!identity || identity.confirmedBy !== 'user' || identity.storyId !== storyId
        || !identity.generationId.trim() || !identity.generationLabel.trim()) return undefined;

    const sourceGenerationId = [...sourceGenerationIds][0];
    if (sourceGenerationId && sourceGenerationId !== identity.generationId) return undefined;

    return {
        storyId: identity.storyId,
        ...(identity.storyLabel?.trim() ? { storyLabel: identity.storyLabel.trim() } : { storyLabel: branchEntry.title }),
        generationId: identity.generationId,
        generationLabel: identity.generationLabel,
        branchId,
        confidence: 'source_verified',
    };
}

/**
 * Resolve an EventBox scope only when every member (live, archived, summary and
 * known summary-covered) exists and already carries the exact same Story /
 * Generation / Branch identity. No member label or date is used as evidence.
 */
export function resolveEventBoxStoryScope(
    box: Pick<EventBox, 'liveMemoryIds' | 'archivedMemoryIds' | 'summaryNodeId' | 'summaryCoveredMemoryIds'>,
    nodesById: Map<string, MemoryNode>,
): MemoryStoryScope | undefined {
    const memberIds = [...new Set([
        ...box.liveMemoryIds,
        ...box.archivedMemoryIds,
        ...(box.summaryNodeId ? [box.summaryNodeId] : []),
        ...(box.summaryCoveredMemoryIds || []),
    ])];
    if (!memberIds.length) return undefined;
    const members = memberIds.map(id => nodesById.get(id));
    if (members.some((node): node is undefined => !node)) return undefined;
    const scopes = members.map(node => node!.storyScope);
    const first = scopes[0];
    if (!first || scopes.some(scope => !scope
        || scope.storyId !== first.storyId
        || scope.generationId !== first.generationId
        || scope.branchId !== first.branchId)) return undefined;

    return {
        ...first,
        confidence: scopes.every(scope => scope?.confidence === 'user_confirmed')
            ? 'user_confirmed' : 'source_verified',
    };
}

/**
 * One short IndexedDB transaction fills missing generation scopes only when the
 * source branch and its user-confirmed identity still agree. Existing/user-edited
 * scopes are never replaced. Returns the number of changed nodes.
 */
export async function autoResolveStoredMemoryGenerations(charId: string): Promise<number> {
    let updatedCount = 0;
    await runMemoryTransaction(['memory_nodes', 'story_theaters', 'event_boxes'], async tx => {
        const nodes = tx.objectStore('memory_nodes');
        const stories = tx.objectStore('story_theaters');
        const boxes = tx.objectStore('event_boxes');
        const [memoryRows, storyRows, boxRows] = await Promise.all([
            txRequest<MemoryNode[]>(nodes.index('charId').getAll(charId)),
            txRequest<StoryTheaterEntry[]>(stories.getAll()),
            txRequest<EventBox[]>(boxes.index('charId').getAll(charId)),
        ]);
        const nodesById = new Map(memoryRows.map(node => [node.id, node]));

        for (const node of memoryRows) {
            if (node.storyScope || !node.sourceRefs?.length) continue;
            const scope = resolveGenerationFromVerifiedSourceRefs(node.sourceRefs, storyRows);
            if (!scope) continue;
            const updated = { ...node, storyScope: scope };
            nodes.put(updated);
            nodesById.set(node.id, updated);
            updatedCount += 1;
        }

        // A box inherits scope only after every member is independently classified
        // and all members agree on the exact same story, generation and branch.
        for (const box of boxRows) {
            if (box.storyScope) continue;
            const scope = resolveEventBoxStoryScope(box, nodesById);
            if (!scope) continue;
            boxes.put({ ...box, storyScope: scope, updatedAt: Date.now() });
            updatedCount += 1;
        }
    });
    return updatedCount;
}
