// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EventBox, MemoryNode, MemoryStoryScope } from './types';
import type { StoryEpistemicRecallContext } from '../storyEpistemic';
import { isStoryMemoryNodeEpistemicallyEligible } from '../storyEpistemic';
import { EventBoxDB, MemoryNodeDB } from './db';
import { createStoryHolderSealedSummary } from './storyHolderSealedSummaryWorkflow';
import { buildEventBoxCompositionSnapshot } from './eventBoxComposition';

const charId = 'workflow-character';
const holderPersonId = 'workflow-person';
const scope: MemoryStoryScope = {
    storyId: 'workflow-story',
    generationId: 'workflow-generation',
    branchId: 'main',
    confidence: 'user_confirmed',
};
const context: StoryEpistemicRecallContext = {
    requester: {
        perspective: 'character',
        personId: holderPersonId,
        scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
    },
    identityLinks: [],
};
const box: EventBox = {
    id: 'workflow-box',
    charId,
    name: '信件事件',
    tags: ['信件'],
    summaryNodeId: null,
    liveMemoryIds: ['workflow-source'],
    archivedMemoryIds: [],
    compressionCount: 0,
    createdAt: 1,
    updatedAt: 1,
    lastCompressedAt: null,
    storyScope: scope,
};

function sourceNode(): MemoryNode {
    const sourceId = 'story-theater:main:1:r1';
    return {
        id: 'workflow-source',
        charId,
        content: '角色亲眼看见谢寻将信件放回桌上。',
        room: 'living_room',
        tags: ['信件'],
        importance: 7,
        mood: 'calm',
        embedded: false,
        createdAt: 1,
        lastAccessedAt: 1,
        accessCount: 0,
        sourceRefs: [{
            kind: 'story_theater',
            storyId: scope.storyId,
            generationId: scope.generationId,
            branchId: scope.branchId,
            messageId: 1,
            originMessageId: 1,
            originBranchId: 'main',
            sourceFloor: 1,
            sourceFloorBasis: 'branch_ordinal_v1',
            originConfidence: 'stable',
            sourceRevision: 1,
            recordedAt: 1,
        }],
        storyScope: scope,
        epistemic: {
            id: 'workflow-epistemic',
            kind: 'knowledge',
            holderPersonId,
            scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
            acquisition: 'seen',
            audience: 'holder_only',
            recipientPersonIds: [],
            source: {
                kind: 'story_message',
                sourceId,
                sourceBranchId: 'main',
                sourceFloor: 1,
                sourceFloorBasis: 'branch_ordinal_v1',
                authorization: {
                    holderPersonId,
                    audience: 'holder_only',
                    recipientPersonIds: [],
                    acquisition: 'seen',
                    snapshot: {
                        snapshotId: `${sourceId}:authorization:1`,
                        revision: 1,
                        capturedAt: 1,
                        sourceRevisionId: sourceId,
                    },
                },
                generationRevisionId: 'generation-revision-1',
                createdBy: 'assistant',
                evidenceHash: 'workflow-evidence',
            },
            reviewStatus: 'source_verified',
            status: 'active',
            createdAt: 1,
            updatedAt: 1,
        },
        origin: 'extraction',
        eventBoxId: box.id,
    };
}

const promptRevision = {
    fingerprint: 'fnv1a32:rules-v1',
    algorithm: 'fnv1a32' as const,
    capturedAt: 10,
};

afterEach(async () => {
    for (const node of await MemoryNodeDB.getByCharId(charId)) await MemoryNodeDB.delete(node.id);
    for (const eventBox of await EventBoxDB.getByCharId(charId)) await EventBoxDB.delete(eventBox.id);
});

describe('holder-sealed summary workflow', () => {
    it('creates a private AI-inferred summary that stays out of recall until human review', async () => {
        const source = sourceNode();
        await MemoryNodeDB.save(source);
        const auditedBox = { ...box };
        const compositionSnapshot = buildEventBoxCompositionSnapshot(auditedBox, [source])!;
        auditedBox.compositionAudit = {
            version: 1, status: 'coherent', confidence: 1,
            clusters: [{ id: 'all', label: 'single event', rationale: 'test fixture', memberIds: compositionSnapshot.memberIds }],
            memberIds: compositionSnapshot.memberIds,
            eventBoxSnapshot: compositionSnapshot.eventBoxSnapshot,
            sourceSnapshot: compositionSnapshot.sourceSnapshot,
            promptRevisionFingerprint: 'test-prompt', model: 'test-model', createdAt: 10,
            reviewStatus: 'user_confirmed', reviewedAt: 10,
        };
        await EventBoxDB.save(auditedBox);
        const result = await createStoryHolderSealedSummary({
            charId,
            box: auditedBox,
            nodes: [source],
            recallContext: context,
            promptRevision,
            promptRevisionFingerprint: 'fnv1a32:system-v1',
            now: 100,
            generateSummary: async sources => {
                expect(sources).toHaveLength(1);
                expect(sources[0].id).toBe(source.id);
                return '谢寻将信件放回桌上，角色亲眼目睹了这一行为。';
            },
        });
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        const stored = await MemoryNodeDB.getById(result.node.id);
        expect(stored).toMatchObject({
            isBoxSummary: true,
            eventBoxId: box.id,
            embedded: false,
            epistemic: { audience: 'holder_only', reviewStatus: 'ai_inferred', status: 'active' },
            storyHolderSealedSummary: {
                eventBoxId: box.id,
                eventBoxSnapshot: expect.any(String),
                holderPersonId,
                summaryRevision: 1,
                promptRevisionFingerprint: 'fnv1a32:system-v1',
            },
        });
        expect(isStoryMemoryNodeEpistemicallyEligible(stored!, context)).toBe(false);
    });

    it('does not call the model for legacy or unversioned source provenance', async () => {
        const source = sourceNode();
        source.epistemic!.source.authorization.snapshot = undefined;
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(box);
        const generateSummary = vi.fn(async () => '不应生成');
        const result = await createStoryHolderSealedSummary({
            charId, box, nodes: [source], recallContext: context, promptRevision,
            promptRevisionFingerprint: 'fnv1a32:system-v1', generateSummary, now: 100,
        });
        expect(result).toMatchObject({ ok: false, reason: 'invalid_plan' });
        expect(generateSummary).not.toHaveBeenCalled();
    });

    it('rejects a source changed while the model is generating', async () => {
        const source = sourceNode();
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(box);
        const result = await createStoryHolderSealedSummary({
            charId, box, nodes: [source], recallContext: context, promptRevision,
            promptRevisionFingerprint: 'fnv1a32:system-v1', now: 100,
            generateSummary: async () => {
                await MemoryNodeDB.save({ ...source, content: '原始来源在生成期间被修改。' });
                return '摘要内容足够长，测试来源并发修改。';
            },
        });
        expect(result).toMatchObject({ ok: false, reason: 'commit_rejected', detail: 'stale_snapshot' });
        expect((await MemoryNodeDB.getByCharId(charId)).filter(node => node.storyHolderSealedSummary)).toHaveLength(0);
    });
});
