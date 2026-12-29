import type { EventBox, MemoryNode } from './types';

export interface EventBoxSplitSnapshot {
    memberIds: string[];
    snapshot: string;
}

export interface EventBoxSemanticSplitGroup {
    label: string;
    reason: string;
    memoryNodeIds: string[];
    uncertain?: boolean;
}

function canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== 'object') return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(key => [key, canonicalize(record[key])]));
}

/**
 * Exact review snapshot for an AI split proposal. It is a stale-result guard,
 * not a cryptographic authorization token; the database recomputes it inside
 * the split transaction before applying any proposed membership change.
 */
export function buildEventBoxSplitSnapshot(
    box: EventBox,
    members: readonly MemoryNode[],
): EventBoxSplitSnapshot {
    if (!box || !box.id || !box.charId
        || !Array.isArray(box.liveMemoryIds) || !Array.isArray(box.archivedMemoryIds)
        || !Array.isArray(box.summaryCoveredMemoryIds || [])) {
        throw new Error('事件盒成员索引不完整，无法建立拆分快照');
    }
    const liveIds = new Set(box.liveMemoryIds);
    const archivedIds = new Set(box.archivedMemoryIds);
    const coveredIds = new Set(box.summaryCoveredMemoryIds || []);
    if (liveIds.size !== box.liveMemoryIds.length || archivedIds.size !== box.archivedMemoryIds.length
        || [...liveIds].some(id => archivedIds.has(id))) {
        throw new Error('事件盒成员索引存在重复或跨列表冲突，无法建立拆分快照');
    }
    const memberIds = [...members].map(node => node.id).sort();
    if (new Set(memberIds).size !== memberIds.length
        || members.some(node => {
            if (!node || node.charId !== box.charId || !node.id || node.supersededAt
                || node.isBoxSummary || node.id === box.summaryNodeId || coveredIds.has(node.id)) return true;
            const inLive = liveIds.has(node.id);
            const inArchived = archivedIds.has(node.id);
            if (inLive === inArchived) return true;
            if (inLive && node.archived === true) return true;
            if (inArchived && node.archived === false) return true;
            return Boolean(node.eventBoxId && node.eventBoxId !== box.id);
        })) {
        throw new Error('拆分快照包含重复、失效、摘要覆盖、未归属或其他角色/事件盒的记忆');
    }
    const boxSnapshot = {
        id: box.id,
        charId: box.charId,
        name: box.name,
        tags: box.tags,
        storyScope: box.storyScope,
        summaryNodeId: box.summaryNodeId,
        liveMemoryIds: box.liveMemoryIds,
        archivedMemoryIds: box.archivedMemoryIds,
        summaryCoveredMemoryIds: box.summaryCoveredMemoryIds,
        compressionCount: box.compressionCount,
        lastCompressedAt: box.lastCompressedAt,
        updatedAt: box.updatedAt,
        sealed: box.sealed,
        predecessorBoxId: box.predecessorBoxId,
        splitFromBoxId: box.splitFromBoxId,
    };
    const nodeSnapshots = [...members].sort((a, b) => a.id.localeCompare(b.id)).map(node => ({
        id: node.id,
        charId: node.charId,
        content: node.content,
        room: node.room,
        tags: node.tags,
        entities: node.entities,
        importance: node.importance,
        mood: node.mood,
        valence: node.valence,
        arousal: node.arousal,
        relativeTimeAnchor: node.relativeTimeAnchor,
        origin: node.origin,
        sourceId: node.sourceId,
        sourceReviewHistory: node.sourceReviewHistory,
        legacyStoryScopeStatus: node.legacyStoryScopeStatus,
        legacyStoryScopeReviewFingerprint: node.legacyStoryScopeReviewFingerprint,
        sourceRefs: node.sourceRefs,
        storyScope: node.storyScope,
        epistemic: node.epistemic,
        derivedFromMemoryIds: node.derivedFromMemoryIds,
        sourceDependencyKeys: node.sourceDependencyKeys,
        revisionHistory: node.revisionHistory,
        organizerPromptRevision: node.organizerPromptRevision,
        eventBoxId: node.eventBoxId,
        archived: node.archived,
        supersededAt: node.supersededAt,
        isBoxSummary: node.isBoxSummary,
    }));
    return {
        memberIds,
        snapshot: JSON.stringify(canonicalize({ box: boxSnapshot, members: nodeSnapshots })),
    };
}

export function parseEventBoxSemanticSplitProposal(
    raw: string,
    expectedMemberIds: readonly string[],
): EventBoxSemanticSplitGroup[] {
    const text = raw.trim().replace(/^\`{3}(?:json)?\s*/i, '').replace(/\s*\`{3}$/, '');
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        throw new Error('模型没有返回有效 JSON；本次没有生成拆分候选。');
    }
    if (!parsed || typeof parsed !== 'object') throw new Error('模型返回的拆分结构无效。');
    const value = parsed as Record<string, unknown>;
    if (!Array.isArray(value.groups)) throw new Error('模型返回结果缺少 groups 列表。');
    const expected = new Set(expectedMemberIds);
    if (expected.size !== expectedMemberIds.length || expected.size < 2) {
        throw new Error('参与分析的成员不足或 ID 重复。');
    }
    const assigned = new Set<string>();
    const groups: EventBoxSemanticSplitGroup[] = [];
    const addGroup = (labelValue: unknown, reasonValue: unknown, idsValue: unknown, uncertain = false) => {
        if (!Array.isArray(idsValue) || idsValue.length === 0) throw new Error('模型返回了空分组。');
        const ids: string[] = [];
        for (const item of idsValue) {
            if (typeof item !== 'string' || !expected.has(item) || assigned.has(item)) {
                throw new Error('模型分组包含未知或重复的成员 ID；已拒绝整份建议。');
            }
            assigned.add(item);
            ids.push(item);
        }
        const label = typeof labelValue === 'string' ? labelValue.trim().slice(0, 80) : '';
        const reason = typeof reasonValue === 'string' ? reasonValue.trim().slice(0, 500) : '';
        groups.push({
            label: label || (uncertain ? '暂不能归组' : `候选事件组 ${groups.length + 1}`),
            reason: reason || (uncertain ? '模型无法可靠判断这些成员的事件归属。' : '模型提出的待人工核对分组。'),
            memoryNodeIds: ids,
            ...(uncertain ? { uncertain: true } : {}),
        });
    };
    for (const group of value.groups) {
        if (!group || typeof group !== 'object') throw new Error('模型返回了无效分组。');
        const item = group as Record<string, unknown>;
        addGroup(item.label, item.reason, item.memoryNodeIds);
    }
    if (Array.isArray(value.uncertainMemoryNodeIds) && value.uncertainMemoryNodeIds.length > 0) {
        addGroup('暂不能归组', value.uncertaintyNote, value.uncertainMemoryNodeIds, true);
    }
    if (assigned.size !== expected.size || [...expected].some(id => !assigned.has(id))) {
        throw new Error('模型没有为每条输入记忆分配唯一归属；为避免遗漏，已拒绝整份建议。');
    }
    if (groups.length < 2) throw new Error('没有识别出至少两个独立候选组；不会建议拆分。');
    return groups;
}
