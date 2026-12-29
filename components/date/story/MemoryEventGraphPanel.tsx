import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EVENT_BOX_LIVE_HARD_CAP } from '../../../utils/memoryPalace/types';
import type { EventBox, LinkType, MemoryLink, MemoryNode, MemoryMembershipAudit, MemoryRelationAudit, MemorySourceRef } from '../../../utils/memoryPalace/types';
import { buildMemoryEventGraphElements, suggestEventBoxMergeCandidates, suggestEventBoxSplitGroups } from '../../../utils/memoryPalace/eventGraph';
import { resolveGraphNodeConnection } from '../../../utils/graphConnection';
import EventBoxSemanticSplitReview from './EventBoxSemanticSplitReview';
import type { EventBoxSplitSnapshot } from '../../../utils/memoryPalace/eventSplitAnalysis';

export type CytoscapeInstance = {
    destroy: () => void;
    fit: (elements?: unknown, padding?: number) => void;
    zoom: (level?: number | { level: number; renderedPosition: { x: number; y: number } }) => number;
    nodes: () => { forEach: (callback: (node: any) => void) => void };
    on: {
        (event: string, callback: (event: any) => void): void;
        (event: string, selector: string, callback: (event: any) => void): void;
    };
    resize: () => void;
};
export type CytoscapeFactory = (options: Record<string, unknown>) => CytoscapeInstance;
const VENDOR_ROOT = `${import.meta.env.BASE_URL}vendor/`;
const CYTOSCAPE_SCRIPT = `${VENDOR_ROOT}sullyos-cytoscape.min.js`;
const DAGRE_SCRIPT = `${VENDOR_ROOT}sullyos-dagre.js`;
const CYTOSCAPE_DAGRE_SCRIPT = `${VENDOR_ROOT}sullyos-cytoscape-dagre.min.js`;
let cytoscapePromise: Promise<CytoscapeFactory> | null = null;

function ensureVendorScript(
    src: string,
    markerAttribute: string,
    isReady: () => boolean,
    failureMessage: string,
): Promise<void> {
    if (isReady()) return Promise.resolve();
    const selector = `script[${markerAttribute}]`;
    let script = document.querySelector<HTMLScriptElement>(selector);
    if (script?.dataset.sullyLoaded === 'true' && !isReady()) {
        script.remove();
        script = null;
    }
    const shouldAppend = !script;
    if (!script) {
        script = document.createElement('script');
        script.async = false;
        script.setAttribute(markerAttribute, 'true');
    }
    return new Promise<void>((resolve, reject) => {
        script!.addEventListener('load', () => {
            script!.dataset.sullyLoaded = 'true';
            if (isReady()) resolve();
            else {
                script!.remove();
                reject(new Error(failureMessage));
            }
        }, { once: true });
        script!.addEventListener('error', () => {
            script!.remove();
            reject(new Error(failureMessage));
        }, { once: true });
        if (shouldAppend) {
            script!.src = src;
            document.head.appendChild(script!);
        }
    });
}

export function loadCytoscape(): Promise<CytoscapeFactory> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return Promise.reject(new Error('事件图谱只能在浏览器环境中加载'));
    }
    const globals = window as unknown as {
        cytoscape?: CytoscapeFactory;
        dagre?: unknown;
        cytoscapeDagre?: unknown;
    };
    if (!cytoscapePromise) {
        cytoscapePromise = (async () => {
            await ensureVendorScript(
                CYTOSCAPE_SCRIPT, 'data-sully-memory-graph-cytoscape',
                () => Boolean(globals.cytoscape), 'Cytoscape 图谱引擎加载失败',
            );
            await ensureVendorScript(
                DAGRE_SCRIPT, 'data-sully-memory-graph-dagre',
                () => Boolean(globals.dagre), 'Dagre 布局引擎加载失败',
            );
            await ensureVendorScript(
                CYTOSCAPE_DAGRE_SCRIPT, 'data-sully-memory-graph-cytoscape-dagre',
                () => Boolean(globals.cytoscapeDagre), 'Cytoscape Dagre 布局插件加载失败',
            );
            if (!globals.cytoscape) throw new Error('Cytoscape 图谱引擎不可用');
            return globals.cytoscape;
        })().catch(error => {
            cytoscapePromise = null;
            throw error;
        });
    }
    return cytoscapePromise;
}

const RELATION_LABELS: Record<LinkType, string> = {
    causal: '因果', person: '人物', temporal: '时间', emotional: '情感', metaphor: '类比',
};
interface Props {
    boxes: EventBox[];
    memories: MemoryNode[];
    links: MemoryLink[];
    onOpenSource: (source: MemorySourceRef) => void;
    onAddRelation: (sourceBoxId: string, targetBoxId: string, type: LinkType) => Promise<void>;
    onRemoveRelation: (sourceBoxId: string, targetBoxId: string, type: LinkType) => Promise<void>;
    onUndoRelation: (sourceBoxId: string, auditId: string) => Promise<void>;
    onMoveMemory: (sourceBoxId: string, memoryNodeId: string, targetBoxId: string | null) => Promise<void>;
    onSplitMembers: (sourceBoxId: string, memoryNodeIds: string[], name?: string, expectedSnapshot?: EventBoxSplitSnapshot) => Promise<void>;
    onMergeBoxes: (sourceBoxId: string, targetBoxId: string) => Promise<void>;
    onUndoMemoryMove: (sourceBoxId: string, auditId: string) => Promise<void>;
    onRestoreCoveredMembers: (sourceBoxId: string, memoryNodeIds: string[]) => Promise<boolean>;
    onRebuildSummaryCoverage: (sourceBoxId: string) => Promise<boolean>;
}

export default function MemoryEventGraphPanel({
    boxes, memories, links, onOpenSource, onAddRelation, onRemoveRelation, onUndoRelation,
    onMoveMemory, onSplitMembers, onMergeBoxes, onUndoMemoryMove, onRestoreCoveredMembers, onRebuildSummaryCoverage,
}: Props) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const cyRef = useRef<CytoscapeInstance | null>(null);
    const dragSourceBoxRef = useRef<string | null>(null);
    const dragHoverTargetBoxRef = useRef<string | null>(null);
    const graphRelationBusyRef = useRef(false);
    const [query, setQuery] = useState('');
    const queryRef = useRef(query);
    queryRef.current = query;
    const [connectMode, setConnectMode] = useState(false);
    const connectModeRef = useRef(false);
    connectModeRef.current = connectMode;
    const [sourceBoxId, setSourceBoxId] = useState(boxes[0]?.id || '');
    const [targetBoxId, setTargetBoxId] = useState(boxes[1]?.id || '');
    const [relationType, setRelationType] = useState<LinkType>('causal');
    const addRelationRef = useRef(onAddRelation);
    const relationTypeRef = useRef(relationType);
    addRelationRef.current = onAddRelation;
    relationTypeRef.current = relationType;
    const [selectedMemoryId, setSelectedMemoryId] = useState('');
    const [memberTargetBoxId, setMemberTargetBoxId] = useState('');
    const [splitSelectedIds, setSplitSelectedIds] = useState<string[]>([]);
    const [coveredRestoreIds, setCoveredRestoreIds] = useState<string[]>([]);
    const [splitName, setSplitName] = useState('');
    const [pendingSplitIds, setPendingSplitIds] = useState<string[] | null>(null);
    const [pendingSplitSnapshot, setPendingSplitSnapshot] = useState<EventBoxSplitSnapshot | null>(null);
    const [pendingMemberChange, setPendingMemberChange] = useState<{
        kind: 'move' | 'detach';
        sourceBoxId: string;
        memoryNodeId: string;
        targetBoxId: string | null;
    } | null>(null);
    const [busyKey, setBusyKey] = useState('');
    const [feedback, setFeedback] = useState('');
    const elements = useMemo(() => buildMemoryEventGraphElements(boxes, memories, links), [boxes, memories, links]);
    const boxById = useMemo(() => new Map(boxes.map(box => [box.id, box])), [boxes]);
    const memoryById = useMemo(() => new Map(memories.map(node => [node.id, node])), [memories]);
    const selectedSource = boxById.get(sourceBoxId);
    const selectedTarget = boxById.get(targetBoxId);
    const selectedBox = boxById.get(sourceBoxId) || boxes[0];
    const selectedMemories = selectedBox ? [...new Set([
        ...selectedBox.liveMemoryIds, ...selectedBox.archivedMemoryIds, ...(selectedBox.summaryNodeId ? [selectedBox.summaryNodeId] : []),
    ])].map(id => memoryById.get(id)).filter((node): node is MemoryNode => Boolean(node)) : [];
    const summaryCoverageUnknown = Boolean(selectedBox?.summaryNodeId && (selectedBox.summaryCoveredMemoryIds === undefined
        || (selectedBox.summaryCoveredMemoryIds.length === 0 && selectedBox.archivedMemoryIds.length > 0)));
    const movableMemories = selectedMemories.filter(node => {
        const coveredBySummary = Boolean(selectedBox?.summaryCoveredMemoryIds?.includes(node.id));
        return node.id !== selectedBox?.summaryNodeId && !node.isBoxSummary
            && !summaryCoverageUnknown && !coveredBySummary;
    });
    const coveredMemories = selectedBox && !summaryCoverageUnknown
        ? selectedMemories.filter(node => selectedBox.summaryCoveredMemoryIds?.includes(node.id)
            && node.id !== selectedBox.summaryNodeId && !node.isBoxSummary)
        : [];
    useEffect(() => { setCoveredRestoreIds([]); }, [sourceBoxId, selectedBox?.summaryCoveredMemoryIds?.join('|')]);
    const selectedMemory = movableMemories.find(node => node.id === selectedMemoryId);
    const pendingSplitMemories = pendingSplitIds
        ? pendingSplitIds.map(id => memoryById.get(id)).filter((node): node is MemoryNode => Boolean(node))
        : [];
    const splitSuggestions = useMemo(
        () => selectedBox
            ? suggestEventBoxSplitGroups(selectedBox, movableMemories, links)
            : { groups: [], warnings: [] },
        [selectedBox, movableMemories, links],
    );
    const mergeSuggestions = useMemo(
        () => suggestEventBoxMergeCandidates(boxes, memories),
        [boxes, memories],
    );
    const sameStoryScope = (a: EventBox['storyScope'], b: EventBox['storyScope']) => {
        if (!a || !b) return !a && !b;
        return a.storyId === b.storyId && a.generationId === b.generationId && a.branchId === b.branchId;
    };
    const compatibleMemberTargets = boxes.filter(box => box.id !== sourceBoxId && !box.sealed
        && box.liveMemoryIds.length < EVENT_BOX_LIVE_HARD_CAP
        && sameStoryScope(selectedBox?.storyScope, box.storyScope)
        && (!selectedMemory || sameStoryScope(selectedMemory.storyScope, selectedBox?.storyScope))
        && (!selectedMemory || sameStoryScope(selectedMemory.storyScope, box.storyScope)));
    const selectSemanticSplitGroup = (ids: string[], label: string, snapshot: EventBoxSplitSnapshot) => {
        setSplitSelectedIds([...ids]);
        setSplitName(label);
        setPendingSplitSnapshot(snapshot);
        setPendingSplitIds(null);
    };
    const pendingMemory = pendingMemberChange ? memoryById.get(pendingMemberChange.memoryNodeId) : undefined;
    const pendingSourceBox = pendingMemberChange ? boxById.get(pendingMemberChange.sourceBoxId) : undefined;
    const pendingTargetBox = pendingMemberChange?.targetBoxId ? boxById.get(pendingMemberChange.targetBoxId) : undefined;
    const relationEdges = elements.edges.filter(edge => edge.data.relationType !== 'predecessor');
    const audits = boxes.flatMap(box => (box.relationHistory || []).map(audit => ({ audit, sourceName: box.name })))
        .sort((a, b) => b.audit.at - a.audit.at).slice(0, 20);
    const allMembershipAudits = boxes.flatMap(box => (box.membershipHistory || []).map(audit => ({ audit, sourceName: box.name })));
    const membershipAudits = [
        ...allMembershipAudits.filter(item => !item.audit.undoneAt).sort((a, b) => b.audit.at - a.audit.at),
        ...allMembershipAudits.filter(item => item.audit.undoneAt).sort((a, b) =>
            (b.audit.undoneAt || b.audit.at) - (a.audit.undoneAt || a.audit.at)),
    ].slice(0, 20);
    const latestActiveMembershipAuditBySource = new Map(boxes.map(box => [
        box.id,
        [...(box.membershipHistory || [])].filter(audit => !audit.undoneAt).sort((a, b) => b.at - a.at)[0]?.id,
    ]));

    useEffect(() => {
        if (!boxById.has(sourceBoxId)) setSourceBoxId(boxes[0]?.id || '');
        if (!boxById.has(targetBoxId)) setTargetBoxId(boxes.find(box => box.id !== sourceBoxId)?.id || '');
    }, [boxes, boxById, sourceBoxId, targetBoxId]);

    useEffect(() => {
        setSplitSelectedIds([]);
        setSplitName('');
        setPendingSplitIds(null);
        setPendingSplitSnapshot(null);
    }, [sourceBoxId]);

    useEffect(() => {
        if (!movableMemories.some(node => node.id === selectedMemoryId)) {
            setSelectedMemoryId(movableMemories[0]?.id || '');
        }
        if (!compatibleMemberTargets.some(box => box.id === memberTargetBoxId)) {
            setMemberTargetBoxId(compatibleMemberTargets[0]?.id || '');
        }
    }, [sourceBoxId, movableMemories, compatibleMemberTargets, selectedMemoryId, memberTargetBoxId]);

    useEffect(() => {
        let cancelled = false;
        let observer: ResizeObserver | undefined;
        setFeedback('');
        void loadCytoscape().then(cytoscape => {
            if (cancelled || !containerRef.current) return;
            const isWideCanvas = containerRef.current.clientWidth >= containerRef.current.clientHeight * 1.15;
            const cy = cytoscape({
                container: containerRef.current,
                elements: [...elements.nodes, ...elements.edges],
                minZoom: 0.25, maxZoom: 2.5, wheelSensitivity: 0.22,
                style: [
                    { selector: 'node', style: {
                        'background-color': '#f5f3ff', 'border-color': '#a78bfa', 'border-width': 2,
                        shape: 'round-rectangle', width: 225, height: 82, label: 'data(displayLabel)',
                        color: '#312e81', 'font-size': 12, 'font-weight': 700, 'text-wrap': 'wrap',
                        'text-max-width': 210, 'text-valign': 'center', 'text-halign': 'center',
                    } },
                    { selector: 'node:selected', style: { 'background-color': '#6d5bd0', 'border-color': '#4c3da8', color: '#fff' } },
                    { selector: 'edge', style: {
                        width: 'mapData(weight, 0, 1, 1, 4)', 'line-color': '#a8a29e',
                        'target-arrow-color': '#a8a29e', 'target-arrow-shape': 'triangle',
                        'curve-style': 'bezier', 'arrow-scale': 1.1, label: 'data(label)',
                        'font-size': 9, 'text-background-color': '#fff', 'text-background-opacity': 0.85,
                    } },
                    { selector: 'edge.causal', style: { 'line-color': '#7c3aed', 'target-arrow-color': '#7c3aed' } },
                    { selector: 'edge.person', style: { 'line-color': '#0f766e', 'target-arrow-color': '#0f766e' } },
                    { selector: 'edge.temporal, edge.predecessor', style: { 'line-color': '#64748b', 'target-arrow-color': '#64748b' } },
                    { selector: 'edge.emotional', style: { 'line-color': '#db2777', 'target-arrow-color': '#db2777' } },
                    { selector: 'edge.metaphor', style: { 'line-color': '#d97706', 'target-arrow-color': '#d97706' } },
                    { selector: 'node.search-hit', style: { 'border-color': '#0f766e', 'border-width': 4 } },
                    { selector: 'node.search-dim', style: { opacity: 0.18 } },
                ],
                layout: {
                    name: 'dagre', rankDir: isWideCanvas ? 'LR' : 'TB',
                    ranker: 'network-simplex', nodeSep: 36, rankSep: 92, edgeSep: 18,
                    padding: 28, animate: false, fit: false,
                },
            });
            cyRef.current = cy;
            const initialTerms = [...new Set(queryRef.current.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean))];
            cy.nodes().forEach(node => {
                node.removeClass('search-hit search-dim');
                if (!initialTerms.length) return;
                const text = String(node.data('searchText') || '');
                if (initialTerms.every(term => text.includes(term))) node.addClass('search-hit');
                else node.addClass('search-dim');
            });
            cy.nodes().forEach(node => {
                if (connectModeRef.current) node.ungrabify();
                else node.grabify();
            });
            // In connect mode, drag from one event node and release on another to create a directed MemoryLink.
            // A click (same start/end node) only selects the node and never creates an edge.
            cy.on('tapstart', 'node', event => {
                if (!connectModeRef.current) return;
                dragSourceBoxRef.current = String(event.target.data('boxId') || '');
                dragHoverTargetBoxRef.current = null;
            });
            // Cytoscape's normalized tapdragover/tapdragout fire for mouse and touch.
            // Track the node actually under the moving pointer rather than assuming
            // tapend.target is the drop target (it is normally the event originator).
            cy.on('tapdragover', 'node', event => {
                if (connectModeRef.current && dragSourceBoxRef.current) {
                    dragHoverTargetBoxRef.current = String(event.target.data('boxId') || '');
                }
            });
            cy.on('tapdragout', 'node', event => {
                if (connectModeRef.current
                    && dragHoverTargetBoxRef.current === String(event.target.data('boxId') || '')) {
                    dragHoverTargetBoxRef.current = null;
                }
            });
            cy.on('tapend', event => {
                if (!connectModeRef.current || !dragSourceBoxRef.current) return;
                const connection = resolveGraphNodeConnection(
                    dragSourceBoxRef.current,
                    dragHoverTargetBoxRef.current,
                );
                dragSourceBoxRef.current = null;
                dragHoverTargetBoxRef.current = null;
                if (!connection || graphRelationBusyRef.current) return;
                const { sourceId, targetId } = connection;
                graphRelationBusyRef.current = true;
                setBusyKey('graph-connect');
                setFeedback('');
                void addRelationRef.current(sourceId, targetId, relationTypeRef.current)
                    .then(() => {
                        setSourceBoxId(sourceId);
                        setTargetBoxId(targetId);
                        setFeedback(`已从“${boxById.get(sourceId)?.name || sourceId}”连线到“${boxById.get(targetId)?.name || targetId}”。关系类型：${RELATION_LABELS[relationTypeRef.current]}。`);
                    })
                    .catch(error => setFeedback(error instanceof Error ? error.message : '拖拽连线失败，请重试'))
                    .finally(() => {
                        graphRelationBusyRef.current = false;
                        setBusyKey('');
                    });
            });
            cy.on('tap', 'node', event => {
                const id = String(event.target.data('boxId'));
                setPendingMemberChange(null);
                setSourceBoxId(id);
                setTargetBoxId(current => current && current !== id ? current : boxes.find(box => box.id !== id)?.id || '');
            });
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(() => { cy.resize(); cy.fit(undefined, 24); });
                observer.observe(containerRef.current);
            }
            cy.fit(undefined, 24);
        }).catch(reason => {
            if (!cancelled) setFeedback(reason instanceof Error ? reason.message : '事件图谱暂时不可用');
        });
        return () => { cancelled = true; observer?.disconnect(); cyRef.current?.destroy(); cyRef.current = null; };
    }, [elements, boxes]);

    useEffect(() => {
        const cy = cyRef.current;
        if (!cy) return;
        const terms = [...new Set(query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean))];
        cy.nodes().forEach(node => {
            node.removeClass('search-hit search-dim');
            if (!terms.length) return;
            const text = String(node.data('searchText') || '');
            if (terms.every(term => text.includes(term))) node.addClass('search-hit');
            else node.addClass('search-dim');
        });
    }, [query, elements]);

    const toggleConnectMode = () => {
        const next = !connectModeRef.current;
        connectModeRef.current = next;
        dragSourceBoxRef.current = null;
        dragHoverTargetBoxRef.current = null;
        setConnectMode(next);
        cyRef.current?.nodes().forEach(node => {
            if (next) node.ungrabify();
            else node.grabify();
        });
    };

    const zoom = (delta: number) => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.zoom({ level: Math.max(0.25, Math.min(2.5, cy.zoom() + delta)), renderedPosition: {
            x: (containerRef.current?.clientWidth || 0) / 2, y: (containerRef.current?.clientHeight || 0) / 2,
        } });
    };
    const runAction = async (key: string, action: () => Promise<void>, success: string) => {
        if (busyKey) return;
        setBusyKey(key); setFeedback('');
        try { await action(); setFeedback(success); }
        catch (error) { setFeedback(error instanceof Error ? error.message : '保存失败'); }
        finally { setBusyKey(''); }
    };

    return <section style={{ border: '1px solid #e2e8f0', borderRadius: 14, background: '#fff', overflow: 'hidden' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, padding: 9, borderBottom: '1px solid #f1f5f9' }}>
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索事件盒、记忆或标签"
                aria-label="搜索事件关系图" style={{ minWidth: 0, flex: 1, border: '1px solid #e2e8f0', borderRadius: 9, padding: '8px 10px', fontSize: 11 }} />
            <button type="button" onClick={toggleConnectMode} aria-pressed={connectMode}
                style={{ border: connectMode ? '1px solid #6d5bd0' : '1px solid #e2e8f0', borderRadius: 8, background: connectMode ? '#ede9fe' : '#f8fafc', color: connectMode ? '#5b21b6' : '#475569', padding: '0 10px', fontSize: 10, fontWeight: 700 }}>
                {connectMode ? '退出连线模式' : '连线模式'}
            </button>
            <button type="button" onClick={() => zoom(0.2)} style={{ borderRadius: 8, background: '#f1f5f9', padding: '0 10px' }}>＋</button>
            <button type="button" onClick={() => zoom(-0.2)} style={{ borderRadius: 8, background: '#f1f5f9', padding: '0 10px' }}>−</button>
            <button type="button" onClick={() => cyRef.current?.fit(undefined, 24)} style={{ borderRadius: 8, background: '#f1f5f9', padding: '0 10px', fontSize: 10 }}>适应画布</button>
        </div>
        <div ref={containerRef} role="img" aria-label="事件盒关系图" style={{ width: '100%', height: 'min(55vh, 500px)', minHeight: 300, background: '#fafafa' }} />
        {feedback && <div role="status" style={{ padding: '7px 11px', color: '#475569', fontSize: 10 }}>{feedback}</div>}
        <div style={{ padding: 9, borderTop: '1px solid #f1f5f9', fontSize: 10, color: '#64748b' }}>
            {connectMode ? '连线模式已开启：拖动一个事件节点并释放到另一个节点，可按当前选中的关系类型直接创建连线。' : '开启连线模式后，可拖动一个事件节点到另一个节点建立关系。'} 点击节点可选择 · 拖动画布平移 · 滚轮缩放 · 箭头表示方向
        </div>

        <div style={{ padding: 12, borderTop: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 13, fontWeight: 750, color: '#1e293b' }}>编辑事件关系</div>
            <div style={{ marginTop: 4, fontSize: 10, lineHeight: 1.6, color: '#64748b' }}>
                新关系会写入 SullyOS 原生 MemoryLink，并记录在起点事件盒的操作历史中。删除关系也可以撤销。
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7, marginTop: 10 }}>
                <label style={{ fontSize: 10, color: '#64748b' }}>起点事件
                    <select value={sourceBoxId} onChange={event => setSourceBoxId(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 11 }}>
                        {boxes.map(box => <option key={box.id} value={box.id}>{box.name}</option>)}
                    </select>
                </label>
                <label style={{ fontSize: 10, color: '#64748b' }}>目标事件
                    <select value={targetBoxId} onChange={event => setTargetBoxId(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 4, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 11 }}>
                        {boxes.filter(box => box.id !== sourceBoxId).map(box => <option key={box.id} value={box.id}>{box.name}</option>)}
                    </select>
                </label>
            </div>
            {mergeSuggestions.length > 0 && <div style={{ marginTop: 9, padding: 9, border: '1px solid #e2e8f0', borderRadius: 9, background: '#fafafa' }}>
                <div style={{ fontSize: 10, fontWeight: 750, color: '#334155' }}>可能重复的事件盒（仅供人工复核）</div>
                <div style={{ marginTop: 3, fontSize: 9, lineHeight: 1.5, color: '#64748b' }}>
                    只根据规范化同名或完全相同的 Story Theater 来源楼层提出候选；不会自动合并，也不会把同一来源楼层视为事实相同。
                </div>
                {mergeSuggestions.map(candidate => {
                    const left = boxById.get(candidate.sourceBoxId);
                    const right = boxById.get(candidate.targetBoxId);
                    if (!left || !right) return null;
                    return <div key={candidate.id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, padding: 8, border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 9, fontWeight: 700, color: '#334155' }}>{left.name} ↔ {right.name}</div>
                            <div style={{ marginTop: 3, fontSize: 8, lineHeight: 1.45, color: '#64748b' }}>{candidate.reason}</div>
                        </div>
                        <button type="button" disabled={Boolean(busyKey)}
                            onClick={() => { setSourceBoxId(left.id); setTargetBoxId(right.id); }}
                            style={{ flexShrink: 0, border: '1px solid #cbd5e1', borderRadius: 7, padding: '5px 7px', background: '#fff', color: '#334155', fontSize: 8, fontWeight: 700 }}>
                            填入复核
                        </button>
                    </div>;
                })}
            </div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <select aria-label="关系类型" value={relationType} onChange={event => setRelationType(event.target.value as LinkType)}
                    style={{ flex: 1, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 11 }}>
                    {(Object.keys(RELATION_LABELS) as LinkType[]).map(type => <option key={type} value={type}>{RELATION_LABELS[type]}</option>)}
                </select>
                <button type="button" disabled={!selectedSource || !selectedTarget || sourceBoxId === targetBoxId || Boolean(busyKey)}
                    onClick={() => void runAction('add', () => onAddRelation(sourceBoxId, targetBoxId, relationType), '关系已保存')}
                    style={{ padding: '8px 12px', borderRadius: 8, background: '#4f46e5', color: '#fff', fontSize: 11, fontWeight: 700, opacity: busyKey ? 0.6 : 1 }}>
                    {busyKey === 'add' ? '保存中…' : '添加关系'}
                </button>
            </div>

            {selectedSource && selectedTarget && (
                <div style={{ marginTop: 10, border: '1px solid #dbeafe', borderRadius: 9, background: '#f8fbff', padding: 9 }}>
                    <div style={{ fontSize: 10, fontWeight: 750, color: '#1e3a8a' }}>合并两个事件盒</div>
                    <div style={{ marginTop: 4, fontSize: 9, color: '#64748b', lineHeight: 1.5 }}>
                        将「{selectedSource.name}」的 {selectedSource.liveMemoryIds.length + selectedSource.archivedMemoryIds.length} 条成员合并到「{selectedTarget.name}」。来源盒会保留为空的审计容器，成员逐条记录原位置并可按相反顺序撤销。
                    </div>
                    {(selectedSource.summaryNodeId || selectedTarget.summaryNodeId
                        || (selectedSource.summaryCoveredMemoryIds?.length || 0) > 0
                        || (selectedTarget.summaryCoveredMemoryIds?.length || 0) > 0) && (
                        <div style={{ marginTop: 5, fontSize: 9, color: '#92400e' }}>
                            其中至少一个事件盒已有摘要或摘要覆盖范围，当前不能直接合并；请先恢复/重新整合摘要。
                        </div>
                    )}
                    <button type="button"
                        disabled={sourceBoxId === targetBoxId
                            || !sameStoryScope(selectedSource.storyScope, selectedTarget.storyScope)
                            || Boolean(selectedTarget.sealed)
                            || selectedTarget.liveMemoryIds.length + selectedSource.liveMemoryIds.length > EVENT_BOX_LIVE_HARD_CAP
                            || Boolean(selectedSource.summaryNodeId) || Boolean(selectedTarget.summaryNodeId)
                            || Boolean(selectedSource.summaryCoveredMemoryIds?.length) || Boolean(selectedTarget.summaryCoveredMemoryIds?.length)
                            || selectedSource.liveMemoryIds.length + selectedSource.archivedMemoryIds.length === 0
                            || Boolean(busyKey)}
                        onClick={() => void runAction('merge-event-boxes', async () => {
                            await onMergeBoxes(sourceBoxId, targetBoxId);
                            setSourceBoxId(targetBoxId);
                            setTargetBoxId(sourceBoxId);
                        }, '事件盒已合并，来源盒保留为审计容器，可逐条撤销成员移动')}
                        style={{ marginTop: 7, width: '100%', border: '1px solid #93c5fd', borderRadius: 7, padding: '7px 9px', background: '#eff6ff', color: '#1d4ed8', fontSize: 9, fontWeight: 750, opacity: busyKey ? 0.55 : 1 }}>
                        {busyKey === 'merge-event-boxes' ? '合并中…' : '确认合并事件盒'}
                    </button>
                </div>
            )}

            <div style={{ marginTop: 14, fontSize: 11, fontWeight: 700, color: '#334155' }}>当前关系（{relationEdges.length}）</div>
            {relationEdges.length === 0 ? <div style={{ padding: 10, color: '#94a3b8', fontSize: 10 }}>当前筛选范围内还没有手工或自动建立的事件关系。</div> :
                relationEdges.map(edge => <div key={edge.data.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 10, color: '#475569' }}>
                        <strong>{boxById.get(edge.data.sourceBoxId)?.name || edge.data.sourceBoxId}</strong>
                        <span> → </span>
                        <strong>{boxById.get(edge.data.targetBoxId)?.name || edge.data.targetBoxId}</strong>
                        <span style={{ marginLeft: 6, color: '#64748b' }}>· {RELATION_LABELS[edge.data.relationType as LinkType]}</span>
                    </div>
                    <button type="button" disabled={Boolean(busyKey)} onClick={() => void runAction(edge.data.id, () => onRemoveRelation(edge.data.sourceBoxId, edge.data.targetBoxId, edge.data.relationType as LinkType), '关系已删除，可在历史中撤销')}
                        style={{ border: '1px solid #fecdd3', borderRadius: 7, padding: '5px 8px', background: '#fff1f2', color: '#be123c', fontSize: 10 }}>
                        删除
                    </button>
                </div>)}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 13, fontWeight: 750, color: '#1e293b' }}>关系修改历史</div>
            {audits.length === 0 ? <div style={{ padding: 10, color: '#94a3b8', fontSize: 10 }}>还没有人工修改记录。</div> :
                audits.map(({ audit, sourceName }) => <div key={audit.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 10, color: '#334155' }}>
                            {sourceName} → {boxById.get(audit.targetBoxId)?.name || audit.targetBoxId} · {RELATION_LABELS[audit.relationType]}
                        </div>
                        <div style={{ marginTop: 3, fontSize: 9, color: '#94a3b8' }}>
                            {audit.action === 'add' ? '新增关系' : '删除关系'} · {new Date(audit.at).toLocaleString('zh-CN')}
                            {audit.undoneAt ? ' · 已撤销' : ''}
                        </div>
                    </div>
                    {!audit.undoneAt && <button type="button" disabled={Boolean(busyKey)}
                        onClick={() => void runAction(audit.id, () => onUndoRelation(audit.sourceBoxId, audit.id), '已撤销这次关系修改')}
                        style={{ border: '1px solid #c7d2fe', borderRadius: 7, padding: '5px 8px', background: '#eef2ff', color: '#4338ca', fontSize: 10 }}>
                        撤销
                    </button>}
                </div>)}
        </div>

        <div style={{ padding: 12, borderTop: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 13, fontWeight: 750, color: '#1e293b' }}>{selectedBox?.name || '事件详情'}</div>
            {selectedBox?.splitFromBoxId && (
                <div style={{ marginTop: 3, fontSize: 9, color: '#64748b' }}>
                    由「{boxById.get(selectedBox.splitFromBoxId)?.name || selectedBox.splitFromBoxId}」人工拆分而来
                </div>
            )}
            {selectedMemories.map(node => <article key={node.id} style={{ marginTop: 8, border: '1px solid #e2e8f0', borderRadius: 10, padding: 9 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ flexShrink: 0, fontSize: 9, color: node.id === selectedBox?.summaryNodeId ? '#7c3aed' : node.archived ? '#b45309' : '#0f766e' }}>
                        {node.id === selectedBox?.summaryNodeId ? '事件摘要' : node.archived ? '已归档成员' : '活跃成员'}
                    </span>
                    {movableMemories.some(item => item.id === node.id)
                        && <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 7 }}>
                            <button type="button" onClick={() => setSelectedMemoryId(node.id)}
                                style={{ border: '1px solid #cbd5e1', borderRadius: 7, padding: '4px 7px', background: selectedMemoryId === node.id ? '#eef2ff' : '#fff', color: selectedMemoryId === node.id ? '#4338ca' : '#475569', fontSize: 9 }}>
                                {selectedMemoryId === node.id ? '已选中整理' : '选择整理'}
                            </button>
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 9, color: '#475569' }}>
                                <input
                                    type="checkbox"
                                    checked={splitSelectedIds.includes(node.id)}
                                    disabled={Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                                    onChange={event => {
                                        setPendingSplitSnapshot(null);
                                        setSplitSelectedIds(current => event.target.checked
                                            ? [...current, node.id]
                                            : current.filter(id => id !== node.id));
                                    }}
                                />
                                拆分
                            </label>
                        </div>}
                </div>
                <div style={{ marginTop: 5, whiteSpace: 'pre-wrap', fontSize: 11, lineHeight: 1.55 }}>{node.content}</div>
                {(node.sourceRefs || []).map((source, index) => <button key={source.branchId + ':' + source.messageId + ':' + index}
                    type="button" onClick={() => onOpenSource(source)}
                    style={{ margin: '7px 6px 0 0', borderRadius: 8, padding: '6px 8px', background: '#eef2ff', color: '#4338ca', fontSize: 10 }}>
                    打开原文 · {source.storyTime?.label || '剧情时间未注明'} · #{source.messageId}
                </button>)}
            </article>)}
            {selectedMemories.length === 0 && <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8' }}>这个事件盒的原始记忆不在当前筛选范围内。</div>}

            {summaryCoverageUnknown && <div style={{ marginTop: 12, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10, background: '#f8fafc', color: '#64748b', fontSize: 10, lineHeight: 1.6 }}>
                这是旧版压缩事件盒，尚未记录摘要覆盖范围。为避免把摘要中仍包含的事实移到另一个事件盒，暂不开放单条移动或解绑；重新整合摘要后会建立成员覆盖索引。
            </div>}
            {movableMemories.length > 0 && <div style={{ marginTop: 12, padding: 10, border: '1px solid #dbeafe', borderRadius: 10, background: '#f8fbff' }}>
                <div style={{ fontSize: 11, fontWeight: 750, color: '#1e3a8a' }}>整理事件盒成员</div>
                <div style={{ marginTop: 4, fontSize: 10, color: '#64748b', lineHeight: 1.55 }}>
                    移动会把记忆从当前事件盒移出，并作为目标事件盒的活跃成员；解绑会让它恢复为独立记忆。两种操作都可在下方历史中撤销。摘要节点不能单独移动；已经纳入压缩摘要的旧成员需先重新整理摘要。
                </div>
                <select aria-label="选择要整理的成员" value={selectedMemoryId} disabled={Boolean(busyKey) || Boolean(pendingMemberChange)} onChange={event => setSelectedMemoryId(event.target.value)}
                    style={{ width: '100%', marginTop: 8, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 10 }}>
                    {movableMemories.map(node => <option key={node.id} value={node.id}>{node.archived ? '已归档 · ' : ''}{node.content.slice(0, 54) || node.id}</option>)}
                </select>
                <select aria-label="目标事件盒" value={memberTargetBoxId} disabled={Boolean(busyKey) || Boolean(pendingMemberChange)} onChange={event => setMemberTargetBoxId(event.target.value)}
                    style={{ width: '100%', marginTop: 7, padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 10 }}>
                    {compatibleMemberTargets.map(box => <option key={box.id} value={box.id}>{box.name}</option>)}
                </select>
                {!pendingMemberChange && <div style={{ display: 'flex', gap: 7, marginTop: 8 }}>
                    <button type="button" disabled={!selectedMemory || !memberTargetBoxId || Boolean(busyKey)}
                        onClick={() => selectedMemory && setPendingMemberChange({
                            kind: 'move', sourceBoxId, memoryNodeId: selectedMemory.id, targetBoxId: memberTargetBoxId,
                        })}
                        style={{ flex: 1, padding: 8, borderRadius: 8, background: '#1d4ed8', color: '#fff', fontSize: 10, fontWeight: 700, opacity: busyKey ? 0.6 : 1 }}>
                        移动预览
                    </button>
                    <button type="button" disabled={!selectedMemory || Boolean(busyKey)}
                        onClick={() => selectedMemory && setPendingMemberChange({
                            kind: 'detach', sourceBoxId, memoryNodeId: selectedMemory.id, targetBoxId: null,
                        })}
                        style={{ flex: 1, padding: 8, borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 10, opacity: busyKey ? 0.6 : 1 }}>
                        解绑预览
                    </button>
                </div>}
                {summaryCoverageUnknown && (
                    <div style={{ marginTop: 10, padding: 9, border: '1px solid #fed7aa', borderRadius: 9, background: '#fff7ed', fontSize: 9, color: '#9a3412', lineHeight: 1.5 }}>
                        旧摘要没有精确的成员覆盖清单。系统不会猜测哪些原文已经进入摘要；先完整重建一次摘要，生成精确覆盖清单后，才能安全恢复和拆分成员。
                        <button type="button" disabled={Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                            onClick={async () => {
                                if (!selectedBox) return;
                                setBusyKey(`rebuild-coverage:${selectedBox.id}`);
                                setFeedback('');
                                try {
                                    const rebuilt = await onRebuildSummaryCoverage(selectedBox.id);
                                    if (rebuilt) setFeedback('摘要已重新生成，并建立了精确成员覆盖清单；现在可以选择需要恢复的原始成员。');
                                } catch (reason) {
                                    setFeedback(reason instanceof Error ? reason.message : '重新建立摘要覆盖清单失败');
                                } finally {
                                    setBusyKey('');
                                }
                            }}
                            style={{ display: 'block', marginTop: 8, border: '1px solid #f59e0b', borderRadius: 7, padding: '6px 9px', background: '#fef3c7', color: '#92400e', fontSize: 9, fontWeight: 800 }}>
                            {busyKey.startsWith('rebuild-coverage:') ? '正在重建摘要…' : '重建摘要并核定成员覆盖范围'}
                        </button>
                    </div>
                )}
                {coveredMemories.length > 0 && (
                    <div style={{ marginTop: 10, padding: 10, border: '1px solid #fde68a', borderRadius: 10, background: '#fffbeb' }}>
                        <div style={{ fontSize: 10, fontWeight: 800, color: '#92400e' }}>从旧摘要覆盖范围中恢复原始成员</div>
                        <div style={{ marginTop: 4, fontSize: 9, color: '#78350f', lineHeight: 1.55 }}>
                            这些原文仍保存在归档区，但当前摘要包含它们，所以不能直接拆分。选择要拆出的原文后，系统会先用其余成员重建摘要；选中的原文不会发送给摘要模型，重建成功后才解除覆盖并允许拆分。重建会将其余成员内容发送给当前配置的记忆整理模型。
                        </div>
                        <div style={{ display: 'grid', gap: 6, marginTop: 8, maxHeight: 220, overflowY: 'auto' }}>
                            {coveredMemories.map(node => (
                                <label key={node.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, padding: 6, borderRadius: 7, background: '#fff', border: '1px solid #fde68a' }}>
                                    <input type="checkbox" checked={coveredRestoreIds.includes(node.id)}
                                        disabled={Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                                        onChange={event => setCoveredRestoreIds(current => event.target.checked
                                            ? [...current, node.id] : current.filter(id => id !== node.id))} />
                                    <span style={{ minWidth: 0 }}>
                                        <span style={{ display: 'block', fontSize: 9, fontWeight: 700, color: '#78350f' }}>{node.id}</span>
                                        <span style={{ display: 'block', fontSize: 9, color: '#92400e', lineHeight: 1.5 }}>{node.content}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 }}>
                            <span style={{ fontSize: 9, color: '#92400e' }}>已选择 {coveredRestoreIds.length} / {coveredMemories.length} 条</span>
                            <button type="button"
                                disabled={coveredRestoreIds.length === 0 || coveredRestoreIds.length > EVENT_BOX_LIVE_HARD_CAP
                                    || Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                                onClick={async () => {
                                    if (!selectedBox || coveredRestoreIds.length === 0) return;
                                    const key = `restore-covered:${selectedBox.id}`;
                                    setBusyKey(key);
                                    setFeedback('');
                                    try {
                                        const restored = await onRestoreCoveredMembers(selectedBox.id, [...coveredRestoreIds]);
                                        if (restored) {
                                            setCoveredRestoreIds([]);
                                            setSplitSelectedIds([...coveredRestoreIds]);
                                            setSplitName(`${selectedBox.name} · 恢复的独立事件`.slice(0, 100));
                                            setFeedback('新摘要已排除所选原文；原文仍在归档中，现在可以继续执行拆分预览。');
                                        }
                                    } catch (reason) {
                                        setFeedback(reason instanceof Error ? reason.message : '恢复摘要覆盖成员失败');
                                    } finally {
                                        setBusyKey('');
                                    }
                                }}
                                style={{ border: '1px solid #f59e0b', borderRadius: 8, padding: '7px 10px', background: '#fef3c7', color: '#92400e', fontSize: 9, fontWeight: 800 }}>
                                {busyKey.startsWith('restore-covered:') ? '重建摘要中…' : '重建摘要并恢复所选原文'}
                            </button>
                        </div>
                        {coveredRestoreIds.length > EVENT_BOX_LIVE_HARD_CAP && (
                            <div style={{ marginTop: 5, fontSize: 9, color: '#b45309' }}>
                                单次最多恢复 {EVENT_BOX_LIVE_HARD_CAP} 条，请分批处理。
                            </div>
                        )}
                    </div>
                )}
                <div style={{ marginTop: 11, paddingTop: 10, borderTop: '1px solid #dbeafe' }}>
                    <div style={{ fontSize: 10, fontWeight: 750, color: '#1e3a8a' }}>把混合事件拆成独立事件</div>
                    <div style={{ marginTop: 4, fontSize: 9, color: '#64748b', lineHeight: 1.55 }}>
                        在上方成员卡片勾选需要拆出的内容。系统不会凭相似度替你判断事件归属；确认后会原子创建新事件盒，并为每条成员保存可逐条撤销的历史。
                    </div>
                    {selectedBox && movableMemories.length >= 2
                        && !splitSuggestions.groups.some(group => group.kind === 'story_scope')
                        && splitSuggestions.warnings.length === 0 && (
                            <EventBoxSemanticSplitReview
                                box={selectedBox}
                                members={movableMemories}
                                onSelectGroup={selectSemanticSplitGroup}
                            />
                        )}
                    {(splitSuggestions.groups.length > 0 || splitSuggestions.warnings.length > 0) && (
                        <div style={{ marginTop: 9, padding: 9, border: '1px solid #e2e8f0', borderRadius: 9, background: '#fafafa' }}>
                            <div style={{ fontSize: 10, fontWeight: 750, color: '#334155' }}>自动识别到的拆分候选</div>
                            <div style={{ marginTop: 3, fontSize: 9, lineHeight: 1.5, color: '#64748b' }}>
                                只分析已有范围标记与记忆关联图，不改动成员关系。
                            </div>
                            {splitSuggestions.groups.map(group => (
                                <div key={group.id} style={{ marginTop: 7, padding: 8, border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                        <strong style={{ fontSize: 9, color: '#334155' }}>{group.label}</strong>
                                        <span style={{ fontSize: 8, color: group.confidence === 'structural' ? '#166534' : '#92400e' }}>
                                            {group.confidence === 'structural' ? '范围冲突 · 结构证据' : '关联断开 · 仅供复核'}
                                        </span>
                                    </div>
                                    <div style={{ marginTop: 4, fontSize: 9, color: '#64748b', lineHeight: 1.5 }}>
                                        {group.reason} · {group.memoryNodeIds.length} 条成员
                                    </div>
                                    <button type="button"
                                        disabled={!group.canSplit || group.memoryNodeIds.length === 0
                                            || group.memoryNodeIds.length > EVENT_BOX_LIVE_HARD_CAP
                                            || Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                                        onClick={() => {
                                            setSplitSelectedIds([...group.memoryNodeIds]);
                                            setSplitName(`${selectedBox?.name || '当前事件'} · ${group.label}`.slice(0, 100));
                                            setPendingSplitSnapshot(null);
                                            setPendingSplitIds(null);
                                        }}
                                        style={{ marginTop: 6, border: '1px solid #cbd5e1', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#334155', fontSize: 9, fontWeight: 700 }}>
                                        选中这组，进入拆分预览
                                    </button>
                                </div>
                            ))}
                            {splitSuggestions.warnings.map((warning, index) => (
                                <div key={index} style={{ marginTop: 6, fontSize: 9, color: '#92400e', lineHeight: 1.5 }}>
                                    {warning}
                                </div>
                            ))}
                        </div>
                    )}
                    <input
                        value={splitName}
                        onChange={event => setSplitName(event.target.value)}
                        disabled={Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                        placeholder={`新事件名称（默认：${selectedBox?.name || '当前事件'} · 拆分）`}
                        aria-label="拆分后新事件名称"
                        style={{ width: '100%', marginTop: 8, boxSizing: 'border-box', padding: 8, border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff', fontSize: 10 }}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 7 }}>
                        <span style={{ fontSize: 9, color: splitSelectedIds.length ? '#1d4ed8' : '#94a3b8' }}>
                            已选择 {splitSelectedIds.length} / {movableMemories.length} 条
                        </span>
                        <button type="button"
                            disabled={!selectedBox || splitSelectedIds.length === 0 || splitSelectedIds.length > EVENT_BOX_LIVE_HARD_CAP
                                || Boolean(busyKey) || Boolean(pendingMemberChange) || Boolean(pendingSplitIds)}
                            onClick={() => setPendingSplitIds([...splitSelectedIds])}
                            style={{ border: '1px solid #93c5fd', borderRadius: 8, padding: '7px 10px', background: '#eff6ff', color: '#1d4ed8', fontSize: 10, fontWeight: 750, opacity: splitSelectedIds.length ? 1 : 0.5 }}>
                            拆分预览
                        </button>
                    </div>
                    {splitSelectedIds.length > EVENT_BOX_LIVE_HARD_CAP && (
                        <div style={{ marginTop: 5, fontSize: 9, color: '#b45309' }}>
                            单次最多拆分 {EVENT_BOX_LIVE_HARD_CAP} 条，请分批进行。
                        </div>
                    )}
                    {pendingSplitIds && (
                        <div style={{ marginTop: 10, padding: 10, border: '1px solid #bfdbfe', borderRadius: 10, background: '#fff' }}>
                            <div style={{ fontSize: 11, fontWeight: 750, color: '#1e3a8a' }}>拆分写入预览</div>
                            <div style={{ marginTop: 5, fontSize: 10, color: '#475569' }}>
                                来源事件：{selectedBox?.name || '当前事件'}
                                {' → '}
                                新事件：{splitName.trim() || `${selectedBox?.name || '当前事件'} · 拆分`}
                            </div>
                            <div style={{ marginTop: 5, fontSize: 9, color: '#64748b' }}>
                                将移动 {pendingSplitMemories.length} 条成员。原始正文、来源引用、剧情范围与现实记录时间均保持不变。
                            </div>
                            <div style={{ marginTop: 7, maxHeight: 150, overflowY: 'auto', display: 'grid', gap: 5 }}>
                                {pendingSplitMemories.map(node => (
                                    <div key={node.id} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 7, fontSize: 9, color: '#334155' }}>
                                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{node.content.slice(0, 220)}</div>
                                        <div style={{ marginTop: 3, color: '#94a3b8' }}>{node.archived ? '原为已归档成员' : '原为活跃成员'} · {node.sourceRefs?.length || 0} 条来源引用</div>
                                    </div>
                                ))}
                            </div>
                            <div style={{ marginTop: 8, fontSize: 9, lineHeight: 1.55, color: '#64748b' }}>
                                写入时数据库会重新核验成员归属、摘要覆盖和故事/世代/分支范围；任何一项不符，整批操作都会回滚。成员历史可逐条按相反顺序撤销。
                            </div>
                            <div style={{ display: 'flex', gap: 7, marginTop: 8 }}>
                                <button type="button"
                                    disabled={Boolean(busyKey) || pendingSplitMemories.length !== pendingSplitIds.length || pendingSplitIds.length === 0}
                                    onClick={() => void runAction('apply-event-split', async () => {
                                        if (!selectedBox) throw new Error('来源事件盒已变化，请刷新后重试');
                                        await onSplitMembers(selectedBox.id, pendingSplitIds, splitName.trim(), pendingSplitSnapshot || undefined);
                                        setPendingSplitIds(null);
                                        setPendingSplitSnapshot(null);
                                        setSplitSelectedIds([]);
                                        setSplitName('');
                                    }, '已创建独立事件盒，可在成员修改历史中逐条撤销')}
                                    style={{ flex: 1, padding: 8, borderRadius: 8, background: '#2563eb', color: '#fff', fontSize: 10, fontWeight: 750, opacity: busyKey ? 0.6 : 1 }}>
                                    {busyKey === 'apply-event-split' ? '拆分中…' : '确认拆分'}
                                </button>
                                <button type="button" disabled={Boolean(busyKey)} onClick={() => setPendingSplitIds(null)}
                                    style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 10 }}>
                                    返回修改
                                </button>
                            </div>
                        </div>
                    )}
                </div>
                {pendingMemberChange && <div style={{ marginTop: 10, padding: 10, border: '1px solid #c4b5fd', borderRadius: 10, background: '#faf8ff' }}>
                    <div style={{ fontSize: 11, fontWeight: 750, color: '#4c1d95' }}>写入前预览</div>
                    {pendingMemory && <div style={{ marginTop: 6, padding: 8, borderRadius: 8, background: '#fff', fontSize: 10, lineHeight: 1.55, color: '#334155' }}>
                        <div style={{ fontWeight: 700 }}>{pendingMemory.content.slice(0, 180) || pendingMemory.id}</div>
                        <div style={{ marginTop: 4, color: '#64748b' }}>
                            当前：{pendingSourceBox?.name || '来源事件盒'} · {pendingMemory.archived ? '已归档成员' : '活跃成员'}
                        </div>
                        <div style={{ marginTop: 3, color: '#64748b' }}>
                            变更后：{pendingMemberChange.kind === 'detach'
                                ? '独立记忆（解除事件盒绑定）'
                                : `${pendingTargetBox?.name || '目标事件盒'} · 活跃成员`}
                        </div>
                    </div>}
                    <div style={{ marginTop: 6, fontSize: 9, lineHeight: 1.5, color: '#64748b' }}>
                        只有点击下方确认后才会写入。确认时数据库会重新检查故事范围、成员状态、摘要覆盖和容量；若期间发生变化，操作会拒绝并保留原数据。
                    </div>
                    <div style={{ display: 'flex', gap: 7, marginTop: 8 }}>
                        <button type="button" disabled={Boolean(busyKey) || !pendingMemory || (pendingMemberChange.kind === 'move' && !pendingTargetBox)}
                            onClick={() => void runAction('apply-member-change', async () => {
                                await onMoveMemory(
                                    pendingMemberChange.sourceBoxId,
                                    pendingMemberChange.memoryNodeId,
                                    pendingMemberChange.targetBoxId,
                                );
                                setPendingMemberChange(null);
                            }, pendingMemberChange.kind === 'move' ? '记忆已移动到目标事件盒' : '记忆已解除绑定，可在历史中撤销')}
                            style={{ flex: 1, padding: 8, borderRadius: 8, background: '#4f46e5', color: '#fff', fontSize: 10, fontWeight: 750, opacity: busyKey ? 0.6 : 1 }}>
                            {busyKey === 'apply-member-change' ? '写入中…' : pendingMemberChange.kind === 'move' ? '确认移动' : '确认解绑'}
                        </button>
                        <button type="button" disabled={Boolean(busyKey)} onClick={() => setPendingMemberChange(null)}
                            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 10 }}>
                            取消
                        </button>
                    </div>
                </div>}
                {compatibleMemberTargets.length === 0 && <div style={{ marginTop: 6, fontSize: 9, color: '#92400e' }}>没有同时满足故事范围、未封盒和活成员容量限制的目标事件；仍可解除绑定。</div>}
            </div>}

            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 12, fontWeight: 750, color: '#334155' }}>成员修改历史</div>
                {membershipAudits.length === 0 ? <div style={{ padding: 8, color: '#94a3b8', fontSize: 10 }}>还没有移动或解绑记录。</div> :
                    membershipAudits.map(({ audit, sourceName }) => <div key={audit.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid #f1f5f9' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 10, color: '#334155' }}>
                                {sourceName} · {audit.action === 'attach' ? '从未归盒列表加入'
                                    : audit.action === 'merge' ? `合并至 ${boxById.get(audit.targetBoxId || '')?.name || '目标事件'}`
                                        : audit.action === 'detach' ? '解除绑定'
                                            : audit.action === 'split' ? `拆分至 ${boxById.get(audit.targetBoxId || '')?.name || '新事件'}`
                                                : `移动至 ${boxById.get(audit.targetBoxId || '')?.name || '目标事件'}`}
                            </div>
                            <div style={{ marginTop: 3, fontSize: 9, color: '#94a3b8' }}>
                                {memoryById.get(audit.memoryNodeId)?.content?.slice(0, 72) || audit.memoryNodeId}
                            </div>
                            <div style={{ marginTop: 3, fontSize: 9, color: '#94a3b8' }}>
                                {new Date(audit.at).toLocaleString('zh-CN')} · {audit.sourceCollection === 'unboxed' ? '原为未归盒成员' : audit.sourceCollection === 'archived' ? '原为已归档成员' : '原为活跃成员'}
                                {audit.action === 'merge' && audit.targetCollection === 'archived' ? ' · 合并后仍为已归档成员' : audit.action === 'merge' ? ' · 合并后为活跃成员' : ''}
                                {audit.undoneAt ? ' · 已撤销' : ''}
                            </div>
                        </div>
                        {!audit.undoneAt && <button type="button"
                            disabled={Boolean(busyKey) || latestActiveMembershipAuditBySource.get(audit.sourceBoxId) !== audit.id}
                            title={latestActiveMembershipAuditBySource.get(audit.sourceBoxId) === audit.id ? '撤销最近一次成员操作' : '请先撤销更新的成员操作'}
                            onClick={() => void runAction('undo-memory-' + audit.id, () => onUndoMemoryMove(audit.sourceBoxId, audit.id), '已恢复原事件盒成员关系')}
                            style={{ border: '1px solid #c7d2fe', borderRadius: 7, padding: '5px 8px', background: '#eef2ff', color: '#4338ca', fontSize: 10, opacity: latestActiveMembershipAuditBySource.get(audit.sourceBoxId) === audit.id ? 1 : 0.45 }}>
                            撤销
                        </button>}
                    </div>)}
            </div>
        </div>
    </section>;
}
