import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { ArrowLeft, Clock, GitBranch, LinkSimple, PencilSimple } from '@phosphor-icons/react';
import type { Message, StoryTheaterEntry } from '../../types';
import { DB } from '../../utils/db';
import type { EventBox, LinkType, MemoryLink, MemoryNode, MemorySourceRef, MemorySourceReviewRecord, MemoryStoryRecallScope } from '../../utils/memoryPalace/types';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB, memorySourceSnapshotKey } from '../../utils/memoryPalace/db';
import { readStoredMainApi, readStoredMemoryLightLlm } from '../../utils/apiSlots';
import { regenerateEventBoxSummary, regenerateEventBoxSummaryExcludingMembers } from '../../utils/memoryPalace/eventBoxCompression';
import { getEmbeddingConfig, getRemoteVectorConfig, hasRunnableMemoryPalaceLlm, resolveMemoryPalaceLlm } from '../../utils/memoryPalace/pipeline';
import MemoryEventGraphPanel from '../date/story/MemoryEventGraphPanel';
import StoryHolderSealedSummaryGenerator from './StoryHolderSealedSummaryGenerator';
import { filterMemoryEventBoxesToVisibleNodes, selectVisibleMemoryEventBoxes } from '../../utils/memoryPalace/eventGraph';
import { MEMORY_NODES_CHANGED } from '../../utils/memoryPalace/nodeChanges';
import { filterMemoryOrganizerNodes, matchesMemoryOrganizerFilters, splitMemoryOrganizerNodes } from '../../utils/memoryPalace/organizer';
import { autoResolveStoredMemoryGenerations } from '../../utils/memoryPalace/generationRecognition';
import { restrictLegacySharedRecallScope } from '../../utils/memoryPalace/storyScope';
import { resolveMemoryNodeStoryScopeForGrouping } from '../../utils/memoryPalace/storyScope';
import { hasCompleteStoryEpistemicSourceAuthorization, hasVersionedStoryEpistemicSourceAuthorization } from '../../utils/storyEpistemic';
import { isStoryHolderSealedSummaryCurrent } from '../../utils/memoryPalace/storyHolderSealedSummary';
import type { EventBoxSplitSnapshot } from '../../utils/memoryPalace/eventSplitAnalysis';
import { confirmStoryHolderSealedSummaryReview } from '../../utils/memoryPalace/storyHolderSealedSummaryStore';
import {
    auditLegacyStoryMirrorPairs,
    buildLegacyMemorySourceCandidates,
    buildLegacyMemorySourceReviewQueue,
    buildTraceOnlyMemorySourceRefFromReviewedCandidate,
    buildLegacyMemorySourceCandidateFingerprint,
    canAppendLegacySourceRefToScope,
    resolveLegacyMemorySourceReview,
    needsLegacyMemorySourceReview,
    isLegacyStoryScopeUnverified,
    buildLegacyStoryScopeReviewFingerprint,
} from '../../utils/memoryPalace/storyProvenance';
import type { LegacyMemorySourceCandidate, LegacyMemorySourceReviewItem } from '../../utils/memoryPalace/storyProvenance';
import type { MemoryOrganizerPromptRevision } from '../../utils/memoryPalace/organizerRules';

interface Props {
    charId: string;
    charName: string;
    onBack: () => void;
    onOpenRules: () => void;
    onOpenSource: (source: MemorySourceRef) => void;
    onEdit: (node: MemoryNode) => void;
    activeRecallScope?: MemoryStoryRecallScope;
    onSaveRecallScope: (scope?: MemoryStoryRecallScope) => Promise<void> | void;
}

type TimelineMode = 'list' | 'unboxed' | 'sealed' | 'recorded' | 'story' | 'graph';
type TimelineRow = { node: MemoryNode; source: MemorySourceRef };
type TimelineGroup = { key: string; label: string; subLabel: string; rows: TimelineRow[] };
type LegacySourceReviewView = {
    nodeSnapshotKey: string;
    items: LegacyMemorySourceReviewItem[];
    centralById: Map<number, Message>;
    mirrorById: Map<number, Message>;
};

const panelStyle: React.CSSProperties = {
    height: '100%', minHeight: 0, overflowY: 'auto',
    padding: 'max(16px, env(safe-area-inset-top)) 16px 24px',
    background: '#f8fafc', color: '#1f2937',
};
const formatDateTime = (value: number) => Number.isFinite(value)
    ? new Date(value).toLocaleString('zh-CN', { hour12: false })
    : '时间未知';
const organizerPromptRevisionLabel = (revision?: MemoryOrganizerPromptRevision): string => {
    if (!revision) return '整理规范版本未知（旧数据 / 未记录）';
    const purpose = revision.purpose === 'extraction' ? '记忆提取'
        : revision.purpose === 'external_import' ? '外部记忆整理' : '事件盒整合';
    return `${purpose} · 规则 ${revision.fingerprint}`
        + (revision.systemPromptFingerprint ? ` · 完整提示词 ${revision.systemPromptFingerprint}` : ' · 完整提示词指纹未记录')
        + ` · ${formatDateTime(revision.capturedAt)}`;
};
const localDateKey = (value: number) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '记录时间未知';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export default function MemoryOrganizerPanel({ charId, charName, onBack, onOpenRules, onOpenSource, onEdit, activeRecallScope, onSaveRecallScope }: Props) {
    const [nodes, setNodes] = useState<MemoryNode[]>([]);
    const [eventBoxes, setEventBoxes] = useState<EventBox[]>([]);
    const [eventLinks, setEventLinks] = useState<MemoryLink[]>([]);
    const [graphLoading, setGraphLoading] = useState(false);
    const [storyEntries, setStoryEntries] = useState<StoryTheaterEntry[]>([]);
    const [query, setQuery] = useState('');
    const [branchFilter, setBranchFilter] = useState('all');
    const [generationFilter, setGenerationFilter] = useState('all');
    const [recallScopeKey, setRecallScopeKey] = useState(activeRecallScope ? JSON.stringify([activeRecallScope.storyId, activeRecallScope.generationId, activeRecallScope.branchId]) : 'all');
    const [timelineMode, setTimelineMode] = useState<TimelineMode>('list');
    const [selectedTimelineGroup, setSelectedTimelineGroup] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [memoryReloadError, setMemoryReloadError] = useState('');
    const [showUnlinkedMemories, setShowUnlinkedMemories] = useState(true);
    const [savingReviewId, setSavingReviewId] = useState<string | null>(null);
    const [expandedSourceReviewId, setExpandedSourceReviewId] = useState<string | null>(null);
    const [sourceReviewLoadingId, setSourceReviewLoadingId] = useState<string | null>(null);
    const [sourceReviewViews, setSourceReviewViews] = useState<Record<string, LegacySourceReviewView>>({});
    const [manualSourceMessageId, setManualSourceMessageId] = useState('');
    const [selectedUnboxedIds, setSelectedUnboxedIds] = useState<string[]>([]);
    const [unboxedBoxName, setUnboxedBoxName] = useState('');
    const [creatingUnboxedBox, setCreatingUnboxedBox] = useState(false);
    const mirrorMessagesCacheRef = useRef<{ charId: string; rows: Message[] } | null>(null);
    const { requestConfirm, confirmDialog } = useConfirmDialog();

    const latestSourceReviewRecords = (node: MemoryNode) => {
        const latestByCandidate = new Map<string, MemorySourceReviewRecord>();
        for (const record of node.sourceReviewHistory || []) {
            const key = JSON.stringify([record.mirrorMessageId ?? null, record.centralMessageId ?? null]);
            latestByCandidate.set(key, record);
        }
        return [...latestByCandidate.values()].sort((a, b) => b.at - a.at);
    };

    const latestSourceLinkReview = (node: MemoryNode) => {
        const fingerprint = buildLegacyMemorySourceCandidateFingerprint(node);
        return latestSourceReviewRecords(node).find(record =>
            (record.decision === 'source_confirmed' || record.decision === 'scope_confirmed')
            && record.memorySnapshotFingerprint === fingerprint,
        );
    };

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError('');
        setMemoryReloadError('');
        const reload = async () => {
            // Source-backed generation repair only fills empty scopes. It never infers from
            // timestamps, names, or unverified legacy floors, and preserves any existing scope.
            try {
                await autoResolveStoredMemoryGenerations(charId);
            } catch (reason) {
                console.warn('[Memory Organizer] source-backed generation resolution skipped', reason);
            }
            const [memoryRows, boxes] = await Promise.all([
                MemoryNodeDB.getByCharId(charId),
                EventBoxDB.getByCharId(charId),
            ]);
            if (!active) return;
            setNodes(memoryRows);
            setEventBoxes(boxes);
            setMemoryReloadError('');
        };
        const handleChanged = (event: Event) => {
            const detail = (event as CustomEvent<{ charId?: string }>).detail;
            if (!detail?.charId || detail.charId === charId) {
                void reload().catch(reason => {
                    if (active) setMemoryReloadError(reason instanceof Error ? reason.message : '刷新导入记忆失败');
                });
            }
        };
        void reload().catch(reason => {
            if (active) setMemoryReloadError(reason instanceof Error ? reason.message : '读取记忆失败');
        }).finally(() => {
            if (active) setLoading(false);
        });
        window.addEventListener(MEMORY_NODES_CHANGED, handleChanged);
        return () => {
            active = false;
            window.removeEventListener(MEMORY_NODES_CHANGED, handleChanged);
        };
    }, [charId]);

    useEffect(() => {
        let active = true;
        void DB.getStoryTheaters().then(entries => {
            if (active) setStoryEntries(entries);
        }).catch(reason => {
            if (active) setError(reason instanceof Error ? reason.message : '读取剧情分支失败');
        });
        return () => { active = false; };
    }, []);

    const availableBranches = useMemo(() => {
        const ids = new Set<string>();
        for (const node of nodes) {
            if (node.storyScope?.branchId) ids.add(node.storyScope.branchId);
            for (const source of node.sourceRefs || []) ids.add(source.branchId);
        }
        return [...ids].sort((a, b) => a.localeCompare(b));
    }, [nodes]);

    const availableGenerations = useMemo(() => {
        const values = new Map<string, string>();
        for (const node of nodes) {
            if (node.storyScope?.generationId) values.set(node.storyScope.generationId, node.storyScope.generationLabel || node.storyScope.generationId);
            for (const source of node.sourceRefs || []) {
                if (source.generationId) values.set(source.generationId, node.storyScope?.generationLabel || source.generationId);
            }
        }
        return [...values.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [nodes]);

    const { sourced: nodesWithSource, unlinked: nodesWithoutSource } = useMemo(
        () => splitMemoryOrganizerNodes(nodes),
        [nodes],
    );
    const storyNodes = useMemo(() => nodesWithSource
        .filter(node => matchesMemoryOrganizerFilters(node, { query, branchId: branchFilter, generationId: generationFilter }))
        .sort((a, b) => Math.max(...(b.sourceRefs || []).map(source => source.recordedAt))
            - Math.max(...(a.sourceRefs || []).map(source => source.recordedAt))),
    [nodesWithSource, query, branchFilter, generationFilter]);
    const unlinkedNodes = useMemo(() => nodesWithoutSource
        .filter(node => matchesMemoryOrganizerFilters(node, { query, branchId: branchFilter, generationId: generationFilter }))
        .sort((a, b) => b.createdAt - a.createdAt),
    [nodesWithoutSource, query, branchFilter, generationFilter]);
    const boxMembershipsByNode = useMemo(() => {
        const memberships = new Map<string, string[]>();
        for (const box of eventBoxes) {
            for (const id of [...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : [])]) {
                const bucket = memberships.get(id) || [];
                bucket.push(box.id);
                memberships.set(id, bucket);
            }
        }
        return memberships;
    }, [eventBoxes]);
    const unboxedAuditNodes = useMemo(() => nodes
        .filter(node => !node.supersededAt && !node.archived && !node.isBoxSummary
            && !node.eventBoxId && !(boxMembershipsByNode.get(node.id)?.length)
            && matchesMemoryOrganizerFilters(node, { query, branchId: branchFilter, generationId: generationFilter }))
        .sort((a, b) => a.createdAt - b.createdAt),
    [nodes, boxMembershipsByNode, query, branchFilter, generationFilter]);
    const legacyStoryScopeReviewNodes = useMemo(
        () => nodes.filter(isLegacyStoryScopeUnverified),
        [nodes],
    );
    const boxedLegacyStoryScopeReviewNodes = useMemo(
        () => legacyStoryScopeReviewNodes.filter(node => !unboxedAuditNodes.some(item => item.id === node.id)),
        [legacyStoryScopeReviewNodes, unboxedAuditNodes],
    );
    const unboxedSourceReviewCount = useMemo(
        () => unboxedAuditNodes.filter(needsLegacyMemorySourceReview).length,
        [unboxedAuditNodes],
    );
    const inconsistentMembershipNodes = useMemo(() => nodes
        .filter(node => {
            if (node.supersededAt || node.isBoxSummary) return false;
            const memberships = boxMembershipsByNode.get(node.id) || [];
            if (memberships.length > 1) return true;
            if (node.eventBoxId) return memberships.length !== 1 || memberships[0] !== node.eventBoxId;
            return memberships.length > 0;
        })
        .sort((a, b) => a.createdAt - b.createdAt),
    [nodes, boxMembershipsByNode]);
    const unboxedOriginCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const node of unboxedAuditNodes) {
            const key = node.origin || 'legacy_unknown';
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        return [...counts.entries()].sort((a, b) => b[1] - a[1]);
    }, [unboxedAuditNodes]);
    const sealedSummaryNodes = useMemo(() => nodes
        .filter(node => node.isBoxSummary
            && !node.supersededAt
            && node.epistemic?.audience === 'holder_only'
            && node.storyHolderSealedSummary?.holderCharacterId === charId
            && matchesMemoryOrganizerFilters(node, { query, branchId: branchFilter, generationId: generationFilter }))
        .sort((a, b) => b.createdAt - a.createdAt),
    [nodes, query, branchFilter, generationFilter]);

    const availableRecallScopes = useMemo(() => {
        const byId = new Map(storyEntries.map(entry => [entry.id, entry]));
        const byKey = new Map<string, MemoryStoryRecallScope>();
        for (const node of nodes) {
            const scope = node.storyScope;
            if (!scope || !scope.storyId || !scope.generationId || !scope.branchId) continue;
            const key = JSON.stringify([scope.storyId, scope.generationId, scope.branchId]);
            if (byKey.has(key)) continue;
            const allowedBranchIds = [scope.branchId];
            const seen = new Set(allowedBranchIds);
            let current = byId.get(scope.branchId);
            while (current?.branch?.parentId) {
                const parentId = current.branch.parentId;
                if (seen.has(parentId)) break;
                allowedBranchIds.push(parentId);
                seen.add(parentId);
                current = byId.get(parentId);
            }
            const rootId = current?.branch?.rootId || byId.get(scope.branchId)?.branch?.rootId;
            if (rootId && !seen.has(rootId)) allowedBranchIds.push(rootId);
            // A selected scope is strict by default: same story + generation + branch,
            // with only source-verified ancestors admitted by the recall gate.
            byKey.set(key, { ...scope, allowedBranchIds });
        }
        return [...byKey.entries()].sort((a, b) =>
            (a[1].storyLabel || a[1].storyId).localeCompare(b[1].storyLabel || b[1].storyId)
            || (a[1].generationLabel || a[1].generationId).localeCompare(b[1].generationLabel || b[1].generationId)
        );
    }, [nodes, storyEntries]);

    useEffect(() => {
        const key = activeRecallScope
            ? JSON.stringify([activeRecallScope.storyId, activeRecallScope.generationId, activeRecallScope.branchId])
            : 'all';
        setRecallScopeKey(key);
    }, [activeRecallScope?.storyId, activeRecallScope?.generationId, activeRecallScope?.branchId]);

    useEffect(() => {
        const strictScope = restrictLegacySharedRecallScope(activeRecallScope);
        if (!activeRecallScope || strictScope === activeRecallScope) return;
        void Promise.resolve(onSaveRecallScope(strictScope)).catch(reason => {
            setError(reason instanceof Error ? reason.message : '恢复严格记忆隔离失败');
        });
    }, [
        activeRecallScope?.storyId,
        activeRecallScope?.generationId,
        activeRecallScope?.branchId,
        activeRecallScope?.sharedWorldlines,
    ]);

    const graphNodes = useMemo(() => filterMemoryOrganizerNodes(nodes, {
        query, branchId: branchFilter, generationId: generationFilter,
    }), [nodes, query, branchFilter, generationFilter]);
    const visibleEventBoxes = useMemo(() => (
        filterMemoryEventBoxesToVisibleNodes(eventBoxes, graphNodes.map(node => node.id))
    ), [eventBoxes, graphNodes]);

    const refreshGraphData = async () => {
        const [freshNodes, freshBoxes] = await Promise.all([
            MemoryNodeDB.getByCharId(charId), EventBoxDB.getByCharId(charId),
        ]);
        setNodes(freshNodes);
        setEventBoxes(freshBoxes);
        const freshVisibleBoxes = selectVisibleMemoryEventBoxes(freshBoxes, freshNodes.map(node => node.id));
        const memberIds = [...new Set(freshVisibleBoxes.flatMap(box => [
            ...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : []),
        ]))];
        setEventLinks(await MemoryLinkDB.getByNodeIds(memberIds));
    };

    const loadLegacySourceReview = async (node: MemoryNode, manualMessageId?: number) => {
        setExpandedSourceReviewId(node.id);
        setSourceReviewLoadingId(node.id);
        try {
            const freshNode = await MemoryNodeDB.getById(node.id);
            if (!freshNode || freshNode.charId !== charId || freshNode.supersededAt) {
                throw new Error('这条记忆已变化或失效，请刷新后重新打开来源审核。');
            }
            if (sourceReviewViews[node.id]?.nodeSnapshotKey === memorySourceSnapshotKey(freshNode)
                && manualMessageId === undefined) return;
            node = freshNode;
            let mirrorRows = mirrorMessagesCacheRef.current?.charId === charId
                ? mirrorMessagesCacheRef.current.rows : null;
            if (!mirrorRows) {
                const allMessages = await DB.getMessagesByCharId(charId, true);
                mirrorRows = allMessages.filter(message =>
                    !message.groupId && message.metadata?.source === 'story_theater_memory',
                );
                mirrorMessagesCacheRef.current = { charId, rows: mirrorRows };
            }

            const pointerIds = [...new Set([
                ...(Number.isSafeInteger(node.relativeTimeAnchor?.messageId) ? [Number(node.relativeTimeAnchor?.messageId)] : []),
                ...(node.legacyCsy?.sourceMessageIds || []).filter(id => Number.isSafeInteger(id) && id > 0),
                ...(node.sourceReviewHistory || []).flatMap(record => [
                    ...(record.mirrorMessageId ? [record.mirrorMessageId] : []),
                    ...(record.centralMessageId ? [record.centralMessageId] : []),
                ]),
                ...(manualMessageId && Number.isSafeInteger(manualMessageId) && manualMessageId > 0 ? [manualMessageId] : []),
            ])];
            const pointerMessages = pointerIds.length ? await DB.getMessagesByIds(pointerIds) : [];
            const generated = buildLegacyMemorySourceCandidates(node, mirrorRows, pointerMessages, 8);
            const manualRow = manualMessageId ? pointerMessages.find(message => message.id === manualMessageId) : undefined;
            const manualCandidate: LegacyMemorySourceCandidate[] = manualRow?.metadata?.source === 'story_theater'
                ? [{ memoryNodeId: node.id, centralMessageId: manualRow.id, basis: 'manual_candidate' as const, score: 100 }]
                : manualRow?.metadata?.source === 'story_theater_memory' && manualRow.charId === charId
                    ? [{ memoryNodeId: node.id, mirrorMessageId: manualRow.id, basis: 'manual_candidate' as const, score: 100 }]
                    : [];
            if (manualMessageId && manualCandidate.length === 0) {
                throw new Error('这个消息 ID 不是可核验的剧情中央楼层或当前角色的剧情镜像。');
            }
            const remembered: LegacyMemorySourceCandidate[] = latestSourceReviewRecords(node)
                .filter(record => ['source_confirmed', 'scope_confirmed'].includes(record.decision))
                .map((record): LegacyMemorySourceCandidate => ({
                    memoryNodeId: node.id,
                    ...(record.mirrorMessageId
                        ? { mirrorMessageId: record.mirrorMessageId }
                        : record.centralMessageId ? { centralMessageId: record.centralMessageId } : {}),
                    basis: record.basis,
                    ...(record.score !== undefined ? { score: record.score } : {}),
                }))
                .filter(record => Boolean(record.mirrorMessageId) !== Boolean(record.centralMessageId));
            const rejectedKeys = new Set(latestSourceReviewRecords(node)
                .filter(record => record.decision === 'source_rejected')
                .map(record => JSON.stringify([record.mirrorMessageId || null, record.centralMessageId || null])));
            const activeGenerated: LegacyMemorySourceCandidate[] = generated.filter(candidate =>
                !rejectedKeys.has(JSON.stringify([candidate.mirrorMessageId || null, candidate.centralMessageId || null])),
            );
            const candidatePool: LegacyMemorySourceCandidate[] = [
                ...remembered,
                ...manualCandidate,
                ...activeGenerated,
            ];
            const candidates = candidatePool.filter((candidate, index, all) =>
                all.findIndex(item => item.mirrorMessageId === candidate.mirrorMessageId
                    && item.centralMessageId === candidate.centralMessageId) === index,
            );

            const mirrorById = new Map(mirrorRows.map(message => [message.id, message]));
            const candidateMirrorIds = new Set(candidates.flatMap(candidate => candidate.mirrorMessageId ? [candidate.mirrorMessageId] : []));
            const centralIds = new Set<number>();
            for (const candidate of candidates) {
                if (candidate.centralMessageId) centralIds.add(candidate.centralMessageId);
                if (candidate.mirrorMessageId) {
                    const mirror = mirrorById.get(candidate.mirrorMessageId);
                    const centralId = mirror?.metadata?.theaterCentralId;
                    if (Number.isSafeInteger(centralId) && Number(centralId) > 0) centralIds.add(Number(centralId));
                }
            }
            const relatedMirrors = mirrorRows.filter(message => candidateMirrorIds.has(message.id));
            const duplicatePointerMirrors = mirrorRows.filter(message => {
                const centralId = message.metadata?.theaterCentralId;
                return Number.isSafeInteger(centralId) && centralIds.has(Number(centralId));
            });
            const auditMirrors = [...new Map(
                [...relatedMirrors, ...duplicatePointerMirrors].map(message => [message.id, message]),
            ).values()];
            const centralRows = centralIds.size ? await DB.getMessagesByIds([...centralIds]) : [];
            const pairAudit = auditLegacyStoryMirrorPairs([...auditMirrors, ...centralRows]);
            const items = buildLegacyMemorySourceReviewQueue(candidates, pairAudit);
            setSourceReviewViews(current => ({
                ...current,
                [node.id]: {
                    nodeSnapshotKey: memorySourceSnapshotKey(node),
                    items,
                    centralById: new Map(centralRows.map(message => [message.id, message])),
                    mirrorById: new Map(auditMirrors.map(message => [message.id, message])),
                },
            }));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '读取原始剧情来源候选失败');
        } finally {
            setSourceReviewLoadingId(null);
        }
    };

    const revalidateLegacySourceCandidate = async (
        item: LegacyMemorySourceReviewItem,
    ): Promise<LegacyMemorySourceReviewItem> => {
        const allMessages = await DB.getMessagesByCharId(charId, true);
        const mirrorRows = allMessages.filter(message =>
            !message.groupId && message.metadata?.source === 'story_theater_memory',
        );
        const selectedMirror = item.mirrorMessageId
            ? mirrorRows.find(message => message.id === item.mirrorMessageId) : undefined;
        if (item.mirrorMessageId && !selectedMirror) {
            throw new Error('原始剧情镜像已不存在，不能继续确认这条来源。');
        }
        const centralMessageId = item.centralMessageId
            ?? item.pairEvidence?.centralMessageId
            ?? item.centralMessageEvidence?.centralMessageId
            ?? (Number.isSafeInteger(selectedMirror?.metadata?.theaterCentralId)
                ? Number(selectedMirror?.metadata?.theaterCentralId) : undefined);
        if (!Number.isSafeInteger(centralMessageId) || Number(centralMessageId) <= 0) {
            throw new Error('候选没有可重新核验的中央剧情楼层 ID。');
        }
        const verifiedCentralMessageId = Number(centralMessageId);
        const relatedMirrors = mirrorRows.filter(message =>
            message.metadata?.theaterCentralId === verifiedCentralMessageId,
        );
        const centralRows = await DB.getMessagesByIds([verifiedCentralMessageId]);
        const pairAudit = auditLegacyStoryMirrorPairs([...relatedMirrors, ...centralRows]);
        const refreshed = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: item.memoryNodeId,
            ...(item.mirrorMessageId ? { mirrorMessageId: item.mirrorMessageId } : {}),
            ...(item.centralMessageId ? { centralMessageId: item.centralMessageId } : {}),
            basis: item.basis,
            ...(item.score !== undefined ? { score: item.score } : {}),
        }], pairAudit)[0];
        if (!refreshed || refreshed.pairStatus === 'pair_unverified') {
            throw new Error('中央楼层与角色镜像的当前配对未通过核验；请重新载入候选。');
        }
        if (item.pairStatus === 'exact_pair_verified'
            && (refreshed.pairStatus !== 'exact_pair_verified'
                || JSON.stringify(item.pairEvidence) !== JSON.stringify(refreshed.pairEvidence))) {
            throw new Error('中央楼层或镜像的修订/来源信息在审核期间发生变化；请重新载入候选。');
        }
        if (item.pairStatus === 'central_message_verified'
            && (refreshed.pairStatus !== 'central_message_verified'
                || JSON.stringify(item.centralMessageEvidence) !== JSON.stringify(refreshed.centralMessageEvidence))) {
            throw new Error('中央剧情楼层在审核期间发生变化；请重新载入候选。');
        }
        return refreshed;
    };

    const persistSourceReviewRecord = async (
        node: MemoryNode,
        record: MemorySourceReviewRecord,
        additionalPatch: Partial<MemoryNode> = {},
        expectedSnapshotKey?: string,
    ) => {
        const fresh = await MemoryNodeDB.getById(node.id);
        if (!fresh || fresh.charId !== charId || fresh.supersededAt
            || (expectedSnapshotKey && memorySourceSnapshotKey(fresh) !== expectedSnapshotKey)) {
            throw new Error('这条记忆的正文、来源或审核状态已变化，请刷新后重新审核。');
        }
        const history = [...(fresh.sourceReviewHistory || []), record].slice(-50);
        const { written } = await MemoryNodeDB.commitGuarded([{
            snapshot: fresh,
            check: 'source_review',
            patch: { ...additionalPatch, sourceReviewHistory: history },
        }]);
        const updated = written[0];
        if (!updated) throw new Error('记忆正文、来源或审核记录在审核期间发生变化，请重新打开审核面板。');
        setNodes(previous => previous.map(item => item.id === updated.id ? updated : item));
        return updated;
    };

    const decideLegacySourceCandidate = async (
        node: MemoryNode,
        item: LegacyMemorySourceReviewItem,
        decision: 'confirm_source' | 'reject_source' | 'defer',
    ) => {
        if (decision === 'confirm_source' && item.pairStatus === 'pair_unverified') {
            setError('这条候选尚未通过中央剧情楼层核验，不能确认节点来源。');
            return;
        }
        setSavingReviewId(node.id);
        setError('');
        try {
            const view = sourceReviewViews[node.id];
            const freshNode = await MemoryNodeDB.getById(node.id);
            if (!view || !freshNode || freshNode.charId !== charId || freshNode.supersededAt
                || memorySourceSnapshotKey(freshNode) !== view.nodeSnapshotKey) {
                throw new Error('记忆正文、来源或审核历史已变化；请重新载入候选后再决定。');
            }
            const currentItem = decision === 'confirm_source'
                ? await revalidateLegacySourceCandidate(item)
                : item;
            const reviewed = resolveLegacyMemorySourceReview(currentItem, decision, 'user', Date.now());
            const candidateMirror = reviewed.mirrorMessageId
                ? sourceReviewViews[node.id]?.mirrorById.get(reviewed.mirrorMessageId) : undefined;
            const centralMessageId = reviewed.pairEvidence?.centralMessageId
                ?? reviewed.centralMessageEvidence?.centralMessageId
                ?? (Number.isSafeInteger(candidateMirror?.metadata?.theaterCentralId)
                    ? Number(candidateMirror?.metadata?.theaterCentralId) : undefined);
            const sourceTheaterId = reviewed.pairEvidence?.theaterId
                ?? reviewed.centralMessageEvidence?.theaterId
                ?? (typeof candidateMirror?.metadata?.theaterId === 'string' ? candidateMirror.metadata.theaterId : undefined);
            const record: MemorySourceReviewRecord = {
                at: Date.now(),
                decision: decision === 'confirm_source' ? 'source_confirmed'
                    : decision === 'reject_source' ? 'source_rejected' : 'deferred',
                basis: reviewed.basis,
                ...(reviewed.score !== undefined ? { score: reviewed.score } : {}),
                pairStatus: reviewed.pairStatus,
                ...(reviewed.mirrorMessageId ? { mirrorMessageId: reviewed.mirrorMessageId } : {}),
                ...(centralMessageId ? { centralMessageId } : {}),
                ...(sourceTheaterId ? { sourceTheaterId } : {}),
                memorySnapshotFingerprint: buildLegacyMemorySourceCandidateFingerprint(freshNode),
                scopeStatus: 'unresolved',
            };
            await persistSourceReviewRecord(node, record, {}, view.nodeSnapshotKey);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '保存来源审核决定失败');
        } finally {
            setSavingReviewId(null);
        }
    };

    const confirmLegacySourceScope = async (node: MemoryNode, record: MemorySourceReviewRecord) => {
        const view = sourceReviewViews[node.id];
        if (!view || !record.centralMessageId || !record.sourceTheaterId || !record.memorySnapshotFingerprint) {
            setError('这条来源确认缺少当前记忆修订凭据；请重新载入候选并确认来源。');
            return;
        }
        const entry = storyEntries.find(item => item.id === record.sourceTheaterId);
        const identity = entry?.memoryIdentity;
        if (!entry || !identity?.storyId?.trim() || !identity.generationId?.trim()) {
            setError('这个剧情分支尚无用户确认的 Story / Generation 身份；可以保留消息来源审核记录，但不能擅自补全世次范围。');
            return;
        }
        const candidate = view.items.find(item => {
            const centralId = item.pairEvidence?.centralMessageId
                ?? item.centralMessageEvidence?.centralMessageId;
            return centralId === record.centralMessageId
                && item.pairStatus !== 'pair_unverified';
        });
        if (!candidate) {
            setError('当前原始楼层无法重新核验，请先重新载入候选来源。');
            return;
        }
        const freshCandidate = await revalidateLegacySourceCandidate(candidate);
        const freshEntries = await DB.getStoryTheaters();
        const freshEntry = freshEntries.find(item => item.id === record.sourceTheaterId);
        if (!freshEntry || freshCandidate.pairStatus === 'pair_unverified'
            || (freshCandidate.pairEvidence?.theaterId ?? freshCandidate.centralMessageEvidence?.theaterId) !== record.sourceTheaterId) {
            setError('原始剧情楼层或分支身份在审核期间发生变化；请重新载入并核对。');
            return;
        }
        const currentIdentity = freshEntry.memoryIdentity;
        if (!currentIdentity?.storyId?.trim() || !currentIdentity.generationId?.trim()
            || currentIdentity.storyId !== identity.storyId
            || currentIdentity.generationId !== identity.generationId) {
            setError('剧情分支的 Story / Generation 身份在审核期间发生变化；未追加来源引用。');
            return;
        }
        const scope = {
            storyId: currentIdentity.storyId,
            ...(currentIdentity.storyLabel ? { storyLabel: currentIdentity.storyLabel } : {}),
            generationId: currentIdentity.generationId,
            ...(currentIdentity.generationLabel ? { generationLabel: currentIdentity.generationLabel } : {}),
            branchId: freshEntry.id,
            confidence: 'user_confirmed' as const,
        };
        const reviewed = resolveLegacyMemorySourceReview(freshCandidate, 'confirm_source', 'user', Date.now(), scope);
        const ref = buildTraceOnlyMemorySourceRefFromReviewedCandidate(reviewed);
        if (!ref) {
            setError('来源或范围凭据不完整，未创建原始楼层引用。');
            return;
        }
        const fresh = await MemoryNodeDB.getById(node.id);
        if (!fresh || fresh.charId !== charId || fresh.supersededAt
            || buildLegacyMemorySourceCandidateFingerprint(fresh) !== record.memorySnapshotFingerprint
            || !canAppendLegacySourceRefToScope(fresh, scope)) {
            setError('记忆正文、来源或范围已变化，或已有来源与当前故事范围不一致；未追加来源引用。');
            return;
        }
        const latestCandidateReview = latestSourceReviewRecords(fresh).find(review =>
            review.centralMessageId === record.centralMessageId
            && review.mirrorMessageId === record.mirrorMessageId,
        );
        if (!latestCandidateReview || latestCandidateReview.decision !== 'source_confirmed'
            || latestCandidateReview.memorySnapshotFingerprint !== record.memorySnapshotFingerprint) {
            setError('这条来源审核决定已被后续记录取代；请重新审核。');
            return;
        }
        const nextRefs = [...(fresh.sourceRefs || []), ref].filter((item, index, all) =>
            all.findIndex(other => JSON.stringify([
                other.storyId, other.generationId, other.branchId, other.messageId, other.sourceRevision || null,
            ]) === JSON.stringify([
                item.storyId, item.generationId, item.branchId, item.messageId, item.sourceRevision || null,
            ])) === index,
        );
        const recordNext: MemorySourceReviewRecord = {
            ...record,
            at: Date.now(),
            decision: 'scope_confirmed',
            scopeStatus: 'user_confirmed',
            scope,
            memorySnapshotFingerprint: buildLegacyMemorySourceCandidateFingerprint({
                ...fresh, storyScope: scope, sourceRefs: nextRefs,
            }),
        };
        setSavingReviewId(node.id);
        setError('');
        try {
            await persistSourceReviewRecord(fresh, recordNext, {
                storyScope: scope,
                sourceRefs: nextRefs,
            }, memorySourceSnapshotKey(fresh));
            setExpandedSourceReviewId(null);
            setManualSourceMessageId('');
            setSourceReviewViews(current => {
                const next = { ...current };
                delete next[node.id];
                return next;
            });
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '保存剧情范围失败');
        } finally {
            setSavingReviewId(null);
        }
    };

    const confirmLegacyStoryScopeAsGeneral = async (node: MemoryNode) => {
        setError('');
        try {
            const fresh = await MemoryNodeDB.getById(node.id);
            if (!fresh || !isLegacyStoryScopeUnverified(fresh)) {
                throw new Error('这条记忆的旧剧情范围状态已经变化，请刷新后重新核验。');
            }
            const reviewedAt = Date.now();
            const reviewFingerprint = buildLegacyStoryScopeReviewFingerprint(fresh);
            const result = await MemoryNodeDB.commitGuarded([{
                snapshot: fresh,
                patch: {
                    legacyStoryScopeStatus: 'confirmed_general',
                    legacyStoryScopeReviewedAt: reviewedAt,
                    legacyStoryScopeReviewFingerprint: reviewFingerprint,
                },
                check: 'source_review',
            }]);
            const updated = result.written[0];
            if (!updated) throw new Error('记忆内容或来源在核验期间发生变化，请刷新后重试。');
            setNodes(previous => previous.map(item => item.id === updated.id ? updated : item));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '旧剧情范围核验失败。');
        }
    };

    const confirmEpistemicReview = async (node: MemoryNode) => {
        const original = node.epistemic;
        if (!original || !['ai_inferred', 'pending_review'].includes(original.reviewStatus)
            || original.status !== 'active' || original.audience !== 'holder_only' || node.supersededAt) return;
        if (!hasCompleteStoryEpistemicSourceAuthorization(original)
            || !hasVersionedStoryEpistemicSourceAuthorization(original)) {
            setError('这条记忆的逐来源授权不覆盖当前持有人，不能确认。');
            return;
        }
        const sealedRecallContext = node.storyHolderSealedSummary ? {
            requester: {
                perspective: 'character' as const,
                personId: original.holderPersonId,
                scope: {
                    storyId: original.scope.storyId,
                    generationId: original.scope.generationId,
                    branchId: original.scope.branchId,
                },
            },
            identityLinks: [],
        } : undefined;
        if (node.storyHolderSealedSummary && sealedRecallContext) {
            const [freshForReview, allNodesForReview, boxesForReview] = await Promise.all([
                MemoryNodeDB.getById(node.id),
                MemoryNodeDB.getByCharId(charId),
                EventBoxDB.getByCharId(charId),
            ]);
            const currentBox = boxesForReview.find(box => box.id === node.storyHolderSealedSummary?.eventBoxId);
            if (!freshForReview || !isStoryHolderSealedSummaryCurrent(
                freshForReview, allNodesForReview, currentBox, sealedRecallContext,
            )) {
                setError('摘要的原始来源或事件盒成员已经变化，不能确认；请重新生成并核对。');
                return;
            }
        }
        const isRevised = original.reviewStatus === 'pending_review';
        const confirmed = await requestConfirm({
            title: isRevised ? '确认这条修订后的角色记忆？' : '确认这条角色记忆？',
            message: isRevised
                ? `这条记忆的正文刚刚经过人工修订，旧派生记忆与相关门牌已被隔离。请核对新正文是否仍由下方原始楼层支持。确认后仅保持“持有人可召回”，不会扩大为公开剧情。`
                : `这条记忆由 AI 整理，当前尚未进入角色召回。确认后会标记为已确认，并继续保持“仅持有人可召回”；不会把它改成公开剧情。请先核对正文和下方原始楼层。`,
            confirmText: '核对来源并确认',
            variant: 'warning',
        });
        if (!confirmed) return;
        setSavingReviewId(node.id);
        setError('');
        try {
            const fresh = await MemoryNodeDB.getById(node.id);
            const currentEpistemic = fresh?.epistemic;
            if (!fresh || fresh.charId !== charId || fresh.supersededAt
                || !currentEpistemic || currentEpistemic.id !== original.id
                || !['ai_inferred', 'pending_review'].includes(currentEpistemic.reviewStatus)
                || currentEpistemic.audience !== 'holder_only'
                || currentEpistemic.status !== 'active'
                || !hasCompleteStoryEpistemicSourceAuthorization(currentEpistemic)
                || !hasVersionedStoryEpistemicSourceAuthorization(currentEpistemic)) {
                throw new Error('这条记忆或来源状态已变化，请刷新后重新核对。');
            }
            let updated: MemoryNode | undefined;
            if (fresh.storyHolderSealedSummary && sealedRecallContext) {
                const reviewed = await confirmStoryHolderSealedSummaryReview({
                    summaryNodeId: fresh.id,
                    expectedEpistemicId: currentEpistemic.id,
                    recallContext: sealedRecallContext,
                });
                if (!reviewed.confirmed) {
                    const messages: Record<string, string> = {
                        missing_summary: '封存摘要已不存在。',
                        stale_snapshot: '原始来源或事件盒成员已经变化，请重新生成摘要。',
                        unauthorized_source: '当前持有人已无权核验这条摘要。',
                        review_conflict: '摘要审核状态已变化，请刷新后重试。',
                    };
                    throw new Error(messages[reviewed.reason] || '封存摘要核验失败。');
                }
                updated = reviewed.node;
            } else {
                const updatedEpistemic = {
                    ...currentEpistemic,
                    reviewStatus: 'user_confirmed' as const,
                    updatedAt: Date.now(),
                };
                const result = await MemoryNodeDB.commitGuarded([{
                    snapshot: fresh,
                    patch: { epistemic: updatedEpistemic },
                    check: 'epistemic',
                }]);
                updated = result.written[0];
            }
            if (!updated) throw new Error('这条记忆的知情凭据已变化，请刷新后重新核对。');
            setNodes(previous => previous.map(item => item.id === updated!.id ? updated! : item));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '确认角色记忆失败，请重试。');
        } finally {
            setSavingReviewId(null);
        }
    };

    useEffect(() => {
        if (timelineMode !== 'graph') return;
        let active = true;
        const memberIds = [...new Set(visibleEventBoxes.flatMap(box => [
            ...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : []),
        ]))];
        setGraphLoading(true);
        void MemoryLinkDB.getByNodeIds(memberIds).then(rows => {
            if (!active) return;
            setEventLinks(rows);
        }).catch(reason => {
            if (active) setError(reason instanceof Error ? reason.message : '读取事件关联失败');
        }).finally(() => { if (active) setGraphLoading(false); });
        return () => { active = false; };
    }, [timelineMode, visibleEventBoxes]);

    const addEventRelation = async (sourceBoxId: string, targetBoxId: string, type: LinkType) => {
        const result = await MemoryLinkDB.changeEventBoxRelation(charId, sourceBoxId, targetBoxId, type, 'add');
        if (!result.changed) throw new Error('这两个事件之间已经存在相同方向的关系');
        await refreshGraphData();
    };

    const removeEventRelation = async (sourceBoxId: string, targetBoxId: string, type: LinkType) => {
        const result = await MemoryLinkDB.changeEventBoxRelation(charId, sourceBoxId, targetBoxId, type, 'remove');
        if (!result.changed) throw new Error('没有找到这条关系，可能已经被删除');
        await refreshGraphData();
    };

    const undoEventRelation = async (sourceBoxId: string, auditId: string) => {
        const result = await MemoryLinkDB.undoEventBoxRelation(charId, sourceBoxId, auditId);
        if (!result.undone) throw new Error('这条历史记录不存在或已经撤销');
        await refreshGraphData();
    };

    const moveEventMemory = async (sourceBoxId: string, memoryNodeId: string, targetBoxId: string | null) => {
        const result = await EventBoxDB.moveMemory(charId, sourceBoxId, memoryNodeId, targetBoxId);
        if (!result.changed) throw new Error('记忆成员没有发生变化，请刷新后重试');
        await refreshGraphData();
    };

    const undoEventMemoryMove = async (sourceBoxId: string, auditId: string) => {
        const result = await EventBoxDB.undoMemoryMove(charId, sourceBoxId, auditId);
        if (!result.undone) throw new Error('这条成员修改记录不存在或已经撤销');
        await refreshGraphData();
    };

    const rebuildUnknownSummaryCoverage = async (boxId: string): Promise<boolean> => {
        const box = eventBoxes.find(item => item.id === boxId && item.charId === charId);
        if (!box || !box.summaryNodeId
            || (box.summaryCoveredMemoryIds !== undefined && !(box.summaryCoveredMemoryIds.length === 0 && box.archivedMemoryIds.length > 0))) {
            setError('事件盒摘要覆盖状态已变化，请刷新后重新检查。');
            return false;
        }
        const confirmed = await requestConfirm({
            title: '重建旧摘要并核定成员覆盖范围',
            message: `旧摘要缺少可靠的成员覆盖清单。系统将读取事件盒内全部有效原始成员，并把它们发送给当前配置的记忆整理模型，重新生成摘要和精确覆盖清单。不会移动或删除任何原始记忆；若来源授权不完整或生成失败，旧摘要和成员关系保持不变。`,
            confirmText: '重建摘要',
            cancelText: '取消',
            variant: 'warning',
        });
        if (!confirmed) return false;
        try {
            const llm = resolveMemoryPalaceLlm(readStoredMemoryLightLlm(), readStoredMainApi());
            if (!hasRunnableMemoryPalaceLlm(llm)) throw new Error('请先配置可用的记忆整理模型。');
            const embedding = getEmbeddingConfig();
            if (!embedding) throw new Error('请先配置可用的记忆向量模型，才能重建摘要。');
            await regenerateEventBoxSummary(
                boxId, llm, embedding, charName, undefined, getRemoteVectorConfig(),
            );
            await refreshGraphData();
            setError('');
            return true;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '重建摘要失败；旧摘要与原始成员均已保留。');
            return false;
        }
    };

    const restoreSummaryCoveredMembers = async (
        boxId: string,
        memoryNodeIds: string[],
    ): Promise<boolean> => {
        const box = eventBoxes.find(item => item.id === boxId && item.charId === charId);
        if (!box || !box.summaryNodeId || box.summaryCoveredMemoryIds === undefined
            || memoryNodeIds.length === 0
            || memoryNodeIds.some(id => !box.summaryCoveredMemoryIds!.includes(id))) {
            setError('事件盒摘要覆盖范围已变化或无法核验；请刷新后重新选择。');
            return false;
        }
        const selectedNames = memoryNodeIds.map(id => nodes.find(node => node.id === id)?.content || id);
        const confirmed = await requestConfirm({
            title: '从旧摘要中恢复原始记忆',
            message: `将先重新生成“${box.name}”的摘要，所选 ${memoryNodeIds.length} 条原文不会发送给摘要模型，其余有效成员会发送给当前配置的记忆整理模型。只有摘要成功提交后，所选原文才会解除摘要覆盖并允许拆分。\n\n所选内容：\n${selectedNames.map((value, index) => `${index + 1}. ${value.slice(0, 100)}`).join('\n')}`,
            confirmText: '重建摘要并恢复',
            cancelText: '取消',
            variant: 'warning',
        });
        if (!confirmed) return false;
        try {
            const llm = resolveMemoryPalaceLlm(readStoredMemoryLightLlm(), readStoredMainApi());
            if (!hasRunnableMemoryPalaceLlm(llm)) {
                throw new Error('请先配置可用的记忆整理模型。');
            }
            const embedding = getEmbeddingConfig();
            if (!embedding) throw new Error('请先配置可用的记忆向量模型，才能安全重建摘要。');
            await regenerateEventBoxSummaryExcludingMembers(
                boxId,
                memoryNodeIds,
                llm,
                embedding,
                charName,
                undefined,
                getRemoteVectorConfig(),
            );
            await refreshGraphData();
            setError('');
            return true;
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '重建摘要失败；原摘要与原始成员均已保留。');
            return false;
        }
    };

    const splitEventBoxMembers = async (
        sourceBoxId: string, memoryNodeIds: string[], name?: string, expectedSnapshot?: EventBoxSplitSnapshot,
    ) => {
        const result = await EventBoxDB.splitMembers(charId, sourceBoxId, memoryNodeIds, name, undefined, expectedSnapshot);
        if (!result.changed || !result.targetBox) throw new Error('事件拆分没有写入，请刷新后重试');
        await refreshGraphData();
    };

    const mergeEventBoxes = async (sourceBoxId: string, targetBoxId: string) => {
        const result = await EventBoxDB.mergeBoxes(charId, sourceBoxId, targetBoxId);
        if (!result.changed) throw new Error('事件盒没有可合并成员，或合并前置条件已变化');
        await refreshGraphData();
    };

    const createEventFromUnboxed = async () => {
        if (selectedUnboxedIds.length === 0 || creatingUnboxedBox) return;
        setCreatingUnboxedBox(true);
        setError('');
        try {
            const result = await EventBoxDB.createFromUnboxedMembers(
                charId, selectedUnboxedIds, unboxedBoxName.trim(),
            );
            if (!result.changed || !result.targetBox) throw new Error('未归盒整理没有写入，请刷新后重试');
            await refreshGraphData();
            setSelectedUnboxedIds([]);
            setUnboxedBoxName('');
            setTimelineMode('graph');
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '创建事件盒失败');
        } finally {
            setCreatingUnboxedBox(false);
        }
    };

    const timelineRows = useMemo<TimelineRow[]>(() => storyNodes.flatMap(node =>
        (node.sourceRefs || []).map(source => ({ node, source }))
    ), [storyNodes]);

    const timelineGroups = useMemo<TimelineGroup[]>(() => {
        const groups = new Map<string, TimelineGroup>();
        for (const row of timelineRows) {
            const { node, source } = row;
            const realDate = localDateKey(source.recordedAt);
            const storyDate = source.storyTime?.label?.trim() || '剧情时间未注明';
            const key = timelineMode === 'recorded'
                ? `recorded:${realDate}`
                : `story:${source.storyId}:${source.generationId || 'unclassified'}:${source.branchId}:${storyDate}`;
            const label = timelineMode === 'recorded' ? realDate : storyDate;
            const subLabel = timelineMode === 'recorded'
                ? '现实记录日期'
                : `${node.storyScope?.generationLabel || source.generationId || '世代未分类'} · 分支 ${source.branchId}`;
            const group = groups.get(key) || { key, label, subLabel, rows: [] };
            group.rows.push(row);
            groups.set(key, group);
        }
        const result = [...groups.values()];
        for (const group of result) group.rows.sort((a, b) => a.source.messageId - b.source.messageId);
        return result.sort((a, b) => timelineMode === 'recorded'
            ? b.label.localeCompare(a.label)
            : (a.rows[0]?.source.messageId || 0) - (b.rows[0]?.source.messageId || 0));
    }, [timelineRows, timelineMode]);

    const selectedGroup = timelineGroups.find(group => group.key === selectedTimelineGroup) || null;

    const renderSourceRow = (node: MemoryNode, source: MemorySourceRef, index: number) => (
        <article key={source.branchId + ':' + source.messageId + ':' + index}
            style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: 13, padding: 11, marginBottom: 8 }}>
            <div style={{ fontSize: 12, lineHeight: 1.65, color: '#1e293b', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{node.content}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 12px', marginTop: 8, fontSize: 10, color: '#64748b' }}>
                <span><Clock size={11} style={{ display: 'inline', verticalAlign: '-2px' }} />现实记录：{formatDateTime(source.recordedAt)}</span>
                <span>剧情时间：{source.storyTime?.label || '未注明'}{source.storyTime?.confidence === 'inherited' ? '（沿用锚点）' : ''}</span>
                <span>楼层 #{source.messageId}</span>
            </div>
            <button type="button" onClick={() => onOpenSource(source)}
                style={{ marginTop: 9, border: '1px solid #e0e7ff', borderRadius: 9, background: '#f8faff', color: '#4338ca', padding: '7px 10px', fontSize: 10, fontWeight: 700 }}>
                <LinkSimple size={12} style={{ display: 'inline', verticalAlign: '-2px' }} />打开原始剧情楼层
            </button>
        </article>
    );

    return (
        <div style={panelStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <button type="button" onClick={onBack} aria-label="返回记忆宫殿"
                    style={{ width: 38, height: 38, borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', display: 'grid', placeItems: 'center' }}>
                    <ArrowLeft size={19} />
                </button>
                <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 17, fontWeight: 750 }}>剧情记忆整理器</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>{charName} · 记忆宫殿同步与来源溯源工作台</div>
                </div>
                <button type="button" onClick={onOpenRules}
                    style={{ flexShrink: 0, border: '1px solid #c7d2fe', borderRadius: 10, background: '#eef2ff', color: '#4338ca', padding: '8px 10px', fontSize: 10, fontWeight: 750 }}>
                    记忆整理规范
                </button>
            </div>

            <div style={{ border: '1px solid #c7d2fe', borderRadius: 14, background: '#eef2ff', padding: 12, marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#3730a3', marginBottom: 5 }}>现实时间与剧情时间分开记录</div>
                <div style={{ fontSize: 11, lineHeight: 1.65, color: '#475569' }}>
                    记忆宫殿中的记忆会同步显示在这里。带原文引用的记录可查看剧情楼层；导入的旧记忆或缺少楼层引用的记录会保留在“待关联来源”中，不会被系统猜测剧情日期或原文位置。
                </div>
            </div>

            <section style={{ border: '1px solid #ddd6fe', borderRadius: 13, background: '#faf5ff', padding: 12, marginBottom: 13 }}>
                <div style={{ fontSize: 12, fontWeight: 750, color: '#5b21b6' }}>当前记忆召回范围</div>
                <div style={{ marginTop: 4, fontSize: 10, lineHeight: 1.6, color: '#64748b' }}>
                    选择后默认严格限制在同一故事、世代和当前分支；只有通过来源与分叉截止点核验的祖先分支可被召回。未选择时保留全局召回方式。
                </div>
                <select value={recallScopeKey} onChange={event => {
                    const key = event.target.value;
                    setRecallScopeKey(key);
                    const scope = availableRecallScopes.find(([candidate]) => candidate === key)?.[1];
                    void onSaveRecallScope(scope);
                }} aria-label="设置当前记忆召回范围"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 10, border: '1px solid #ddd6fe', background: '#fff', fontSize: 11, marginTop: 9 }}>
                    <option value="all">全局记忆（不限制世代）</option>
                    {availableRecallScopes.map(([key, scope]) => (
                        <option key={key} value={key}>
                            {(scope.storyLabel || scope.storyId)} · {(scope.generationLabel || scope.generationId)} · {scope.branchId}
                        </option>
                    ))}
                </select>
                {activeRecallScope && <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 10, fontSize: 11, color: '#475569', lineHeight: 1.5 }}>
                    <input
                        type="checkbox"
                        checked={activeRecallScope.sharedWorldlines === true}
                        onChange={event => {
                            void Promise.resolve(onSaveRecallScope({
                                ...activeRecallScope,
                                sharedWorldlines: event.target.checked,
                            })).catch(reason => setError(reason instanceof Error ? reason.message : '保存跨世界线共享设置失败'));
                        }}
                        style={{ marginTop: 2 }}
                    />
                    <span>
                        明确允许同一故事内跨世代 / 分支共享
                        <span style={{ display: 'block', color: '#94a3b8', fontSize: 10 }}>
                            开启后会放宽当前世代和分支限制；不同故事仍然隔离，祖先分支仍须通过分叉来源核验。
                        </span>
                    </span>
                </label>}
                {activeRecallScope && <div style={{ marginTop: 7, fontSize: 10, color: '#6d28d9' }}>
                    当前锁定：{activeRecallScope.generationLabel || activeRecallScope.generationId} · {activeRecallScope.storyLabel || activeRecallScope.storyId}
                </div>}
            </section>

            <input value={query} onChange={event => setQuery(event.target.value)}
                placeholder="搜索记忆内容、剧情日期或分支 ID" aria-label="搜索剧情记忆"
                style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 11, border: '1px solid #cbd5e1', background: '#fff', fontSize: 13, marginBottom: 8 }} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                <select value={branchFilter} onChange={event => setBranchFilter(event.target.value)} aria-label="按剧情分支筛选"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 12 }}>
                    <option value="all">全部剧情分支</option>
                    {availableBranches.map(id => <option key={id} value={id}>分支 {id}</option>)}
                </select>
                <select value={generationFilter} onChange={event => setGenerationFilter(event.target.value)} aria-label="按故事世代筛选"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 12 }}>
                    <option value="all">全部世代</option>
                    <option value="unclassified">待确认世代</option>
                    {availableGenerations.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
            </div>

            <div style={{ display: 'flex', gap: 6, marginBottom: 12, padding: 4, borderRadius: 12, background: '#e2e8f0' }}>
                {([
                    ['list', '记忆列表'],
                    ['unboxed', `未归盒审计（${unboxedAuditNodes.length}）`],
                    ['sealed', '角色专属封存摘要'],
                    ['recorded', '现实时间轴'],
                    ['story', '剧情时间轴'],
                    ['graph', '事件关系图'],
                ] as const).map(([mode, label]) => (
                    <button key={mode} type="button" onClick={() => { setTimelineMode(mode); setSelectedTimelineGroup(null); }}
                        style={{ flex: 1, border: 0, borderRadius: 9, padding: '9px 6px', background: timelineMode === mode ? '#fff' : 'transparent', color: timelineMode === mode ? '#4338ca' : '#64748b', fontSize: 11, fontWeight: 700 }}>
                        {label}
                    </button>
                ))}
            </div>

            {loading ? (
                <div role="status" style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 12 }}>正在读取记忆宫殿记忆与剧情来源…</div>
            ) : (memoryReloadError || error) ? (
                <div role="alert" style={{ padding: 18, borderRadius: 12, background: '#fff1f2', color: '#be123c', fontSize: 12 }}>{memoryReloadError || error}</div>
            ) : timelineMode === 'graph' ? (
                visibleEventBoxes.length === 0 ? (
                    <div style={{ padding: 28, textAlign: 'center', border: '1px solid #e2e8f0', borderRadius: 13, background: '#fff', color: '#64748b', fontSize: 12 }}>
                        当前筛选范围内没有事件盒。导入的事件盒会保留在这里；若其成员缺少剧情来源引用，详情中会标明来源待核对。
                    </div>
                ) : (
                    <>
                        {graphLoading && <div role="status" style={{ padding: 8, color: '#64748b', fontSize: 10 }}>正在读取事件盒之间的记忆关联…</div>}
                        <MemoryEventGraphPanel
                            boxes={visibleEventBoxes}
                            memories={graphNodes}
                            links={eventLinks}
                            onOpenSource={onOpenSource}
                            onAddRelation={addEventRelation}
                            onRemoveRelation={removeEventRelation}
                            onUndoRelation={undoEventRelation}
                            onMoveMemory={moveEventMemory}
                            onSplitMembers={splitEventBoxMembers}
                            onMergeBoxes={mergeEventBoxes}
                            onUndoMemoryMove={undoEventMemoryMove}
                            onRestoreCoveredMembers={restoreSummaryCoveredMembers}
                            onRebuildSummaryCoverage={rebuildUnknownSummaryCoverage}
                        />
                    </>
                )
            ) : timelineMode === 'unboxed' ? (
                <section>
                    <div style={{ padding: 11, border: '1px solid #dbeafe', borderRadius: 12, background: '#eff6ff', marginBottom: 10 }}>
                        <div style={{ fontSize: 11, fontWeight: 750, color: '#1e3a8a' }}>未归盒记忆审计</div>
                        <div style={{ marginTop: 4, fontSize: 10, lineHeight: 1.6, color: '#475569' }}>
                            这里只列出没有 eventBoxId、也没有出现在任何事件盒成员列表中的有效记忆。系统不会根据相似度自动归盒；选择同一事件的成员并明确确认后，才会创建新事件盒。已经存在成员索引冲突的记录会单独列出，不允许当作未归盒节点处理。
                        </div>
                        <div style={{ marginTop: 6, fontSize: 9, color: '#1e40af' }}>
                            当前筛选：{unboxedAuditNodes.length} 条未归盒记忆 · {unboxedSourceReviewCount} 条仍需核验原始剧情来源 · {inconsistentMembershipNodes.length} 条成员索引冲突 · {legacyStoryScopeReviewNodes.length} 条旧剧情范围未核验并已从普通召回隔离
                        </div>
                        {boxedLegacyStoryScopeReviewNodes.length > 0 && (
                            <section style={{ marginTop: 10, padding: 10, border: '1px solid #fbbf24', borderRadius: 10, background: '#fffbeb' }}>
                                <div style={{ fontSize: 10, fontWeight: 750, color: '#92400e' }}>已归盒但旧剧情范围未核验（普通召回已隔离）</div>
                                <div style={{ marginTop: 4, fontSize: 9, color: '#92400e', lineHeight: 1.5 }}>
                                    这些记录带有明确的旧剧情标记，但缺少可核验的 Story / Generation / Branch 来源。系统不会把它们当作普通记忆；请逐条核对来源，或明确确认它是普通记忆。
                                </div>
                                {boxedLegacyStoryScopeReviewNodes.map(node => (
                                    <div key={node.id} style={{ marginTop: 7, padding: 8, border: '1px solid #fde68a', borderRadius: 8, background: '#fff' }}>
                                        <div style={{ fontSize: 9, fontWeight: 700, color: '#334155' }}>{node.content.slice(0, 180)}</div>
                                        <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>{node.tags.join(' · ') || '无标签'} · {node.eventBoxId || '成员索引待核'}</div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                                            <button type="button" onClick={() => { setTimelineMode('list'); void loadLegacySourceReview(node); }}
                                                style={{ border: '1px solid #f59e0b', borderRadius: 6, padding: '4px 7px', fontSize: 8, color: '#92400e' }}>
                                                核验剧情来源
                                            </button>
                                            <button type="button" onClick={() => void confirmLegacyStoryScopeAsGeneral(node)}
                                                style={{ border: '1px solid #cbd5e1', borderRadius: 6, padding: '4px 7px', fontSize: 8, color: '#475569' }}>
                                                确认这是普通记忆
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </section>
                        )}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                            {unboxedOriginCounts.map(([origin, count]) => (
                                <span key={origin} style={{ border: '1px solid #bfdbfe', borderRadius: 7, padding: '4px 7px', background: '#fff', color: '#1e40af', fontSize: 9 }}>
                                    {origin} · {count}
                                </span>
                            ))}
                        </div>
                    </div>

                    {inconsistentMembershipNodes.length > 0 && (
                        <div style={{ marginBottom: 10, border: '1px solid #fcd34d', borderRadius: 10, background: '#fffbeb', padding: 10 }}>
                            <div style={{ fontSize: 10, fontWeight: 750, color: '#92400e' }}>
                                成员索引冲突（{inconsistentMembershipNodes.length}）
                            </div>
                            <div style={{ marginTop: 4, fontSize: 9, lineHeight: 1.55, color: '#92400e' }}>
                                这些节点的 eventBoxId 与盒子成员列表不一致，或同时出现在多个事件盒中。它们不会进入下面的批量归盒操作，必须先按成员历史和盒子覆盖范围人工修复。
                            </div>
                            {inconsistentMembershipNodes.slice(0, 30).map(node => (
                                <div key={node.id} style={{ marginTop: 6, borderTop: '1px solid #fde68a', paddingTop: 6 }}>
                                    <div style={{ fontSize: 9, color: '#78350f' }}>{node.id} · {node.eventBoxId || '节点未记录盒子 ID'}</div>
                                    <div style={{ marginTop: 2, fontSize: 9, color: '#57534e', whiteSpace: 'pre-wrap' }}>{node.content.slice(0, 180)}</div>
                                    <button type="button" onClick={() => onEdit(node)}
                                        style={{ marginTop: 4, border: '1px solid #fcd34d', borderRadius: 6, padding: '4px 7px', background: '#fff', color: '#92400e', fontSize: 8 }}>
                                        查看/编辑节点
                                    </button>
                                </div>
                            ))}
                            {inconsistentMembershipNodes.length > 30 && (
                                <div style={{ marginTop: 5, fontSize: 8, color: '#92400e' }}>仅显示前 30 条，请先按筛选条件缩小范围。</div>
                            )}
                        </div>
                    )}

                    <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff', padding: 10, marginBottom: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <strong style={{ fontSize: 10, color: '#334155' }}>人工选择一个新事件</strong>
                            <span style={{ fontSize: 9, color: '#64748b' }}>{selectedUnboxedIds.length} 条已选</span>
                        </div>
                        <input value={unboxedBoxName} onChange={event => setUnboxedBoxName(event.target.value)}
                            disabled={creatingUnboxedBox}
                            placeholder="新事件名称（可留空，系统只使用中性默认名）"
                            aria-label="新事件名称"
                            style={{ width: '100%', boxSizing: 'border-box', marginTop: 7, border: '1px solid #e2e8f0', borderRadius: 7, padding: '7px 8px', fontSize: 9 }} />
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                            <button type="button" disabled={creatingUnboxedBox || selectedUnboxedIds.length === 0}
                                onClick={() => void createEventFromUnboxed()}
                                style={{ border: '1px solid #93c5fd', borderRadius: 7, padding: '7px 9px', background: '#eff6ff', color: '#1d4ed8', fontSize: 9, fontWeight: 750 }}>
                                {creatingUnboxedBox ? '正在核验并创建…' : '确认创建事件盒'}
                            </button>
                            <button type="button" disabled={creatingUnboxedBox || selectedUnboxedIds.length === 0}
                                onClick={() => setSelectedUnboxedIds([])}
                                style={{ border: '1px solid #e2e8f0', borderRadius: 7, padding: '7px 9px', background: '#fff', color: '#64748b', fontSize: 9 }}>
                                清空选择
                            </button>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 8, lineHeight: 1.5, color: '#64748b' }}>
                            数据库会在事务中再次校验每条记忆仍未归盒、未归档、未失效，且选择范围一致。成功后每条成员都会有可逐条撤销的归盒记录；撤销时必须按相反顺序。
                        </div>
                    </div>

                    {unboxedAuditNodes.length === 0 ? (
                        <div style={{ padding: 24, textAlign: 'center', border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff', color: '#64748b', fontSize: 10 }}>
                            当前筛选范围内没有真正未归盒的有效记忆。
                        </div>
                    ) : (
                        <div style={{ display: 'grid', gap: 7 }}>
                            {unboxedAuditNodes.map(node => (
                                <article key={node.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff', padding: 9 }}>
                                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                        <input type="checkbox"
                                            checked={selectedUnboxedIds.includes(node.id)}
                                            disabled={creatingUnboxedBox
                                                || ['invalid', 'legacy_story_unresolved'].includes(resolveMemoryNodeStoryScopeForGrouping(node).status)
                                                || (selectedUnboxedIds.length > 0
                                                    && (() => {
                                                        const first = nodes.find(item => item.id === selectedUnboxedIds[0]);
                                                        if (!first) return false;
                                                        const key = (item: MemoryNode) => {
                                                            const resolution = resolveMemoryNodeStoryScopeForGrouping(item);
                                                            if (resolution.status === 'invalid' || resolution.status === 'legacy_story_unresolved') return '';
                                                            return resolution.status === 'resolved'
                                                                ? JSON.stringify([resolution.scope.storyId, resolution.scope.generationId, resolution.scope.branchId])
                                                                : 'unclassified';
                                                        };
                                                        return key(node) !== key(first);
                                                    })())}
                                            onChange={event => setSelectedUnboxedIds(current => event.target.checked
                                                ? [...current, node.id]
                                                : current.filter(id => id !== node.id))}
                                            aria-label={`选择记忆 ${node.id}`}
                                        />
                                        <div style={{ minWidth: 0, flex: 1 }}>
                                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                                <strong style={{ fontSize: 9, color: '#334155' }}>{node.origin || '旧来源未标记'} · {node.room}</strong>
                                                <span style={{ fontSize: 8, color: '#64748b' }}>{formatDateTime(node.createdAt)}</span>
                                            </div>
                                            <div style={{ marginTop: 4, fontSize: 10, lineHeight: 1.55, color: '#334155', whiteSpace: 'pre-wrap' }}>{node.content}</div>
                                            <div style={{ marginTop: 4, fontSize: 8, color: '#64748b' }}>
                                                {node.id} · {node.tags?.join('、') || '无标签'}
                                                {' · '}衍生父节点 {node.sourceId || node.derivedFromMemoryIds?.join('、') || '无显式来源链'}
                                                {' · '}人工来源审核 {(node.sourceReviewHistory || []).length} 条
                                            </div>
                                            <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                                整理规范：{organizerPromptRevisionLabel(node.organizerPromptRevision)}
                                            </div>
                                            {node.sourceRefs?.length ? (
                                                <div style={{ marginTop: 4, fontSize: 8, color: '#92400e' }}>
                                                    已有来源引用但未归盒；不会因归盒操作而改写来源范围。
                                                </div>
                                            ) : (
                                                <div style={{ marginTop: 4, fontSize: 8, color: '#92400e' }}>
                                                    原文来源未建立；归盒只记录事件归属，不会自动填充剧情消息 ID。
                                                </div>
                                            )}
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 6 }}>
                                                <button type="button" onClick={() => onEdit(node)}
                                                    style={{ border: '1px solid #e2e8f0', borderRadius: 6, padding: '4px 7px', background: '#fff', color: '#475569', fontSize: 8 }}>
                                                    打开记忆
                                                </button>
                                                {needsLegacyMemorySourceReview(node) && (
                                                    <button type="button" onClick={() => {
                                                        setTimelineMode('list');
                                                        void loadLegacySourceReview(node);
                                                    }}
                                                        style={{ border: '1px solid #fcd34d', borderRadius: 6, padding: '4px 7px', background: '#fffbeb', color: '#92400e', fontSize: 8 }}>
                                                        核验原始剧情来源
                                                    </button>
                                                )}
                                                {isLegacyStoryScopeUnverified(node) && (
                                                    <button type="button" onClick={() => void confirmLegacyStoryScopeAsGeneral(node)}
                                                        style={{ border: '1px solid #cbd5e1', borderRadius: 6, padding: '4px 7px', background: '#fff', color: '#475569', fontSize: 8 }}>
                                                        确认这是普通记忆
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            ) : timelineMode === 'sealed' ? (
                sealedSummaryNodes.length === 0 ? (
                    <>
                    <StoryHolderSealedSummaryGenerator charId={charId} charName={charName} nodes={nodes} eventBoxes={eventBoxes} />
                    <div style={{ padding: 28, borderRadius: 14, background: '#fff', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>当前没有角色专属封存摘要</div>
                        <div style={{ marginTop: 6, fontSize: 10, lineHeight: 1.6, color: '#64748b' }}>
                            当一个剧情事件盒的所有原始成员都具有完整且属于同一持有人的知情授权时，系统才会生成角色专属摘要。生成后默认等待人工核对，不会直接公开给其他角色或全局记忆。
                        </div>
                    </div>
                    </>
                ) : (
                    <section>
                        <StoryHolderSealedSummaryGenerator charId={charId} charName={charName} nodes={nodes} eventBoxes={eventBoxes} />
                        <div style={{ marginBottom: 9, fontSize: 10, lineHeight: 1.6, color: '#64748b' }}>
                            这里只显示已封存在持有人私有范围内的摘要。正文修订、来源楼层变更或派生父节点失效时，摘要会退出召回；原始成员仍保留在事件盒中。
                        </div>
                        {sealedSummaryNodes.map(node => {
                            const epistemic = node.epistemic!;
                            const parents = (node.derivedFromMemoryIds || [])
                                .map(id => nodes.find(candidate => candidate.id === id))
                                .filter((candidate): candidate is MemoryNode => Boolean(candidate));
                            const pending = epistemic.reviewStatus === 'ai_inferred' || epistemic.reviewStatus === 'pending_review';
                            return (
                                <article key={node.id} style={{ marginBottom: 10, border: '1px solid #cbd5e1', borderRadius: 13, background: '#fff', padding: 12 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                        <strong style={{ fontSize: 11, color: '#1e293b' }}>{node.tags?.find(tag => tag.startsWith('EventBox:'))?.slice(8) || '事件盒封存摘要'}</strong>
                                        <span style={{ fontSize: 9, color: pending ? '#92400e' : '#166534' }}>
                                            {pending ? '待人工确认' : epistemic.reviewStatus === 'user_confirmed' ? '已确认' : epistemic.reviewStatus}
                                        </span>
                                    </div>
                                    <div style={{ marginTop: 4, fontSize: 9, color: '#64748b' }}>
                                        仅持有人可召回 · holder {epistemic.holderPersonId}
                                        {' · '}{epistemic.acquisition}
                                        {' · '}{formatDateTime(node.createdAt)}
                                    </div>
                                    <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                        整理规范：{organizerPromptRevisionLabel(node.organizerPromptRevision)}
                                    </div>
                                    {node.storyScope && (
                                        <div style={{ marginTop: 4, fontSize: 9, color: '#6d28d9' }}>
                                            {node.storyScope.storyLabel || node.storyScope.storyId}
                                            {' · '}{node.storyScope.generationLabel || node.storyScope.generationId}
                                            {' · '}{node.storyScope.branchId}
                                        </div>
                                    )}
                                    <div style={{ marginTop: 8, fontSize: 11, lineHeight: 1.7, color: '#334155', whiteSpace: 'pre-wrap' }}>{node.content}</div>
                                    <div style={{ marginTop: 9, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                                        <div style={{ fontSize: 9, fontWeight: 750, color: '#475569' }}>原始剧情来源（{node.sourceRefs?.length || 0}）</div>
                                        {(node.sourceRefs || []).map((source, index) => (
                                            <button key={index} type="button" onClick={() => onOpenSource(source)}
                                                style={{ display: 'block', marginTop: 5, textAlign: 'left', border: '1px solid #e0e7ff', borderRadius: 7, padding: '6px 8px', background: '#fff', color: '#4338ca', fontSize: 9, width: '100%' }}>
                                                {source.storyTime?.label || '剧情时间未标记'}
                                                {' · '}{source.branchId} · 楼层 #{source.messageId}
                                                {' · '}{source.originConfidence === 'stable' ? '稳定来源' : '旧来源待核'}
                                                {source.sourceRevision ? ` · revision ${source.sourceRevision}` : ' · revision 未记录'}
                                            </button>
                                        ))}
                                    </div>
                                    <div style={{ marginTop: 9, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                                        <div style={{ fontSize: 9, fontWeight: 750, color: '#475569' }}>派生自原始成员（{node.derivedFromMemoryIds?.length || 0}）</div>
                                        {parents.length === 0 ? (
                                            <p style={{ marginTop: 4, fontSize: 9, color: '#92400e' }}>未能载入父节点；该摘要不会因为父节点缺失而被视为来源完整。</p>
                                        ) : (
                                            <div style={{ marginTop: 5, display: 'grid', gap: 5 }}>
                                                {parents.map(parent => (
                                                    <div key={parent.id} style={{ border: '1px solid #e2e8f0', borderRadius: 7, padding: 7, background: '#fafafa' }}>
                                                        <div style={{ fontSize: 8, color: '#64748b' }}>{parent.id} · {parent.origin || '来源类型未标记'}</div>
                                                        <div style={{ marginTop: 3, fontSize: 9, color: '#334155', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{parent.content}</div>
                                                        <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                                            {parent.sourceRefs?.length || 0} 条楼层引用 · {parent.epistemic?.audience || '缺少知情记录'}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    {pending && (
                                        <div style={{ marginTop: 9, border: '1px solid #fde68a', borderRadius: 9, background: '#fffbeb', padding: 9 }}>
                                            <div style={{ fontSize: 9, lineHeight: 1.55, color: '#92400e' }}>
                                                AI 整理后的私有摘要尚未进入角色召回。确认前请核对所有原始来源与父节点；确认后仍只允许此持有人召回。
                                            </div>
                                            <button type="button" disabled={savingReviewId === node.id}
                                                onClick={() => void confirmEpistemicReview(node)}
                                                style={{ marginTop: 7, border: '1px solid #f59e0b', borderRadius: 7, padding: '6px 9px', background: '#fff', color: '#92400e', fontSize: 9, fontWeight: 750 }}>
                                                {savingReviewId === node.id ? '正在核对…' : '核对来源并允许持有人召回'}
                                            </button>
                                        </div>
                                    )}
                                    {(node.revisionHistory || []).length > 0 && (
                                        <details style={{ marginTop: 9, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                                            <summary style={{ cursor: 'pointer', fontSize: 9, fontWeight: 700, color: '#475569' }}>
                                                摘要正文修订历史（{node.revisionHistory?.length || 0}）
                                            </summary>
                                            {node.revisionHistory?.slice().reverse().map((revision, index) => (
                                                <div key={index} style={{ marginTop: 6, border: '1px solid #e2e8f0', borderRadius: 7, padding: 7 }}>
                                                    <div style={{ fontSize: 9, lineHeight: 1.5, whiteSpace: 'pre-wrap', color: '#475569' }}>{revision.content}</div>
                                                    <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>{formatDateTime(revision.at)} · {revision.sourceRefs?.length || 0} 条旧来源</div>
                                                </div>
                                            ))}
                                        </details>
                                    )}
                                </article>
                            );
                        })}
                    </section>
                )
            ) : timelineMode === 'list' ? (
                storyNodes.length === 0 && unlinkedNodes.length === 0 ? (
                    <div style={{ padding: 28, borderRadius: 14, background: '#fff', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                        <div style={{ fontSize: 13, fontWeight: 650, color: '#334155' }}>{query ? '没有匹配的剧情记忆' : '还没有带来源引用的剧情记忆'}</div>
                        <div style={{ marginTop: 6, fontSize: 11, lineHeight: 1.6, color: '#94a3b8' }}>
                            新版从剧情事件盒转入记忆宫殿的内容会记录原始楼层。旧版记录只有在能够确认来源时才会补充，不会猜测。
                        </div>
                    </div>
                ) : (
                    <>
                        {storyNodes.length > 0 && <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>找到 {storyNodes.length} 条有来源的剧情记忆</div>}
                        {storyNodes.map(node => (
                            <article key={node.id} style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: 14, padding: 12, marginBottom: 10 }}>
                                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                    <div style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.65, color: '#1e293b', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{node.content}</div>
                                    <button type="button" onClick={() => onEdit(node)} aria-label="编辑这条记忆"
                                        style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', color: '#475569', fontSize: 10, cursor: 'pointer' }}>
                                        <PencilSimple size={12} /> 编辑
                                    </button>
                                </div>
                                {node.storyScope && <div style={{ marginTop: 7, fontSize: 10, color: '#6d28d9' }}>
                                            {node.storyScope.generationLabel || node.storyScope.generationId} · {node.storyScope.storyLabel || node.storyScope.storyId}
                                            {node.storyScope.confidence === 'source_verified' && <span style={{ color: '#15803d', marginLeft: 5 }}>已按原文来源自动关联世代</span>}
                                        </div>}
                                {node.epistemic && ['ai_inferred', 'pending_review'].includes(node.epistemic.reviewStatus)
                                    && node.epistemic.audience === 'holder_only' && (
                                    <div style={{ marginTop: 9, border: '1px solid #fde68a', borderRadius: 10, background: '#fffbeb', padding: 9 }}>
                                        <div style={{ fontSize: 10, lineHeight: 1.6, color: '#92400e' }}>
                                            {node.epistemic.reviewStatus === 'pending_review'
                                                ? '正文已修订 · 等待重新核对来源。确认后仅持有人可召回，不会扩大为公开剧情。'
                                                : `AI 整理 · 待确认。确认后仅 ${charName} 可召回，不会扩大为公开剧情。`}
                                        </div>
                                        <button type="button" disabled={savingReviewId === node.id}
                                            onClick={() => void confirmEpistemicReview(node)}
                                            style={{ marginTop: 7, minHeight: 34, border: '1px solid #d97706', borderRadius: 8, background: '#fff', color: '#92400e', padding: '6px 9px', fontSize: 10, fontWeight: 700, opacity: savingReviewId === node.id ? 0.55 : 1 }}>
                                            {savingReviewId === node.id ? '保存中…' : '核对来源并确认角色知情'}
                                        </button>
                                    </div>
                                )}
                                <div style={{ fontSize: 10, color: '#64748b', marginTop: 8 }}>角色记忆日期（用户指定）：{formatDateTime(node.createdAt)}</div>
                                <div style={{ fontSize: 9, color: '#64748b', marginTop: 3 }}>
                                    整理规范：{organizerPromptRevisionLabel(node.organizerPromptRevision)}
                                </div>
                                <div style={{ borderTop: '1px solid #f1f5f9', marginTop: 10, paddingTop: 9 }}>
                                    {(node.sourceRefs || []).map((source, index) => (
                                        <button key={source.branchId + ':' + source.messageId + ':' + index} type="button" onClick={() => onOpenSource(source)}
                                            style={{ display: 'block', width: '100%', textAlign: 'left', border: '1px solid #e0e7ff', background: '#f8faff', borderRadius: 10, padding: 10, marginTop: index ? 7 : 0, cursor: 'pointer' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#4338ca', fontSize: 11, fontWeight: 700 }}>
                                                <LinkSimple size={13} /> 查看原始剧情楼层
                                            </div>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 12px', marginTop: 6, color: '#475569', fontSize: 10 }}>
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><GitBranch size={12} />分支 {source.branchId}</span>
                                                <span>当前楼层 #{source.messageId}</span>
                                                {source.originConfidence === 'stable'
                                                    ? <span>原始楼层 #{source.originMessageId}</span>
                                                    : <span style={{ color: '#b45309' }}>原始楼层未验证（旧数据仅能定位当前分支）</span>}
                                                {source.originBranchId && source.originBranchId !== source.branchId && <span>源分支 {source.originBranchId}</span>}
                                            </div>
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px 12px', marginTop: 5, fontSize: 10, color: '#64748b' }}>
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={12} />记录时间：{formatDateTime(source.recordedAt)}</span>
                                                {source.storyTime && <span>故事时间：{source.storyTime.label}{source.storyTime.confidence === 'inherited' ? '（沿用锚点）' : ''}</span>}
                                            </div>
                                        </button>
                                    ))}
                                </div>
                                <button type="button"
                                    disabled={Boolean(savingReviewId)}
                                    onClick={() => {
                                        if (expandedSourceReviewId === node.id) setExpandedSourceReviewId(null);
                                        else void loadLegacySourceReview(node);
                                    }}
                                    style={{ marginTop: 8, width: '100%', border: '1px solid #d6b76b', borderRadius: 8, padding: '7px 9px', background: '#fffdf5', color: '#92400e', fontSize: 9, fontWeight: 700, textAlign: 'left' }}>
                                    {expandedSourceReviewId === node.id ? '收起来源核验' : '核验 / 补充其他原始来源'}
                                </button>
                                {expandedSourceReviewId === node.id && (
                                    <div style={{ marginTop: 7, padding: 8, border: '1px solid #f1e0b5', borderRadius: 9, background: '#fffefa' }}>
                                        <div style={{ fontSize: 9, color: '#78350f', lineHeight: 1.5 }}>
                                            可为同一条记忆追加多个原始楼层；每条来源仍须逐条核验，且必须属于当前已确认的同一故事、世代与分支。候选排序不代表来源证明。
                                        </div>
                                        <div style={{ display: 'flex', gap: 6, marginTop: 7 }}>
                                            <input value={manualSourceMessageId}
                                                onChange={event => setManualSourceMessageId(event.target.value.replace(/[^0-9]/g, ''))}
                                                inputMode="numeric" placeholder="手动输入原始剧情消息 ID"
                                                aria-label="手动输入其他原始剧情消息 ID"
                                                style={{ flex: 1, minWidth: 0, border: '1px solid #e2e8f0', borderRadius: 7, padding: '6px 8px', fontSize: 9 }} />
                                            <button type="button" disabled={!manualSourceMessageId || sourceReviewLoadingId === node.id}
                                                onClick={() => {
                                                    const id = Number(manualSourceMessageId);
                                                    if (Number.isSafeInteger(id) && id > 0) void loadLegacySourceReview(node, id);
                                                }}
                                                style={{ border: '1px solid #d6b76b', borderRadius: 7, padding: '6px 9px', background: '#fff', color: '#92400e', fontSize: 9, fontWeight: 700 }}>
                                                按 ID 查找
                                            </button>
                                        </div>
                                        {sourceReviewLoadingId === node.id ? (
                                            <div style={{ marginTop: 7, fontSize: 9, color: '#64748b' }}>正在核对来源…</div>
                                        ) : sourceReviewViews[node.id]?.items.length ? (
                                            <div style={{ marginTop: 7, display: 'grid', gap: 6 }}>
                                                {sourceReviewViews[node.id].items.map(item => {
                                                    const centralId = item.pairEvidence?.centralMessageId
                                                        ?? item.centralMessageEvidence?.centralMessageId
                                                        ?? item.centralMessageId;
                                                    const central = centralId ? sourceReviewViews[node.id].centralById.get(centralId) : undefined;
                                                    const mirror = item.mirrorMessageId ? sourceReviewViews[node.id].mirrorById.get(item.mirrorMessageId) : undefined;
                                                    const verified = item.pairStatus === 'exact_pair_verified' || item.pairStatus === 'central_message_verified';
                                                    const confirmed = (node.sourceReviewHistory || []).some(record =>
                                                        record.centralMessageId === centralId
                                                        && (record.decision === 'source_confirmed' || record.decision === 'scope_confirmed'));
                                                    return (
                                                        <div key={item.mirrorMessageId ? `mirror:${item.mirrorMessageId}` : `central:${item.centralMessageId}`}
                                                            style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 7, background: '#fff' }}>
                                                            <div style={{ fontSize: 9, color: '#334155', fontWeight: 700 }}>
                                                                {central?.metadata?.theaterId || mirror?.metadata?.theaterId || '剧场未知'} · 中央楼层 #{centralId || '未知'}
                                                            </div>
                                                            <div style={{ marginTop: 3, fontSize: 9, color: '#64748b', whiteSpace: 'pre-wrap' }}>
                                                                {central?.content || mirror?.content || '原文内容不可用'}
                                                            </div>
                                                            {confirmed ? (
                                                                <div style={{ marginTop: 5, fontSize: 8, color: '#166534' }}>该来源已有人工确认记录</div>
                                                            ) : (
                                                                <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
                                                                    <button type="button" disabled={!verified || savingReviewId === node.id}
                                                                        onClick={() => void decideLegacySourceCandidate(node, item, 'confirm_source')}
                                                                        style={{ border: '1px solid #86efac', borderRadius: 6, padding: '4px 7px', background: '#f0fdf4', color: '#166534', fontSize: 8 }}>
                                                                        确认来源
                                                                    </button>
                                                                    <button type="button" disabled={savingReviewId === node.id}
                                                                        onClick={() => void decideLegacySourceCandidate(node, item, 'reject_source')}
                                                                        style={{ border: '1px solid #fecaca', borderRadius: 6, padding: '4px 7px', background: '#fff', color: '#b91c1c', fontSize: 8 }}>
                                                                        排除
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : sourceReviewViews[node.id] ? (
                                            <div style={{ marginTop: 7, fontSize: 9, color: '#92400e' }}>没有新的候选来源；原有引用保持不变。</div>
                                        ) : null}
                                        {(() => {
                                            const currentFingerprint = buildLegacyMemorySourceCandidateFingerprint(node);
                                            const pendingScope = latestSourceReviewRecords(node)
                                                .find(record => record.decision === 'source_confirmed'
                                                    && record.scopeStatus === 'unresolved'
                                                    && record.memorySnapshotFingerprint === currentFingerprint);
                                            if (!pendingScope) return null;
                                            const sourceEntry = storyEntries.find(item => item.id === pendingScope.sourceTheaterId);
                                            const hasConfirmedIdentity = Boolean(sourceEntry?.memoryIdentity?.storyId && sourceEntry.memoryIdentity.generationId);
                                            return (
                                                <div style={{ marginTop: 8, padding: 8, border: '1px solid #bfdbfe', borderRadius: 8, background: '#eff6ff' }}>
                                                    <div style={{ fontSize: 9, color: '#1e40af', lineHeight: 1.5 }}>
                                                        已确认中央消息来源；仍需单独确认它属于当前记忆的故事、世代和分支。
                                                    </div>
                                                    <button type="button" disabled={!hasConfirmedIdentity || savingReviewId === node.id}
                                                        onClick={() => void confirmLegacySourceScope(node, pendingScope)}
                                                        style={{ marginTop: 6, border: '1px solid #93c5fd', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#1d4ed8', fontSize: 9, fontWeight: 700 }}>
                                                        {hasConfirmedIdentity ? '确认并追加这条来源' : '剧场身份未确认，暂不能追加'}
                                                    </button>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                )}
                                {(node.sourceReviewHistory || []).length > 0 && (
                                    <details style={{ marginTop: 9, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                                        <summary style={{ cursor: 'pointer', fontSize: 10, fontWeight: 700, color: '#475569' }}>
                                            历史来源审核决定（{node.sourceReviewHistory?.length || 0}）
                                        </summary>
                                        <div style={{ marginTop: 7, display: 'grid', gap: 6 }}>
                                            {node.sourceReviewHistory?.slice().reverse().map((review, index) => (
                                                <div key={index} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 8, background: '#fafafa' }}>
                                                    <div style={{ fontSize: 9, color: '#475569' }}>
                                                        {formatDateTime(review.at)} · {review.decision === 'source_confirmed' ? '消息来源人工确认'
                                                            : review.decision === 'scope_confirmed' ? 'Story / Generation / Branch 人工确认'
                                                                : review.decision === 'source_rejected' ? '排除候选来源' : '暂缓审核'}
                                                        {' · '}{review.sourceTheaterId || '剧场未知'}
                                                        {review.centralMessageId ? ` · 中央楼层 #${review.centralMessageId}` : ''}
                                                    </div>
                                                    <div style={{ marginTop: 3, fontSize: 9, color: '#64748b' }}>
                                                        {review.pairStatus === 'exact_pair_verified' ? '镜像与中央楼层精确配对'
                                                            : review.pairStatus === 'central_message_verified' ? '中央楼层唯一定位' : '消息配对待核验'}
                                                        {' · '}{review.scopeStatus === 'user_confirmed' ? '剧情范围已确认' : '剧情范围仍未确认'}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </details>
                                )}
                                {(node.revisionHistory || []).length > 0 && (
                                    <details style={{ marginTop: 10, borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
                                        <summary style={{ cursor: 'pointer', fontSize: 10, fontWeight: 700, color: '#475569' }}>
                                            正文修订历史（{node.revisionHistory?.length || 0}）
                                        </summary>
                                        <div style={{ marginTop: 7, display: 'grid', gap: 7 }}>
                                            {node.revisionHistory?.slice().reverse().map((revision, index) => (
                                                <div key={index} style={{ border: '1px solid #e2e8f0', borderRadius: 9, padding: 8, background: '#fafafa' }}>
                                                    <div style={{ fontSize: 10, lineHeight: 1.6, color: '#334155', whiteSpace: 'pre-wrap' }}>{revision.content}</div>
                                                    <div style={{ marginTop: 4, fontSize: 9, color: '#64748b' }}>
                                                        {formatDateTime(revision.at)} · 人工正文修订 · {revision.sourceRefs?.length || 0} 条旧来源
                                                    </div>
                                                    <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                                        修订前规范：{organizerPromptRevisionLabel(revision.organizerPromptRevision)}
                                                    </div>
                                                    {revision.storyScope && <div style={{ marginTop: 3, fontSize: 9, color: '#6d28d9' }}>
                                                        历史范围：{revision.storyScope.generationLabel || revision.storyScope.generationId} · {revision.storyScope.storyLabel || revision.storyScope.storyId} · {revision.storyScope.branchId}
                                                    </div>}
                                                    {(revision.sourceRefs || []).map((source, sourceIndex) => (
                                                        <button key={source.branchId + ':' + source.messageId + ':' + sourceIndex}
                                                            type="button" onClick={() => onOpenSource(source)}
                                                            style={{ margin: '5px 5px 0 0', border: '1px solid #e0e7ff', borderRadius: 7, padding: '5px 7px', background: '#fff', color: '#4338ca', fontSize: 9 }}>
                                                            历史原文 #{source.messageId} · revision {source.sourceRevision || '未记录'}
                                                        </button>
                                                    ))}
                                                    {revision.epistemic && <div style={{ marginTop: 4, fontSize: 9, color: '#92400e' }}>
                                                        历史知情范围：仅持有人 / {revision.epistemic.reviewStatus}
                                                    </div>}
                                                </div>
                                            ))}
                                        </div>
                                    </details>
                                )}
                            </article>
                        ))}
                        {unlinkedNodes.length > 0 && <section style={{ marginTop: 16, border: '1px solid #fde68a', background: '#fffbeb', borderRadius: 14, padding: 12 }}>
                            <button type="button" onClick={() => setShowUnlinkedMemories(value => !value)}
                                aria-expanded={showUnlinkedMemories}
                                style={{ display: 'flex', width: '100%', alignItems: 'center', gap: 8, background: 'transparent', border: 0, padding: 0, textAlign: 'left' }}>
                                <span style={{ flex: 1, minWidth: 0 }}>
                                    <strong style={{ display: 'block', fontSize: 12, color: '#92400e' }}>记忆宫殿中待关联剧情来源的记忆</strong>
                                    <span style={{ display: 'block', marginTop: 3, fontSize: 10, color: '#a16207' }}>{unlinkedNodes.length} 条 · 包含导入记忆和旧版记忆；正文已同步，原文楼层尚未建立</span>
                                </span>
                                <span style={{ fontSize: 10, fontWeight: 700, color: '#92400e' }}>{showUnlinkedMemories ? '收起' : '展开'}</span>
                            </button>
                            {showUnlinkedMemories && <div style={{ marginTop: 10 }}>
                                {unlinkedNodes.map(node => (
                                    <article key={node.id} style={{ marginTop: 8, border: '1px solid #fde68a', background: '#fff', borderRadius: 11, padding: 10 }}>
                                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                            <div style={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: 1.6, color: '#334155', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{node.content}</div>
                                            <button type="button" onClick={() => onEdit(node)} aria-label="编辑未关联来源的记忆"
                                                style={{ flexShrink: 0, border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', padding: '6px 8px', color: '#475569', fontSize: 10 }}>
                                                <PencilSimple size={12} /> 编辑
                                            </button>
                                        </div>
                                        {node.storyScope ? (
                                            <div style={{ marginTop: 6, fontSize: 10, color: '#6d28d9' }}>
                                                已导入的故事范围：{node.storyScope.storyLabel || node.storyScope.storyId} · {node.storyScope.generationLabel || node.storyScope.generationId} · 分支 {node.storyScope.branchId}
                                            </div>
                                        ) : <div style={{ marginTop: 6, fontSize: 10, color: '#a16207' }}>没有已保存的故事 / 世代 / 分支标记；系统不会猜测它属于哪一世或哪条分支。</div>}
                                        <div style={{ marginTop: 5, fontSize: 10, color: '#64748b' }}>记忆日期：{formatDateTime(node.createdAt)} · 标签：{node.tags?.join('、') || '无'}</div>
                                        <div style={{ marginTop: 3, fontSize: 9, color: '#a16207' }}>原始剧情楼层未建立；核对来源后才能补录，不会自动生成虚构楼层引用。</div>
                                        {latestSourceLinkReview(node) && (
                                            <div style={{ marginTop: 7, padding: 8, border: '1px solid #bfdbfe', borderRadius: 8, background: '#eff6ff' }}>
                                                <div style={{ fontSize: 9, fontWeight: 700, color: '#1d4ed8' }}>
                                                    {latestSourceLinkReview(node)?.decision === 'scope_confirmed'
                                                        ? '消息来源与剧情范围均已人工确认'
                                                        : '消息来源已人工确认 · 故事/世代/分支范围仍待确认'}
                                                </div>
                                                <div style={{ marginTop: 3, fontSize: 9, color: '#475569' }}>
                                                    {latestSourceLinkReview(node)?.sourceTheaterId || '剧场来源已记录'}
                                                    {latestSourceLinkReview(node)?.centralMessageId
                                                        ? ` · 中央楼层 #${latestSourceLinkReview(node)?.centralMessageId}` : ''}
                                                    {' · '}{latestSourceLinkReview(node)?.pairStatus === 'exact_pair_verified'
                                                        ? '镜像与中央楼层精确配对' : '中央楼层唯一定位'}
                                                </div>
                                                {latestSourceLinkReview(node)?.decision === 'source_confirmed'
                                                    && latestSourceLinkReview(node)?.scopeStatus === 'unresolved'
                                                    && storyEntries.some(entry => entry.id === latestSourceLinkReview(node)?.sourceTheaterId
                                                        && entry.memoryIdentity?.storyId && entry.memoryIdentity.generationId) && (
                                                    <button type="button"
                                                        disabled={savingReviewId === node.id}
                                                        onClick={() => {
                                                            setExpandedSourceReviewId(node.id);
                                                            void loadLegacySourceReview(node);
                                                        }}
                                                        style={{ marginTop: 6, border: '1px solid #93c5fd', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#1d4ed8', fontSize: 9, fontWeight: 700 }}>
                                                        重新核对并确认剧情范围
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        <div style={{ marginTop: 8 }}>
                                            <button type="button"
                                                disabled={Boolean(savingReviewId)}
                                                onClick={() => {
                                                    if (expandedSourceReviewId === node.id) {
                                                        setExpandedSourceReviewId(null);
                                                    } else {
                                                        void loadLegacySourceReview(node);
                                                    }
                                                }}
                                                style={{ width: '100%', border: '1px solid #d6b76b', borderRadius: 8, padding: '8px 10px', background: '#fffdf5', color: '#92400e', fontSize: 10, fontWeight: 750, textAlign: 'left' }}>
                                                {expandedSourceReviewId === node.id ? '收起原始来源审核' : '查找并审核原始剧情来源'}
                                            </button>
                                            {expandedSourceReviewId === node.id && (
                                                <div style={{ marginTop: 8, padding: 9, border: '1px solid #f1e0b5', borderRadius: 9, background: '#fffefa' }}>
                                                    <div style={{ fontSize: 9, lineHeight: 1.55, color: '#78350f' }}>
                                                        下列项目只是按原始消息指针、正文相似度和记录时间排列的候选。只有中央消息配对通过核验后，才能确认节点来源；确认节点来源仍不会自动确认世次或分支。
                                                    </div>
                                                    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                                                        <input
                                                            value={manualSourceMessageId}
                                                            onChange={event => setManualSourceMessageId(event.target.value.replace(/[^0-9]/g, ''))}
                                                            inputMode="numeric"
                                                            placeholder="手动输入原始剧情消息 ID"
                                                            aria-label="手动输入原始剧情消息 ID"
                                                            style={{ flex: 1, minWidth: 0, border: '1px solid #e2e8f0', borderRadius: 7, padding: '6px 8px', fontSize: 9 }}
                                                        />
                                                        <button type="button"
                                                            disabled={!manualSourceMessageId || sourceReviewLoadingId === node.id}
                                                            onClick={() => {
                                                                const id = Number(manualSourceMessageId);
                                                                if (Number.isSafeInteger(id) && id > 0) void loadLegacySourceReview(node, id);
                                                            }}
                                                            style={{ border: '1px solid #d6b76b', borderRadius: 7, padding: '6px 9px', background: '#fff', color: '#92400e', fontSize: 9, fontWeight: 700 }}>
                                                            按 ID 查找
                                                        </button>
                                                    </div>
                                                    {sourceReviewLoadingId === node.id ? (
                                                        <div style={{ marginTop: 8, fontSize: 10, color: '#64748b' }}>正在读取角色聊天镜像并核对中央剧情楼层…</div>
                                                    ) : !sourceReviewViews[node.id] ? (
                                                        <div style={{ marginTop: 8, fontSize: 10, color: '#64748b' }}>尚未加载候选。</div>
                                                    ) : sourceReviewViews[node.id].items.length === 0 ? (
                                                        <div style={{ marginTop: 8, fontSize: 10, color: '#92400e' }}>
                                                            没有找到可列出的候选。原始记录仍保留为未关联状态，不会因没有候选而补造来源。
                                                        </div>
                                                    ) : (
                                                        <div style={{ marginTop: 8, display: 'grid', gap: 8 }}>
                                                            {sourceReviewViews[node.id].items.map(item => {
                                                                const centralId = item.pairEvidence?.centralMessageId
                                                                    ?? item.centralMessageEvidence?.centralMessageId
                                                                    ?? item.centralMessageId;
                                                                const central = centralId ? sourceReviewViews[node.id].centralById.get(centralId) : undefined;
                                                                const mirror = item.mirrorMessageId
                                                                    ? sourceReviewViews[node.id].mirrorById.get(item.mirrorMessageId) : undefined;
                                                                const verified = item.pairStatus === 'exact_pair_verified'
                                                                    || item.pairStatus === 'central_message_verified';
                                                                const reviewHistory = node.sourceReviewHistory || [];
                                                                const currentFingerprint = buildLegacyMemorySourceCandidateFingerprint(node);
                                                                const latestCandidateReview = latestSourceReviewRecords(node).find(record =>
                                                                    record.centralMessageId === centralId
                                                                    && record.mirrorMessageId === item.mirrorMessageId,
                                                                );
                                                                const alreadyConfirmed = Boolean(latestCandidateReview
                                                                    && (latestCandidateReview.decision === 'source_confirmed'
                                                                        || latestCandidateReview.decision === 'scope_confirmed')
                                                                    && latestCandidateReview.memorySnapshotFingerprint === currentFingerprint);
                                                                const basisLabel = item.basis === 'explicit_node_pointer' ? '原记忆中的消息指针'
                                                                    : item.basis === 'exact_content_match' ? '正文完全匹配'
                                                                        : item.basis === 'fuzzy_similarity' ? '正文相似度候选'
                                                                            : item.basis === 'timestamp_proximity' ? '记录时间接近' : '人工指定候选';
                                                                return (
                                                                    <div key={item.mirrorMessageId ? `mirror:${item.mirrorMessageId}` : `central:${item.centralMessageId}`}
                                                                        style={{ border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', padding: 8 }}>
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                                                                            <strong style={{ fontSize: 9, color: '#334155' }}>
                                                                                {central?.metadata?.theaterId || mirror?.metadata?.theaterId || '未识别剧场'}
                                                                            </strong>
                                                                            <span style={{ fontSize: 8, color: verified ? '#166534' : '#92400e' }}>
                                                                                {item.pairStatus === 'exact_pair_verified' ? '镜像→中央楼层精确配对'
                                                                                    : item.pairStatus === 'central_message_verified' ? '中央楼层唯一核验'
                                                                                        : `来源配对待核验${item.pairRejectionReason ? ` · ${item.pairRejectionReason}` : ''}`}
                                                                            </span>
                                                                        </div>
                                                                        <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                                                            {basisLabel}{item.score !== undefined ? ` · 排序参考 ${item.score}/100` : ''}
                                                                            {' · '}中央楼层 #{centralId || '未知'}
                                                                            {mirror ? ` · 镜像 #${mirror.id}` : ''}
                                                                            {' · '}{central ? formatDateTime(central.timestamp) : '原始记录时间未知'}
                                                                        </div>
                                                                        {(central?.content || mirror?.content) && (
                                                                            <div style={{ marginTop: 6, fontSize: 9, color: '#475569', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                                                                                {central?.content || mirror?.content}
                                                                            </div>
                                                                        )}
                                                                        {mirror && central && (
                                                                            <div style={{ marginTop: 4, fontSize: 8, color: mirror.timestamp === central.timestamp ? '#15803d' : '#92400e' }}>
                                                                                镜像时间{mirror.timestamp === central.timestamp ? '与中央楼层一致' : '与中央楼层不一致'}；时间只作佐证，不替代 ID 指针。
                                                                            </div>
                                                                        )}
                                                                        {alreadyConfirmed ? (
                                                                            <div style={{ marginTop: 6, fontSize: 9, color: '#166534' }}>这条候选已保存人工确认记录。</div>
                                                                        ) : (
                                                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                                                                                <button type="button"
                                                                                    disabled={!verified || savingReviewId === node.id}
                                                                                    onClick={() => void decideLegacySourceCandidate(node, item, 'confirm_source')}
                                                                                    style={{ border: '1px solid #86efac', borderRadius: 7, padding: '5px 8px', background: verified ? '#f0fdf4' : '#f8fafc', color: verified ? '#166534' : '#94a3b8', fontSize: 9, fontWeight: 700 }}>
                                                                                    确认这是该记忆的来源
                                                                                </button>
                                                                                <button type="button"
                                                                                    disabled={savingReviewId === node.id}
                                                                                    onClick={() => void decideLegacySourceCandidate(node, item, 'defer')}
                                                                                    style={{ border: '1px solid #e2e8f0', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#64748b', fontSize: 9 }}>
                                                                                    暂缓
                                                                                </button>
                                                                                <button type="button"
                                                                                    disabled={savingReviewId === node.id}
                                                                                    onClick={() => void decideLegacySourceCandidate(node, item, 'reject_source')}
                                                                                    style={{ border: '1px solid #fecaca', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#b91c1c', fontSize: 9 }}>
                                                                                    不是这条来源
                                                                                </button>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                    {(() => {
                                                        const pendingScope = [...(node.sourceReviewHistory || [])].reverse()
                                                            .find(record => record.decision === 'source_confirmed' && record.scopeStatus === 'unresolved');
                                                        if (!pendingScope) return null;
                                                        const entry = storyEntries.find(item => item.id === pendingScope.sourceTheaterId);
                                                        const hasConfirmedIdentity = Boolean(entry?.memoryIdentity?.storyId && entry.memoryIdentity.generationId);
                                                        return (
                                                            <div style={{ marginTop: 9, padding: 8, border: '1px solid #bfdbfe', borderRadius: 8, background: '#eff6ff' }}>
                                                                <div style={{ fontSize: 9, lineHeight: 1.5, color: '#1e40af' }}>
                                                                    消息来源已确认，故事/世代/分支范围仍待确认。当前剧场
                                                                    {hasConfirmedIdentity ? '已有用户确认的身份，可以单独确认范围。' : '尚未保存用户确认的 Story / Generation 身份，不能补造范围。'}
                                                                </div>
                                                                {hasConfirmedIdentity && (
                                                                    <button type="button" disabled={savingReviewId === node.id}
                                                                        onClick={() => void confirmLegacySourceScope(node, pendingScope)}
                                                                        style={{ marginTop: 6, border: '1px solid #93c5fd', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#1d4ed8', fontSize: 9, fontWeight: 700 }}>
                                                                        单独确认故事 / 世代 / 分支
                                                                    </button>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                            )}
                                        </div>
                                        {(node.sourceReviewHistory || []).length > 0 && (
                                            <details style={{ marginTop: 8, borderTop: '1px solid #fef3c7', paddingTop: 7 }}>
                                                <summary style={{ cursor: 'pointer', fontSize: 9, fontWeight: 700, color: '#92400e' }}>
                                                    来源审核历史（{(node.sourceReviewHistory || []).length}）
                                                </summary>
                                                <div style={{ marginTop: 6, display: 'grid', gap: 5 }}>
                                                    {(node.sourceReviewHistory || []).slice().reverse().map((review, index) => (
                                                        <div key={index} style={{ fontSize: 9, color: '#64748b', lineHeight: 1.5 }}>
                                                            {formatDateTime(review.at)} · {review.decision === 'source_confirmed' ? '人工确认消息来源'
                                                                : review.decision === 'scope_confirmed' ? '人工确认剧情范围'
                                                                    : review.decision === 'source_rejected' ? '排除候选来源' : '暂缓审核'}
                                                            {' · '}{review.sourceTheaterId || '剧场未知'}
                                                            {review.centralMessageId ? ` · 中央楼层 #${review.centralMessageId}` : ''}
                                                            {' · '}{review.scopeStatus === 'user_confirmed' ? '范围已确认' : '范围未确认'}
                                                        </div>
                                                    ))}
                                                </div>
                                            </details>
                                        )}
                                        {(node.revisionHistory || []).length > 0 && (
                                            <details style={{ marginTop: 8, borderTop: '1px solid #fef3c7', paddingTop: 7 }}>
                                                <summary style={{ cursor: 'pointer', fontSize: 9, fontWeight: 700, color: '#92400e' }}>
                                                    正文修订历史（{node.revisionHistory?.length || 0}）
                                                </summary>
                                                <div style={{ marginTop: 7, display: 'grid', gap: 6 }}>
                                                    {node.revisionHistory?.slice().reverse().map((revision, index) => (
                                                        <div key={index} style={{ padding: 8, border: '1px solid #f1f5f9', borderRadius: 8, background: '#fafafa' }}>
                                                            <div style={{ fontSize: 10, lineHeight: 1.6, color: '#334155', whiteSpace: 'pre-wrap' }}>{revision.content}</div>
                                                            <div style={{ marginTop: 3, fontSize: 9, color: '#64748b' }}>{formatDateTime(revision.at)} · {revision.sourceRefs?.length || 0} 条历史来源</div>
                                                            <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                                                修订前规范：{organizerPromptRevisionLabel(revision.organizerPromptRevision)}
                                                            </div>
                                                            {(revision.sourceRefs || []).map((source, sourceIndex) => (
                                                                <button key={source.branchId + ':' + source.messageId + ':' + sourceIndex}
                                                                    type="button" onClick={() => onOpenSource(source)}
                                                                    style={{ margin: '5px 5px 0 0', border: '1px solid #e0e7ff', borderRadius: 7, padding: '5px 7px', background: '#fff', color: '#4338ca', fontSize: 9 }}>
                                                                    历史原文 #{source.messageId}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    ))}
                                                </div>
                                            </details>
                                        )}
                                    </article>
                                ))}
                            </div>}
                        </section>}
                    </>
                )
            ) : selectedGroup ? (
                <section>
                    <button type="button" onClick={() => setSelectedTimelineGroup(null)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: 0, background: 'transparent', padding: '4px 0 12px', color: '#4f46e5', fontSize: 11, fontWeight: 700 }}>
                        <ArrowLeft size={13} />返回全部日期
                    </button>
                    <div style={{ border: '1px solid #c7d2fe', borderRadius: 14, background: '#eef2ff', padding: 12, marginBottom: 10 }}>
                        <div style={{ fontSize: 14, fontWeight: 750, color: '#312e81' }}>{selectedGroup.label}</div>
                        <div style={{ marginTop: 4, fontSize: 10, color: '#64748b' }}>{selectedGroup.subLabel} · {selectedGroup.rows.length} 条来源楼层</div>
                    </div>
                    {selectedGroup.rows.map(({ node, source }, index) => renderSourceRow(node, source, index))}
                </section>
            ) : timelineGroups.length === 0 ? (
                <div style={{ padding: 28, borderRadius: 14, background: '#fff', border: '1px solid #e2e8f0', textAlign: 'center', fontSize: 12, color: '#64748b' }}>
                    目前没有可用的来源时间记录。
                </div>
            ) : (
                <section>
                    {timelineMode === 'story' && <div style={{ fontSize: 10, lineHeight: 1.6, color: '#64748b', marginBottom: 9 }}>
                        相同剧情日期只在同一故事、世代和分支内合并显示。日期先按该分支原文楼层顺序排列，不根据现实时间推算剧情流速。
                    </div>}
                    {timelineGroups.map(group => (
                        <button key={group.key} type="button" onClick={() => setSelectedTimelineGroup(group.key)}
                            style={{ display: 'block', width: '100%', textAlign: 'left', border: '1px solid #e2e8f0', borderRadius: 13, padding: 12, marginBottom: 8, background: '#fff' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                <strong style={{ fontSize: 12, color: '#1e293b' }}>{group.label}</strong>
                                <span style={{ fontSize: 10, color: '#6366f1' }}>{group.rows.length} 条</span>
                            </div>
                            <div style={{ marginTop: 5, fontSize: 10, color: '#64748b' }}>{group.subLabel}</div>
                            <div style={{ marginTop: 5, fontSize: 10, color: '#94a3b8' }}>
                                {timelineMode === 'story' ? '点击打开该剧情日期的小时间轴' : '点击查看这一天记录的全部剧情片段'}
                            </div>
                        </button>
                    ))}
                </section>
            )}
            {confirmDialog}
        </div>
    );
}
