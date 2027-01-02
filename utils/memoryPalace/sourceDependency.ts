import { hasCompleteStoryEpistemicSourceAuthorization, type StoryEpistemicRecord } from '../storyEpistemic';
import type { MemoryNode, MemorySourceRef } from './types';

/**
 * IndexedDB multiEntry lookup key for a source floor.
 *
 * Revision is intentionally excluded: when a floor is edited or rerolled,
 * invalidation must find memories derived from every prior revision.
 */
export function memorySourceDependencyKey(
    ref: Pick<MemorySourceRef, 'kind' | 'storyId' | 'generationId' | 'branchId' | 'messageId'>,
): string | null {
    if (!ref || typeof ref !== 'object' || ref.kind !== 'story_theater'
        || typeof ref.storyId !== 'string' || !ref.storyId
        || typeof ref.branchId !== 'string' || !ref.branchId
        || !Number.isSafeInteger(ref.messageId) || ref.messageId <= 0) return null;
    return JSON.stringify([ref.kind, ref.storyId, ref.generationId || '', ref.branchId, ref.messageId]);
}

/**
 * Older provenance rows may predate generationId. When a caller knows the
 * generation, also query the legacy empty-generation key; this is deliberately
 * conservative because an old row cannot prove which generation it belonged to.
 */
export function memorySourceDependencyWildcardKey(
    ref: Pick<MemorySourceRef, 'kind' | 'storyId' | 'branchId' | 'messageId'>,
): string | null {
    if (!ref || typeof ref !== 'object' || ref.kind !== 'story_theater'
        || typeof ref.storyId !== 'string' || !ref.storyId
        || typeof ref.branchId !== 'string' || !ref.branchId
        || !Number.isSafeInteger(ref.messageId) || ref.messageId <= 0) return null;
    return JSON.stringify([ref.kind, ref.storyId, '*', ref.branchId, ref.messageId]);
}

export function memorySourceDependencyLookupKeys(
    ref: Pick<MemorySourceRef, 'kind' | 'storyId' | 'generationId' | 'branchId' | 'messageId'>,
): string[] {
    const exact = memorySourceDependencyKey(ref);
    if (!exact) return [];
    if (!ref.generationId) {
        return [memorySourceDependencyWildcardKey(ref)!, exact];
    }
    return [
        exact,
        JSON.stringify([ref.kind, ref.storyId, '', ref.branchId, ref.messageId]),
    ];
}

/** Canonicalize the derived index field on every MemoryNode write path. */
export function withMemorySourceDependencyKeys<T extends Pick<MemoryNode, 'sourceRefs'>>(
    node: T,
): T & { sourceDependencyKeys: string[] } {
    const keys = [...new Set((Array.isArray(node.sourceRefs) ? node.sourceRefs : [])
        .filter((ref): ref is MemorySourceRef => Boolean(ref && typeof ref === 'object'))
        .flatMap(ref => [
            memorySourceDependencyKey(ref),
            memorySourceDependencyWildcardKey(ref),
        ])
        .filter((key): key is string => Boolean(key)))].sort();
    return { ...node, sourceDependencyKeys: keys };
}

export interface MemoryStorySourceScope {
    storyId: string;
    branchId: string;
    generationId?: string;
}

/**
 * Require exact correspondence between every Story Theater source pointer and
 * the story_message authorization records carried by the same memory node.
 * Scope/revision checks alone do not prove that the Epistemic allow-list covers
 * every source ref that contributed to the node's content.
 */
export function hasCompleteStoryEpistemicSourceLineage(
    node: Pick<MemoryNode, 'storyScope' | 'sourceRefs' | 'epistemic'>,
): boolean {
    const { storyScope, sourceRefs, epistemic } = node;
    if (!storyScope || !epistemic || !Array.isArray(sourceRefs) || sourceRefs.length === 0
        || epistemic.scope?.storyId !== storyScope.storyId
        || epistemic.scope?.generationId !== storyScope.generationId
        || epistemic.scope?.branchId !== storyScope.branchId
        || !hasCompleteStoryEpistemicSourceAuthorization(epistemic)) return false;

    const refKeys = new Set<string>();
    for (const ref of sourceRefs) {
        const originBranchId = ref?.originBranchId || ref?.branchId;
        const originMessageId = ref?.originMessageId || ref?.messageId;
        if (!ref || ref.kind !== 'story_theater'
            || ref.storyId !== storyScope.storyId
            || ref.generationId !== storyScope.generationId
            || ref.branchId !== storyScope.branchId
            || ref.originConfidence !== 'stable'
            || !originBranchId
            || typeof originMessageId !== 'number' || !Number.isSafeInteger(originMessageId) || originMessageId <= 0
            || typeof ref.sourceRevision !== 'number' || !Number.isSafeInteger(ref.sourceRevision) || ref.sourceRevision <= 0
            || typeof ref.sourceFloor !== 'number' || !Number.isSafeInteger(ref.sourceFloor) || ref.sourceFloor <= 0
            || ref.sourceFloorBasis !== 'branch_ordinal_v1') return false;
        refKeys.add(JSON.stringify([
            originBranchId, originMessageId, ref.sourceRevision, ref.sourceFloor, ref.sourceFloorBasis,
        ]));
    }

    const sources = [epistemic.source, ...(epistemic.sources || [])]
        .filter(source => source.kind === 'story_message');
    if (sources.length === 0) return false;
    const sourceKeys = new Set<string>();
    for (const source of sources) {
        const match = /^story-theater:(.*):([0-9]+):r([0-9]+)$/.exec(source.sourceId || '');
        if (!match || source.sourceBranchId !== match[1]
            || typeof source.sourceFloor !== 'number' || !Number.isSafeInteger(source.sourceFloor) || source.sourceFloor <= 0
            || source.sourceFloorBasis !== 'branch_ordinal_v1') return false;
        sourceKeys.add(JSON.stringify([
            match[1], Number(match[2]), Number(match[3]), source.sourceFloor, source.sourceFloorBasis,
        ]));
    }
    return refKeys.size === sourceKeys.size && [...refKeys].every(key => sourceKeys.has(key));
}

/**
 * Build a holder-only Epistemic projection for a multi-source derived memory.
 * Every input node must carry complete, compatible source authorization; one
 * missing or foreign source rejects the whole projection rather than creating
 * a partial allow-list. The derived record stays ai_inferred until reviewed.
 */
export function buildHolderOnlyDerivedStoryEpistemicRecord(
    sourceNodes: readonly MemoryNode[],
    targetScope: MemoryStorySourceScope,
    id: string,
    now: number,
): StoryEpistemicRecord | undefined {
    if (!sourceNodes.length || !id || !Number.isFinite(now) || now < 0
        || !targetScope || !targetScope.storyId || !targetScope.generationId || !targetScope.branchId) return undefined;
    const records = sourceNodes.map(node => node.epistemic);
    if (records.some((record): record is undefined => !record)) return undefined;
    const holderPersonId = records[0]!.holderPersonId;
    if (!holderPersonId) return undefined;

    const evidence = new Map<string, StoryEpistemicRecord['source']>();
    for (const record of records as StoryEpistemicRecord[]) {
        if (record.holderPersonId !== holderPersonId
            || record.scope?.storyId !== targetScope.storyId
            || record.scope?.generationId !== targetScope.generationId
            || !record.scope?.branchId
            || record.status !== 'active'
            || record.reviewStatus === 'pending_review'
            || record.reviewStatus === 'rejected'
            || !['public_story', 'recipients', 'holder_only'].includes(record.audience)
            || !hasCompleteStoryEpistemicSourceAuthorization(record)) return undefined;
        for (const source of [record.source, ...(record.sources || [])]) {
            const key = JSON.stringify([
                source.sourceId, source.generationRevisionId || '', source.sourceBranchId,
                source.sourceFloor ?? null, source.sourceFloorBasis || '', source.authorization,
            ]);
            if (!evidence.has(key)) evidence.set(key, source);
        }
    }
    const sources = [...evidence.values()];
    if (!sources.length) return undefined;
    const derived: StoryEpistemicRecord = {
        id,
        kind: 'narrative_memory',
        holderPersonId,
        scope: {
            storyId: targetScope.storyId,
            generationId: targetScope.generationId,
            branchId: targetScope.branchId,
        },
        acquisition: 'inferred',
        audience: 'holder_only',
        recipientPersonIds: [],
        source: sources[0],
        ...(sources.length > 1 ? { sources: sources.slice(1) } : {}),
        reviewStatus: 'ai_inferred',
        status: 'active',
        createdAt: now,
        updatedAt: now,
    };
    return hasCompleteStoryEpistemicSourceAuthorization(derived) ? derived : undefined;
}

/** Copy a parent's Story provenance to a newly derived MemoryNode without crossing scopes. */
type MemoryLineageShape = Pick<MemoryNode, 'sourceRefs' | 'storyScope'>
    & Partial<Pick<MemoryNode, 'id' | 'createdAt' | 'epistemic' | 'derivedFromMemoryIds'>>;

/**
 * Copy Story provenance without crossing scopes. Derived cognition is always
 * narrowed to the holder: an interpretation of a public fact is not itself public.
 */
export function inheritMemorySourceLineage<T extends MemoryLineageShape>(
    child: T,
    parent: MemoryLineageShape,
): T | null {
    const parentScopes = getMemoryNodeStoryScopes(parent);
    const childScopes = getMemoryNodeStoryScopes(child);
    const sameExactScope = (left: MemoryStorySourceScope, right: MemoryStorySourceScope) =>
        left.storyId === right.storyId
        && left.generationId === right.generationId
        && left.branchId === right.branchId;

    // A derived MemoryNode has one storyScope. It cannot safely inherit a parent
    // whose source refs span multiple generations/branches, nor may an unknown
    // legacy generation be silently narrowed to a confirmed generation.
    if (parentScopes.length > 1) return null;
    if (parentScopes.length && childScopes.length
        && !parentScopes.every(parentScope => childScopes.some(childScope => sameExactScope(parentScope, childScope)))) return null;

    // A child that already carries an independent authorization cannot be
    // merged with another parent by copying one side's permissions.
    if (child.epistemic || (child.sourceRefs?.length ?? 0) > 0) return null;

    const refs = new Map<string, MemorySourceRef>();
    for (const ref of [...(parent.sourceRefs || []), ...(child.sourceRefs || [])]) {
        if (!ref || typeof ref !== 'object') continue;
        // Keep the lineage key aligned with memorySourceDependencyKey: generation is
        // part of source identity. The same theater/branch/message tuple can exist in
        // different generations and must never collapse into one authorization chain.
        const key = JSON.stringify([
            ref.kind, ref.storyId, ref.generationId || '', ref.branchId, ref.messageId, ref.sourceRevision ?? null,
        ]);
        refs.set(key, ref);
    }
    const storyScope = child.storyScope || parent.storyScope;
    const parentEpistemic = parent.epistemic;
    const canInheritEpistemic = !!parentEpistemic
        && parentEpistemic.status === 'active'
        && parentEpistemic.reviewStatus !== 'pending_review'
        && parentEpistemic.reviewStatus !== 'rejected'
        && ['public_story', 'recipients', 'holder_only'].includes(parentEpistemic.audience)
        && hasCompleteStoryEpistemicSourceAuthorization(parentEpistemic);
    const inheritedEpistemic = canInheritEpistemic && parentEpistemic ? {
        ...parentEpistemic,
        id: child.id ? `derived:${child.id}` : `derived:${parentEpistemic.id}:${child.createdAt ?? Date.now()}`,
        kind: 'belief' as const,
        acquisition: 'inferred' as const,
        audience: 'holder_only' as const,
        recipientPersonIds: [],
        tellerPersonId: undefined,
        reviewStatus: 'ai_inferred' as const,
        status: 'active' as const,
        createdAt: Number.isFinite(child.createdAt) ? child.createdAt as number : parentEpistemic.createdAt,
        updatedAt: Number.isFinite(child.createdAt) ? child.createdAt as number : parentEpistemic.updatedAt,
        sources: parentEpistemic.sources ? [...parentEpistemic.sources] : undefined,
    } : undefined;
    const derivedFromMemoryIds = [...new Set([
        ...(child.derivedFromMemoryIds || []),
        ...(parent.id ? [parent.id] : []),
        ...(parent.derivedFromMemoryIds || []),
    ])];
    return {
        ...child,
        ...(storyScope ? { storyScope } : {}),
        ...(refs.size ? { sourceRefs: [...refs.values()] } : {}),
        ...(derivedFromMemoryIds.length ? { derivedFromMemoryIds } : {}),
        ...(inheritedEpistemic ? { epistemic: inheritedEpistemic } : {}),
    };
}

/** Read explicit Story/Generation/Branch provenance from a node and its source refs. */
export function getMemoryNodeStoryScopes(
    node: Pick<MemoryNode, 'storyScope' | 'sourceRefs'> | null | undefined,
): MemoryStorySourceScope[] {
    if (!node) return [];
    const scopes = new Map<string, MemoryStorySourceScope>();
    const add = (scope: MemoryStorySourceScope) => {
        if (!scope.storyId || !scope.branchId) return;
        const key = JSON.stringify([scope.storyId, scope.branchId, scope.generationId || '']);
        scopes.set(key, scope);
    };
    if (node.storyScope) {
        add({
            storyId: node.storyScope.storyId,
            branchId: node.storyScope.branchId,
            generationId: node.storyScope.generationId,
        });
    }
    for (const ref of Array.isArray(node.sourceRefs) ? node.sourceRefs : []) {
        if (!ref || ref.kind !== 'story_theater') continue;
        add({ storyId: ref.storyId, branchId: ref.branchId, generationId: ref.generationId });
    }
    return [...scopes.values()];
}

/**
 * Keep sourceId traversal inside the same story/generation/branch lineage.
 * Legacy descendants without explicit scope remain traversable; a node with
 * an explicit sibling scope is never swept into another branch's invalidation.
 */
export function intersectMemoryNodeStoryScopes(
    node: Pick<MemoryNode, 'storyScope' | 'sourceRefs'>,
    inheritedScopes: readonly MemoryStorySourceScope[],
): MemoryStorySourceScope[] | null {
    const nodeScopes = getMemoryNodeStoryScopes(node);
    if (!inheritedScopes.length) return nodeScopes;
    // Legacy descendants without explicit scope inherit the lineage boundary.
    if (!nodeScopes.length) return [...inheritedScopes];
    const matching = nodeScopes.filter(nodeScope => inheritedScopes.some(scope =>
        nodeScope.storyId === scope.storyId
        && nodeScope.branchId === scope.branchId
        && (!nodeScope.generationId || !scope.generationId || nodeScope.generationId === scope.generationId),
    ));
    return matching.length ? matching : null;
}

export function memoryNodeMatchesStoryScopes(
    node: Pick<MemoryNode, 'storyScope' | 'sourceRefs'>,
    scopes: readonly MemoryStorySourceScope[],
): boolean {
    return intersectMemoryNodeStoryScopes(node, scopes) !== null;
}
