import { describe, expect, it } from 'vitest';
import type { Message, StoryTheaterEntry } from '../../types';
import type { MemoryNode, MemoryStoryRecallScope, MemoryStoryScope, MemoryVector } from './types';
import { auditEventBoxStoryScopes, buildLegacyStoryScopeReviewFingerprint, canContinueEventBoxScopeOperation, resolveMemoryNodeStoryScopeForGrouping, buildStoryTheaterAncestorCutoffs, restrictStoryRecallScopeForParticipant, buildStoryTheaterRecallScope, canGroupStoryScopedMemories, canShareMemoryNodeStoryScope, canShareMemoryStoryScopeWithNode, filterStoryMessagesForCharacter, canRecallMemoryStoryContainerScope, canRecallMemoryStoryScope, canShareMemoryStoryScope, filterMemoryVectorsForStoryRecallScope, filterStoryMessagesForSharedScene, groupMessagesByMemoryStoryScope, resolveMemoryStoryScopeFromMessages } from './storyScope';

const firstLife: MemoryStoryScope = {
    storyId: 'suyu-main',
    generationId: 'first-life',
    branchId: 'mainline',
    generationLabel: '第一世',
    confidence: 'user_confirmed',
};
const secondLife: MemoryStoryScope = {
    storyId: 'suyu-main',
    generationId: 'second-life',
    branchId: 'mainline',
    generationLabel: '第二世',
    confidence: 'user_confirmed',
};

describe('story memory isolation scope', () => {
    it('keeps same-branch recall for sealed/custom while removing ancestor and sibling grants', () => {
        const scope: MemoryStoryRecallScope = {
            storyId: 'story', generationId: 'life', branchId: 'branch-b',
            confidence: 'user_confirmed',
            allowedBranchIds: ['mainline'],
            ancestorOriginKeys: ['mainline:floor-4'],
            sharedWorldlines: true,
            sharedBranchIds: ['branch-c'],
            sharedBranchAncestorCutoffs: { 'branch-c': { mainline: 3 } },
        };
        expect(restrictStoryRecallScopeForParticipant(scope, 'retain')).toEqual(scope);
        for (const mode of ['sealed', 'custom'] as const) {
            const restricted = restrictStoryRecallScopeForParticipant(scope, mode);
            expect(restricted.storyId).toBe('story');
            expect(restricted.generationId).toBe('life');
            expect(restricted.branchId).toBe('branch-b');
            expect(restricted.allowedBranchIds).toEqual([]);
            expect(restricted.ancestorOriginKeys).toEqual([]);
            expect(restricted.sharedWorldlines).toBe(false);
            expect(restricted.sharedBranchIds).toEqual([]);
            expect(restricted.sharedBranchAncestorCutoffs).toEqual({});
        }
    });


    it('keeps First Life and Second Life separate even when they share one story continuity', () => {
        expect(canShareMemoryStoryScope(firstLife, secondLife)).toBe(false);
        expect(canGroupStoryScopedMemories([firstLife, secondLife])).toBe(false);
    });

    it('requires the same branch as well as the same generation', () => {
        expect(canShareMemoryStoryScope(firstLife, { ...firstLife, branchId: 'white-tower' })).toBe(false);
    });

    it('does not silently mix scoped memories with legacy/unclassified memories', () => {
        expect(canShareMemoryStoryScope(firstLife, undefined)).toBe(false);
        expect(canShareMemoryStoryScope(undefined, secondLife)).toBe(false);
        expect(canShareMemoryStoryScope(undefined, undefined)).toBe(true);
    });

    it('rejects incomplete scope keys', () => {
        expect(canShareMemoryStoryScope({ ...firstLife, generationId: ' ' }, firstLife)).toBe(false);
    });

    it('quarantines explicitly story-tagged legacy nodes without inventing a branch', () => {
        const lifeOneNode = { id: 'legacy-life-one', tags: ['世界线：第一世', '现代阶段分支：现代共同生活'] };
        const branchNode = { id: 'legacy-2019', tags: ['第一世', '体验分支：2019光华大学时空支线'] };
        const contentMarkedNode = { id: 'legacy-content', content: '【剧情《大兰朝》】旧事件', tags: [] };
        const lowercaseContentMarker = { id: 'legacy-lowercase', content: '【story theater】old scene', tags: [] };
        const ordinaryNode = { id: 'ordinary', tags: ['家庭', '工作'] };

        expect(resolveMemoryNodeStoryScopeForGrouping(lifeOneNode).status).toBe('legacy_story_unresolved');
        expect(resolveMemoryNodeStoryScopeForGrouping(branchNode).status).toBe('legacy_story_unresolved');
        expect(resolveMemoryNodeStoryScopeForGrouping(contentMarkedNode).status).toBe('legacy_story_unresolved');
        expect(resolveMemoryNodeStoryScopeForGrouping(lowercaseContentMarker).status).toBe('legacy_story_unresolved');
        expect(resolveMemoryNodeStoryScopeForGrouping(ordinaryNode).status).toBe('unclassified');
        expect(canShareMemoryNodeStoryScope(lifeOneNode, branchNode)).toBe(false);
        expect(canShareMemoryStoryScopeWithNode(undefined, lifeOneNode)).toBe(false);

        const audit = auditEventBoxStoryScopes({
            liveMemoryIds: [lifeOneNode.id, branchNode.id],
            archivedMemoryIds: [],
        }, [lifeOneNode, branchNode]);
        expect(audit.status).toBe('legacy_story_unresolved');
        expect(audit.legacyStoryUnresolvedMemoryIds).toEqual(['legacy-life-one', 'legacy-2019']);
        expect(canContinueEventBoxScopeOperation(undefined, audit)).toBe(false);
    });

    it('does not treat Epistemic-only legacy records as ordinary unclassified memories', () => {
        const epistemicOnly = {
            id: 'epistemic-without-source',
            epistemic: {
                scope: { storyId: 'story', generationId: 'life', branchId: 'main' },
                holderPersonId: 'person-a',
                status: 'active',
            },
            tags: [],
            sourceRefs: [],
        };
        expect(resolveMemoryNodeStoryScopeForGrouping(epistemicOnly).status).toBe('legacy_story_unresolved');
    });

    it('honors a fingerprinted user confirmation that a legacy Story-marked node is general', () => {
        const confirmedGeneral = {
            id: 'legacy-confirmed-general',
            content: '用户逐条核对后确认这是普通生活事实',
            tags: ['第二世'],
            sourceRefs: [],
            legacyStoryScopeStatus: 'confirmed_general' as const,
        };
        const current = {
            ...confirmedGeneral,
            legacyStoryScopeReviewFingerprint: buildLegacyStoryScopeReviewFingerprint(confirmedGeneral),
        };
        expect(resolveMemoryNodeStoryScopeForGrouping(current).status).toBe('unclassified');
        expect(resolveMemoryNodeStoryScopeForGrouping({
            ...current,
            content: '正文已被修改，旧审核不再有效',
        }).status).toBe('legacy_story_unresolved');
        expect(resolveMemoryNodeStoryScopeForGrouping({
            ...confirmedGeneral,
            legacyStoryScopeStatus: 'confirmed_story',
        }).status).toBe('legacy_story_unresolved');
    });

    it('uses every MemorySourceRef when checking EventBox grouping boundaries', () => {
        const mainlineRef = {
            kind: 'story_theater' as const,
            storyId: 'suyu-main',
            generationId: 'second-life',
            branchId: 'mainline',
            messageId: 90,
            originMessageId: 90,
            originBranchId: 'mainline',
            sourceFloor: 12,
            sourceFloorBasis: 'branch_ordinal_v1' as const,
            originConfidence: 'stable' as const,
            sourceRevision: 1,
            recordedAt: 100,
        };
        const siblingRef = { ...mainlineRef, branchId: 'white-tower', messageId: 91, originBranchId: 'white-tower', originMessageId: 91 };
        const mainlineNode = { id: 'source-only-mainline', sourceRefs: [mainlineRef] };
        const sameNode = { id: 'source-only-mainline-2', sourceRefs: [{ ...mainlineRef }] };
        const siblingNode = { id: 'source-only-white-tower', sourceRefs: [siblingRef] };

        expect(canShareMemoryNodeStoryScope(mainlineNode, sameNode)).toBe(true);
        expect(canShareMemoryNodeStoryScope(mainlineNode, siblingNode)).toBe(false);
        expect(canShareMemoryStoryScopeWithNode(undefined, mainlineNode)).toBe(false);
        expect(canShareMemoryStoryScopeWithNode(firstLife, mainlineNode)).toBe(false);
        expect(canShareMemoryStoryScopeWithNode({ ...secondLife, branchId: 'mainline' }, mainlineNode)).toBe(true);
    });

    it('rejects a node whose explicit scope conflicts with any source ref', () => {
        const node = {
            id: 'conflicted-node',
            storyScope: { ...secondLife, branchId: 'mainline' },
            sourceRefs: [{
                kind: 'story_theater' as const,
                storyId: 'suyu-main',
                generationId: 'second-life',
                branchId: 'white-tower',
                messageId: 92,
                originMessageId: 92,
                originBranchId: 'white-tower',
                originConfidence: 'stable' as const,
                recordedAt: 101,
            }],
        };
        expect(canShareMemoryNodeStoryScope(node, { id: 'other', storyScope: { ...secondLife, branchId: 'mainline' } })).toBe(false);
    });

    it('audits mixed EventBox members without mutating the box or the nodes', () => {
        const mainlineRef = {
            kind: 'story_theater' as const,
            storyId: 'suyu-main',
            generationId: 'second-life',
            branchId: 'mainline',
            messageId: 93,
            originMessageId: 93,
            originBranchId: 'mainline',
            originConfidence: 'stable' as const,
            recordedAt: 102,
        };
        const siblingRef = { ...mainlineRef, branchId: 'white-tower', messageId: 94, originBranchId: 'white-tower', originMessageId: 94 };
        const box = {
            id: 'mixed-box',
            liveMemoryIds: ['mainline-member', 'sibling-member'],
            archivedMemoryIds: [],
            summaryNodeId: null,
        };
        const members = [
            { id: 'mainline-member', sourceRefs: [mainlineRef] },
            { id: 'sibling-member', sourceRefs: [siblingRef] },
        ];
        const snapshot = JSON.stringify({ box, members });
        const audit = auditEventBoxStoryScopes(box, members);

        expect(audit.status).toBe('mixed_scope');
        expect(audit.scopedMemoryIds).toEqual(['mainline-member', 'sibling-member']);
        expect(JSON.stringify({ box, members })).toBe(snapshot);
    });

    it('distinguishes mixed classified/unclassified boxes, missing members and consistent scopes', () => {
        const scoped = {
            id: 'scoped',
            storyScope: { ...secondLife, branchId: 'mainline' },
        };
        expect(auditEventBoxStoryScopes({
            liveMemoryIds: ['scoped', 'legacy'],
            archivedMemoryIds: [],
        }, [scoped, { id: 'legacy' }]).status).toBe('mixed_classification');
        expect(auditEventBoxStoryScopes({
            liveMemoryIds: ['scoped', 'missing'],
            archivedMemoryIds: [],
            storyScope: { ...secondLife, branchId: 'mainline' },
        }, [scoped]).status).toBe('missing_members');
        expect(auditEventBoxStoryScopes({
            liveMemoryIds: ['scoped'],
            archivedMemoryIds: [],
            storyScope: { ...secondLife, branchId: 'mainline' },
        }, [scoped]).status).toBe('consistent');
        expect(auditEventBoxStoryScopes({
            liveMemoryIds: ['legacy'],
            archivedMemoryIds: [],
        }, [{ id: 'legacy' }]).status).toBe('legacy_unclassified');
    });

    it('allows missing stale IDs only for unscoped legacy boxes with no known Story members', () => {
        const legacyAudit = auditEventBoxStoryScopes({
            liveMemoryIds: ['legacy-live', 'deleted-live'],
            archivedMemoryIds: ['deleted-archive'],
            summaryNodeId: 'deleted-summary',
        }, [{ id: 'legacy-live' }]);
        expect(legacyAudit.status).toBe('missing_members');
        expect(canContinueEventBoxScopeOperation(undefined, legacyAudit)).toBe(true);

        const scopedAudit = auditEventBoxStoryScopes({
            liveMemoryIds: ['scoped-live', 'deleted-live'],
            archivedMemoryIds: [],
            storyScope: { ...secondLife, branchId: 'mainline' },
        }, [{
            id: 'scoped-live',
            storyScope: { ...secondLife, branchId: 'mainline' },
        }]);
        expect(scopedAudit.status).toBe('missing_members');
        expect(canContinueEventBoxScopeOperation({ ...secondLife, branchId: 'mainline' }, scopedAudit)).toBe(false);

        const mixedAudit = auditEventBoxStoryScopes({
            liveMemoryIds: ['scoped-live', 'legacy-live', 'deleted-live'],
            archivedMemoryIds: [],
        }, [
            { id: 'scoped-live', storyScope: { ...secondLife, branchId: 'mainline' } },
            { id: 'legacy-live' },
        ]);
        expect(mixedAudit.status).toBe('mixed_classification');
        expect(canContinueEventBoxScopeOperation(undefined, mixedAudit)).toBe(false);
    });

    it('allows grouping when every memory has the same complete scope', () => {
        expect(canGroupStoryScopedMemories([firstLife, { ...firstLife }, { ...firstLife }])).toBe(true);
    });

    it('allows explicitly listed ancestors but rejects sibling branches in isolated recall mode', () => {
        const current = {
            ...secondLife,
            branchId: 'white-tower',
            allowedBranchIds: ['mainline'],
            ancestorOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 90])],
        };
        const ancestorSource = [{
            kind: 'story_theater' as const, storyId: 'suyu-main', generationId: 'second-life',
            branchId: 'mainline', messageId: 90, originMessageId: 90, originBranchId: 'mainline',
            originConfidence: 'stable' as const, recordedAt: 1,
        }];
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'white-tower' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' }, ancestorSource)).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' }, [
            { ...ancestorSource[0], originMessageId: 101 },
        ])).toBe(false);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' })).toBe(false);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'other-branch' })).toBe(false);
        expect(canRecallMemoryStoryScope(current, firstLife)).toBe(false);
        const legacySource = [{ kind: 'story_theater' as const, storyId: 'suyu-main', generationId: 'first-life', branchId: 'mainline', messageId: 1, originMessageId: 1, originBranchId: 'mainline', originConfidence: 'legacy_fallback' as const, recordedAt: 1 }];
        expect(canRecallMemoryStoryScope(undefined, firstLife)).toBe(false);
        expect(canRecallMemoryStoryScope(undefined, undefined)).toBe(true);
        expect(canRecallMemoryStoryScope(undefined, undefined, legacySource)).toBe(false);
    });

    it('checks EventBox container visibility separately from member source revisions', () => {
        const current = {
            ...secondLife, branchId: 'white-tower', allowedBranchIds: ['mainline'],
            activeSourceRevisions: { [JSON.stringify(['mainline', 90])]: 2 },
        };
        expect(canRecallMemoryStoryContainerScope(current, { ...secondLife, branchId: 'white-tower' })).toBe(true);
        expect(canRecallMemoryStoryContainerScope(current, { ...secondLife, branchId: 'mainline' })).toBe(true);
        expect(canRecallMemoryStoryContainerScope(current, { ...secondLife, branchId: 'sibling' })).toBe(false);
        expect(canRecallMemoryStoryContainerScope(current, firstLife)).toBe(false);
        expect(canRecallMemoryStoryContainerScope(undefined, firstLife)).toBe(false);
        expect(canRecallMemoryStoryContainerScope(undefined, undefined)).toBe(true);
        expect(canRecallMemoryStoryContainerScope({ ...current, sharedWorldlines: true }, firstLife)).toBe(true);
    });

    it('rejects superseded source revisions while preserving the revision frozen in a child fork', () => {
        const current = {
            ...secondLife,
            branchId: 'white-tower',
            allowedBranchIds: ['mainline'],
            ancestorOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 90])],
            activeSourceRevisions: { [JSON.stringify(['mainline', 90])]: 1 },
        };
        const ancestor = { ...secondLife, branchId: 'mainline' };
        const source = {
            kind: 'story_theater' as const, storyId: 'suyu-main', generationId: 'second-life',
            branchId: 'mainline', messageId: 90, originMessageId: 90, originBranchId: 'mainline',
            originConfidence: 'stable' as const, recordedAt: 1,
        };
        expect(canRecallMemoryStoryScope(current, ancestor, [{ ...source, sourceRevision: 1 }])).toBe(true);
        expect(canRecallMemoryStoryScope(current, ancestor, [{ ...source, sourceRevision: 2 }])).toBe(false);
        expect(canRecallMemoryStoryScope(current, ancestor, [source])).toBe(false);

        // The child branch's copied floor still advertises revision 1 even if
        // the parent branch later rerolls its own floor to revision 2.
        const childSnapshotScope = {
            ...current,
            activeSourceRevisions: { [JSON.stringify(['mainline', 90])]: 1 },
        };
        expect(canRecallMemoryStoryScope(childSnapshotScope, ancestor, [{ ...source, sourceRevision: 1 }])).toBe(true);

        const currentBranchSource = {
            ...source, branchId: 'white-tower', messageId: 101,
            originBranchId: 'white-tower', originMessageId: 101,
        };
        const currentBranchScope = {
            ...secondLife, branchId: 'white-tower',
            activeSourceRevisions: { [JSON.stringify(['white-tower', 101])]: 2 },
        };
        expect(canRecallMemoryStoryScope(currentBranchScope, currentBranchScope, [{ ...currentBranchSource, sourceRevision: 2 }])).toBe(true);
        expect(canRecallMemoryStoryScope(currentBranchScope, currentBranchScope, [{ ...currentBranchSource, sourceRevision: 1 }])).toBe(false);
    });

    it('does not let shared-story mode bypass a verified ancestor fork cutoff', () => {
        const current = {
            ...secondLife,
            branchId: 'white-tower',
            sharedWorldlines: true,
            allowedBranchIds: ['mainline'],
            ancestorOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 100])],
        };
        const ancestor = { ...secondLife, branchId: 'mainline' };
        const source = {
            kind: 'story_theater' as const, storyId: 'suyu-main', generationId: 'second-life',
            branchId: 'mainline', messageId: 101, originMessageId: 101, originBranchId: 'mainline',
            originConfidence: 'stable' as const, recordedAt: 1,
        };
        expect(canRecallMemoryStoryScope(current, ancestor, [{ ...source, originMessageId: 100 }])).toBe(true);
        expect(canRecallMemoryStoryScope(current, ancestor, [source])).toBe(false);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'sibling' })).toBe(true);
    });

    it('filters vectors by confirmed story scope before topK so sibling hits cannot crowd out the active branch', () => {
        const currentScope = { ...secondLife, branchId: 'white-tower', allowedBranchIds: ['mainline'], ancestorOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 90])] };
        const siblingNodes = Array.from({ length: 30 }, (_, index) => ({
            id: `sibling-${index}`,
            embedded: true,
            archived: false,
            storyScope: { ...secondLife, branchId: 'other-branch' },
        }));
        const siblingVectors: MemoryVector[] = siblingNodes.map(node => ({
            memoryId: node.id,
            charId: 'story-theater:char',
            vector: new Float32Array([1, 0]),
            dimensions: 2,
        }));
        const ancestorNode = {
            id: 'allowed-ancestor',
            embedded: true,
            archived: false,
            storyScope: { ...secondLife, branchId: 'mainline' },
            sourceRefs: [{
                kind: 'story_theater', storyId: 'suyu-main', generationId: 'second-life',
                branchId: 'mainline', messageId: 90, originMessageId: 90, originBranchId: 'mainline',
                originConfidence: 'stable', recordedAt: 1,
            }],
        };
        const currentNode = {
            id: 'current-branch-hit',
            embedded: true,
            archived: false,
            storyScope: currentScope,
        };
        const vectors: MemoryVector[] = [
            ...siblingVectors,
            { memoryId: ancestorNode.id, charId: 'story-theater:char', vector: new Float32Array([1, 0]), dimensions: 2 },
            { memoryId: currentNode.id, charId: 'story-theater:char', vector: new Float32Array([1, 0]), dimensions: 2 },
        ];
        const nodes = [...siblingNodes, ancestorNode, currentNode] as Pick<MemoryNode, 'id' | 'embedded' | 'archived' | 'storyScope' | 'sourceRefs'>[];

        const eligible = filterMemoryVectorsForStoryRecallScope(vectors, nodes, currentScope);

        expect(eligible.map(vector => vector.memoryId)).toEqual(['allowed-ancestor', 'current-branch-hit']);
    });

    it('excludes unclassified, archived, and unembedded vectors from scoped ranking', () => {
        const requested = { ...secondLife, branchId: 'white-tower' };
        const nodes = [
            { id: 'valid', embedded: true, archived: false, storyScope: requested },
            { id: 'legacy', embedded: true, archived: false, storyScope: undefined },
            { id: 'archived', embedded: true, archived: true, storyScope: requested },
            { id: 'not-embedded', embedded: false, archived: false, storyScope: requested },
        ] as Pick<MemoryNode, 'id' | 'embedded' | 'archived' | 'storyScope'>[];
        const vectors: MemoryVector[] = nodes.map(node => ({
            memoryId: node.id,
            charId: 'story-theater:char',
            vector: new Float32Array([1, 0]),
            dimensions: 2,
        }));

        expect(filterMemoryVectorsForStoryRecallScope(vectors, nodes, requested).map(vector => vector.memoryId)).toEqual(['valid']);
    });

    it('recalls every confirmed generation and branch when shared-worldline mode is enabled', () => {
        const current = { ...secondLife, branchId: 'white-tower', sharedWorldlines: true };
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'mainline' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, branchId: 'another-if' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, firstLife)).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...firstLife, branchId: 'first-life-if' })).toBe(true);
        expect(canRecallMemoryStoryScope(current, { ...secondLife, storyId: 'another-story' })).toBe(false);
        expect(canRecallMemoryStoryScope(current, undefined)).toBe(false);
    });

    it('splits extraction buffers at real-time companion generation boundaries without reordering messages', () => {
        const message = (id: string, scope?: MemoryStoryScope) => ({
            id,
            metadata: scope ? { source: 'story_theater_memory', memoryStoryScope: scope } : { source: 'chat' },
        });
        const grouped = groupMessagesByMemoryStoryScope([
            message('a1', firstLife),
            message('a2', firstLife),
            message('legacy'),
            message('b1', secondLife),
            message('b2', secondLife),
        ]);
        expect(grouped.map(group => group.map(row => row.id))).toEqual([
            ['a1', 'a2'],
            ['legacy'],
            ['b1', 'b2'],
        ]);
    });

    it('infers a scope only when an entire extraction batch contains the same confirmed Story Theater mirror scope', () => {
        const mirror = (scope: MemoryStoryScope): Pick<Message, 'metadata'> => ({
            metadata: { source: 'story_theater_memory', memoryStoryScope: scope },
        });
        expect(resolveMemoryStoryScopeFromMessages([mirror(secondLife), mirror({ ...secondLife })])).toEqual(secondLife);
        expect(resolveMemoryStoryScopeFromMessages([mirror(firstLife), mirror(secondLife)])).toBeUndefined();
        expect(resolveMemoryStoryScopeFromMessages([mirror(secondLife), { metadata: { source: 'chat' } }])).toBeUndefined();
        expect(resolveMemoryStoryScopeFromMessages([{ metadata: { source: 'story_theater_memory' } }])).toBeUndefined();
    });

    it('lists shared sibling branches without treating ancestors as siblings', () => {
        const root = {
            id: 'mainline',
            memoryIdentity: { storyId: 'suyu-main', generationId: 'second-life', generationLabel: '第二世', confirmedBy: 'user', updatedAt: 1 },
            writesToCharacterMemory: false,
        } as StoryTheaterEntry;
        const child = {
            id: 'white-tower',
            memoryIdentity: root.memoryIdentity,
            memoryRecallMode: 'shared_story',
            writesToCharacterMemory: false,
            branch: { rootId: 'mainline', parentId: 'mainline', name: '白塔', forkFloor: 12, forkFloorOrdinal: 12,
                forkOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 90])] },
        } as StoryTheaterEntry;
        const sibling = {
            id: 'dream-branch',
            memoryIdentity: root.memoryIdentity,
            writesToCharacterMemory: false,
            branch: { rootId: 'mainline', parentId: 'mainline', name: '梦境', forkFloor: 8, forkFloorOrdinal: 8,
                forkOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 70])] },
        } as StoryTheaterEntry;
        const otherGeneration = {
            id: 'first-life-branch',
            memoryIdentity: { ...root.memoryIdentity, generationId: 'first-life', generationLabel: '第一世' },
            writesToCharacterMemory: false,
        } as StoryTheaterEntry;
        const currentFloor = {
            id: 120, charId: 'story-theater:white-tower', role: 'assistant', type: 'text',
            content: '当前分支公开前情', timestamp: 1,
            metadata: { source: 'story_theater', theaterId: 'white-tower', theaterRevision: 2,
                theaterOriginBranchId: 'mainline', theaterOriginMessageId: 90, theaterOriginFloor: 12 },
        } as Message;
        const siblingFloor = {
            id: 220, charId: 'story-theater:dream-branch', role: 'assistant', type: 'text',
            content: '兄弟分支公开前情', timestamp: 1,
            metadata: { source: 'story_theater', theaterId: 'dream-branch', theaterRevision: 3,
                theaterOriginBranchId: 'mainline', theaterOriginMessageId: 70, theaterOriginFloor: 7 },
        } as Message;
        const scope = buildStoryTheaterRecallScope(child, [root, child, sibling, otherGeneration], [currentFloor, siblingFloor]);
        expect(scope?.allowedBranchIds).toEqual(['mainline']);
        expect(scope?.sharedBranchIds).toEqual(['dream-branch']);
        expect(scope?.sharedBranchAncestorCutoffs).toEqual({ 'dream-branch': { mainline: 8 } });
        expect(scope?.activeSourceRevisions).toEqual({
            [JSON.stringify(['mainline', 90])]: 2,
            [JSON.stringify(['white-tower', 'mainline', 90])]: 2,
            [JSON.stringify(['dream-branch', 'mainline', 70])]: 3,
        });

        const siblingMirror = {
            id: 901, charId: 'char-1', role: 'assistant', type: 'text', content: '兄弟分支公开记忆', timestamp: 1,
            metadata: {
                source: 'story_theater_memory',
                memoryStoryScope: { storyId: 'suyu-main', generationId: 'second-life', branchId: 'dream-branch' },
                theaterKnowledgeAudience: 'public_story', theaterKnowledgeAcquisition: 'seen',
                theaterOriginConfidence: 'stable', theaterOriginBranchId: 'mainline',
                theaterOriginMessageId: 70, theaterOriginFloor: 7, theaterRevision: 3, theaterCentralId: 220,
            },
        } as Message;
        expect(filterStoryMessagesForCharacter([siblingMirror], scope, 'char-1')).toEqual([siblingMirror]);
        expect(filterStoryMessagesForSharedScene([siblingMirror], scope)).toEqual([siblingMirror]);
        expect(filterStoryMessagesForCharacter([{
            ...siblingMirror, metadata: { ...siblingMirror.metadata, theaterRevision: 2 },
        } as Message], scope, 'char-1')).toEqual([]);
        expect(filterStoryMessagesForCharacter([{
            ...siblingMirror, metadata: { ...siblingMirror.metadata, theaterOriginFloor: 9 },
        } as Message], scope, 'char-1')).toEqual([]);
        expect(filterStoryMessagesForCharacter([{
            ...siblingMirror, metadata: { ...siblingMirror.metadata, theaterKnowledgeAudience: 'recipients',
                theaterKnowledgeRecipientCharacterIds: ['char-1'] },
        } as Message], scope, 'char-1')).toEqual([]);
        const legacyChild = { ...child, branch: { ...child.branch, forkOriginKeys: [] } };
        const legacyScope = buildStoryTheaterRecallScope(legacyChild, [root, legacyChild, sibling]);
        expect(legacyScope?.allowedBranchIds).toEqual([]);
        expect(legacyScope?.sharedBranchIds).toEqual(['dream-branch']);
    });

    it('can build a bounded branch-world scope even when normal character-memory writeback is enabled', () => {
        const root = {
            id: 'mainline',
            memoryIdentity: { storyId: 'suyu-main', generationId: 'second-life', generationLabel: '第二世', confirmedBy: 'user', updatedAt: 1 },
            writesToCharacterMemory: false,
        } as StoryTheaterEntry;
        const child = {
            id: 'branch-writeback',
            memoryIdentity: root.memoryIdentity,
            writesToCharacterMemory: true,
            branch: { rootId: 'mainline', parentId: 'mainline', name: 'branch', forkFloor: 3,
                forkFloorOrdinal: 3, forkOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 3])] },
        } as StoryTheaterEntry;
        expect(buildStoryTheaterRecallScope(child, [root, child])).toBeUndefined();
        const scope = buildStoryTheaterRecallScope(child, [root, child], [], true);
        expect(scope).toMatchObject({ storyId: 'suyu-main', generationId: 'second-life', branchId: 'branch-writeback' });
        expect(scope?.allowedBranchIds).toEqual(['mainline']);
    });

    it('builds a revision-bound branch scope and only keeps explicitly public inherited floors', () => {
        const root = {
            id: 'mainline',
            memoryIdentity: { storyId: 'suyu-main', generationId: 'second-life', generationLabel: '第二世', confirmedBy: 'user', updatedAt: 1 },
            writesToCharacterMemory: false,
        } as StoryTheaterEntry;
        const child = {
            id: 'white-tower',
            memoryIdentity: root.memoryIdentity,
            writesToCharacterMemory: false,
            branch: {
                rootId: 'mainline', parentId: 'mainline', name: '白塔', forkFloor: 12, forkFloorOrdinal: 12,
                forkOriginKeys: [JSON.stringify(['suyu-main', 'mainline', 90])],
            },
        } as StoryTheaterEntry;
        const activeFloor = {
            id: 120, charId: 'story-theater:white-tower', role: 'assistant', type: 'text',
            content: '当前分支正文', timestamp: 1,
            metadata: {
                source: 'story_theater', theaterId: 'white-tower', theaterRevision: 2,
                theaterOriginBranchId: 'mainline', theaterOriginMessageId: 90,
            },
        } as Message;
        const scope = buildStoryTheaterRecallScope(child, [root, child], [activeFloor]);
        expect(scope?.allowedBranchIds).toEqual(['mainline']);
        expect(scope?.ancestorOriginKeys).toEqual([JSON.stringify(['suyu-main', 'mainline', 90])]);
        expect(scope?.activeSourceRevisions).toEqual({
            [JSON.stringify(['mainline', 90])]: 2,
            [JSON.stringify(['white-tower', 'mainline', 90])]: 2,
        });
        expect(buildStoryTheaterAncestorCutoffs(child, [root, child])).toEqual({ mainline: 12 });
        const legacyChild = { ...child, branch: { ...child.branch, forkFloorOrdinal: undefined } };
        expect(buildStoryTheaterAncestorCutoffs(legacyChild, [root, legacyChild])).toEqual({});

        const publicAncestor = {
            id: 900, charId: 'char-1', role: 'assistant', type: 'text', content: '公开前情', timestamp: 1,
            metadata: {
                source: 'story_theater_memory', theaterKnowledgeAudience: 'public_story', theaterKnowledgeAcquisition: 'seen',
                memoryStoryScope: { storyId: 'suyu-main', generationId: 'second-life', branchId: 'mainline' },
                theaterOriginConfidence: 'stable', theaterOriginBranchId: 'mainline',
                theaterOriginMessageId: 90, theaterRevision: 2, theaterCentralId: 120,
            },
        } as Message;
        const privateAncestor = {
            ...publicAncestor, id: 901,
            metadata: { ...publicAncestor.metadata, theaterKnowledgeAudience: 'holder_only' },
        } as Message;
        const sibling = {
            ...publicAncestor, id: 902,
            metadata: { ...publicAncestor.metadata, memoryStoryScope: { ...publicAncestor.metadata!.memoryStoryScope, branchId: 'sibling' } },
        } as Message;
        const staleRevision = {
            ...publicAncestor, id: 903,
            metadata: { ...publicAncestor.metadata, theaterRevision: 1 },
        } as Message;
        const legacy = {
            ...publicAncestor, id: 904,
            metadata: { source: 'story_theater_memory', theaterKnowledgeAudience: 'public_story' },
        } as Message;

        expect(filterStoryMessagesForSharedScene(
            [publicAncestor, privateAncestor, sibling, staleRevision, legacy], scope,
        )).toEqual([publicAncestor]);

        const recipientMirror = {
            ...publicAncestor, id: 905,
            metadata: {
                ...publicAncestor.metadata,
                theaterKnowledgeAudience: 'recipients',
                theaterKnowledgeRecipientCharacterIds: ['char-1'],
                theaterKnowledgeAcquisition: 'heard',
            },
        } as Message;
        expect(filterStoryMessagesForCharacter(
            [publicAncestor, recipientMirror, privateAncestor, sibling, staleRevision, legacy], scope, 'char-1',
        )).toEqual([publicAncestor, recipientMirror]);
        expect(filterStoryMessagesForCharacter(
            [publicAncestor, recipientMirror], scope, 'char-2',
        )).toEqual([publicAncestor]);
        expect(buildStoryTheaterRecallScope({ ...child, memoryIdentity: undefined } as StoryTheaterEntry, [child])).toBeUndefined();
    });

});
