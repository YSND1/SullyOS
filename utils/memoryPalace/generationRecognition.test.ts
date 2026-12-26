import { describe, expect, it } from 'vitest';
import type { StoryTheaterEntry } from '../../types';
import type { MemoryNode, MemorySourceRef } from './types';
import {
    buildStoryGenerationOptions,
    normalizeGenerationAlias,
    resolveGenerationAlias,
    resolveGenerationFromVerifiedSourceRefs,
    resolveEventBoxStoryScope,
} from './generationRecognition';

function entry(overrides: Partial<StoryTheaterEntry> & Pick<StoryTheaterEntry, 'id' | 'createdAt'>): StoryTheaterEntry {
    return {
        id: overrides.id,
        createdAt: overrides.createdAt,
        updatedAt: overrides.updatedAt ?? overrides.createdAt,
        title: overrides.title ?? '剧情',
        premise: '',
        characterIds: [],
        writesToCharacterMemory: false,
        characterMemoryDates: {},
        carryCharacterMemory: false,
        characterContextLimits: {},
        archiveAfter: 40,
        archiveStrategy: 'vector',
        archives: [],
        selectedWorldbookIds: [],
        ...overrides,
    } as StoryTheaterEntry;
}

function source(overrides: Partial<MemorySourceRef> = {}): MemorySourceRef {
    return {
        kind: 'story_theater',
        storyId: 'story-root',
        generationId: 'life-2',
        branchId: 'branch-life-2',
        messageId: 21,
        originMessageId: 21,
        originBranchId: 'branch-life-2',
        originConfidence: 'stable',
        recordedAt: 99_000,
        ...overrides,
    };
}

function memoryNode(id: string, storyScope?: MemoryNode['storyScope']): MemoryNode {
    return {
        id, charId: 'char-1', content: id, room: 'living_room', tags: [],
        importance: 5, mood: 'neutral', embedded: false,
        createdAt: 1, lastAccessedAt: 1, accessCount: 0,
        ...(storyScope ? { storyScope } : {}),
    };
}

describe('EventBox generation scope repair', () => {
    it('fills a box only when every live / archived / summary member has the same verified scope', () => {
        const nodes = new Map([
            ['a', memoryNode('a', { ...scopeForBox('life-2', 'branch-2'), confidence: 'user_confirmed' })],
            ['b', memoryNode('b', { ...scopeForBox('life-2', 'branch-2'), confidence: 'source_verified' })],
            ['summary', memoryNode('summary', { ...scopeForBox('life-2', 'branch-2'), confidence: 'source_verified' })],
        ]);
        const scope = resolveEventBoxStoryScope({
            liveMemoryIds: ['a'],
            archivedMemoryIds: ['b'],
            summaryNodeId: 'summary',
            summaryCoveredMemoryIds: ['a', 'b'],
        }, nodes);
        expect(scope).toMatchObject({
            storyId: 'story-root',
            generationId: 'life-2',
            branchId: 'branch-2',
            confidence: 'source_verified',
        });
    });

    it('keeps mixed, missing or unclassified event boxes untouched', () => {
        const nodes = new Map([
            ['a', memoryNode('a', scopeForBox('life-2', 'branch-2'))],
            ['b', memoryNode('b', scopeForBox('life-1', 'branch-1'))],
            ['unclassified', memoryNode('unclassified')],
        ]);
        expect(resolveEventBoxStoryScope({
            liveMemoryIds: ['a', 'b'], archivedMemoryIds: [], summaryNodeId: null,
        }, nodes)).toBeUndefined();
        expect(resolveEventBoxStoryScope({
            liveMemoryIds: ['a', 'missing'], archivedMemoryIds: [], summaryNodeId: null,
        }, nodes)).toBeUndefined();
        expect(resolveEventBoxStoryScope({
            liveMemoryIds: ['unclassified'], archivedMemoryIds: [], summaryNodeId: null,
        }, nodes)).toBeUndefined();
        expect(resolveEventBoxStoryScope({
            liveMemoryIds: [], archivedMemoryIds: [], summaryNodeId: null,
        }, nodes)).toBeUndefined();
    });
});

function scopeForBox(generationId: string, branchId: string) {
    return {
        storyId: 'story-root',
        storyLabel: '故事',
        generationId,
        generationLabel: generationId,
        branchId,
    } as const;
}

describe('Story Generation canonicalization', () => {
    const root = entry({
        id: 'story-root',
        createdAt: 1,
        memoryIdentity: {
            storyId: 'story-root', storyLabel: '苏予的故事',
            generationId: 'life-1', generationLabel: '第一世',
            confirmedBy: 'user', updatedAt: 10,
        },
    });
    const branchOne = entry({
        id: 'branch-life-1',
        createdAt: 2,
        branch: { rootId: 'story-root', parentId: 'story-root', name: '第一世支线', forkFloor: 0 },
        memoryIdentity: {
            storyId: 'story-root', storyLabel: '苏予的故事',
            generationId: 'life-1', generationLabel: '前世',
            confirmedBy: 'user', updatedAt: 11,
        },
    });
    const branchTwo = entry({
        id: 'branch-life-2',
        createdAt: 3,
        branch: { rootId: 'story-root', parentId: 'story-root', name: '第二世支线', forkFloor: 0 },
        memoryIdentity: {
            storyId: 'story-root', storyLabel: '苏予的故事',
            generationId: 'life-2', generationLabel: '第二世',
            confirmedBy: 'user', updatedAt: 12,
        },
    });

    it('groups alternate labels under one stable ID and prefers the continuity root label', () => {
        const options = buildStoryGenerationOptions([branchOne, branchTwo, root], 'story-root');
        expect(options).toEqual([
            { storyId: 'story-root', generationId: 'life-1', label: '第一世', aliases: ['前世'], ordinal: 1 },
            { storyId: 'story-root', generationId: 'life-2', label: '第二世', aliases: [], ordinal: 2 },
        ]);
    });

    it('normalizes typography but does not guess semantic synonyms', () => {
        expect(normalizeGenerationAlias(' 第 ２ 世 · ')).toBe('第2世');
        const options = buildStoryGenerationOptions([root, branchOne, branchTwo], 'story-root');
        expect(resolveGenerationAlias('前世', options, 'story-root')?.generationId).toBe('life-1');
        expect(resolveGenerationAlias('第二世', options, 'story-root')?.generationId).toBe('life-2');
        expect(resolveGenerationAlias('今生', options, 'story-root')).toBeUndefined();
    });

    it('leaves labels shared by different IDs ambiguous instead of choosing one', () => {
        const duplicate = entry({
            id: 'branch-duplicate', createdAt: 4,
            branch: { rootId: 'story-root', parentId: 'story-root', name: '另一支', forkFloor: 0 },
            memoryIdentity: {
                storyId: 'story-root', storyLabel: '苏予的故事',
                generationId: 'life-x', generationLabel: '第一世',
                confirmedBy: 'user', updatedAt: 13,
            },
        });
        const options = buildStoryGenerationOptions([root, branchOne, duplicate], 'story-root');
        expect(resolveGenerationAlias('第一世', options, 'story-root')).toBeUndefined();
    });

    it('auto-fills only a stable source window from one branch with a user-confirmed generation', () => {
        const resolved = resolveGenerationFromVerifiedSourceRefs(
            [source({ generationId: undefined })],
            [root, branchOne, branchTwo],
        );
        expect(resolved).toEqual({
            storyId: 'story-root',
            storyLabel: '苏予的故事',
            generationId: 'life-2',
            generationLabel: '第二世',
            branchId: 'branch-life-2',
            confidence: 'source_verified',
        });
    });

    it('rejects unverified, mixed-branch, conflicting and unconfirmed evidence', () => {
        expect(resolveGenerationFromVerifiedSourceRefs(
            [source({ originConfidence: 'legacy_fallback' })], [branchTwo],
        )).toBeUndefined();
        expect(resolveGenerationFromVerifiedSourceRefs(
            [source(), source({ branchId: 'branch-life-1', generationId: 'life-1' })],
            [branchOne, branchTwo],
        )).toBeUndefined();
        expect(resolveGenerationFromVerifiedSourceRefs(
            [source({ generationId: 'life-1' })], [branchTwo],
        )).toBeUndefined();
        const unconfirmed = entry({
            id: 'branch-life-2', createdAt: 3,
            branch: { rootId: 'story-root', parentId: 'story-root', name: '第二世支线', forkFloor: 0 },
        });
        expect(resolveGenerationFromVerifiedSourceRefs([source()], [unconfirmed])).toBeUndefined();
        expect(resolveGenerationFromVerifiedSourceRefs(undefined, [branchTwo])).toBeUndefined();
    });

    it('does not mix two source refs that only happen to share a story or time', () => {
        expect(resolveGenerationFromVerifiedSourceRefs([
            source(),
            source({ messageId: 22, originMessageId: 22, recordedAt: 99_001, branchId: 'branch-life-2b' }),
        ], [branchTwo])).toBeUndefined();
    });
});
