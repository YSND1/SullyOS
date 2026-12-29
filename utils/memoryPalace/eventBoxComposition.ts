import type {
    EventBox,
    EventBoxCompositionCluster,
    MemoryNode,
} from './types';

const canonicalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>)
            .filter(([, item]) => item !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, item]) => [key, canonicalize(item)]));
    }
    return value;
};

const stableStringify = (value: unknown): string => JSON.stringify(canonicalize(value));

export interface EventBoxCompositionSnapshot {
    memberIds: string[];
    eventBoxSnapshot: string;
    sourceSnapshot: string;
}

export function buildEventBoxCompositionSnapshot(
    box: EventBox,
    allNodes: readonly MemoryNode[],
): EventBoxCompositionSnapshot | null {
    if (!box?.id || !box.charId || !box.name?.trim() || !Array.isArray(box.tags)
        || !Array.isArray(box.liveMemoryIds) || !Array.isArray(box.archivedMemoryIds)) return null;
    const memberIds = [...box.liveMemoryIds, ...box.archivedMemoryIds];
    if (memberIds.length === 0 || new Set(memberIds).size !== memberIds.length
        || memberIds.some(id => typeof id !== 'string' || !id.trim())) return null;
    const byId = new Map<string, MemoryNode>();
    for (const node of allNodes) {
        if (byId.has(node.id)) return null;
        byId.set(node.id, node);
    }
    const members = memberIds.map(id => byId.get(id));
    if (members.some((node): node is undefined => !node)) return null;
    const rows = members as MemoryNode[];
    const liveIds = new Set(box.liveMemoryIds);
    if (rows.some(node => node.charId !== box.charId || node.eventBoxId !== box.id
        || node.supersededAt || node.isBoxSummary || Boolean(node.archived) === liveIds.has(node.id))) return null;

    const eventBoxSnapshot = stableStringify({
        id: box.id,
        charId: box.charId,
        name: box.name,
        tags: box.tags,
        storyScope: box.storyScope ?? null,
        liveMemoryIds: box.liveMemoryIds,
        archivedMemoryIds: box.archivedMemoryIds,
    });
    const sourceSnapshot = stableStringify(rows.map(node => ({
        id: node.id,
        charId: node.charId,
        content: node.content,
        room: node.room,
        tags: node.tags,
        entities: node.entities ?? [],
        importance: node.importance,
        mood: node.mood,
        storyScope: node.storyScope ?? null,
        sourceRefs: node.sourceRefs ?? [],
        sourceId: node.sourceId ?? null,
        eventBoxId: node.eventBoxId ?? null,
        derivedFromMemoryIds: node.derivedFromMemoryIds ?? [],
        revisionHistory: node.revisionHistory ?? [],
        sourceReviewHistory: node.sourceReviewHistory ?? [],
        epistemic: node.epistemic ?? null,
        supersededAt: node.supersededAt ?? null,
    })));
    return { memberIds: [...memberIds], eventBoxSnapshot, sourceSnapshot };
}

export function isEventBoxCompositionAuditCurrent(
    box: EventBox,
    allNodes: readonly MemoryNode[],
): boolean {
    const audit = box.compositionAudit;
    if (!audit || !Array.isArray(audit.memberIds) || !Array.isArray(audit.clusters)
        || typeof audit.eventBoxSnapshot !== 'string' || typeof audit.sourceSnapshot !== 'string') return false;
    const current = buildEventBoxCompositionSnapshot(box, allNodes);
    return Boolean(current
        && audit.eventBoxSnapshot === current.eventBoxSnapshot
        && audit.sourceSnapshot === current.sourceSnapshot
        && stableStringify([...audit.memberIds].sort()) === stableStringify([...current.memberIds].sort()));
}

export function validateEventBoxCompositionClusters(
    status: EventBoxCompositionAudit['status'],
    confidence: number,
    clusters: readonly EventBoxCompositionCluster[],
    memberIds: readonly string[],
): EventBoxCompositionCluster[] | null {
    if (!['coherent', 'mixed', 'uncertain'].includes(status)
        || !Number.isFinite(confidence) || confidence < 0 || confidence > 1
        || !Array.isArray(clusters) || clusters.length === 0
        || clusters.length > memberIds.length
        || (status === 'coherent' && clusters.length !== 1)
        || (status === 'mixed' && clusters.length < 2)) return null;
    const allowed = new Set(memberIds);
    const seen = new Set<string>();
    const normalized: EventBoxCompositionCluster[] = [];
    const clusterIds = new Set<string>();
    for (let index = 0; index < clusters.length; index++) {
        const cluster = clusters[index];
        if (!cluster || typeof cluster.label !== 'string' || !cluster.label.trim()
            || typeof cluster.rationale !== 'string' || !cluster.rationale.trim()
            || !Array.isArray(cluster.memberIds) || cluster.memberIds.length === 0) return null;
        const clusterId = typeof cluster.id === 'string' && cluster.id.trim() ? cluster.id.trim() : `cluster-${index + 1}`;
        if (clusterIds.has(clusterId)) return null;
        clusterIds.add(clusterId);
        const ids = [...new Set(cluster.memberIds)];
        if (ids.length !== cluster.memberIds.length
            || ids.some(id => !allowed.has(id) || seen.has(id))) return null;
        ids.forEach(id => seen.add(id));
        normalized.push({
            id: clusterId,
            label: cluster.label.trim().slice(0, 80),
            rationale: cluster.rationale.trim().slice(0, 400),
            memberIds: ids,
        });
    }
    if (seen.size !== allowed.size || [...allowed].some(id => !seen.has(id))) return null;
    return normalized;
}

const scopeKey = (scope: MemoryNode['storyScope'] | undefined): string => scope
    ? `${scope.storyId}|${scope.generationId}|${scope.branchId}`
    : 'unscoped';

function nodeHardScopeKey(node: MemoryNode): { key: string; multiScope: boolean } {
    if (node.storyScope) return { key: scopeKey(node.storyScope), multiScope: false };
    const refs = new Set((node.sourceRefs || []).map(source =>
        `${source.storyId}|${source.generationId || 'unclassified'}|${source.branchId}`));
    if (refs.size > 1) return { key: `multi-scope:${node.id}`, multiScope: true };
    return { key: refs.size === 1 ? [...refs][0] : 'unscoped', multiScope: false };
}

export function deriveHardScopeClusters(
    box: EventBox,
    memberNodes: readonly MemoryNode[],
): { clusters: EventBoxCompositionCluster[]; hasMultiScopeNode: boolean } | null {
    if (memberNodes.length === 0) return null;
    const groups = new Map<string, MemoryNode[]>();
    let hasMultiScopeNode = false;
    const boxScopeKey = box.storyScope ? scopeKey(box.storyScope) : undefined;
    for (const node of memberNodes) {
        const resolved = nodeHardScopeKey(node);
        hasMultiScopeNode ||= resolved.multiScope || Boolean(boxScopeKey && resolved.key !== boxScopeKey);
        const bucket = groups.get(resolved.key) || [];
        bucket.push(node);
        groups.set(resolved.key, bucket);
    }
    if (groups.size <= 1 && !hasMultiScopeNode) return null;
    const clusters = [...groups.entries()].map(([key, nodes], index) => ({
        id: `scope-${index + 1}`,
        label: key === 'unscoped' ? '未标注剧情范围'
            : key.startsWith('multi-scope:') ? '单条记忆含多个剧情范围'
                : key.replace(/\|/g, ' / '),
        memberIds: nodes.map(node => node.id),
        rationale: '由明确的 storyScope / sourceRefs 范围边界分组；不是根据现实时间或数组顺序推断。',
    }));
    return { clusters, hasMultiScopeNode };
}

const normalize = (value: string): string => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');

function tokenSet(values: readonly string[]): Set<string> {
    const result = new Set<string>();
    for (const value of values) {
        const normalized = normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
        if (!normalized) continue;
        for (const token of normalized.split(' ').filter(part => part.length > 1)) result.add(token);
        for (const run of normalized.replace(/\s/g, '').match(/[\u3400-\u9fff]+/g) || []) {
            if (run.length === 1) result.add(run);
            for (let i = 0; i < run.length - 1; i++) result.add(run.slice(i, i + 2));
        }
    }
    return result;
}

function jaccard(left: Set<string>, right: Set<string>): number {
    if (left.size === 0 || right.size === 0) return 0;
    let intersection = 0;
    for (const item of left) if (right.has(item)) intersection++;
    return intersection / (left.size + right.size - intersection);
}

export interface EventBoxMergeCandidate {
    sourceBoxId: string;
    targetBoxId: string;
    score: number;
    entityOverlap: number;
    tagOverlap: number;
    textOverlap: number;
    blockedBySummary: boolean;
    blockedBySealedTarget: boolean;
    reasons: string[];
}

export function suggestEventBoxMergeCandidates(
    boxes: readonly EventBox[],
    allNodes: readonly MemoryNode[],
    threshold = 0.48,
): EventBoxMergeCandidate[] {
    const byId = new Map(allNodes.map(node => [node.id, node]));
    const features = new Map<string, { scope: string; entities: Set<string>; tags: Set<string>; text: Set<string>; count: number }>();
    for (const box of boxes) {
        const ids = [...box.liveMemoryIds, ...box.archivedMemoryIds];
        const snapshot = buildEventBoxCompositionSnapshot(box, allNodes);
        if (!snapshot) continue;
        const members = ids.map(id => byId.get(id)).filter((node): node is MemoryNode => Boolean(node));
        if (members.length !== ids.length || members.length === 0) continue;
        const scopes = new Set(members.map(node => nodeHardScopeKey(node).key));
        if (!box.storyScope || !['user_confirmed', 'source_verified'].includes(box.storyScope.confidence)
            || scopes.size !== 1 || [...scopes][0] !== scopeKey(box.storyScope)) continue;
        features.set(box.id, {
            scope: [...scopes][0],
            entities: tokenSet(members.flatMap(node => node.entities || [])),
            tags: tokenSet([...box.tags, ...members.flatMap(node => node.tags || [])]),
            text: tokenSet(members.map(node => node.content)),
            count: members.length,
        });
    }
    const result: EventBoxMergeCandidate[] = [];
    for (let i = 0; i < boxes.length; i++) {
        const left = boxes[i], leftFeatures = features.get(left.id);
        if (!leftFeatures) continue;
        for (let j = i + 1; j < boxes.length; j++) {
            const right = boxes[j], rightFeatures = features.get(right.id);
            if (!rightFeatures || leftFeatures.scope !== rightFeatures.scope) continue;
            const entityOverlap = jaccard(leftFeatures.entities, rightFeatures.entities);
            const tagOverlap = jaccard(leftFeatures.tags, rightFeatures.tags);
            const textOverlap = jaccard(leftFeatures.text, rightFeatures.text);
            const score = entityOverlap * 0.45 + tagOverlap * 0.25 + textOverlap * 0.30;
            if (score < threshold || (entityOverlap < 0.2 && tagOverlap < 0.35)) continue;
            let source = left, target = right;
            if (left.sealed && !right.sealed) { source = left; target = right; }
            else if (right.sealed && !left.sealed) { source = right; target = left; }
            else if (left.sealed && right.sealed) { source = left; target = right; }
            else if (leftFeatures.count < rightFeatures.count) { source = left; target = right; }
            else { source = right; target = left; }
            const blockedBySummary = [left, right].some(box =>
                Boolean(box.summaryNodeId) || (box.summaryCoveredMemoryIds?.length || 0) > 0);
            const blockedBySealedTarget = Boolean(target.sealed);
            const reasons = [
                ...(entityOverlap >= 0.2 ? [`实体重合 ${Math.round(entityOverlap * 100)}%`] : []),
                ...(tagOverlap >= 0.35 ? [`标签重合 ${Math.round(tagOverlap * 100)}%`] : []),
                ...(textOverlap >= 0.2 ? [`正文词项重合 ${Math.round(textOverlap * 100)}%`] : []),
                '只在相同剧情范围内生成候选；该分数不是自动合并授权。',
            ];
            result.push({
                sourceBoxId: source.id,
                targetBoxId: target.id,
                score,
                entityOverlap,
                tagOverlap,
                textOverlap,
                blockedBySummary,
                blockedBySealedTarget,
                reasons,
            });
        }
    }
    return result.sort((a, b) => b.score - a.score);
}
