import { describe, expect, it } from 'vitest';
import type { Message, StoryTheaterEntry } from '../../types';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../storyTheater';
import {
    auditLegacyStoryMirrorPairs, buildStoryMemorySourceRefs, buildStoryMirrorMemorySourceRefs,
    buildStorySourceRevisionSnapshot, isMemoryNodeSourceRevisionCurrent,
} from './storyProvenance';

const makeEntry = (id = 'source-root'): StoryTheaterEntry => ({
    ...createStoryTheaterDraft(100),
    id,
    title: '冬夜',
});

const makeMessage = (entry: StoryTheaterEntry, id: number, metadata: Record<string, unknown> = {}): Message => ({
    id,
    charId: storyTheaterThreadId(entry.id),
    role: 'assistant',
    type: 'text',
    timestamp: 1_700_000_000_000 + id,
    content: '原始剧情楼层',
    metadata: { source: 'story_theater', theaterId: entry.id, ...metadata },
});

describe('story memory provenance', () => {
    it('validates each source ref against the authoritative central message revision', () => {
        const entry = makeEntry('branch-a');
        const node = {
            storyScope: {
                storyId: 'source-root', generationId: 'generation-a', branchId: 'branch-a',
                confidence: 'user_confirmed' as const,
            },
            sourceRefs: [{
                kind: 'story_theater' as const, storyId: 'source-root', generationId: 'generation-a',
                branchId: 'branch-a', messageId: 10, originMessageId: 10,
                originBranchId: 'branch-a', originConfidence: 'stable' as const,
                sourceRevision: 2, recordedAt: 10,
            }],
        };
        const current = makeMessage(entry, 10, { theaterRevision: 2 });
        const snapshot = buildStorySourceRevisionSnapshot([node], [current]);
        expect(isMemoryNodeSourceRevisionCurrent(node, snapshot)).toBe(true);
        expect(isMemoryNodeSourceRevisionCurrent(node, buildStorySourceRevisionSnapshot(
            [node], [makeMessage(entry, 10, { theaterRevision: 3 })],
        ))).toBe(false);
        expect(isMemoryNodeSourceRevisionCurrent(node, buildStorySourceRevisionSnapshot(
            [node], [makeMessage(entry, 10, { theaterRevision: 2, theaterId: 'branch-b' })],
        ))).toBe(false);
        expect(isMemoryNodeSourceRevisionCurrent(node, new Map())).toBe(false);
        expect(isMemoryNodeSourceRevisionCurrent({ ...node, sourceRefs: undefined }, new Map())).toBe(false);
        expect(isMemoryNodeSourceRevisionCurrent({ sourceRefs: undefined, storyScope: undefined }, new Map())).toBe(true);
    });

    it('allows generation-less source refs for unscoped legacy memories while validating branch and revision', () => {
        const entry = makeEntry('legacy-unscoped');
        const message = makeMessage(entry, 12, { theaterRevision: 3 });
        const [sourceRef] = buildStoryMemorySourceRefs(entry, [message]);
        expect(sourceRef.generationId).toBeUndefined();
        const node = { storyScope: undefined, sourceRefs: [sourceRef] };
        const snapshot = buildStorySourceRevisionSnapshot([node], [message]);
        expect(isMemoryNodeSourceRevisionCurrent(node, snapshot)).toBe(true);
        expect(isMemoryNodeSourceRevisionCurrent(node, buildStorySourceRevisionSnapshot(
            [node], [makeMessage(entry, 12, { theaterRevision: 4 })],
        ))).toBe(false);
        expect(isMemoryNodeSourceRevisionCurrent(node, buildStorySourceRevisionSnapshot(
            [node], [makeMessage(entry, 12, { theaterRevision: 3, theaterId: 'other-branch' })],
        ))).toBe(false);
    });

    it('keeps recorded time and original floor identity separate from the branch story clock', () => {
        const entry = {
            ...makeEntry('branch-child'),
            branch: {
                rootId: 'source-root',
                parentId: 'source-parent',
                name: '梦境线',
                forkFloor: 3,
                storyDate: '梦境第二天',
            },
        };
        const message = makeMessage(entry, 900, {
            theaterOriginMessageId: 42,
            theaterOriginFloor: 2,
            theaterOriginBranchId: 'source-root',
            theaterStoryDate: '登基前夜',
            theaterRevision: 2,
        });

        const [ref] = buildStoryMemorySourceRefs(entry, [message]);

        expect(ref).toMatchObject({
            kind: 'story_theater',
            storyId: 'source-root',
            branchId: 'branch-child',
            messageId: 900,
            originMessageId: 42,
            originBranchId: 'source-root',
            sourceFloor: 2,
            sourceFloorBasis: 'branch_ordinal_v1',
            originConfidence: 'stable',
            sourceRevision: 2,
            recordedAt: message.timestamp,
            storyTime: { label: '登基前夜', confidence: 'explicit' },
        });
        expect(ref.sourceBatchId).toMatch(/^story-window-v1-/);
    });

    it('marks propagated story dates as inherited without changing the real record time', () => {
        const entry = makeEntry();
        const message = makeMessage(entry, 7);
        const refs = buildStoryMemorySourceRefs(entry, [message], new Map([[7, '上元节']]));

        expect(refs[0].recordedAt).toBe(message.timestamp);
        expect(refs[0].storyTime).toEqual({ label: '上元节', confidence: 'inherited' });
        expect(refs[0].originMessageId).toBe(7);
        expect(refs[0].originConfidence).toBe('stable');
    });

    it('does not claim an original floor id for a legacy branch without provenance markers', () => {
        const entry = {
            ...makeEntry('legacy-child'),
            branch: { rootId: 'source-root', parentId: 'source-root', name: '旧分支', forkFloor: 4 },
        };
        const message = makeMessage(entry, 77);

        const [ref] = buildStoryMemorySourceRefs(entry, [message]);

        expect(ref.originMessageId).toBe(77);
        expect(ref.originConfidence).toBe('legacy_fallback');
        expect(ref.originBranchId).toBeUndefined();
    });

    it('builds source-floor references for real-time companion mirrors with both clocks', () => {
        const scope = {
            storyId: 'suyu-mainline',
            storyLabel: '苏予主线',
            generationId: 'second-life',
            generationLabel: '第二世',
            branchId: 'branch-modern',
            confidence: 'user_confirmed' as const,
        };
        const mirror: Message = {
            id: 501,
            charId: 'chat-suyu',
            role: 'assistant',
            type: 'text',
            content: '镜像后的剧情正文',
            timestamp: 1_710_000_000_000,
            metadata: {
                source: 'story_theater_memory',
                theaterId: 'branch-modern',
                theaterCentralId: 42,
                theaterOriginFloor: 7,
                theaterOriginConfidence: 'stable',
                theaterRevision: 3,
                memoryStoryScope: scope,
                theaterStoryDate: '兰历三十二年六月',
            },
        };
        const refs = buildStoryMirrorMemorySourceRefs([mirror], scope);
        expect(refs).toHaveLength(1);
        expect(refs[0]).toMatchObject({
            kind: 'story_theater',
            storyId: 'suyu-mainline',
            generationId: 'second-life',
            branchId: 'branch-modern',
            messageId: 42,
            originMessageId: 42,
            originBranchId: 'branch-modern',
            originConfidence: 'stable',
            sourceRevision: 3,
            sourceFloor: 7,
            sourceFloorBasis: 'branch_ordinal_v1',
            recordedAt: 1_710_000_000_000,
            storyTime: { label: '兰历三十二年六月', confidence: 'explicit' },
        });
    });

    it('excludes unrelated threads and returns source floors in narrative message order', () => {
        const entry = makeEntry();
        const first = makeMessage(entry, 8);
        const second = makeMessage(entry, 3);
        const other = { ...makeMessage(entry, 9), metadata: { source: 'story_theater', theaterId: 'another-story' } };
        const group = { ...makeMessage(entry, 10), groupId: 'group-1' };

        const refs = buildStoryMemorySourceRefs(entry, [first, other, group, second]);
        expect(refs.map(ref => ref.messageId)).toEqual([3, 8]);
    });
});



describe('legacy Story Theater central / mirror pairing audit', () => {
    const mirrorMessage = (
        id: number,
        centralId: number,
        theaterId: string,
        timestamp = 1_700_000_000_000 + centralId,
        metadata: Record<string, unknown> = {},
    ): Message => ({
        id,
        charId: 'chat-suyu',
        role: 'assistant',
        type: 'text',
        timestamp,
        content: 'mirror text',
        metadata: {
            source: 'story_theater_memory',
            theaterId,
            theaterCentralId: centralId,
            ...metadata,
        },
    });

    it('restores an exact central pointer without inventing Story scope or revision', () => {
        const entry = makeEntry('legacy-theater');
        const central = makeMessage(entry, 42);
        const mirror = mirrorMessage(501, 42, entry.id, central.timestamp);
        const audit = auditLegacyStoryMirrorPairs([central, mirror]);

        expect(audit.matchedPairs).toEqual([{
            mirrorMessageId: 501,
            centralMessageId: 42,
            theaterId: entry.id,
            mirrorRecordedAt: central.timestamp,
            centralRecordedAt: central.timestamp,
            timestampsMatch: true,
            scopeResolution: 'unresolved',
            revisionStatus: 'unversioned',
        }]);
        expect(audit.rejectedMirrors).toEqual([]);
        expect(audit.unpairedCentralMessageIds).toEqual([]);
    });

    it('records timestamp mismatch as evidence but does not replace the exact ID pointer', () => {
        const entry = makeEntry('legacy-theater');
        const central = makeMessage(entry, 43);
        const mirror = mirrorMessage(502, 43, entry.id, central.timestamp + 5_000);
        const audit = auditLegacyStoryMirrorPairs([central, mirror]);

        expect(audit.matchedPairs[0]).toMatchObject({
            mirrorMessageId: 502,
            centralMessageId: 43,
            timestampsMatch: false,
            scopeResolution: 'unresolved',
        });
    });

    it('rejects missing, invalid, ambiguous and non-Story central references', () => {
        const entry = makeEntry('legacy-theater');
        const ordinary: Message = {
            ...makeMessage(entry, 45),
            metadata: { source: 'ordinary_chat' },
        };
        const validCentral = makeMessage(entry, 46);
        const duplicateCentral = { ...makeMessage(entry, 46), content: 'duplicate id' };
        const audit = auditLegacyStoryMirrorPairs([
            mirrorMessage(503, 0, entry.id),
            mirrorMessage(504, 999, entry.id),
            ordinary,
            mirrorMessage(505, 45, entry.id),
            validCentral,
            duplicateCentral,
            mirrorMessage(506, 46, entry.id),
        ]);

        expect(audit.rejectedMirrors.map(item => item.reason)).toEqual([
            'invalid_central_reference',
            'missing_central_message',
            'central_message_not_story_theater',
            'ambiguous_central_message',
        ]);
        expect(audit.matchedPairs).toEqual([]);
    });

    it('rejects theater mismatch and duplicate mirror pointers, leaving the central row unpaired', () => {
        const entry = makeEntry('legacy-theater');
        const centralA = makeMessage(entry, 47);
        const centralB = makeMessage(entry, 48);
        const audit = auditLegacyStoryMirrorPairs([
            centralA,
            centralB,
            mirrorMessage(507, 47, 'different-theater'),
            mirrorMessage(508, 47, entry.id),
            mirrorMessage(509, 48, 'different-theater'),
        ]);

        expect(audit.matchedPairs).toEqual([]);
        expect(audit.rejectedMirrors.map(item => item.reason)).toEqual([
            'duplicate_mirror_reference',
            'duplicate_mirror_reference',
            'theater_mismatch',
        ]);
        expect(audit.unpairedCentralMessageIds).toEqual([47, 48]);
    });

    it('reports validly identified central floors with no mirror without treating them as lost', () => {
        const entry = makeEntry('legacy-theater');
        const centralA = makeMessage(entry, 48);
        const centralB = makeMessage(entry, 49);
        const audit = auditLegacyStoryMirrorPairs([centralA, centralB, mirrorMessage(510, 48, entry.id)]);

        expect(audit.matchedPairs.map(item => item.centralMessageId)).toEqual([48]);
        expect(audit.unpairedCentralMessageIds).toEqual([49]);
    });

    it('rejects a mirror pair when either original timestamp is invalid', () => {
        const entry = makeEntry('legacy-theater');
        const central = { ...makeMessage(entry, 51), timestamp: Number.NaN };
        const mirror = mirrorMessage(512, 51, entry.id);
        const audit = auditLegacyStoryMirrorPairs([central, mirror]);

        expect(audit.matchedPairs).toEqual([]);
        expect(audit.rejectedMirrors).toEqual([{
            mirrorMessageId: 512,
            centralMessageId: 51,
            reason: 'invalid_recorded_at',
        }]);
    });

    it('retains an explicit central revision when present but never upgrades unresolved Story scope', () => {
        const entry = makeEntry('legacy-theater');
        const central = makeMessage(entry, 50, { theaterRevision: 3 });
        const mirror = mirrorMessage(511, 50, entry.id, central.timestamp, {
            theaterRevision: 2,
        });
        const audit = auditLegacyStoryMirrorPairs([central, mirror]);

        expect(audit.matchedPairs[0]).toMatchObject({
            centralRevision: 3,
            revisionStatus: 'versioned',
            scopeResolution: 'unresolved',
        });
    });
});
