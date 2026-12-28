import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Check, ClockCounterClockwise, Plus, MagnifyingGlass, ShieldCheck, X } from '@phosphor-icons/react';
import type {
    StoryCanonArchive,
    StoryCanonCategory,
    StoryCanonRecord,
    StoryCanonReviewStatus,
    StoryCanonScope,
    StoryCanonScopeLevel,
    StoryCanonVector,
    StoryTheaterEntry,
} from '../../../types';
import { makeStoryTheaterId } from '../../../utils/storyTheater';

const EMPTY_CANON_ORIGIN_KEYS: string[] = [];
import { DB } from '../../../utils/db';
import { matchesAllSearchTerms } from '../../../utils/storyTextSearch';
import { getEmbeddingConfig } from '../../../utils/memoryPalace/embedding';
import { indexStoryCanonRecord, removeStoryCanonVectorIndex, searchStoryCanonRecords, storyCanonContentHash, type StoryCanonSearchResult } from '../../../utils/storyCanonEmbedding';
import {
    findCurrentStoryCanonRecord,
    createEmptyStoryCanonArchive,
    createStoryCanonRecord,
    normalizeStoryCanonArchive,
    reviseStoryCanonRecord,
    selectPromptEligibleStoryCanonRecords,
    selectVisibleStoryCanonRecords,
    storyCanonRecordAtVersion,
} from '../../../utils/storyCanon';

interface Props {
    rootEntry: StoryTheaterEntry;
    entries: StoryTheaterEntry[];
    initialBranchId: string;
    onBack: () => void;
    onSaveArchive: (archive: StoryCanonArchive, expectedUpdatedAt: number) => Promise<void>;
}

type ReviewFilter = 'all' | 'prompt' | 'review';

const CATEGORY_OPTIONS: Array<{ value: StoryCanonCategory; label: string }> = [
    { value: 'worldview', label: '世界观背景' },
    { value: 'world_rule', label: '世界规则' },
    { value: 'character', label: '人物设定' },
    { value: 'relationship', label: '关系背景' },
    { value: 'location', label: '地点' },
    { value: 'organization', label: '组织 / 阵营' },
    { value: 'item', label: '物品 / 道具' },
    { value: 'ability', label: '能力与限制' },
    { value: 'timeline', label: '时间与历史' },
    { value: 'agreement', label: '长期约定' },
    { value: 'other', label: '其他设定' },
];

const REVIEW_LABELS: Record<StoryCanonReviewStatus, string> = {
    user_confirmed: '用户确认',
    source_verified: '原文核实',
    ai_inferred: 'AI 推断',
    pending_review: '待审核',
    rejected: '已否定',
};

const fieldClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 outline-none focus:border-violet-300';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-40';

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

function scopeLabel(scope: StoryCanonScope, family: StoryTheaterEntry[]): string {
    if (scope.level === 'story') return '整个故事家族';
    if (scope.level === 'generation') {
        const generation = family.find(item => item.memoryIdentity?.generationId === scope.generationId)?.memoryIdentity?.generationLabel;
        return generation ? `世代：${generation}` : `世代：${scope.generationId}`;
    }
    const branch = family.find(item => item.id === scope.branchId);
    const branchName = branch ? entryLabel(branch) : (scope.branchId || '未知分支');
    return scope.inheritToDescendants ? `${branchName}（允许后代读取）` : branchName;
}

function currentScope(level: StoryCanonScopeLevel, rootId: string, branch: StoryTheaterEntry): StoryCanonScope | undefined {
    if (level === 'story') return { storyId: rootId, level: 'story' };
    if (level === 'generation') {
        const generationId = branch.memoryIdentity?.generationId;
        return generationId ? { storyId: rootId, level: 'generation', generationId } : undefined;
    }
    return {
        storyId: rootId,
        level: 'branch',
        ...(branch.memoryIdentity?.generationId ? { generationId: branch.memoryIdentity.generationId } : {}),
        branchId: branch.id,
        inheritToDescendants: false,
    };
}

export default function StoryCanonPanel({ rootEntry, entries, initialBranchId, onBack, onSaveArchive }: Props) {
    const family = useMemo(() => entries.filter(entry =>
        entry.id === rootEntry.id || entry.branch?.rootId === rootEntry.id
    ), [entries, rootEntry.id]);
    const [branchId, setBranchId] = useState(initialBranchId);
    const [archive, setArchive] = useState<StoryCanonArchive>(() =>
        normalizeStoryCanonArchive(rootEntry.storyCanon || createEmptyStoryCanonArchive(rootEntry.id, rootEntry.createdAt || rootEntry.updatedAt), rootEntry.id)
    );
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<ReviewFilter>('all');
    const [selectedId, setSelectedId] = useState('');
    const [editing, setEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [vectorRows, setVectorRows] = useState<StoryCanonVector[]>([]);
    const [vectorizing, setVectorizing] = useState(false);
    const [semanticLoading, setSemanticLoading] = useState(false);
    const [semanticResults, setSemanticResults] = useState<StoryCanonSearchResult[]>([]);
    const semanticRequestIdRef = useRef(0);
    const [formTitle, setFormTitle] = useState('');
    const [formCategory, setFormCategory] = useState<StoryCanonCategory>('world_rule');
    const [formContent, setFormContent] = useState('');
    const [formTags, setFormTags] = useState('');
    const [formScopeLevel, setFormScopeLevel] = useState<StoryCanonScopeLevel>('branch');
    const [formScope, setFormScope] = useState<StoryCanonScope | null>(null);
    const [formInherit, setFormInherit] = useState(false);
    const [formStatus, setFormStatus] = useState<StoryCanonReviewStatus>('user_confirmed');
    const [formValidFrom, setFormValidFrom] = useState('');
    const [formValidTo, setFormValidTo] = useState('');

    useEffect(() => {
        setArchive(normalizeStoryCanonArchive(rootEntry.storyCanon || createEmptyStoryCanonArchive(rootEntry.id, rootEntry.createdAt || rootEntry.updatedAt), rootEntry.id));
    }, [rootEntry.id, rootEntry.storyCanon]);

    useEffect(() => {
        if (!family.some(entry => entry.id === branchId)) setBranchId(initialBranchId);
    }, [family, branchId, initialBranchId]);

    useEffect(() => {
        let cancelled = false;
        void DB.getStoryCanonVectors(rootEntry.id).then(rows => {
            if (!cancelled) setVectorRows(rows);
        }).catch(error => {
            if (!cancelled) setFeedback(error instanceof Error ? error.message : '读取设定向量索引失败。');
        });
        return () => { cancelled = true; };
    }, [rootEntry.id, archive.updatedAt]);

    const activeBranch = family.find(entry => entry.id === branchId)
        || family.find(entry => entry.id === initialBranchId)
        || rootEntry;
    const generationId = activeBranch.memoryIdentity?.generationId;
    const isReadOnlyInheritedRecord = (record: StoryCanonRecord) => record.createdInBranchId
        ? record.createdInBranchId !== activeBranch.id
        : Boolean(activeBranch.branch && !(record.scope.level === 'branch' && record.scope.branchId === activeBranch.id));
    const ancestorIds = useMemo(() => getAncestorIds(activeBranch, family), [activeBranch, family]);
    const ancestorOriginKeys = activeBranch.branch?.forkOriginKeys || EMPTY_CANON_ORIGIN_KEYS;
    const originKeyStoryId = activeBranch.memoryIdentity?.storyId || rootEntry.memoryIdentity?.storyId || rootEntry.id;
    const forkSnapshotRecordVersions = activeBranch.branch
        ? activeBranch.branch.forkSnapshot?.canonRecordVersions || {}
        : undefined;
    const forkSnapshotRecords = activeBranch.branch?.forkSnapshot?.canonRecords || [];
    const effectiveArchive = useMemo(() => {
        const records = new Map(archive.records.map(record => [record.id, record]));
        for (const snapshotRecord of forkSnapshotRecords) {
            const current = records.get(snapshotRecord.id);
            const version = forkSnapshotRecordVersions?.[snapshotRecord.id];
            if (!current || (version !== undefined && !storyCanonRecordAtVersion(current, version))) {
                records.set(snapshotRecord.id, snapshotRecord);
            }
        }
        return { ...archive, records: [...records.values()] };
    }, [archive, forkSnapshotRecords, forkSnapshotRecordVersions]);
    const visibleRecords = useMemo(() => selectVisibleStoryCanonRecords(effectiveArchive, {
        storyId: rootEntry.id,
        branchId: activeBranch.id,
        ...(generationId ? { generationId } : {}),
    }, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions), [effectiveArchive, rootEntry.id, activeBranch.id, generationId, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions]);
    const promptEligibleIds = useMemo(() => new Set(selectPromptEligibleStoryCanonRecords(effectiveArchive, {
        storyId: rootEntry.id,
        branchId: activeBranch.id,
        ...(generationId ? { generationId } : {}),
    }, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions).map(record => record.id)), [effectiveArchive, rootEntry.id, activeBranch.id, generationId, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions]);
    useEffect(() => {
        semanticRequestIdRef.current += 1;
        setSemanticResults([]);
        setSemanticLoading(false);
    }, [query, rootEntry.id, activeBranch.id, generationId, archive.updatedAt, ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions]);

    const filteredRecords = useMemo(() => visibleRecords.filter(record => {
        if (!matchesAllSearchTerms([record.title, record.category, record.content, ...record.tags].join('\n'), query)) return false;
        if (filter === 'prompt') return promptEligibleIds.has(record.id);
        if (filter === 'review') return record.reviewStatus === 'pending_review' || record.reviewStatus === 'ai_inferred';
        return true;
    }).sort((a, b) => Number(b.active) - Number(a.active) || b.updatedAt - a.updatedAt),
    [visibleRecords, query, filter, promptEligibleIds]);
    const selected = visibleRecords.find(record => record.id === selectedId);

    const selectedVectorRows = selected
        ? vectorRows.filter(row => row.recordId === selected.id
            && row.recordVersion === selected.version
            && row.contentHash === storyCanonContentHash(selected))
        : [];
    const selectedCanIndex = Boolean(selected?.active && (
        selected.reviewStatus === 'user_confirmed'
        || (selected.reviewStatus === 'source_verified' && selected.sourceRefs.length > 0)
    ));

    const buildSemanticResults = async () => {
        if (!query.trim()) {
            setFeedback('请先输入一个问题或关键词。');
            return;
        }
        if (!getEmbeddingConfig()) {
            setFeedback('尚未配置 Embedding API。请在现有记忆宫殿 Embedding API 设置中配置；设定库不会新增重复配置入口。');
            return;
        }
        const requestId = ++semanticRequestIdRef.current;
        const requestQuery = query;
        const requestScope = JSON.stringify([rootEntry.id, activeBranch.id, generationId || '', ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions || {}]);
        setSemanticLoading(true);
        setFeedback('');
        try {
            const results = await searchStoryCanonRecords(requestQuery, effectiveArchive, {
                storyId: rootEntry.id,
                branchId: activeBranch.id,
                ...(generationId ? { generationId } : {}),
            }, { ancestorBranchIds: ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions, forkSnapshotRecords, topK: 8 });
            const currentScope = JSON.stringify([rootEntry.id, activeBranch.id, generationId || '', ancestorIds, ancestorOriginKeys, originKeyStoryId, forkSnapshotRecordVersions || {}]);
            if (requestId !== semanticRequestIdRef.current || requestQuery !== query || requestScope !== currentScope) return;
            setSemanticResults(results);
            setFeedback(results.length
                ? `语义检索返回 ${results.length} 条候选。相似度只是排序信号，请点开核实；结果不会自动注入角色回复。`
                : '当前范围没有超过候选阈值的已审核向量结果；也可能是相关设定尚未建立索引。');
        } catch (error) {
            if (requestId === semanticRequestIdRef.current) setFeedback(error instanceof Error ? error.message : '正式设定语义检索失败。');
        } finally {
            if (requestId === semanticRequestIdRef.current) setSemanticLoading(false);
        }
    };

    const buildSelectedVector = async (record: StoryCanonRecord) => {
        setVectorizing(true);
        setFeedback('');
        try {
            const result = await indexStoryCanonRecord(record);
            const rows = await DB.getStoryCanonVectors(rootEntry.id);
            setVectorRows(rows);
            if (result.status === 'missing-config') {
                setFeedback('尚未配置 Embedding API。请在现有记忆宫殿 Embedding API 设置中配置；设定库不会新增重复配置入口。');
            } else if (result.status === 'skipped-unapproved') {
                setFeedback('这条设定未通过审核或已废止，不能建立正式召回向量。');
            } else {
                setFeedback(result.status === 'unchanged'
                    ? `设定索引已是最新（${result.chunks} 个语义块）。`
                    : `设定语义索引已更新（${result.chunks} 个语义块，模型：${result.model}）。`);
            }
        } catch (error) {
            setFeedback(error instanceof Error ? error.message : '设定向量化失败；原索引未被替换。');
        } finally {
            setVectorizing(false);
        }
    };


    const resetForm = () => {
        setFormTitle('');
        setFormCategory('world_rule');
        setFormContent('');
        setFormTags('');
        setFormScopeLevel('branch');
        setFormScope(currentScope('branch', rootEntry.id, activeBranch) || null);
        setFormInherit(false);
        setFormStatus('user_confirmed');
        setFormValidFrom('');
        setFormValidTo('');
        setEditing(true);
        setSelectedId('');
        setFeedback('');
    };

    const openRecord = (record: StoryCanonRecord, edit = false) => {
        setSelectedId(record.id);
        setEditing(edit);
        setFormTitle(record.title);
        setFormCategory(record.category);
        setFormContent(record.content);
        setFormTags(record.tags.join('、'));
        setFormScope({ ...record.scope });
        setFormScopeLevel(record.scope.level);
        setFormInherit(record.scope.inheritToDescendants === true);
        setFormStatus(record.reviewStatus);
        setFormValidFrom(record.validFrom || '');
        setFormValidTo(record.validTo || '');
        setFeedback('');
    };

    const changeScopeLevel = (level: StoryCanonScopeLevel) => {
        const nextScope = currentScope(level, rootEntry.id, activeBranch);
        setFormScopeLevel(level);
        setFormScope(nextScope || null);
        setFormInherit(false);
    };

    const persist = async () => {
        const title = formTitle.trim();
        const content = formContent.trim();
        if (!title || !content) {
            setFeedback('请填写设定名称和内容。');
            return;
        }
        if (!formScope || formScope.level !== formScopeLevel) {
            setFeedback(formScopeLevel === 'generation'
                ? '当前分支没有用户确认的世代，不能保存世代设定。'
                : '设定范围无效，请重新选择。');
            return;
        }
        if (formScope.level === 'branch' && formScope.branchId !== activeBranch.id) {
            setFeedback('为避免误改祖先分支设定，请切换到其所属分支后再编辑。');
            return;
        }
        const tags = [...new Set(formTags.split(/[,，、\n]/).map(tag => tag.trim()).filter(Boolean))];
        const scope: StoryCanonScope = formScope.level === 'branch'
            ? { ...formScope, inheritToDescendants: formInherit }
            : formScope;
        const now = Date.now();
        setSaving(true);
        setFeedback('');
        try {
            const records = [...archive.records];
            const index = records.findIndex(record => record.id === selectedId);
            if (index >= 0 && isReadOnlyInheritedRecord(records[index])) {
                setFeedback('祖先分支快照中的设定为只读。请新建一条当前分支设定作为本分支版本。');
                return;
            }
            if (index >= 0) {
                const original = records[index];
                records[index] = reviseStoryCanonRecord(original, {
                    title,
                    category: formCategory,
                    content,
                    tags,
                    scope,
                    reviewStatus: formStatus,
                    validFrom: formValidFrom.trim() || undefined,
                    validTo: formValidTo.trim() || undefined,
                }, now);
            } else {
                records.push(createStoryCanonRecord({
                    id: makeStoryTheaterId(),
                    title,
                    category: formCategory,
                    content,
                    tags,
                    scope,
                    reviewStatus: formStatus,
                    createdInBranchId: activeBranch.id,
                    sourceRefs: [],
                    ...(formValidFrom.trim() ? { validFrom: formValidFrom.trim() } : {}),
                    ...(formValidTo.trim() ? { validTo: formValidTo.trim() } : {}),
                }, now));
            }
            const nextArchive = { ...archive, records, updatedAt: now };
            await onSaveArchive(nextArchive, archive.updatedAt);
            const savedRecord = index >= 0 ? records[index] : records[records.length - 1];
            if (!savedRecord.active || !(
                savedRecord.reviewStatus === 'user_confirmed'
                || (savedRecord.reviewStatus === 'source_verified' && savedRecord.sourceRefs.length > 0)
            )) {
                await removeStoryCanonVectorIndex(rootEntry.id, savedRecord.id);
                setVectorRows(await DB.getStoryCanonVectors(rootEntry.id));
            }
            setArchive(nextArchive);
            setSelectedId(index >= 0 ? selectedId : records.at(-1)?.id || '');
            setEditing(false);
            setFeedback(index >= 0 ? '设定及版本历史已保存。' : '正式设定已建立。');
        } catch (error) {
            setFeedback(error instanceof Error ? error.message : '保存失败，原档未覆盖。');
        } finally {
            setSaving(false);
        }
    };

    const setReviewStatus = async (record: StoryCanonRecord, reviewStatus: StoryCanonReviewStatus) => {
        if (isReadOnlyInheritedRecord(record)) {
            setFeedback('祖先分支快照中的设定为只读。请新建一条当前分支设定作为本分支版本。');
            return;
        }
        const now = Date.now();
        const nextRecords = archive.records.map(item => item.id === record.id
            ? reviseStoryCanonRecord(item, { reviewStatus }, now)
            : item);
        const nextArchive = { ...archive, records: nextRecords, updatedAt: now };
        setSaving(true);
        setFeedback('');
        try {
            await onSaveArchive(nextArchive, archive.updatedAt);
            if (reviewStatus !== 'user_confirmed' && reviewStatus !== 'source_verified') {
                await removeStoryCanonVectorIndex(rootEntry.id, record.id);
                setVectorRows(await DB.getStoryCanonVectors(rootEntry.id));
            }
            setArchive(nextArchive);
            setFeedback(`设定状态已更新为“${REVIEW_LABELS[reviewStatus]}”。`);
        } catch (error) {
            setFeedback(error instanceof Error ? error.message : '状态更新失败，原档未覆盖。');
        } finally {
            setSaving(false);
        }
    };

    const setActive = async (record: StoryCanonRecord, active: boolean) => {
        if (isReadOnlyInheritedRecord(record)) {
            setFeedback('祖先分支快照中的设定为只读。请新建一条当前分支设定作为本分支版本。');
            return;
        }
        const now = Date.now();
        const nextRecords = archive.records.map(item => item.id === record.id
            ? reviseStoryCanonRecord(item, { active }, now)
            : item);
        const nextArchive = { ...archive, records: nextRecords, updatedAt: now };
        setSaving(true);
        setFeedback('');
        try {
            await onSaveArchive(nextArchive, archive.updatedAt);
            if (!active) {
                await removeStoryCanonVectorIndex(rootEntry.id, record.id);
                setVectorRows(await DB.getStoryCanonVectors(rootEntry.id));
            }
            setArchive(nextArchive);
            setFeedback(active ? '已恢复此设定。' : '此设定已废止并清理派生向量，历史版本仍保留。');
        } catch (error) {
            setFeedback(error instanceof Error ? error.message : '状态更新失败，原档未覆盖。');
        } finally {
            setSaving(false);
        }
    };

    const closeForm = () => {
        setEditing(false);
        setSelectedId('');
        setFeedback('');
    };

    return <div className='h-full w-full flex flex-col bg-stone-100 text-slate-800'>
        <header className='story-safe-header shrink-0 border-b border-slate-200 bg-stone-100'>
            <div className='flex h-16 items-center gap-3 px-4'>
                <button type='button' onClick={onBack} className='grid h-9 w-9 place-items-center rounded-full bg-white text-slate-600'><ArrowLeft size={18} /></button>
                <div className='min-w-0 flex-1'>
                    <div className='text-[9px] font-bold uppercase tracking-[.2em] text-violet-500'>Story Archive · Canon</div>
                    <h1 className='truncate text-base font-semibold'>正式设定库</h1>
                </div>
                <span className='rounded-full bg-violet-50 px-2.5 py-1 text-[9px] font-semibold text-violet-700'>{archive.records.length} 条设定</span>
            </div>
        </header>

        <main className='min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4'>
            <section className='mx-auto max-w-5xl space-y-3'>
                <div className='rounded-2xl border border-violet-200 bg-violet-50/70 p-3'>
                    <div className='flex items-center gap-2 text-[10px] font-bold text-violet-900'><ShieldCheck size={15} /> 只在当前剧情模式使用</div>
                    <p className='mt-1 text-[9px] leading-5 text-violet-900/80'>这里保存世界规则、人物背景和长期约定。普通聊天和 Memory Palace 不会出现设定管理入口。当前尚未接通 Canon 到角色提示词的召回，所以本模块不会声称设定已自动注入。</p>
                    <p className='mt-1 text-[9px] leading-5 text-violet-800/70'>当前支持手动建立独立向量索引和按当前故事范围进行语义检索；搜索结果仅供查看，尚未自动注入角色回复。</p>
                </div>

                <div className='rounded-2xl border border-slate-200 bg-white p-3 shadow-sm'>
                    <div className='flex flex-wrap items-center gap-2'>
                        <label className='min-w-0 flex-1'>
                            <span className='mb-1 block text-[9px] font-semibold text-slate-500'>当前查看的世界 / 分支</span>
                            <select className={fieldClass} value={activeBranch.id} onChange={event => { setBranchId(event.target.value); setSelectedId(''); setEditing(false); setSemanticResults([]); }}>
                                {family.map(entry => <option key={entry.id} value={entry.id}>{entryLabel(entry)}</option>)}
                            </select>
                        </label>
                        <div className='rounded-xl bg-slate-50 px-3 py-2'>
                            <div className='text-[9px] text-slate-400'>世代范围</div>
                            <div className='mt-1 text-[10px] font-semibold text-slate-700'>{activeBranch.memoryIdentity?.generationLabel || '未明确归类'}</div>
                        </div>
                    </div>
                    {!generationId && <p className='mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[9px] leading-5 text-amber-800'>当前分支尚未明确设置世代。你仍可建立分支设定或明确选择整个故事家族，但不能创建某一世代的设定。</p>}
                    <div className='mt-3 flex flex-wrap items-center justify-between gap-2'>
                        <label className='flex min-w-[180px] flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2'>
                            <MagnifyingGlass size={14} className='text-slate-400' />
                            <input value={query} onChange={event => { setQuery(event.target.value); setSemanticResults([]); }} placeholder='搜索设定名称、正文或标签' className='min-w-0 flex-1 bg-transparent text-[10px] outline-none' />
                        </label>
                        <button type='button' disabled={!query.trim() || semanticLoading} onClick={() => void buildSemanticResults()} className={`${buttonClass} border border-violet-200 bg-violet-50 text-violet-700`}>{semanticLoading ? '检索中…' : '语义检索'}</button>
                        <button type='button' onClick={() => { resetForm(); }} className={`${buttonClass} bg-violet-600 text-white`}><Plus size={13} /> 新增设定</button>
                    </div>
                    <div className='mt-3 flex flex-wrap gap-1.5'>
                        {([['all', '全部'], ['prompt', '已审核有效'], ['review', '待审核']] as Array<[ReviewFilter, string]>).map(([value, label]) =>
                            <button key={value} type='button' onClick={() => setFilter(value)} className={`rounded-full px-3 py-1.5 text-[9px] font-semibold ${filter === value ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-500'}`}>{label}</button>
                        )}
                    </div>
                </div>

                {editing && <section className='rounded-2xl border border-violet-200 bg-white p-4 shadow-sm'>
                    <div className='mb-3 flex items-center justify-between gap-3'><h2 className='text-sm font-semibold'>{selected ? '编辑正式设定' : '建立正式设定'}</h2><button type='button' onClick={closeForm} className='text-slate-400'><X size={15} /></button></div>
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                        <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>设定名称<input value={formTitle} onChange={event => setFormTitle(event.target.value)} className={`${fieldClass} mt-1`} placeholder='例如：白塔不可离开的规则' /></label>
                        <label className='text-[9px] font-semibold text-slate-500'>设定类型<select value={formCategory} onChange={event => setFormCategory(event.target.value as StoryCanonCategory)} className={`${fieldClass} mt-1`}>{CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                        <label className='text-[9px] font-semibold text-slate-500'>归属范围<select value={formScopeLevel} onChange={event => changeScopeLevel(event.target.value as StoryCanonScopeLevel)} className={`${fieldClass} mt-1`}><option value='branch'>当前分支</option><option value='generation' disabled={!generationId}>当前世代</option><option value='story'>整个故事家族（跨世代）</option></select></label>
                        {formScopeLevel === 'branch' && <label className='flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[9px] text-slate-600 sm:col-span-2'><input type='checkbox' checked={formInherit} onChange={event => setFormInherit(event.target.checked)} />允许明确的后代分支继承此设定</label>}
                        <label className='text-[9px] font-semibold text-slate-500'>审核状态<select value={formStatus === 'source_verified' ? 'user_confirmed' : formStatus} onChange={event => setFormStatus(event.target.value as StoryCanonReviewStatus)} className={`${fieldClass} mt-1`}><option value='user_confirmed'>用户确认</option><option value='source_verified' disabled>原文核实（需来源证据）</option><option value='pending_review'>待审核</option><option value='rejected'>已否定</option><option value='ai_inferred' disabled>AI 推断（仅自动候选）</option></select></label>
                        <label className='text-[9px] font-semibold text-slate-500'>故事时间·生效起点<input value={formValidFrom} onChange={event => setFormValidFrom(event.target.value)} className={`${fieldClass} mt-1`} placeholder='例如：兰历 38 年' /></label>
                        <label className='text-[9px] font-semibold text-slate-500'>故事时间·失效终点<input value={formValidTo} onChange={event => setFormValidTo(event.target.value)} className={`${fieldClass} mt-1`} placeholder='未注明可留空' /></label>
                        <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>标签（逗号分隔）<input value={formTags} onChange={event => setFormTags(event.target.value)} className={`${fieldClass} mt-1`} placeholder='例如：白塔、禁令、世界规则' /></label>
                        <label className='text-[9px] font-semibold text-slate-500 sm:col-span-2'>设定正文<textarea value={formContent} onChange={event => setFormContent(event.target.value)} rows={6} className={`${fieldClass} mt-1 resize-y`} placeholder='填写完整、明确的设定。精确日期、数值、身份和权限也会保留在结构化档案中。' /></label>
                    </div>
                    {formScopeLevel === 'story' && <p className='mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[9px] leading-5 text-amber-800'>整个故事家族范围是明确的跨世代共享选择。仅将确实适用于所有世代的设定放在这里。</p>}
                    <p className='mt-2 text-[9px] leading-5 text-slate-500'>手动建立或保存并确认的设定会记录用户审核状态；AI 自动抽取与原文证据自动关联尚未开放。修改会保留上一版本。</p>
                    <div className='mt-3 flex justify-end gap-2'><button type='button' onClick={closeForm} className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>取消</button><button type='button' disabled={!formTitle.trim() || !formContent.trim() || saving} onClick={() => void persist()} className={`${buttonClass} bg-violet-600 text-white`}>{saving ? '保存中…' : '保存设定'}</button></div>
                </section>}

                {feedback && <div className='rounded-xl border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-600'>{feedback}</div>}

                {semanticResults.length > 0 && <section className='rounded-2xl border border-violet-200 bg-violet-50/60 p-3'>
                    <div className='mb-2 flex items-center justify-between gap-2'><h2 className='text-[10px] font-bold text-violet-900'>语义候选（需人工核实）</h2><span className='text-[8px] text-violet-700'>当前故事 / 世代 / 分支已先过滤</span></div>
                    <div className='space-y-1.5'>
                        {semanticResults.map(result => <button key={result.record.id} type='button' onClick={() => {
                                const currentRecord = findCurrentStoryCanonRecord(archive.records, result.record.id);
                                if (!currentRecord) {
                                    setFeedback('这条语义候选对应的设定已不存在；请重新检索。');
                                    return;
                                }
                                // Search results are snapshots. Never let an older hit replace
                                // the authoritative archive row or roll back its review history.
                                openRecord(currentRecord);
                                void DB.getStoryCanonVectors(rootEntry.id).then(setVectorRows).catch(() => {});
                                setFeedback(currentRecord.version !== result.record.version
                                    ? '检索结果对应旧版本，已打开当前最新版本。请重新核实设定内容和适用范围。'
                                    : '已定位到完整设定记录。请核实设定内容和适用范围。');
                            }} className='w-full rounded-xl border border-violet-100 bg-white p-2.5 text-left'>
                            <div className='flex items-center justify-between gap-2'><span className='text-[10px] font-semibold text-slate-800'>{result.record.title}</span><span className='shrink-0 text-[8px] tabular-nums text-violet-700'>相似度分数 {result.similarity.toFixed(3)}（非准确率）</span></div>
                            <p className='mt-1 line-clamp-2 text-[9px] leading-5 text-slate-500'>{result.record.content}</p>
                            <span className='mt-1 inline-block text-[8px] text-slate-400'>版本 v{result.record.version} · 命中 {result.matchedChunks} 个片段</span>
                        </button>)}
                    </div>
                    <p className='mt-2 text-[8px] leading-4 text-violet-800/80'>这些结果只在设定库中展示；角色 Prompt 自动组装尚未接通。</p>
                </section>}

                <section className='space-y-2'>
                    <div className='flex items-center justify-between px-1 text-[10px] font-semibold text-slate-600'><span>当前范围的设定（{filteredRecords.length}）</span><span>{promptEligibleIds.size} 条已审核有效</span></div>
                    {filteredRecords.length === 0 ? <div className='rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center'><BookOpen size={25} className='mx-auto text-slate-300' /><p className='mt-2 text-[10px] font-semibold text-slate-600'>当前范围还没有设定</p><p className='mt-1 text-[9px] text-slate-400'>可以先记录世界规则、人物背景和长期约定。</p></div> : filteredRecords.map(record =>
                        <button key={record.id} type='button' onClick={() => openRecord(record)} className={`w-full rounded-2xl border p-3 text-left shadow-sm ${selectedId === record.id && !editing ? 'border-violet-300 bg-violet-50' : 'border-slate-200 bg-white'}`}>
                            <div className='flex items-start justify-between gap-2'>
                                <div className='min-w-0 flex-1'><h3 className='truncate text-[11px] font-semibold text-slate-800'>{record.title}</h3><p className='mt-1 line-clamp-2 whitespace-pre-wrap text-[9px] leading-5 text-slate-500'>{record.content}</p></div>
                                <span className={`shrink-0 rounded-full px-2 py-1 text-[8px] font-semibold ${promptEligibleIds.has(record.id) ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{REVIEW_LABELS[record.reviewStatus]}</span>
                            </div>
                            <div className='mt-2 flex flex-wrap items-center gap-1.5 text-[8px] text-slate-400'><span>{CATEGORY_OPTIONS.find(option => option.value === record.category)?.label}</span><span>·</span><span>{scopeLabel(record.scope, family)}</span><span>·</span><span>v{record.version}</span><span>·</span><span>{record.active ? '有效' : '已废止'}</span></div>
                            {record.tags.length > 0 && <div className='mt-2 flex flex-wrap gap-1'>{record.tags.map(tag => <span key={tag} className='rounded-full bg-slate-100 px-2 py-0.5 text-[8px] text-slate-500'>{tag}</span>)}</div>}
                        </button>
                    )}
                </section>

                {selected && !editing && <section className='rounded-2xl border border-violet-200 bg-white p-4 shadow-sm'>
                    <div className='flex items-start justify-between gap-3'><div><h2 className='text-sm font-semibold'>{selected.title}</h2><p className='mt-1 text-[9px] text-slate-400'>版本 v{selected.version} · {scopeLabel(selected.scope, family)}</p></div><span className='rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-semibold text-slate-600'>{REVIEW_LABELS[selected.reviewStatus]}</span></div>
                    <p className='mt-3 whitespace-pre-wrap text-[10px] leading-6 text-slate-700'>{selected.content}</p>
                    <div className='mt-3 rounded-xl bg-violet-50/70 px-3 py-2'>
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                            <div><div className='text-[9px] font-semibold text-violet-900'>独立语义索引</div><p className='mt-0.5 text-[8px] text-violet-800/80'>{selectedVectorRows.length > 0 ? `已建立 ${selectedVectorRows.length} 个向量片段 · ${selectedVectorRows[0].model}` : '尚无当前版本的有效向量索引'}</p></div>
                            <button type='button' disabled={vectorizing || !selectedCanIndex} onClick={() => void buildSelectedVector(selected)} className={`${buttonClass} bg-violet-600 text-white`}>{vectorizing ? '建立中…' : selectedVectorRows.length ? '更新语义索引' : '建立语义索引'}</button>
                        </div>
                        {!selectedCanIndex && <p className='mt-1 text-[8px] text-amber-700'>只有用户确认、或有来源证据的原文核实设定，且设定仍有效时，才能生成正式索引。</p>}
                    </div>
                    <div className='mt-3 flex flex-wrap gap-2'>
                        <button type='button' disabled={saving} onClick={() => openRecord(selected, true)} className={`${buttonClass} bg-violet-50 text-violet-700`}>编辑设定</button>
                        {selected.reviewStatus !== 'user_confirmed' && <button type='button' disabled={saving} onClick={() => void setReviewStatus(selected, 'user_confirmed')} className={`${buttonClass} bg-emerald-50 text-emerald-700`}><Check size={13} /> 用户确认</button>}
                        {selected.reviewStatus !== 'pending_review' && <button type='button' disabled={saving} onClick={() => void setReviewStatus(selected, 'pending_review')} className={`${buttonClass} bg-amber-50 text-amber-800`}>退回待审核</button>}
                        {selected.reviewStatus !== 'rejected' && <button type='button' disabled={saving} onClick={() => void setReviewStatus(selected, 'rejected')} className={`${buttonClass} bg-rose-50 text-rose-700`}>否定</button>}
                        <button type='button' disabled={saving} onClick={() => void setActive(selected, !selected.active)} className={`${buttonClass} border border-slate-200 bg-white text-slate-600`}>{selected.active ? '废止并保留历史' : '恢复有效'}</button>
                    </div>
                    <div className='mt-3 border-t border-slate-100 pt-3'>
                        <div className='mb-1 flex items-center gap-1 text-[9px] font-semibold text-slate-500'><ClockCounterClockwise size={13} />版本历史（{selected.revisions.length}）</div>
                        {selected.revisions.length === 0 ? <p className='text-[9px] text-slate-400'>暂无旧版本。</p> : selected.revisions.slice().reverse().map(revision => <div key={revision.version} className='border-b border-slate-50 py-2'><div className='flex justify-between text-[8px] text-slate-400'><span>v{revision.version} · {REVIEW_LABELS[revision.reviewStatus]}</span><span>{new Date(revision.updatedAt).toLocaleString()}</span></div><p className='mt-1 whitespace-pre-wrap text-[9px] leading-5 text-slate-500'>{revision.content}</p></div>)}
                    </div>
                </section>}
            </section>
        </main>
    </div>;
}
