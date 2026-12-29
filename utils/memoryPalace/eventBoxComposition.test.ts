// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { EventBox, EventBoxCompositionAudit, MemoryNode, MemoryStoryScope } from './types';
import { EventBoxDB, MemoryNodeDB } from './db';
import {
    buildEventBoxCompositionSnapshot,
    deriveHardScopeClusters,
    isEventBoxCompositionAuditCurrent,
    suggestEventBoxMergeCandidates,
    validateEventBoxCompositionClusters,
} from './eventBoxComposition';

const charId = 'composition-audit-character';
const scope: MemoryStoryScope = {
    storyId: 'story-a',
    generationId: 'generation-a',
    branchId: 'main',
    confidence: 'user_confirmed',
};

function node(id: string, overrides: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id,
        charId,
        content: `${id}：谢寻在白塔谈论信件。`,
        room: 'living_room',
        tags: ['白塔', '信件'],
        entities: ['谢寻', '白塔'],
        importance: 5,
        mood: 'calm',
        embedded: false,
        archived: false,
        createdAt: 1,
        lastAccessedAt: 1,
        accessCount: 0,
        eventBoxId: 'box-a',
        storyScope: scope,
        sourceRefs: [],
        ...overrides,
    };
}

function box(ids: string[], overrides: Partial<EventBox> = {}): EventBox {
    return {
        id: 'box-a',
        charId,
        name: '白塔信件事件',
        tags: ['白塔', '信件'],
        summaryNodeId: null,
        liveMemoryIds: ids,
        archivedMemoryIds: [],
        compressionCount: 0,
        createdAt: 1,
        updatedAt: 1,
        lastCompressedAt: null,
        storyScope: scope,
        ...overrides,
    };
}

function auditFor(eventBox: EventBox, nodes: MemoryNode[], status: EventBoxCompositionAudit['status'] = 'coherent'): EventBoxCompositionAudit {
    const snapshot = buildEventBoxCompositionSnapshot(eventBox, nodes)!;
    return {
        version: 1,
        status,
        confidence: 0.95,
        clusters: status === 'mixed' && snapshot.memberIds.length > 1
            ? snapshot.memberIds.map((memberId, index) => ({
                id: `cluster-${index + 1}`,
                label: `子事件 ${index + 1}`,
                rationale: '测试用的独立事件分组',
                memberIds: [memberId],
            }))
            : [{
                id: 'cluster-1',
                label: '白塔信件',
                rationale: '共享实体和事件语境',
                memberIds: [...snapshot.memberIds],
            }],
        memberIds: snapshot.memberIds,
        eventBoxSnapshot: snapshot.eventBoxSnapshot,
        sourceSnapshot: snapshot.sourceSnapshot,
        promptRevisionFingerprint: 'prompt-v1',
        model: 'test-model',
        createdAt: 10,
        reviewStatus: 'pending',
    };
}

afterEach(async () => {
    for (const item of await MemoryNodeDB.getByCharId(charId)) await MemoryNodeDB.delete(item.id);
    for (const item of await EventBoxDB.getByCharId(charId)) await EventBoxDB.delete(item.id);
});

describe('EventBox composition audit', () => {
    it('captures exact EventBox membership and source revisions, and becomes stale on source edits', () => {
        const members = [node('m1'), node('m2')];
        const eventBox = box(['m1', 'm2']);
        const snapshot = buildEventBoxCompositionSnapshot(eventBox, members);
        expect(snapshot?.memberIds).toEqual(['m1', 'm2']);
        const audited = { ...eventBox, compositionAudit: auditFor(eventBox, members) };
        expect(isEventBoxCompositionAuditCurrent(audited, members)).toBe(true);
        expect(isEventBoxCompositionAuditCurrent(audited, [members[0], { ...members[1], content: '内容已修订' }])).toBe(false);
    });

    it('rejects missing, duplicated, foreign, and live/archive-inconsistent members', () => {
        const members = [node('m1'), node('m2')];
        expect(buildEventBoxCompositionSnapshot(box(['m1', 'm2']), [members[0]])).toBeNull();
        expect(buildEventBoxCompositionSnapshot(box(['m1', 'm1']), members)).toBeNull();
        expect(buildEventBoxCompositionSnapshot(box(['m1', 'm2']), [
            members[0], { ...members[1], eventBoxId: 'another-box' },
        ])).toBeNull();
        expect(buildEventBoxCompositionSnapshot(box(['m1'], { archivedMemoryIds: ['m2'] }), [
            members[0], { ...members[1], archived: false },
        ])).toBeNull();
    });

    it('validates cluster partitions and rejects duplicated or omitted member IDs', () => {
        const ids = ['m1', 'm2', 'm3'];
        expect(validateEventBoxCompositionClusters('mixed', 0.9, [
            { id: 'a', label: 'event A', rationale: 'reason', memberIds: ['m1', 'm2'] },
            { id: 'b', label: 'event B', rationale: 'reason', memberIds: ['m3'] },
        ], ids)).not.toBeNull();
        expect(validateEventBoxCompositionClusters('mixed', 0.9, [
            { id: 'a', label: 'event A', rationale: 'reason', memberIds: ['m1', 'm2'] },
            { id: 'b', label: 'event B', rationale: 'reason', memberIds: ['m2', 'm3'] },
        ], ids)).toBeNull();
        expect(validateEventBoxCompositionClusters('coherent', 0.9, [
            { id: 'a', label: 'event A', rationale: 'reason', memberIds: ['m1', 'm2'] },
            { id: 'b', label: 'event B', rationale: 'reason', memberIds: ['m3'] },
        ], ids)).toBeNull();
    });

    it('creates hard-boundary clusters when members cross story generations or branches', () => {
        const members = [
            node('m1'),
            node('m2', { storyScope: { ...scope, branchId: 'if-branch' } }),
        ];
        const result = deriveHardScopeClusters(box(['m1', 'm2']), members);
        expect(result?.clusters).toHaveLength(2);
        expect(result?.clusters.flatMap(cluster => cluster.memberIds).sort()).toEqual(['m1', 'm2']);
    });

    it('suggests merges only for strongly similar boxes in the same known story scope', () => {
        const left = box(['m1'], { id: 'box-left', name: '白塔信件' });
        const right = box(['m2'], { id: 'box-right', name: '白塔信件补充' });
        const leftNode = node('m1', { eventBoxId: left.id });
        const rightNode = node('m2', { eventBoxId: right.id });
        const candidate = suggestEventBoxMergeCandidates([left, right], [leftNode, rightNode], 0.2);
        expect(candidate).toHaveLength(1);
        const crossBranch = {
            ...right,
            storyScope: { ...scope, branchId: 'if-branch' },
        };
        const crossBranchNode = { ...rightNode, storyScope: crossBranch.storyScope };
        expect(suggestEventBoxMergeCandidates([left, crossBranch], [leftNode, crossBranchNode], 0.1)).toHaveLength(0);
        const unknown = { ...right, storyScope: undefined };
        const unknownNode = { ...rightNode, storyScope: undefined, sourceRefs: [] };
        expect(suggestEventBoxMergeCandidates([left, unknown], [leftNode, unknownNode], 0.1)).toHaveLength(0);
    });

    it('preserves old audit history on ordinary saves while making edited boxes stale', async () => {
        const members = [node('m1')];
        const eventBox = box(['m1']);
        const audit = auditFor(eventBox, members);
        await MemoryNodeDB.saveMany(members);
        await EventBoxDB.save({ ...eventBox, compositionAudit: audit });
        await EventBoxDB.save({ ...eventBox, name: '改名后的事件盒', updatedAt: 2 });
        const saved = await EventBoxDB.getById(eventBox.id);
        expect(saved?.compositionAudit).toEqual(audit);
        expect(isEventBoxCompositionAuditCurrent(saved!, members)).toBe(false);
    });

    it('commits and confirms an audit only while its exact source and membership snapshots remain current', async () => {
        const members = [node('m1'), node('m2')];
        const eventBox = box(['m1', 'm2']);
        await MemoryNodeDB.saveMany(members);
        await EventBoxDB.save(eventBox);
        const audit = auditFor(eventBox, members);
        const saved = await EventBoxDB.commitCompositionAudit(charId, eventBox.id, audit);
        expect(saved.compositionAudit?.reviewStatus).toBe('pending');
        const confirmed = await EventBoxDB.confirmCompositionAudit(charId, eventBox.id, 20);
        expect(confirmed.compositionAudit?.reviewStatus).toBe('user_confirmed');
        expect(confirmed.compositionAudit?.reviewedAt).toBe(20);
    });

    it('rejects stale commits, stale confirmations, and mixed-event confirmation', async () => {
        const members = [node('m1'), node('m2')];
        const eventBox = box(['m1', 'm2']);
        await MemoryNodeDB.saveMany(members);
        await EventBoxDB.save(eventBox);
        const staleAudit = auditFor(eventBox, members);
        await MemoryNodeDB.save({ ...members[1], content: '来源内容已修改' });
        await expect(EventBoxDB.commitCompositionAudit(charId, eventBox.id, staleAudit)).rejects.toThrow('发生变化');

        const freshMembers = await MemoryNodeDB.getByCharId(charId);
        const freshBox = await EventBoxDB.getById(eventBox.id);
        const mixedAudit = auditFor(freshBox!, freshMembers, 'mixed');
        await EventBoxDB.commitCompositionAudit(charId, eventBox.id, mixedAudit);
        await expect(EventBoxDB.confirmCompositionAudit(charId, eventBox.id, 30)).rejects.toThrow('必须先拆分');

        const coherentAudit = auditFor(freshBox!, freshMembers, 'coherent');
        await EventBoxDB.commitCompositionAudit(charId, eventBox.id, coherentAudit);
        await MemoryNodeDB.save({ ...freshMembers[0], content: '确认前再次发生来源修订' });
        await expect(EventBoxDB.confirmCompositionAudit(charId, eventBox.id, 40)).rejects.toThrow('已变化');
    });
});
