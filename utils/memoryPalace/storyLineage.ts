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

    // Root-thread floors are original by definition. Child-branch floors must
    // carry the explicit stable marker written when they were created; legacy
    // child rows without provenance metadata may be inherited and stay fail-closed.
    if (!entry.branch && !explicitlyUncertain && !metadata?.theaterInheritedFloor && validOriginId(message.id)) {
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
        const parentKey = storyFloorOriginKey(parentEntry.memoryIdentity?.storyId || familyId(parentEntry), parentOrigin);
        const childKey = storyFloorOriginKey(childEntry.memoryIdentity?.storyId || familyId(childEntry), childOrigin);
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

/**
 * Stable idempotency key for a complete source window. The hash includes each
 * proven original-floor identity plus role/name/content, so copied common
 * history maps to the same key while edited or divergent text does not.
 * Legacy branches without verifiable origin IDs return undefined (quarantine).
 */
export function buildStorySourceBatchId(entry: StoryTheaterEntry, messages: Message[]): string | undefined {
    if (!Array.isArray(messages) || messages.length === 0) return undefined;
    const storyId = entry.memoryIdentity?.storyId || familyId(entry);
    const rows: string[] = [];
    for (const message of [...messages].sort((a, b) => a.id - b.id)) {
        if (message.groupId || message.metadata?.source !== 'story_theater'
            || (message.metadata?.theaterId && message.metadata.theaterId !== entry.id)) return undefined;
        const origin = getStoryFloorOrigin(message, entry);
        const key = storyFloorOriginKey(storyId, origin);
        if (!key) return undefined;
        const content = String(message.content || '').normalize('NFC').replace(/\r\n?/g, '\n');
        rows.push(JSON.stringify([key, message.role, content]));
    }
    const input = JSON.stringify([storyId, rows]);
    const hash = (seed: number) => {
        let value = seed >>> 0;
        for (let index = 0; index < input.length; index++) {
            value ^= input.charCodeAt(index);
            value = Math.imul(value, 16777619) >>> 0;
        }
        return value.toString(16).padStart(8, '0');
    };
    return `story-window-v1-${hash(2166136261)}${hash(0x9e3779b9)}`;
}

/**
 * True only when a persisted evidence reference points at an exact stable
 * origin floor retained by the branch at fork time. Legacy refs without an
 * origin branch are deliberately rejected; local message IDs are not comparable
 * across copied branches.
 */
export function sourceRefBelongsToOriginKeySet(
    source: { storyId: string; originBranchId?: string; originMessageId: number },
    allowedOriginKeys: readonly string[],
    originKeyStoryId: string = source.storyId,
): boolean {
    if (!source.storyId || !originKeyStoryId || !source.originBranchId?.trim() || !validOriginId(source.originMessageId)) return false;
    return allowedOriginKeys.includes(JSON.stringify([
        originKeyStoryId, source.originBranchId.trim(), source.originMessageId,
    ]));
}

/** Empty, incomplete, or mixed-prefix evidence never grants inherited visibility. */
export function sourceRefsBelongToOriginKeySet(
    sourceRefs: Array<{ storyId: string; originBranchId?: string; originMessageId: number }> | undefined,
    storyId: string,
    allowedOriginKeys: readonly string[],
    originKeyStoryId: string = storyId,
): boolean {
    return Array.isArray(sourceRefs) && sourceRefs.length > 0
        && sourceRefs.every(source => source.storyId === storyId
            && sourceRefBelongsToOriginKeySet(source, allowedOriginKeys, originKeyStoryId));
}

/** True only when the source reference belongs to a proven shared prefix. */
export function sourceRefBelongsToVerifiedPrefix(
    source: { storyId: string; originBranchId?: string; originMessageId: number; originConfidence: 'stable' | 'legacy_fallback' },
    prefix: VerifiedStoryPrefix,
): boolean {
    if (!prefix.verified || source.originConfidence !== 'stable' || !source.originBranchId) return false;
    const key = JSON.stringify([source.storyId, source.originBranchId, source.originMessageId]);
    return prefix.originKeys.includes(key);
}
