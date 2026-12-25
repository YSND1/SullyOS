import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, GitBranch, LinkSimple, PencilSimple } from '@phosphor-icons/react';
import type { MemoryNode, MemorySourceRef } from '../../utils/memoryPalace/types';
import { MemoryNodeDB } from '../../utils/memoryPalace/db';

interface Props {
    charId: string;
    charName: string;
    onBack: () => void;
    onOpenSource: (source: MemorySourceRef) => void;
    onEdit: (node: MemoryNode) => void;
}

const formatDateTime = (value: number) => {
    if (!Number.isFinite(value)) return '时间未知';
    return new Date(value).toLocaleString('zh-CN', { hour12: false });
};

/**
 * First practical surface of the Memory Organizer: review story memories by
 * provenance, keep both clocks visible, and jump into the exact Story Theater
 * branch/floor that produced a memory.
 */
export default function MemoryOrganizerPanel({ charId, charName, onBack, onOpenSource, onEdit }: Props) {
    const [nodes, setNodes] = useState<MemoryNode[]>([]);
    const [query, setQuery] = useState('');
    const [branchFilter, setBranchFilter] = useState('all');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError('');
        void MemoryNodeDB.getByCharId(charId).then(result => {
            if (active) setNodes(result);
        }).catch(reason => {
            if (active) setError(reason instanceof Error ? reason.message : '读取记忆失败');
        }).finally(() => {
            if (active) setLoading(false);
        });
        return () => { active = false; };
    }, [charId]);

    const availableBranches = useMemo(() => {
        const ids = new Set<string>();
        for (const node of nodes) for (const source of node.sourceRefs || []) ids.add(source.branchId);
        return [...ids].sort((a, b) => a.localeCompare(b));
    }, [nodes]);

    const storyNodes = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase();
        return nodes
            .filter(node => Array.isArray(node.sourceRefs) && node.sourceRefs.length > 0)
            .filter(node => branchFilter === 'all' || node.sourceRefs?.some(source => source.branchId === branchFilter))
            .filter(node => !needle || node.content.toLocaleLowerCase().includes(needle)
                || node.sourceRefs?.some(source => source.storyTime?.label.toLocaleLowerCase().includes(needle)
                    || source.storyId.toLocaleLowerCase().includes(needle)
                    || source.branchId.toLocaleLowerCase().includes(needle)))
            .sort((a, b) => Math.max(...(b.sourceRefs || []).map(source => source.recordedAt))
                - Math.max(...(a.sourceRefs || []).map(source => source.recordedAt)));
    }, [nodes, query, branchFilter]);

    return (
        <div style={{ height: '100%', minHeight: 0, overflowY: 'auto', padding: 'max(16px, env(safe-area-inset-top)) 16px 24px', background: '#f8fafc', color: '#1f2937' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <button type="button" onClick={onBack} aria-label="返回记忆宫殿" style={{ width: 38, height: 38, borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', display: 'grid', placeItems: 'center' }}>
                    <ArrowLeft size={19} />
                </button>
                <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 17, fontWeight: 750 }}>剧情记忆整理器</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>{charName} · 来源溯源工作台</div>
                </div>
            </div>

            <div style={{ border: '1px solid #c7d2fe', borderRadius: 14, background: '#eef2ff', padding: 12, marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#3730a3', marginBottom: 5 }}>双时间分开保存</div>
                <div style={{ fontSize: 11, lineHeight: 1.65, color: '#475569' }}>
                    现实记录时间来自原始楼层，故事时间来自剧情标记。修改剧情日期不会改变原始记录时间；来源缺失的旧记忆不会被伪造出楼层链接。
                </div>
            </div>

            <input
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="搜索记忆内容、剧情日期或分支 ID"
                aria-label="搜索剧情记忆"
                style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 11, border: '1px solid #cbd5e1', background: '#fff', fontSize: 13, marginBottom: 8 }}
            />
            <select
                value={branchFilter}
                onChange={event => setBranchFilter(event.target.value)}
                aria-label="按剧情分支筛选"
                style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 12, marginBottom: 12 }}
            >
                <option value="all">全部剧情分支</option>
                {availableBranches.map(id => <option key={id} value={id}>分支 {id}</option>)}
            </select>

            {loading ? (
                <div role="status" style={{ padding: 28, textAlign: 'center', color: '#64748b', fontSize: 12 }}>正在读取带来源的剧情记忆…</div>
            ) : error ? (
                <div role="alert" style={{ padding: 18, borderRadius: 12, background: '#fff1f2', color: '#be123c', fontSize: 12 }}>{error}</div>
            ) : storyNodes.length === 0 ? (
                <div style={{ padding: 28, borderRadius: 14, background: '#fff', border: '1px solid #e2e8f0', textAlign: 'center' }}>
                    <div style={{ fontSize: 13, fontWeight: 650, color: '#334155' }}>{query ? '没有匹配的剧情记忆' : '还没有带来源引用的剧情记忆'}</div>
                    <div style={{ marginTop: 6, fontSize: 11, lineHeight: 1.6, color: '#94a3b8' }}>
                        新版从剧情事件盒转入记忆宫殿的内容会记录原始楼层。旧版记录只有在能够确认来源时才会补充，不会猜测。
                    </div>
                </div>
            ) : (
                <>
                    <div style={{ fontSize: 11, color: '#64748b', marginBottom: 8 }}>找到 {storyNodes.length} 条有来源的剧情记忆</div>
                    {storyNodes.map(node => (
                        <article key={node.id} style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: 14, padding: 12, marginBottom: 10 }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                <div style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.65, color: '#1e293b', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{node.content}</div>
                                <button type="button" onClick={() => onEdit(node)} aria-label="编辑这条记忆"
                                    style={{ flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 8px', border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', color: '#475569', fontSize: 10, cursor: 'pointer' }}>
                                    <PencilSimple size={12} /> 编辑
                                </button>
                            </div>
                            <div style={{ fontSize: 10, color: '#64748b', marginTop: 8 }}>
                                角色记忆日期（用户指定）：{formatDateTime(node.createdAt)}
                            </div>
                            <div style={{ borderTop: '1px solid #f1f5f9', marginTop: 10, paddingTop: 9 }}>
                                {(node.sourceRefs || []).map((source, index) => (
                                    <button
                                        key={source.branchId + ':' + source.messageId + ':' + index}
                                        type="button"
                                        onClick={() => onOpenSource(source)}
                                        style={{ display: 'block', width: '100%', textAlign: 'left', border: '1px solid #e0e7ff', background: '#f8faff', borderRadius: 10, padding: 10, marginTop: index ? 7 : 0, cursor: 'pointer' }}
                                    >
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
                        </article>
                    ))}
                </>
            )}
        </div>
    );
}
