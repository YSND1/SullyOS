import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readShareFile } from '../../../utils/pngShare';
import { storyArchiveRecipientIds } from '../../../utils/storySummaryBoxes';
import { Archive, ArrowLeft, BookOpen, Compass, Database, DownloadSimple, FilmSlate, Plus, SpinnerGap, Trash, UploadSimple, UsersThree, X } from '@phosphor-icons/react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import type { StoryBranchTriggerConfig, StoryBranchWorldConfig, StoryCanonArchive, StoryPersonGraph, StoryTheaterEntry, StoryTheaterMask, StoryTheaterMaskSelection, StoryTheaterPreset } from '../../../types';
import type { BranchCarryoverItem } from '../../../utils/storyTheaterCarryover';
import { DB } from '../../../utils/db';
import {
    BUILTIN_NIGHT_SCREENING_PRESET,
    createBlankStoryPreset,
    createStoryTheaterDraft,
    downloadStoryPreset,
    normalizeStoryTheater,
    parseStoryTheaterPreset,
    dedupeTheaterWorldbooks,
    resolveStoryTheaterMask,
    storyTheaterThreadId,
    withBuiltInStoryPresets,
} from '../../../utils/storyTheater';
import StoryMaskBox from './StoryMaskBox';
import StoryPresetMaker from './StoryPresetMaker';
import { archiveStoryManually, patchStoryTheaterBranchWorld, patchStoryTheaterRootTriggerConfig, returnStoryTheaterBranchAtomic, saveStoryCanonArchiveAtomic, saveStoryPersonGraphAtomic, saveStoryTheaterPreservingArchives } from '../../../utils/storyTheaterArchive';
import StoryTheaterEditor from './StoryTheaterEditor';
import StoryTheaterSession from './StoryTheaterSession';
import StoryVectorMemoryPanel from './StoryVectorMemoryPanel';
import StoryArchivePanel from './StoryArchivePanel';
import { StoryAppearanceButton, StoryTheaterThemeProvider } from './StoryTheaterTheme';
import { deleteStoryTheaterData } from '../../../utils/storyTheaterDeletion';
import { buildStoryTheaterDeletionOrder } from '../../../utils/storyTheaterDeletionPlan';
import { forkStoryBranch, getStoryBranchFamily } from '../../../utils/storyTheaterBranches';
import { prepareStoryArchiveReview } from '../../../utils/storyArchiveReview';
import { trackEvent } from '../../../utils/analytics';
import StoryTimelinePanel from './StoryTimelinePanel';
import StoryReviewPanel from './StoryReviewPanel';
import BranchWorldIndexPanel from './BranchWorldIndexPanel';
import StoryPersonGraphPanel from './StoryPersonGraphPanel';
import StoryCanonPanel from './StoryCanonPanel';
import StoryPlotSearchPanel from './StoryPlotSearchPanel';
import CompassWizard from './CompassWizard';
import { createDefaultBranchWorldTriggerConfig, createLegacyBranchWorldConfig, normalizeBranchWorldTagIds, normalizeBranchWorldTriggerConfig } from '../../../utils/storyBranchWorld';
import { isRemovedWorldPrimaryCategory } from '../../../utils/storyWorldClassification';

interface Props {
    onSwitchCompanion: () => void;
    onClose: () => void;
}

type View = 'list' | 'editor' | 'session' | 'preset' | 'masks' | 'vectors' | 'archives' | 'timeline' | 'review' | 'worldIndex' | 'personGraph' | 'canon' | 'plotSearch';

const StoryTheaterContent: React.FC<Props> = ({ onSwitchCompanion, onClose }) => {
    const { characters, userProfile, addToast, remoteVectorConfig, apiConfig } = useOS();
    const [view, setView] = useState<View>('list');
    const [entries, setEntries] = useState<StoryTheaterEntry[]>([]);
    const [customPresets, setCustomPresets] = useState<StoryTheaterPreset[]>([]);
    const [masks, setMasks] = useState<StoryTheaterMask[]>([]);
    const [activeEntry, setActiveEntry] = useState<StoryTheaterEntry | null>(null);
    const [archiveErrors, setArchiveErrors] = useState(new Map<string, { lastArchiveId?: string; reason: string }>());
    const [timelineFloor, setTimelineFloor] = useState<number>();
    const [plotSearchFloorId, setPlotSearchFloorId] = useState<number>();
    const [editingPreset, setEditingPreset] = useState<StoryTheaterPreset | null>(null);
    const [maskLocked, setMaskLocked] = useState(false);
    const [deletingEntry, setDeletingEntry] = useState<StoryTheaterEntry | null>(null);
    const [deletingStory, setDeletingStory] = useState(false);
    const [compassRoot, setCompassRoot] = useState<StoryTheaterEntry | null>(null);
    const [creatingBranchWorld, setCreatingBranchWorld] = useState(false);
    const importInput = useRef<HTMLInputElement>(null);
    const presets = useMemo(() => withBuiltInStoryPresets(customPresets), [customPresets]);
    const deletionPlan = useMemo(() => {
        if (!deletingEntry) return { entries: [] as StoryTheaterEntry[], error: '' };
        try {
            return { entries: buildStoryTheaterDeletionOrder(deletingEntry, entries), error: '' };
        } catch (error) {
            return {
                entries: [] as StoryTheaterEntry[],
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }, [deletingEntry, entries]);

    const reload = useCallback(async () => {
        const [storedEntries, storedPresets, storedMasks] = await Promise.all([DB.getStoryTheaters(), DB.getStoryTheaterPresets(), DB.getStoryTheaterMasks()]);
        setEntries(storedEntries.map(normalizeStoryTheater).sort((a, b) => b.updatedAt - a.updatedAt));
        setCustomPresets(storedPresets.filter(preset => !preset.builtIn).sort((a, b) => b.updatedAt - a.updatedAt));
        setMasks(storedMasks.sort((a, b) => b.updatedAt - a.updatedAt));
    }, []);

    useEffect(() => { void reload(); }, [reload]);

    const reflectEntry = useCallback((saved: StoryTheaterEntry) => {
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
        setActiveEntry(current => current?.id === saved.id ? saved : current);
    }, []);

    const reportArchiveError = useCallback((entry: StoryTheaterEntry, reason: string) => {
        setArchiveErrors(current => {
            if (!reason && !current.has(entry.id)) return current;
            const next = new Map(current);
            if (reason) next.set(entry.id, { lastArchiveId: entry.archives.at(-1)?.id, reason });
            else next.delete(entry.id);
            return next;
        });
    }, []);

    const importPreset = useCallback(async (file: File): Promise<StoryTheaterPreset | null> => {
        try {
            const source = await readShareFile(file, 'story');
            const imported = parseStoryTheaterPreset(await source.text(), source.name);
            await DB.saveStoryTheaterPreset(imported);
            setCustomPresets(current => [imported, ...current.filter(item => item.id !== imported.id)]);
            addToast(`已导入糯米机剧情预设「${imported.name}」`, 'success');
            return imported;
        } catch (error: any) {
            addToast(error?.message || '预设导入失败', 'error');
            return null;
        }
    }, [addToast]);

    const saveEntry = useCallback(async (next: StoryTheaterEntry) => {
        const normalized = normalizeStoryTheater(next);
        const saved = await saveStoryTheaterPreservingArchives(normalized);
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
        setActiveEntry(saved);
        setView('session');
    }, []);

    const persistEntryInSession = useCallback(async (next: StoryTheaterEntry) => {
        const normalized = normalizeStoryTheater(next);
        const currentEntry = entries.find(item => item.id === normalized.id)
            || (activeEntry?.id === normalized.id ? activeEntry : undefined);
        const currentWorld = currentEntry?.branch?.world;
        const nextWorld = normalized.branch?.world;
        const savedBase = await saveStoryTheaterPreservingArchives(normalized);
        let saved = savedBase;

        // The generic saver protects immutable fork identity. Apply only fields changed
        // by this session against the latest DB record, so a stale world-editor draft
        // cannot overwrite unrelated concurrent category/tag/status changes.
        if (nextWorld) {
            const worldPatch = Object.fromEntries(
                Object.entries(nextWorld).filter(([key, value]) =>
                    JSON.stringify(value) !== JSON.stringify(currentWorld?.[key as keyof StoryBranchWorldConfig]),
                ),
            ) as Partial<StoryBranchWorldConfig>;
            if (Object.keys(worldPatch).length) {
                saved = await patchStoryTheaterBranchWorld(savedBase.id, worldPatch, currentWorld ? undefined : nextWorld);
            }
        }

        // 归档可能在用户已经返回列表或进入另一场剧情后才结束。
        setActiveEntry(current => current?.id === saved.id ? saved : current);
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
    }, [activeEntry, entries]);

    const savePersonGraph = useCallback(async (rootId: string, graph: StoryPersonGraph, expectedUpdatedAt: number | null) => {
        const saved = await saveStoryPersonGraphAtomic(rootId, graph, expectedUpdatedAt);
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
        setActiveEntry(current => current?.id === saved.id ? saved : current);
        addToast('人物关系网已保存', 'success');
    }, [addToast]);

    const saveStoryCanon = useCallback(async (rootId: string, archive: StoryCanonArchive, expectedUpdatedAt: number) => {
        const saved = await saveStoryCanonArchiveAtomic(rootId, archive, expectedUpdatedAt);
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt));
        setActiveEntry(current => current?.id === saved.id ? saved : current);
        addToast('正式设定库已保存', 'success');
    }, [addToast]);

    const saveRootWorldTriggers = useCallback(async (root: StoryTheaterEntry, config: StoryBranchTriggerConfig) => {
        const normalized = normalizeBranchWorldTriggerConfig(config);
        const baseConfig = normalizeBranchWorldTriggerConfig(root.branchWorldTriggerConfig || createDefaultBranchWorldTriggerConfig());
        // Update only changed config fields against the latest root record. A stale world-index
        // panel must not overwrite a newer Story Canon archive or another root-level setting.
        const saved = await patchStoryTheaterRootTriggerConfig(root.id, baseConfig, normalized);
        const validIds = new Set((normalized.categories || []).map(category => category.id));
        const validTagIds = new Set((normalized.tags || []).map(tag => tag.id));
        const latestEntries = (await DB.getStoryTheaters()).map(normalizeStoryTheater);
        const affected = latestEntries.filter(item => {
            const world = item.branch?.world;
            if (item.branch?.rootId !== root.id || !world) return false;
            const categoryRemoved = isRemovedWorldPrimaryCategory(world.categoryId, normalized.categories || []);
            const tagRemoved = (world.tagIds || []).some(id => !validTagIds.has(id));
            return categoryRemoved || tagRemoved;
        });
        const reassigned: StoryTheaterEntry[] = [];
        for (const item of affected) {
            const world = item.branch!.world!;
            const categoryRemoved = isRemovedWorldPrimaryCategory(world.categoryId, normalized.categories || []);
            const next = await patchStoryTheaterBranchWorld(item.id, {
                ...(categoryRemoved ? { categoryId: 'unclassified' } : {}),
                tagIds: normalizeBranchWorldTagIds(world.tagIds, normalized.tags || []),
            });
            reassigned.push(next);
        }
        setEntries(current => [saved, ...reassigned, ...current.filter(item => item.id !== saved.id && !reassigned.some(next => next.id === item.id))].sort((a,b) => b.updatedAt-a.updatedAt));
        setActiveEntry(current => current ? current.id === saved.id ? saved : reassigned.find(item => item.id === current.id) || current : current);
        addToast('主线世界索引设置已保存；已安全清理失效的分类和标签关联', 'success');
    }, [addToast, entries]);

    const enterBranchWorld = useCallback(async (next: StoryTheaterEntry) => {
        const saved = normalizeStoryTheater(next);
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a,b) => b.updatedAt-a.updatedAt));
        setActiveEntry(saved);
        setView('session');
    }, []);

    const classifyLegacyBranch = useCallback(async (entry: StoryTheaterEntry, categoryId: string | null) => {
        if (!entry.branch) return;
        const root = entries.find(item => item.id === entry.branch?.rootId);
        const existing = entry.branch.world;
        const legacyKinds = ['compass', 'natural_dream', 'roleplay', 'hypothesis', 'other'];
        const legacyKind = categoryId && legacyKinds.includes(categoryId)
            ? categoryId as 'compass' | 'natural_dream' | 'roleplay' | 'hypothesis' | 'other'
            : 'other';
        const saved = categoryId
            ? await patchStoryTheaterBranchWorld(
                entry.id,
                { categoryId },
                existing ? undefined : { ...createLegacyBranchWorldConfig(entry, legacyKind), categoryId },
            )
            : existing
                ? await patchStoryTheaterBranchWorld(entry.id, { categoryId: 'unclassified' })
                : entry;
        setEntries(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((a,b) => b.updatedAt-a.updatedAt));
        setActiveEntry(current => current?.id === saved.id ? saved : current);
        const categoryLabel = categoryId
            ? root?.branchWorldTriggerConfig?.categories?.find(item => item.id === categoryId)?.label || '自定义分类'
            : '';
        addToast(categoryId ? `已将世界归入「${categoryLabel}」` : '世界已转为未分类；原始剧情和记忆均保留', 'success');
    }, [addToast, entries]);

    const updateBranchWorldTags = useCallback(async (entry: StoryTheaterEntry, tagIds: string[], tagCatalog: import('../../../types').StoryBranchWorldTag[]) => {
        if (!entry.branch) return;
        const root = entries.find(item => item.id === entry.branch?.rootId);
        if (!root) return;
        const currentConfig = normalizeBranchWorldTriggerConfig(root.branchWorldTriggerConfig || createDefaultBranchWorldTriggerConfig());
        const nextConfig = normalizeBranchWorldTriggerConfig({ ...currentConfig, tags: tagCatalog });
        await saveRootWorldTriggers(root, { ...currentConfig, tags: nextConfig.tags || [] });
        const existingWorld = entry.branch.world;
        const baseWorld = existingWorld || { ...createLegacyBranchWorldConfig(entry, 'other'), categoryId: 'unclassified' as const };
        const savedBranch = await patchStoryTheaterBranchWorld(
            entry.id,
            { tagIds: normalizeBranchWorldTagIds(tagIds, nextConfig.tags || []) },
            existingWorld ? undefined : baseWorld,
        );
        setEntries(current => [savedBranch, ...current.filter(item => item.id !== savedBranch.id)].sort((a,b) => b.updatedAt-a.updatedAt));
        setActiveEntry(current => current?.id === savedBranch.id ? savedBranch : current);
        addToast('世界标签已更新', 'success');
    }, [addToast, entries, saveRootWorldTriggers]);

    const returnWorldToMainline = useCallback(async (branch: StoryTheaterEntry, summary: string, carryoverItems: BranchCarryoverItem[] = []) => {
        const { branch: updatedBranch, root: updatedRoot } = await returnStoryTheaterBranchAtomic(branch.id, summary, carryoverItems);
        setEntries(current => [updatedBranch, updatedRoot, ...current.filter(item => item.id !== updatedBranch.id && item.id !== updatedRoot.id)].sort((a,b) => b.updatedAt-a.updatedAt));
        setActiveEntry(updatedRoot);
        setView('session');
        addToast(summary.trim() ? '已返回主线，确认的经历已记录在主线中' : '已返回主线，分支经历仍独立保存在世界索引', 'success');
    }, [addToast]);

    const createBranchWorldFromIndex = useCallback(async (world: StoryBranchWorldConfig) => {
        if (!compassRoot || creatingBranchWorld) return;
        setCreatingBranchWorld(true);
        try {
            const history = (await DB.getMessagesByCharId(storyTheaterThreadId(compassRoot.id), true))
                .filter(message => !message.groupId && message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const latestFloor = history.at(-1)?.id ?? null;
            const worldConfig = { ...world, status: 'active' as const };
            const timestamp = new Date().toLocaleDateString('zh-CN');
            const branchName = worldConfig.worldName.trim() || `分支世界 · ${timestamp}`;
            const child = await forkStoryBranch({
                entryId: compassRoot.id,
                afterMessageId: latestFloor,
                name: branchName,
                world: worldConfig,
            });
            setEntries(current => [child, ...current.filter(item => item.id !== child.id)]);
            setCompassRoot(null);
            setActiveEntry(child);
            setView('session');
            addToast(`已开启分支世界「${branchName}」，主线保持不变`, 'success');
        } catch (error) {
            addToast('造梦罗盘开启失败：' + (error instanceof Error ? error.message : String(error)), 'error');
        } finally {
            setCreatingBranchWorld(false);
        }
    }, [addToast, compassRoot, creatingBranchWorld]);

    const savePreset = useCallback(async (next: StoryTheaterPreset) => {
        if (next.builtIn) return;
        await DB.saveStoryTheaterPreset(next);
        setCustomPresets(current => [next, ...current.filter(item => item.id !== next.id)]);
        setEditingPreset(next);
        addToast('剧情预设已保存', 'success');
    }, [addToast]);

    const copyPreset = useCallback(async (copy: StoryTheaterPreset) => {
        await DB.saveStoryTheaterPreset(copy);
        setCustomPresets(current => [copy, ...current.filter(item => item.id !== copy.id)]);
        setEditingPreset(copy);
        addToast('已复制为可编辑的糯米机预设', 'success');
    }, [addToast]);

    const deletePreset = useCallback(async (preset: StoryTheaterPreset) => {
        await DB.deleteStoryTheaterPreset(preset.id);
        setCustomPresets(current => current.filter(item => item.id !== preset.id));
        setEditingPreset(null);
        setView(activeEntry ? 'editor' : 'list');
        addToast('预设已删除；使用它的剧情会回退到内置预设', 'info');
    }, [activeEntry, addToast]);

    const saveMask = useCallback(async (mask: StoryTheaterMask) => {
        const next = { ...mask, name: mask.name.trim(), updatedAt: Date.now() };
        await DB.saveStoryTheaterMask(next);
        setMasks(current => [next, ...current.filter(item => item.id !== next.id)]);
        addToast('原创身份已放进面具箱', 'success');
    }, [addToast]);

    const deleteMask = useCallback(async (mask: StoryTheaterMask) => {
        await DB.deleteStoryTheaterMask(mask.id);
        setMasks(current => current.filter(item => item.id !== mask.id));
        if (activeEntry?.mask?.type === 'custom' && activeEntry.mask.id === mask.id) {
            setActiveEntry({ ...activeEntry, mask: { type: 'user' }, updatedAt: Date.now() });
        }
        addToast('原创身份已移出面具箱', 'info');
    }, [activeEntry, addToast]);

    const confirmDeleteEntry = useCallback(async () => {
        if (!deletingEntry || deletingStory) return;
        if (deletionPlan.error || deletionPlan.entries.length === 0) {
            addToast(deletionPlan.error || '没有可删除的剧情记录', 'error');
            return;
        }
        const orderedTargets = deletionPlan.entries;
        let deletedCount = 0;
        let remoteVectorDeleteFailures = 0;
        setDeletingStory(true);
        try {
            for (const target of orderedTargets) {
                const result = await deleteStoryTheaterData(target, remoteVectorConfig);
                deletedCount += 1;
                remoteVectorDeleteFailures += result.remoteVectorDeleteFailures;
                setEntries(current => current.filter(item => item.id !== target.id));
                setActiveEntry(current => current?.id === target.id ? null : current);
            }
            setDeletingEntry(null);
            setView('list');
            addToast(
                remoteVectorDeleteFailures > 0
                    ? `已删除 ${deletedCount} 条剧情记录；${remoteVectorDeleteFailures} 条远端向量暂未同步，请检查网络`
                    : `已按后代优先顺序删除 ${deletedCount} 条剧情记录`,
                remoteVectorDeleteFailures > 0 ? 'info' : 'success',
            );
        } catch (error: any) {
            const reason = error?.message || '未知错误';
            if (deletedCount > 0) {
                setDeletingEntry(null);
                setView('list');
                addToast(
                    `已按后代优先顺序删除 ${deletedCount}/${orderedTargets.length} 条；其余剧情记录仍保留，可检查后重试。原因：${reason}`,
                    'error',
                );
            } else {
                addToast(reason || '删除剧情失败', 'error');
            }
        } finally {
            setDeletingStory(false);
        }
    }, [addToast, deletingEntry, deletingStory, deletionPlan, remoteVectorConfig]);

    const selectMask = useCallback((selection: StoryTheaterMaskSelection) => {
        if (maskLocked) return;
        setActiveEntry(current => {
            if (!current || current.writesToCharacterMemory) return current;
            const characterIds = selection.type === 'character'
                ? current.characterIds.filter(id => id !== selection.id)
                : current.characterIds;
            const remainingActors = characters.filter(char => characterIds.includes(char.id) || (selection.type === 'character' && selection.id === char.id));
            const validBookIds = new Set(dedupeTheaterWorldbooks(remainingActors).map(book => book.id));
            const characterContextLimits = { ...current.characterContextLimits };
            if (selection.type === 'character') {
                if (characterContextLimits[selection.id] === undefined) characterContextLimits[selection.id] = 100;
            }
            return {
                ...current,
                mask: selection,
                characterIds,
                selectedWorldbookIds: Array.from(new Set([
                    ...current.selectedWorldbookIds.filter(id => validBookIds.has(id)),
                    ...(selection.type === 'character' && (current.mask?.type !== 'character' || current.mask.id !== selection.id)
                        ? (characters.find(char => char.id === selection.id)?.mountedWorldbooks || []).map(book => book.id) : []),
                ])),
                characterContextLimits,
                updatedAt: Date.now(),
            };
        });
    }, [characters, maskLocked]);

    const openEntryEditor = useCallback(async (entry: StoryTheaterEntry) => {
        const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
        setMaskLocked(rows.some(message => message.metadata?.source === 'story_theater'));
        setView('editor');
    }, []);

    async function switchTimelineBranch(target: StoryTheaterEntry) {
        const all = (await DB.getStoryTheaters()).map(normalizeStoryTheater);
        const fresh = activeEntry && getStoryBranchFamily(activeEntry, all).find(item => item.id === target.id);
        if (!fresh) throw new Error('找不到这个剧情分支。');
        setEntries(all.sort((a, b) => b.updatedAt - a.updatedAt));
        setActiveEntry(fresh);
        setTimelineFloor(undefined);
        trackEvent('切换剧情分支');
    }

    if (view === 'timeline' && activeEntry && !activeEntry.writesToCharacterMemory) return <StoryTimelinePanel
        key={activeEntry.id} entry={activeEntry} entries={entries} initialFloorId={timelineFloor}
        onBack={() => setView('session')} onSwitch={switchTimelineBranch}
        onFork={next => {
            setEntries(current => [next, ...current.filter(item => item.id !== next.id)]);
            setActiveEntry(next);
            setTimelineFloor(undefined);
            setView('session');
        }}
        onDelete={item => { setDeletingEntry(item); setView('list'); }}
    />;
    if (view === 'review' && activeEntry?.pendingArchiveReview && !activeEntry.writesToCharacterMemory) return <StoryReviewPanel
        key={activeEntry.pendingArchiveReview.id} entry={activeEntry} draft={activeEntry.pendingArchiveReview}
        onClose={updated => { if (updated) reflectEntry(updated); setView('session'); }}
    />;

    if (view === 'preset' && editingPreset) return <StoryPresetMaker key={editingPreset.id}
        preset={editingPreset}
        onBack={() => setView(activeEntry ? 'editor' : 'list')}
        onSave={savePreset}
        onOpenCopy={copyPreset}
        onDelete={editingPreset.builtIn ? undefined : deletePreset}
    />;

    if (view === 'masks' && activeEntry) return <StoryMaskBox
        user={userProfile}
        characters={characters}
        masks={masks}
        selected={activeEntry.mask || { type: 'user' }}
        onSelect={selectMask}
        onSave={saveMask}
        onDelete={deleteMask}
        onBack={() => setView('editor')}
        locked={maskLocked}
    />;

    if (view === 'editor' && activeEntry) return <StoryTheaterEditor key={`${activeEntry.id}:${activeEntry.updatedAt}`}
        initial={activeEntry}
        characters={characters}
        user={userProfile}
        masks={masks}
        maskLocked={maskLocked}
        presets={presets}
        modeLocked={!!activeEntry.branch || getStoryBranchFamily(activeEntry, entries).length > 1}
        onCancel={() => setView(entries.some(item => item.id === activeEntry.id) ? 'session' : 'list')}
        onSave={saveEntry}
        onManualArchive={async draft => {
            if (draft.archiveReviewEnabled || draft.pendingArchiveReview) {
                const saved = await saveStoryTheaterPreservingArchives(normalizeStoryTheater(draft));
                // Keep the editor mounted and busy until extraction finishes.
                const next = await prepareStoryArchiveReview(saved.id, apiConfig, 'manual').catch(error => {
                    trackEvent('生成剧情校对草稿失败');
                    throw error;
                });
                if (!next?.pendingArchiveReview) throw new Error('当前没有可确认的归档草稿。');
                reflectEntry(next);
                setView('review');
                return next;
            }
            const next = await archiveStoryManually(normalizeStoryTheater(draft), apiConfig);
            setEntries(current => current.map(item => item.id === next.id ? next : item));
            setActiveEntry(next);
            addToast('本段剧情已总结为事件盒，原文仍保留', 'success');
            return next;
        }}
        onImportPreset={importPreset}
        onEditPreset={(preset, draft) => { setActiveEntry(draft); setEditingPreset(preset); setView('preset'); }}
        onOpenMaskBox={draft => { if (maskLocked || draft.writesToCharacterMemory) return; setActiveEntry(draft); setView('masks'); }}
    />;

    if (view === 'vectors' && activeEntry) return <StoryVectorMemoryPanel entry={activeEntry} onBack={() => setView('session')} />;
    if (view === 'archives' && activeEntry) return <StoryArchivePanel entry={activeEntry} masks={masks} onBack={() => setView('session')} onUpdated={next => {setActiveEntry(next);setEntries(current => current.map(item => item.id === next.id ? next : item));}} />;

    if (view === 'personGraph' && activeEntry) {
        const graphRoot = entries.find(item => item.id === (activeEntry.branch?.rootId || activeEntry.id) && !item.branch);
        if (graphRoot) return <StoryPersonGraphPanel
            key={graphRoot.id}
            rootEntry={graphRoot}
            entries={entries}
            initialBranchId={activeEntry.id}
            onBack={() => setView('list')}
            onSaveGraph={(graph, expectedUpdatedAt) => savePersonGraph(graphRoot.id, graph, expectedUpdatedAt)}
        />;
    }

    if (view === 'canon' && activeEntry) {
        const canonRoot = entries.find(item => item.id === (activeEntry.branch?.rootId || activeEntry.id) && !item.branch);
        if (canonRoot) return <StoryCanonPanel
            key={canonRoot.id}
            rootEntry={canonRoot}
            entries={entries}
            initialBranchId={activeEntry.id}
            onBack={() => setView('list')}
            onSaveArchive={(archive, expectedUpdatedAt) => saveStoryCanon(canonRoot.id, archive, expectedUpdatedAt)}
        />;
    }

    if (view === 'plotSearch' && activeEntry) return <StoryPlotSearchPanel
        currentEntry={activeEntry}
        familyEntries={entries}
        onClose={() => { setPlotSearchFloorId(undefined); setView('session'); }}
        onJump={(targetEntry, floorId) => { setActiveEntry(targetEntry); setPlotSearchFloorId(floorId); setView('session'); }}
    />;

    if (view === 'worldIndex') return <>
        <BranchWorldIndexPanel
            entries={entries}
            activeEntryId={activeEntry?.id}
            onBack={() => setView('list')}
            onOpen={item => { setActiveEntry(item); setView('session'); }}
            onCreateWorld={root => setCompassRoot(root)}
            onSaveRootTriggerConfig={saveRootWorldTriggers}
            onClassifyLegacyBranch={classifyLegacyBranch}
            onUpdateWorldTags={updateBranchWorldTags}
            onDelete={item => { setDeletingEntry(item); setView('list'); }}
        />
        {compassRoot && <CompassWizard
            promptText='从分支世界索引主动创建新世界。请设定世界权限、参与者身份与记忆规则。'
            defaultKind='compass'
            participants={[{ id: 'user', name: '你' }, ...characters.map(character => ({ id: character.id, name: character.name }))]}
            busy={creatingBranchWorld}
            onCancel={() => { if (!creatingBranchWorld) setCompassRoot(null); }}
            onCreate={world => void createBranchWorldFromIndex(world)}
        />}
    </>;

    if ((view === 'session' || view === 'review') && activeEntry) {
        const preset = presets.find(item => item.id === activeEntry.presetId) || BUILTIN_NIGHT_SCREENING_PRESET;
        const hasVectorArchive = (!activeEntry.writesToCharacterMemory && activeEntry.archiveStrategy === 'vector') || activeEntry.archives.some(archive => archive.strategy === 'vector');
        const failure = archiveErrors.get(activeEntry.id);
        return <StoryTheaterSession key={activeEntry.id} entry={activeEntry} familyEntries={entries} preset={preset} masks={masks}
            initialFocusFloorId={plotSearchFloorId}
            onOpenPlotSearch={activeEntry.writesToCharacterMemory ? undefined : () => setView('plotSearch')}
            worldTriggerConfig={entries.find(item => item.id === (activeEntry.branch?.rootId || activeEntry.id))?.branchWorldTriggerConfig || activeEntry.branchWorldTriggerConfig || createDefaultBranchWorldTriggerConfig()}
            onEnterBranch={enterBranchWorld}
            onReturnToMainline={returnWorldToMainline}
            onBack={() => { setActiveEntry(null); setView('list'); }} onEdit={() => void openEntryEditor(activeEntry)}
            onOpenArchives={() => setView('archives')} onOpenVectorMemory={hasVectorArchive ? () => setView('vectors') : undefined}
            onOpenTimeline={activeEntry.writesToCharacterMemory ? undefined : floorId => {
                setTimelineFloor(floorId); setView('timeline'); trackEvent('打开剧情分支时间轴');
            }} onOpenArchiveReview={activeEntry.writesToCharacterMemory ? undefined : () => setView('review')}
            archiveError={failure && failure.lastArchiveId === activeEntry.archives.at(-1)?.id ? failure.reason : ''}
            onArchiveError={reportArchiveError} onArchiveSaved={reflectEntry} onEntryChange={persistEntryInSession} />;
    }

    return <div className='h-full w-full flex flex-col bg-stone-100 text-slate-800'>
        <header className='story-safe-header shrink-0 border-b border-slate-200'>
            <div className='h-16 px-4 flex items-center gap-3'>
                <button onClick={onClose} className='w-9 h-9 rounded-full grid place-items-center'><ArrowLeft size={20} /></button>
                <div><div className='text-[9px] uppercase tracking-[.24em] font-bold text-violet-500'>Meet</div><h1 className='font-semibold'>见面</h1></div>
                <StoryAppearanceButton className='ml-auto bg-white border border-slate-200' />
                <button type='button' onClick={() => setView('worldIndex')} title='分支世界索引' aria-label='分支世界索引' className='w-10 h-10 rounded-full border border-violet-200 bg-violet-50 text-violet-700 grid place-items-center'><Compass size={19} /></button>
                <button onClick={() => { setMaskLocked(false); setActiveEntry({ ...createStoryTheaterDraft(), presetId: presets[0]?.id }); setView('editor'); }} className='w-10 h-10 rounded-full bg-slate-900 text-white grid place-items-center'><Plus size={19} /></button>
            </div>
            <div className='mx-5 mb-4 grid grid-cols-2 p-1 rounded-xl bg-slate-200'>
                <button onClick={onSwitchCompanion} className='py-2 rounded-lg text-xs font-bold text-slate-500'>陪伴</button>
                <button className='py-2 rounded-lg bg-white shadow-sm text-xs font-bold text-violet-700'>剧情</button>
            </div>
        </header>

        <main className='story-page-scroll flex-1 overflow-y-auto px-5 py-6 pb-24'>
            <div className='max-w-2xl mx-auto'>
                <section className='story-cinema-rule pb-6 border-b border-slate-200'>
                    <div className='text-[9px] tracking-[.24em] uppercase font-bold text-violet-500'>Your theaters</div>
                    <div className='mt-2 flex items-end justify-between gap-5'><div><h2 className='text-3xl font-serif font-semibold'>很多条剧情，<br />各自拥有一条时间线。</h2><p className='mt-3 text-[11px] leading-5 text-slate-500'>角色在新增时一次选定。世界书、记忆与预设的改动都只发生在这只沙盒里。</p></div><FilmSlate size={48} weight='duotone' className='shrink-0 text-violet-300' /></div>
                </section>

                <section className='py-6'>
                    {entries.length === 0 ? <button onClick={() => { setMaskLocked(false); setActiveEntry({ ...createStoryTheaterDraft(), presetId: presets[0]?.id }); setView('editor'); }} className='w-full py-14 rounded-3xl border border-dashed border-slate-300 text-center'><span className='block text-sm font-semibold'>新增第一条剧情</span><span className='block mt-2 text-[10px] text-slate-400'>选择多位角色、记忆方式、世界书与原生预设</span></button> : <div className='divide-y divide-slate-200'>{entries.map(item => {
                        const cast = characters.filter(char => item.characterIds.includes(char.id));
                        const mask = resolveStoryTheaterMask(item.mask, userProfile, characters, masks);
                        const youLabel = mask.selection.type === 'user' ? '你' : `你（${mask.name}）`;
                        const vectorEnabled = item.archiveStrategy === 'vector' && !item.writesToCharacterMemory;
                        const hasVectorArchive = vectorEnabled || item.archives.some(archive => archive.strategy === 'vector');
                        return <div key={item.id} data-testid='story-entry-row' data-story-entry-id={item.id} className='w-full py-5 flex items-center gap-2'>
                            <button onClick={() => { setActiveEntry(item); setView('session'); }} className='min-w-0 flex-1 flex items-center gap-4 text-left'>
                                <div className='flex -space-x-2'>{mask.avatar ? <TokenImg value={mask.avatar} alt='' className='w-10 h-10 rounded-full object-cover border-2 border-slate-800 relative z-10' /> : <span className='w-10 h-10 rounded-full bg-slate-800 text-white grid place-items-center border-2 border-slate-800 relative z-10 text-xs font-serif'>{mask.name.slice(0, 1)}</span>}{cast.slice(0, 2).map(char => <TokenImg key={char.id} value={char.avatar} alt='' className='w-10 h-10 rounded-full object-cover border-2 border-stone-100' />)}{cast.length === 0 && <span className='w-10 h-10 rounded-full bg-slate-200 grid place-items-center'><UsersThree size={18} /></span>}</div>
                                <div className='min-w-0 flex-1'><h3 className='font-serif font-semibold truncate'>{item.title}{item.branch && ' · ' + item.branch.name}</h3><p className='mt-1 text-[10px] text-slate-400 truncate'>{youLabel} · 角色：{cast.map(char => char.name).join('、') || '暂无'} · {item.writesToCharacterMemory ? '进入角色记忆' : vectorEnabled ? '独立向量剧场' : '独立事件盒'}</p></div>
                                <time className='text-[9px] text-slate-400'>{new Date(item.updatedAt).toLocaleDateString()}</time>
                            </button>
                            <button onClick={() => { setActiveEntry(item); setView('personGraph'); }} className='w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center text-emerald-600' title='人物关系网' aria-label={`查看人物关系网：${item.title}`}><UsersThree size={17} /></button>
                            <button onClick={() => { setActiveEntry(item); setView('canon'); }} className='w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center text-amber-700' title='正式设定库' aria-label={`查看正式设定库：${item.title}`}><BookOpen size={17} /></button>
                            {item.archives.some(archive => archive.strategy === 'summary') && <button onClick={() => { setActiveEntry(item); setView('archives'); }} className='w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center text-violet-600' title='查看本剧情事件盒' aria-label='查看本剧情事件盒'><Archive size={17} /></button>}
                            {hasVectorArchive && <button onClick={() => { setActiveEntry(item); setView('vectors'); }} className='w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center text-violet-600' title='查看本剧情向量记忆' aria-label='查看本剧情向量记忆'><Database size={17} /></button>}
                            <button onClick={() => setDeletingEntry(item)} className='w-10 h-10 shrink-0 rounded-full grid place-items-center text-rose-400 active:bg-rose-50' title='删除整个剧情' aria-label={`删除剧情 ${item.title}`}><Trash size={17} /></button>
                        </div>;
                    })}</div>}
                </section>

                <section className='pt-6 border-t border-slate-200'>
                    <div className='flex items-center justify-between'><div><div className='text-[9px] tracking-[.22em] uppercase font-bold text-violet-500'>Native presets</div><h2 className='mt-1 text-lg font-semibold'>糯米机预设制作器</h2></div><div className='flex gap-2'><button onClick={() => importInput.current?.click()} className='w-10 h-10 rounded-full bg-white border border-slate-200 grid place-items-center'><UploadSimple size={17} /></button><button onClick={() => { setEditingPreset(createBlankStoryPreset()); setView('preset'); }} className='w-10 h-10 rounded-full bg-white border border-slate-200 grid place-items-center'><Plus size={17} /></button></div></div>
                    <p className='mt-2 text-[10px] leading-5 text-slate-500'>仅支持导入与导出糯米机专属剧情预设文件，不支持其他应用的预设格式。</p>
                    <input ref={importInput} type='file' accept='.json,.png,application/json,image/png' className='hidden' onChange={async event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; if (file) await importPreset(file); }} />
                    <div className='mt-4 divide-y divide-slate-200'>{presets.map(preset => <div key={preset.id} className='flex items-center gap-2'><button onClick={() => { setEditingPreset(preset); setView('preset'); }} className='min-w-0 flex-1 py-3 flex items-center gap-3 text-left'><span className={`w-2 h-2 rounded-full ${preset.builtIn ? 'bg-amber-400' : 'bg-violet-500'}`} /><span className='min-w-0 flex-1 text-xs font-semibold truncate'>{preset.name}</span><span className='text-[9px] text-slate-400'>{preset.builtIn ? '内置只读' : `${preset.document.prompts.length} 条`}</span></button><button onClick={() => { void downloadStoryPreset(preset); }} className='w-9 h-9 shrink-0 rounded-full grid place-items-center text-slate-400' title={`导出 ${preset.name}`}><DownloadSimple size={15} /></button></div>)}</div>
                </section>
            </div>
        </main>
        {deletingEntry && <div className='fixed inset-0 z-[95] flex items-end justify-center overflow-y-auto overscroll-contain bg-slate-950/35' onClick={() => !deletingStory && setDeletingEntry(null)} role='presentation'>
            <div className='story-safe-sheet w-full sm:max-w-sm rounded-t-[28px] bg-stone-100 px-5 pt-5 shadow-2xl' onClick={event => event.stopPropagation()} role='dialog' aria-modal='true' aria-labelledby='delete-story-title'>
                <div className='flex items-start gap-4'><div className='min-w-0 flex-1'><div className='text-[9px] uppercase tracking-[.2em] font-bold text-rose-500'>删除确认</div><h2 id='delete-story-title' className='mt-1 text-lg font-semibold'>{deletingEntry.branch ? '删除这个分支及其后代？' : '删除这条主线及全部分支？'}</h2></div><button disabled={deletingStory} onClick={() => setDeletingEntry(null)} className='w-9 h-9 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center text-slate-400 disabled:opacity-30' aria-label='关闭删除确认'><X size={16} /></button></div>
                <p className='mt-4 text-[11px] leading-6 text-slate-600'>「{deletingEntry.title}」的删除范围包含 <strong>{deletionPlan.entries.length}</strong> 条剧情记录。系统会先删除最深层的后代，再删除父级。</p>
                {deletingEntry.branch
                    ? <p className='mt-2 text-[10px] leading-5 text-slate-500'>只删除这个分支树；所属主线、上级分支和同级/兄弟分支都会保留。</p>
                    : <p className='mt-2 text-[10px] leading-5 text-slate-500'>将删除这条主线下的全部分支和嵌套后代；其他主线及其分支不受影响。</p>}
                {deletionPlan.error && <p role='alert' className='mt-2 text-[10px] leading-5 text-rose-700'>无法安全确定删除顺序：{deletionPlan.error}。没有任何记录会被删除。</p>}
                {deletingEntry.writesToCharacterMemory && <p className='mt-2 text-[10px] leading-5 text-amber-700'>同步到角色聊天记录里的剧情陪伴记录也会删除；已经被记忆宫殿总结成长期记忆的内容不会受影响。</p>}
                {deletingEntry.archives.some(archive => storyArchiveRecipientIds(archive).length > 0) && <p className='mt-2 text-[10px] leading-5 text-amber-700'>已通过事件盒手动转入记忆宫殿或神经链接的记忆会保留，可到对应角色的记忆页面管理。</p>}
                <p className='mt-2 text-[10px] leading-5 text-slate-400'>其它主线、普通聊天与角色原有向量记忆不会受影响。删除后无法恢复。</p>
                <div className='mt-5 grid grid-cols-2 gap-3'><button disabled={deletingStory} onClick={() => setDeletingEntry(null)} className='h-12 rounded-2xl border border-slate-200 bg-white text-xs font-bold text-slate-600 disabled:opacity-30'>取消</button><button disabled={deletingStory || !!deletionPlan.error || deletionPlan.entries.length === 0} onClick={() => void confirmDeleteEntry()} className='h-12 rounded-2xl bg-rose-600 text-white text-xs font-bold disabled:opacity-40'>{deletingStory ? <SpinnerGap size={17} className='mx-auto animate-spin' /> : deletingEntry.branch ? '删除分支及后代' : '删除主线及分支树'}</button></div>
            </div>
        </div>}
    </div>;
};

const StoryTheater: React.FC<Props> = props => <StoryTheaterThemeProvider><StoryTheaterContent {...props} /></StoryTheaterThemeProvider>;

export default StoryTheater;
