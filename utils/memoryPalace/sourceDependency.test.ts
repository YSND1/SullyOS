import { describe, expect, it } from 'vitest';
import type { MemorySourceRef } from './types';
import { memorySourceDependencyKey, withMemorySourceDependencyKeys } from './sourceDependency';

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
        expect(key).not.toBe(memorySourceDependencyKey(ref({ messageId: 43 })));
        expect(memorySourceDependencyKey(ref({ branchId: 'a:b', messageId: 4 })))
            .not.toBe(memorySourceDependencyKey(ref({ branchId: 'a', messageId: 4 })));
    });

    it('drops malformed references and deduplicates keys deterministically', () => {
        const node = withMemorySourceDependencyKeys({
            sourceRefs: [ref(), ref({ sourceRevision: 2 }), ref({ messageId: 0 }), null as unknown as MemorySourceRef],
            id: 'node-a',
        });
        expect(node.sourceDependencyKeys).toEqual([memorySourceDependencyKey(ref())]);
    });

    it('returns an empty key list for legacy nodes without source refs', () => {
        expect(withMemorySourceDependencyKeys({ id: 'legacy', sourceRefs: undefined }).sourceDependencyKeys).toEqual([]);
    });
});
