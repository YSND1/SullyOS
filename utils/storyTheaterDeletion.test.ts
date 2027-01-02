import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StoryTheaterEntry } from '../types';
import type { MemoryNode } from './memoryPalace/types';
import { MemoryLinkDB, MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { DB } from './db';
import { storyTheaterThreadId } from './storyTheater';
import { deleteStoryTheaterData } from './storyTheaterDeletion';
import { listStoryVectorMemories } from './storyTheaterVectorMemory';

const ENTRY_A = 'story-delete-a';
const ENTRY_B = 'story-delete-b';
const ACTOR_ID = 'story-delete-char';
const NODE_A = 'story-node-a';
const NODE_A_MEMORY = 'story-character-memory-a';
const NODE_B = 'story-node-b';
const LINK_A = 'story-link-a';

const entry = (id: string): StoryTheaterEntry => ({
    id,
    title: id,
    premise: '',
    openingMode: 'user',
    mask: { type: 'user' },
    characterIds: [ACTOR_ID],
    writesToCharacterMemory: true,
    characterMemoryDates: {},
    carryCharacterMemory: true,
    characterContextLimits: { [ACTOR_ID]: 100 },
    archiveAfter: 20,
    archiveKeepRecent: 5,
    archiveStrategy: 'vector',
    archives: [],
    selectedWorldbookIds: [],
    createdAt: 1,
    updatedAt: 1,
});

const node = (id: string, entryId: string, sourceMessageId?: number, charId = storyTheaterThreadId(entryId)): MemoryNode => ({
    id,
    charId,
    content: id,
    room: 'living_room',
    tags: ['剧情'],
    importance: 5,
    mood: 'neutral',
    embedded: true,
    createdAt: 1,
    lastAccessedAt: 1,
    accessCount: 0,
    ...(sourceMessageId ? { sourceRefs: [{ kind: 'story_theater', storyId: entryId, branchId: entryId, messageId: sourceMessageId, originMessageId: sourceMessageId, originConfidence: 'stable', sourceRevision: 1, recordedAt: 1 }] } : {}),
});

describe('删除整个剧情', () => {
    const messageIds: number[] = [];

    afterEach(async () => {
        vi.restoreAllMocks();
        if (messageIds.length > 0) await DB.deleteMessages(messageIds.splice(0));
        await DB.deleteStoryTheater(ENTRY_A);
        await DB.deleteStoryTheater(ENTRY_B);
        await Promise.all([
            MemoryLinkDB.delete(LINK_A),
            MemoryVectorDB.delete(NODE_A),
            MemoryVectorDB.delete(NODE_A_MEMORY),
            MemoryVectorDB.delete(NODE_B),
            MemoryNodeDB.delete(NODE_A),
            MemoryNodeDB.delete(NODE_A_MEMORY),
            MemoryNodeDB.delete(NODE_B),
        ]);
    });

    it('does not invalidate derived memories when source-message deletion fails', async () => {
        const entryA = entry(ENTRY_A);
        await DB.saveStoryTheater(entryA);
        const centralA = await DB.saveMessage({
            charId: storyTheaterThreadId(entryA.id),
            role: 'assistant',
            type: 'text',
            content: 'central-a',
            metadata: { source: 'story_theater', theaterId: entryA.id, theaterRevision: 1 },
        });
        messageIds.push(centralA);
        await MemoryNodeDB.save(node(NODE_A, entryA.id, centralA));
        await MemoryVectorDB.save({ memoryId: NODE_A, charId: storyTheaterThreadId(entryA.id), vector: [0.1], dimensions: 1, model: 'test' });

        vi.spyOn(DB, 'deleteMessages').mockRejectedValue(new Error('source delete failed'));
        await expect(deleteStoryTheaterData(entryA)).rejects.toThrow('source delete failed');

        expect((await MemoryNodeDB.getById(NODE_A))?.supersededAt).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(NODE_A)).toBeDefined();
        expect((await DB.getMessagesByCharId(storyTheaterThreadId(entryA.id), true)).some(message => message.id === centralA)).toBe(true);
        expect((await DB.getStoryTheaters()).some(item => item.id === entryA.id)).toBe(true);
    });

    it('只清理选中剧情的条目、楼层、角色镜像与向量分区', async () => {
        const entryA = entry(ENTRY_A);
        const entryB = entry(ENTRY_B);
        await DB.saveStoryTheater(entryA);
        await DB.saveStoryTheater(entryB);

        const mirrorA = await DB.saveMessage({ charId: ACTOR_ID, role: 'assistant', type: 'text', content: 'mirror-a', metadata: { source: 'story_theater_memory', theaterId: entryA.id } });
        const centralA = await DB.saveMessage({ charId: storyTheaterThreadId(entryA.id), role: 'assistant', type: 'text', content: 'central-a', metadata: { source: 'story_theater', theaterId: entryA.id, theaterRevision: 1, theaterMirrorIds: { actor: mirrorA } } });
        const mirrorB = await DB.saveMessage({ charId: ACTOR_ID, role: 'assistant', type: 'text', content: 'mirror-b', metadata: { source: 'story_theater_memory', theaterId: entryB.id } });
        const centralB = await DB.saveMessage({ charId: storyTheaterThreadId(entryB.id), role: 'assistant', type: 'text', content: 'central-b', metadata: { source: 'story_theater', theaterId: entryB.id, theaterRevision: 1 } });
        messageIds.push(mirrorA, centralA, mirrorB, centralB);

        await MemoryNodeDB.save(node(NODE_A, entryA.id, centralA));
        await MemoryNodeDB.save(node(NODE_A_MEMORY, entryA.id, centralA, ACTOR_ID));
        await MemoryNodeDB.save(node(NODE_B, entryB.id, centralB));
        await MemoryVectorDB.save({ memoryId: NODE_A, charId: storyTheaterThreadId(entryA.id), vector: [0.1], dimensions: 1, model: 'test' });
        await MemoryVectorDB.save({ memoryId: NODE_A_MEMORY, charId: ACTOR_ID, vector: [0.15], dimensions: 1, model: 'test' });
        await MemoryVectorDB.save({ memoryId: NODE_B, charId: storyTheaterThreadId(entryB.id), vector: [0.2], dimensions: 1, model: 'test' });
        await MemoryLinkDB.save({ id: LINK_A, sourceId: NODE_A, targetId: NODE_B, type: 'temporal', strength: 0.5 });

        const result = await deleteStoryTheaterData(entryA);

        expect(result).toEqual({ deletedMessageCount: 2, deletedVectorCount: 1, remoteVectorDeleteFailures: 0 });
        expect((await DB.getStoryTheaters()).map(item => item.id)).not.toContain(entryA.id);
        expect((await DB.getStoryTheaters()).map(item => item.id)).toContain(entryB.id);
        expect(await DB.getMessagesByCharId(storyTheaterThreadId(entryA.id), true)).toHaveLength(0);
        expect((await DB.getMessagesByCharId(ACTOR_ID, true)).some(message => message.id === mirrorA)).toBe(false);
        expect((await DB.getMessagesByCharId(ACTOR_ID, true)).some(message => message.id === mirrorB)).toBe(true);
        expect(await listStoryVectorMemories(entryA.id)).toHaveLength(0);
        expect(await listStoryVectorMemories(entryB.id)).toHaveLength(1);
        expect(await MemoryLinkDB.getByNodeId(NODE_B)).toHaveLength(0);
        expect(await MemoryVectorDB.getByMemoryId(NODE_A)).toBeUndefined();
        expect((await MemoryNodeDB.getById(NODE_A_MEMORY))?.supersededAt).toBeGreaterThan(0);
        expect(await MemoryVectorDB.getByMemoryId(NODE_A_MEMORY)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(NODE_B)).toBeDefined();
        expect((await MemoryNodeDB.getById(NODE_B))?.supersededAt).toBeUndefined();
    });
});