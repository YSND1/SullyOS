import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, MagnifyingGlass, X } from '@phosphor-icons/react';
import type { Message, StoryTheaterEntry } from '../../../types';
import { DB } from '../../../utils/db';
import { storyTheaterThreadId } from '../../../utils/storyTheater';
import { matchesAllSearchTerms } from '../../../utils/storyTextSearch';
import { getStoryBranchFamily } from '../../../utils/storyTheaterBranches';

interface SearchHit {
    id: string;
    entry: StoryTheaterEntry;
    floorId: number;
    content: string;
    recordedAt: number;
    sourceLabel: string;
}
interface Props {
    currentEntry: StoryTheaterEntry;
    familyEntries: StoryTheaterEntry[];
    onClose: () => void;
    onJump: (entry: StoryTheaterEntry, floorId: number) => void;
}

const snippetFor = (text: string, terms: string) => {
    const source = String(text || '').replace(/\s+/g, ' ').trim();
    const lower = source.toLocaleLowerCase();
    const first = terms.toLocaleLowerCase().split(/\s+/).filter(Boolean).map(term => lower.indexOf(term)).filter(index => index >= 0).sort((a,b)=>a-b)[0] ?? 0;
    const start = Math.max(0, first - 44);
    const end = Math.min(source.length, start + 150);
    return (start > 0 ? '…' : '') + source.slice(start, end) + (end < source.length ? '…' : '');
};

export default function StoryPlotSearchPanel({ currentEntry, familyEntries, onClose, onJump }: Props) {
    const [query, setQuery] = useState('');
    const [hits, setHits] = useState<SearchHit[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const family = useMemo(() => getStoryBranchFamily(currentEntry, familyEntries), [currentEntry, familyEntries]);

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError('');
        void Promise.all(family.map(async entry => {
            const messages = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
            const messageHits = messages
                .filter(message => !message.groupId && message.metadata?.source === 'story_theater')
                .map(message => ({
                    id: `message:${entry.id}:${message.id}`,
                    entry,
                    floorId: message.id,
                    content: message.content,
                    recordedAt: message.timestamp,
                    sourceLabel: '原始楼层',
                }));
            const archiveHits = (entry.archives || []).flatMap((archive, index) => {
                const rows: SearchHit[] = [];
                if (archive.summary?.trim()) rows.push({
                    id: `archive:${entry.id}:${archive.id}:summary`,
                    entry,
                    floorId: archive.toMessageId,
                    content: archive.summary,
                    recordedAt: archive.createdAt,
                    sourceLabel: '事件盒摘要',
                });
                for (const item of archive.reviewItems || []) {
                    if (!item.content?.trim()) continue;
                    rows.push({
                        id: `archive:${entry.id}:${archive.id}:review:${item.id}`,
                        entry,
                        floorId: archive.toMessageId,
                        content: item.content,
                        recordedAt: archive.createdAt,
                        sourceLabel: item.storyDate ? `校对事件 · ${item.storyDate}` : '校对事件',
                    });
                }
                return rows;
            });
            return [...messageHits, ...archiveHits];
        })).then(rows => {
            if (active) setHits(rows.flat());
        }).catch(reason => {
            if (active) setError(reason instanceof Error ? reason.message : '读取剧情原文失败');
        }).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [family]);

    const results = useMemo(() => {
        if (!query.trim()) return [];
        return hits.filter(hit => matchesAllSearchTerms(hit.content, query))
            .sort((a,b) => b.recordedAt - a.recordedAt).slice(0,100);
    }, [hits, query]);

    return (
        <div className='fixed inset-0 z-[85] flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-5' onClick={onClose}>
            <section className='story-safe-sheet flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-stone-100 shadow-2xl sm:rounded-3xl' onClick={event=>event.stopPropagation()}>
                <header className='flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-4'>
                    <div className='grid h-9 w-9 place-items-center rounded-xl bg-violet-100 text-violet-700'><MagnifyingGlass size={18}/></div>
                    <div className='min-w-0 flex-1'><h2 className='text-sm font-bold'>剧情关键词搜索</h2><p className='mt-0.5 text-[9px] text-slate-400'>搜索当前故事家族的主线与所有分支原文，不跨入其他故事</p></div>
                    <button type='button' onClick={onClose} aria-label='关闭搜索' className='grid h-9 w-9 place-items-center rounded-full text-slate-400'><X size={18}/></button>
                </header>
                <div className='shrink-0 px-5 pt-4'>
                    <input autoFocus value={query} onChange={event=>setQuery(event.target.value)} placeholder='输入关键词，多个词以空格分隔（全部匹配）' className='w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-xs outline-none focus:border-violet-400'/>
                    <div className='mt-2 flex justify-between text-[9px] text-slate-400'><span>{family.length} 条时间线 · {hits.length} 层原文</span><span>{query.trim() ? `找到 ${results.length} 条` : '输入关键词开始搜索'}</span></div>
                </div>
                <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>
                    {loading ? <p role='status' className='py-8 text-center text-xs text-slate-400'>正在建立本故事的搜索结果…</p>
                        : error ? <p role='alert' className='py-8 text-center text-xs text-rose-600'>{error}</p>
                        : !query.trim() ? <p className='py-8 text-center text-[10px] leading-5 text-slate-400'>例如搜索“白塔 圣子”“图书馆 期末”“失忆”。<br/>点击结果会打开相应分支并定位到原始楼层。</p>
                        : results.length === 0 ? <p className='py-8 text-center text-xs text-slate-400'>没有找到同时包含这些关键词的楼层。</p>
                        : <div className='space-y-2'>{results.map(hit => <button key={hit.id} type='button' onClick={()=>onJump(hit.entry,hit.floorId)} className='w-full rounded-xl border border-slate-200 bg-white p-3 text-left'>
                            <div className='flex items-center gap-2'><strong className='min-w-0 flex-1 truncate text-[10px] text-violet-700'>{hit.entry.branch?.name || '主线'}</strong><span className='shrink-0 text-[9px] text-slate-400'>{hit.sourceLabel} · 第 #{hit.floorId} 层</span></div>
                            <p className='mt-1.5 text-[11px] leading-5 text-slate-700'>{snippetFor(hit.content,query)}</p>
                            <div className='mt-2 flex items-center justify-between text-[9px] text-slate-400'><span>{new Date(hit.recordedAt).toLocaleString('zh-CN',{hour12:false})}</span><span className='inline-flex items-center gap-1 text-violet-600'>跳到原文 <ArrowRight size={12}/></span></div>
                        </button>)}</div>}
                </div>
                <footer className='shrink-0 border-t border-slate-200 px-5 py-3 text-[9px] text-slate-400'>搜索只读取本地 IndexedDB 剧情记录，不会将搜索内容发送给第三方服务。</footer>
            </section>
        </div>
    );
}
