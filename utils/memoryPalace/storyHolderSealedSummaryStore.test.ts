// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { EventBox, MemoryNode, MemoryStoryScope, StoryHolderSealedSummaryMetadata } from './types';
import type { StoryEpistemicRecord, StoryEpistemicRecallContext } from '../storyEpistemic';
import { EventBoxDB, MemoryNodeDB } from './db';
import { buildHolderOnlyDerivedStoryEpistemicRecord } from './sourceDependency';
import { prepareStoryHolderSealedSummary } from './storyHolderSealedSummary';
import { buildEventBoxCompositionSnapshot } from './eventBoxComposition';
import { commitStoryHolderSealedSummary, confirmStoryHolderSealedSummaryReview } from './storyHolderSealedSummaryStore';

const charId = 'sealed-summary-character';
const personId = 'sealed-summary-person';
const scope: MemoryStoryScope = {
    storyId: 'sealed-story',
    generationId: 'sealed-generation',
    branchId: 'main',
    confidence: 'user_confirmed',
};
const context: StoryEpistemicRecallContext = {
    requester: {
        perspective: 'character',
        personId,
        scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
    },
    identityLinks: [],
};
const authorization = {
    holderPersonId: personId,
    audience: 'holder_only' as const,
    recipientPersonIds: [],
    acquisition: 'seen' as const,
};

function sourceNode(id: string, content = id, overrides: Partial<MemoryNode> = {}): MemoryNode {
    const floor = id === 'root' ? 1 : id === 'child' ? 2 : 3;
    const sourceId = `story-theater:main:${floor}:r1`;
    const epistemic: StoryEpistemicRecord = {
        id: `ep-${id}`,
        kind: 'knowledge',
        holderPersonId: personId,
        scope: { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
        acquisition: 'seen',
        audience: 'holder_only',
        recipientPersonIds: [],
        source: {
            kind: 'story_message',
            sourceId,
            sourceBranchId: 'main',
            sourceFloor: floor,
            sourceFloorBasis: 'branch_ordinal_v1',
            authorization: {
                ...authorization,
                snapshot: {
                    snapshotId: `${sourceId}:authorization:1`,
                    revision: 1,
                    capturedAt: 1,
                    sourceRevisionId: sourceId,
                },
            },
            generationRevisionId: 'generation-revision-1',
            createdBy: 'assistant',
            evidenceHash: `evidence-${id}`,
        },
        reviewStatus: 'source_verified',
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
    };
    return {
        id,
        charId,
        content,
        room: 'living_room',
        tags: ['sealed-test'],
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
            messageId: floor,
            originMessageId: floor,
            originBranchId: 'main',
            sourceFloor: floor,
            sourceFloorBasis: 'branch_ordinal_v1',
            originConfidence: 'stable',
            sourceRevision: 1,
            recordedAt: 1,
        }],
        storyScope: scope,
        epistemic,
        ...overrides,
    } as MemoryNode;
}

function makeBox(sources: MemoryNode[], eventBoxId = 'box-1'): EventBox {
    const eventBox: EventBox = {
        id: eventBoxId,
        charId,
        name: '测试事件盒',
        tags: ['sealed-test'],
        summaryNodeId: null,
        liveMemoryIds: sources.map(source => source.id),
        archivedMemoryIds: [],
        compressionCount: 0,
        createdAt: 1,
        updatedAt: 1,
        lastCompressedAt: null,
        storyScope: scope,
    };
    const snapshot = buildEventBoxCompositionSnapshot(eventBox, sources);
    if (snapshot) {
        eventBox.compositionAudit = {
            version: 1,
            status: 'coherent',
            confidence: 1,
            clusters: [{ id: 'all', label: 'single event', rationale: 'test fixture', memberIds: snapshot.memberIds }],
            memberIds: snapshot.memberIds,
            eventBoxSnapshot: snapshot.eventBoxSnapshot,
            sourceSnapshot: snapshot.sourceSnapshot,
            promptRevisionFingerprint: 'test-prompt',
            model: 'test-model',
            createdAt: 100,
            reviewStatus: 'user_confirmed',
            reviewedAt: 100,
        };
    }
    return eventBox;
}

function makePlan(
    sources: MemoryNode[],
    lineage: MemoryNode[],
    previousSummaryRevision = 0,
    capturedAt = 100,
    eventBoxId = 'box-1',
) {
    const eventBox = makeBox(sources, eventBoxId);
    const result = prepareStoryHolderSealedSummary({
        holderCharacterId: charId,
        holderPersonId: personId,
        eventBox,
        scope,
        sourceNodes: sources,
        lineageNodes: lineage,
        recallContext: context,
        promptRevisionFingerprint: 'prompt-v1',
        previousSummaryRevision,
        capturedAt,
    });
    if (!result.ok) throw new Error(`plan failed: ${result.reason}`);
    return result.plan;
}

function makeSummary(plan: ReturnType<typeof makePlan>, sources: MemoryNode[], id: string): MemoryNode {
    const epistemic = buildHolderOnlyDerivedStoryEpistemicRecord(
        sources,
        { storyId: scope.storyId, generationId: scope.generationId, branchId: scope.branchId },
        `ep-${id}`,
        plan.capturedAt,
    );
    if (!epistemic) throw new Error('could not derive holder-only authorization');
    const metadata: StoryHolderSealedSummaryMetadata = {
        version: 1,
        holderCharacterId: plan.holderCharacterId,
        holderPersonId: plan.holderPersonId,
        eventBoxId: plan.eventBoxId,
        eventBoxSnapshot: plan.eventBoxSnapshot,
        scope: plan.scope,
        sourceMemoryIds: plan.sourceMemoryIds,
        lineageMemoryIds: plan.lineageMemoryIds,
        sourceSnapshot: plan.sourceSnapshot,
        sourceSnapshotFingerprint: plan.sourceSnapshotFingerprint,
        promptRevisionFingerprint: plan.promptRevisionFingerprint,
        summaryRevision: plan.summaryRevision,
        createdAt: plan.capturedAt,
    };
    return {
        ...sourceNode(id, 'A private continuity summary.'),
        sourceRefs: sources.flatMap(source => source.sourceRefs || []),
        epistemic,
        derivedFromMemoryIds: plan.sourceMemoryIds,
        eventBoxId: plan.eventBoxId,
        isBoxSummary: true,
        storyHolderSealedSummary: metadata,
    };
}

afterEach(async () => {
    for (const node of await MemoryNodeDB.getByCharId(charId)) await MemoryNodeDB.delete(node.id);
    for (const box of await EventBoxDB.getByCharId(charId)) await EventBoxDB.delete(box.id);
    it('requires a second atomic provenance check when a human approves the summary', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(makeBox([source]));
        const plan = makePlan([source], [source]);
        const committed = await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [source], 'reviewable-summary'), recallContext: context,
        });
        expect(committed.committed).toBe(true);
        const summary = await MemoryNodeDB.getById('reviewable-summary');
        const review = await confirmStoryHolderSealedSummaryReview({
            summaryNodeId: 'reviewable-summary',
            expectedEpistemicId: summary!.epistemic!.id,
            recallContext: context,
            reviewedAt: 300,
        });
        expect(review.confirmed).toBe(true);
        if (review.confirmed) {
            expect(review.node.epistemic?.reviewStatus).toBe('user_confirmed');
            expect(review.node.epistemic?.updatedAt).toBe(300);
        }
    });

    it('rejects human approval if the EventBox changed after summary generation', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        const box = makeBox([source]);
        await EventBoxDB.save(box);
        const plan = makePlan([source], [source]);
        await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [source], 'stale-review-summary'), recallContext: context,
        });
        await EventBoxDB.save({ ...box, name: '事件盒已被重命名' });
        const summary = await MemoryNodeDB.getById('stale-review-summary');
        const review = await confirmStoryHolderSealedSummaryReview({
            summaryNodeId: 'stale-review-summary',
            expectedEpistemicId: summary!.epistemic!.id,
            recallContext: context,
            reviewedAt: 300,
        });
        expect(review).toEqual({ confirmed: false, reason: 'stale_snapshot' });
    });

    it('does not overwrite a revoked prior summary when creating the next revision', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(makeBox([source]));
        const firstPlan = makePlan([source], [source]);
        await commitStoryHolderSealedSummary({
            plan: firstPlan, node: makeSummary(firstPlan, [source], 'revoked-old-summary'), recallContext: context,
        });
        const old = await MemoryNodeDB.getById('revoked-old-summary');
        await MemoryNodeDB.save({
            ...old!,
            epistemic: { ...old!.epistemic!, status: 'revoked', updatedAt: 150 },
        });
        const nextPlan = makePlan([source], [source], 1, 200);
        const next = await commitStoryHolderSealedSummary({
            plan: nextPlan, node: makeSummary(nextPlan, [source], 'new-summary-after-revoke'), recallContext: context,
        });
        expect(next.committed).toBe(true);
        const stillRevoked = await MemoryNodeDB.getById('revoked-old-summary');
        expect(stillRevoked?.epistemic?.status).toBe('revoked');
        expect(stillRevoked?.supersededAt).toBeUndefined();
    });

});

describe('holder-sealed summary transactional commit', () => {
    it('atomically stores a holder-only revision and supersedes the previous revision', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(makeBox([source]));
        const firstPlan = makePlan([source], [source]);
        const first = await commitStoryHolderSealedSummary({
            plan: firstPlan, node: makeSummary(firstPlan, [source], 'summary-r1'), recallContext: context,
        });
        expect(first.committed).toBe(true);

        const secondPlan = makePlan([source], [source], 1, 200);
        const second = await commitStoryHolderSealedSummary({
            plan: secondPlan, node: makeSummary(secondPlan, [source], 'summary-r2'), recallContext: context,
        });
        expect(second.committed).toBe(true);
        expect((await MemoryNodeDB.getById('summary-r1'))?.supersededAt).toBe(200);
        expect((await MemoryNodeDB.getById('summary-r2'))?.storyHolderSealedSummary?.summaryRevision).toBe(2);
    });

    it('rejects an ancestor edit between planning and commit', async () => {
        const root = sourceNode('root', 'Original ancestor content.');
        const child = sourceNode('child', 'Derived source content.', { sourceId: root.id });
        await MemoryNodeDB.saveMany([root, child]);
        await EventBoxDB.save(makeBox([child]));
        const plan = makePlan([child], [child, root]);
        await MemoryNodeDB.save({ ...root, content: 'Edited ancestor content.' });
        const result = await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [child], 'stale-summary'), recallContext: context,
        });
        expect(result).toEqual({ committed: false, reason: 'stale_snapshot' });
        expect(await MemoryNodeDB.getById('stale-summary')).toBeUndefined();
    });

    it('rejects a revoked ancestor before committing', async () => {
        const root = sourceNode('root');
        const child = sourceNode('child', 'Child content.', { sourceId: root.id });
        await MemoryNodeDB.saveMany([root, child]);
        await EventBoxDB.save(makeBox([child]));
        const plan = makePlan([child], [child, root]);
        await MemoryNodeDB.save({
            ...root,
            epistemic: { ...root.epistemic!, status: 'revoked', updatedAt: 200 },
        });
        const result = await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [child], 'revoked-summary'), recallContext: context,
        });
        expect(result).toEqual({ committed: false, reason: 'unauthorized_source' });
        expect(await MemoryNodeDB.getById('revoked-summary')).toBeUndefined();
    });

    it('does not let a different holder commit the planned summary', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        await EventBoxDB.save(makeBox([source]));
        const plan = makePlan([source], [source]);
        const wrongContext: StoryEpistemicRecallContext = {
            requester: { ...context.requester, personId: 'another-person' },
            identityLinks: [],
        };
        const result = await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [source], 'wrong-holder-summary'), recallContext: wrongContext,
        });
        expect(result).toEqual({ committed: false, reason: 'invalid_input' });
        expect(await MemoryNodeDB.getById('wrong-holder-summary')).toBeUndefined();
    });

    it('keeps summary revision streams independent across EventBoxes in one scope', async () => {
        const source = sourceNode('source');
        const sourceTwo = { ...sourceNode('source-two'), eventBoxId: 'box-2' };
        await MemoryNodeDB.saveMany([source, sourceTwo]);
        await EventBoxDB.save(makeBox([source], 'box-1'));
        await EventBoxDB.save(makeBox([sourceTwo], 'box-2'));
        const firstPlan = makePlan([source], [source], 0, 100, 'box-1');
        const first = await commitStoryHolderSealedSummary({
            plan: firstPlan, node: makeSummary(firstPlan, [source], 'box-one-summary'), recallContext: context,
        });
        expect(first.committed).toBe(true);
        const secondPlan = makePlan([sourceTwo], [sourceTwo], 0, 200, 'box-2');
        const second = await commitStoryHolderSealedSummary({
            plan: secondPlan, node: makeSummary(secondPlan, [sourceTwo], 'box-two-summary'), recallContext: context,
        });
        expect(second.committed).toBe(true);
        expect((await MemoryNodeDB.getById('box-one-summary'))?.supersededAt).toBeUndefined();
        expect((await MemoryNodeDB.getById('box-two-summary'))?.storyHolderSealedSummary?.summaryRevision).toBe(1);
    });

    it('rejects an EventBox membership change while summary generation is in flight', async () => {
        const source = sourceNode('source');
        await MemoryNodeDB.save(source);
        const box = makeBox([source]);
        await EventBoxDB.save(box);
        const plan = makePlan([source], [source]);
        await EventBoxDB.save({ ...box, liveMemoryIds: [], archivedMemoryIds: [source.id] });
        const result = await commitStoryHolderSealedSummary({
            plan, node: makeSummary(plan, [source], 'stale-box-summary'), recallContext: context,
        });
        expect(result).toEqual({ committed: false, reason: 'stale_snapshot' });
        expect(await MemoryNodeDB.getById('stale-box-summary')).toBeUndefined();
    });
});
