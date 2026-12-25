import type { Message, StoryTheaterEntry } from '../../types';
import type { MemorySourceRef, MemoryStoryScope } from './types';

/**
 * Build stable source references for one archived story range.
 *
 * This deliberately records both message time and story time. The former comes
 * from Message.timestamp and is immutable; the latter is a narrative label and
 * may be user-corrected without changing the recorded timestamp.
 */
export function buildStoryMemorySourceRefs(
    entry: StoryTheaterEntry,
    messages: Message[],
    resolvedStoryTimes: Map<number, string> = new Map(),
): MemorySourceRef[] {
    const storyId = entry.memoryIdentity?.storyId || entry.branch?.rootId || entry.id;
    const byMessage = new Map<string, MemorySourceRef>();

    for (const message of [...messages].sort((a, b) => a.id - b.id)) {
        if (message.groupId || message.metadata?.source !== 'story_theater') continue;
        if (message.metadata?.theaterId && message.metadata.theaterId !== entry.id) continue;
        if (!Number.isFinite(message.timestamp)) continue;

        const markedOriginId = message.metadata?.theaterOriginMessageId;
        const hasOriginIdMarker = Number.isSafeInteger(markedOriginId) && markedOriginId > 0;
        // A non-branched thread is the original source. An older branched thread
        // without markers is ambiguous, so keep a local fallback rather than guess.
        const explicitlyUncertain = message.metadata?.theaterOriginConfidence === 'legacy_fallback';
        const hasStableOrigin = (hasOriginIdMarker && !explicitlyUncertain) || (!hasOriginIdMarker && !entry.branch);
        const markedOriginBranchId = message.metadata?.theaterOriginBranchId;
        const originBranchId = typeof markedOriginBranchId === 'string' && markedOriginBranchId && !explicitlyUncertain
            ? markedOriginBranchId : !entry.branch ? entry.id : undefined;
        const explicitStoryTime = typeof message.metadata?.theaterStoryDate === 'string'
            ? message.metadata.theaterStoryDate.trim() : '';
        const inheritedStoryTime = resolvedStoryTimes.get(message.id)?.trim() || '';
        const storyTime = explicitStoryTime || inheritedStoryTime;
        const branchId = entry.id;
        const ref: MemorySourceRef = {
            kind: 'story_theater',
            storyId,
            ...(entry.memoryIdentity?.generationId ? { generationId: entry.memoryIdentity.generationId } : {}),
            branchId,
            messageId: message.id,
            originMessageId: hasOriginIdMarker ? markedOriginId : message.id,
            ...(originBranchId ? { originBranchId } : {}),
            originConfidence: hasStableOrigin ? 'stable' : 'legacy_fallback',
            recordedAt: message.timestamp,
            ...(storyTime ? {
                storyTime: {
                    label: storyTime,
                    confidence: explicitStoryTime ? 'explicit' : 'inherited',
                },
            } : {}),
        };
        byMessage.set(`${branchId}:${message.id}`, ref);
    }
    return [...byMessage.values()];
}


/**
 * Source references for real-time companion messages mirrored into a character's
 * chat thread. The original floor remains in Story Theater; the mirror only
 * supplies a pointer, dual-time metadata and the confirmed story scope.
 */
export function buildStoryMirrorMemorySourceRefs(
    messages: Message[],
    scope: MemoryStoryScope,
): MemorySourceRef[] {
    const refs = new Map<string, MemorySourceRef>();
    for (const message of messages) {
        const metadata = message.metadata;
        if (metadata?.source !== 'story_theater_memory') continue;
        if (metadata?.memoryStoryScope?.storyId !== scope.storyId
            || metadata?.memoryStoryScope?.generationId !== scope.generationId
            || metadata?.memoryStoryScope?.branchId !== scope.branchId) continue;
        const centralId = metadata?.theaterCentralId;
        if (!Number.isSafeInteger(centralId) || centralId <= 0 || !Number.isFinite(message.timestamp)) continue;

        const markedOriginId = metadata?.theaterOriginMessageId;
        const hasOriginMarker = Number.isSafeInteger(markedOriginId) && markedOriginId > 0;
        const originMessageId = hasOriginMarker ? markedOriginId : centralId;
        const originBranchId = typeof metadata?.theaterOriginBranchId === 'string' && metadata.theaterOriginBranchId
            ? metadata.theaterOriginBranchId : scope.branchId;
        const explicitStoryTime = typeof metadata?.theaterStoryDate === 'string' ? metadata.theaterStoryDate.trim() : '';
        const timelineTimestamp = metadata?.theaterTimelineTimestamp;
        const inheritedStoryTime = Number.isFinite(timelineTimestamp) && timelineTimestamp > 0
            ? new Date(timelineTimestamp).toLocaleDateString('zh-CN')
            : '';
        const storyTime = explicitStoryTime || inheritedStoryTime;
        const ref: MemorySourceRef = {
            kind: 'story_theater',
            storyId: scope.storyId,
            generationId: scope.generationId,
            branchId: scope.branchId,
            messageId: centralId,
            originMessageId,
            originBranchId,
            originConfidence: metadata?.theaterOriginConfidence === 'legacy_fallback' ? 'legacy_fallback' : 'stable',
            recordedAt: message.timestamp,
            ...(storyTime ? {
                storyTime: {
                    label: storyTime,
                    confidence: explicitStoryTime ? 'explicit' : 'inherited',
                },
            } : {}),
        };
        refs.set(`${scope.branchId}:${centralId}`, ref);
    }
    return [...refs.values()].sort((a, b) => a.messageId - b.messageId);
}
