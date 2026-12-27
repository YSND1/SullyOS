import { describe, expect, it } from 'vitest';
import type { ExportedVector, MemoryPalaceExportFile } from './export';
import type { Anticipation, EventBox, MemoryLink, MemoryNode, MemoryStoryScope, RoomPlate } from './types';
import { fingerprintMemoryPalaceOverwriteSnapshot, planMemoryPalaceOverwrite, type MemoryPalaceOverwriteSnapshot } from './overwrite';
import { memoryContentWithDates } from './relativeTime';

const scopeA: MemoryStoryScope = {
    storyId: 'story-a', storyLabel: '故事 A',
    generationId: 'life-2', generationLabel: '第二世',
    branchId: 'branch-a', confidence: 'user_confirmed',
};
const scopeB: MemoryStoryScope = {
    storyId: 'story-a', storyLabel: '故事 A',
    generationId: 'life-1', generationLabel: '第一世',
    branchId: 'branch-b', confidence: 'user_confirmed',
};

function node(id: string, storyScope?: MemoryStoryScope, extra: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id, charId: 'target', content: id, room: 'living_room', tags: [],
        importance: 5, mood: 'neutral', embedded: false,
        createdAt: 10, lastAccessedAt: 10, accessCount: 0,
        ...(storyScope ? { storyScope } : {}),
        ...extra,
    };
}

function box(id: string, storyScope: MemoryStoryScope | undefined, members: string[]): EventBox {
    return {
        id, charId: 'target', ...(storyScope ? { storyScope } : {}),
        name: id, tags: [], summaryNodeId: null,
        liveMemoryIds: [...members], archivedMemoryIds: [],
        compressionCount: 0, createdAt: 10, updatedAt: 10, lastCompressedAt: null,
    };
}

function sourceFile(nodes: MemoryNode[], boxes: EventBox[] = [], extras: {
    anticipations?: Anticipation[]; roomPlates?: RoomPlate[]; vectors?: ExportedVector[]; links?: MemoryLink[];
} = {}): MemoryPalaceExportFile {
    return {
        type: 'sully_memory_palace_export', version: 1, exportedAt: 10,
        exportedAtISO: new Date(10).toISOString(), includeVectors: false, note: '',
        characters: [{
            charId: 'source', charName: 'source',
            counts: { nodes: nodes.length, eventBoxes: boxes.length, anticipations: 0, vectors: 0 },
            embeddingModels: [], nodes, eventBoxes: boxes, links: extras.links,
            anticipations: extras.anticipations || [],
            roomPlates: extras.roomPlates || [],
            vectors: extras.vectors,
        }],
    };
}

function snapshot(overrides: Partial<MemoryPalaceOverwriteSnapshot> = {}): MemoryPalaceOverwriteSnapshot {
    return {
        nodes: [], eventBoxes: [], vectors: [], links: [],
        anticipations: [], roomPlates: [], character: { memories: [] },
        ...overrides,
    };
}

describe('Memory Palace overwrite preview fingerprint', () => {
    it('changes when any persisted memory field, vector value, relationship, or RoomPlate changes', () => {
        const initial = snapshot({
            nodes: [node('a', scopeA)],
            vectors: [{ memoryId: 'a', charId: 'target', vector: new Float32Array([0.1, 0.2]), dimensions: 2, model: 'embed-v1' }],
        });
        const base = fingerprintMemoryPalaceOverwriteSnapshot(initial);
        expect(fingerprintMemoryPalaceOverwriteSnapshot({
            ...initial,
            nodes: [{ ...initial.nodes[0], importance: 9 }],
        })).not.toBe(base);
        expect(fingerprintMemoryPalaceOverwriteSnapshot({
            ...initial,
            vectors: [{ ...initial.vectors[0], vector: new Float32Array([0.1, 0.3]) }],
        })).not.toBe(base);
        expect(fingerprintMemoryPalaceOverwriteSnapshot({
            ...initial,
            links: [{ id: 'l1', sourceId: 'a', targetId: 'b', type: 'temporal', strength: 0.3 }],
        })).not.toBe(base);
    });
});

describe('Memory Palace overwrite dry-run planner', () => {
    it('replaces only the exact Story / Generation / Branch and preserves unclassified / sibling rows', () => {
        const current = snapshot({
            nodes: [
                node('old-a1', scopeA),
                node('old-a2', scopeA),
                node('old-b', scopeB),
                node('old-legacy'),
            ],
            eventBoxes: [box('box-a', scopeA, ['old-a1', 'old-a2'])],
        });
        const incoming = sourceFile([
            node('new-a', scopeA, { eventBoxId: 'new-box-a' }),
            node('new-b', scopeB),
            node('new-legacy'),
        ], [box('new-box-a', scopeA, ['new-a'])]);
        const plan = planMemoryPalaceOverwrite(incoming, 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, current);

        expect(plan.deleteNodeIds).toEqual(['old-a1', 'old-a2']);
        expect(plan.deleteEventBoxIds).toEqual(['box-a']);
        expect(plan.importNodes).toHaveLength(1);
        expect(plan.importNodes[0].storyScope?.generationId).toBe('life-2');
        expect(plan.importEventBoxes).toHaveLength(1);
        expect(plan.replaceAnticipations).toBe(false);
        expect(plan.replaceRoomPlates).toBe(false);
        expect(plan.skippedIncoming.some(item => item.id === 'new-legacy')).toBe(true);
    });

    it('protects cross-scope links, profile-linked memories, and their event-box members', () => {
        const current = snapshot({
            nodes: [
                node('linked', scopeA),
                node('cross-edge', scopeA),
                node('ordinary', scopeA),
                node('sibling', scopeB),
            ],
            links: [{
                id: 'edge-cross', sourceId: 'cross-edge', targetId: 'sibling',
                type: 'temporal', strength: 0.5,
            } as MemoryLink],
            eventBoxes: [
                box('box-protected', scopeA, ['linked', 'ordinary']),
            ],
            character: { memories: [{ palaceMemoryId: 'linked' }] } as any,
        });
        const plan = planMemoryPalaceOverwrite(sourceFile([node('incoming', scopeA)]), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, current);

        expect(plan.deleteNodeIds).toEqual([]);
        expect(plan.deleteEventBoxIds).toEqual([]);
        expect(plan.protectedNodes.map(item => item.id).sort()).toEqual(['cross-edge', 'linked', 'ordinary']);
        expect(plan.protectedEventBoxes.map(item => item.id)).toContain('box-protected');
    });

    it('remaps RoomPlate source IDs to the imported node IDs', () => {
        const source = node('source-for-plate', scopeA);
        const incoming = sourceFile([source], [], {
            roomPlates: [{
                id: 'source-char:user_room',
                charId: 'source-char',
                room: 'user_room',
                entries: [{
                    id: 'source-entry',
                    text: '有来源的门牌事实',
                    firstLearnedAt: 1,
                    updatedAt: 1,
                    sourceCount: 1,
                    sourceMemoryIds: [source.id],
                }],
                updatedAt: 1,
                version: 1,
            }],
        });
        const plan = planMemoryPalaceOverwrite(incoming, 'target-char', { mode: 'character' }, snapshot());
        const importedSourceId = plan.importNodes[0].id;
        expect(plan.replaceRoomPlates[0].entries[0].sourceMemoryIds).toEqual([importedSourceId]);
    });

    it('protects the selected source chain when a selected derived node is protected', () => {
        const source = node('source-a', scopeA);
        const derived = node('derived-a', scopeA, { sourceId: source.id });
        const sibling = node('sibling-b', scopeB);
        const plan = planMemoryPalaceOverwrite(sourceFile([node('replacement', scopeA)]), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, snapshot({
            nodes: [source, derived, sibling],
            links: [{ id: 'cross-edge', sourceId: derived.id, targetId: sibling.id, type: 'person', strength: 0.5 }],
        }));
        expect(plan.deleteNodeIds).toEqual([]);
        expect(plan.protectedNodes.map(item => item.id).sort()).toEqual(['derived-a', 'source-a']);
    });

    it('restores verified relative-time text before reusing its matching vector', () => {
        const originalContent = '明天和苏予见面';
        const anchored = {
            ...node('relative-time'),
            relativeTimeAnchor: { messageId: 10, timestamp: 1_800_000_000_000, timeZone: 'Asia/Shanghai' },
        } as MemoryNode;
        const exportedContent = memoryContentWithDates({ ...anchored, content: originalContent }, true);
        const incoming = {
            ...anchored,
            content: exportedContent,
            relativeTimeExport: { version: 1, originalContent },
        } as MemoryNode;
        const plan = planMemoryPalaceOverwrite(sourceFile([incoming], [], {
            vectors: [{ memoryId: incoming.id, model: 'embed-v1', dimensions: 2, vector: [0.1, 0.2] }],
        }), 'target', { mode: 'character' }, snapshot(), { expectedEmbeddingModel: 'embed-v1' });
        expect(plan.importNodes[0].content).toBe(originalContent);
        expect(plan.importNodes[0].relativeTimeAnchor).toEqual(anchored.relativeTimeAnchor);
        expect(plan.importNodes[0].embedded).toBe(true);
        expect(plan.importVectors).toHaveLength(1);
    });

    it('preserves edited readable text but drops its stale anchor and vector', () => {
        const originalContent = '明天和苏予见面';
        const anchored = {
            ...node('relative-time-edited'),
            relativeTimeAnchor: { messageId: 10, timestamp: 1_800_000_000_000, timeZone: 'Asia/Shanghai' },
        } as MemoryNode;
        const exportedContent = memoryContentWithDates({ ...anchored, content: originalContent }, true);
        const edited = {
            ...anchored,
            content: exportedContent + '，后来改为后天',
            relativeTimeExport: { version: 1, originalContent },
        } as MemoryNode;
        const plan = planMemoryPalaceOverwrite(sourceFile([edited], [], {
            vectors: [{ memoryId: edited.id, model: 'embed-v1', dimensions: 2, vector: [0.1, 0.2] }],
        }), 'target', { mode: 'character' }, snapshot(), { expectedEmbeddingModel: 'embed-v1' });
        expect(plan.importNodes[0].content).toBe(edited.content);
        expect(plan.importNodes[0].relativeTimeAnchor).toBeUndefined();
        expect(plan.importNodes[0].embedded).toBe(false);
        expect(plan.importVectors).toHaveLength(0);
    });

    it('rejects unsupported relationship types and out-of-range strengths', () => {
        const incoming = sourceFile([
            node('a', scopeA),
            node('b', scopeA),
        ], [], {
            links: [
                { id: 'bad-type', sourceId: 'a', targetId: 'b', type: 'unknown' as any, strength: 0.5 },
                { id: 'bad-strength', sourceId: 'a', targetId: 'b', type: 'person', strength: 100 },
            ],
        });
        const plan = planMemoryPalaceOverwrite(incoming, 'target', { mode: 'character' }, snapshot(), {
            expectedEmbeddingModel: 'embed-v1',
        });
        expect(plan.importLinks).toEqual([]);
        expect(plan.skippedIncoming.map(item => item.id)).toEqual(['bad-type', 'bad-strength']);
    });

    it('protects a source node when an out-of-scope derived memory still depends on it', () => {
        const current = snapshot({
            nodes: [
                node('source-a', scopeA),
                node('derived-b', scopeB, { sourceId: 'source-a' }),
                node('unrelated-a', scopeA),
            ],
        });
        const plan = planMemoryPalaceOverwrite(sourceFile([node('replacement-a', scopeA)]), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, current);
        expect(plan.deleteNodeIds).toEqual(['unrelated-a']);
        expect(plan.protectedNodes.map(item => item.id)).toContain('source-a');
    });

    it('only full-character overwrite may replace unscoped rows, anticipations, and RoomPlates', () => {
        const oldPlate: RoomPlate = {
            id: 'target:user_room', charId: 'target', room: 'user_room',
            entries: [{ id: 'old', text: 'legacy', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }],
            updatedAt: 1, version: 1,
        };
        const anticipation: Anticipation = {
            id: 'old-ant', charId: 'target', content: 'old hope',
            status: 'active', createdAt: 1, anchoredAt: null, resolvedAt: null,
        };
        const incomingPlate: RoomPlate = {
            ...oldPlate, id: 'source:user_room', charId: 'source',
            entries: [{ id: 'new', text: 'new plate', firstLearnedAt: 2, updatedAt: 2, sourceCount: 1 }],
        };
        const full = planMemoryPalaceOverwrite(sourceFile(
            [node('incoming-unclassified')],
            [],
            { anticipations: [{ ...anticipation, id: 'new-ant', charId: 'source' }], roomPlates: [incomingPlate] },
        ), 'target', { mode: 'character' }, snapshot({
            nodes: [node('old-unclassified')],
            anticipations: [anticipation],
            roomPlates: [oldPlate],
        }));

        expect(full.deleteNodeIds).toContain('old-unclassified');
        expect(full.replaceAnticipations).toBe(true);
        expect(full.replaceRoomPlates).toBe(true);
        expect(full.importAnticipations).toHaveLength(1);
        expect(full.importRoomPlates).toHaveLength(1);

        const scoped = planMemoryPalaceOverwrite(sourceFile(
            [node('incoming-unclassified')],
            [],
            { anticipations: [{ ...anticipation, id: 'new-ant', charId: 'source' }], roomPlates: [incomingPlate] },
        ), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, snapshot({ anticipations: [anticipation], roomPlates: [oldPlate] }));

        expect(scoped.deleteNodeIds).toEqual([]);
        expect(scoped.replaceAnticipations).toBe(false);
        expect(scoped.replaceRoomPlates).toBe(false);
        expect(scoped.importAnticipations).toHaveLength(0);
        expect(scoped.importRoomPlates).toHaveLength(0);
    });

    it('remaps only complete same-scope relationship edges to newly imported node IDs', () => {
        const incoming = sourceFile([
            node('edge-a', scopeA),
            node('edge-b', scopeA),
            node('other-generation', scopeB),
        ], [], {
            links: [
                { id: 'valid-edge', sourceId: 'edge-a', targetId: 'edge-b', type: 'causal', strength: 0.8 },
                { id: 'cross-generation-edge', sourceId: 'edge-a', targetId: 'other-generation', type: 'person', strength: 0.6 },
                { id: 'missing-endpoint-edge', sourceId: 'edge-a', targetId: 'not-exported', type: 'temporal', strength: 0.4 },
            ],
        });
        const plan = planMemoryPalaceOverwrite(incoming, 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, snapshot());

        expect(plan.importLinks).toHaveLength(1);
        expect(plan.importLinks[0].sourceId).toBe(plan.importNodes.find(item => item.content === 'edge-a')?.id);
        expect(plan.importLinks[0].targetId).toBe(plan.importNodes.find(item => item.content === 'edge-b')?.id);
        expect(plan.importLinks[0].id).not.toBe('valid-edge');
        expect(plan.skippedIncoming.map(item => item.id)).toEqual(expect.arrayContaining([
            'cross-generation-edge', 'missing-endpoint-edge',
        ]));
        expect(plan.counts.importLinks).toBe(1);
    });

    it('repairs an explicitly listed legacy box member back-reference, but skips conflicting membership', () => {
        const legacyMember = node('legacy-member', scopeA);
        const repaired = planMemoryPalaceOverwrite(
            sourceFile([legacyMember], [box('legacy-box', scopeA, ['legacy-member'])]),
            'target',
            { mode: 'story_generation_branch', storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a' },
            snapshot(),
        );
        expect(repaired.importEventBoxes).toHaveLength(1);
        expect(repaired.importNodes[0].eventBoxId).toBe(repaired.importEventBoxes[0].id);

        const conflictingMember = node('conflict-member', scopeA, { eventBoxId: 'different-box' });
        const invalid = planMemoryPalaceOverwrite(
            sourceFile([conflictingMember], [box('declared-box', scopeA, ['conflict-member'])]),
            'target',
            { mode: 'story_generation_branch', storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a' },
            snapshot(),
        );
        expect(invalid.importNodes).toHaveLength(0);
        expect(invalid.importEventBoxes).toHaveLength(0);
        expect(invalid.skippedIncoming.some(item => item.id === 'declared-box')).toBe(true);
    });

    it('protects a scoped EventBox when an out-of-scope node points to it but is absent from its member list', () => {
        const targetNode = node('target-member', scopeA, { eventBoxId: 'box-a' });
        const siblingNode = node('sibling-hidden-member', scopeB, { eventBoxId: 'box-a' });
        const current = snapshot({
            nodes: [targetNode, siblingNode],
            eventBoxes: [box('box-a', scopeA, ['target-member'])],
        });
        const plan = planMemoryPalaceOverwrite(sourceFile([node('replacement', scopeA)]), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, current);

        expect(plan.deleteNodeIds).toEqual([]);
        expect(plan.deleteEventBoxIds).toEqual([]);
        expect(plan.protectedNodes.map(item => item.id)).toContain('target-member');
        expect(plan.protectedEventBoxes.map(item => item.id)).toContain('box-a');
    });

    it('protects an EventBox when a listed member explicitly points to another box', () => {
        const conflicting = node('conflicting-member', scopeA, { eventBoxId: 'other-box' });
        const current = snapshot({
            nodes: [conflicting],
            eventBoxes: [box('box-a', scopeA, ['conflicting-member'])],
        });
        const plan = planMemoryPalaceOverwrite(sourceFile([node('replacement', scopeA)]), 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, current);

        expect(plan.deleteNodeIds).toEqual([]);
        expect(plan.deleteEventBoxIds).toEqual([]);
        expect(plan.protectedNodes.map(item => item.id)).toContain('conflicting-member');
        expect(plan.protectedEventBoxes.map(item => item.id)).toContain('box-a');
    });

    it('allows a revived live member to remain in summaryCoveredMemoryIds', () => {
        const revived = node('revived-member', scopeA, { eventBoxId: 'source-box' });
        const sourceBox = box('source-box', scopeA, ['revived-member']);
        sourceBox.summaryCoveredMemoryIds = ['revived-member'];
        const plan = planMemoryPalaceOverwrite(
            sourceFile([revived], [sourceBox]),
            'target',
            { mode: 'story_generation_branch', storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a' },
            snapshot(),
        );

        expect(plan.importNodes).toHaveLength(1);
        expect(plan.importEventBoxes).toHaveLength(1);
        expect(plan.importEventBoxes[0].summaryCoveredMemoryIds).toEqual([plan.importNodes[0].id]);
    });

    it('rejects an EventBox that lists the same node as both live and archived', () => {
        const member = node('double-listed', scopeA, { eventBoxId: 'source-box' });
        const sourceBox = box('source-box', scopeA, ['double-listed']);
        sourceBox.archivedMemoryIds = ['double-listed'];
        const plan = planMemoryPalaceOverwrite(
            sourceFile([member], [sourceBox]),
            'target',
            { mode: 'story_generation_branch', storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a' },
            snapshot(),
        );

        expect(plan.importNodes).toHaveLength(0);
        expect(plan.importEventBoxes).toHaveLength(0);
        expect(plan.skippedIncoming.some(item => item.id === 'source-box')).toBe(true);
    });

    it('keeps predecessor ownership when a successor summary covers prior-box nodes', () => {
        const priorNode = node('prior-node', scopeA, { eventBoxId: 'prior-box' });
        const successorSummary = node('successor-summary', scopeA, {
            eventBoxId: 'successor-box',
            isBoxSummary: true,
        });
        const priorBox = box('prior-box', scopeA, ['prior-node']);
        const successorBox = box('successor-box', scopeA, []);
        successorBox.summaryNodeId = 'successor-summary';
        successorBox.summaryCoveredMemoryIds = ['prior-node'];
        successorBox.predecessorBoxId = 'prior-box';

        const plan = planMemoryPalaceOverwrite(
            sourceFile([priorNode, successorSummary], [priorBox, successorBox]),
            'target',
            { mode: 'story_generation_branch', storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a' },
            snapshot(),
        );

        expect(plan.importNodes).toHaveLength(2);
        expect(plan.importEventBoxes).toHaveLength(2);
        const importedPriorNode = plan.importNodes.find(item => item.content === 'prior-node')!;
        const importedSuccessorSummary = plan.importNodes.find(item => item.content === 'successor-summary')!;
        const importedPriorBox = plan.importEventBoxes.find(item => item.name === 'prior-box')!;
        const importedSuccessorBox = plan.importEventBoxes.find(item => item.name === 'successor-box')!;

        expect(importedPriorNode.eventBoxId).toBe(importedPriorBox.id);
        expect(importedSuccessorSummary.eventBoxId).toBe(importedSuccessorBox.id);
        expect(importedSuccessorBox.predecessorBoxId).toBe(importedPriorBox.id);
        expect(importedSuccessorBox.summaryCoveredMemoryIds).toEqual([importedPriorNode.id]);
    });

    it('reuses vectors only when the destination model exactly matches the export', () => {
        const incomingNode = node('vector-node', scopeA);
        const vector: ExportedVector = {
            memoryId: 'vector-node', dimensions: 2, model: 'embed-v1', vector: [0.1, 0.2],
        };
        const incoming = sourceFile([incomingNode], [], { vectors: [vector] });
        const scope = {
            mode: 'story_generation_branch' as const,
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        };
        const matching = planMemoryPalaceOverwrite(incoming, 'target', scope, snapshot(), {
            expectedEmbeddingModel: 'embed-v1',
        });
        expect(matching.importVectors).toHaveLength(1);
        expect(matching.importNodes[0].embedded).toBe(true);

        const mismatched = planMemoryPalaceOverwrite(incoming, 'target', scope, snapshot(), {
            expectedEmbeddingModel: 'embed-v2',
        });
        expect(mismatched.importVectors).toHaveLength(0);
        expect(mismatched.importNodes[0].embedded).toBe(false);

        const unconfigured = planMemoryPalaceOverwrite(incoming, 'target', scope, snapshot());
        expect(unconfigured.importVectors).toHaveLength(0);
        expect(unconfigured.importNodes[0].embedded).toBe(false);
    });

    it('rejects vectors that cannot be represented as finite Float32 values', () => {
        for (const invalidValue of [Number.POSITIVE_INFINITY, 1e40]) {
            const incoming = sourceFile(
                [node('invalid-vector-node', scopeA)],
                [],
                { vectors: [{
                    memoryId: 'invalid-vector-node',
                    dimensions: 1,
                    model: 'embed-v1',
                    vector: [invalidValue],
                }] },
            );
            const plan = planMemoryPalaceOverwrite(incoming, 'target', {
                mode: 'story_generation_branch',
                storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
            }, snapshot(), { expectedEmbeddingModel: 'embed-v1' });

            expect(plan.importVectors).toHaveLength(0);
            expect(plan.importNodes[0].embedded).toBe(false);
            expect(plan.skippedIncoming.some(item => item.id === 'invalid-vector-node')).toBe(true);
        }
    });

    it('never imports an orphaned derived memory or incomplete EventBox', () => {
        const incoming = sourceFile(
            [
                node('parent', scopeA),
                node('orphan-child', scopeA, { sourceId: 'not-in-export' }),
                node('box-node', scopeA, { eventBoxId: 'missing-box' }),
                node('complete-node', scopeA),
            ],
            [box('incomplete-box', scopeA, ['complete-node', 'not-in-export'])],
        );
        const plan = planMemoryPalaceOverwrite(incoming, 'target', {
            mode: 'story_generation_branch',
            storyId: 'story-a', generationId: 'life-2', branchId: 'branch-a',
        }, snapshot());

        expect(plan.importNodes.map(item => item.id)).toHaveLength(1);
        expect(plan.importEventBoxes).toHaveLength(0);
        expect(plan.skippedIncoming.length).toBeGreaterThanOrEqual(3);
    });
});
