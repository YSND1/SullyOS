import { describe, expect, it } from 'vitest';
import type { MemoryNode, MemorySourceRef } from './types';
import { inheritMemorySourceLineage, memorySourceDependencyKey, memorySourceDependencyLookupKeys, withMemorySourceDependencyKeys } from './sourceDependency';

const ref = (overrides: Partial<MemorySourceRef> = {}): MemorySourceRef => ({
    kind: 'story_theater',
    storyId: 'story-root',
    generationId: 'generation-a',
    branchId: 'branch-a',
    messageId: 42,
    originMessageId: 42,
    originConfidence: 'stable',
    sourceRevision: 1,
    recordedAt: 100,
    ...overrides,
});

describe('memory source dependency keys', () => {
    it('uses stable floor identity and deliberately ignores source revision', () => {
        expect(memorySourceDependencyKey(ref({ sourceRevision: 1 })))
            .toBe(memorySourceDependencyKey(ref({ sourceRevision: 9 })));
    });

    it('distinguishes story, branch and message identities without delimiter collisions', () => {
        const key = memorySourceDependencyKey(ref());
        expect(key).not.toBe(memorySourceDependencyKey(ref({ branchId: 'branch-b' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ storyId: 'story-other' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ generationId: 'generation-b' })));
        expect(key).not.toBe(memorySourceDependencyKey(ref({ messageId: 43 })));
        expect(memorySourceDependencyKey(ref({ branchId: 'a:b', messageId: 4 })))
            .not.toBe(memorySourceDependencyKey(ref({ branchId: 'a', messageId: 4 })));
    });

    it('looks up legacy generation-less refs without crossing explicit generations', () => {
        const explicit = ref({ generationId: 'generation-a' });
        const legacy = ref({ generationId: undefined });
        expect(memorySourceDependencyLookupKeys(explicit)).toEqual([
            memorySourceDependencyKey(explicit),
            memorySourceDependencyKey(legacy),
        ]);
        expect(memorySourceDependencyLookupKeys(legacy)).toEqual([
            JSON.stringify(['story_theater', 'story-root', '*', 'branch-a', 42]),
            memorySourceDependencyKey(legacy),
        ]);
    });

    it('drops malformed references and deduplicates keys deterministically', () => {
        const node = withMemorySourceDependencyKeys({
            sourceRefs: [ref(), ref({ sourceRevision: 2 }), ref({ messageId: 0 }), null as unknown as MemorySourceRef],
            id: 'node-a',
        });
        expect(node.sourceDependencyKeys).toEqual([
            memorySourceDependencyKey(ref()),
            JSON.stringify(['story_theater', 'story-root', '*', 'branch-a', 42]),
        ].sort());
    });

    it('returns an empty key list for legacy nodes without source refs', () => {
        expect(withMemorySourceDependencyKeys({ id: 'legacy', sourceRefs: undefined }).sourceDependencyKeys).toEqual([]);
    });

    it('inherits Story/Generation/Branch provenance for digestion descendants and rejects conflicting scopes', () => {
        const parentScope = {
            storyId: 'story-root', generationId: 'generation-a', branchId: 'branch-a',
            confidence: 'user_confirmed',
        } as NonNullable<MemoryNode['storyScope']>;
        const parent: Pick<MemoryNode, 'sourceRefs' | 'storyScope'> = {
            storyScope: parentScope,
            sourceRefs: [ref()],
        };
        const child = inheritMemorySourceLineage({ sourceRefs: [], storyScope: undefined }, parent);
        expect(child?.storyScope).toEqual(parentScope);
        expect(child?.sourceRefs).toEqual([ref()]);

        const conflicting = inheritMemorySourceLineage({
            sourceRefs: [],
            storyScope: { ...parentScope, branchId: 'branch-b' },
        }, parent);
        expect(conflicting).toBeNull();
    });
});
