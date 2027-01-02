import type { EventBox, MemoryNode, MemoryOrganizerPromptRevision, StoryHolderSealedSummaryMetadata } from './types';
import type { StoryEpistemicRecallContext } from '../storyEpistemic';
import { buildHolderOnlyDerivedStoryEpistemicRecord } from './sourceDependency';
import { commitStoryHolderSealedSummary } from './storyHolderSealedSummaryStore';
import { prepareStoryHolderSealedSummary } from './storyHolderSealedSummary';

export type CreateStoryHolderSealedSummaryResult =
    | { ok: true; node: MemoryNode; supersededIds: string[] }
    | {
        ok: false;
        reason: 'invalid_box' | 'missing_member' | 'mixed_holder_or_scope'
            | 'invalid_plan' | 'empty_generation' | 'invalid_epistemic' | 'commit_rejected';
        detail?: string;
    };

/**
 * Complete, testable orchestration for one holder-private EventBox summary.
 * The supplied generator is called only after every selected member and its full
 * transitive lineage have passed holder, scope, source and authorization checks.
 * It receives only the verified member nodes; no global character context is read.
 */
export async function createStoryHolderSealedSummary(input: {
    charId: string;
    box: EventBox;
    nodes: MemoryNode[];
    recallContext: StoryEpistemicRecallContext;
    promptRevision: Omit<MemoryOrganizerPromptRevision, 'purpose'>;
    promptRevisionFingerprint: string;
    previousSummaryRevision?: number;
    generateSummary: (sources: readonly MemoryNode[]) => Promise<string>;
    now?: number;
}): Promise<CreateStoryHolderSealedSummaryResult> {
    const now = input.now ?? Date.now();
    const { box, nodes, recallContext } = input;
    if (!box || box.charId !== input.charId || !Array.isArray(nodes)
        || !Array.isArray(box.liveMemoryIds) || !Array.isArray(box.archivedMemoryIds)
        || !input.promptRevision || !input.promptRevisionFingerprint
        || typeof input.generateSummary !== 'function') {
        return { ok: false, reason: 'invalid_box' };
    }
    const memberIds = [...box.liveMemoryIds, ...box.archivedMemoryIds];
    if (!memberIds.length || new Set(memberIds).size !== memberIds.length) {
        return { ok: false, reason: 'invalid_box', detail: '事件盒为空或成员 ID 重复。' };
    }
    const byId = new Map(nodes.map(node => [node.id, node]));
    const sourceNodes = memberIds.map(id => byId.get(id));
    if (sourceNodes.some(node => !node)) {
        return { ok: false, reason: 'missing_member', detail: '事件盒有成员未载入；不会忽略缺失成员继续生成。' };
    }
    const sources = sourceNodes as MemoryNode[];
    const first = sources[0];
    const holderPersonId = first.epistemic?.holderPersonId;
    const scope = first.storyScope;
    if (!holderPersonId || !scope
        || sources.some(node => node.charId !== input.charId
            || node.epistemic?.holderPersonId !== holderPersonId
            || node.storyScope?.storyId !== scope.storyId
            || node.storyScope?.generationId !== scope.generationId
            || node.storyScope?.branchId !== scope.branchId)
        || (box.storyScope && (box.storyScope.storyId !== scope.storyId
            || box.storyScope.generationId !== scope.generationId
            || box.storyScope.branchId !== scope.branchId))) {
        return { ok: false, reason: 'mixed_holder_or_scope', detail: '事件盒成员跨持有人、世代或分支；必须先拆分或人工核验。' };
    }
    const previousSummaryRevision = input.previousSummaryRevision ?? nodes.reduce((max, node) => {
        const marker = node.storyHolderSealedSummary;
        return marker && marker.holderCharacterId === input.charId
            && marker.holderPersonId === holderPersonId
            && marker.eventBoxId === box.id
            && marker.scope.storyId === scope.storyId
            && marker.scope.generationId === scope.generationId
            && marker.scope.branchId === scope.branchId
            ? Math.max(max, marker.summaryRevision) : max;
    }, 0);
    const prepared = prepareStoryHolderSealedSummary({
        holderCharacterId: input.charId,
        holderPersonId,
        eventBox: box,
        scope,
        sourceNodes: sources,
        lineageNodes: nodes,
        recallContext,
        promptRevisionFingerprint: input.promptRevisionFingerprint,
        previousSummaryRevision,
        capturedAt: now,
    });
    if (!prepared.ok) {
        return { ok: false, reason: 'invalid_plan', detail: prepared.reason };
    }

    // The generator runs after validation and before commit. The exact source snapshot
    // is re-read in the same IndexedDB transaction as the final write.
    const generated = await input.generateSummary(sources);
    const content = typeof generated === 'string' ? generated.trim() : '';
    if (content.length < 8 || content.length > 20_000) {
        return { ok: false, reason: 'empty_generation', detail: '摘要为空或超过 20,000 字，未写入。' };
    }
    const epistemic = buildHolderOnlyDerivedStoryEpistemicRecord(
        sources,
        { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
        `ep-sealed-${box.id}-${prepared.plan.summaryRevision}-${now}`,
        now,
    );
    if (!epistemic) {
        return { ok: false, reason: 'invalid_epistemic', detail: '无法从原始成员构造完整的持有人授权血缘。' };
    }

    const sourceRefs = new Map<string, NonNullable<MemoryNode['sourceRefs']>[number]>();
    for (const source of sources) {
        for (const ref of source.sourceRefs || []) sourceRefs.set(JSON.stringify(ref), ref);
    }
    const metadata: StoryHolderSealedSummaryMetadata = {
        version: 1,
        holderCharacterId: input.charId,
        holderPersonId,
        eventBoxId: box.id,
        eventBoxSnapshot: prepared.plan.eventBoxSnapshot,
        scope: { ...scope },
        sourceMemoryIds: prepared.plan.sourceMemoryIds,
        lineageMemoryIds: prepared.plan.lineageMemoryIds,
        sourceSnapshot: prepared.plan.sourceSnapshot,
        sourceSnapshotFingerprint: prepared.plan.sourceSnapshotFingerprint,
        promptRevisionFingerprint: prepared.plan.promptRevisionFingerprint,
        summaryRevision: prepared.plan.summaryRevision,
        createdAt: now,
    };
    const nodeId = `sealed_${box.id}_${prepared.plan.summaryRevision}_${now}_${Math.random().toString(36).slice(2, 8)}`;
    const node: MemoryNode = {
        id: nodeId,
        charId: input.charId,
        content,
        room: sources[0].room,
        tags: [...new Set([...box.tags, ...sources.flatMap(source => source.tags || []), `EventBox:${box.name}`, 'sealed_summary'])],
        importance: Math.max(...sources.map(source => source.importance || 1)),
        mood: sources[0].mood || 'calm',
        embedded: false,
        createdAt: now,
        lastAccessedAt: now,
        accessCount: 0,
        sourceId: null,
        derivedFromMemoryIds: prepared.plan.sourceMemoryIds,
        sourceRefs: [...sourceRefs.values()],
        storyScope: { ...scope },
        epistemic,
        origin: 'digestion',
        eventBoxId: box.id,
        isBoxSummary: true,
        organizerPromptRevision: {
            ...input.promptRevision,
            purpose: 'event_compression',
            systemPromptFingerprint: input.promptRevisionFingerprint,
        },
        storyHolderSealedSummary: metadata,
    };
    const committed = await commitStoryHolderSealedSummary({
        plan: prepared.plan,
        node,
        recallContext,
    });
    if (!committed.committed) {
        return { ok: false, reason: 'commit_rejected', detail: committed.reason };
    }
    return { ok: true, node: committed.node, supersededIds: committed.supersededIds };
}
