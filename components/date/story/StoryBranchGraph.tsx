import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { StoryTheaterEntry } from '../../../types';

type CytoscapeInstance = {
    destroy: () => void;
    fit: (elements?: unknown, padding?: number) => void;
    zoom: (level?: number | { level: number; renderedPosition: { x: number; y: number } }) => number;
    nodes: () => { forEach: (callback: (node: any) => void) => void };
    on: (event: string, selector: string, callback: (event: any) => void) => void;
    resize: () => void;
    layout: (options: Record<string, unknown>) => { run: () => void };
};
type CytoscapeFactory = (options: Record<string, unknown>) => CytoscapeInstance;

declare global {
    interface Window {
        cytoscape?: CytoscapeFactory;
    }
}

const CYTOSCAPE_SCRIPT = `${import.meta.env.BASE_URL}vendor/sullyos-cytoscape.min.js`;
let cytoscapePromise: Promise<CytoscapeFactory> | null = null;

function loadCytoscape(): Promise<CytoscapeFactory> {
    if (typeof window !== 'undefined' && window.cytoscape) return Promise.resolve(window.cytoscape);
    if (!cytoscapePromise) {
        cytoscapePromise = new Promise<CytoscapeFactory>((resolve, reject) => {
            const existing = document.querySelector<HTMLScriptElement>('script[data-sully-cytoscape]');
            const script = existing || document.createElement('script');
            let settled = false;
            const fail = () => {
                if (settled) return;
                settled = true;
                script.remove();
                reject(new Error('分支图谱引擎加载失败'));
            };
            script.addEventListener('error', fail, { once: true });
            script.addEventListener('load', () => {
                if (settled) return;
                if (window.cytoscape) {
                    settled = true;
                    resolve(window.cytoscape);
                } else fail();
            }, { once: true });
            if (!existing) {
                script.src = CYTOSCAPE_SCRIPT;
                script.async = true;
                script.dataset.sullyCytoscape = 'true';
                document.head.appendChild(script);
            }
        }).catch(error => {
            cytoscapePromise = null;
            throw error;
        });
    }
    return cytoscapePromise;
}

function makeSearchText(entry: StoryTheaterEntry): string {
    return [
        entry.title,
        entry.premise,
        entry.branch?.name,
        entry.branch?.storyDate,
        entry.branch?.rootId,
        entry.id,
    ].filter(Boolean).join(' ').toLocaleLowerCase();
}

interface Props {
    entries: StoryTheaterEntry[];
    activeEntryId: string;
    onSelect: (entry: StoryTheaterEntry) => void;
}

export default function StoryBranchGraph({ entries, activeEntryId, onSelect }: Props) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const cyRef = useRef<CytoscapeInstance | null>(null);
    const selectRef = useRef(onSelect);
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [graphReady, setGraphReady] = useState(false);
    const [matchCount, setMatchCount] = useState<number | null>(null);
    selectRef.current = onSelect;

    const entryById = useMemo(() => new Map(entries.map(entry => [entry.id, entry])), [entries]);
    const elements = useMemo(() => {
        const ids = new Set(entries.map(entry => entry.id));
        const nodes = entries.map(entry => {
            const branchName = entry.branch?.name?.trim() || '主线';
            const forkText = entry.branch
                ? (entry.branch.forkFloor ? `第 ${entry.branch.forkFloor} 层后分出` : '从开场前分出')
                : '故事主线';
            const archiveCount = Array.isArray(entry.archives) ? entry.archives.length : 0;
            return {
                data: {
                    id: entry.id,
                    label: branchName,
                    displayLabel: [branchName, forkText, `${archiveCount} 个归档批次`].join(' · '),
                    searchText: makeSearchText(entry),
                },
                classes: entry.id === activeEntryId ? 'active-branch' : '',
            };
        });
        const edges = entries.flatMap(entry => {
            const parentId = entry.branch?.parentId;
            if (!parentId || !ids.has(parentId)) return [];
            return [{
                data: {
                    id: `branch-edge-${parentId}-${entry.id}`,
                    source: parentId,
                    target: entry.id,
                },
            }];
        });
        return [...nodes, ...edges];
    }, [entries, activeEntryId]);

    useEffect(() => {
        let cancelled = false;
        let resizeObserver: ResizeObserver | undefined;
        setLoading(true);
        setGraphReady(false);
        setError('');
        void loadCytoscape().then(cytoscape => {
            if (cancelled || !containerRef.current) return;
            const roots = entries.filter(entry => !entry.branch?.parentId || !entryById.has(entry.branch.parentId))
                .map(entry => entry.id);

            const cy = cytoscape({
                container: containerRef.current,
                elements,
                minZoom: 0.25,
                maxZoom: 2.5,
                wheelSensitivity: 0.22,
                pixelRatio: 'auto',
                style: [
                    {
                        selector: 'node',
                        style: {
                            'background-color': '#f5f3ff',
                            'border-color': '#a78bfa',
                            'border-width': 2,
                            'shape': 'round-rectangle',
                            'width': 220,
                            'height': 82,
                            'label': 'data(displayLabel)',
                            'color': '#312e81',
                            'font-size': 12,
                            'font-weight': 700,
                            'text-wrap': 'wrap',
                            'text-max-width': 205,
                            'text-valign': 'center',
                            'text-halign': 'center',
                        },
                    },
                    {
                        selector: 'node.active-branch',
                        style: {
                            'background-color': '#6d5bd0',
                            'border-color': '#4c3da8',
                            'border-width': 3,
                            'color': '#ffffff',
                        },
                    },
                    {
                        selector: 'edge',
                        style: {
                            'width': 2,
                            'line-color': '#a8a29e',
                            'target-arrow-color': '#a8a29e',
                            'target-arrow-shape': 'triangle',
                            'curve-style': 'bezier',
                            'arrow-scale': 1.1,
                        },
                    },
                    {
                        selector: 'node.search-hit',
                        style: { 'border-color': '#0f766e', 'border-width': 4 },
                    },
                    {
                        selector: 'node.search-dim',
                        style: { 'opacity': 0.2 },
                    },
                ],
                layout: {
                    name: 'breadthfirst',
                    directed: true,
                    roots,
                    circle: false,
                    padding: 26,
                    spacingFactor: 1.25,
                    avoidOverlap: true,
                    nodeDimensionsIncludeLabels: true,
                    animate: false,

                },
            });
            cyRef.current = cy;
            cy.on('tap', 'node', event => {
                const target = event.target;
                const selected = entryById.get(String(target.id()));
                if (selected && selected.id !== activeEntryId) selectRef.current(selected);
            });
            if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
                resizeObserver = new ResizeObserver(() => {
                    cy.resize();
                    cy.fit(undefined, 26);
                });
                resizeObserver.observe(containerRef.current);
            }
            setLoading(false);
            setGraphReady(true);
            cy.fit(undefined, 26);
        }).catch(reason => {
            if (!cancelled) {
                setLoading(false);
                setError(reason instanceof Error ? reason.message : '分支图谱暂时不可用');
            }
        });
        return () => {
            cancelled = true;
            resizeObserver?.disconnect();
            cyRef.current?.destroy();
            cyRef.current = null;
            setGraphReady(false);
        };
    }, [elements, entries, entryById, activeEntryId]);

    useEffect(() => {
        const cy = cyRef.current;
        if (!cy || !graphReady) return;
        const fragments = [...new Set(query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean))];
        let matches = 0;
        cy.nodes().forEach(node => {
            node.removeClass('search-hit search-dim');
            if (!fragments.length) return;
            const text = String(node.data('searchText') || '');
            const hit = fragments.every(fragment => text.includes(fragment));
            if (hit) {
                node.addClass('search-hit');
                matches++;
            } else {
                node.addClass('search-dim');
            }
        });
        setMatchCount(fragments.length ? matches : null);
    }, [query, elements, graphReady]);

    const changeZoom = (delta: number) => {
        const cy = cyRef.current;
        if (!cy) return;
        const next = Math.max(0.25, Math.min(2.5, cy.zoom() + delta));
        cy.zoom({ level: next, renderedPosition: { x: (containerRef.current?.clientWidth || 0) / 2, y: (containerRef.current?.clientHeight || 0) / 2 } });
    };

    return (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-2">
                <input
                    value={query}
                    onChange={event => setQuery(event.target.value)}
                    placeholder="搜索分支名称、剧情或日期（多个词需全部匹配）"
                    aria-label="搜索分支图谱"
                    className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-violet-400"
                />
                <button type="button" onClick={() => changeZoom(0.2)} aria-label="放大图谱" className="h-8 w-8 rounded-lg bg-slate-100 text-sm font-semibold">＋</button>
                <button type="button" onClick={() => changeZoom(-0.2)} aria-label="缩小图谱" className="h-8 w-8 rounded-lg bg-slate-100 text-sm font-semibold">−</button>
                <button type="button" onClick={() => cyRef.current?.fit(undefined, 26)} className="h-8 rounded-lg bg-slate-100 px-3 text-xs font-semibold">适应画布</button>
            </div>
            <div className="relative">
                <div ref={containerRef} role="img" aria-label="剧情分支关系图，可点击节点切换分支"
                    className="w-full bg-gradient-to-b from-slate-50 to-white"
                    style={{ height: 'min(54vh, 460px)', minHeight: 280 }} />
                {loading && <div className="absolute inset-0 grid place-items-center bg-white/80 text-xs text-slate-500">正在构建分支关系图…</div>}
                {error && <div role="alert" className="absolute inset-0 grid place-items-center bg-white/95 px-6 text-center text-xs text-rose-700">{error}<br />可以切换到“列表”继续使用。</div>}
                {!loading && !error && query.trim() && matchCount === 0 && (
                    <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-800/85 px-3 py-1.5 text-[11px] text-white">没有匹配的分支</div>
                )}
                {!loading && !error && query.trim() && matchCount !== null && matchCount > 0 && (
                    <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-800/85 px-3 py-1.5 text-[11px] text-white">匹配 {matchCount} 个分支</div>
                )}
            </div>
            <div className="border-t border-slate-100 px-3 py-2 text-[10px] text-slate-500">
                点击节点切换分支 · 拖动画布平移 · 滚轮缩放 · 当前分支以紫色标记。连线代表真实的父子分支与分叉楼层，不支持自由增删；要建立新连线请从指定楼层创建分支，避免破坏继承前史。
            </div>
        </div>
    );
}
