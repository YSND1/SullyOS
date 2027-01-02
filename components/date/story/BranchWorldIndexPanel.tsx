import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Compass, GitBranch, GearSix, MagnifyingGlass, Plus, Sparkle, Trash } from '@phosphor-icons/react';
import type { StoryBranchTriggerConfig, StoryBranchWorldKind, StoryBranchWorldTag, StoryTheaterEntry } from '../../../types';
import { BRANCH_WORLD_KIND_LABELS, createDefaultBranchWorldTriggerConfig, createLegacyBranchWorldConfig, filterStoryBranchesByRoot, getStoryBranchDepth, normalizeBranchWorldTriggerConfig } from '../../../utils/storyBranchWorld';
import { matchesWorldPrimaryCategory, resolveWorldPrimaryCategoryId } from '../../../utils/storyWorldClassification';

interface Props {
    entries: StoryTheaterEntry[];
    activeEntryId?: string;
    onBack: () => void;
    onOpen: (entry: StoryTheaterEntry) => void;
    onCreateWorld: (root: StoryTheaterEntry) => void;
    onSaveRootTriggerConfig: (entry: StoryTheaterEntry, config: StoryBranchTriggerConfig) => Promise<void> | void;
    onClassifyLegacyBranch: (entry: StoryTheaterEntry, categoryId: string | null) => Promise<void> | void;
    onUpdateWorldTags: (entry: StoryTheaterEntry, tagIds: string[], tags: StoryBranchWorldTag[]) => Promise<void> | void;
    onDelete: (entry: StoryTheaterEntry) => void;
}

const triggerKinds: { value: StoryBranchWorldKind; label: string }[] = [
    { value: 'compass', label: '造梦罗盘世界' },
    { value: 'natural_dream', label: '自然梦境' },
    { value: 'roleplay', label: '临时角色扮演' },
    { value: 'hypothesis', label: '假设体验' },
    { value: 'other', label: '其他分支' },
];

const statusText = (entry: StoryTheaterEntry) => {
    const status = entry.branch?.world?.status || 'active';
    return status === 'returned' ? '已返回主线' : status === 'paused' ? '已暂停' : '进行中';
};

export default function BranchWorldIndexPanel({ entries, activeEntryId, onBack, onOpen, onCreateWorld, onSaveRootTriggerConfig, onClassifyLegacyBranch, onUpdateWorldTags, onDelete }: Props) {
    const [query, setQuery] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const roots = useMemo(() => entries.filter(entry => !entry.branch && !entry.writesToCharacterMemory), [entries]);
    const activeRootId = useMemo(() => {
        const active = entries.find(entry => entry.id === activeEntryId);
        if (active?.branch?.rootId) return active.branch.rootId;
        if (activeEntryId && roots.some(entry => entry.id === activeEntryId)) return activeEntryId;
        return roots[0]?.id || '';
    }, [entries, activeEntryId, roots]);
    const [rootId, setRootId] = useState(activeRootId);
    const root = roots.find(entry => entry.id === rootId) || roots[0];

    useEffect(() => {
        if (activeRootId) setRootId(activeRootId);
    }, [activeRootId]);
    const [config, setConfig] = useState<StoryBranchTriggerConfig>(() => createDefaultBranchWorldTriggerConfig());
    const [phrase, setPhrase] = useState('');
    const [phraseKind, setPhraseKind] = useState<StoryBranchWorldKind>('compass');
    const [categoryName, setCategoryName] = useState('');
    const [tagName, setTagName] = useState('');
    const [tagFilter, setTagFilter] = useState('all');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!root) return;
        setConfig(normalizeBranchWorldTriggerConfig(root.branchWorldTriggerConfig || createDefaultBranchWorldTriggerConfig()));
    }, [root?.id, root?.branchWorldTriggerConfig]);

    const categories = config.categories || [];
    const worldTags = config.tags || [];
    const branches = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase();
        return filterStoryBranchesByRoot(entries, root?.id)
            .filter(entry => categoryFilter === 'all'
                || matchesWorldPrimaryCategory(entry.branch?.world, categoryFilter, categories))
            .filter(entry => tagFilter === 'all' || (entry.branch?.world?.tagIds || []).includes(tagFilter))
            .filter(entry => {
                if (!needle) return true;
                const world = entry.branch?.world;
                const haystack = [
                    entry.title, entry.branch?.name, world?.worldName, world?.setting, world?.era, world?.scene,
                    ...(world?.participants || []).flatMap(person => [person.participantName, person.identityText, person.memoryText]),
                    ...(world?.tagIds || []).map(id => worldTags.find(tag => tag.id === id)?.label || id),
                    ...(entry.branchWorldStatusTags || []).flatMap(tag => [tag.label, tag.detail, tag.participantName]),
                ].join(' ').toLocaleLowerCase();
                return haystack.includes(needle);
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }, [entries, root?.id, query, categoryFilter, tagFilter, worldTags]);

    const grouped = useMemo(() => {
        const groups = categories.map(category => ({
            id: category.id,
            label: category.label,
            items: branches.filter(entry => {
                const world = entry.branch?.world;
                return world && resolveWorldPrimaryCategoryId(world.categoryId, categories) === category.id;
            }),
        }));
        groups.push({ id: 'unclassified', label: '未分类', items: branches.filter(entry => resolveWorldPrimaryCategoryId(entry.branch?.world?.categoryId, categories) === 'unclassified') });
        return groups.filter(group => group.items.length > 0);
    }, [branches, categories]);

    function addCategory() {
        const label = categoryName.trim();
        if (!label || categories.some(item => item.label.toLocaleLowerCase() === label.toLocaleLowerCase()) || categories.length >= 40) return;
        const id = `world-category-${Date.now()}`;
        setConfig(current => ({ ...current, categories: [...(current.categories || []), { id, label }] }));
        setCategoryName('');
    }

    function renameCategory(id: string, label: string) {
        const next = label.trim();
        if (!next || categories.some(item => item.id !== id && item.label.toLocaleLowerCase() === next.toLocaleLowerCase())) return;
        setConfig(current => ({ ...current, categories: (current.categories || []).map(item => item.id === id ? { ...item, label: next } : item) }));
    }

    function deleteCategory(id: string) {
        if (!window.confirm('删除这个分类？使用它的世界会保留原有资料，并转为“未分类”；不会删除世界或记忆。')) return;
        setConfig(current => ({ ...current, categories: (current.categories || []).filter(item => item.id !== id) }));
    }

    function addTag() {
        const label = tagName.trim();
        if (!label || worldTags.some(item => item.label.toLocaleLowerCase() === label.toLocaleLowerCase()) || worldTags.length >= 100) return;
        const id = `world-tag-${Date.now()}`;
        setConfig(current => ({ ...current, tags: [...(current.tags || []), { id, label }] }));
        setTagName('');
    }

    function renameTag(id: string, label: string) {
        const next = label.trim();
        if (!next || worldTags.some(item => item.id !== id && item.label.toLocaleLowerCase() === next.toLocaleLowerCase())) return;
        setConfig(current => ({ ...current, tags: (current.tags || []).map(item => item.id === id ? { ...item, label: next } : item) }));
    }

    function deleteTag(id: string) {
        if (!window.confirm('删除这个标签？相关世界会移除该标签，但世界、剧情和记忆都会保留。')) return;
        setConfig(current => ({ ...current, tags: (current.tags || []).filter(item => item.id !== id) }));
        if (tagFilter === id) setTagFilter('all');
    }

    function addTrigger() {
        const text = phrase.trim();
        if (!text || config.keywords.some(item => item.phrase.toLocaleLowerCase() === text.toLocaleLowerCase())) return;
        setConfig(current => ({
            ...current,
            keywords: [...current.keywords, { id: `trigger-${Date.now()}`, phrase: text, kind: phraseKind }].slice(0, 40),
        }));
        setPhrase('');
    }

    async function saveTriggers() {
        if (!root || saving) return;
        setSaving(true);
        try {
            await onSaveRootTriggerConfig(root, { ...config, keywords: config.keywords.map(item => ({ ...item })) });
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className='h-full min-h-0 overflow-y-auto bg-stone-100 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8 text-slate-800'>
            <div className='mx-auto max-w-2xl'>
                <header className='mb-5 flex items-center gap-3'>
                    <button type='button' onClick={onBack} aria-label='返回剧情列表' className='grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-slate-600'><ArrowLeft size={19} /></button>
                    <div className='min-w-0 flex-1'><div className='text-[9px] font-bold uppercase tracking-[.22em] text-violet-500'>Branch world index</div><h1 className='mt-1 text-xl font-serif font-semibold'>分支世界索引</h1><p className='mt-1 text-[10px] text-slate-400'>主线之外的世界分别记录、分别检索、分别管理。</p></div>
                    <div className='grid h-10 w-10 place-items-center rounded-2xl bg-violet-100 text-violet-600'><GitBranch size={21} /></div>
                </header>

                <section className='mb-5 rounded-2xl border border-violet-100 bg-white p-4 shadow-sm'>
                    <div className='flex items-center gap-2'><GearSix size={15} className='text-violet-600' /><h2 className='text-xs font-bold'>主线入口触发词</h2></div>
                    <p className='mt-1 text-[10px] leading-5 text-slate-500'>当你在主线输入触发词时，系统先提示是否进入世界，不会直接创建分支。普通提到“梦境”或“罗盘”不会默认触发。</p>
                    {roots.length > 1 && <label className='mt-3 block text-[10px] font-bold text-slate-500'>应用到哪条主线<select value={root?.id || ''} onChange={event => setRootId(event.target.value)} className='mt-1 w-full rounded-xl border border-slate-200 bg-stone-50 px-3 py-2 text-xs'>{roots.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
                    <label className='mt-3 flex items-center gap-2 text-[11px] font-semibold text-slate-700'><input type='checkbox' checked={config.enabled} onChange={event => setConfig(current => ({ ...current, enabled: event.target.checked }))} className='accent-violet-600' />启用入口提示</label>
                    <label className='mt-2 flex items-center gap-2 text-[11px] font-semibold text-slate-700'><input type='checkbox' checked={config.allowNestedWorlds} onChange={event => setConfig(current => ({ ...current, allowNestedWorlds: event.target.checked }))} className='accent-violet-600' />允许在分支世界里继续开启嵌套世界</label>
                    <div className='mt-3 space-y-2'>
                        {config.keywords.map(keyword => <div key={keyword.id} className='flex items-center gap-2 rounded-xl bg-stone-50 px-3 py-2'>
                            <span className='min-w-0 flex-1 text-[11px] text-slate-700'>{keyword.phrase}</span>
                            <span className='shrink-0 text-[9px] text-violet-600'>{BRANCH_WORLD_KIND_LABELS[keyword.kind]}</span>
                            <button type='button' onClick={() => setConfig(current => ({ ...current, keywords: current.keywords.filter(item => item.id !== keyword.id) }))} className='shrink-0 text-[10px] text-rose-500'>删除</button>
                        </div>)}
                    </div>
                    <div className='mt-3 grid grid-cols-[1fr_1.1fr_auto] gap-2'>
                        <select value={phraseKind} onChange={event => setPhraseKind(event.target.value as StoryBranchWorldKind)} className='min-w-0 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[10px]'>{triggerKinds.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
                        <input value={phrase} onChange={event => setPhrase(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addTrigger(); } }} placeholder='新增触发词或短语' className='min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[10px]' />
                        <button type='button' onClick={addTrigger} disabled={!phrase.trim()} className='rounded-xl bg-violet-100 px-3 text-[10px] font-bold text-violet-700 disabled:opacity-30'><Plus size={14} /></button>
                    </div>
                    <div className='mt-4 border-t border-slate-100 pt-3'>
                        <div className='mb-2 flex items-center justify-between'><h3 className='text-[11px] font-bold'>自定义世界分类</h3><span className='text-[9px] text-slate-400'>最多 40 个</span></div>
                        <p className='mb-2 text-[10px] leading-5 text-slate-500'>分类名称和分类数量由你决定。分类的“类型规则”只用于保留罗盘、梦境等既有剧情行为，不会限制你怎么命名。</p>
                        <div className='space-y-2'>
                            {categories.map(category => <div key={category.id} className='flex items-center gap-2 rounded-xl bg-stone-50 p-2'>
                                <input aria-label='分类名称' defaultValue={category.label} onBlur={event => renameCategory(category.id, event.target.value)} className='min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px]' />
                                <button type='button' onClick={() => deleteCategory(category.id)} className='px-1 text-[10px] text-rose-500'>删除</button>
                            </div>)}
                        </div>
                        <div className='mt-2 grid grid-cols-[1fr_auto] gap-2'>
                            <input value={categoryName} onChange={event => setCategoryName(event.target.value)} placeholder='新分类名称' className='min-w-0 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[10px]' />
                            <button type='button' onClick={addCategory} disabled={!categoryName.trim() || categories.length >= 40} className='rounded-xl bg-violet-100 px-3 text-[10px] font-bold text-violet-700 disabled:opacity-30'><Plus size={14} /></button>
                        </div>
                    </div>
                    <div className='mt-4 border-t border-slate-100 pt-3'>
                        <div className='mb-2 flex items-center justify-between'><h3 className='text-[11px] font-bold'>世界特征标签</h3><span className='text-[9px] text-slate-400'>最多 100 个</span></div>
                        <p className='mb-2 text-[10px] leading-5 text-slate-500'>标签描述世界的附加特点；一个世界可以拥有多个标签。标签名称可以修改，删除只会解除关联，不会删除世界。</p>
                        <div className='space-y-2'>
                            {worldTags.map(tag => <div key={tag.id} className='flex items-center gap-2 rounded-xl bg-stone-50 p-2'>
                                <input aria-label='标签名称' defaultValue={tag.label} onBlur={event => renameTag(tag.id, event.target.value)} className='min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[10px]' />
                                <button type='button' onClick={() => deleteTag(tag.id)} className='px-1 text-[10px] text-rose-500'>删除</button>
                            </div>)}
                        </div>
                        <div className='mt-2 grid grid-cols-[1fr_auto] gap-2'>
                            <input value={tagName} onChange={event => setTagName(event.target.value)} placeholder='新标签名称' className='min-w-0 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[10px]' />
                            <button type='button' onClick={addTag} disabled={!tagName.trim() || worldTags.length >= 100} className='rounded-xl bg-amber-100 px-3 text-[10px] font-bold text-amber-800 disabled:opacity-30'><Plus size={14} /></button>
                        </div>
                    </div>
                    <button type='button' disabled={!root || saving} onClick={() => void saveTriggers()} className='mt-3 h-10 w-full rounded-xl bg-violet-600 text-[11px] font-bold text-white disabled:opacity-40'>{saving ? '保存中…' : '保存主线设置'}</button>
                </section>

                <section className='mb-4'>
                    <div className='mb-2 flex items-center justify-between gap-2'><div className='min-w-0'><h2 className='text-xs font-bold'>世界档案</h2><span className='text-[10px] text-slate-400'>{branches.length} 个分支</span></div><button type='button' disabled={!root} onClick={() => root && onCreateWorld(root)} className='inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 text-[10px] font-bold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-40'><Plus size={14} />新建世界</button></div>
                    <div className='flex gap-2'>
                        <div className='flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3'><MagnifyingGlass size={15} className='shrink-0 text-slate-400' /><input value={query} onChange={event => setQuery(event.target.value)} placeholder='搜索世界、身份、状态标签…' className='min-w-0 flex-1 bg-transparent py-2.5 text-xs outline-none' /></div>
                        <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} className='max-w-[42%] rounded-xl border border-slate-200 bg-white px-2 text-[10px]'><option value='all'>全部分类</option><option value='unclassified'>未分类</option>{categories.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
                    </div>
                    {worldTags.length > 0 && <div className='mt-2 flex items-center gap-2'><span className='shrink-0 text-[9px] text-slate-500'>标签筛选</span><select value={tagFilter} onChange={event => setTagFilter(event.target.value)} className='min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[10px]'><option value='all'>全部标签</option>{worldTags.map(tag => <option key={tag.id} value={tag.id}>{tag.label}</option>)}</select></div>}
                </section>

                {grouped.length === 0 ? <div className='rounded-2xl border border-dashed border-slate-300 p-8 text-center'><Compass size={28} className='mx-auto text-slate-300' /><p className='mt-2 text-xs font-semibold text-slate-600'>{query ? '没有匹配的分支世界' : '还没有分支世界档案'}</p><p className='mt-1 text-[10px] leading-5 text-slate-400'>当主线触发词命中并确认创建后，世界会自动出现在这里。旧分支可以稍后手动分类。</p></div> : grouped.map(group => <section key={group.id} className='mb-5'>
                    <h3 className='mb-2 flex items-center gap-2 text-[10px] font-bold text-slate-500'><span className='h-1.5 w-1.5 rounded-full bg-violet-400' />{group.label}<span className='font-normal text-slate-400'>({group.items.length})</span></h3>
                    <div className='space-y-2'>
                        {group.items.map(item => {
                            const world = item.branch?.world;
                            const branchDepth = getStoryBranchDepth(item, entries, root?.id);
                            const statusTags = (item.branchWorldStatusTags || []).filter(tag => tag.active);
                            return <div key={item.id} data-testid="branch-world-row" data-branch-depth={branchDepth} style={{ marginLeft: `${Math.min(branchDepth, 6) * 14}px` }}>
                                <div className='flex items-stretch gap-2'>
                                <button type='button' onClick={() => onOpen(item)} className='min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm active:scale-[.995]'>
                                    <div className='flex items-start gap-2'><span className='mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-600'><Compass size={17} /></span><span className='min-w-0 flex-1'><strong className='block truncate text-xs text-slate-800'>{world?.worldName || item.branch?.name || item.title}</strong><span className='mt-1 block truncate text-[9px] text-slate-400'>{item.title} · {branchDepth > 1 ? `嵌套第 ${branchDepth} 层 · ` : ''}分支「{item.branch?.name}」· {world ? `创建者：${world.creator === 'user' ? '用户' : world.creator === 'character' ? '角色' : '双方'}` : '旧分支，尚未分类'}</span></span><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] ${statusText(item) === '已返回主线' ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'}`}>{statusText(item)}</span></div>
                                    {world?.setting && <p className='mt-2 line-clamp-2 text-[10px] leading-5 text-slate-500'>{world.setting}</p>}
                                    {(world?.tagIds || []).length > 0 && <div className='mt-2 flex flex-wrap gap-1.5'>{worldTags.filter(tag => (world?.tagIds || []).includes(tag.id)).slice(0,8).map(tag => <span key={tag.id} className='rounded-full bg-amber-50 px-2 py-1 text-[9px] text-amber-800'>{tag.label}</span>)}</div>}
                                    {statusTags.length > 0 && <div className='mt-2 flex flex-wrap gap-1.5'>{statusTags.slice(0,5).map(tag => <span key={tag.id} className='rounded-full bg-violet-50 px-2 py-1 text-[9px] text-violet-700'>{tag.participantName}：{tag.label}</span>)}</div>}
                                    <div className='mt-2 flex items-center justify-between text-[9px] text-slate-400'><span>{world?.participants.length || 0} 位参与者 · 第 {item.branch?.forkFloor || 0} 层后分出</span><span className='inline-flex items-center gap-1 text-violet-600'><Sparkle size={12} />打开世界</span></div>
                                </button>
                                <button type='button' onClick={() => onDelete(item)} aria-label={`删除分支 ${world?.worldName || item.branch?.name || item.title}`} title='删除这个分支' className='w-11 shrink-0 self-start rounded-xl border border-rose-100 bg-white text-rose-500 grid place-items-center active:bg-rose-50'><Trash size={17} /></button>
                                </div>
                                <div className='-mt-1 flex items-center gap-2 rounded-b-xl border border-t-0 border-slate-200 bg-white px-3 py-2'>
                                    <span className='text-[9px] text-slate-500'>世界分类</span>
                                    <select aria-label={`分类分支 ${item.branch?.name || item.title}`} value={resolveWorldPrimaryCategoryId(world?.categoryId, categories)} onChange={event => {
                                        const categoryId = event.target.value === 'unclassified' ? null : event.target.value;
                                        void onClassifyLegacyBranch(item, categoryId);
                                    }} className='ml-auto max-w-[65%] rounded-lg border border-slate-200 bg-stone-50 px-2 py-1.5 text-[9px]'>
                                        <option value='unclassified'>未分类</option>
                                        {categories.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                                    </select>
                                </div>
                                <details className='-mt-1 rounded-b-xl border border-t-0 border-slate-200 bg-white px-3 py-2'>
                                    <summary className='cursor-pointer text-[9px] text-slate-500'>管理这个世界的标签（{(world?.tagIds || []).length}）</summary>
                                    {worldTags.length === 0
                                        ? <p className='py-2 text-[9px] text-slate-400'>请先在上方创建标签。</p>
                                        : <div className='mt-2 grid grid-cols-2 gap-2'>
                                            {worldTags.map(tag => <label key={tag.id} className='flex min-w-0 items-center gap-1.5 text-[9px] text-slate-600'>
                                                <input type='checkbox' checked={(world?.tagIds || []).includes(tag.id)} onChange={event => {
                                                    const current = world?.tagIds || [];
                                                    const next = event.target.checked ? [...current, tag.id] : current.filter(id => id !== tag.id);
                                                    void onUpdateWorldTags(item, next, worldTags);
                                                }} className='accent-amber-600' />
                                                <span className='truncate'>{tag.label}</span>
                                            </label>)}
                                        </div>}
                                </details>
                            </div>;
                        })}
                    </div>
                </section>)}

                {roots.length > 0 && <section className='mt-6 border-t border-slate-200 pt-4'><h2 className='mb-2 text-xs font-bold text-slate-600'>主线世界</h2>{roots.map(item => <button key={item.id} type='button' onClick={() => onOpen(item)} className='mb-2 flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left'><span className='grid h-8 w-8 place-items-center rounded-lg bg-slate-100 text-slate-500'><GitBranch size={16} /></span><span className='min-w-0 flex-1'><strong className='block truncate text-xs'>{item.title}</strong><span className='text-[9px] text-slate-400'>主线 · {item.characterIds.length} 位角色</span></span><span className='text-[10px] text-violet-600'>返回主线</span></button>)}</section>}
            </div>
        </div>
    );
}
