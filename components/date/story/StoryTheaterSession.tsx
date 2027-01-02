import {meetingAppearance} from '../../../utils/meetingAppearance';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invalidateStoryTheaterSource, loadStoryActorContext, replaceStoryTheaterReply, retryPendingStoryTheaterArchiveChoices, STORY_REROLL_INSTRUCTION } from '../../../utils/storyTheaterReply';
import {
    buildDeleteActiveTailConfirmMessage,
    buildDeleteArchiveTailConfirmMessage,
    buildUnpackStoryArchiveConfirmMessage,
    collectStoryRelatedMessageIds,
    describeStoryMessageFloorActions,
    generateStoryArchiveSummary,
    isStoryMessageArchived,
    restoreTrailingOrphanStoryMessages,
    runStoryAutoArchive,
    truncateStoryTheaterFrom,
    unpackLatestStoryArchive,
} from '../../../utils/storyTheaterArchive';
import { trackEvent } from '../../../utils/analytics';
import { prepareStoryArchiveReview } from '../../../utils/storyArchiveReview';
import { currentStoryAnchor, storyTimelinePrompt, storyArchiveFloorTimes, storyArchiveTimeContext } from '../../../utils/storyChronology';
import { storySummaryBoxes } from '../../../utils/storySummaryBoxes';
import { MeetingGeneration } from '../../../utils/meetingGeneration';
import { throwIfAborted } from '../../../utils/abortSignal';
import { Archive, ArrowBendDownRight, ArrowClockwise, ArrowLeft, Broadcast, CaretDown, CaretLeft, CaretRight, ChatCircleDots, Clock, Compass, Database, DownloadSimple, Eye, EyeSlash, FilmSlate, GearSix, HeartStraight, Image as ImageIcon, Key, MagnifyingGlass, MapPin, PaperPlaneTilt, PencilSimple, SlidersHorizontal, SpinnerGap, Trash, X } from '@phosphor-icons/react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import ChatImage from '../../chat/ChatImage';
import AlbumPhotoPicker from '../../chat/AlbumPhotoPicker';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import type { CharacterProfile, Message, StoryBranchTriggerConfig, StoryBranchWorldConfig, StoryTheaterArchive, StoryTheaterEntry, StoryTheaterMask, StoryTheaterPreset } from '../../../types';
import type { BranchCarryoverItem, CarryoverKind, CarryoverTiming } from '../../../utils/storyTheaterCarryover';
import { DB } from '../../../utils/db';
import { processImageToBlob } from '../../../utils/file';
import { putImageBlobDeduped, resolveRefToDataUrl } from '../../../utils/blobRef';
import { persistStoryTheaterImageTurn } from '../../../utils/storyTheaterImagePersistence';
import { buildStoryChatSyncMetadata, emitStoryChatSyncEvent, isStoryChatSyncSupported, STORY_THEATER_SYNC_EVENT, type StoryChatSyncEventDetail } from '../../../utils/storyTheaterSync';
import { MemoryNodeDB } from '../../../utils/memoryPalace/db';
import { applyBranchStateUpdates, buildBranchWorldPrompt, buildBranchWorldReturnContext, extractBranchStateUpdates, extractStoryWorldControl, matchBranchWorldTrigger, BRANCH_WORLD_KIND_LABELS, resolveBranchParticipantMemoryMode } from '../../../utils/storyBranchWorld';
import { buildStoryTheaterAncestorCutoffs, buildStoryTheaterRecallScope, filterStoryMessagesForCharacter, restrictStoryRecallScopeForParticipant, resolveMemoryNodeStoryScopeForGrouping } from '../../../utils/memoryPalace/storyScope';
import { forkStoryBranch } from '../../../utils/storyTheaterBranches';
import CompassWizard from './CompassWizard';
import { ContextBuilder } from '../../../utils/context';
import { safeResponseJson, extractContent } from '../../../utils/safeApi';
import {
    appendStoryAffinityInputs,
    buildStoryTheaterUserInstructionEnvelope,
    appendStoryUserTurn,
    buildBareTheaterActorContext,
    buildStoryCharacterTagsContext,
    buildStoryAffinityAwarenessReminder,
    buildStoryBackstageAftermathReminder,
    buildStoryActorMemoryEnvelope,
    buildStorySharedMemoryEnvelope,
    buildStoryArchiveMemoryEnvelope,
    buildStoryMultiAffinityGuide,
    buildStoryHistory,
    buildStoryUserTurnContent,
    buildStoryIdentityGuard,
    buildStoryMiniTheaterReminder,
    buildTheaterPersona,
    compileStoryPreset,
    prepareStoryGenerationSettings,
    reconcileStoryAffinityScores,
    extractStoryTheaterPublicDraft,
    resolveStoryTheaterKnowledgeStamp,
    selectStoryTheaterWorldbooksForPrompt,
    selectSharedStoryTheaterWorldbooks,
    shouldIncludeStoryTheaterMaskMemory,
    shouldIncludeStoryTheaterArchiveSummaries,
    describeEmptyStoryCompletion,
    describeStoryApiError,
    estimateStoryTokens,
    buildStoryTheaterCharacterMemoryProjection,
    filterStoryTheaterMirrorsFromUnscopedRecentContext,
    formatActorRecentMessages,
    formatStoryTheaterExport,
    getActiveStoryMiniTheaterPrompt,
    getPendingStoryRetryInput,
    isStoryUserLastCompatibilityError,
    makeStoryTheaterFileName,
    createStoryTheaterMirrorMessage,
    parseStoryDisplayBlocks,
    REAL_COMPANION_MEMORY_GUARD,
    RELATIONSHIP_TEXTURE_GUIDE,
    resolveStoryTheaterMask,
    hasStoryTheaterParticipant,
    resolveStoryPresetDocument,
    selectStoryArchiveBatch,
    storyTheaterMemoryRecipientIds,
    selectStoryTheaterPublicMessages,
    selectStoryTheaterPromptHistory,
    projectStoryTheaterUserInstruction,
    shouldMirrorStoryTheaterMessage,
    storyTheaterThreadId,
    type StoryAffinityInput,
    type StoryApiMessage,
    type StoryGenerationSettings,
} from '../../../utils/storyTheater';
import type { StoryInstructionAudience, StoryInstructionTarget } from '../../../utils/storyTheaterInstructionAudience';
import {
    backfillStoryHolderMemoryProjectionsForEntry,
    hasRunnableMemoryPalaceLlm,
    storeStoryVectorArchive,
    resolveMemoryPalaceLlm,
    retrieveMemories,
} from '../../../utils/memoryPalace/pipeline';
import { processNewMessagesWithAutoArchive } from '../../../utils/memoryPalace/autoArchive';
import { buildStoryEpistemicRecallContextForCharacter } from '../../../utils/storyPersonGraph';
import { runRoundRobinPipeline } from '../../../utils/groupChat/roundRobinRunner';
import type { StoryEpistemicRecallContext } from '../../../utils/storyEpistemic';
import { incrementDigestRound, runCognitiveDigestion } from '../../../utils/memoryPalace';
import StoryQuickPresetPanel from './StoryQuickPresetPanel';
import { StoryAppearanceButton } from './StoryTheaterTheme';
import { shareOrDownloadFile } from '../../../utils/shareExport';
import {
    buildStoryContinueInstruction,
    MEETING_CONTINUE_DISPLAY_TEXT,
} from '../../../utils/meetingContinue';

interface Props {
    entry: StoryTheaterEntry;
    familyEntries?: StoryTheaterEntry[];
    preset: StoryTheaterPreset;
    masks: StoryTheaterMask[];
    onBack: () => void;
    onEdit: () => void;
    onOpenVectorMemory?: () => void;
    onOpenArchives?: () => void;
    onOpenTimeline?: (forkAfterMessageId?: number) => void;
    onOpenArchiveReview?: () => void;
    onOpenPlotSearch?: () => void;
    initialFocusFloorId?: number;
    archiveError: string;
    onArchiveError: (entry: StoryTheaterEntry, reason: string) => void;
    onArchiveSaved: (entry: StoryTheaterEntry) => void;
    onEntryChange: (entry: StoryTheaterEntry) => Promise<void> | void;
    worldTriggerConfig?: StoryBranchTriggerConfig;
    onEnterBranch?: (entry: StoryTheaterEntry) => Promise<void> | void;
    onReturnToMainline?: (entry: StoryTheaterEntry, summary: string, carryoverItems?: BranchCarryoverItem[]) => Promise<void> | void;
}

const STORY_PAGE_SIZE = 10;

const MULTI_ACTOR_PUBLIC_DRAFT_GUARD = [
    '### 多角色独立草稿 · 只输出可被其他在场者观察到的公开内容',
    '- 只写本角色在当前场景中实际说出口的话、可观察到的动作，以及明确发生在公共场景中的变化。',
    '- 不输出内心独白、私密记忆、秘密缘由、幕后层、心象、未说出口的推测或只属于本角色的私人世界书内容。',
    '- 私人记忆可以影响角色的选择，但除非角色在场景中明确说出或做出可观察行为，不得把记忆内容写进草稿。',
    '- 这份草稿将交给总编排者整理公开剧情；不得把任何未披露的信息写成其他角色已经知道的事实。',
].join('\\n');

const StoryPagination: React.FC<{ page: number; pageCount: number; onChange: (page: number) => void; className?: string }> = ({ page, pageCount, onChange, className = '' }) => (
    <nav className={`${className} py-2 border-y border-slate-200 flex items-center justify-between`}>
        <button disabled={page === 0} onClick={() => onChange(Math.max(0, page - 1))} className='w-9 h-9 rounded-full grid place-items-center disabled:opacity-20' aria-label='更早一页'><CaretLeft size={17} /></button>
        <div className='text-center'><div className='text-[10px] font-bold text-slate-600'>第 {page + 1} / {pageCount} 页</div><div className='mt-0.5 text-[9px] text-slate-400'>每页最多 {STORY_PAGE_SIZE} 条内容</div></div>
        <button disabled={page >= pageCount - 1} onClick={() => onChange(Math.min(pageCount - 1, page + 1))} className='w-9 h-9 rounded-full grid place-items-center disabled:opacity-20' aria-label='更新一页'><CaretRight size={17} /></button>
    </nav>
);

const normalizeAffinityInput = (value: any, actor?: CharacterProfile): StoryAffinityInput | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const delta = Math.max(-100, Math.min(100, Math.round(Number(value.delta) || 0)));
    const reason = String(value.reason || '').trim().slice(0, 200);
    const awareness = value.awareness === 'noticed' ? 'noticed' : 'unnoticed';
    return delta !== 0 || reason ? {
        characterId: String(value.characterId || actor?.id || ''),
        characterName: String(value.characterName || actor?.name || '当前角色'),
        delta,
        reason,
        awareness,
    } : undefined;
};

const affinityInputsFromMessage = (message: Message | undefined, actors: CharacterProfile[]): StoryAffinityInput[] => {
    const values = message?.metadata?.theaterAffinityInputs;
    if (Array.isArray(values)) return values
        .map(value => normalizeAffinityInput(value, actors.find(actor => actor.id === value?.characterId)))
        .filter((value): value is StoryAffinityInput => Boolean(value));
    const legacy = normalizeAffinityInput(message?.metadata?.theaterAffinityInput, actors[0]);
    return legacy ? [legacy] : [];
};

interface AffinityDraft { delta: number; reason: string; awareness: 'noticed' | 'unnoticed'; }
const EMPTY_AFFINITY_DRAFT: AffinityDraft = { delta: 0, reason: '', awareness: 'unnoticed' };

const mirrorArchived = isStoryMessageArchived;
const INTERACTIVE_PRESS_EXCLUDE = 'button, a, input, textarea, select, summary:not([data-story-archive-summary])';

interface DisplayLine { label?: string; value: string; }

const splitDisplayLines = (text: string): DisplayLine[] => text.split(/\n+/).map(row => row.trim()).filter(Boolean).map(row => {
    const match = row.match(/^([^：]{1,14})：(.*)$/);
    return match ? { label: match[1].trim(), value: match[2].trim() } : { value: row };
});

const LabeledRows: React.FC<{ lines: DisplayLine[] }> = ({ lines }) => <div className='divide-y divide-current/10'>
    {lines.map((line, index) => <div key={index} className='py-2.5 grid grid-cols-[76px_1fr] gap-3 items-start'>
        <span className='text-[9px] tracking-wide font-bold text-slate-400'>{line.label || '记录'}</span>
        <span className='text-[12px] leading-6 whitespace-pre-wrap text-slate-700'>{line.value || '—'}</span>
    </div>)}
</div>;

const AFFINITY_DIMENSIONS = ['信任', '安全感', '占有拉力', '情绪压强', '修复意愿'] as const;

const affinityNumber = (lines: DisplayLine[], labels: string[]): number | undefined => {
    const raw = lines.find(line => line.label && labels.includes(line.label))?.value;
    const value = Number(String(raw || '').match(/-?\d+/)?.[0]);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : undefined;
};

const StoryAffinityGroup: React.FC<{ group: DisplayGroup }> = ({ group }) => {
    const cToU = affinityNumber(group.lines, ['角色对你的温度', '关系温度']);
    const uToC = affinityNumber(group.lines, ['你对角色的温度', '你的关系温度']);
    const dimensions = AFFINITY_DIMENSIONS.map(label => ({ label, value: affinityNumber(group.lines, [label]) })).filter(item => item.value !== undefined);
    const compactLabels = new Set<string>(['角色对你的温度', '关系温度', '你对角色的温度', '你的关系温度', ...AFFINITY_DIMENSIONS]);
    const notes = group.lines.filter(line => !compactLabels.has(line.label || ''));
    return <section className='py-4 first:pt-0'>
        <div className='text-[11px] font-bold text-rose-700'>{group.title || '主要角色'}</div>
        {(cToU !== undefined || uToC !== undefined) && <div className='mt-2 grid grid-cols-2 gap-2'>
            <div className='rounded-xl bg-rose-50 px-3 py-2'><div className='text-[8px] font-bold text-rose-400'>{group.title || '角色'} → 你</div><div className='mt-0.5 text-lg font-serif font-semibold text-rose-700'>{cToU ?? '—'}<span className='ml-1 text-[8px] font-sans text-rose-300'>/ 100</span></div></div>
            <div className='rounded-xl bg-violet-50 px-3 py-2'><div className='text-[8px] font-bold text-violet-400'>你 → {group.title || '角色'}</div><div className='mt-0.5 text-lg font-serif font-semibold text-violet-700'>{uToC ?? '—'}<span className='ml-1 text-[8px] font-sans text-violet-300'>/ 100</span></div></div>
        </div>}
        {dimensions.length > 0 && <div className='mt-3 grid gap-2'>{dimensions.map(item => <div key={item.label} className='grid grid-cols-[56px_1fr_24px] items-center gap-2'><span className='text-[8px] font-bold text-slate-400'>{item.label}</span><span className='h-1.5 rounded-full bg-slate-200 overflow-hidden'><i className='block h-full rounded-full bg-gradient-to-r from-violet-300 to-rose-400' style={{ width: `${item.value}%` }} /></span><span className='text-[8px] text-right tabular-nums text-slate-400'>{item.value}</span></div>)}</div>}
        {notes.length > 0 && <div className='mt-3'><LabeledRows lines={notes} /></div>}
    </section>;
};

interface DisplayGroup { title: string; lines: DisplayLine[]; }

const groupDisplayLines = (lines: DisplayLine[], anchorLabel: string, ignoredLabels: string[] = [], ignoredValues: string[] = []): DisplayGroup[] => {
    const ignoredLabelSet = new Set(ignoredLabels);
    const ignoredValueSet = new Set(ignoredValues);
    const groups: DisplayGroup[] = [];
    let current: DisplayGroup | null = null;
    for (const line of lines) {
        if (line.label === anchorLabel) {
            if (current && (current.title || current.lines.length > 0)) groups.push(current);
            current = { title: line.value, lines: [] };
            continue;
        }
        if (ignoredLabelSet.has(line.label || '') || ignoredValueSet.has(line.value)) continue;
        if (!current) current = { title: '', lines: [] };
        current.lines.push(line);
    }
    if (current && (current.title || current.lines.length > 0)) groups.push(current);
    return groups;
};

const mergeDisplayGroupsByTitle = (groups: DisplayGroup[]): DisplayGroup[] => groups.reduce<DisplayGroup[]>((result, group) => {
    const existing = group.title && result.find(item => item.title === group.title);
    if (existing) existing.lines.push(...group.lines);
    else result.push({ title: group.title, lines: [...group.lines] });
    return result;
}, []);

const StorySceneRelationships: React.FC<{ inputs: StoryAffinityInput[] }> = ({ inputs }) => <div className='mt-4 pt-4 border-t border-violet-100'>
    <div className='flex items-center gap-2 text-[9px] font-bold text-slate-400'><HeartStraight size={13} weight='fill' className='text-rose-400' />本轮 U→C 关系变化</div>
    <div className='mt-2 divide-y divide-rose-100'>{inputs.map((input, index) => {
        const characterName = input.characterName || '当前角色';
        const movement = input.delta > 0 ? '更靠近了一点' : input.delta < 0 ? '退远了一点' : '有了新的变化';
        const noticed = input.awareness === 'noticed';
        return <div key={input.characterId || `${characterName}-${index}`} className='py-2.5 flex items-start gap-3'><div className='min-w-0 flex-1'><div className='text-[10px] font-bold text-slate-600'>你 → {characterName}</div><p className='mt-1 text-[11px] leading-5 text-slate-600'>你{movement}{input.reason ? `：${input.reason}` : '。'}</p></div><div className={`shrink-0 mt-0.5 inline-flex items-center gap-1 text-[8px] font-bold ${noticed ? 'text-violet-600' : 'text-slate-400'}`}>{noticed ? <Eye size={11} weight='fill' /> : <EyeSlash size={11} />}{characterName}【{noticed ? '已察觉！' : '未察觉'}】</div></div>;
    })}</div>
</div>;

export const StoryOutput: React.FC<{ content: string; onChoose?: (text: string) => void; affinityInputs: StoryAffinityInput[] }> = ({ content, onChoose, affinityInputs }) => {
    const {theme} = useOS();
    const reading = meetingAppearance(theme.storyAppearance).id !== 'none';
    const blocks = parseStoryDisplayBlocks(content);
    const relationshipSceneIndex = blocks.findIndex(block => block.kind === 'scene');
    const hasScene = relationshipSceneIndex >= 0;
    const relationship = affinityInputs.length > 0 ? <StorySceneRelationships inputs={affinityInputs} /> : null;
    const backstageIndex = blocks.findIndex(block => block.kind === 'backstage');
    const debtIndex = blocks.findIndex(block => block.kind === 'debts');
    const aftermathIndex = backstageIndex < 0 ? debtIndex : debtIndex < 0 ? backstageIndex : Math.min(backstageIndex, debtIndex);
    const backstageLines = backstageIndex >= 0 ? splitDisplayLines(blocks[backstageIndex].text) : [];
    const debtLines = debtIndex >= 0 ? splitDisplayLines(blocks[debtIndex].text) : [];
    const backstageGroups = mergeDisplayGroupsByTitle(groupDisplayLines(backstageLines, '主体', [], ['幕后暗格']));
    const debtGroups = groupDisplayLines(debtLines, '起因', ['镜头债'], ['镜头债', '镜头债 · 后果尚未到账']);
    const hasTrueMonologue = backstageLines.some(line => line.label === '心声' || line.label === '真正的独白');
    const rendered = <div className='space-y-6'>
        {!hasScene && relationship}
        {blocks.map((block, index) => {
            const lines = splitDisplayLines(block.text);
            if (block.kind === 'story' && reading) return null;
            if (block.kind === 'story') return <p key={index} className='font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-wrap'>{block.text}</p>;
            if (block.kind === 'scene') return <section key={index} className='py-4 border-y border-slate-300'>
                <div className='flex items-center gap-2 text-[9px] tracking-[.22em] uppercase font-bold text-violet-600'><FilmSlate size={14} weight='fill' />{block.title}</div>
                <div className='mt-3 grid grid-cols-2 gap-x-5 gap-y-3'>{lines.map((line, lineIndex) => <div key={lineIndex} className={line.label === '场面' ? 'col-span-2' : ''}><div className='flex items-center gap-1 text-[9px] font-bold text-slate-400'>{line.label === '时间' ? <Clock size={11} /> : line.label === '地点' ? <MapPin size={11} /> : null}{line.label || '场景'}</div><div className='mt-1 text-[12px] leading-5 text-slate-700'>{line.value}</div></div>)}</div>
                {index === relationshipSceneIndex && relationship}
            </section>;
            if (block.kind === 'backstage' || block.kind === 'debts') {
                if (index !== aftermathIndex) return null;
                const countText = [backstageGroups.length > 0 ? `${backstageGroups.length} 位人物` : '', debtGroups.length > 0 ? `${debtGroups.length} 笔余波` : ''].filter(Boolean).join(' · ');
                return <details key={index} className='group border-y border-violet-200'>
                    <summary className='list-none cursor-pointer py-3.5 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-violet-100 grid place-items-center text-violet-600'><Key size={15} weight='fill' /></span><span className='min-w-0 flex-1'><strong className='block text-xs text-slate-700'>幕后与余波</strong><span className={`block mt-0.5 text-[9px] ${hasTrueMonologue ? 'text-violet-600 font-bold' : 'text-slate-400'}`}>{countText || '本轮没有额外记录'}{hasTrueMonologue ? ' · 真话掉落' : ''}</span></span><CaretDown size={13} className='text-violet-500 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-4 pl-11'>
                        {backstageGroups.length > 0 && <section><div className='pb-2 text-[9px] tracking-[.16em] font-bold text-violet-500'>幕后暗格</div><div className='divide-y divide-violet-100'>{backstageGroups.map((group, groupIndex) => <div key={`${group.title}-${groupIndex}`} className='py-3 first:pt-1'><div className='text-[10px] font-bold text-slate-700'>{group.title || `人物 ${groupIndex + 1}`}</div><LabeledRows lines={group.lines} /></div>)}</div></section>}
                        {debtGroups.length > 0 && <section className={backstageGroups.length > 0 ? 'mt-3 pt-4 border-t border-amber-200' : ''}><div className='pb-2 text-[9px] tracking-[.16em] font-bold text-amber-600'>尚未到账</div><div className='divide-y divide-amber-100'>{debtGroups.map((group, groupIndex) => <div key={`${group.title}-${groupIndex}`} className='py-3 first:pt-1'><div className='flex items-start gap-2'><span className='mt-0.5 w-4 h-4 shrink-0 rounded-full bg-amber-100 text-amber-700 grid place-items-center text-[8px] font-bold'>{groupIndex + 1}</span><p className='text-[11px] leading-5 font-semibold text-slate-700'>{group.title || '未命名余波'}</p></div><div className='ml-6'><LabeledRows lines={group.lines} /></div></div>)}</div></section>}
                    </div>
                </details>;
            }
            if (block.kind === 'worldline') return <section key={index} className='py-4 border-y border-violet-200'>
                <div className='flex items-center gap-2 text-[10px] font-bold text-violet-700'><Broadcast size={15} weight='fill' />世界线仍在镜头外前进</div>
                <div className='mt-4 ml-1 border-l border-violet-300'>{lines.map((line, lineIndex) => <div key={lineIndex} className='relative pl-5 pb-4 last:pb-0'><span className='absolute -left-1 top-1.5 w-2 h-2 rounded-full bg-violet-500 ring-4 ring-stone-100' /><div className='text-[9px] font-bold text-violet-500'>{line.label || `节点 ${lineIndex + 1}`}</div><div className='mt-1 text-[12px] leading-6 text-slate-700'>{line.value}</div></div>)}</div>
            </section>;
            if (block.kind === 'theater') {
                const theater = block.theater;
                return <details key={index} className='group border-y border-violet-200'>
                    <summary className='list-none cursor-pointer py-4 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-violet-100 text-violet-600 grid place-items-center'><ChatCircleDots size={16} weight='fill' /></span><span className='min-w-0 flex-1'><span className='block text-[9px] tracking-[.16em] font-bold text-violet-500'>幕间频道</span><strong className='block mt-0.5 truncate text-sm font-semibold text-slate-700'>{theater?.title || block.title || '小剧场'}</strong></span><span className='shrink-0 text-[9px] text-slate-400'>{theater?.messages.length || 0} 条</span><CaretDown size={13} className='text-violet-500 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-5'>{theater?.system && <div className='ml-11 pl-3 border-l-2 border-violet-200 text-[10px] leading-5 text-slate-500'>{theater.system}</div>}
                    <div className='mt-4 space-y-3'>{(theater?.messages || []).map((message, messageIndex) => <div key={messageIndex} className={`flex ${message.side === 'right' ? 'justify-end' : 'justify-start'}`}><div className='max-w-[86%]'><div className={`mb-1 text-[8px] font-bold text-slate-400 ${message.side === 'right' ? 'text-right' : ''}`}>{message.name}</div><div className={`px-3 py-2 rounded-2xl text-[11px] leading-5 ${message.side === 'right' ? 'bg-violet-100 text-violet-900 rounded-br-sm' : 'bg-white border border-slate-200 text-slate-700 rounded-bl-sm'}`}>{message.text}</div></div></div>)}</div></div>
                </details>;
            }
            if (block.kind === 'choices') {
                const replies = lines.filter(line => line.label === '推进' && line.value).map(line => line.value);
                const options = replies.length > 0 ? replies : lines.filter(line => line.value).map(line => line.value);
                return <section key={index} className='py-4 border-y border-slate-300'><div className='flex items-center gap-2 text-[10px] font-bold text-slate-600'><ArrowBendDownRight size={15} />下一步可以这样写</div><div className='mt-3 divide-y divide-slate-200'>{options.map((option, optionIndex) => <button key={optionIndex} onClick={() => onChoose?.(option)} className='w-full py-3 flex items-start gap-3 text-left'><span className='w-5 h-5 shrink-0 rounded-full bg-violet-100 text-violet-700 grid place-items-center text-[9px] font-bold'>{optionIndex + 1}</span><span className='text-[12px] leading-5 text-slate-700'>{option}</span></button>)}</div></section>;
            }
            if (block.kind === 'affinity') {
                const personGroups = groupDisplayLines(lines, '人物', ['角色 ID']);
                const groups = personGroups.length > 0 ? personGroups : [{ title: '主要角色', lines: lines.filter(line => line.label !== '角色 ID') }];
                const preview = groups.slice(0, 3).map(group => {
                    const cToU = affinityNumber(group.lines, ['角色对你的温度', '关系温度']);
                    const uToC = affinityNumber(group.lines, ['你对角色的温度', '你的关系温度']);
                    return `${group.title}${cToU !== undefined ? `→你 ${cToU}` : ''}${uToC !== undefined ? ` · 你→${group.title} ${uToC}` : ''}`;
                }).join(' · ');
                return <details key={index} className='group border-y border-rose-200'>
                    <summary className='list-none cursor-pointer py-3.5 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-rose-50 text-rose-500 grid place-items-center'><HeartStraight size={15} weight='fill' /></span><span className='min-w-0 flex-1'><strong className='block text-xs text-rose-700'>双向关系 · {groups.length} 位角色</strong><span className='block mt-0.5 truncate text-[9px] text-slate-400'>{preview || '展开查看逐角色温度与关系维度'}</span></span><CaretDown size={13} className='text-rose-400 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-3 pl-11 divide-y divide-rose-100'>{groups.map((group, groupIndex) => <StoryAffinityGroup key={`${group.title}-${groupIndex}`} group={group} />)}</div>
                </details>;
            }
            return <section key={index} className='pl-4 border-l-2 border-slate-300'><div className='text-[10px] font-bold text-slate-500'>{block.title || '附加信息'}</div><div className='mt-2'><LabeledRows lines={lines} /></div></section>;
        })}
    </div>;
    return reading ? <div><div className='meeting-prose'>{blocks.filter(block=>block.kind==='story').map((block,index)=><p key={index}>{block.text}</p>)}</div>{(blocks.some(block=>block.kind!=='story')||relationship)&&<details className='mt-5 text-slate-500'><summary className='cursor-pointer text-xs py-2'>场景与补充</summary>{rendered}</details>}</div> : rendered;
};

const StoryTheaterSession: React.FC<Props> = ({ entry, familyEntries = [], preset, masks, onBack, onEdit, onOpenVectorMemory, onOpenArchives, onOpenTimeline, onOpenArchiveReview, onOpenPlotSearch, initialFocusFloorId, archiveError, onArchiveError, onArchiveSaved, onEntryChange, worldTriggerConfig, onEnterBranch, onReturnToMainline }) => {
    const { characters, userProfile, apiConfig, memoryPalaceConfig, remoteVectorConfig, updateCharacter, addToast } = useOS();
    const threadId = storyTheaterThreadId(entry.id);
    const actors = useMemo(() => characters.filter(char => entry.characterIds.includes(char.id)), [characters, entry.characterIds]);
    const storyPersonScope = useMemo(() => ({
        storyId: entry.branch?.rootId || entry.id,
        generationId: entry.memoryIdentity?.generationId || '',
        branchId: entry.id,
    }), [entry.id, entry.branch?.rootId, entry.memoryIdentity?.generationId]);
    const personRootEntry = useMemo(() => {
        const rootId = entry.branch?.rootId || entry.id;
        return familyEntries.find(item => item.id === rootId) || entry;
    }, [entry, familyEntries]);
    const resolveHolderPersonIds = useCallback((scope: { storyId: string; generationId?: string; branchId: string }) => {
        const scopeEntry = familyEntries.find(item => item.id === scope.branchId)
            || (scope.branchId === entry.id ? entry : undefined);
        const graph = personRootEntry.personGraph || scopeEntry?.personGraph;
        const scopeEntryMatchesIdentity = Boolean(scopeEntry
            && scopeEntry.memoryIdentity?.storyId === scope.storyId
            && scopeEntry.memoryIdentity?.generationId === scope.generationId);
        const forkSnapshotGraph = scopeEntryMatchesIdentity ? scopeEntry?.branch?.personGraphSnapshot : undefined;
        const recallScope = scopeEntryMatchesIdentity && scopeEntry
            ? buildStoryTheaterRecallScope(scopeEntry, familyEntries) : undefined;
        const ancestorCutoffs = scopeEntryMatchesIdentity && scopeEntry
            ? buildStoryTheaterAncestorCutoffs(scopeEntry, familyEntries) : {};
        if (!graph) return {};
        const resolved: Record<string, string> = {};
        for (const character of characters) {
            const personId = buildStoryEpistemicRecallContextForCharacter(
                graph,
                character.id,
                scope,
                recallScope?.allowedBranchIds || [],
                recallScope?.ancestorOriginKeys || [],
                recallScope?.storyId || scope.storyId,
                forkSnapshotGraph,
                ancestorCutoffs,
                recallScope?.sharedBranchIds || [],
                recallScope?.sharedBranchAncestorCutoffs || {},
            ).requester.personId;
            if (personId) resolved[character.id] = personId;
        }
        return resolved;
    }, [characters, entry, familyEntries, personRootEntry]);
    const sharedSceneEpistemicAccess = useMemo<StoryEpistemicRecallContext>(() => ({
        requester: {
            perspective: 'shared_scene',
            scope: storyPersonScope,
            ancestorCutoffs: buildStoryTheaterAncestorCutoffs(entry, familyEntries),
            sharedBranchIds: buildStoryTheaterRecallScope(entry, familyEntries)?.sharedBranchIds || [],
            sharedBranchAncestorCutoffs: buildStoryTheaterRecallScope(entry, familyEntries)?.sharedBranchAncestorCutoffs || {},
        },
    }), [entry, familyEntries, storyPersonScope]);
    const loadStoryTheaterCharacterMemoryProjection = useCallback(async (character: CharacterProfile) => {
        const linkedNodeIds = [...new Set((character.memories || [])
            .map(memory => memory.palaceMemoryId)
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0))];
        const storyMemoryNodeIds = new Set<string>();
        for (const id of linkedNodeIds) {
            // Missing or unreadable linked nodes are not safe to reclassify as
            // ordinary memory; keep their daily snapshots out of this prompt.
            const node = await MemoryNodeDB.getById(id).catch(() => undefined);
            if (!node || resolveMemoryNodeStoryScopeForGrouping(node).status !== 'unclassified') {
                storyMemoryNodeIds.add(id);
            }
        }
        return buildStoryTheaterCharacterMemoryProjection(character, storyMemoryNodeIds);
    }, []);
    const memoryActors = useMemo(() => {
        const recipientIds = new Set(storyTheaterMemoryRecipientIds(entry));
        return characters.filter(char => recipientIds.has(char.id));
    }, [characters, entry]);
    const mask = useMemo(() => resolveStoryTheaterMask(entry.mask, userProfile, characters, masks), [characters, entry.mask, masks, userProfile]);
    const worldbookOwners = useMemo(() => {
        const owners = new Map(actors.map(actor => [actor.id, actor]));
        const maskCharacter = mask.characterId ? characters.find(character => character.id === mask.characterId) : undefined;
        if (maskCharacter) owners.set(maskCharacter.id, maskCharacter);
        return [...owners.values()];
    }, [actors, characters, mask.characterId]);
    const theaterCharMeta = useMemo(() => {
        if (actors.length === 1) return { charId: actors[0].id, charName: actors[0].name };
        if (actors.length > 1) return { charId: actors[0].id, charName: actors.map(actor => actor.name).join('、') };
        const maskChar = mask.characterId ? characters.find(char => char.id === mask.characterId) : undefined;
        return { charId: maskChar?.id, charName: maskChar?.name };
    }, [actors, characters, mask.characterId]);
    const youLabel = mask.selection.type === 'user' ? '你' : `你（${mask.name}）`;
    const promptIdentityName = mask.name.trim() && mask.name.trim() !== '你' ? mask.name.trim() : '当前用户侧角色';
    const statusParticipants = useMemo(() => [{ id: 'user', name: promptIdentityName }, ...actors.map(actor => ({ id: actor.id, name: actor.name }))], [actors, promptIdentityName]);
    const effectivePreset = useMemo<StoryTheaterPreset>(() => ({
        ...preset,
        document: resolveStoryPresetDocument(preset, entry.presetOverride),
    }), [entry.presetOverride, preset]);
    const activeMiniTheater = useMemo(() => getActiveStoryMiniTheaterPrompt(effectivePreset.document), [effectivePreset.document]);
    const affinityEnabled = useMemo(() => effectivePreset.document.prompts.some(prompt => prompt.id === 'nmj-v65-affinity-control' && prompt.enabled), [effectivePreset.document]);
    const selectedBooks = useMemo(
        () => selectSharedStoryTheaterWorldbooks(actors.length ? actors : worldbookOwners, entry.selectedWorldbookIds),
        [actors, entry.selectedWorldbookIds, worldbookOwners],
    );
    const canStart = hasStoryTheaterParticipant(entry, characters);
    const [messages, setMessages] = useState<Message[]>([]);
    const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'failed'>('loading');
    const [input, setInput] = useState('');
    const [selectedImages, setSelectedImages] = useState<Array<{ file: File; original: boolean }>>([]);
    const storyImageInputRef = useRef<HTMLInputElement>(null);
    const [compassTrigger, setCompassTrigger] = useState<{ phrase: string; kind: import('../../../types').StoryBranchWorldKind; text: string } | null>(null);
    const [ignoredCompassTriggerText, setIgnoredCompassTriggerText] = useState('');
    const [creatingBranchWorld, setCreatingBranchWorld] = useState(false);
    const [showReturnReview, setShowReturnReview] = useState(false);
    const [returnSummaryDraft, setReturnSummaryDraft] = useState('');
    const [structuredCarryoverEnabled, setStructuredCarryoverEnabled] = useState(false);
    const [carryoverKind, setCarryoverKind] = useState<CarryoverKind>('experience');
    const [carryoverHolderId, setCarryoverHolderId] = useState(entry.characterIds[0] || '');
    const [carryoverTiming, setCarryoverTiming] = useState<CarryoverTiming>('on_return');
    const [carryoverMessageIds, setCarryoverMessageIds] = useState<number[]>([]);
    const carryoverSourceMessages = useMemo(
        () => messages.filter(message => message.metadata?.source === 'story_theater' && !message.groupId && message.content.trim()).slice(-12),
        [messages],
    );
    const [returningToMainline, setReturningToMainline] = useState(false);
    const [sending, setSending] = useState(false);
    const [canStop, setCanStop] = useState(false);
    const generationRef = useRef<MeetingGeneration | null>(null);
    React.useLayoutEffect(() => () => { generationRef.current?.stop('退出'); }, [entry.id]);
    const [memoryStatus, setMemoryStatus] = useState('');
    const [contextTokens, setContextTokens] = useState(0);
    const [contextTokensExact, setContextTokensExact] = useState(false);
    const [showInstructionAudience, setShowInstructionAudience] = useState(false);
    const [instructionAudience, setInstructionAudience] = useState<StoryInstructionAudience>('all_participants');
    const [instructionRecipients, setInstructionRecipients] = useState<string[]>([]);
    const instructionAudienceMetadata = useMemo(() => ({
        theaterInstructionAudience: instructionAudience,
        theaterInstructionPolicyVersion: 1,
        ...(instructionAudience === 'selected_participants'
            ? { theaterInstructionRecipientCharacterIds: instructionRecipients.filter(id => actors.some(actor => actor.id === id)) }
            : {}),
    }), [instructionAudience, instructionRecipients, actors]);
    const [showKnowledgeScope, setShowKnowledgeScope] = useState(false);
    const [knowledgeAudience, setKnowledgeAudience] = useState<'unknown' | 'public_story' | 'recipients'>('unknown');
    const [knowledgeAcquisition, setKnowledgeAcquisition] = useState<'participant' | 'seen' | 'heard' | 'overheard' | 'reported' | 'inferred'>('participant');
    const [knowledgeRecipients, setKnowledgeRecipients] = useState<string[]>([]);
    const [knowledgeTellerId, setKnowledgeTellerId] = useState('');
    const knowledgeScopeMetadata = useMemo(() => {
        if (knowledgeAudience === 'public_story') return {
            theaterKnowledgeAudience: 'public_story',
            theaterKnowledgeAcquisition: knowledgeAcquisition,
            ...(knowledgeAcquisition === 'reported' && memoryActors.some(actor => actor.id === knowledgeTellerId) ? { theaterKnowledgeTellerCharacterId: knowledgeTellerId } : {}),
        };
        if (knowledgeAudience === 'recipients') return {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: knowledgeAcquisition,
            theaterKnowledgeRecipientCharacterIds: knowledgeRecipients.filter(id => memoryActors.some(actor => actor.id === id)),
            ...(knowledgeAcquisition === 'reported' && memoryActors.some(actor => actor.id === knowledgeTellerId) ? { theaterKnowledgeTellerCharacterId: knowledgeTellerId } : {}),
        };
        return { theaterKnowledgeAudience: 'unknown' };
    }, [knowledgeAudience, knowledgeAcquisition, knowledgeRecipients, knowledgeTellerId, memoryActors]);
    const missingKnowledgeScopeWarningShown = useRef(false);
    const [showAffinityInput, setShowAffinityInput] = useState(false);
    const [affinityDrafts, setAffinityDrafts] = useState<Record<string, AffinityDraft>>({});
    const [selectedAffinityActorId, setSelectedAffinityActorId] = useState('');
    const [messagePage, setMessagePage] = useState(0);
    const [expandedArchivedIds, setExpandedArchivedIds] = useState<Set<number>>(() => new Set());
    const [exporting, setExporting] = useState(false);
    const [showQuickPreset, setShowQuickPreset] = useState(false);
    const [rerollingId, setRerollingId] = useState<number | null>(null);
    const [messageMenu, setMessageMenu] = useState<Message | null>(null);
    const [syncingStoryMessageId, setSyncingStoryMessageId] = useState<number | null>(null);
    const [editingMessage, setEditingMessage] = useState<Message | null>(null);
    const [deletingMessage, setDeletingMessage] = useState<Message | null>(null);
    const [editDraft, setEditDraft] = useState('');
    const [mutatingMessage, setMutatingMessage] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    // React state does not update synchronously. A rapid double tap can enter send()
    // twice before `sending` re-renders the disabled button, creating two billable
    // completions. Keep the state for UI only and use this ref as the real mutex.
    const sendLock = useRef(false);
    const archiveLock = useRef(false);
    const failedArchiveThisTurn = useRef(false);
    const [newReviewId, setNewReviewId] = useState('');
    const memoryPipelineLock = useRef(false);

    const holderProjectionBackfillStatusRef = useRef('');
    const bottomRef = useRef<HTMLDivElement>(null);
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
    const suppressNextSummaryClickRef = useRef(false);
    const sessionBusy = historyState !== 'ready' || sending || Boolean(memoryStatus) || mutatingMessage;
    useEffect(() => {
        if (newReviewId && !sessionBusy && entry.pendingArchiveReview?.id === newReviewId) {
            setNewReviewId('');
            onOpenArchiveReview?.();
        }
    }, [newReviewId, sessionBusy, entry.pendingArchiveReview?.id, onOpenArchiveReview]);

    const loadMessages = useCallback(async () => {
        try {
            const rows = await DB.getMessagesByCharId(threadId, true);
            setMessages(rows.filter(message => message.metadata?.source === 'story_theater').sort((a, b) => a.id - b.id));
            setHistoryState('ready');
        } catch (error) {
            setHistoryState('failed');
            throw error;
        }
    }, [threadId]);

    useEffect(() => {
        const handleStoryChatSync = (event: Event) => {
            const detail = (event as CustomEvent<StoryChatSyncEventDetail>).detail;
            if (detail?.direction !== 'chat_to_story' || detail.theaterId !== entry.id) return;
            void loadMessages().catch(error => console.warn('[StoryTheater] 同步后刷新楼层失败', error));
        };
        window.addEventListener(STORY_THEATER_SYNC_EVENT, handleStoryChatSync);
        return () => window.removeEventListener(STORY_THEATER_SYNC_EVENT, handleStoryChatSync);
    }, [entry.id, loadMessages]);

    const syncStoryFloorToPhone = useCallback(async (message: Message, targetCharId: string) => {
        if (entry.writesToCharacterMemory) {
            addToast('这条剧情已经自动写入角色聊天记忆，无需重复同步。', 'info');
            return;
        }
        if (!isStoryChatSyncSupported(message) || (message.role !== 'user' && message.role !== 'assistant')
            || (message.type !== 'text' && !(message.role === 'user' && message.type === 'image'))) {
            addToast('这类楼层暂不支持同步；目前支持文字和用户发送的图片。', 'info');
            return;
        }
        const targetCharacter = characters.find(character => character.id === targetCharId);
        if (!targetCharacter) {
            addToast('找不到要同步到的角色，请刷新剧情后重试。', 'info');
            return;
        }
        if (syncingStoryMessageId !== null) return;
        const syncMetadata = buildStoryChatSyncMetadata({
            direction: 'story_to_chat',
            sourceThreadId: threadId,
            sourceMessageId: message.id,
            targetThreadId: targetCharId,
            theaterId: entry.id,
            sourceTimestamp: message.timestamp,
        });
        setSyncingStoryMessageId(message.id);
        try {
            await DB.saveMessageOnce(syncMetadata.deliveryId, {
                charId: targetCharId,
                role: message.role,
                type: message.type,
                content: message.content,
                timestamp: message.timestamp,
                metadata: syncMetadata,
            });
            emitStoryChatSyncEvent({
                direction: 'story_to_chat',
                sourceThreadId: threadId,
                sourceMessageId: message.id,
                targetThreadId: targetCharId,
                targetCharId,
                theaterId: entry.id,
            });
            setMessageMenu(null);
            addToast('已同步到「' + targetCharacter.name + '」的手机聊天；不会自动触发角色回复。', 'success');
        } catch (error: any) {
            addToast('同步到手机聊天失败：' + (error?.message || error), 'error');
        } finally {
            setSyncingStoryMessageId(null);
        }
    }, [addToast, characters, entry.id, entry.writesToCharacterMemory, syncingStoryMessageId, threadId]);

    const reloadHistory = useCallback(() => {
        setHistoryState('loading');
        void loadMessages().catch(error => console.warn('[StoryTheater] 楼层读取失败', error));
    }, [loadMessages]);
    useEffect(reloadHistory, [reloadHistory]);

    // Backfill already-committed independent Story floors into per-holder streams.
    // The helper ignores unarchived/pending-review rows and checkpoints each holder
    // on the central message, so reopening the same story is idempotent.
    useEffect(() => {
        if (historyState !== 'ready'
            || entry.writesToCharacterMemory
            || entry.archiveStrategy !== 'vector') return;
        const embedding = memoryPalaceConfig?.embedding;
        const light = resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig);
        if (!embedding?.baseUrl?.trim() || !embedding.apiKey?.trim() || !embedding.model?.trim()
            || !hasRunnableMemoryPalaceLlm(light)) return;
        let cancelled = false;
        void backfillStoryHolderMemoryProjectionsForEntry(
            entry, embedding, light, mask.name,
            stage => {
                if (cancelled) return;
                holderProjectionBackfillStatusRef.current = stage;
                setMemoryStatus(stage);
            },
            resolveHolderPersonIds,
        ).catch(error => {
            if (!cancelled) {
                console.warn('[StoryTheater] holder-aware memory backfill failed', error);
                addToast(`人物知情记忆补齐失败：${error?.message || error}`, 'error');
            }
        }).finally(() => {
            if (cancelled) return;
            const ownedStatus = holderProjectionBackfillStatusRef.current;
            holderProjectionBackfillStatusRef.current = '';
            if (ownedStatus) setMemoryStatus(current => current === ownedStatus ? '' : current);
        });
        return () => { cancelled = true; };
    }, [
        addToast, apiConfig, entry, familyEntries, historyState, resolveHolderPersonIds,
        mask.name, memoryPalaceConfig?.embedding, memoryPalaceConfig?.lightLLM,
    ]);
    useEffect(() => {
        void retryPendingStoryTheaterArchiveChoices(entry.id).then(result => {
            if (result.remaining > 0) {
                console.warn('[StoryTheater] Daily Archive cleanup remains pending', { entryId: entry.id, ...result });
            }
        }).catch(error => {
            console.warn('[StoryTheater] failed to retry pending Daily Archive cleanup', { entryId: entry.id, error });
        });
    }, [entry.id]);
    useEffect(() => {
        setContextTokens(0);
        setContextTokensExact(false);
        setShowAffinityInput(false);
        setAffinityDrafts({});
        setSelectedAffinityActorId('');
        setExpandedArchivedIds(new Set());
        setMessageMenu(null);
        setEditingMessage(null);
        setDeletingMessage(null);
    }, [entry.id]);
    const patchAffinityDraft = useCallback((characterId: string, patch: Partial<AffinityDraft>) => {
        setAffinityDrafts(current => ({
            ...current,
            [characterId]: { ...(current[characterId] || EMPTY_AFFINITY_DRAFT), ...patch },
        }));
    }, []);
    const cancelLongPress = useCallback(() => {
        if (longPressTimer.current) clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
        longPressOrigin.current = null;
    }, []);
    const finishPointerGesture = useCallback(() => {
        cancelLongPress();
        if (suppressNextSummaryClickRef.current) {
            setTimeout(() => { suppressNextSummaryClickRef.current = false; }, 0);
        }
    }, [cancelLongPress]);
    useEffect(() => () => cancelLongPress(), [cancelLongPress]);
    const beginLongPress = useCallback((message: Message, event: React.PointerEvent<HTMLElement>) => {
        const targetEl = event.target as HTMLElement;
        if (targetEl.closest(INTERACTIVE_PRESS_EXCLUDE)) return;
        const onArchiveSummary = Boolean(targetEl.closest('summary[data-story-archive-summary]'));
        suppressNextSummaryClickRef.current = false;
        cancelLongPress();
        longPressOrigin.current = { x: event.clientX, y: event.clientY };
        longPressTimer.current = setTimeout(() => {
            if (onArchiveSummary) suppressNextSummaryClickRef.current = true;
            setMessageMenu(message);
            longPressTimer.current = null;
            longPressOrigin.current = null;
        }, 520);
    }, [cancelLongPress]);
    const moveLongPress = useCallback((event: React.PointerEvent<HTMLElement>) => {
        const origin = longPressOrigin.current;
        if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelLongPress();
    }, [cancelLongPress]);
    const openMessageMenu = useCallback((message: Message, event?: React.MouseEvent<HTMLElement>) => {
        event?.preventDefault();
        if (event && (event.target as HTMLElement).closest(INTERACTIVE_PRESS_EXCLUDE)) return;
        cancelLongPress();
        setMessageMenu(message);
    }, [cancelLongPress]);
    const pressHandlersFor = (message: Message) => ({
        onPointerDown: (event: React.PointerEvent<HTMLElement>) => beginLongPress(message, event),
        onPointerMove: moveLongPress,
        onPointerUp: finishPointerGesture,
        onPointerCancel: finishPointerGesture,
        onPointerLeave: cancelLongPress,
        onContextMenu: (event: React.MouseEvent<HTMLElement>) => openMessageMenu(message, event),
    });

    const relatedMessageIds = useCallback((message: Message): number[] => collectStoryRelatedMessageIds([message]), []);
    // Hold both sendLock and archiveLock during floor/box mutations so background post-reply archiving cannot interleave.
    const runExclusiveMutation = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
        if (sendLock.current || archiveLock.current || memoryPipelineLock.current || mutatingMessage) {
            addToast('当前正在生成或整理剧情，请稍候再操作', 'info');
            return false;
        }
        sendLock.current = true;
        archiveLock.current = true;
        setMutatingMessage(true);
        try {
            await work();
            return true;
        } finally {
            sendLock.current = false;
            archiveLock.current = false;
            setMutatingMessage(false);
        }
    }, [addToast, mutatingMessage]);
    const saveMessageEdit = useCallback(async () => {
        if (!editingMessage || !editDraft.trim() || mutatingMessage) return;
        await runExclusiveMutation(async () => {
            try {
                await replaceStoryTheaterReply(editingMessage, editDraft.trim(), {}, entry);
                await loadMessages();
                setEditingMessage(null);
                setEditDraft('');
                addToast(entry.writesToCharacterMemory ? '这一层和角色侧镜像记忆已同步修改' : '这一层已修改', 'success');
            } catch (error: any) {
                addToast(`修改失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, editDraft, editingMessage, entry, loadMessages, mutatingMessage, runExclusiveMutation]);
    const deleteStoryMessage = useCallback(async () => {
        if (!deletingMessage || mutatingMessage) return;
        const deletingLatest = deletingMessage.id === messages[messages.length - 1]?.id;
        await runExclusiveMutation(async () => {
            try {
                await DB.deleteMessages(relatedMessageIds(deletingMessage));
                await invalidateStoryTheaterSource(deletingMessage, entry);
                if (deletingLatest) {
                    setContextTokens(0);
                    setContextTokensExact(false);
                }
                await loadMessages();
                setDeletingMessage(null);
                addToast(entry.writesToCharacterMemory ? '这一层和角色侧镜像记忆已同步删除' : '这一层已删除', 'success');
            } catch (error: any) {
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, deletingMessage, entry, loadMessages, messages, mutatingMessage, relatedMessageIds, runExclusiveMutation]);
    const confirmUnpackLatestBox = useCallback(async (archive: StoryTheaterArchive, boxNumber: number, restorableFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `拆开事件盒 ${boxNumber}？`,
            message: buildUnpackStoryArchiveConfirmMessage(entry, archive, actors, restorableFloorCount),
            confirmText: '拆开还原',
            variant: 'warning',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await unpackLatestStoryArchive(entry.id, archive.id);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('拆开剧情事件盒', { 入口: '剧情页', 结果: '成功' });
                addToast(`已拆开事件盒 ${boxNumber}，还原 ${result.restoredCount} 层正文`, 'success');
            } catch (error: any) {
                trackEvent('拆开剧情事件盒', { 入口: '剧情页', 结果: '失败' });
                addToast(`拆开失败：${error?.message || error}`, 'error');
            }
        });
    }, [actors, addToast, entry, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmDeleteFromMessage = useCallback(async (target: Message, tailFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `删除这层及之后共 ${tailFloorCount} 层？`,
            message: buildDeleteActiveTailConfirmMessage(entry, tailFloorCount),
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await truncateStoryTheaterFrom(entry.id, { fromMessageId: target.id });
                setContextTokens(0);
                setContextTokensExact(false);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: '普通楼层', 结果: '成功' });
                addToast(`已删除 ${result.deletedFloorCount} 层剧情`, 'success');
            } catch (error: any) {
                trackEvent('删除剧情后续楼层', { 起点: '普通楼层', 结果: '失败' });
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, entry, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmDeleteFromArchive = useCallback(async (archive: StoryTheaterArchive, boxNumber: number, tailFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `删除事件盒 ${boxNumber} 及之后共 ${tailFloorCount} 层？`,
            message: buildDeleteArchiveTailConfirmMessage(archive, tailFloorCount, actors),
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await truncateStoryTheaterFrom(entry.id, { archiveId: archive.id });
                setContextTokens(0);
                setContextTokensExact(false);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: '事件盒', 结果: '成功' });
                addToast(`已移除事件盒 ${boxNumber} 并删除 ${result.deletedFloorCount} 层剧情`, 'success');
            } catch (error: any) {
                const fresh = (await DB.getStoryTheaters()).find(item => item.id === entry.id);
                if (fresh) await onEntryChange(fresh);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: '事件盒', 结果: '失败' });
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [actors, addToast, entry.id, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmRestoreOrphans = useCallback(async (orphanFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `恢复 ${orphanFloorCount} 层归档原文？`,
            message: '这批原文没有关联的事件盒摘要，恢复为普通楼层后可正常参与续写、编辑或删除。',
            confirmText: '恢复正文',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await restoreTrailingOrphanStoryMessages(entry.id);
                await loadMessages();
                addToast(`已恢复 ${result.restoredCount} 层正文`, 'success');
            } catch (error: any) {
                addToast(`恢复失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, entry.id, loadMessages, requestConfirm, runExclusiveMutation, sessionBusy]);
    const menuActionState = useMemo(
        () => messageMenu ? describeStoryMessageFloorActions(entry, messages, messageMenu) : null,
        [entry, messageMenu, messages],
    );
    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, sending]);
    const pageCount = Math.max(1, Math.ceil(messages.length / STORY_PAGE_SIZE));
    useEffect(() => { setMessagePage(Math.max(0, pageCount - 1)); }, [messages.length, pageCount]);
    const pageMessages = useMemo(() => messages.slice(messagePage * STORY_PAGE_SIZE, (messagePage + 1) * STORY_PAGE_SIZE), [messagePage, messages]);
    useEffect(() => {
        if (initialFocusFloorId === undefined || messages.length === 0) return;
        const index = messages.findIndex(message => message.id === initialFocusFloorId);
        if (index >= 0) setMessagePage(Math.floor(index / STORY_PAGE_SIZE));
    }, [initialFocusFloorId, messages]);
    useEffect(() => {
        if (initialFocusFloorId === undefined || !pageMessages.some(message => message.id === initialFocusFloorId)) return;
        document.getElementById(`story-floor-${initialFocusFloorId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, [initialFocusFloorId, pageMessages]);
    const pageArchivedIds = useMemo(() => pageMessages.filter(message => mirrorArchived(message, entry)).map(message => message.id), [entry, pageMessages]);
    const allPageArchivesExpanded = pageArchivedIds.length > 0 && pageArchivedIds.every(id => expandedArchivedIds.has(id));
    const togglePageArchives = useCallback(() => {
        setExpandedArchivedIds(current => {
            const next = new Set(current);
            if (pageArchivedIds.every(id => next.has(id))) pageArchivedIds.forEach(id => next.delete(id));
            else pageArchivedIds.forEach(id => next.add(id));
            return next;
        });
    }, [pageArchivedIds]);
    const setArchiveExpanded = useCallback((messageId: number, open: boolean) => {
        setExpandedArchivedIds(current => {
            if (current.has(messageId) === open) return current;
            const next = new Set(current);
            if (open) next.add(messageId);
            else next.delete(messageId);
            return next;
        });
    }, []);
    const storedTokenInfo = useMemo(() => {
        const source = [...messages].reverse().find(message => Number(message.metadata?.theaterPromptTokens) > 0);
        return source ? {
            count: Number(source.metadata.theaterPromptTokens),
            exact: source.metadata.theaterPromptTokensExact === true,
        } : { count: 0, exact: false };
    }, [messages]);
    const displayedTokenInfo = contextTokens > 0 ? { count: contextTokens, exact: contextTokensExact } : storedTokenInfo;

    const exportStory = useCallback(async () => {
        if (messages.length === 0 || exporting) {
            if (messages.length === 0) addToast('暂无可导出的剧情原文', 'info');
            return;
        }
        setExporting(true);
        try {
            const result = await shareOrDownloadFile({
                content: formatStoryTheaterExport(entry, mask.name, actors.map(actor => actor.name), messages),
                fileName: makeStoryTheaterFileName(entry.title),
                mimeType: 'text/plain;charset=utf-8',
                shareTitle: `${entry.title || '未命名剧情'}的完整原文`,
            });
            addToast(result === 'shared' ? '已打开分享面板' : '剧情原文已导出', 'success');
        } catch (error: any) {
            console.error('[StoryTheater] export failed', error);
            addToast(`剧情原文导出失败：${error?.message || error}`, 'error');
        } finally {
            setExporting(false);
        }
    }, [actors, addToast, entry, exporting, mask.name, messages]);

    const callCompletion = useCallback(async (
        generation: MeetingGeneration,
        payload: Array<{ role: string; content: string }>,
        settings?: Partial<StoryGenerationSettings>,
        onPromptTokens?: (tokens: number) => void,
        purpose = '剧情见面生成',
    ): Promise<string> => {
        const generationSettings = prepareStoryGenerationSettings(settings, entry.omitSamplingParams === true);
        throwIfAborted(generation.signal);
        const response = await generation.wait(fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            signal: generation.signal,
            __sullyHandlesFailure: () => generation.signal.aborted,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({ model: apiConfig.model, messages: payload, stream: false, ...generationSettings }),
            __sullyMeta: { appId: 'date', appName: '见面', ...theaterCharMeta, purpose },
        } as RequestInit));
        // describeEmptyStoryCompletion 自己认「达到输出上限」，并指向剧情自己的「最大输出」
        const data = await generation.wait(safeResponseJson(response, undefined, { allowEmptyAtOutputLimit: true }));
        if (!response.ok) throw new Error(describeStoryApiError(response.status, data));
        const reportedPromptTokens = Number(data?.usage?.prompt_tokens);
        if (Number.isFinite(reportedPromptTokens) && reportedPromptTokens > 0) onPromptTokens?.(reportedPromptTokens);
        const content = extractContent(data).trim();
        if (!content) throw new Error(describeEmptyStoryCompletion(data));
        return content;
    }, [apiConfig, entry.omitSamplingParams, theaterCharMeta]);

    const saveCentralAndMirrors = useCallback(async (
        role: 'user' | 'assistant',
        content: string,
        centralMetadata: Record<string, unknown> = {},
        type: Message['type'] = 'text',
        deliveryId?: string,
    ): Promise<number> => {
        const now = Date.now();
        const revision = Number.isSafeInteger(centralMetadata.theaterRevision) && Number(centralMetadata.theaterRevision) > 0
            ? Number(centralMetadata.theaterRevision) : 1;
        const existingStoryRows = (await DB.getMessagesByCharId(threadId, true))
            .filter(row => !row.groupId && row.metadata?.source === 'story_theater')
            .sort((a, b) => a.id - b.id);

        // A retry reuses the original floor instead of allocating a fresh branch-floor number.
        if (deliveryId) {
            const existingDelivery = existingStoryRows.find(row => row.metadata?.deliveryId === deliveryId);
            if (existingDelivery) {
                const matches = existingDelivery.role === role
                    && existingDelivery.type === type
                    && existingDelivery.content === content
                    && existingDelivery.metadata?.theaterId === entry.id;
                if (!matches) throw new Error('剧情图片轮次的交付标识已被其他消息占用，已停止重复写入。');
                return existingDelivery.id;
            }
        }

        const branchFloor = existingStoryRows.reduce((max, row, index) => {
            const stored = Number(row.metadata?.theaterBranchFloor);
            return Math.max(max, Number.isSafeInteger(stored) && stored > 0 ? stored : index + 1);
        }, 0) + 1;
        const stampedMetadata = {
            ...centralMetadata,
            theaterRevision: revision,
            theaterBranchFloor: branchFloor,
            theaterOriginFloor: branchFloor,
        };
        const centralMessage = {
            charId: threadId, role, type, content, timestamp: now,
            metadata: { source: 'story_theater', theaterId: entry.id, ...stampedMetadata },
        };
        const centralId = deliveryId
            ? await DB.saveMessageOnce(deliveryId, centralMessage)
            : await DB.saveMessage(centralMessage);
        const provenanceMetadata = {
            ...stampedMetadata,
            theaterOriginMessageId: Number.isSafeInteger(centralMetadata.theaterOriginMessageId)
                ? Number(centralMetadata.theaterOriginMessageId) : centralId,
            theaterOriginBranchId: typeof centralMetadata.theaterOriginBranchId === 'string'
                ? centralMetadata.theaterOriginBranchId : entry.id,
            theaterOriginConfidence: centralMetadata.theaterOriginConfidence === 'legacy_fallback'
                ? 'legacy_fallback' : 'stable',
            theaterInheritedFloor: false,
        };
        await DB.updateMessageMetadata(centralId, previous => ({ ...previous, ...provenanceMetadata }))
            .catch(error => console.warn('[StoryTheater] 来源版本标记写入失败，相关记忆将保持不可召回', { messageId: centralId, error }));
        // User turns are meta-level instructions with their own audience metadata;
        // they are never character-memory facts or actor mirror messages.
        if (!shouldMirrorStoryTheaterMessage(role, entry)) return centralId;

        const knowledgeStamp = resolveStoryTheaterKnowledgeStamp(entry, stampedMetadata);
        const mirrorActors = knowledgeStamp
            ? memoryActors.filter(actor => knowledgeStamp.recipientCharacterIds.includes(actor.id))
            : [];
        if (!knowledgeStamp || mirrorActors.length === 0) {
            await DB.updateMessageMetadata(centralId, previous => ({
                ...previous,
                theaterKnowledgeAudience: 'unknown',
                theaterMemoryMirrorSkipped: 'missing_explicit_knowledge_scope',
            })).catch(error => console.warn('[StoryTheater] 知情范围标记写入失败', { messageId: centralId, error }));
            if (!missingKnowledgeScopeWarningShown.current) {
                missingKnowledgeScopeWarningShown.current = true;
                addToast('本轮已保存到剧情原文；由于没有明确标记哪些人物看见、听见或被告知，不会自动写入角色个人记忆。', 'info');
            }
            return centralId;
        }

        const approvedKnowledgeStamp = knowledgeStamp;
        const personRootId = entry.branch?.rootId || entry.id;
        const personRootEntry = familyEntries.find(item => item.id === personRootId) || entry;
        const personScope = entry.memoryIdentity ? {
            storyId: entry.memoryIdentity.storyId,
            generationId: entry.memoryIdentity.generationId,
            branchId: entry.id,
        } : undefined;
        const resolvePersonId = (characterProfileId: string): string => {
            if (!personScope) return '';
            return buildStoryEpistemicRecallContextForCharacter(
                personRootEntry.personGraph,
                characterProfileId,
                personScope,
                [],
                [],
                personScope.storyId,
                entry.branch?.personGraphSnapshot,
            ).requester.personId || '';
        };
        const recipientPersonIds = approvedKnowledgeStamp.recipientCharacterIds
            .map(resolvePersonId).filter((id): id is string => Boolean(id));
        const tellerPersonId = approvedKnowledgeStamp.tellerCharacterId
            ? resolvePersonId(approvedKnowledgeStamp.tellerCharacterId) : '';
        const theaterMirrorIds: Record<string, number> = {};
        for (const actor of mirrorActors) {
            const holderPersonId = resolvePersonId(actor.id);
            theaterMirrorIds[actor.id] = await DB.saveMessage(createStoryTheaterMirrorMessage(
                entry, actor.id, {
                    id: centralId, role, content, timestamp: now,
                    metadata: {
                        ...provenanceMetadata,
                        theaterKnowledgeAudience: approvedKnowledgeStamp.audience,
                        theaterKnowledgeAcquisition: approvedKnowledgeStamp.acquisition,
                        theaterKnowledgeRecipientCharacterIds: approvedKnowledgeStamp.recipientCharacterIds,
                        ...(holderPersonId ? { theaterKnowledgeHolderPersonId: holderPersonId } : {}),
                        theaterKnowledgeRecipientPersonIds: recipientPersonIds,
                        ...(approvedKnowledgeStamp.tellerCharacterId ? { theaterKnowledgeTellerCharacterId: approvedKnowledgeStamp.tellerCharacterId } : {}),
                        ...(tellerPersonId ? { theaterKnowledgeTellerPersonId: tellerPersonId } : {}),
                    },
                },
            ));
        }
        await DB.updateMessageMetadata(centralId, previous => ({ ...previous, theaterMirrorIds }))
            .catch(error => console.warn('[StoryTheater] 镜像对照表写入失败', { messageId: centralId, error }));
        return centralId;
    }, [addToast, entry, familyEntries, memoryActors, threadId]);

    const buildSharedRecallScope = useCallback((
        activeEntry: StoryTheaterEntry,
        activeMessages: Message[] = [],
    ) => {
        const scope = buildStoryTheaterRecallScope(activeEntry, familyEntries, activeMessages);
        if (!scope) return undefined;
        const participantIds = [...new Set(['user', ...actors.map(actor => actor.id)])];
        const hasRestrictedParticipant = participantIds.some(id =>
            resolveBranchParticipantMemoryMode(activeEntry.branch?.world, id) !== 'retain'
        );
        // One completion sees every actor block. If any participant is sealed/custom,
        // no actor block may carry inherited parent knowledge into this shared request.
        return hasRestrictedParticipant
            ? { ...scope, allowedBranchIds: [], ancestorOriginKeys: [], sharedWorldlines: false, sharedBranchIds: [], sharedBranchAncestorCutoffs: {} }
            : scope;
    }, [actors, familyEntries]);

    const buildRecallScopeWithRecentMirrors = useCallback(async (
        activeEntry: StoryTheaterEntry,
        activeMessages: Message[],
        recentMessages: Message[],
        allowCharacterMemoryWrite = false,
    ) => {
        const baseScope = buildStoryTheaterRecallScope(activeEntry, familyEntries, activeMessages, allowCharacterMemoryWrite);
        if (!baseScope?.sharedBranchIds?.length) return baseScope;
        const sharedBranches = new Set(baseScope.sharedBranchIds);
        const centralIds = [...new Set(recentMessages
            .filter(message => {
                const metadata = message.metadata;
                const branchId = metadata?.memoryStoryScope?.branchId;
                return metadata?.source === 'story_theater_memory'
                    && metadata.theaterKnowledgeAudience === 'public_story'
                    && typeof branchId === 'string'
                    && sharedBranches.has(branchId)
                    && Number.isSafeInteger(metadata.theaterCentralId);
            })
            .map(message => Number(message.metadata?.theaterCentralId)))];
        if (!centralIds.length) return baseScope;
        const siblingCentralMessages = await DB.getMessagesByIds(centralIds);
        return buildStoryTheaterRecallScope(activeEntry, familyEntries, [...activeMessages, ...siblingCentralMessages], allowCharacterMemoryWrite);
    }, [familyEntries]);

    const buildActorContext = useCallback(async (
        actor: CharacterProfile,
        query: string,
        activeEntry: StoryTheaterEntry = entry,
        activeMessages: Message[] = [],
    ): Promise<string> => {
        const allBookIds = new Set(actors.flatMap(item => (item.mountedWorldbooks || []).map(book => book.id)));
        const independentStory = !activeEntry.writesToCharacterMemory;
        const branchWorld = !!activeEntry.branch?.world;
        const scopedStoryContext = independentStory || branchWorld;
        const memoryMode = resolveBranchParticipantMemoryMode(activeEntry.branch?.world, actor.id);
        const participantSetup = activeEntry.branch?.world?.participants.find(person => person.participantId === actor.id);
        const carryActorMemory = activeEntry.branch?.world
            ? memoryMode === 'retain'
            : activeEntry.carryCharacterMemory;
        if (!carryActorMemory && !scopedStoryContext) {
            const bare = buildBareTheaterActorContext(actor);
            return memoryMode === 'custom' && participantSetup?.memoryText?.trim()
                ? `${bare}\n\n### 仅供角色「${actor.name}」使用的自定义记忆白名单\n${participantSetup.memoryText.trim()}`
                : bare;
        }

        const baseRecallScope = scopedStoryContext
            ? buildStoryTheaterRecallScope(activeEntry, familyEntries, activeMessages, branchWorld)
            : undefined;
        // A branch world is always a bounded memory domain, even when the user
        // chose to write its floors into normal character memory streams.
        const mayRecall = scopedStoryContext ? !!baseRecallScope : true;
        const limit = Math.max(0, Math.min(500, activeEntry.characterContextLimits[actor.id] ?? 100));
        const loadedRecent = mayRecall ? await loadStoryActorContext(actor, activeEntry.id, limit) : [];
        const recallScope = scopedStoryContext
            ? memoryMode === 'retain'
                ? await buildRecallScopeWithRecentMirrors(activeEntry, activeMessages, loadedRecent, branchWorld)
                : restrictStoryRecallScopeForParticipant(baseRecallScope!, memoryMode)
            : baseRecallScope;
        const recent = scopedStoryContext
            ? filterStoryMessagesForCharacter(loadedRecent, recallScope, actor.id)
            : filterStoryTheaterMirrorsFromUnscopedRecentContext(loadedRecent);
        const rootId = activeEntry.branch?.rootId || activeEntry.id;
        const personRootEntry = familyEntries.find(item => item.id === rootId) || activeEntry;
        const personScope = {
            storyId: rootId,
            generationId: activeEntry.memoryIdentity?.generationId || '',
            branchId: activeEntry.id,
        };
        const epistemicAccess = buildStoryEpistemicRecallContextForCharacter(
            personRootEntry.personGraph,
            actor.id,
            personScope,
            recallScope?.allowedBranchIds || [],
            recallScope?.ancestorOriginKeys || [],
            recallScope?.storyId || personRootEntry.memoryIdentity?.storyId || personScope.storyId,
            activeEntry.branch?.personGraphSnapshot,
        memoryMode === 'retain' ? buildStoryTheaterAncestorCutoffs(activeEntry, familyEntries) : {},
        recallScope?.sharedBranchIds || [],
        recallScope?.sharedBranchAncestorCutoffs || {},
        );
        let recalled = '';
        const embedding = memoryPalaceConfig.embedding;
        if (mayRecall && actor.memoryPalaceEnabled && embedding?.baseUrl && embedding?.apiKey) {
            const storyScope = scopedStoryContext ? recallScope : actor.memoryPalaceRecallScope;
            const recallOptions = {
                omitDates: scopedStoryContext || actor.timeAwarenessEnabled === false,
                ...(storyScope ? { storyScope } : {}),
                epistemicAccess,
            };
            const rawRecall = await retrieveMemories(
                recent, actor.id, embedding,
                scopedStoryContext ? undefined : actor.activeBuffs?.[0]?.name,
                actor.personalityStyle || 'emotional', actor.ruminationTendency ?? 0.3,
                query, userProfile.name, remoteVectorConfig, actor.name, undefined, recallOptions,
            );
            recalled = buildStoryActorMemoryEnvelope(actor.name, rawRecall, userProfile.name, mask.name);
        }
        const theaterActor = scopedStoryContext ? {
            ...actor,
            memories: [],
            refinedMemories: {},
            impression: undefined,
            activeBuffs: [],
            memoryPalaceInjection: recalled,
            roomPlatesInjection: '',
        } : {
            ...actor,
            ...(await loadStoryTheaterCharacterMemoryProjection(actor)),
            memoryPalaceInjection: recalled,
            roomPlatesInjection: '',
        };
        const core = (await ContextBuilder.buildCoreContext(theaterActor, userProfile, true, recalled, {
            skipUserProfile: true,
            skipWorldbookIds: allBookIds,
            headerOverride: `[剧情角色：${actor.name}]`,
        }, { worldbookScene: 'apps.storyTheater', skipTimeAwareness: true }, { skipRoomPlates: true }));
        const customMemoryContext = memoryMode === 'custom' && participantSetup?.memoryText?.trim()
            ? `### 仅供角色「${actor.name}」使用的自定义记忆白名单\n${participantSetup.memoryText.trim()}`
            : '';
        return [core, customMemoryContext, buildStoryCharacterTagsContext(actor), formatActorRecentMessages(actor, recent, userProfile.name, mask.name)]
            .filter(Boolean).join('\\n\\n').trim();
    }, [actors, entry, familyEntries, mask.name, buildRecallScopeWithRecentMirrors, memoryPalaceConfig.embedding, remoteVectorConfig, userProfile]);

    const buildActorContexts = useCallback(async (
        query: string,
        activeEntry: StoryTheaterEntry = entry,
        activeMessages: Message[] = [],
    ): Promise<string> => {
        const blocks = await Promise.all(actors.map(actor => buildActorContext(actor, query, activeEntry, activeMessages)));
        return blocks.filter(Boolean).join('\\n\\n---\\n\\n');
    }, [actors, buildActorContext]);

    const buildMaskMemoryContext = useCallback(async (
        query: string,
        activeEntry: StoryTheaterEntry = entry,
        activeMessages: Message[] = [],
    ): Promise<string> => {
        if (!mask.characterId) return '';
        const maskCharacter = characters.find(char => char.id === mask.characterId);
        if (!maskCharacter) return '';
        const independentStory = !activeEntry.writesToCharacterMemory;
        const branchWorld = !!activeEntry.branch?.world;
        const scopedStoryContext = independentStory || branchWorld;
        const userMemoryMode = resolveBranchParticipantMemoryMode(activeEntry.branch?.world, 'user');
        const carryUserMemory = branchWorld ? userMemoryMode === 'retain' : activeEntry.carryCharacterMemory;
        const maskMemoryMode = branchWorld
            ? resolveBranchParticipantMemoryMode(activeEntry.branch?.world, maskCharacter.id)
            : carryUserMemory ? 'retain' : 'sealed';
        // User-side private memory is never placed in an actor's prompt. In narrator-only mode,
        // only explicitly public shared-scene facts may be included.
        const participantSetup = activeEntry.branch?.world?.participants.find(person => person.participantId === maskCharacter.id);
        if (branchWorld && actors.length === 0 && maskMemoryMode !== 'retain') {
            return maskMemoryMode === 'custom' && participantSetup?.memoryText?.trim()
                ? `### 仅供当前身份「${maskCharacter.name}」使用的自定义记忆白名单\\n${participantSetup.memoryText.trim()}`
                : '';
        }
        if (!shouldIncludeStoryTheaterMaskMemory(actors.length, branchWorld ? maskMemoryMode === 'retain' : carryUserMemory)) return '';
        const baseRecallScope = scopedStoryContext
            ? buildStoryTheaterRecallScope(activeEntry, familyEntries, activeMessages, branchWorld)
            : undefined;
        if (scopedStoryContext && !baseRecallScope) return '';
        const limit = Math.max(0, Math.min(500, activeEntry.characterContextLimits[maskCharacter.id] ?? 100));
        const loadedRecent = actors.length > 1 ? [] : await loadStoryActorContext(maskCharacter, activeEntry.id, limit);
        const recallScope = scopedStoryContext && actors.length <= 1
            ? await buildRecallScopeWithRecentMirrors(activeEntry, activeMessages, loadedRecent, branchWorld)
            : baseRecallScope;
        const recent = scopedStoryContext && actors.length <= 1
            ? filterStoryMessagesForCharacter(loadedRecent, recallScope, maskCharacter.id)
            : scopedStoryContext
                ? []
                : filterStoryTheaterMirrorsFromUnscopedRecentContext(loadedRecent);
        const rootId = activeEntry.branch?.rootId || activeEntry.id;
        const personRootEntry = familyEntries.find(item => item.id === rootId) || activeEntry;
        const personScope = { storyId: rootId, generationId: activeEntry.memoryIdentity?.generationId || '', branchId: activeEntry.id };
        const epistemicAccess = actors.length > 1
            ? sharedSceneEpistemicAccess
            : buildStoryEpistemicRecallContextForCharacter(
                personRootEntry.personGraph,
                maskCharacter.id,
                personScope,
                recallScope?.allowedBranchIds || [],
                recallScope?.ancestorOriginKeys || [],
                recallScope?.storyId || personRootEntry.memoryIdentity?.storyId || personScope.storyId,
                activeEntry.branch?.personGraphSnapshot,
            buildStoryTheaterAncestorCutoffs(activeEntry, familyEntries),
            recallScope?.sharedBranchIds || [],
            recallScope?.sharedBranchAncestorCutoffs || {},
            );
        let recalled = '';
        const embedding = memoryPalaceConfig.embedding;
        if (maskCharacter.memoryPalaceEnabled && embedding?.baseUrl && embedding?.apiKey) {
            const storyScope = scopedStoryContext ? recallScope : maskCharacter.memoryPalaceRecallScope;
            const recallOptions = {
                omitDates: scopedStoryContext || maskCharacter.timeAwarenessEnabled === false,
                ...(storyScope ? { storyScope } : {}),
                epistemicAccess,
            };
            const rawRecall = await retrieveMemories(
                recent, maskCharacter.id, embedding,
                scopedStoryContext ? undefined : maskCharacter.activeBuffs?.[0]?.name,
                maskCharacter.personalityStyle || 'emotional', maskCharacter.ruminationTendency ?? 0.3,
                query, userProfile.name, remoteVectorConfig, maskCharacter.name, undefined, recallOptions,
            );
            recalled = independentStory && !branchWorld
                ? buildStorySharedMemoryEnvelope(rawRecall)
                : buildStoryActorMemoryEnvelope(maskCharacter.name, rawRecall, userProfile.name, mask.name);
        }
        const skipWorldbookIds = new Set([
            ...(maskCharacter.mountedWorldbooks || []).map(book => book.id),
            ...actors.flatMap(actor => (actor.mountedWorldbooks || []).map(book => book.id)),
        ]);
        const core = (await ContextBuilder.buildCoreContext({
            ...maskCharacter,
            ...(scopedStoryContext ? {
                memories: [], refinedMemories: {}, impression: undefined, activeBuffs: [],
                memoryPalaceInjection: recalled, roomPlatesInjection: '',
            } : {
                ...(await loadStoryTheaterCharacterMemoryProjection(maskCharacter)),
                memoryPalaceInjection: recalled,
                roomPlatesInjection: '',
            }),
        }, userProfile, true, recalled, {
            skipUserProfile: true,
            skipWorldbookIds,
            headerOverride: `[你当前身份的既有记忆：${maskCharacter.name}]`,
        }, { worldbookScene: 'apps.storyTheater', skipTimeAwareness: true }));
        return `${core}\n${actors.length > 1 ? '' : formatActorRecentMessages(maskCharacter, recent, userProfile.name, mask.name)}`.trim();
    }, [actors, characters, entry, familyEntries, sharedSceneEpistemicAccess, buildSharedRecallScope, buildRecallScopeWithRecentMirrors, mask.characterId, mask.name, memoryPalaceConfig.embedding, remoteVectorConfig, userProfile]);

    const independentRecall = useCallback(async (
        query: string,
        recent: Message[],
        activeEntry: StoryTheaterEntry = entry,
        activeMessages: Message[] = [],
    ): Promise<string> => {
        if (activeEntry.writesToCharacterMemory || !activeEntry.archives.some(archive => archive.strategy === 'vector')) return '';
        const recallScope = buildSharedRecallScope(activeEntry, activeMessages);
        if (!recallScope) return '';
        const embedding = memoryPalaceConfig.embedding;
        if (!embedding?.baseUrl || !embedding?.apiKey) return '';
        const epistemicAccess = {
            requester: {
                perspective: 'shared_scene' as const,
                scope: {
                    storyId: recallScope.storyId,
                    generationId: recallScope.generationId,
                    branchId: recallScope.branchId,
                },
                ancestorCutoffs: buildStoryTheaterAncestorCutoffs(activeEntry, familyEntries),
                sharedBranchIds: recallScope.sharedBranchIds || [],
                sharedBranchAncestorCutoffs: recallScope.sharedBranchAncestorCutoffs || {},
            },
        };
        return retrieveMemories(recent, threadId, embedding, undefined, 'emotional', 0.3, query, mask.name, remoteVectorConfig, activeEntry.title, undefined, {
            omitDates: true, storyScope: recallScope, epistemicAccess,
        });
    }, [buildSharedRecallScope, entry, familyEntries, mask.name, memoryPalaceConfig.embedding, remoteVectorConfig, threadId]);

    const applyActorMemoryPipeline = useCallback(async () => {
        if (!entry.writesToCharacterMemory || memoryPipelineLock.current) return;
        const embedding = memoryPalaceConfig.embedding;
        const light = resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig);
        if (!embedding?.baseUrl || !embedding?.apiKey || !hasRunnableMemoryPalaceLlm(light)) return;
        memoryPipelineLock.current = true;
        try {
            for (const actor of memoryActors) {
                if (!actor.memoryPalaceEnabled) continue;
                try {
                    setMemoryStatus(`${actor.name}正在整理这段相处……`);
                    const recent = await DB.getRecentMessagesByCharId(actor.id, 50);
                    await processNewMessagesWithAutoArchive(recent, actor.id, actor.name, embedding, light, mask.name, false, setMemoryStatus);
                    if (incrementDigestRound(actor.id)) {
                        await runCognitiveDigestion(actor.id, actor.name, [actor.systemPrompt, actor.worldview].filter(Boolean).join('\n'), light, false, mask.name, embedding);
                    }
                } catch (error: any) {
                    console.warn('[StoryTheater] actor memory pipeline failed', actor.id, error?.message || error);
                }
            }
        } finally {
            memoryPipelineLock.current = false;
            setMemoryStatus('');
        }
        await loadMessages().catch(error => console.warn('[StoryTheater] 楼层刷新失败', error));
    }, [apiConfig, entry.writesToCharacterMemory, loadMessages, mask.name, memoryActors, memoryPalaceConfig]);

    const archiveIfNeeded = useCallback(async (lastKnownEntry = entry): Promise<StoryTheaterEntry | null> => {
        if (entry.writesToCharacterMemory || entry.archiveMode === 'manual' || archiveLock.current) return null;
        if (lastKnownEntry.pendingArchiveReview || failedArchiveThisTurn.current) return null;
        archiveLock.current = true;
        let attemptedEntry = lastKnownEntry;
        let failureStage: '读取剧情' | '检查配置' | '提取或存储' = '读取剧情';
        try {
            if (entry.archiveReviewEnabled) {
                const reviewApi = entry.archiveStrategy === 'vector'
                    ? resolveMemoryPalaceLlm(memoryPalaceConfig.lightLLM, apiConfig) : apiConfig;
                setMemoryStatus('正在检查待校对的剧情…');
                const next = await prepareStoryArchiveReview(entry.id, reviewApi, 'auto');
                if (next?.pendingArchiveReview) {
                    onArchiveSaved(next);
                    onArchiveError(entry, '');
                    setNewReviewId(next.pendingArchiveReview.id);
                }
                return next;
            }
            let usedStrategy: 'summary' | 'vector' = entry.archiveStrategy;
            const next = await runStoryAutoArchive(entry.id, async (latestEntry, rows, history) => {
                attemptedEntry = latestEntry;
                const batch = selectStoryArchiveBatch(rows, latestEntry.archiveAfter, latestEntry.archiveKeepRecent ?? 5);
                if (batch.length === 0) return null;
                usedStrategy = latestEntry.archiveStrategy;
                if (latestEntry.archiveStrategy === 'summary') {
                    setMemoryStatus(`正在把 ${batch.length} 条正文压成事件盒……`);
                    const time = storyArchiveTimeContext(latestEntry, history, batch);
                    const summary = await generateStoryArchiveSummary(latestEntry.title, batch, apiConfig, theaterCharMeta, false, time.fork, time.previous);
                    return { strategy: 'summary', batch, summary };
                }
                const embedding = memoryPalaceConfig.embedding;
                const light = resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig);
                failureStage = '检查配置';
                if (!embedding?.baseUrl?.trim() || !embedding.apiKey?.trim() || !embedding.model?.trim()) {
                    throw new Error('请在记忆宫殿的 Embedding 配置中补全地址、API Key 和向量模型，再重试归档');
                }
                if (!hasRunnableMemoryPalaceLlm(light)) {
                    throw new Error('请检查记忆提取用的副 API 地址和模型；未单独配置时使用主 API');
                }
                failureStage = '提取或存储';
                setMemoryStatus(`正在整理并存入「${latestEntry.title}」的专属剧情记忆……`);
                return {
                    strategy: 'vector',
                    batch,
                    storeVectors: commit => storeStoryVectorArchive(batch, latestEntry.title, embedding, light,
                        mask.name, setMemoryStatus, storyArchiveFloorTimes(latestEntry, history, batch), commit, latestEntry),
                };
            });
            if (!next) return null;
            // The archive transaction has already saved the entry and its floor flags.
            if (usedStrategy === 'vector') trackEvent('保存剧情独立向量');
            onArchiveSaved(next);
            onArchiveError(entry, '');
            try {
                await loadMessages();
            } catch {
                addToast('归档已保存，楼层显示未刷新，请重新打开剧情查看', 'info');
                return next;
            }
            addToast(usedStrategy === 'summary' ? '旧正文已收进事件盒' : '旧正文已存入本剧情专属记忆', 'success');
            return next;
        } catch (error: any) {
            if (attemptedEntry.archiveReviewEnabled || attemptedEntry.archiveStrategy === 'vector') failedArchiveThisTurn.current = true;
            if (entry.archiveReviewEnabled) trackEvent('生成剧情校对草稿失败');
            else if (attemptedEntry.archiveStrategy === 'vector') trackEvent('剧情独立向量归档失败', { 原因: failureStage });
            const reason = String(error?.message || error || '未能完成归档');
            if (attemptedEntry.archiveStrategy === 'vector') onArchiveError(attemptedEntry, reason);
            console.error('[StoryTheater] archive failed', error);
            addToast(`「${attemptedEntry.title}」归档失败：${reason}`, 'error');
            return null;
        } finally {
            archiveLock.current = false;
            setMemoryStatus('');
        }
    }, [addToast, apiConfig, entry, loadMessages, mask.name, memoryPalaceConfig, onArchiveError, onArchiveSaved, theaterCharMeta]);

    const createCompassBranch = async (world: StoryBranchWorldConfig) => {
        if (creatingBranchWorld) return;
        setCreatingBranchWorld(true);
        try {
            const history = (await DB.getMessagesByCharId(threadId, true))
                .filter(message => !message.groupId && message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const latestFloor = history.at(-1)?.id ?? null;
            const worldConfig = { ...world, status: 'active' as const };
            const timestamp = new Date().toLocaleDateString('zh-CN');
            const branchName = worldConfig.worldName.trim() || `${BRANCH_WORLD_KIND_LABELS[worldConfig.kind]} · ${timestamp}`;
            const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: latestFloor, name: branchName, world: worldConfig });
            setCompassTrigger(null);
            addToast(`已开启分支世界「${branchName}」，主线保持不变`, 'success');
            await onEnterBranch?.(child);
        } catch (error) {
            addToast('造梦罗盘开启失败：' + (error instanceof Error ? error.message : String(error)), 'error');
        } finally {
            setCreatingBranchWorld(false);
        }
    };

    const confirmReturnToMainline = async () => {
        if (!onReturnToMainline || !entry.branch?.world || returningToMainline) return;
        setReturningToMainline(true);
        try {
            const carryoverItems: BranchCarryoverItem[] = [];
            if (structuredCarryoverEnabled) {
                const selectedMessages = carryoverSourceMessages
                    .filter(message => carryoverMessageIds.includes(message.id))
                    .sort((a, b) => a.id - b.id);
                const allowedHolderIds = entry.characterIds.filter(id => actors.some(actor => actor.id === id));
                if (!returnSummaryDraft.trim()) throw new Error('请先填写这条结构化带回记录的内容。');
                if (!allowedHolderIds.includes(carryoverHolderId)) throw new Error('请选择当前分支中实际参与的持有角色。');
                if (!selectedMessages.length) throw new Error('请至少选择一条作为来源的剧情原文。');
                const sourcePayload = selectedMessages.map(message => `${message.id}:${message.content}`).join('\\n');
                const sourceDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourcePayload));
                const sourceRevision = Array.from(new Uint8Array(sourceDigest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
                const id = crypto.randomUUID();
                carryoverItems.push({
                    id,
                    sourceBranchId: entry.id,
                    sourceRootId: entry.branch.rootId,
                    destinationBranchId: entry.branch.rootId,
                    holderPersonId: carryoverHolderId,
                    kind: carryoverKind,
                    summary: returnSummaryDraft.trim().slice(0, 4000),
                    sourceMessageIds: selectedMessages.map(message => message.id),
                    sourceRevision,
                    timing: carryoverTiming,
                    decision: 'approved',
                    approvedAt: Date.now(),
                    idempotencyKey: `${entry.id}:carryover:${id}`,
                });
            }
            await onReturnToMainline(
                entry,
                entry.branch.world.exitCarryover === 'review' ? returnSummaryDraft.trim() : '',
                carryoverItems,
            );
            setShowReturnReview(false);
            setReturnSummaryDraft('');
            setStructuredCarryoverEnabled(false);
            setCarryoverMessageIds([]);
        } catch (error) {
            addToast('返回主线失败：' + (error instanceof Error ? error.message : String(error)), 'error');
        } finally {
            setReturningToMainline(false);
        }
    };

    const send = useCallback(async (rerollTarget?: Message, continueRequested = false) => {
        if (sendLock.current || !canStart) return;
        const preflightText = input.trim();
        if (!rerollTarget && !continueRequested && selectedImages.length === 0 && preflightText && !compassTrigger && preflightText !== ignoredCompassTriggerText) {
            const trigger = matchBranchWorldTrigger(
                preflightText,
                worldTriggerConfig || entry.branchWorldTriggerConfig,
                Boolean(entry.branch?.world && entry.branch.world.status !== 'returned'),
            );
            if (trigger) {
                setCompassTrigger({ phrase: trigger.phrase, kind: trigger.kind, text: preflightText });
                return;
            }
        }
        if (archiveLock.current) return;
        sendLock.current = true;
        failedArchiveThisTurn.current = false;
        setSending(true);
        const generation = new MeetingGeneration(rerollTarget ? '重随剧情见面' : '剧情见面生成');
        generationRef.current = generation;
        setCanStop(true);
        let savedInput = false;
        setRerollingId(rerollTarget?.id || null);
        try {
            const before = (await DB.getMessagesByCharId(threadId, true))
                .filter(message => message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const latest = before[before.length - 1];
            const isReroll = Boolean(rerollTarget && latest?.id === rerollTarget.id && latest.role === 'assistant' && !mirrorArchived(latest, entry));
            if (rerollTarget && !isReroll) return;
            const openingPrompt = `请直接写出「${entry.title}」的第一幕。${entry.premise ? `剧情介绍：${entry.premise}` : '没有额外剧情介绍，请根据角色、世界与预设自然建立场景。'}直接开始，不要求补充信息，也不要替当前由你执笔的身份做重大决定。`;
            const typedText = input.trim();
            const selectedFiles = selectedImages;
            const hasSelectedImages = selectedFiles.length > 0;
            const collectUserTurn = (rows: Message[], end: number) => {
                let start = end;
                while (start > 0 && rows[start - 1].role === 'user') start -= 1;
                return rows.slice(start, end);
            };
            const rerollIndex = isReroll ? before.findIndex(message => message.id === rerollTarget?.id) : -1;
            const previousUserTurn = isReroll ? collectUserTurn(before, rerollIndex) : [];
            const previousUser = [...previousUserTurn].reverse().find(message => message.type !== 'image')
                || previousUserTurn[previousUserTurn.length - 1];
            const assistantOpening = !isReroll && !continueRequested && before.length === 0
                && entry.openingMode === 'assistant' && !typedText && !hasSelectedImages;
            const text = isReroll
                ? (previousUser?.type === 'image' ? '请根据之前发送的图片重新生成这段剧情。' : String(previousUser?.content || '').trim() || openingPrompt)
                : (continueRequested ? MEETING_CONTINUE_DISPLAY_TEXT : (typedText
                    || (hasSelectedImages ? '请结合我发送的图片推进当前剧情。' : getPendingStoryRetryInput(before) || (assistantOpening ? openingPrompt : ''))));
            if (!text && !hasSelectedImages) return;
            const pendingUserTurn = latest?.role === 'user' ? collectUserTurn(before, before.length) : [];
            const pendingTextRow = [...pendingUserTurn].reverse().find(message => message.type !== 'image');
            const selectedImageDescriptors = selectedFiles.map(selected => ({
                name: selected.file.name,
                size: selected.file.size,
                lastModified: selected.file.lastModified,
                original: selected.original,
            }));
            const pendingImageTurnId = typeof pendingTextRow?.metadata?.theaterImageTurnId === 'string'
                ? pendingTextRow.metadata.theaterImageTurnId
                : '';
            const retryImageTurn = hasSelectedImages
                && pendingTextRow?.metadata?.theaterImageIncomplete === true
                && Boolean(pendingImageTurnId)
                && text === String(pendingTextRow?.content || '').trim()
                && JSON.stringify(pendingTextRow.metadata?.theaterImageFiles || []) === JSON.stringify(selectedImageDescriptors);
            const retry = !isReroll && latest?.role === 'user' && (
                retryImageTurn
                || (!hasSelectedImages && (
                    latest.content === text
                    || pendingTextRow?.content === text
                    || (!typedText && Boolean(getPendingStoryRetryInput(before)))
                ))
            );
            const pendingImageIncomplete = pendingTextRow?.metadata?.theaterImageIncomplete === true;
            const isSamePendingText = !typedText || text === String(pendingTextRow?.content || '').trim();
            if (!isReroll && pendingImageIncomplete && !retryImageTurn && isSamePendingText) {
                addToast('上次图片楼层尚未全部保存。请重新选择同一组图片并保留原文字后重试；不要只重试文字，以免遗漏图片或重复写入剧情。', 'info');
                return;
            }
            const retryUserTurn = retry ? pendingUserTurn : [];
            if (!isReroll && !retry && !continueRequested && typedText
                && instructionAudience === 'selected_participants'
                && instructionRecipients.filter(id => actors.some(actor => actor.id === id)).length === 0) {
                addToast('请至少选择一位角色接收本轮幕后指令。', 'error');
                return;
            }
            if (!isReroll && !retry && !continueRequested && typedText
                && instructionAudience === 'director_only' && actors.length === 1) {
                addToast('单角色模式没有独立导演请求；请改为指定该角色或全体参与者。', 'error');
                return;
            }
            // 重新生成与失败重试都从消息标记恢复“继续”，模型始终收到模式专属调度词；
            // 数据库、阅读页与角色镜像只留下简洁的“（继续）”。
            const isContinueTurn = isReroll
                ? previousUser?.metadata?.theaterContinue === true
                : continueRequested || (retry && (pendingTextRow?.metadata?.theaterContinue === true || latest?.metadata?.theaterContinue === true));
            const modelText = isContinueTurn ? buildStoryContinueInstruction(promptIdentityName) : text;
            const instructionMetadataForTurn = isReroll
                ? previousUser?.metadata
                : retry
                    ? pendingTextRow?.metadata
                    : (continueRequested || assistantOpening)
                        ? { theaterInstructionAudience: 'all_participants', theaterInstructionPolicyVersion: 1 }
                        : instructionAudienceMetadata;
            const draftAffinityInputs = affinityEnabled ? actors.map(actor => {
                const draft = affinityDrafts[actor.id] || EMPTY_AFFINITY_DRAFT;
                return normalizeAffinityInput({ ...draft, characterId: actor.id, characterName: actor.name }, actor);
            }).filter((value): value is StoryAffinityInput => Boolean(value)) : [];
            const savedAffinityInputs = affinityInputsFromMessage(isReroll ? previousUser : retry ? pendingTextRow : undefined, actors);
            const rerollAffinityInputs = isReroll ? affinityInputsFromMessage(rerollTarget, actors) : [];
            const affinityInputs = savedAffinityInputs.length > 0 ? savedAffinityInputs : rerollAffinityInputs.length > 0 ? rerollAffinityInputs : draftAffinityInputs;
            const userTurnRows = isReroll ? previousUserTurn : retry ? retryUserTurn : [];
            const userMessageIds = new Set<number>(userTurnRows.map(message => message.id));
            const imageRefs = userTurnRows.filter(message => message.type === 'image')
                .map(message => String(message.content || '')).filter(Boolean);
            if (!isReroll && !assistantOpening && (!retry || retryImageTurn)) {
                if (hasSelectedImages) {
                    const persisted = await persistStoryTheaterImageTurn({
                        text,
                        selectedImages: selectedFiles,
                        baseMetadata: {
                            ...(instructionMetadataForTurn || {}),
                            ...(affinityInputs.length > 0 ? { theaterAffinityInputs: affinityInputs } : {}),
                            ...(isContinueTurn ? { theaterContinue: true } : {}),
                        },
                        retryImageTurn,
                        pendingImageTurnId,
                        createTurnId: () => `story-image:${typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
                        processImage: file => processImageToBlob(file, { maxWidth: 600, quality: 0.6, forceJpeg: true }),
                        putBlob: putImageBlobDeduped,
                        saveMessage: saveCentralAndMirrors,
                        updateMessageMetadata: (messageId, update) => DB.updateMessageMetadata(
                            messageId,
                            previous => update((previous || {}) as Record<string, unknown>),
                        ),
                    });
                    persisted.userMessageIds.forEach(id => userMessageIds.add(id));
                    // Rebuild this turn's payload from the selected-image order.
                    // BlobRef storage may deduplicate identical files to the same token,
                    // but each selected attachment is still a distinct image part and
                    // must remain present in the multimodal model request.
                    imageRefs.splice(0, imageRefs.length, ...persisted.imageRefs);
                    setSelectedImages([]);
                } else {
                    const userMessageId = await saveCentralAndMirrors('user', text, {
                        ...(instructionMetadataForTurn || {}),
                        ...(affinityInputs.length > 0 ? { theaterAffinityInputs: affinityInputs } : {}),
                        ...(isContinueTurn ? { theaterContinue: true } : {}),
                    });
                    userMessageIds.add(userMessageId);
                }
                savedInput = !continueRequested && (!!typedText || hasSelectedImages);
            }
            if (!isReroll && !assistantOpening) {
                await loadMessages();
            }
            throwIfAborted(generation.signal);

            // 归档不能只放在成功生成之后：一旦会话已经碰到上游上下文上限，正文永远生成
            // 不出来，后置归档也就永远没有机会执行。重试已有 user 楼层时先归档，窗口可自愈。
            const promptEntry = await archiveIfNeeded() || entry;
            // 归档本身可能正在写事件盒，等它安全结束后再放开输入。
            throwIfAborted(generation.signal);

            const current = (await DB.getMessagesByCharId(threadId, true))
                .filter(message => message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const history = current.filter(message => !userMessageIds.has(message.id) && message.id !== rerollTarget?.id);
            const visibleHistory = history.filter(message => !mirrorArchived(message, promptEntry));
            // BlobRef tokens are local IndexedDB handles, not remote image URLs. Resolve them
            // to data URLs only for the filtered model request payload.
            const apiVisibleHistory = await Promise.all(visibleHistory.map(async message => {
                if (message.type !== 'image') return message;
                const content = await resolveRefToDataUrl(String(message.content || ''));
                return { ...message, content };
            }));
            const apiImageRefs = await Promise.all(imageRefs.map(async reference => {
                const resolved = await resolveRefToDataUrl(reference);
                if (!resolved) throw new Error('本轮图片文件已无法读取，请重新添加图片后再推进剧情。');
                return resolved;
            }));

            throwIfAborted(generation.signal);
            const instructionFallback = '本轮没有发送给你的额外用户侧指令。请只根据你可见的公开剧情和角色上下文继续，不要猜测其他受众的幕后指令。';
            const instructionForTarget = (target: StoryInstructionTarget) =>
                projectStoryTheaterUserInstruction(promptEntry, modelText, instructionMetadataForTurn, target)
                    ?? instructionFallback;
            const singleInstructionTarget: StoryInstructionTarget = actors.length === 1
                ? { kind: 'actor', characterId: actors[0].id }
                : { kind: 'director' };
            const singleInstructionText = instructionForTarget(singleInstructionTarget);
            const publicInstructionText = projectStoryTheaterUserInstruction(
                promptEntry, modelText, instructionMetadataForTurn, { kind: 'public_scene' },
            ) || '';
            const [actorContextValue, maskMemoryContext, vectorRecall] = await generation.wait(Promise.all([
                actors.length > 1
                    ? Promise.all(actors.map(actor => buildActorContext(
                        actor, instructionForTarget({ kind: 'actor', characterId: actor.id }), promptEntry, current,
                    )))
                    : buildActorContexts(singleInstructionText, promptEntry, current),
                buildMaskMemoryContext(actors.length === 0 ? singleInstructionText : '', promptEntry, current),
                independentRecall(publicInstructionText, selectStoryTheaterPublicMessages(promptEntry, visibleHistory).slice(-8), promptEntry, current),
            ]));
            const actorContextBlocks = Array.isArray(actorContextValue) ? actorContextValue : [actorContextValue];
            // Archives have no holder/audience projection yet. Only narrator-only sessions may
            // receive omniscient archive summaries; character prompts must use authorized floors.
            const summaries = shouldIncludeStoryTheaterArchiveSummaries(actors.length, mask.selection.type)
                ? storySummaryBoxes(promptEntry.archives).map((box, index) => `事件盒 ${index + 1}：${box.summary}`).join('\\n\\n')
                : '';
            const scenario = [
                `### 当前剧情\\n标题：${promptEntry.title}\\n前提：${promptEntry.premise || '沿用已经发生的正文自然继续。'}`,
                storyTimelinePrompt(promptEntry, current),
                buildBranchWorldPrompt(promptEntry.branch?.world, promptEntry.branchWorldStatusTags, (worldTriggerConfig || entry.branchWorldTriggerConfig)?.categories || [], (worldTriggerConfig || entry.branchWorldTriggerConfig)?.tags || []),
                buildBranchWorldReturnContext(promptEntry.branchWorldReturnNotes || [], !promptEntry.branch),
                summaries ? `### 常驻事件盒\\n${summaries}` : '',
                vectorRecall ? buildStoryArchiveMemoryEnvelope(vectorRecall) : '',
            ].filter(Boolean).join('\\n\\n');
            const miniTheaterReminder = buildStoryMiniTheaterReminder(effectivePreset.document, promptIdentityName, actors.map(actor => actor.name));
            const backstageAftermathReminder = buildStoryBackstageAftermathReminder(effectivePreset.document);
            const multiAffinityGuide = affinityEnabled ? buildStoryMultiAffinityGuide(actors.map(actor => ({ id: actor.id, name: actor.name }))) : '';
            const affinityAwarenessReminder = affinityInputs.map(item => buildStoryAffinityAwarenessReminder(item, item.characterName || '当前角色')).filter(Boolean).join('\\n\\n');
            const identityGuard = buildStoryIdentityGuard(effectivePreset.document, promptIdentityName, actors.map(actor => actor.name));
            const compilePayload = (
                actorContext: string,
                characterNames: string[],
                historyRecipientId?: string,
                publicHistoryOnly = false,
                instructionTarget?: StoryInstructionTarget,
            ) => {
                const resolvedInstructionTarget: StoryInstructionTarget = instructionTarget || (
                    historyRecipientId && actors.some(actor => actor.id === historyRecipientId)
                        ? { kind: 'actor', characterId: historyRecipientId }
                        : { kind: 'director' }
                );
                const scopedAffinityInputs = actors.length > 1
                    ? historyRecipientId
                        ? affinityInputs.filter(item => item.characterId === historyRecipientId
                            || (!item.characterId && item.characterName === characterNames[0]))
                        : []
                    : affinityInputs;
                const projectedInstruction = projectStoryTheaterUserInstruction(
                    promptEntry, modelText, instructionMetadataForTurn, resolvedInstructionTarget,
                ) ?? instructionFallback;
                const promptModelInput = appendStoryAffinityInputs(projectedInstruction, scopedAffinityInputs);
                const pendingTurn = { role: 'user' as const, content: buildStoryUserTurnContent(buildStoryTheaterUserInstructionEnvelope(promptModelInput), apiImageRefs) };
                const hasRestrictedParticipant = !!promptEntry.branch?.world && [
                    'user', ...actors.map(actor => actor.id),
                ].some(id => resolveBranchParticipantMemoryMode(promptEntry.branch?.world, id) !== 'retain');
                const recipientMode = historyRecipientId
                    ? resolveBranchParticipantMemoryMode(
                        promptEntry.branch?.world,
                        actors.some(actor => actor.id === historyRecipientId) ? historyRecipientId : 'user',
                    )
                    : 'retain';
                const authorizedHistoryRows = selectStoryTheaterPromptHistory(promptEntry, apiVisibleHistory, {
                    recipientCharacterId: historyRecipientId && actors.some(actor => actor.id === historyRecipientId)
                        ? historyRecipientId : undefined,
                    instructionTarget: resolvedInstructionTarget,
                    publicHistoryOnly,
                    recipientMemoryMode: recipientMode,
                    hasRestrictedParticipant,
                });
                // Actor requests receive only their selected owner-mounted books. The director
                // receives only the intersection selected and mounted by every actor.
                const promptBooks = selectStoryTheaterWorldbooksForPrompt(
                    worldbookOwners, selectedBooks, historyRecipientId, promptEntry.selectedWorldbookIds || [],
                );
                const historyMessages = buildStoryHistory(
                    authorizedHistoryRows,
                    !promptEntry.writesToCharacterMemory,
                    message => {
                        const stamp = message.role === 'assistant'
                            ? resolveStoryTheaterKnowledgeStamp(promptEntry, message.metadata)
                            : undefined;
                        const acquisitionLabel = stamp ? ({
                            participant: '亲自参与', seen: '亲眼看见', heard: '亲耳听见',
                            overheard: '旁听／偷听', reported: '被告知', inferred: '依据证据推断',
                        } as const)[stamp.acquisition] : '';
                        const tellerName = stamp?.tellerCharacterId
                            ? memoryActors.find(actor => actor.id === stamp.tellerCharacterId)?.name || stamp.tellerCharacterId
                            : '';
                        const assistantLabel = stamp
                            ? '知情记录（获取方式：' + acquisitionLabel + (tellerName ? '；告知者：' + tellerName : '') + '）'
                            : '未标注知情范围的剧场正文（不得据此推定角色已知）';
                        return '[' + (message.role === 'user'
                            ? promptIdentityName + '给出的推进（用户侧指令，不自动视为角色已知事实）'
                            : assistantLabel) + ']\\n';
                    },
                );
                let compiled!: ReturnType<typeof compileStoryPreset>;
                const payload = ContextBuilder.buildWorldbookRequest<StoryApiMessage>({
                    scene: 'apps.storyTheater',
                    books: promptBooks,
                    userName: promptIdentityName,
                    charName: characterNames.join('、'),
                    history: [...(effectivePreset.document.prompts.some(prompt => prompt.enabled && prompt.marker === 'history') ? historyMessages : []), pendingTurn],
                    render: slots => {
                        compiled = compileStoryPreset({
                            preset: effectivePreset,
                            userName: promptIdentityName,
                            characterNames,
                            historyMessages,
                            slots: {
                                actors: actorContext,
                                persona: [buildTheaterPersona(mask), maskMemoryContext].filter(Boolean).join('\\n\\n'),
                                scenario, worldBefore: slots.before, worldAfter: slots.after, history: '',
                            },
                        });
                        const promptAffinityGuide = actors.length > 1 && historyRecipientId
                            ? buildStoryMultiAffinityGuide([{ id: historyRecipientId, name: characterNames[0] || '当前角色' }])
                            : multiAffinityGuide;
                        const promptAffinityAwareness = actors.length > 1
                            ? historyRecipientId
                                ? affinityInputs.filter(item => item.characterId === historyRecipientId
                                    || (!item.characterId && item.characterName === characterNames[0]))
                                    .map(item => buildStoryAffinityAwarenessReminder(item, characterNames[0] || '当前角色')).filter(Boolean).join('\\n\\n')
                                : ''
                            : affinityAwarenessReminder;
                        const payloadBeforeTurn = [
                            ...compiled.messages,
                            ...(promptEntry.writesToCharacterMemory ? [{ role: 'system' as const, content: REAL_COMPANION_MEMORY_GUARD }] : []),
                            ...(backstageAftermathReminder ? [{ role: 'system' as const, content: backstageAftermathReminder }] : []),
                            ...(miniTheaterReminder ? [{ role: 'system' as const, content: miniTheaterReminder }] : []),
                            ...(promptAffinityGuide ? [{ role: 'system' as const, content: promptAffinityGuide }] : []),
                            ...(affinityEnabled ? [{ role: 'system' as const, content: RELATIONSHIP_TEXTURE_GUIDE }] : []),
                            ...(promptAffinityAwareness ? [{ role: 'system' as const, content: promptAffinityAwareness }] : []),
                            { role: 'system' as const, content: '角色知情边界：用户侧推进只是给生成模型的场景指令，不自动等于角色听见、看见或知道。只有明确公开或明确送达给该角色的信息，以及该角色实际获得的信息，才可视为其已知。旁观、在场、被提及、听闻和推断不得互相替代；不得从其他角色的私密草稿或私密记忆推断本角色已知。' },
                            { role: 'system' as const, content: identityGuard },
                            ...(isReroll ? [{ role: 'system' as const, content: STORY_REROLL_INSTRUCTION }] : []),
                        ];
                        const assembled = appendStoryUserTurn(payloadBeforeTurn, promptModelInput, compiled.assistantPrefill, promptEntry.forceUserLastMessage === true);
                        const pendingIndex = compiled.assistantPrefill && !promptEntry.forceUserLastMessage ? assembled.length - 2 : assembled.length - 1;
                        assembled[pendingIndex] = pendingTurn;
                        return assembled;
                    },
                });
                if (promptEntry.forceUserLastMessage && payload[payload.length - 1]?.role !== 'user') {
                    payload.push({ role: 'user', content: '请按以上要求继续本轮剧情。' });
                }
                return { payload, compiled };
            };

            let promptTokenCount = 0;
            let promptTokenCountExact = false;
            const updatePromptTokenCount = (reported: number) => {
                if (!Number.isFinite(reported) || reported < 0) return;
                promptTokenCount = Math.max(promptTokenCount, reported);
                promptTokenCountExact = true;
                setContextTokens(promptTokenCount);
                setContextTokensExact(true);
            };
            let generated: string;
            if (actors.length > 1) {
                const directorSlot = [
                    '你是本轮多角色剧情的总编排者，不是任何一位角色。',
                    '每位角色都在彼此隔离的上下文中独立生成了草稿。你只会看到这些草稿、公开剧情正文和公共场景设定，不会看到角色的私密记忆。',
                    '请整合为一段连贯、自然、可直接保存的剧情正文。保留各角色草稿中的关键行动与台词，避免重复；不要把某位角色未说出口的私密记忆转化为其他角色已知的信息。',
                    '角色之间只能依据公开正文、自己在草稿中明确表达的内容以及场景中明确发生的事互相知情。不要凭导演视角替角色补充知情。',
                    '只输出最终剧情正文，不要解释编排过程，不要输出 JSON。',
                ].join('\\n');
                const round = await generation.wait(runRoundRobinPipeline({
                    members: actors,
                    getMemberId: actor => actor.id,
                    prepareMember: async (actor, index) => {
                        const prepared = compilePayload(actorContextBlocks[index] || '', [actor.name], actor.id, false, { kind: 'actor', characterId: actor.id });
                        const lastUserIndex = prepared.payload.map(message => message.role).lastIndexOf('user');
                        prepared.payload.splice(lastUserIndex >= 0 ? lastUserIndex : prepared.payload.length, 0, {
                            role: 'system', content: MULTI_ACTOR_PUBLIC_DRAFT_GUARD,
                        });
                        return prepared;
                    },
                    requestDraft: async (actor, prepared) => {
                        const estimated = estimateStoryTokens(prepared.payload.map(message => message.role + '\\n' + (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))).join('\\n'));
                        if (!promptTokenCountExact) {
                            promptTokenCount = Math.max(promptTokenCount, estimated);
                            setContextTokens(promptTokenCount);
                        }
                        const actorGenerated = await callCompletion(
                            generation, prepared.payload, prepared.compiled.settings,
                            updatePromptTokenCount, '剧情角色独立草稿：' + actor.name,
                        );
                        const prefill = prepared.compiled.assistantPrefill?.content || '';
                        const actorContent = prefill && !actorGenerated.startsWith(prefill) ? prefill + actorGenerated : actorGenerated;
                        const publicContent = extractStoryTheaterPublicDraft(actorContent);
                        return { actorId: actor.id, name: actor.name, content: publicContent, skipped: !publicContent };
                    },
                    onDraftError: (actor, error) => {
                        console.warn('[StoryTheater] actor draft failed', { actorId: actor.id, error });
                        addToast(actor.name + ' 独立草稿失败：' + (error instanceof Error ? error.message : String(error)), 'error');
                        return { actorId: actor.id, name: actor.name, content: '', skipped: true };
                    },
                    fallbackTimeline: drafts => drafts.filter(draft => !draft.skipped)
                        .map(draft => '【' + draft.name + '】\\n' + draft.content).join('\\n\\n'),
                    orchestrate: async drafts => {
                        const usableDrafts = drafts.filter(draft => !draft.skipped);
                        if (!usableDrafts.length) return { timeline: '', callbacks: [] };
                        const director = compilePayload(directorSlot, actors.map(actor => actor.name), undefined, true, { kind: 'director' });
                        const directorMessages = [...director.payload];
                        const lastUserIndex = directorMessages.map(message => message.role).lastIndexOf('user');
                        const draftBlock = '\\n\\n### 各角色独立草稿（仅导演可见）\\n'
                            + JSON.stringify(usableDrafts.map(draft => ({ character: draft.name, draft: draft.content })), null, 2)
                            + '\\n\\n请根据这些草稿与公开剧情，输出唯一连贯的最终正文。';
                        if (lastUserIndex >= 0) {
                            const lastContent = directorMessages[lastUserIndex].content;
                            directorMessages[lastUserIndex] = {
                                ...directorMessages[lastUserIndex],
                                content: Array.isArray(lastContent)
                                    ? [...lastContent, { type: 'text', text: draftBlock }]
                                    : String(lastContent || '') + draftBlock,
                            };
                        } else {
                            directorMessages.push({ role: 'user', content: draftBlock });
                        }
                        const estimated = estimateStoryTokens(directorMessages.map(message => message.role + '\\n' + (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))).join('\\n'));
                        if (!promptTokenCountExact) {
                            promptTokenCount = Math.max(promptTokenCount, estimated);
                            setContextTokens(promptTokenCount);
                        }
                        const directorGenerated = await callCompletion(
                            generation, directorMessages, director.compiled.settings,
                            updatePromptTokenCount, '剧情总编排',
                        );
                        const prefill = director.compiled.assistantPrefill?.content || '';
                        const finalContent = prefill && !directorGenerated.startsWith(prefill)
                            ? prefill + directorGenerated
                            : directorGenerated;
                        return { timeline: finalContent.trim(), callbacks: [] };
                    },
                    onOrchestrationError: (error, _drafts, fallback) => {
                        console.warn('[StoryTheater] multi-actor orchestration failed', error);
                        addToast('多角色剧情编排失败，已改为按角色草稿顺序拼接。', 'error');
                        return { timeline: fallback, callbacks: [] };
                    },
                    signal: generation.signal,
                }));
                throwIfAborted(generation.signal);
                generated = round.timeline;
                if (!generated.trim()) throw new Error('本轮所有角色的独立草稿均未能生成，请检查角色模型配置后重试。');
            } else {
                const singleRecipientId = actors.length === 1 ? actors[0].id : mask.characterId || undefined;
                const single = compilePayload(actorContextBlocks[0] || '', actors.map(actor => actor.name), singleRecipientId, actors.length === 0, singleInstructionTarget);
                promptTokenCount = estimateStoryTokens(single.payload.map(message => message.role + '\\n' + (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))).join('\\n'));
                setContextTokens(promptTokenCount);
                setContextTokensExact(false);
                const singleGenerated = await callCompletion(
                    generation, single.payload, single.compiled.settings,
                    reported => {
                        promptTokenCount = reported;
                        promptTokenCountExact = true;
                        setContextTokens(reported);
                        setContextTokensExact(true);
                    },
                    isReroll ? '重随剧情见面' : assistantOpening ? '剧情见面开场' : '剧情见面生成',
                );
                const prefill = single.compiled.assistantPrefill?.content || '';
                generated = prefill && !singleGenerated.startsWith(prefill) ? prefill + singleGenerated : singleGenerated;
            }
            generation.finish(true);
            setCanStop(false);
            const rawContent = generated;
            const stateParsed = promptEntry.branch?.world
                ? extractBranchStateUpdates(rawContent)
                : { content: rawContent, updates: { add: [], resolve: [] } };
            const worldControlParsed = promptEntry.branch?.world
                ? extractStoryWorldControl(stateParsed.content)
                : { content: stateParsed.content, control: undefined };
            // 关系绝对值要承接最近一轮，即使那轮刚被折叠进事件盒，也不能回退到 50。
            const previousAssistantContent = [...history].reverse().find(message => message.role === 'assistant')?.content || '';
            const content = affinityEnabled
                ? reconcileStoryAffinityScores(
                    worldControlParsed.content,
                    previousAssistantContent,
                    affinityInputs,
                    actors.map(actor => ({ id: actor.id, name: actor.name })),
                )
                : worldControlParsed.content;
            const replyMetadata = {
                theaterPromptTokens: promptTokenCount,
                theaterPromptTokensExact: promptTokenCountExact,
                ...knowledgeScopeMetadata,
                ...(affinityInputs.length > 0 ? { theaterAffinityInputs: affinityInputs } : {}),
            };
            let replyMessageId: number;
            const previousReplyRevision = isReroll && rerollTarget
                ? (Number.isSafeInteger(rerollTarget.metadata?.theaterRevision)
                    ? Math.max(1, Number(rerollTarget.metadata?.theaterRevision)) : 1)
                : undefined;
            if (isReroll && rerollTarget) {
                if (mirrorArchived(rerollTarget, promptEntry)) throw new Error('这条回复已进入记忆归档，请刷新后查看');
                await replaceStoryTheaterReply(rerollTarget, content, replyMetadata, promptEntry);
                replyMessageId = rerollTarget.id;
            } else {
                replyMessageId = await saveCentralAndMirrors('assistant', content, replyMetadata);
            }
            // Branch state is derived from a specific assistant reply revision.
            // A reroll first reverses only the previous revision's additions/resolutions,
            // then applies the new revision; unrelated and user-authored tags survive.
            if (promptEntry.branch?.world
                && (stateParsed.updates.add.length || stateParsed.updates.resolve.length || isReroll)) {
                const nextStatuses = applyBranchStateUpdates(
                    promptEntry.branchWorldStatusTags || [],
                    stateParsed.updates,
                    statusParticipants,
                    Date.now(),
                    {
                        messageId: replyMessageId,
                        revision: previousReplyRevision === undefined ? 1 : previousReplyRevision + 1,
                        ...(previousReplyRevision !== undefined ? { supersedesRevision: previousReplyRevision } : {}),
                    },
                );
                if (JSON.stringify(nextStatuses) !== JSON.stringify(promptEntry.branchWorldStatusTags || [])) {
                    await onEntryChange({ ...promptEntry, branchWorldStatusTags: nextStatuses, updatedAt: Date.now() });
                }
            }
            if (worldControlParsed.control?.action === 'end'
                && (promptEntry.branch?.world?.endControl === 'character' || promptEntry.branch?.world?.endControl === 'either')
                && onReturnToMainline) {
                if (promptEntry.branch.world.exitCarryover === 'review') {
                    setReturnSummaryDraft(worldControlParsed.control.summary || '');
                    setShowReturnReview(true);
                    addToast('角色提出结束这个分支世界，请确认要带回主线的内容', 'info');
                } else {
                    addToast('角色已经结束分支世界，正在返回主线', 'info');
                    await onReturnToMainline(promptEntry, '');
                }
            }
            if (!isContinueTurn) setInput('');
            setAffinityDrafts({});
            setShowAffinityInput(false);
            await loadMessages();
            if (entry.writesToCharacterMemory) void applyActorMemoryPipeline();
            else void archiveIfNeeded(promptEntry);
        } catch (error: any) {
            if (generation.signal.aborted) {
                // 已发出的推进留在楼层里。清掉输入框中的副本，让用户只需写补充内容。
                if (savedInput) setInput(current => current === input ? '' : current);
                return;
            }
            generation.finish(false);
            console.error('[StoryTheater] send failed', error);
            const message = String(error?.message || error);
            const isOpaqueBrowserFailure = /load failed|failed to fetch|networkerror|network request failed/i.test(message);
            addToast(
                isOpaqueBrowserFailure
                    ? '剧情请求被上游/网关断开，浏览器读不到真实错误。若陪伴原版同 API 正常，可在剧情设置尝试“不发送高级采样参数”或“400 兼容模式”；请求差异已写入 Network 日志，请勿连续重发。'
                    : message.includes('API Error 400') && isStoryUserLastCompatibilityError(message) && !entry.forceUserLastMessage
                    ? '剧情续写失败：API 400。若日志提示最后一条必须是 user，可在右上角设置开启“400 兼容模式”；更建议更换模型。'
                    : `剧情续写失败：${message}`,
                'error',
            );
        } finally {
            generationRef.current = null;
            setCanStop(false);
            sendLock.current = false;
            setSending(false);
            setRerollingId(null);
        }
    }, [canStart, actors, addToast, affinityDrafts, affinityEnabled, applyActorMemoryPipeline, archiveIfNeeded, buildActorContext, buildActorContexts, buildMaskMemoryContext, callCompletion, compassTrigger, effectivePreset, entry, familyEntries, ignoredCompassTriggerText, independentRecall, input, selectedImages, knowledgeScopeMetadata, instructionAudienceMetadata, instructionAudience, instructionRecipients, loadMessages, mask, memoryActors, onEntryChange, onReturnToMainline, promptIdentityName, saveCentralAndMirrors, selectedBooks, statusParticipants, threadId, worldbookOwners, worldTriggerConfig]);

    const archivedCount = messages.filter(message => mirrorArchived(message, entry)).length;
    const floorCountLabel = historyState === 'failed' ? '楼层读取失败' : historyState === 'loading' ? '正在读取楼层'
        : `共 ${messages.length} 层` + (entry.writesToCharacterMemory ? '' : ` · ${messages.length - archivedCount} 层未归档`);
    const vectorArchiveDue = historyState === 'ready' && !entry.writesToCharacterMemory && entry.archiveMode !== 'manual' &&
        entry.archiveStrategy === 'vector' && !entry.pendingArchiveReview && messages.length - archivedCount >= entry.archiveAfter;
    const vectorBatchReady = vectorArchiveDue && selectStoryArchiveBatch(
        messages.filter(message => !message.metadata?.theaterArchived), entry.archiveAfter, entry.archiveKeepRecent ?? 5,
    ).length > 0;
    const archiveNow = () => {
        if (!vectorBatchReady || sessionBusy || sendLock.current || archiveLock.current) return;
        trackEvent('手动触发剧情向量归档', { 入口: archiveError ? '重试归档' : '立即归档' });
        failedArchiveThisTurn.current = false;
        setMemoryStatus('正在检查待归档的剧情…');
        void archiveIfNeeded();
    };
    const confirmReroll = useCallback(async (target: Message) => {
        if (sendLock.current) return;
        const ok = await requestConfirm({
            title: '换一种写法重写这一层？',
            message: '将替换当前最新的剧情正文并重新生成，本次会重新发起一次 API 请求。',
            confirmText: '重新生成',
            variant: 'warning',
        });
        if (ok) void send(target);
    }, [requestConfirm, send]);
    const pendingRetryInput = getPendingStoryRetryInput(messages);
    const canWriteOpening = historyState === 'ready' && messages.length === 0 && entry.openingMode === 'assistant';
    const filledAffinityActorIds = actors.filter(actor => {
        const draft = affinityDrafts[actor.id];
        return Boolean(draft && (draft.delta !== 0 || draft.reason.trim()));
    }).map(actor => actor.id);
    const selectedAffinityActor = actors.find(actor => actor.id === selectedAffinityActorId) || actors[0];
    const selectedAffinityDraft = selectedAffinityActor ? (affinityDrafts[selectedAffinityActor.id] || EMPTY_AFFINITY_DRAFT) : EMPTY_AFFINITY_DRAFT;
    const latestStoryMessage = [...messages].reverse().find(message => message.metadata?.source === 'story_theater' && !message.groupId);
    const realityRecordTime = latestStoryMessage && Number.isFinite(latestStoryMessage.timestamp)
        ? new Date(latestStoryMessage.timestamp).toLocaleString()
        : '暂无记录';
    const storyTimeLabel = currentStoryAnchor(entry, messages) || '未标注';
    const worldNameLabel = entry.branch?.world?.worldName || entry.branch?.name || '主线';
    const worldStatusLabel = entry.branch?.world?.status === 'paused'
        ? '已暂停'
        : entry.branch?.world?.status === 'returned'
            ? '已返回'
            : entry.branch?.world?.status === 'active'
                ? '进行中'
                : entry.branch ? '分支' : '主线';

    return <div className='relative h-full w-full flex flex-col bg-stone-100 text-slate-800'>
        <header className='meeting-story-header story-safe-header shrink-0 bg-stone-100/95 backdrop-blur border-b border-slate-200 z-10'>
            <div className='h-16 px-4 flex items-center gap-3'>
                <button onClick={onBack} className='w-9 h-9 rounded-full grid place-items-center'><ArrowLeft size={20} /></button>
                <div className='min-w-0 flex-1'><div className='text-[9px] tracking-[.24em] uppercase font-bold text-violet-500'>Story theater</div><h1 className='font-serif font-semibold truncate'>{entry.title}</h1></div>
                {onOpenArchives && <button disabled={sending||!!memoryStatus} onClick={onOpenArchives} className='w-9 h-9 rounded-full grid place-items-center text-violet-600 disabled:opacity-30' title='查看事件盒与转化记忆' aria-label='查看事件盒与转化记忆'><Archive size={18} /></button>}
                {onOpenPlotSearch && <button type='button' onClick={onOpenPlotSearch} className='w-9 h-9 rounded-full grid place-items-center text-violet-600' title='剧情关键词搜索' aria-label='剧情关键词搜索'><MagnifyingGlass size={18} /></button>}
                {onOpenVectorMemory && <button onClick={onOpenVectorMemory} className='w-9 h-9 rounded-full grid place-items-center text-violet-600' title='本剧情向量记忆' aria-label='本剧情向量记忆'><Database size={18} /></button>}
                <button disabled={exporting || messages.length === 0} onClick={() => void exportStory()} className='w-9 h-9 rounded-full grid place-items-center text-violet-600 disabled:opacity-30' title='导出全部剧情原文' aria-label='导出全部剧情原文'>{exporting ? <SpinnerGap size={18} className='animate-spin' /> : <DownloadSimple size={18} />}</button>
                <StoryAppearanceButton />
                {entry.branch?.world && onReturnToMainline && <button type='button' onClick={() => { setReturnSummaryDraft(''); setStructuredCarryoverEnabled(false); setCarryoverMessageIds([]); setCarryoverHolderId(entry.characterIds[0] || actors[0]?.id || ''); setCarryoverKind('experience'); setCarryoverTiming('on_return'); setShowReturnReview(true); }} className='w-9 h-9 rounded-full grid place-items-center text-amber-700' title='结束分支并返回主线' aria-label='结束分支并返回主线'><Compass size={18} /></button>}
                <button aria-label='剧情设置' disabled={sending || !!memoryStatus} onClick={() => { if (!sendLock.current && !archiveLock.current) onEdit(); }} className='w-9 h-9 rounded-full grid place-items-center'><GearSix size={19} /></button>
            </div>
            <details className='group'>
                <summary className='meeting-story-summary list-none cursor-pointer px-5 pb-3 flex items-center gap-3'>
                    <span className='flex -space-x-1.5 shrink-0'>{mask.avatar ? <TokenImg value={mask.avatar} alt='' className='w-7 h-7 rounded-full object-cover border-2 border-stone-100 relative z-10' /> : <span className='w-7 h-7 rounded-full bg-violet-100 text-violet-700 border-2 border-stone-100 grid place-items-center text-[9px] font-bold relative z-10'>{mask.name.slice(0, 1)}</span>}{actors.slice(0, 2).map(actor => <TokenImg key={actor.id} value={actor.avatar} alt='' className='w-7 h-7 rounded-full object-cover border-2 border-stone-100' />)}</span>
                    <span className='min-w-0 flex-1'><strong className='meeting-story-label block truncate text-[11px] text-slate-700'>{youLabel} · 角色：{actors.map(actor => actor.name).join('、')}</strong><span className='meeting-story-meta block mt-0.5 truncate text-[9px] text-slate-400'>{entry.writesToCharacterMemory ? '真实时间陪伴' : '虚构剧场'} · {floorCountLabel}{activeMiniTheater ? ` · ${activeMiniTheater.name.replace(/^\S+小剧场[｜·]?\s*/, '')}` : ''}</span></span>
                    <span className='meeting-story-meta shrink-0 text-[9px] font-bold text-slate-400' title={displayedTokenInfo.exact ? '本轮实际使用的完整上下文' : '按本轮完整上下文估算'}>{displayedTokenInfo.count > 0 ? `${(displayedTokenInfo.count / 1000).toFixed(displayedTokenInfo.count >= 10000 ? 0 : 1)}k` : '—'}</span>
                    <CaretDown size={13} className='shrink-0 text-slate-400 transition-transform group-open:rotate-180' />
                </summary>
                <div className='mx-5 mb-3 pt-3 border-t border-slate-200 grid grid-cols-2 gap-x-6 gap-y-3 text-[10px]'>
                    <div><span className='block text-[8px] font-bold text-slate-400'>你</span><span className='block mt-1 truncate text-slate-600'>{mask.selection.type === 'user' ? '本人' : mask.name}</span></div>
                    <div><span className='block text-[8px] font-bold text-slate-400'>记忆方式</span><span className='block mt-1 truncate text-slate-600'>{entry.writesToCharacterMemory ? '写入角色记忆' : entry.archiveStrategy === 'summary' ? '独立事件盒' : '独立向量分区'}</span></div>
                    <div><span className='block text-[8px] font-bold text-slate-400'>结尾模块</span><span className='block mt-1 truncate text-slate-600'>{activeMiniTheater?.name || '未启用小剧场'}</span></div>
                    <div><span className='block text-[8px] font-bold text-slate-400'>完整上下文</span><span className='block mt-1 truncate text-slate-600'>{displayedTokenInfo.count > 0 ? `${sending ? '本轮' : '上轮'}${displayedTokenInfo.exact ? '使用' : '估算'} ${displayedTokenInfo.count.toLocaleString()} tokens` : '推进时统计全部内容'}</span></div>
                    <div><span className='block text-[8px] font-bold text-slate-400'>API 兼容</span><span className={`block mt-1 truncate ${entry.forceUserLastMessage ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{entry.forceUserLastMessage ? '400 兼容模式' : '原生预填（推荐）'}</span></div>
                    <div><span className='block text-[8px] font-bold text-slate-400'>采样参数</span><span className={`block mt-1 truncate ${entry.omitSamplingParams ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{entry.omitSamplingParams ? '不发送高级参数' : '完整发送预设参数'}</span></div>
                </div>
            </details>
            {!entry.writesToCharacterMemory && onOpenTimeline && <nav aria-label='剧情分支' className='flex items-center gap-3 px-5 border-t border-slate-200'>
                <button type='button' disabled={sessionBusy} onClick={() => onOpenTimeline()} className='flex min-w-0 min-h-11 flex-1 items-center gap-2 text-xs text-violet-700 disabled:opacity-40'>
                    <ArrowBendDownRight size={16} /><strong className='shrink-0'>分支时间轴</strong><span className='truncate text-slate-500'>{entry.branch?.name || '主线'}</span>
                </button>
                {entry.pendingArchiveReview && <button type='button' disabled={sessionBusy} onClick={onOpenArchiveReview} className='min-h-11 shrink-0 text-xs font-semibold text-violet-700 disabled:opacity-40'>校对归档（{entry.pendingArchiveReview.items.length}）</button>}
            </nav>}
        </header>
        <div data-testid='story-time-status' aria-label='当前世界线状态' className='shrink-0 border-b border-slate-200 bg-white/80 px-4 py-2 text-[10px] text-slate-600'>
            <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
                <span className='font-semibold text-slate-700'>世界：{worldNameLabel}</span>
                <span>状态：{worldStatusLabel}</span>
                <span>现实记录时间：{realityRecordTime}</span>
                <span>剧情时间：{storyTimeLabel}</span>
            </div>
        </div>

        <main className='meeting-reading-page story-page-scroll flex-1 overflow-y-auto px-5 py-7'>
            <div className='max-w-2xl mx-auto'>
                {historyState === 'failed' ? <div role='alert' className='mb-5 flex items-center justify-between gap-3 text-sm'>
                    <span>暂时读不到本剧情的楼层。</span>
                    <button type='button' onClick={reloadHistory} className='min-h-11 shrink-0 text-violet-700'>重新读取楼层</button>
                </div> : historyState === 'loading' ? <p role='status' className='mb-5 text-xs'>正在读取剧情楼层…</p> : messages.length === 0 ? <section className='py-10 border-y border-slate-200'>
                    <div className='text-[9px] tracking-[.25em] uppercase font-bold text-violet-500'>Opening note</div>
                    <h2 className='mt-3 text-3xl font-serif font-semibold leading-tight'>{entry.title}</h2>
                    <p className='mt-5 text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{entry.premise || (canWriteOpening ? '人物与世界已经就位，可以让故事先写下第一幕。' : '写下第一句话，让人物走进这座只属于本条剧情的剧场。')}</p>
                    <p className='mt-6 text-[10px] text-slate-400'>{canWriteOpening ? '输入框留空，点击推进即可开场' : '这一幕由你先落笔'}</p>
                </section> : entry.writesToCharacterMemory && <div className='mb-8 py-3 border-y border-amber-200 text-center text-[11px] text-amber-700'>和朋友们已经分别相处了一段时间……</div>}

                {pageCount > 1 && <StoryPagination className='mb-4' page={messagePage} pageCount={pageCount} onChange={setMessagePage} />}
                {pageArchivedIds.length > 0 && <div className='mb-7 px-1 flex items-center justify-between gap-3 text-[9px] text-slate-400'><span>本页共 {pageArchivedIds.length} 条已归档原文 · 点击可展开查看</span><button onClick={togglePageArchives} className='shrink-0 px-3 py-1.5 rounded-full bg-white border border-slate-200 font-bold text-violet-600'>{allPageArchivesExpanded ? '全部收起' : '全部展开'}</button></div>}

                <div className='space-y-8'>
                    {pageMessages.map(message => {
                        const archived = mirrorArchived(message, entry);
                        if (archived) {
                            const archiveLabel = entry.writesToCharacterMemory
                                ? '已作为正常记忆归档'
                                : message.metadata?.theaterArchiveStrategy === 'vector'
                                    ? '已存入本剧情专属记忆'
                                    : '已收进剧场事件盒';
                            const isExpanded = expandedArchivedIds.has(message.id);
                            return <details id={`story-floor-${message.id}`} key={message.id} {...pressHandlersFor(message)} open={isExpanded} onToggle={event => setArchiveExpanded(message.id, event.currentTarget.open)} className='group border-y border-slate-200'>
                                <summary data-story-archive-summary='' onClick={event => { if (suppressNextSummaryClickRef.current) { suppressNextSummaryClickRef.current = false; event.preventDefault(); } }} className='list-none cursor-pointer select-none [-webkit-touch-callout:none] py-3 flex items-center gap-3 text-slate-400 [&::-webkit-details-marker]:hidden'>
                                    <Archive size={13} className='shrink-0' />
                                    <span className='min-w-0 flex-1'>
                                        <strong className='block text-[10px] font-semibold tracking-wide'>{archiveLabel}</strong>
                                        <span className='block mt-0.5 text-[9px]'>{message.role === 'user' ? '你的推进' : '剧场正文'} · 展开查看原文</span>
                                    </span>
                                    <CaretDown size={14} className='shrink-0 transition-transform group-open:rotate-180' />
                                </summary>
                                {isExpanded && <div className='pb-5 pl-7'>
                                    {message.role === 'user'
                                        ? message.type === 'image'
                                            ? <ChatImage value={String(message.content || '')} selectionMode={false} />
                                            : <p className='text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{message.content}</p>
                                        : <StoryOutput content={message.content} affinityInputs={affinityInputsFromMessage(message, actors)} />}
                                    <div className='mt-3 flex justify-end'>
                                        <button type='button' disabled={sessionBusy} onClick={() => setMessageMenu(message)} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-[10px] font-bold text-slate-500 disabled:opacity-40'>操作这一层</button>
                                    </div>
                                </div>}
                            </details>;
                        }
                        if (message.role === 'user') return <section id={`story-floor-${message.id}`} key={message.id} {...pressHandlersFor(message)} className='meeting-user-turn pl-4 border-l-2 border-violet-300'><div className='meeting-user-label text-[9px] tracking-[.16em] font-bold text-violet-500'>{message.type === 'image' ? '你发送了图片' : '你写下'}</div>{message.type === 'image' ? <div className='mt-2'><ChatImage value={String(message.content || '')} selectionMode={false} /></div> : <p className='meeting-prose mt-2 text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{message.content}</p>}</section>;
                        const isLatest = message.id === messages[messages.length - 1]?.id;
                        return <article id={`story-floor-${message.id}`} key={message.id} {...pressHandlersFor(message)}><StoryOutput content={message.content} onChoose={choice => setInput(choice)} affinityInputs={affinityInputsFromMessage(message, actors)} />{isLatest && <div className='mt-4 flex items-center justify-end gap-2'><span className='w-1.5 h-1.5 rounded-full bg-violet-400' /><button disabled={sessionBusy} onClick={() => void confirmReroll(message)} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-[10px] font-bold text-slate-500 disabled:opacity-40'>{rerollingId === message.id ? <SpinnerGap size={12} className='animate-spin' /> : <ArrowClockwise size={12} />}换一种写法</button></div>}</article>;
                    })}
                </div>
                {pageCount > 1 && <StoryPagination className='mt-8' page={messagePage} pageCount={pageCount} onChange={setMessagePage} />}
                {archivedCount > 0 && <div className='mt-10 flex items-center justify-center gap-2 text-[9px] text-slate-400'><Archive size={13} />{archivedCount} 条旧内容已归档，仍会通过所选记忆方式参与续写</div>}
                <div ref={bottomRef} className='h-6' />
            </div>
        </main>

        <div className='story-quick-preset pointer-events-none absolute inset-x-0 z-20 px-4'>
            <div className='max-w-2xl mx-auto flex justify-end pr-2'>
                <button onClick={() => setShowQuickPreset(true)} className='pointer-events-auto w-11 h-11 rounded-xl bg-violet-600 text-white shadow-lg grid place-items-center active:scale-95 transition-transform' title='本剧情快速预设' aria-label='本剧情快速预设'><SlidersHorizontal size={19} weight='bold' /></button>
            </div>
        </div>

        <footer className='meeting-story-footer story-safe-footer shrink-0 px-4 pt-3 bg-stone-100/95 backdrop-blur border-t border-slate-200'>
            <div className='max-w-2xl mx-auto'>
                <AlbumPhotoPicker inputRef={storyImageInputRef} onImageSelect={(file, original) => setSelectedImages(current => [...current, { file, original }])} />
                {selectedImages.length > 0 && <div className='mb-2 flex flex-wrap gap-2'>{selectedImages.map((selected, index) => <div key={`${selected.file.name}-${selected.file.lastModified}-${index}`} className='flex max-w-full items-center gap-2 rounded-lg border border-violet-100 bg-white px-2.5 py-1.5 text-[9px] text-slate-600'><ImageIcon size={13} className='shrink-0 text-violet-500' /><span className='max-w-40 truncate'>{selected.file.name}{selected.original ? ' · 原图' : ' · 压缩'}</span><button type='button' disabled={sessionBusy} onClick={() => setSelectedImages(current => current.filter((_, i) => i !== index))} aria-label={`移除图片 ${selected.file.name}`} className='text-slate-400 hover:text-rose-500'>×</button></div>)}</div>}
                {vectorArchiveDue && !memoryStatus && <div className='meeting-story-note mb-2 flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-1.5'>
                    <span className='meeting-story-label max-h-[20vh] min-w-0 flex-1 overflow-y-auto break-words text-xs leading-5' role={archiveError && vectorBatchReady ? 'alert' : 'status'}>
                        {vectorBatchReady
                            ? archiveError ? `独立向量归档失败，原文已保留。${archiveError}` : '已达到独立向量归档层数。'
                            : '已达到归档层数。为保留最近的完整对话，等下一层再归档。'}
                    </span>
                    {vectorBatchReady && <button type='button' disabled={sessionBusy} onClick={archiveNow} className='min-h-11 shrink-0 text-xs font-semibold text-violet-700 disabled:opacity-40'>
                        {archiveError ? '重试归档' : '立即归档'}
                    </button>}
                </div>}
                {memoryStatus && <div className='mb-2 flex items-center gap-2 text-[10px] text-violet-600'><SpinnerGap size={13} className='animate-spin' />{memoryStatus}</div>}
                {!sending && !memoryStatus && !input.trim() && pendingRetryInput && <div className='mb-2 text-[10px] text-violet-600'>上次续写可能中断了，点击推进即可继续</div>}
                {!sending && !memoryStatus && canWriteOpening && <div className='mb-2 text-[10px] text-violet-600'>准备好了，点击推进让故事写下第一幕</div>}
                <div className='meeting-story-note mb-2 overflow-hidden rounded-2xl border border-slate-200 bg-white/80'>
                    <button type='button' aria-expanded={showInstructionAudience} onClick={() => setShowInstructionAudience(value => !value)} className='w-full px-3 py-2.5 flex items-center gap-2 text-left'>
                        <span className='min-w-0 flex-1'>
                            <strong className='block text-[10px] text-slate-700'>本轮幕后指令受众</strong>
                            <span className='block mt-0.5 truncate text-[9px] text-slate-500'>
                                {instructionAudience === 'all_participants'
                                    ? '全体角色与导演'
                                    : instructionAudience === 'director_only'
                                        ? '仅导演可见'
                                        : '指定角色 · ' + (instructionRecipients.filter(id => actors.some(actor => actor.id === id)).map(id => actors.find(actor => actor.id === id)?.name).filter(Boolean).join('、') || '尚未选择')}
                            </span>
                        </span>
                        <span className='text-[9px] font-bold text-slate-500'>{showInstructionAudience ? '收起' : '设置'}</span>
                    </button>
                    {showInstructionAudience && <div className='px-3 pb-3 border-t border-slate-200/70'>
                        <label className='block pt-3 text-[9px] font-bold text-slate-500'>谁能看到你本轮输入的幕后指令
                            <select value={instructionAudience} disabled={sessionBusy} onChange={event => setInstructionAudience(event.target.value as StoryInstructionAudience)} className='mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-medium text-slate-700'>
                                <option value='all_participants'>全体角色与导演</option>
                                <option value='selected_participants' disabled={actors.length === 0}>只给指定角色</option>
                                <option value='director_only' disabled={actors.length === 1}>仅导演（不发送给角色）</option>
                            </select>
                        </label>
                        {instructionAudience === 'selected_participants' && <div className='mt-3 rounded-xl bg-slate-50 p-2.5'>
                            <div className='mb-2 text-[9px] font-bold text-slate-600'>明确选择接收指令的角色</div>
                            <div className='grid grid-cols-2 gap-2'>
                                {actors.map(actor => <label key={actor.id} className='flex min-w-0 items-center gap-2 text-[10px] text-slate-700'>
                                    <input type='checkbox' disabled={sessionBusy} checked={instructionRecipients.includes(actor.id)} onChange={event => {
                                        const checked = event.target.checked;
                                        setInstructionRecipients(current => checked ? [...new Set([...current, actor.id])] : current.filter(id => id !== actor.id));
                                    }} />
                                    <span className='truncate'>{actor.name}</span>
                                </label>)}
                            </div>
                            {instructionRecipients.filter(id => actors.some(actor => actor.id === id)).length === 0 && <p className='mt-2 text-[9px] text-amber-700'>至少选择一位角色；否则不会把本轮指令发送给任何生成请求。</p>}
                        </div>}
                        <p className='mt-2 text-[9px] leading-relaxed text-slate-500'>这是用户侧元叙事指令的可见范围，不代表角色在剧情中已经知道这些内容。生成正文中的事实是否进入角色记忆，仍由下方“本轮角色知情范围”单独标记。</p>
                    </div>}
                </div>
                <div className='meeting-story-note mb-2 overflow-hidden rounded-2xl border border-slate-200 bg-white/80'>
                    <button type='button' aria-expanded={showKnowledgeScope} onClick={() => setShowKnowledgeScope(value => !value)} className='w-full px-3 py-2.5 flex items-center gap-2 text-left'>
                        <span className='min-w-0 flex-1'><strong className='block text-[10px] text-slate-700'>本轮角色知情范围</strong><span className='block mt-0.5 truncate text-[9px] text-slate-500'>{knowledgeAudience === 'unknown' ? '未指定 · 不推定任何角色知情' : knowledgeAudience === 'public_story' ? '公开剧情 · 全部角色' : '指定角色 · ' + (knowledgeRecipients.length ? knowledgeRecipients.map(id => memoryActors.find(actor => actor.id === id)?.name).filter(Boolean).join('、') : '尚未选择收件人')}</span></span>
                        <span className='text-[9px] font-bold text-slate-500'>{showKnowledgeScope ? '收起' : '设置'}</span>
                    </button>
                    {showKnowledgeScope && <div className='px-3 pb-3 border-t border-slate-200/70'>
                        <div className='pt-3 grid grid-cols-2 gap-2'>
                            <label className='block text-[9px] font-bold text-slate-500'>谁可以获得这条信息
                                <select value={knowledgeAudience} disabled={sessionBusy} onChange={event => setKnowledgeAudience(event.target.value as 'unknown' | 'public_story' | 'recipients')} className='mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-medium text-slate-700'>
                                    <option value='unknown'>未指定 · 不写入角色记忆</option>
                                    <option value='public_story'>公开给全部角色</option>
                                    <option value='recipients'>只给指定角色</option>
                                </select>
                            </label>
                            <label className='block text-[9px] font-bold text-slate-500'>信息如何获得
                                <select value={knowledgeAcquisition} disabled={sessionBusy || knowledgeAudience === 'unknown'} onChange={event => setKnowledgeAcquisition(event.target.value as 'participant' | 'seen' | 'heard' | 'overheard' | 'reported' | 'inferred')} className='mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-medium text-slate-700'>
                                    <option value='participant'>亲自参与</option>
                                    <option value='seen'>亲眼看见</option>
                                    <option value='heard'>亲耳听见</option>
                                    <option value='overheard'>旁听／偷听</option>
                                    <option value='reported'>被其他人告知</option>
                                    <option value='inferred'>依据证据推断</option>
                                </select>
                            </label>
                        </div>
                        {knowledgeAudience === 'recipients' && <div className='mt-3 rounded-xl bg-slate-50 p-2.5'>
                            <div className='mb-2 text-[9px] font-bold text-slate-600'>明确选择收件角色（不因在场或被提及而自动加入）</div>
                            <div className='grid grid-cols-2 gap-2'>{memoryActors.map(actor => <label key={actor.id} className='flex min-w-0 items-center gap-2 text-[10px] text-slate-700'><input type='checkbox' disabled={sessionBusy} checked={knowledgeRecipients.includes(actor.id)} onChange={event => { const checked = event.target.checked; setKnowledgeRecipients(current => checked ? [...new Set([...current, actor.id])] : current.filter(id => id !== actor.id)); }} /><span className='truncate'>{actor.name}</span></label>)}</div>
                            {knowledgeRecipients.filter(id => memoryActors.some(actor => actor.id === id)).length === 0 && <p className='mt-2 text-[9px] text-amber-700'>尚未选择收件角色；本轮不会创建角色知情镜像。</p>}
                        </div>}
                        {knowledgeAudience !== 'unknown' && knowledgeAcquisition === 'reported' && <label className='mt-3 block text-[9px] font-bold text-slate-500'>告知者（必填）
                            <select value={knowledgeTellerId} disabled={sessionBusy} onChange={event => setKnowledgeTellerId(event.target.value)} className='mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-medium text-slate-700'>
                                <option value=''>选择实际告知者</option>
                                {memoryActors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                            </select>
                        </label>}
                        {knowledgeAudience !== 'unknown' && knowledgeAcquisition === 'reported' && !memoryActors.some(actor => actor.id === knowledgeTellerId) && <p className='mt-2 text-[9px] text-amber-700'>请先选择实际告知者，否则不会建立“被告知”的知情记录。</p>}
                        <p className='mt-2 text-[9px] leading-4 text-slate-500'>在场、被提及、听说传闻不等于亲历或知情。未指定时，剧情原文仍会保存，但不会写入角色个人记忆，也不会在后续角色上下文中当作已知事实。</p>
                    </div>}
                </div>
                {affinityEnabled && <div className='meeting-story-note mb-2 overflow-hidden rounded-2xl border border-rose-200 bg-rose-50/70'>
                    <button type='button' aria-expanded={showAffinityInput} onClick={() => setShowAffinityInput(value => !value)} className='w-full px-3 py-2.5 flex items-center gap-2 text-left'>
                        <HeartStraight size={15} weight={filledAffinityActorIds.length > 0 ? 'fill' : 'regular'} className='text-rose-500' />
                        <span className='min-w-0 flex-1'><strong className='meeting-story-label block text-[10px] text-rose-800'>这轮关系备注 · 可选</strong><span className='meeting-story-meta block mt-0.5 truncate text-[9px] text-rose-500'>{filledAffinityActorIds.length > 0 ? `已填写 ${filledAffinityActorIds.length} 位：${actors.filter(actor => filledAffinityActorIds.includes(actor.id)).map(actor => actor.name).join('、')}` : '先选择角色，再分别填写你对 TA 的变化'}</span></span>
                        <span className='meeting-story-meta text-[9px] font-bold text-rose-500'>{showAffinityInput ? '收起' : '填写'}</span>
                    </button>
                    {showAffinityInput && <div className='px-3 pb-3 border-t border-rose-200/70'>
                        <div className='pt-3 flex gap-2 overflow-x-auto'>{actors.map(actor => { const filled = filledAffinityActorIds.includes(actor.id); const selected = selectedAffinityActor?.id === actor.id; return <button key={actor.id} type='button' onClick={() => setSelectedAffinityActorId(actor.id)} className={`shrink-0 px-2.5 py-2 rounded-xl flex items-center gap-2 border text-[10px] font-bold ${selected ? 'bg-white border-rose-300 text-rose-700' : 'border-transparent text-slate-500'}`}><TokenImg value={actor.avatar} alt='' className='w-6 h-6 rounded-full object-cover' /><span>{actor.name}</span><span className={`w-1.5 h-1.5 rounded-full ${filled ? 'bg-rose-500' : 'bg-slate-200'}`} /></button>; })}</div>
                        {selectedAffinityActor && <div className='mt-3 pt-3 border-t border-rose-200/70'>
                            <div className='flex items-center justify-between gap-3'><div><span className='block text-[9px] font-bold text-rose-700'>你 → {selectedAffinityActor.name}</span><span className='block mt-0.5 text-[8px] text-slate-400'>这一栏只改变你和这位角色的关系</span></div><button type='button' onClick={() => setAffinityDrafts(current => { const next = { ...current }; delete next[selectedAffinityActor.id]; return next; })} className='text-[9px] font-bold text-slate-400'>清空这位</button></div>
                            <div className='mt-3 flex items-center gap-3'><span className='text-[9px] font-bold text-rose-600'>变化</span><input disabled={sending} type='range' min={-10} max={10} step={1} value={selectedAffinityDraft.delta} onChange={event => patchAffinityDraft(selectedAffinityActor.id, { delta: Number(event.target.value) })} className='min-w-0 flex-1 accent-rose-500' /><strong className={`w-8 text-right text-xs ${selectedAffinityDraft.delta > 0 ? 'text-rose-600' : selectedAffinityDraft.delta < 0 ? 'text-slate-600' : 'text-slate-400'}`}>{selectedAffinityDraft.delta >= 0 ? '+' : ''}{selectedAffinityDraft.delta}</strong></div>
                            <input disabled={sending} maxLength={200} value={selectedAffinityDraft.reason} onChange={event => patchAffinityDraft(selectedAffinityActor.id, { reason: event.target.value })} placeholder={`为什么你对 ${selectedAffinityActor.name} 有这点变化？`} className='mt-2 w-full px-3 py-2.5 rounded-xl bg-white border border-rose-200 text-xs outline-none placeholder:text-slate-300' />
                            <div className='mt-2 grid grid-cols-2 p-1 rounded-xl bg-white border border-rose-200'><button type='button' disabled={sending} onClick={() => patchAffinityDraft(selectedAffinityActor.id, { awareness: 'unnoticed' })} className={`py-2 rounded-lg text-[9px] font-bold ${selectedAffinityDraft.awareness === 'unnoticed' ? 'bg-slate-100 text-slate-700' : 'text-slate-400'}`}><span className='inline-flex items-center gap-1'><EyeSlash size={12} />未察觉 · 只变氛围</span></button><button type='button' disabled={sending} onClick={() => patchAffinityDraft(selectedAffinityActor.id, { awareness: 'noticed' })} className={`py-2 rounded-lg text-[9px] font-bold ${selectedAffinityDraft.awareness === 'noticed' ? 'bg-violet-100 text-violet-700' : 'text-slate-400'}`}><span className='inline-flex items-center gap-1'><Eye size={12} />已察觉 · 完全透视</span></button></div>
                            <div className='mt-2 text-[9px] leading-4 text-rose-500'>可以继续点另一位角色填写；没有填写的角色本轮保持原关系。</div>
                        </div>}
                    </div>}
                </div>}
                <div className='meeting-story-composer flex items-end gap-2 p-2 rounded-2xl bg-white border border-slate-200 shadow-sm'>
                    <button type='button' onClick={() => storyImageInputRef.current?.click()} disabled={sessionBusy} title='添加图片' aria-label='添加图片' className='self-end grid h-11 w-10 shrink-0 place-items-center rounded-xl text-violet-600 disabled:opacity-30'><ImageIcon size={20} /></button>
                    <button type='button' onClick={() => void send(undefined, true)} disabled={sessionBusy || !canStart} className='self-end h-11 shrink-0 px-3 rounded-xl border border-violet-200 bg-violet-50 text-violet-700 text-xs font-bold active:scale-95 transition-transform disabled:opacity-30' title='本轮不主动行动，让剧情按当前预设继续' aria-label='继续当前剧情'>继续</button>
                    <textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void send(); } }} disabled={sessionBusy} rows={2} placeholder={pendingRetryInput ? '留空并点击推进，可继续上次中断' : canWriteOpening ? '也可以先写一句；留空推进则由故事开场' : '写下动作、对白、时间跳转，或你希望故事发生的事……'} className='meeting-story-input min-w-0 min-h-12 max-h-36 flex-1 px-2 py-2 bg-transparent text-sm leading-6 resize-none outline-none disabled:opacity-50' />
                    {canStop ? (
                        <button type='button' aria-label='停止生成' title='停止生成' onClick={() => {
                            if (!generationRef.current?.stop('停止')) return;
                            setCanStop(false);
                            addToast('已停止生成', 'info');
                        }} className='story-send-button self-end w-11 h-11 shrink-0 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center gap-1 active:scale-95'>
                            <span className='w-3 h-3 rounded-sm bg-current' aria-hidden='true' />
                            <span className='text-[10px] leading-none'>停止</span>
                        </button>
                    ) : (
                        <button onClick={() => void send()} disabled={sessionBusy || (!input.trim() && !pendingRetryInput && !canWriteOpening && selectedImages.length === 0)} title={selectedImages.length ? '发送图片并推进剧情' : !input.trim() && pendingRetryInput ? '继续上次中断' : canWriteOpening && !input.trim() ? '让故事先开场' : '推进'} className='story-send-button self-end w-11 h-11 shrink-0 rounded-xl bg-slate-900 text-white grid place-items-center disabled:opacity-30'>{sending ? <SpinnerGap size={18} className='animate-spin' /> : <PaperPlaneTilt size={18} weight='fill' />}</button>
                    )}
                </div>
                <div className='mt-2 text-center text-[9px] text-slate-400'>Ctrl / ⌘ + Enter 推进 · 长按楼层可编辑或删除</div>
            </div>
        </footer>
        {showQuickPreset && <StoryQuickPresetPanel
            document={effectivePreset.document}
            hasOverride={Boolean(entry.presetOverride)}
            onApply={async document => { await onEntryChange({ ...entry, presetOverride: document, updatedAt: Date.now() }); addToast('快捷预设已应用到本剧情', 'success'); }}
            onReset={async () => {
                const ok = await requestConfirm({ title: '重新载入预设？', message: '本剧情保存的预设和快捷选项将替换为预设库里的当前版本。剧情记录会保留。', confirmText: '重新载入' });
                if (!ok) return false;
                await onEntryChange({ ...entry, presetOverride: preset.builtIn ? preset.document : undefined, updatedAt: Date.now() });
                addToast('已重新载入预设', 'info');
                return true;
            }}
            onClose={() => setShowQuickPreset(false)}
        />}
        {messageMenu && <div className='fixed inset-0 z-[70] flex items-end bg-slate-900/25' onClick={() => setMessageMenu(null)}>
            <div className='story-safe-sheet w-full rounded-t-3xl bg-stone-100 px-5 pt-4 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='mx-auto mb-4 h-1 w-9 rounded-full bg-slate-300' />
                <div className='flex items-start justify-between gap-4'><div><div className='text-[9px] tracking-[.18em] font-bold text-violet-500'>{messageMenu.role === 'user' ? '你的推进' : '剧场正文'}{menuActionState?.kind === 'latest_summary_box' ? ` · 事件盒 ${menuActionState.boxNumber}` : menuActionState?.kind === 'locked_archived' ? ` · ${menuActionState.title}` : ''}</div><p className='mt-1 max-w-[75vw] truncate text-xs text-slate-500'>{messageMenu.content.replace(/<[^>]+>/g, ' ').trim()}</p></div><button onClick={() => setMessageMenu(null)} className='w-8 h-8 rounded-full grid place-items-center text-slate-400'><X size={16} /></button></div>
                {sessionBusy && <p className='mt-3 text-[10px] text-amber-700'>正在生成或整理剧情，请稍候再操作。</p>}
                {!entry.writesToCharacterMemory && menuActionState?.kind === 'active' && isStoryChatSyncSupported(messageMenu) && (
                    <div className='mt-4 border-y border-slate-200 py-3'>
                        <div className='mb-2 text-[10px] font-bold text-slate-600'>同步到手机聊天</div>
                        {actors.length > 0 ? actors.map(actor => (
                            <button key={actor.id} type='button' disabled={syncingStoryMessageId !== null}
                                onClick={() => void syncStoryFloorToPhone(messageMenu, actor.id)}
                                className='flex min-h-11 w-full items-center gap-3 text-left text-xs font-semibold text-violet-700 disabled:opacity-40'>
                                <span className='h-7 w-7 shrink-0 overflow-hidden rounded-full bg-white'><TokenImg value={actor.avatar} alt='' className='h-full w-full object-cover' /></span>
                                <span className='min-w-0 flex-1'>同步到 {actor.name}</span>
                                {syncingStoryMessageId === messageMenu.id ? <SpinnerGap size={13} className='animate-spin' /> : <ArrowBendDownRight size={15} />}
                            </button>
                        )) : <p className='text-[10px] text-slate-400'>这条剧情没有可用的角色聊天目标。</p>}
                        <p className='mt-1 text-[9px] leading-4 text-slate-400'>只会追加到所选角色的聊天记录，不会自动触发模型回复。文字和用户发送的图片可同步。</p>
                    </div>
                )}
                {!entry.writesToCharacterMemory && onOpenTimeline && <button type='button' disabled={sessionBusy} onClick={() => {
                    setMessageMenu(null);
                    onOpenTimeline(messageMenu.id);
                }} className='w-full min-h-11 flex items-center gap-3 text-left text-xs font-semibold text-violet-700 disabled:opacity-40'><ArrowBendDownRight size={17} />从这一层开分支</button>}
                {menuActionState?.kind === 'active' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { setEditingMessage(messageMenu); setEditDraft(messageMenu.content); setMessageMenu(null); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><PencilSimple size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>编辑这一层</strong><span className='block mt-0.5 text-[9px] text-slate-400'>{entry.writesToCharacterMemory ? '同步修改每位角色的陪伴记录' : '仅修改当前剧情内容'}</span></span></button>
                    <button disabled={sessionBusy} onClick={() => { setDeletingMessage(messageMenu); setMessageMenu(null); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-500 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除这一层</strong><span className='block mt-0.5 text-[9px] text-slate-400'>不会自动删除相邻的推进或正文</span></span></button>
                    {menuActionState.canDeleteFromHere && <button disabled={sessionBusy} onClick={() => { const target = messageMenu; const count = menuActionState.tailFloorCount; setMessageMenu(null); void confirmDeleteFromMessage(target, count); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-600 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除这一层及之后全部（共 {menuActionState.tailFloorCount} 层）</strong><span className='block mt-0.5 text-[9px] text-slate-400'>从这一层起往后回退，方便换个走向重新推进</span></span></button>}
                </div>}
                {menuActionState?.kind === 'latest_summary_box' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { const { archive, boxNumber, restorableFloorCount } = menuActionState; setMessageMenu(null); void confirmUnpackLatestBox(archive, boxNumber, restorableFloorCount); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Archive size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>拆开事件盒 {menuActionState.boxNumber}</strong><span className='block mt-0.5 text-[9px] text-slate-400'>移除事件盒摘要，将 {menuActionState.restorableFloorCount} 层原文恢复为普通正文以便删改或重写</span></span></button>
                    <button disabled={sessionBusy} onClick={() => { const { archive, boxNumber, tailFloorCount } = menuActionState; setMessageMenu(null); void confirmDeleteFromArchive(archive, boxNumber, tailFloorCount); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-600 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除事件盒 {menuActionState.boxNumber} 及之后全部（共 {menuActionState.tailFloorCount} 层）</strong><span className='block mt-0.5 text-[9px] text-slate-400'>移除该事件盒摘要，并一并删除这批原文及后续楼层</span></span></button>
                </div>}
                {menuActionState?.kind === 'trailing_orphan' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { const count = menuActionState.orphanFloorCount; setMessageMenu(null); void confirmRestoreOrphans(count); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Archive size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>恢复为普通楼层（共 {menuActionState.orphanFloorCount} 层）</strong><span className='block mt-0.5 text-[9px] text-slate-400'>这批原文没有关联的事件盒摘要，恢复后可编辑或删除</span></span></button>
                </div>}
                {menuActionState?.kind === 'locked_archived' && <div className='mt-4 mb-2 rounded-2xl border border-slate-200 bg-white p-4'>
                    <div className='text-xs font-semibold text-slate-700'>{menuActionState.title}</div>
                    <p className='mt-1.5 text-[11px] leading-5 text-slate-500'>{menuActionState.reason}</p>
                    {!entry.writesToCharacterMemory && menuActionState.shortcut === 'archives' && onOpenArchives && <button type='button' onClick={() => { setMessageMenu(null); onOpenArchives(); }} className='mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 border border-violet-200 text-[11px] font-bold text-violet-700'><Archive size={14} />打开剧情事件盒</button>}
                    {!entry.writesToCharacterMemory && menuActionState.shortcut === 'vector' && onOpenVectorMemory && <button type='button' onClick={() => { setMessageMenu(null); onOpenVectorMemory(); }} className='mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 border border-violet-200 text-[11px] font-bold text-violet-700'><Database size={14} />查看专属向量记忆</button>}
                </div>}
            </div>
        </div>}
        {editingMessage && <div className='fixed inset-0 z-[75] flex items-end overflow-y-auto overscroll-contain bg-slate-900/30' onClick={() => !mutatingMessage && setEditingMessage(null)}>
            <div className='story-safe-sheet story-keyboard-sheet flex max-h-full w-full flex-col overflow-y-auto overscroll-contain rounded-t-3xl bg-stone-100 px-5 pt-5 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='flex items-center justify-between'><div><div className='text-[9px] tracking-[.18em] font-bold text-violet-500'>编辑楼层</div><h2 className='mt-1 text-base font-semibold'>{editingMessage.role === 'user' ? '修改这次推进' : '修改这段正文'}</h2></div><button disabled={mutatingMessage} onClick={() => setEditingMessage(null)} className='w-9 h-9 rounded-full grid place-items-center text-slate-400 disabled:opacity-30'><X size={17} /></button></div>
                {editingMessage.role === 'assistant' && <p className='mt-3 text-[9px] leading-4 text-amber-700'>正文中的成对标签用于显示折叠卡片；修改文字时请保留标签完整，删改标签可能导致折叠区变为普通文字。</p>}
                <textarea autoFocus value={editDraft} onChange={event => setEditDraft(event.target.value)} className='mt-4 w-full min-h-48 max-h-[48vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-6 outline-none resize-y' />
                <button disabled={mutatingMessage || !editDraft.trim()} onClick={() => void saveMessageEdit()} className='mt-3 w-full h-12 rounded-2xl bg-slate-900 text-white text-xs font-bold disabled:opacity-30'>{mutatingMessage ? '正在同步…' : '保存这一层'}</button>
            </div>
        </div>}
        {deletingMessage && <div className='fixed inset-0 z-[75] flex items-end bg-slate-900/30' onClick={() => !mutatingMessage && setDeletingMessage(null)}>
            <div className='story-safe-sheet w-full rounded-t-3xl bg-stone-100 px-5 pt-5 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='text-[9px] tracking-[.18em] font-bold text-rose-500'>删除楼层</div><h2 className='mt-1 text-lg font-semibold'>只删除选中的这一层？</h2><p className='mt-3 text-[10px] leading-5 text-slate-500'>相邻楼层会保留。{entry.writesToCharacterMemory ? '尚未归档的角色陪伴记录会一并删除；已经整理进长期记忆的旧内容不受影响。' : '本剧情已生成的事件盒或归档记忆不受影响。'}</p>
                <div className='mt-5 grid grid-cols-2 gap-3'><button disabled={mutatingMessage} onClick={() => setDeletingMessage(null)} className='h-12 rounded-2xl border border-slate-200 bg-white text-xs font-bold text-slate-600 disabled:opacity-30'>取消</button><button disabled={mutatingMessage} onClick={() => void deleteStoryMessage()} className='h-12 rounded-2xl bg-rose-600 text-white text-xs font-bold disabled:opacity-30'>{mutatingMessage ? '正在删除…' : '确认删除'}</button></div>
            </div>
        </div>}
        {showReturnReview && entry.branch?.world && <div className='fixed inset-0 z-[88] flex items-end justify-center bg-slate-950/50 sm:items-center sm:p-5' onClick={() => !returningToMainline && setShowReturnReview(false)}>
            <section className='story-safe-sheet w-full max-w-lg rounded-t-3xl bg-stone-100 p-5 shadow-2xl sm:rounded-3xl' onClick={event => event.stopPropagation()}>
                <div className='text-[9px] font-bold uppercase tracking-[.2em] text-amber-700'>Return to mainline</div>
                <h2 className='mt-1 text-lg font-serif font-semibold'>结束「{entry.branch.world.worldName || entry.branch.name}」并返回主线？</h2>
                <p className='mt-2 text-[10px] leading-5 text-slate-500'>当前分支会被标记为已返回，原文和分支状态仍保留在世界索引中。主线不会自动继承分支身份。</p>
                {entry.branch.world.exitCarryover === 'review' && <>
                    <label className='mt-4 block text-[10px] font-bold text-slate-600'>本次返回说明（启用结构化模式时，也作为该条目的摘要）
                        <textarea value={returnSummaryDraft} onChange={event => setReturnSummaryDraft(event.target.value)} rows={3} placeholder='填写你明确希望主线保留的内容；留空表示不添加文字说明。' className='mt-1 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs leading-5'/>
                    </label>
                    <label className='mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[10px] font-semibold text-amber-950'>
                        <input type='checkbox' checked={structuredCarryoverEnabled} disabled={!entry.characterIds.some(id => actors.some(actor => actor.id === id)) || carryoverSourceMessages.length === 0} onChange={event => setStructuredCarryoverEnabled(event.target.checked)} className='mt-0.5 accent-amber-700'/>
                        <span><strong className='block'>启用逐条结构化记忆带回</strong><span className='mt-1 block font-normal leading-5 text-amber-900/80'>只有明确勾选、指定持有角色并选择来源原文的条目才会写入主线；未选择的分支内容不会自动继承。</span></span>
                    </label>
                    {structuredCarryoverEnabled && <div className='mt-3 space-y-3 rounded-xl border border-slate-200 bg-white p-3'>
                        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                            <label className='block text-[10px] font-semibold text-slate-600'>内容类别
                                <select value={carryoverKind} onChange={event => setCarryoverKind(event.target.value as CarryoverKind)} className='mt-1 w-full rounded-lg border border-slate-200 bg-stone-50 px-2 py-2 text-xs'>
                                    <option value='memory'>记忆</option>
                                    <option value='experience'>经历</option>
                                    <option value='ability'>能力</option>
                                    <option value='emotion'>情绪状态</option>
                                    <option value='relationship'>关系变化</option>
                                </select>
                            </label>
                            <label className='block text-[10px] font-semibold text-slate-600'>由哪位角色持有
                                <select value={carryoverHolderId} onChange={event => setCarryoverHolderId(event.target.value)} className='mt-1 w-full rounded-lg border border-slate-200 bg-stone-50 px-2 py-2 text-xs'>
                                    {actors.filter(actor => entry.characterIds.includes(actor.id)).map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                                </select>
                            </label>
                            <label className='block text-[10px] font-semibold text-slate-600 sm:col-span-2'>带回时机
                                <select value={carryoverTiming} onChange={event => setCarryoverTiming(event.target.value as CarryoverTiming)} className='mt-1 w-full rounded-lg border border-slate-200 bg-stone-50 px-2 py-2 text-xs'>
                                    <option value='on_return'>返回时写入主线记录</option>
                                    <option value='after_return_review'>返回后保留为待后续复核的记录（暂不注入角色记忆）</option>
                                </select>
                            </label>
                        </div>
                        <div>
                            <div className='text-[10px] font-semibold text-slate-700'>选择来源剧情原文（可多选）</div>
                            <p className='mt-1 text-[9px] leading-4 text-slate-400'>系统会保存所选消息编号和内容指纹，便于追溯来源。请只选择确实属于该角色的经历。</p>
                            <div className='mt-2 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-stone-50 p-2'>
                                {carryoverSourceMessages.length === 0
                                    ? <p className='py-3 text-center text-[10px] text-slate-400'>当前没有可选择的剧情原文。</p>
                                    : carryoverSourceMessages.map(message => <label key={message.id} className='flex items-start gap-2 rounded-md px-2 py-2 hover:bg-white'>
                                        <input type='checkbox' checked={carryoverMessageIds.includes(message.id)} onChange={event => setCarryoverMessageIds(current => event.target.checked ? Array.from(new Set([...current, message.id])) : current.filter(id => id !== message.id))} className='mt-0.5 accent-amber-700'/>
                                        <span className='min-w-0 text-[9px] leading-4 text-slate-600'><strong className='mr-1'>{message.role === 'user' ? '你' : message.role === 'assistant' ? '角色/旁白' : '系统'}</strong>{message.content.slice(0, 180)}{message.content.length > 180 ? '…' : ''}</span>
                                    </label>)}
                            </div>
                            <p className='mt-1 text-[9px] text-slate-400'>已选择 {carryoverMessageIds.filter(id => carryoverSourceMessages.some(message => message.id === id)).length} 条来源</p>
                        </div>
                    </div>}
                </>}
                <div className='mt-4 flex gap-2'><button type='button' disabled={returningToMainline} onClick={() => setShowReturnReview(false)} className='h-11 flex-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600'>继续留在世界中</button><button type='button' disabled={returningToMainline} onClick={() => void confirmReturnToMainline()} className='h-11 flex-1 rounded-xl bg-amber-600 text-xs font-bold text-white disabled:opacity-40'>{returningToMainline ? '正在返回…' : '结束并返回主线'}</button></div>
            </section>
        </div>}
        {compassTrigger && <CompassWizard
            promptText={compassTrigger.text}
            defaultKind={compassTrigger.kind}
            participants={[{ id: 'user', name: promptIdentityName }, ...actors.map(actor => ({ id: actor.id, name: actor.name }))]}
            busy={creatingBranchWorld}
            onCancel={() => { setIgnoredCompassTriggerText(compassTrigger.text); setCompassTrigger(null); }}
            onCreate={world => void createCompassBranch(world)}
        />}
        {confirmDialog}
    </div>;
};

export default StoryTheaterSession;
