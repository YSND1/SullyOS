import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ClockCounterClockwise, LinkSimple, MagnifyingGlass, Plus, UsersThree, X } from '@phosphor-icons/react';
import type {
    StoryPersonGraph,
    StoryPersonRecord,
    StoryPersonRelationship,
    StoryPersonRelationshipType,
    StoryPersonReviewStatus,
    StoryPersonScope,
    StoryPersonState,
    StoryTheaterEntry,
} from '../../../types';
import { makeStoryTheaterId } from '../../../utils/storyTheater';
import {
    buildStoryPersonGraphElements,
    createEmptyStoryPersonGraph,
    normalizeStoryPersonGraph,
    selectVisibleStoryPeople,
    selectVisibleStoryRelationships,
} from '../../../utils/storyPersonGraph';
import { loadCytoscape, type CytoscapeInstance } from './MemoryEventGraphPanel';
import { resolveGraphNodeConnection } from '../../../utils/graphConnection';
import { useOS } from '../../../context/OSContext';

interface Props {
    rootEntry: StoryTheaterEntry;
    entries: StoryTheaterEntry[];
    initialBranchId: string;
    onBack: () => void;
    onSaveGraph: (graph: StoryPersonGraph, expectedUpdatedAt: number | null) => Promise<void>;
}

const RELATION_OPTIONS: Array<{ value: StoryPersonRelationshipType; label: string }> = [
    { value: 'parent', label: '父母' }, { value: 'child', label: '子女' },
    { value: 'sibling', label: '兄弟姐妹' }, { value: 'relative', label: '其他亲属' },
    { value: 'friend', label: '朋友' }, { value: 'lover', label: '恋人' },
    { value: 'spouse', label: '夫妻' }, { value: 'mentor', label: '师长 / 师父' },
    { value: 'student', label: '学生 / 徒弟' }, { value: 'superior', label: '上级' },
    { value: 'subordinate', label: '下级' }, { value: 'master', label: '主方' },
    { value: 'servant', label: '从属' }, { value: 'colleague', label: '同事' },
    { value: 'ally', label: '盟友' }, { value: 'enemy', label: '敌对' },
    { value: 'rival', label: '竞争者' }, { value: 'other', label: '自定义关系' },
];

const REVIEW_LABELS: Record<StoryPersonReviewStatus, string> = {
    user_confirmed: '用户确认',
    source_verified: '原文核实',
    ai_inferred: 'AI 推断',
    pending_review: '待审核',
    rejected: '已否定',
};

const STATE_LABELS: Record<StoryPersonState, string> = {
    active: '在世 / 活跃',
    deceased: '已故',
    missing: '失踪',
    unknown: '未知',
};

const fieldClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 outline-none focus:border-violet-300';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-40';
const EMPTY_ORIGIN_KEYS: string[] = [];

function entryLabel(entry: StoryTheaterEntry): string {
    return entry.branch ? `${entry.branch.name} · ${entry.title}` : `主线 · ${entry.title}`;
}

function getAncestorIds(entry: StoryTheaterEntry, family: StoryTheaterEntry[]): string[] {
    const result: string[] = [];
    const seen = new Set<string>([entry.id]);
    let parentId = entry.branch?.parentId;
    while (parentId && !seen.has(parentId)) {
        seen.add(parentId);
        result.push(parentId);
        parentId = family.find(item => item.id === parentId)?.branch?.parentId;
    }
    return result;
}

export default function StoryPersonGraphPanel({ rootEntry, entries, initialBranchId, onBack, onSaveGraph }: Props) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const cyRef = useRef<CytoscapeInstance | null>(null);
    const graphDragSourcePersonRef = useRef<string | null>(null);
    const graphDragHoverTargetPersonRef = useRef<string | null>(null);
    const family = useMemo(() => entries.filter(entry =>
        entry.id === rootEntry.id || entry.branch?.rootId === rootEntry.id
    ), [entries, rootEntry.id]);
    const [branchId, setBranchId] = useState(initialBranchId);
    const { characters } = useOS();
    const [graph, setGraph] = useState<StoryPersonGraph>(() =>
        normalizeStoryPersonGraph(rootEntry.personGraph || createEmptyStoryPersonGraph(rootEntry.id), rootEntry.id)
    );
    const [expectedGraphUpdatedAt, setExpectedGraphUpdatedAt] = useState<number | null>(() => rootEntry.personGraph?.updatedAt ?? null);
    const [query, setQuery] = useState('');
    const [selectedPersonId, setSelectedPersonId] = useState('');
    const [selectedRelationshipId, setSelectedRelationshipId] = useState('');
    const [showPersonForm, setShowPersonForm] = useState(false);
    const [showRelationshipForm, setShowRelationshipForm] = useState(false);
    const [personName, setPersonName] = useState('');
    const [personAliases, setPersonAliases] = useState('');
    const [personRole, setPersonRole] = useState('');
    const [personSummary, setPersonSummary] = useState('');
    const [personState, setPersonState] = useState<StoryPersonState>('active');
    const [fromPersonId, setFromPersonId] = useState('');
    const [toPersonId, setToPersonId] = useState('');
    const [relationType, setRelationType] = useState<StoryPersonRelationshipType>('friend');
    const [relationLabel, setRelationLabel] = useState('');
    const [relationDirection, setRelationDirection] = useState<'directed' | 'mutual'>('mutual');
    const [relationStart, setRelationStart] = useState('');
    const [relationEnd, setRelationEnd] = useState('');
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [graphError, setGraphError] = useState('');
    const [connectMode, setConnectMode] = useState(false);
    const connectModeRef = useRef(false);
    connectModeRef.current = connectMode;
    const [profileBindingDraft, setProfileBindingDraft] = useState('');
    const [profileBindingDraftPersonId, setProfileBindingDraftPersonId] = useState('');

    useEffect(() => {
        setGraph(normalizeStoryPersonGraph(
            rootEntry.personGraph || createEmptyStoryPersonGraph(rootEntry.id),
            rootEntry.id,
        ));
        setExpectedGraphUpdatedAt(rootEntry.personGraph?.updatedAt ?? null);
    }, [rootEntry.id, rootEntry.personGraph]);

    useEffect(() => {
        if (!family.some(entry => entry.id === branchId)) setBranchId(initialBranchId);
    }, [family, branchId, initialBranchId]);

    const activeBranch = family.find(entry => entry.id === branchId)
        || family.find(entry => entry.id === initialBranchId)
        || rootEntry;
    const generationId = activeBranch.memoryIdentity?.generationId;
    const targetScope: StoryPersonScope = {
        storyId: rootEntry.id,
        branchId: activeBranch.id,
        ...(generationId ? { generationId } : {}),
    };
    const ancestorIds = useMemo(() => getAncestorIds(activeBranch, family), [activeBranch, family]);
    const ancestorOriginKeys = activeBranch.branch?.forkOriginKeys || EMPTY_ORIGIN_KEYS;
    const originKeyStoryId = activeBranch.memoryIdentity?.storyId || rootEntry.memoryIdentity?.storyId || rootEntry.id;
    const forkSnapshotGraph = activeBranch.branch?.personGraphSnapshot;
    const visiblePeople = useMemo(
        () => selectVisibleStoryPeople(graph, targetScope, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotGraph),
        [graph, targetScope.storyId, targetScope.branchId, targetScope.generationId, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotGraph],
    );
    const visibleRelationships = useMemo(
        () => selectVisibleStoryRelationships(graph, targetScope, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotGraph),
        [graph, targetScope.storyId, targetScope.branchId, targetScope.generationId, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotGraph],
    );
    const needle = query.trim().toLocaleLowerCase();
    const filteredPeople = useMemo(() => !needle ? visiblePeople : visiblePeople.filter(person =>
        [person.name, person.role, person.identitySummary, ...person.aliases]
            .some(value => String(value || '').toLocaleLowerCase().includes(needle))
    ), [visiblePeople, needle]);
    const filteredPersonIds = useMemo(() => new Set(filteredPeople.map(person => person.id)), [filteredPeople]);
    const filteredRelationships = useMemo(() => visibleRelationships.filter(relationship =>
        filteredPersonIds.has(relationship.fromPersonId) && filteredPersonIds.has(relationship.toPersonId)
    ), [visibleRelationships, filteredPersonIds]);
    const elements = useMemo(
        () => buildStoryPersonGraphElements(filteredPeople, filteredRelationships),
        [filteredPeople, filteredRelationships],
    );
    const selectedPerson = visiblePeople.find(person => person.id === selectedPersonId);
    const selectedRelationship = visibleRelationships.find(relationship => relationship.id === selectedRelationshipId);
    const selectedPersonReadOnly = Boolean(selectedPerson && activeBranch.branch && selectedPerson.scope.branchId !== activeBranch.id);
    const selectedRelationshipReadOnly = Boolean(selectedRelationship && activeBranch.branch && selectedRelationship.scope.branchId !== activeBranch.id);
    const visiblePersonById = useMemo(() => new Map(visiblePeople.map(person => [person.id, person])), [visiblePeople]);

    useEffect(() => {
        if (!visiblePeople.some(person => person.id === selectedPersonId)) setSelectedPersonId('');
        if (!visibleRelationships.some(relationship => relationship.id === selectedRelationshipId)) setSelectedRelationshipId('');
        if (!visiblePeople.some(person => person.id === fromPersonId)) setFromPersonId(visiblePeople[0]?.id || '');
        if (!visiblePeople.some(person => person.id === toPersonId) || toPersonId === fromPersonId) {
            setToPersonId(visiblePeople.find(person => person.id !== fromPersonId)?.id || '');
        }
    }, [visiblePeople, visibleRelationships, selectedPersonId, selectedRelationshipId, fromPersonId, toPersonId]);

    useEffect(() => {
        let cancelled = false;
        let observer: ResizeObserver | undefined;
        setGraphError('');
        void loadCytoscape().then(cytoscape => {
            if (cancelled || !containerRef.current) return;
            const cy = cytoscape({
                container: containerRef.current,
                elements: [...elements.nodes, ...elements.edges],
                minZoom: 0.25,
                maxZoom: 2.4,
                wheelSensitivity: 0.2,
                style: [
                    { selector: 'node', style: {
                        'background-color': '#f5f3ff', 'border-color': '#8b5cf6', 'border-width': 2,
                        shape: 'round-rectangle', width: 190, height: 68, label: 'data(displayLabel)',
                        color: '#312e81', 'font-size': 12, 'font-weight': 700, 'text-wrap': 'wrap',
                        'text-max-width': 176, 'text-valign': 'center', 'text-halign': 'center',
                    } },
                    { selector: 'node:selected', style: { 'background-color': '#6d5bd0', 'border-color': '#4c3da8', color: '#fff' } },
                    { selector: 'node.deceased', style: { 'background-color': '#e2e8f0', 'border-color': '#94a3b8', color: '#475569' } },
                    { selector: 'node.ai_inferred, node.pending_review', style: { 'border-style': 'dashed', 'border-color': '#d97706' } },
                    { selector: 'node.rejected', style: { opacity: 0.35, 'border-color': '#94a3b8' } },
                    { selector: 'edge', style: {
                        width: 2, 'line-color': '#94a3b8', 'target-arrow-color': '#94a3b8',
                        'target-arrow-shape': 'triangle', 'curve-style': 'bezier', label: 'data(label)',
                        'font-size': 9, color: '#475569', 'text-background-color': '#fff', 'text-background-opacity': 0.9,
                    } },
                    { selector: 'edge.mutual', style: { 'target-arrow-shape': 'none' } },
                    { selector: 'edge.spouse, edge.lover', style: { 'line-color': '#db2777', 'target-arrow-color': '#db2777', width: 3 } },
                    { selector: 'edge.parent, edge.child, edge.sibling, edge.relative', style: { 'line-color': '#7c3aed', 'target-arrow-color': '#7c3aed' } },
                    { selector: 'edge.friend, edge.ally', style: { 'line-color': '#0f766e', 'target-arrow-color': '#0f766e' } },
                    { selector: 'edge.enemy, edge.rival', style: { 'line-color': '#dc2626', 'target-arrow-color': '#dc2626' } },
                    { selector: 'edge.ai_inferred, edge.pending_review', style: { 'line-style': 'dashed' } },
                    { selector: 'edge.rejected, edge.ended', style: { opacity: 0.35, 'line-style': 'dotted' } },
                ],
                layout: { name: 'dagre', rankDir: 'LR', nodeSep: 38, rankSep: 70, padding: 22 },
            });
            // Drag between person nodes to prefill both endpoints and open the
            // existing relationship editor. The user still chooses the relation type
            // and direction before the edge is persisted.
            cy.nodes().forEach(node => {
                if (connectModeRef.current) node.ungrabify();
                else node.grabify();
            });
            cy.on('tapstart', 'node', event => {
                if (!connectModeRef.current) return;
                graphDragSourcePersonRef.current = String(event.target.data('personId') || '');
                graphDragHoverTargetPersonRef.current = null;
            });
            // Track the actual hovered drop node across mouse and touch gestures.
            cy.on('tapdragover', 'node', event => {
                if (connectModeRef.current && graphDragSourcePersonRef.current) {
                    graphDragHoverTargetPersonRef.current = String(event.target.data('personId') || '');
                }
            });
            cy.on('tapdragout', 'node', event => {
                if (connectModeRef.current
                    && graphDragHoverTargetPersonRef.current === String(event.target.data('personId') || '')) {
                    graphDragHoverTargetPersonRef.current = null;
                }
            });
            cy.on('tapend', event => {
                if (!connectModeRef.current || !graphDragSourcePersonRef.current) return;
                const connection = resolveGraphNodeConnection(
                    graphDragSourcePersonRef.current,
                    graphDragHoverTargetPersonRef.current,
                );
                graphDragSourcePersonRef.current = null;
                graphDragHoverTargetPersonRef.current = null;
                if (!connection) return;
                const { sourceId: fromId, targetId: toId } = connection;
                setFromPersonId(fromId);
                setToPersonId(toId);
                setShowPersonForm(false);
                setShowRelationshipForm(true);
                connectModeRef.current = false;
                setConnectMode(false);
                cy.nodes().forEach(node => node.grabify());
                setSelectedPersonId('');
                setSelectedRelationshipId('');
                const fromName = visiblePersonById.get(fromId)?.name || '人物 A';
                const toName = visiblePersonById.get(toId)?.name || '人物 B';
                setFeedback(`已选择“${fromName}”和“${toName}”作为连线两端。选择关系类型和方向后保存即可。`);
            });
            cy.on('tap', 'node', event => {
                setSelectedPersonId(String(event.target.data('personId') || ''));
                setSelectedRelationshipId('');
            });
            cy.on('tap', 'edge', event => {
                setSelectedRelationshipId(String(event.target.data('relationshipId') || ''));
                setSelectedPersonId('');
            });
            cy.fit(undefined, 26);
            cyRef.current = cy;
            if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
                observer = new ResizeObserver(() => cy.resize());
                observer.observe(containerRef.current);
            }
        }).catch(error => {
            if (!cancelled) setGraphError(error instanceof Error ? error.message : '人物关系图加载失败');
        });
        return () => {
            cancelled = true;
            observer?.disconnect();
            cyRef.current?.destroy();
            cyRef.current = null;
        };
    }, [elements]);

    const toggleConnectMode = () => {
        const next = !connectModeRef.current;
        connectModeRef.current = next;
        graphDragSourcePersonRef.current = null;
        graphDragHoverTargetPersonRef.current = null;
        setConnectMode(next);
        cyRef.current?.nodes().forEach(node => {
            if (next) node.ungrabify();
            else node.grabify();
        });
    };

    const persist = async (nextValue: StoryPersonGraph, successMessage: string): Promise<boolean> => {
        const next = normalizeStoryPersonGraph({ ...nextValue, updatedAt: Date.now() }, rootEntry.id);
        setSaving(true);
        setFeedback('');
        try {
            await onSaveGraph(next, expectedGraphUpdatedAt);
            setGraph(next);
            setExpectedGraphUpdatedAt(next.updatedAt);
            setFeedback(successMessage);
            return true;
        } catch (error) {
            setFeedback(error instanceof Error ? error.message : '保存失败，原数据未覆盖');
            return false;
        } finally {
            setSaving(false);
        }
    };

    const addPerson = async () => {
        const name = personName.trim();
        if (!name) return;
        const now = Date.now();
        const aliases = [...new Set(personAliases.split(/[,，、\n]/).map(item => item.trim()).filter(Boolean))];
        const person: StoryPersonRecord = {
            id: makeStoryTheaterId(),
            scope: targetScope,
            name,
            aliases,
            ...(personRole.trim() ? { role: personRole.trim() } : {}),
            ...(personSummary.trim() ? { identitySummary: personSummary.trim() } : {}),
            state: personState,
            firstSeenRefs: [],
            sourceRefs: [],
            reviewStatus: 'user_confirmed',
            createdAt: now,
            updatedAt: now,
        };
        const saved = await persist({ ...graph, people: [...graph.people, person] }, '人物已添加。手动录入内容标记为用户确认。');
        if (!saved) return;
        setPersonName('');
        setPersonAliases('');
        setPersonRole('');
        setPersonSummary('');
        setPersonState('active');
        setShowPersonForm(false);
        setSelectedPersonId(person.id);
    };

    const addRelationship = async () => {
        if (!fromPersonId || !toPersonId || fromPersonId === toPersonId || (relationType === 'other' && !relationLabel.trim())) return;
        const now = Date.now();
        const relationship: StoryPersonRelationship = {
            id: makeStoryTheaterId(),
            scope: targetScope,
            fromPersonId,
            toPersonId,
            type: relationType,
            ...(relationType === 'other' && relationLabel.trim() ? { customLabel: relationLabel.trim() } : {}),
            direction: relationDirection,
            state: relationEnd.trim() ? 'ended' : 'active',
            ...(relationStart.trim() ? { validFrom: { label: relationStart.trim(), confidence: 'explicit' as const } } : {}),
            ...(relationEnd.trim() ? { validTo: { label: relationEnd.trim(), confidence: 'explicit' as const } } : {}),
            sourceRefs: [],
            reviewStatus: 'user_confirmed',
            createdAt: now,
            updatedAt: now,
        };
        const saved = await persist({ ...graph, relationships: [...graph.relationships, relationship] }, '人物关系已保存，并保留所属分支和故事时间。');
        if (!saved) return;
        setShowRelationshipForm(false);
        setRelationLabel('');
        setRelationStart('');
        setRelationEnd('');
        setSelectedRelationshipId(relationship.id);
        setSelectedPersonId('');
    };

    const updateRelationship = async (relationship: StoryPersonRelationship, patch: Partial<StoryPersonRelationship>, message: string): Promise<boolean> => {
        if (activeBranch.branch && relationship.scope.branchId !== activeBranch.id) {
            setFeedback('祖先分支快照中的人物关系为只读。请在当前分支新建关系。');
            return false;
        }
        const next = {
            ...graph,
            relationships: graph.relationships.map(item => item.id === relationship.id
                ? { ...item, ...patch, updatedAt: Date.now() }
                : item),
        };
        return persist(next, message);
    };

    const updatePerson = async (person: StoryPersonRecord, patch: Partial<StoryPersonRecord>, message: string): Promise<boolean> => {
        if (activeBranch.branch && person.scope.branchId !== activeBranch.id) {
            setFeedback('祖先分支快照中的人物档案为只读。请在当前分支新建人物档案。');
            return false;
        }
        const next = {
            ...graph,
            people: graph.people.map(item => item.id === person.id
                ? { ...item, ...patch, updatedAt: Date.now() }
                : item),
        };
        return persist(next, message);
    };

    const saveCharacterProfileBinding = async () => {
        if (!selectedPerson) return;
        const profileId = profileBindingDraftPersonId === selectedPerson.id
            ? profileBindingDraft
            : selectedPerson.characterProfileId || '';
        if (profileId) {
            const duplicate = graph.people.find(person =>
                person.id !== selectedPerson.id
                && person.characterProfileId === profileId
                && person.characterProfileLinkStatus === 'user_confirmed'
                && person.scope.storyId === selectedPerson.scope.storyId
                && person.scope.generationId === selectedPerson.scope.generationId
                && person.scope.branchId === selectedPerson.scope.branchId
            );
            if (duplicate) {
                setFeedback(`该角色卡已明确绑定到人物“${duplicate.name}”。请先检查是否重复建档。`);
                return;
            }
        }
        const saved = await updatePerson(selectedPerson, profileId
            ? { characterProfileId: profileId, characterProfileLinkStatus: 'user_confirmed' }
            : { characterProfileId: undefined, characterProfileLinkStatus: undefined },
        profileId ? '人物与角色卡的绑定已由用户确认。' : '人物与角色卡的绑定已解除。');
        if (!saved) return;
        setProfileBindingDraft(profileId);
        setProfileBindingDraftPersonId(selectedPerson.id);
    };

    const selectedProfileBinding = profileBindingDraftPersonId === selectedPerson?.id
        ? profileBindingDraft
        : selectedPerson?.characterProfileId || '';

    const selectedPersonRelations = selectedPerson
        ? visibleRelationships.filter(relationship => relationship.fromPersonId === selectedPerson.id || relationship.toPersonId === selectedPerson.id)
        : [];

    return <div className='h-full w-full flex flex-col bg-stone-100 text-slate-800'>
        <header className='story-safe-header shrink-0 border-b border-slate-200 bg-stone-100'>
            <div className='flex h-16 items-center gap-3 px-4'>
                <button type='button' onClick={onBack} className='grid h-9 w-9 place-items-center rounded-full bg-white text-slate-600'><ArrowLeft size={18} /></button>
                <div className='min-w-0 flex-1'>
                    <div className='text-[9px] font-bold uppercase tracking-[.2em] text-violet-500'>Story Archive</div>
                    <h1 className='truncate text-base font-semibold'>人物关系网</h1>
                </div>
                <span className='rounded-full bg-violet-50 px-2.5 py-1 text-[9px] font-semibold text-violet-700'>{graph.people.length} 人 · {graph.relationships.length} 条关系</span>
            </div>
        </header>

        <main className='min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4'>
            <section className='mx-auto max-w-5xl space-y-3'>
                <div className='rounded-2xl border border-slate-200 bg-white p-3 shadow-sm'>
                    <div className='flex flex-wrap items-center gap-2'>
                        <label className='min-w-0 flex-1'>
                            <span className='mb-1 block text-[9px] font-semibold text-slate-500'>当前查看的世界 / 分支</span>
                            <select className={fieldClass} value={activeBranch.id} onChange={event => setBranchId(event.target.value)}>
                                {family.map(entry => <option key={entry.id} value={entry.id}>{entryLabel(entry)}</option>)}
                            </select>
                        </label>
                        <div className='rounded-xl bg-slate-50 px-3 py-2'>
                            <div className='text-[9px] text-slate-400'>世代范围</div>
                            <div className='mt-1 text-[10px] font-semibold text-slate-700'>{activeBranch.memoryIdentity?.generationLabel || '未明确归类'}</div>
                        </div>
                    </div>
                    {!generationId && <p className='mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[9px] leading-5 text-amber-800'>当前分支尚未明确设置世代。系统只显示同样未设置世代的人物，不会猜测或跨世代合并。</p>}
                    <div className='mt-3 flex flex-wrap items-center justify-between gap-2'>
                        <label className='flex min-w-[180px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2'>
                            <MagnifyingGlass size={14} className='text-slate-400' />
                            <input value={query} onChange={event => setQuery(event.target.value)} placeholder='搜索人物姓名、别名或身份' className='min-w-0 flex-1 bg-transparent text-[10px] outline-none' />
                        </label>
                        <button type='button' onClick={() => { setShowPersonForm(value => !value); setShowRelationshipForm(false); }} className={`${buttonClass} bg-violet-600 text-white`}><Plus size={13} /> 新增人物</button>
                        <button type='button' disabled={visiblePeople.length < 2} onClick={() => { setShowRelationshipForm(value => !value); setShowPersonForm(false); }} className={`${buttonClass} border border-slate-200 bg-white text-slate-700`}><LinkSimple size={13} /> 新增关系</button>
                    </div>
                </div>

                {showPersonForm && <section className='rounded-2xl border border-violet-200 bg-white p-4 shadow-sm'>
                    <div className='mb-3 flex items-center justify-between'><h2 className='text-sm font-semibold'>建立人物档案</h2><button type='button' onClick={() => setShowPersonForm(false)} className='text-slate-400'><X size={15} /></button></div>
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                        <label className='text-[9px] font-semibold text-slate-500'>姓名<input value={personName} onChange={event => setPersonName(event.target.value)} className={`${fieldClass} mt-1`} placeholder='输入人物姓名' /></label>
                        <label className='text-[9px] font-semibold text-slate-500'>身份 / 职位<input value={personRole} onChange={event => setPersonRole(event.target.value)} className={`${fieldClass} mt-1`} placeholder='例如：丞相、探花' /></label>
                        <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>别名（用逗号分隔）<input value={personAliases} onChange={event => setPersonAliases(event.target.value)} className={`${fieldClass} mt-1`} placeholder='曾用名、称呼、别称' /></label>
                        <label className='text-[9px] font-semibold text-slate-500'>人物状态<select value={personState} onChange={event => setPersonState(event.target.value as StoryPersonState)} className={`${fieldClass} mt-1`}>{Object.entries(STATE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                        <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>身份说明<textarea value={personSummary} onChange={event => setPersonSummary(event.target.value)} rows={2} className={`${fieldClass} mt-1 resize-y`} placeholder='填写已确认的人物信息' /></label>
                    </div>
                    <p className='mt-2 text-[9px] leading-5 text-slate-500'>这条档案归属于当前故事、世代和分支。手动添加会标记为“用户确认”；同名人物不会自动合并。</p>
                    <div className='mt-3 flex justify-end gap-2'><button type='button' onClick={() => setShowPersonForm(false)} className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>取消</button><button type='button' disabled={!personName.trim() || saving} onClick={() => void addPerson()} className={`${buttonClass} bg-violet-600 text-white`}>{saving ? '保存中…' : '保存人物'}</button></div>
                </section>}

                {showRelationshipForm && <section className='rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm'>
                    <div className='mb-3 flex items-center justify-between'><h2 className='text-sm font-semibold'>建立人物关系</h2><button type='button' onClick={() => setShowRelationshipForm(false)} className='text-slate-400'><X size={15} /></button></div>
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                        <label className='text-[9px] font-semibold text-slate-500'>人物 A<select value={fromPersonId} onChange={event => setFromPersonId(event.target.value)} className={`${fieldClass} mt-1`}>{visiblePeople.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
                        <label className='text-[9px] font-semibold text-slate-500'>人物 B<select value={toPersonId} onChange={event => setToPersonId(event.target.value)} className={`${fieldClass} mt-1`}>{visiblePeople.filter(person => person.id !== fromPersonId).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
                        <label className='text-[9px] font-semibold text-slate-500'>关系类型<select value={relationType} onChange={event => setRelationType(event.target.value as StoryPersonRelationshipType)} className={`${fieldClass} mt-1`}>{RELATION_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                        <label className='text-[9px] font-semibold text-slate-500'>关系方向<select value={relationDirection} onChange={event => setRelationDirection(event.target.value as 'directed' | 'mutual')} className={`${fieldClass} mt-1`}><option value='mutual'>双向关系</option><option value='directed'>有方向关系（A → B）</option></select></label>
                        {relationType === 'other' && <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>自定义关系名称<input value={relationLabel} onChange={event => setRelationLabel(event.target.value)} className={`${fieldClass} mt-1`} placeholder='输入关系名称' /></label>}
                        <label className='text-[9px] font-semibold text-slate-500'>关系开始时间<input value={relationStart} onChange={event => setRelationStart(event.target.value)} className={`${fieldClass} mt-1`} placeholder='例如：兰历 38 年' /></label>
                        <label className='text-[9px] font-semibold text-slate-500'>关系结束时间（可不填）<input value={relationEnd} onChange={event => setRelationEnd(event.target.value)} className={`${fieldClass} mt-1`} placeholder='未结束则留空' /></label>
                    </div>
                    <p className='mt-2 text-[9px] leading-5 text-slate-500'>关系属于当前分支。手动录入标记为“用户确认”；填入结束时间会保留为历史关系，不会删除旧记录。</p>
                    <div className='mt-3 flex justify-end gap-2'><button type='button' onClick={() => setShowRelationshipForm(false)} className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>取消</button><button type='button' disabled={!fromPersonId || !toPersonId || fromPersonId === toPersonId || (relationType === 'other' && !relationLabel.trim()) || saving} onClick={() => void addRelationship()} className={`${buttonClass} bg-emerald-600 text-white`}>{saving ? '保存中…' : '保存关系'}</button></div>
                </section>}

                {feedback && <div className='rounded-xl border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-600'>{feedback}</div>}
                {graphError && <div className='rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] text-rose-700'>图形引擎：{graphError}。人物列表仍可继续使用。</div>}

                <section className='overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm'>
                    <div className='flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5'>
                        <div className='flex items-center gap-2 text-[11px] font-semibold text-slate-700'><UsersThree size={15} /> 人物网络图</div>
                        <div className='flex items-center gap-2'>
                            <span className='text-[9px] text-slate-400'>点击人物或连线查看详情</span>
                            <button type='button' onClick={toggleConnectMode} aria-pressed={connectMode}
                                className={`rounded-lg border px-2.5 py-1.5 text-[9px] font-bold ${connectMode ? 'border-violet-400 bg-violet-100 text-violet-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                                {connectMode ? '退出连线模式' : '连线模式'}
                            </button>
                        </div>
                    </div>
                    <div ref={containerRef} className='w-full bg-gradient-to-br from-violet-50/60 to-stone-50' style={{ height: 340 }} />
                    <div className='border-t border-slate-100 px-3 py-2 text-[9px] leading-5 text-slate-400'>
                        {connectMode ? '连线模式已开启：拖动一个人物节点并释放到另一个人物节点，系统会带入两端人物，再由你选择关系类型和方向。' : '开启连线模式后，可直接拖动一个人物节点到另一个人物节点来创建关系。'}
                    </div>
                    {filteredPeople.length === 0 && <div className='border-t border-slate-100 px-4 py-8 text-center text-[10px] leading-5 text-slate-400'>当前范围还没有人物档案。可以先添加人物，再建立关系。</div>}
                </section>

                {selectedPerson && <section className='rounded-2xl border border-violet-200 bg-white p-4 shadow-sm'>
                    <div className='flex items-start justify-between gap-3'><div className='min-w-0'><h2 className='text-base font-semibold'>{selectedPerson.name}</h2><p className='mt-1 text-[10px] text-slate-500'>{selectedPerson.role || '身份尚未记录'} · {STATE_LABELS[selectedPerson.state]}</p></div><span className='shrink-0 rounded-full bg-violet-50 px-2.5 py-1 text-[9px] font-semibold text-violet-700'>{REVIEW_LABELS[selectedPerson.reviewStatus]}</span></div>
                    {selectedPerson.aliases.length > 0 && <p className='mt-2 text-[10px] text-slate-500'>别名：{selectedPerson.aliases.join('、')}</p>}
                    {selectedPersonReadOnly && <p className='mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[9px] leading-5 text-slate-500'>这是分叉时冻结的祖先人物档案。为保持时间边界，不能在此分支直接修改；请新建当前分支人物记录。</p>}
                    {selectedPerson.identitySummary && <p className='mt-2 whitespace-pre-wrap text-[10px] leading-5 text-slate-600'>{selectedPerson.identitySummary}</p>}
                    <div className='mt-3 rounded-xl border border-slate-100 bg-stone-50 p-3'>
                        <label className='block text-[9px] font-semibold text-slate-600'>对应 SullyOS 角色卡（必须人工确认）
                            <select
                                value={selectedProfileBinding}
                                onChange={event => {
                                    setProfileBindingDraft(event.target.value);
                                    setProfileBindingDraftPersonId(selectedPerson.id);
                                }}
                                className={`${fieldClass} mt-1`}
                                disabled={selectedPersonReadOnly}
                            >
                                <option value=''>不绑定角色卡</option>
                                {characters.map(character => <option key={character.id} value={character.id}>{character.name}</option>)}
                            </select>
                        </label>
                        <p className='mt-1 text-[9px] leading-5 text-slate-500'>
                            只有点击确认后，这个人物档案才可作为该角色的稳定知识持有人 ID。系统不会按姓名、别名或角色卡名称自动匹配；不同世代 / 分支请分别核对。
                        </p>
                        <div className='mt-2 flex items-center justify-between gap-2'>
                            <span className='text-[9px] text-slate-400'>
                                {selectedPerson.characterProfileLinkStatus === 'user_confirmed' && selectedPerson.characterProfileId
                                    ? `已确认绑定：${characters.find(character => character.id === selectedPerson.characterProfileId)?.name || '角色卡已不存在'}`
                                    : selectedPerson.characterProfileId ? '绑定待确认' : '尚未绑定'}
                            </span>
                            <button type='button' disabled={saving || selectedPersonReadOnly} onClick={() => void saveCharacterProfileBinding()} className={`${buttonClass} bg-violet-600 text-white`}>
                                {selectedProfileBinding ? '确认角色绑定' : '解除绑定'}
                            </button>
                        </div>
                    </div>
                    <div className='mt-3 flex flex-wrap gap-2'>
                        {selectedPerson.reviewStatus !== 'user_confirmed' && <button type='button' disabled={saving || selectedPersonReadOnly} onClick={() => void updatePerson(selectedPerson, { reviewStatus: 'user_confirmed' }, '人物已标记为用户确认')} className={`${buttonClass} bg-emerald-50 text-emerald-700`}><Check size={13} /> 确认人物</button>}
                        {selectedPerson.reviewStatus !== 'rejected' && <button type='button' disabled={saving || selectedPersonReadOnly} onClick={() => void updatePerson(selectedPerson, { reviewStatus: 'rejected' }, '人物已标记为否定，历史记录仍保留')} className={`${buttonClass} bg-rose-50 text-rose-700`}><X size={13} /> 否定记录</button>}
                    </div>
                    <div className='mt-3 border-t border-slate-100 pt-3'><div className='mb-2 text-[10px] font-semibold text-slate-600'>当前范围内的关系（{selectedPersonRelations.length}）</div>
                        {selectedPersonRelations.length === 0 ? <p className='text-[9px] text-slate-400'>尚无关系记录。</p> : selectedPersonRelations.map(relationship => {
                            const otherId = relationship.fromPersonId === selectedPerson.id ? relationship.toPersonId : relationship.fromPersonId;
                            const other = visiblePersonById.get(otherId);
                            const label = relationship.type === 'other' ? relationship.customLabel : RELATION_OPTIONS.find(option => option.value === relationship.type)?.label;
                            return <button key={relationship.id} type='button' onClick={() => { setSelectedRelationshipId(relationship.id); setSelectedPersonId(''); }} className='flex w-full items-center justify-between gap-3 border-b border-slate-50 py-2 text-left'><span className='text-[10px] text-slate-700'>{label} · {other?.name || '未知人物'}</span><span className='text-[9px] text-slate-400'>{relationship.state === 'active' ? '进行中' : relationship.state === 'ended' ? '已结束' : '不确定'}</span></button>;
                        })}
                    </div>
                </section>}

                {selectedRelationship && <section className='rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm'>
                    <div className='flex items-start justify-between gap-3'><div><h2 className='text-sm font-semibold'>关系详情</h2><p className='mt-1 text-[10px] text-slate-600'>{visiblePersonById.get(selectedRelationship.fromPersonId)?.name || '人物 A'} → {visiblePersonById.get(selectedRelationship.toPersonId)?.name || '人物 B'}</p></div><span className='rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-semibold text-emerald-700'>{REVIEW_LABELS[selectedRelationship.reviewStatus]}</span></div>
                    <p className='mt-2 text-[11px] font-semibold text-slate-800'>{selectedRelationship.type === 'other' ? selectedRelationship.customLabel : RELATION_OPTIONS.find(option => option.value === selectedRelationship.type)?.label} · {selectedRelationship.direction === 'mutual' ? '双向' : '有方向'}</p>
                    <p className='mt-1 text-[9px] text-slate-500'>故事时间：{selectedRelationship.validFrom?.label || '起始时间未注明'} — {selectedRelationship.validTo?.label || '未注明结束时间'}</p>
                    <p className='mt-1 text-[9px] text-slate-500'>所属分支：{family.find(entry => entry.id === selectedRelationship.scope.branchId)?.branch?.name || '主线'} · {selectedRelationship.state === 'active' ? '进行中' : selectedRelationship.state === 'ended' ? '已结束' : '不确定'}</p>
                    <div className='mt-3 flex flex-wrap gap-2'>
                        {selectedRelationshipReadOnly && <p className='mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[9px] leading-5 text-slate-500'>这是分叉时冻结的祖先关系。请在当前分支新建关系，不要改写祖先记录。</p>}
                         {selectedRelationship.state === 'active' && <button type='button' disabled={saving || selectedRelationshipReadOnly} onClick={() => void updateRelationship(selectedRelationship, { state: 'ended', validTo: selectedRelationship.validTo || { label: '结束时间未记录', confidence: 'unknown' } }, '关系已结束，历史记录保留')} className={`${buttonClass} bg-amber-50 text-amber-800`}><ClockCounterClockwise size={13} /> 标记关系结束</button>}
                        {selectedRelationship.reviewStatus !== 'user_confirmed' && <button type='button' disabled={saving || selectedRelationshipReadOnly} onClick={() => void updateRelationship(selectedRelationship, { reviewStatus: 'user_confirmed' }, '关系已标记为用户确认')} className={`${buttonClass} bg-emerald-50 text-emerald-700`}><Check size={13} /> 确认关系</button>}
                        {selectedRelationship.reviewStatus !== 'rejected' && <button type='button' disabled={saving || selectedRelationshipReadOnly} onClick={() => void updateRelationship(selectedRelationship, { reviewStatus: 'rejected' }, '关系已标记为否定，历史记录仍保留')} className={`${buttonClass} bg-rose-50 text-rose-700`}><X size={13} /> 否定关系</button>}
                    </div>
                    <p className='mt-3 text-[9px] leading-5 text-slate-400'>来源证据选择、AI 关系候选审核、人物合并与跨世代身份映射界面尚待后续开发。</p>
                </section>}

                <section className='rounded-2xl border border-slate-200 bg-white p-3'>
                    <h2 className='mb-2 text-[10px] font-semibold text-slate-600'>当前可见人物（{filteredPeople.length}）</h2>
                    {filteredPeople.length === 0 ? <p className='py-4 text-center text-[9px] text-slate-400'>没有匹配的人物。</p> : <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                        {filteredPeople.map(person => <button key={person.id} type='button' onClick={() => { setSelectedPersonId(person.id); setSelectedRelationshipId(''); }} className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left ${selectedPersonId === person.id ? 'border-violet-300 bg-violet-50' : 'border-slate-100 bg-stone-50'}`}>
                            <span className='min-w-0'><span className='block truncate text-[10px] font-semibold text-slate-700'>{person.name}</span><span className='mt-0.5 block truncate text-[9px] text-slate-400'>{person.role || person.aliases.join('、') || '未补充身份'}</span></span>
                            <span className='shrink-0 text-[8px] text-slate-400'>{REVIEW_LABELS[person.reviewStatus]}</span>
                        </button>)}
                    </div>}
                </section>
                <p className='px-1 text-[9px] leading-5 text-slate-400'>人物关系网是独立模块，不会把事件图中的“人物”记忆关联误当成人物之间的关系。当前为手动建档和关系维护基础版；AI 自动提取、原文来源选择、人物合并和跨世代身份审核仍待开发。</p>
            </section>
        </main>
    </div>;
}
