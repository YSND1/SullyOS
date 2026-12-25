import type { Message, StoryTheaterEntry } from '../../types';

/**
 * Stable narrative-floor identity adapted from Storyhold's branch-lineage
 * verification. It deliberately does not infer shared history from similar
 * prose: inherited floors must carry an origin ID or belong to the root thread.
 */
export interface StoryFloorOrigin {
    originMessageId: number;
    originBranchId?: string;
    confidence: 'stable' | 'legacy_fallback';
}

export interface VerifiedStoryPrefix {
    verified: boolean;
    method: 'origin-identity' | 'unverified';
    parentBranchId: string;
    childBranchId: string;
    commonPrefixLength: number;
    parentPrefixEndId: number | null;
    childPrefixEndId: number | null;
    originKeys: string[];
}

const familyId = (entry: StoryTheaterEntry): string => entry.branch?.rootId || entry.id;

function validOriginId(value: unknown): value is number {
    return Number.isSafeInteger(value) && Number(value) > 0;
}

/** Returns a floor's stable first-origin identity, or a conservative legacy fallback. */
export function getStoryFloorOrigin(
    message: Pick<Message, 'id' | 'metadata'>,
    entry: StoryTheaterEntry,
): StoryFloorOrigin {
    const metadata = message.metadata;
    const markedMessageId = metadata?.theaterOriginMessageId;
    const markedBranchId = metadata?.theaterOriginBranchId;
    const explicitlyUncertain = metadata?.theaterOriginConfidence === 'legacy_fallback';

    if (!explicitlyUncertain && validOriginId(markedMessageId)) {
        return {
            originMessageId: markedMessageId,
            ...(typeof markedBranchId === 'string' && markedBranchId.trim()
                ? { originBranchId: markedBranchId.trim() }
                : {}),
            confidence: 'stable',
        };
    }

    // Original, non-branched threads are authoritative sources for their own
    // floors. An old branch without copied origin markers is not.
    if (!explicitlyUncertain && !entry.branch && validOriginId(message.id)) {
        return { originMessageId: message.id, originBranchId: entry.id, confidence: 'stable' };
    }

    return {
        originMessageId: validOriginId(markedMessageId) ? markedMessageId : message.id,
        ...(typeof markedBranchId === 'string' && markedBranchId.trim()
            ? { originBranchId: markedBranchId.trim() }
            : {}),
        confidence: 'legacy_fallback',
    };
}

/** A stable, comparable identity; legacy fallbacks intentionally have no key. */
export function storyFloorOriginKey(
    storyId: string,
    origin: StoryFloorOrigin,
): string | undefined {
    if (origin.confidence !== 'stable' || !origin.originBranchId || !validOriginId(origin.originMessageId)) {
        return undefined;
    }
    return JSON.stringify([storyId, origin.originBranchId, origin.originMessageId]);
}

/**
 * Verifies a child's inherited prefix against its actual parent using origin
 * identities. A similar-looking or legacy/unmarked prefix is not enough proof.
 * This is used by tests, migration and source-review tooling before treating
 * inherited floors as the same experience.
 */
export function findVerifiedStoryCommonPrefix(
    parentEntry: StoryTheaterEntry,
    childEntry: StoryTheaterEntry,
    parentMessages: Message[],
    childMessages: Message[],
): VerifiedStoryPrefix {
    const empty = (method: VerifiedStoryPrefix['method'] = 'unverified'): VerifiedStoryPrefix => ({
        verified: false,
        method,
        parentBranchId: parentEntry.id,
        childBranchId: childEntry.id,
        commonPrefixLength: 0,
        parentPrefixEndId: null,
        childPrefixEndId: null,
        originKeys: [],
    });
    if (childEntry.branch?.parentId !== parentEntry.id || familyId(parentEntry) !== familyId(childEntry)) {
        return empty();
    }

    const parent = [...parentMessages]
        .filter(message => !message.groupId && message.metadata?.source === 'story_theater'
            && (!message.metadata?.theaterId || message.metadata.theaterId === parentEntry.id))
        .sort((a, b) => a.id - b.id);
    const child = [...childMessages]
        .filter(message => !message.groupId && message.metadata?.source === 'story_theater'
            && (!message.metadata?.theaterId || message.metadata.theaterId === childEntry.id))
        .sort((a, b) => a.id - b.id);
    const max = Math.min(parent.length, child.length);
    const keys: string[] = [];
    let length = 0;

    while (length < max) {
        const parentOrigin = getStoryFloorOrigin(parent[length], parentEntry);
        const childOrigin = getStoryFloorOrigin(child[length], childEntry);
        const parentKey = storyFloorOriginKey(familyId(parentEntry), parentOrigin);
        const childKey = storyFloorOriginKey(familyId(childEntry), childOrigin);
        if (!parentKey || parentKey !== childKey) break;
        keys.push(parentKey);
        length++;
    }

    if (!length) return empty();
    return {
        verified: true,
        method: 'origin-identity',
        parentBranchId: parentEntry.id,
        childBranchId: childEntry.id,
        commonPrefixLength: length,
        parentPrefixEndId: parent[length - 1].id,
        childPrefixEndId: child[length - 1].id,
        originKeys: keys,
    };
}

/** True only when the source reference belongs to a proven shared prefix. */
export function sourceRefBelongsToVerifiedPrefix(
    source: { storyId: string; originBranchId?: string; originMessageId: number; originConfidence: 'stable' | 'legacy_fallback' },
    prefix: VerifiedStoryPrefix,
): boolean {
    if (!prefix.verified || source.originConfidence !== 'stable') return false;
    if (source.originBranchId !== prefix.parentBranchId
        && source.originBranchId !== prefix.childBranchId) return false;
    const key = JSON.stringify([source.storyId, source.originBranchId, source.originMessageId]);
    return prefix.originKeys.includes(key)
        || prefix.originKeys.some(item => {
            try {
                const parsed = JSON.parse(item);
                return parsed[0] === source.storyId
                    && parsed[2] === source.originMessageId;
            } catch { return false; }
        });
}
