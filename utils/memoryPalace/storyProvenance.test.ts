import { describe, expect, it } from 'vitest';
import type { Message, StoryTheaterEntry } from '../../types';
import type { MemoryNode } from './types';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../storyTheater';
import {
    auditLegacyStoryMirrorPairs,
    buildLegacyMemorySourceReviewQueue,
    buildMemorySourceRefFromReviewedLegacyCandidate,
    buildStoryMemorySourceRefs,
    buildStoryMirrorMemorySourceRefs,
    buildStorySourceRevisionSnapshot,
    isMemoryNodeSourceRevisionCurrent,
    canAppendLegacySourceRefToScope,
    resolveLegacyMemorySourceReview,
    needsLegacyMemorySourceReview,
    isLegacyStoryScopeUnverified,
    buildLegacyStoryScopeReviewFingerprint,
    buildLegacyMemorySourceCandidateFingerprint,
    getLegacyStoryScopeQuarantinedMemoryIds,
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

describe('legacy source candidate revision fingerprint', () => {
    it('binds candidates to the content, time anchors, scope and source revision but not to appended review history', () => {
        const base = {
            id: 'legacy-source-node',
            charId: 'character-a',
            content: '原始记忆内容',
            tags: ['剧情'],
            room: 'living_room',
            importance: 5,
            mood: 'neutral',
            embedded: false,
            createdAt: 100,
            relativeTimeAnchor: { dateKey: '2026-12-01', source: 'message' as const, messageId: 7 },
            legacyCsy: { sourceMessageIds: [7] },
            sourceRefs: [],
            sourceReviewHistory: [],
        } as unknown as MemoryNode;
        const fingerprint = buildLegacyMemorySourceCandidateFingerprint(base);
        expect(buildLegacyMemorySourceCandidateFingerprint({
            ...base, sourceReviewHistory: [{ at: 1, decision: 'source_confirmed' } as any],
        })).toBe(fingerprint);
        expect(buildLegacyMemorySourceCandidateFingerprint({ ...base, content: '改写后的记忆' })).not.toBe(fingerprint);
        expect(buildLegacyMemorySourceCandidateFingerprint({ ...base, createdAt: 101 })).not.toBe(fingerprint);
        expect(buildLegacyMemorySourceCandidateFingerprint({
            ...base, storyScope: { storyId: 'story-a', generationId: 'life-a', branchId: 'main', confidence: 'user_confirmed' },
        })).not.toBe(fingerprint);
        expect(buildLegacyMemorySourceCandidateFingerprint({
            ...base, legacyCsy: { sourceMessageIds: [8] },
        })).not.toBe(fingerprint);
    });
});

describe('legacy multi-source review scope', () => {
    const scope = {
        storyId: 'review-story',
        generationId: 'generation-1',
        branchId: 'branch-a',
        confidence: 'user_confirmed' as const,
    };

    it('allows appending multiple refs only within the exact same confirmed scope', () => {
        const existing = {
            storyScope: scope,
            sourceRefs: [{
                kind: 'story_theater' as const,
                storyId: scope.storyId,
                generationId: scope.generationId,
                branchId: scope.branchId,
                messageId: 10,
                originMessageId: 10,
                originConfidence: 'stable' as const,
                sourceRevision: 1,
                recordedAt: 10,
            }],
        };
        expect(canAppendLegacySourceRefToScope(existing, scope)).toBe(true);
        expect(canAppendLegacySourceRefToScope({
            ...existing,
            sourceRefs: [...existing.sourceRefs, { ...existing.sourceRefs[0], messageId: 11 }],
        }, scope)).toBe(true);
        expect(canAppendLegacySourceRefToScope({
            ...existing,
            sourceRefs: [{ ...existing.sourceRefs[0], generationId: 'generation-2' }],
        }, scope)).toBe(false);
        expect(canAppendLegacySourceRefToScope({
            ...existing,
            sourceRefs: [{ ...existing.sourceRefs[0], generationId: undefined }],
        }, scope)).toBe(false);
        expect(canAppendLegacySourceRefToScope({
            ...existing,
            storyScope: { ...scope, branchId: 'branch-b' },
        }, scope)).toBe(false);
    });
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
                theaterTimestampVersion: 1,
                theaterTimelineTimestamp: 1_709_999_900_000,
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
            storyTimestamp: 1_709_999_900_000,
            storyTime: { label: '兰历三十二年六月', confidence: 'explicit' },
        });
    });

    it('does not invent a numeric story clock without an explicit timestamp version', () => {
        const scope = {
            storyId: 'suyu-mainline',
            generationId: 'second-life',
            branchId: 'branch-modern',
            confidence: 'user_confirmed' as const,
        };
        const unversionedMirror: Message = {
            id: 601,
            charId: 'chat-suyu',
            role: 'assistant',
            type: 'text',
            content: '无版本标记的镜像',
            timestamp: 1_710_000_000_000,
            metadata: {
                source: 'story_theater_memory',
                theaterId: 'branch-modern',
                theaterCentralId: 42,
                memoryStoryScope: scope,
                theaterTimelineTimestamp: 1_709_000_000_000,
            },
        };
        const [ref] = buildStoryMirrorMemorySourceRefs([unversionedMirror], scope);
        expect(ref.recordedAt).toBe(unversionedMirror.timestamp);
        expect(ref.storyTimestamp).toBeUndefined();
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


describe('legacy MemoryNode source review gate', () => {
    const mirror = (id: number, centralId: number, theaterId: string, timestamp: number): Message => ({
        id,
        charId: 'character-thread',
        role: 'assistant',
        type: 'text',
        timestamp,
        content: '镜像正文',
        metadata: {
            source: 'story_theater_memory',
            theaterId,
            theaterCentralId: centralId,
        },
    });

    it('keeps fuzzy candidates pending even when their mirror-to-central pair is exact', () => {
        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 701, { theaterRevision: 4 });
        const mirrorRow = mirror(702, 701, entry.id, central.timestamp);
        const audit = auditLegacyStoryMirrorPairs([central, mirrorRow]);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-1',
            mirrorMessageId: 702,
            basis: 'fuzzy_similarity',
            score: 86.5,
        }], audit);

        expect(item).toMatchObject({
            memoryNodeId: 'legacy-node-1',
            mirrorMessageId: 702,
            basis: 'fuzzy_similarity',
            score: 86.5,
            pairStatus: 'exact_pair_verified',
            nodeLinkStatus: 'pending_review',
            storyScopeStatus: 'unresolved',
            autoPromotion: 'forbidden',
        });
        expect(item.pairEvidence?.centralMessageId).toBe(701);
    });

    it('supports direct central-floor candidates without promoting the MemoryNode link automatically', () => {
        const entry = makeEntry('direct-central-branch');
        const central = makeMessage(entry, 711, { theaterRevision: 5 });
        const audit = auditLegacyStoryMirrorPairs([central]);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-direct',
            centralMessageId: 711,
            basis: 'fuzzy_similarity',
            score: 84,
        }], audit);

        expect(item).toMatchObject({
            memoryNodeId: 'legacy-node-direct',
            centralMessageId: 711,
            pairStatus: 'central_message_verified',
            nodeLinkStatus: 'pending_review',
            storyScopeStatus: 'unresolved',
            autoPromotion: 'forbidden',
        });
        const scope = {
            storyId: 'direct-story',
            generationId: 'direct-generation',
            branchId: entry.id,
            confidence: 'user_confirmed' as const,
        };
        const confirmed = resolveLegacyMemorySourceReview(item, 'confirm_source', 'user', 110, scope);
        const ref = buildMemorySourceRefFromReviewedLegacyCandidate(confirmed, {
            originBranchId: entry.id,
            originMessageId: 711,
            sourceFloor: 11,
            sourceFloorBasis: 'branch_ordinal_v1',
            sourceRevision: 5,
            recordedAt: central.timestamp,
        });
        expect(ref).toMatchObject({
            messageId: 711,
            storyId: 'direct-story',
            generationId: 'direct-generation',
            branchId: entry.id,
            sourceRevision: 5,
            sourceFloor: 11,
        });
    });

    it('requires a user decision to confirm the node link and keeps Story scope unresolved separately', () => {
        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 703, { theaterRevision: 4 });
        const mirrorRow = mirror(704, 703, entry.id, central.timestamp);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-2',
            mirrorMessageId: 704,
            basis: 'explicit_node_pointer',
        }], auditLegacyStoryMirrorPairs([central, mirrorRow]));

        const resolved = resolveLegacyMemorySourceReview(item, 'confirm_source', 'user', 99);
        expect(resolved.nodeLinkStatus).toBe('user_confirmed');
        expect(resolved.storyScopeStatus).toBe('unresolved');
        expect(resolved.scope).toBeUndefined();
        expect(buildMemorySourceRefFromReviewedLegacyCandidate(resolved, {
            originBranchId: 'branch-verified',
            originMessageId: 703,
            sourceFloor: 18,
            sourceFloorBasis: 'branch_ordinal_v1',
            sourceRevision: 4,
            recordedAt: central.timestamp,
        })).toBeUndefined();
    });

    it('promotes only after independent complete scope and stable origin-floor evidence are supplied', () => {
        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 705, { theaterRevision: 7 });
        const mirrorRow = mirror(706, 705, entry.id, central.timestamp);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-3',
            mirrorMessageId: 706,
            basis: 'fuzzy_similarity',
            score: 99.9,
        }], auditLegacyStoryMirrorPairs([central, mirrorRow]));
        const scope = {
            storyId: 'story-confirmed',
            generationId: 'generation-confirmed',
            branchId: entry.id,
            confidence: 'user_confirmed' as const,
        };
        const reviewed = resolveLegacyMemorySourceReview(item, 'confirm_source', 'user', 100, scope);
        const source = buildMemorySourceRefFromReviewedLegacyCandidate(reviewed, {
            originBranchId: entry.id,
            originMessageId: 705,
            sourceFloor: 12,
            sourceFloorBasis: 'branch_ordinal_v1',
            sourceRevision: 7,
            recordedAt: central.timestamp,
        });
        expect(source).toMatchObject({
            kind: 'story_theater',
            storyId: 'story-confirmed',
            generationId: 'generation-confirmed',
            branchId: entry.id,
            messageId: 705,
            originMessageId: 705,
            sourceFloor: 12,
            sourceFloorBasis: 'branch_ordinal_v1',
            originConfidence: 'stable',
            sourceRevision: 7,
            recordedAt: central.timestamp,
        });
    });

    it('rejects source confirmation without a verified pair and rejects a scope for another branch', () => {
        const [unverified] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-4',
            mirrorMessageId: 999,
            basis: 'timestamp_proximity',
            score: 100,
        }], {
            matchedPairs: [],
            rejectedMirrors: [],
            centralMessages: [],
            unpairedCentralMessageIds: [],
        });
        expect(unverified.pairStatus).toBe('pair_unverified');
        expect(() => resolveLegacyMemorySourceReview(unverified, 'confirm_source', 'user', 101))
            .toThrow('中央消息配对未通过核验');

        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 707, { theaterRevision: 3 });
        const mirrorRow = mirror(708, 707, entry.id, central.timestamp);
        const [verified] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-5',
            mirrorMessageId: 708,
            basis: 'manual_candidate',
        }], auditLegacyStoryMirrorPairs([central, mirrorRow]));
        expect(() => resolveLegacyMemorySourceReview(verified, 'confirm_source', 'user', 102, {
            storyId: 'story-confirmed',
            generationId: 'generation-confirmed',
            branchId: 'wrong-branch',
            confidence: 'user_confirmed',
        })).toThrow('剧情范围必须由用户独立确认');
    });

    it('does not trust a forged review status when source evidence is inconsistent', () => {
        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 712, { theaterRevision: 2 });
        const mirrorRow = mirror(713, 712, entry.id, central.timestamp);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-forged-status',
            mirrorMessageId: 713,
            basis: 'manual_candidate',
        }], auditLegacyStoryMirrorPairs([central, mirrorRow]));
        const forged = { ...item, pairStatus: 'pair_unverified' as const };
        expect(() => resolveLegacyMemorySourceReview(forged, 'confirm_source', 'user', 111))
            .toThrow('中央消息配对未通过核验');
        expect(buildMemorySourceRefFromReviewedLegacyCandidate({
            ...forged,
            nodeLinkStatus: 'user_confirmed',
            storyScopeStatus: 'user_confirmed',
            decision: 'confirm_source',
            scope: {
                storyId: 'story',
                generationId: 'generation',
                branchId: entry.id,
                confidence: 'user_confirmed',
            },
        }, {
            originBranchId: entry.id,
            originMessageId: 712,
            sourceFloor: 9,
            sourceFloorBasis: 'branch_ordinal_v1',
            sourceRevision: 2,
            recordedAt: central.timestamp,
        })).toBeUndefined();
    });

    it('does not promote after rejected/deferred decisions or when revision/floor evidence is incomplete', () => {
        const entry = makeEntry('branch-verified');
        const central = makeMessage(entry, 709, { theaterRevision: 3 });
        const mirrorRow = mirror(710, 709, entry.id, central.timestamp);
        const [item] = buildLegacyMemorySourceReviewQueue([{
            memoryNodeId: 'legacy-node-6',
            mirrorMessageId: 710,
            basis: 'exact_content_match',
        }], auditLegacyStoryMirrorPairs([central, mirrorRow]));
        const scope = {
            storyId: 'story-confirmed',
            generationId: 'generation-confirmed',
            branchId: entry.id,
            confidence: 'user_confirmed' as const,
        };
        const rejected = resolveLegacyMemorySourceReview(item, 'reject_source', 'user', 103);
        const deferred = resolveLegacyMemorySourceReview(item, 'defer', 'user', 104);
        expect(buildMemorySourceRefFromReviewedLegacyCandidate(rejected, {
            originBranchId: entry.id, originMessageId: 709, sourceFloor: 2,
            sourceFloorBasis: 'branch_ordinal_v1', sourceRevision: 3, recordedAt: central.timestamp,
        })).toBeUndefined();
        expect(deferred.nodeLinkStatus).toBe('pending_review');
        const confirmed = resolveLegacyMemorySourceReview(item, 'confirm_source', 'user', 105, scope);
        expect(buildMemorySourceRefFromReviewedLegacyCandidate(confirmed, {
            originBranchId: entry.id, originMessageId: 709, sourceFloor: 0,
            sourceFloorBasis: 'branch_ordinal_v1', sourceRevision: 3, recordedAt: central.timestamp,
        })).toBeUndefined();
        expect(buildMemorySourceRefFromReviewedLegacyCandidate(confirmed, {
            originBranchId: entry.id, originMessageId: 709, sourceFloor: 2,
            sourceFloorBasis: 'branch_ordinal_v1', sourceRevision: 2, recordedAt: central.timestamp,
        })).toBeUndefined();
    });

    it('deduplicates repeated node/message candidates and ignores out-of-range scores', () => {
        const entries = buildLegacyMemorySourceReviewQueue([
            { memoryNodeId: 'node-1', mirrorMessageId: 1, basis: 'fuzzy_similarity', score: 80 },
            { memoryNodeId: 'node-1', mirrorMessageId: 1, basis: 'timestamp_proximity', score: 90 },
            { memoryNodeId: 'node-2', mirrorMessageId: 2, basis: 'fuzzy_similarity', score: 101 },
            { memoryNodeId: 'node-3', mirrorMessageId: 0, centralMessageId: 3, basis: 'manual_candidate' },
            { memoryNodeId: 'node-4', mirrorMessageId: 4, centralMessageId: 5, basis: 'manual_candidate' },
        ], { matchedPairs: [], rejectedMirrors: [], centralMessages: [], unpairedCentralMessageIds: [] });
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ memoryNodeId: 'node-1', basis: 'fuzzy_similarity', score: 80 });
    });
});


describe('legacy source review eligibility', () => {
    const scope = {
        storyId: 'story-review', generationId: 'generation-1',
        branchId: 'branch-a', confidence: 'user_confirmed' as const,
    };
    const stableRef = {
        kind: 'story_theater' as const,
        storyId: scope.storyId,
        generationId: scope.generationId,
        branchId: scope.branchId,
        messageId: 12,
        originMessageId: 12,
        originBranchId: 'branch-a',
        sourceFloor: 12,
        sourceFloorBasis: 'branch_ordinal_v1' as const,
        originConfidence: 'stable' as const,
        sourceRevision: 2,
        recordedAt: 100,
    };

    it('keeps empty and legacy-fallback references in the review queue', () => {
        expect(needsLegacyMemorySourceReview({ storyScope: scope, sourceRefs: [] })).toBe(true);
        expect(needsLegacyMemorySourceReview({
            storyScope: scope,
            sourceRefs: [{ ...stableRef, originConfidence: 'legacy_fallback', sourceFloor: undefined, sourceFloorBasis: undefined, sourceRevision: undefined }],
        })).toBe(true);
    });

    it('does not ask for legacy review when every source ref has stable coordinates and matches the confirmed scope', () => {
        expect(needsLegacyMemorySourceReview({ storyScope: scope, sourceRefs: [stableRef] })).toBe(false);
    });

    it('accepts a source-verified scope when all source refs are stable and match it', () => {
        expect(needsLegacyMemorySourceReview({
            storyScope: { ...scope, confidence: 'source_verified' },
            sourceRefs: [stableRef],
        })).toBe(false);
    });

    it('requires review when the confirmed scope is absent or a source ref crosses it', () => {
        expect(needsLegacyMemorySourceReview({ sourceRefs: [stableRef] })).toBe(true);
        expect(needsLegacyMemorySourceReview({
            storyScope: scope,
            sourceRefs: [{ ...stableRef, branchId: 'branch-b' }],
        })).toBe(true);
    });
});


describe('legacy Story scope quarantine', () => {
    const base = (id: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
        id, charId: 'char', content: '一条旧记忆', room: 'living_room', tags: [],
        importance: 5, mood: 'neutral', embedded: false, createdAt: 1,
        lastAccessedAt: 1, accessCount: 0, ...extra,
    });

    it('detects explicit Story Theater content prefixes and strong legacy tags only', () => {
        expect(isLegacyStoryScopeUnverified(base('prefix', { content: '【剧情《冬夜》的经历】发生了什么' }))).toBe(true);
        expect(isLegacyStoryScopeUnverified(base('tag', { tags: ['校园', '第二世'] }))).toBe(true);
        expect(isLegacyStoryScopeUnverified(base('legacy-ref', { tags: ['剧情'], sourceRefs: [{ kind: 'story_theater' } as never] }))).toBe(true);
        expect(isLegacyStoryScopeUnverified(base('ordinary', { tags: ['故事感', '日常', '梦境'] }))).toBe(false);
    });

    it('respects explicit user review and keeps story-bound legacy records quarantined', () => {
        const general = base('general', { tags: ['剧情'], legacyStoryScopeStatus: 'confirmed_general' });
        expect(isLegacyStoryScopeUnverified(general)).toBe(true);
        const reviewed = {
            ...general,
            legacyStoryScopeReviewFingerprint: buildLegacyStoryScopeReviewFingerprint(general),
        };
        expect(isLegacyStoryScopeUnverified(reviewed)).toBe(false);
        expect(isLegacyStoryScopeUnverified({ ...reviewed, content: '正文后来被修改' })).toBe(true);
        expect(isLegacyStoryScopeUnverified({ ...reviewed, sourceRefs: [{ kind: 'story_theater' } as never] })).toBe(true);
        expect(isLegacyStoryScopeUnverified(base('story', { legacyStoryScopeStatus: 'confirmed_story' }))).toBe(true);
        expect(isLegacyStoryScopeUnverified(base('scoped', {
            tags: ['剧情'],
            storyScope: { storyId: 's', generationId: 'g', branchId: 'b', confidence: 'user_confirmed' },
        }))).toBe(false);
    });

    it('transitively quarantines derived descendants until the legacy root is explicitly reviewed', () => {
        const root = base('root', { tags: ['IF线'] });
        const child = base('child', { sourceId: 'root' });
        const grandchild = base('grandchild', { derivedFromMemoryIds: ['child'] });
        const unrelated = base('unrelated');
        expect([...getLegacyStoryScopeQuarantinedMemoryIds([root, child, grandchild, unrelated])].sort())
            .toEqual(['child', 'grandchild', 'root']);
        const reviewedRoot = {
            ...root,
            legacyStoryScopeStatus: 'confirmed_general' as const,
            legacyStoryScopeReviewFingerprint: buildLegacyStoryScopeReviewFingerprint(root),
        };
        expect([...getLegacyStoryScopeQuarantinedMemoryIds([reviewedRoot, child, grandchild, unrelated])]).toEqual([]);
    });
});
