import type { Message, StoryTheaterEntry } from '../../types';
import type { MemorySourceRef } from './types';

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
