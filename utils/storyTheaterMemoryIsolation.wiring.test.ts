import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sessionSource = readFileSync(
    fileURLToPath(new URL('../components/date/story/StoryTheaterSession.tsx', import.meta.url)),
    'utf8',
);

const sliceBetween = (source: string, startAnchor: string, endAnchor: string): string => {
    const start = source.indexOf(startAnchor);
    const end = source.indexOf(endAnchor, start + startAnchor.length);
    if (start < 0 || end <= start) throw new Error(`missing source anchors: ${startAnchor} -> ${endAnchor}`);
    return source.slice(start, end);
};

describe('Story Theater profile-memory isolation wiring', () => {
    it('filters unscoped Story mirrors and Story-linked profile memories from single-actor prompts', () => {
        const actorContext = sliceBetween(sessionSource, 'const buildActorContext = useCallback', 'const buildActorContexts = useCallback');
        expect(actorContext).toContain('filterStoryTheaterMirrorsFromUnscopedRecentContext(loadedRecent)');
        expect(actorContext).toContain('await loadStoryTheaterCharacterMemoryProjection(actor)');
        expect(actorContext).toContain('filterStoryMessagesForCharacter(loadedRecent, recallScope, actor.id)');
        expect(actorContext).not.toContain(': loadedRecent;');
    });

    it('applies the same isolation to the user-mask persona path', () => {
        const maskContext = sliceBetween(sessionSource, 'const buildMaskMemoryContext = useCallback', 'const independentRecall = useCallback');
        expect(maskContext).toContain('filterStoryTheaterMirrorsFromUnscopedRecentContext(loadedRecent)');
        expect(maskContext).toContain('await loadStoryTheaterCharacterMemoryProjection(maskCharacter)');
        expect(maskContext).toContain('filterStoryMessagesForCharacter(loadedRecent, recallScope, maskCharacter.id)');
        expect(maskContext).not.toContain(': loadedRecent;');
    });

    it('resolves palace-linked legacy snapshots before allowing them into a Story Theater profile', () => {
        expect(sessionSource).toContain('MemoryNodeDB.getById(id)');
        expect(sessionSource).toContain("resolveMemoryNodeStoryScopeForGrouping(node).status !== 'unclassified'");
        expect(sessionSource).toContain('buildStoryTheaterCharacterMemoryProjection(character, storyMemoryNodeIds)');
    });
});
