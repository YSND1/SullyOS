// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, MemoryFragment, Message, StoryTheaterEntry } from '../types';
import type { MemoryNode } from './memoryPalace/types';
import { MemoryLinkDB, MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import { DB } from './db';
import { createStoryTheaterDraft } from './storyTheater';
import { invalidateStoryTheaterSource, loadStoryActorContext, replaceStoryTheaterReply, retryPendingStoryTheaterArchiveChoices } from './storyTheaterReply';

describe('剧情重写上下文和保存', () => {
    it('本剧情的用户/助手镜像都不回流，仍保留其他来源和剧情的可见原文', async () => {
        const char = { id: 'reroll-actor', contextRangeMode: 'manual', contextLimit: 20, contextRangePolicyVersion: 1 } as CharacterProfile;
        for (const [content, metadata] of [
            ['私聊', { source: 'chat' }],
            ['别的剧情', { source: 'story_theater_memory', theaterId: 'other' }],
            ['本轮输入', { source: 'story_theater_memory', theaterId: 'current' }],
            ['旧回复', { source: 'story_theater_memory', theaterId: 'current' }],
        ] as const) await DB.saveMessage({ charId: char.id, role: 'assistant', type: 'text', content, metadata });
        expect((await loadStoryActorContext(char, 'current', 20)).map(message => message.content)).toEqual(['私聊', '别的剧情']);
    });
    const seed = async (id: string): Promise<Message> => {
        const centralId = await DB.saveMessage({ charId: id, role: 'assistant', type: 'text', content: '旧回复' });
        const mirrorId = await DB.saveMessage({ charId: id + '-actor', role: 'assistant', type: 'text', content: '旧回复' });
        await DB.updateMessageMetadata(centralId, () => ({ theaterMirrorIds: { actor: mirrorId } }));
        return (await DB.getMessagesByCharId(id, true))[0];
    };
    it('成功后原位原子替换，中央正文和镜像不会多出一条', async () => {
        const old = await seed('reroll-save');
        await replaceStoryTheaterReply(old, '新回复', { theaterPromptTokens: 123 });
        const rows = await DB.getMessagesByCharId(old.charId, true);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ id: old.id, content: '新回复', metadata: { theaterPromptTokens: 123 } });
        expect((await DB.getMessagesByCharId(old.charId + '-actor', true))[0].content).toBe('新回复');
    });
    it('reroll audience changes atomically remove old recipient mirrors and add only newly approved recipients', async () => {
        const entry = {
            ...createStoryTheaterDraft(100),
            id: 'reroll-audience',
            writesToCharacterMemory: true,
            characterIds: ['actor-a', 'actor-b'],
        };
        const centralId = await DB.saveMessage({
            charId: entry.id, role: 'assistant', type: 'text', content: '旧回复',
            metadata: { theaterId: entry.id, theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'participant', theaterKnowledgeRecipientCharacterIds: ['actor-a'], theaterMirrorIds: {} },
        });
        const oldMirrorId = await DB.saveMessage({
            charId: 'actor-a', role: 'assistant', type: 'text', content: '旧回复',
            metadata: { source: 'story_theater_memory', theaterId: entry.id, theaterCentralId: centralId, theaterKnowledgeHolderCharacterId: 'actor-a' },
        });
        await DB.updateMessageMetadata(centralId, current => ({ ...current, theaterMirrorIds: { 'actor-a': oldMirrorId } }));
        const original = (await DB.getMessagesByCharId(entry.id, true))[0];

        await replaceStoryTheaterReply(original, '新回复只告知 B', {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'reported',
            theaterKnowledgeRecipientCharacterIds: ['actor-b'],
            theaterKnowledgeTellerCharacterId: 'actor-a',
        }, entry);

        expect(await DB.getMessagesByCharId('actor-a', true)).toHaveLength(0);
        const actorBMessages = await DB.getMessagesByCharId('actor-b', true);
        expect(actorBMessages).toHaveLength(1);
        expect(actorBMessages[0]).toMatchObject({ content: '新回复只告知 B', metadata: {
            theaterKnowledgeHolderCharacterId: 'actor-b',
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeRecipientCharacterIds: ['actor-b'],
        } });
        const central = (await DB.getMessagesByCharId(entry.id, true))[0];
        expect(central.metadata?.theaterMirrorIds).toEqual({ 'actor-b': actorBMessages[0].id });
        expect(central.metadata?.theaterRevision).toBe(2);
        expect(actorBMessages[0].metadata?.theaterRevision).toBe(2);
    });

    it('manual content replacement preserves approved recipients and increments the source revision', async () => {
        const entry = {
            ...createStoryTheaterDraft(100),
            id: 'manual-edit-revision',
            writesToCharacterMemory: true,
            characterIds: ['actor-manual-edit'],
        };
        const centralId = await DB.saveMessage({
            charId: entry.id, role: 'assistant', type: 'text', content: '原正文',
            metadata: {
                source: 'story_theater', theaterId: entry.id, theaterRevision: 1,
                theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'participant',
                theaterKnowledgeRecipientCharacterIds: ['actor-manual-edit'], theaterMirrorIds: {},
            },
        });
        const oldMirrorId = await DB.saveMessage({
            charId: 'actor-manual-edit', role: 'assistant', type: 'text', content: '原正文',
            metadata: {
                source: 'story_theater_memory', theaterId: entry.id, theaterCentralId: centralId,
                theaterRevision: 1, theaterKnowledgeHolderCharacterId: 'actor-manual-edit',
            },
        });
        await DB.updateMessageMetadata(centralId, current => ({ ...current, theaterMirrorIds: { 'actor-manual-edit': oldMirrorId } }));
        const original = (await DB.getMessagesByCharId(entry.id, true))[0];
        const sourceRef = {
            kind: 'story_theater' as const,
            storyId: entry.id,
            generationId: entry.memoryIdentity?.generationId || 'generation-a',
            branchId: entry.id,
            messageId: centralId,
            originMessageId: centralId,
            originConfidence: 'stable' as const,
            sourceRevision: 1,
            recordedAt: 100,
        };
        const directNode: MemoryNode = {
            id: 'manual-edit-source-node', charId: 'actor-manual-edit',
            content: '旧剧情版本派生的记忆', room: 'living_room', tags: [], importance: 7,
            mood: 'neutral', embedded: true, createdAt: 100, lastAccessedAt: 100,
            accessCount: 0, sourceRefs: [sourceRef],
        };
        const derivedNode: MemoryNode = {
            ...directNode, id: 'manual-edit-derived-node', content: '旧派生记忆的二次消化',
            embedded: true, sourceRefs: [], sourceId: directNode.id,
        };
        await MemoryNodeDB.saveMany([directNode, derivedNode]);
        await MemoryVectorDB.saveMany([directNode, derivedNode].map(node => ({
            memoryId: node.id, charId: node.charId, vector: [1, 0], dimensions: 2, model: 'test',
        })));
        await MemoryLinkDB.save({ id: 'manual-edit-derived-link', sourceId: derivedNode.id, targetId: directNode.id, type: 'causal', strength: 0.5 });

        await replaceStoryTheaterReply(original, '手动修改后的正文', {}, entry);

        expect((await MemoryNodeDB.getById(directNode.id))?.supersededAt).toBeGreaterThan(0);
        expect((await MemoryNodeDB.getById(derivedNode.id))?.supersededAt).toBeGreaterThan(0);
        expect(await MemoryVectorDB.getByMemoryId(directNode.id)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(derivedNode.id)).toBeUndefined();
        expect(await MemoryLinkDB.getByNodeIds([directNode.id, derivedNode.id])).toEqual([]);

        const central = (await DB.getMessagesByCharId(entry.id, true))[0];
        const mirrors = await DB.getMessagesByCharId('actor-manual-edit', true);
        expect(central).toMatchObject({ content: '手动修改后的正文', metadata: {
            theaterRevision: 2,
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeRecipientCharacterIds: ['actor-manual-edit'],
        } });
        expect(mirrors).toHaveLength(1);
        expect(mirrors[0].id).not.toBe(oldMirrorId);
        expect(mirrors[0]).toMatchObject({ content: '手动修改后的正文', metadata: {
            theaterRevision: 2, theaterKnowledgeHolderCharacterId: 'actor-manual-edit',
        } });
    });

    it('same-recipient reroll gets a fresh mirror ID and increments the source revision', async () => {
        const entry = {
            ...createStoryTheaterDraft(100),
            id: 'reroll-same-recipient',
            writesToCharacterMemory: true,
            characterIds: ['actor-a'],
        };
        const centralId = await DB.saveMessage({ charId: entry.id, role: 'assistant', type: 'text', content: '旧回复', metadata: {
            source: 'story_theater', theaterId: entry.id, theaterRevision: 1,
            theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'participant',
            theaterKnowledgeRecipientCharacterIds: ['actor-a'], theaterMirrorIds: {},
        } });
        const oldMirrorId = await DB.saveMessage({ charId: 'actor-a', role: 'assistant', type: 'text', content: '旧回复', metadata: {
            source: 'story_theater_memory', theaterId: entry.id, theaterCentralId: centralId, theaterRevision: 1,
            theaterKnowledgeHolderCharacterId: 'actor-a',
        } });
        await DB.updateMessageMetadata(centralId, current => ({ ...current, theaterMirrorIds: { 'actor-a': oldMirrorId } }));
        const original = (await DB.getMessagesByCharId(entry.id, true))[0];

        await replaceStoryTheaterReply(original, '新版本', {
            theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'participant',
            theaterKnowledgeRecipientCharacterIds: ['actor-a'],
        }, entry);

        const mirrors = await DB.getMessagesByCharId('actor-a', true);
        expect(mirrors).toHaveLength(1);
        expect(mirrors[0].id).not.toBe(oldMirrorId);
        expect(mirrors[0]).toMatchObject({ content: '新版本', metadata: { theaterRevision: 2 } });
        const central = (await DB.getMessagesByCharId(entry.id, true))[0];
        expect(central.metadata?.theaterRevision).toBe(2);
        expect(central.metadata?.theaterMirrorIds).toEqual({ 'actor-a': mirrors[0].id });
    });

    it('任意镜像在请求期间被编辑，整个事务回滚保留用户修改和原正文', async () => {
        const old = await seed('reroll-conflict');
        const mirrorId = Number((old.metadata?.theaterMirrorIds as Record<string, number>).actor);
        await DB.updateMessage(mirrorId, '手动编辑');
        await expect(replaceStoryTheaterReply(old, '新回复', {})).rejects.toThrow('已被修改');
        expect((await DB.getMessagesByCharId(old.charId, true))[0].content).toBe('旧回复');
        expect((await DB.getMessagesByCharId(old.charId + '-actor', true))[0].content).toBe('手动编辑');
    });
    it('applies Daily Archive choices to neural-only story snapshots when no palace nodes exist', async () => {
        const entry: StoryTheaterEntry = { ...createStoryTheaterDraft(), id: 'neural-only-story-entry', characterIds: ['neural-only-story-character'] };
        await DB.saveStoryTheater(entry);
        const centralId = await DB.saveMessage({
            charId: entry.id, role: 'assistant', type: 'text', content: '神经链接关闭时的故事楼层',
            timestamp: 100, metadata: { source: 'story_theater', theaterId: entry.id, theaterRevision: 1 },
        });
        const charId = 'neural-only-story-character';
        await DB.saveCharacter({
            id: charId, name: '神经链接关闭角色',
            memories: [{
                id: 'neural-only-linked-source', date: '2026-12-27', summary: '由故事归档转化的记忆', mood: 'story',
                storySourceRefs: [{ storyId: entry.id, branchId: entry.id, messageId: centralId, sourceRevision: 1 }],
                storySourceGroupId: 'neural-only-memory-group',
            }],
        } as CharacterProfile);

        await invalidateStoryTheaterSource(
            (await DB.getMessagesByCharId(entry.id, true))[0],
            entry,
            async () => 'delete',
        );
        expect((await DB.getCharacter(charId))?.memories).toEqual([]);
    });

    it('persists and retries a Daily Archive choice when its first transaction fails', async () => {
        const entry: StoryTheaterEntry = { ...createStoryTheaterDraft(), id: 'archive-choice-retry', characterIds: ['archive-choice-retry-character'] };
        await DB.saveStoryTheater(entry);
        const centralId = await DB.saveMessage({
            charId: entry.id, role: 'assistant', type: 'text', content: '待处理的来源楼层',
            timestamp: 100, metadata: { source: 'story_theater', theaterId: entry.id, theaterRevision: 1 },
        });
        const charId = 'archive-choice-retry-character';
        await DB.saveCharacter({
            id: charId, name: '待重试角色',
            memories: [{
                id: 'retry-snapshot', date: '2026-12-27', summary: '待删除快照', mood: 'story',
                storySourceRefs: [{ storyId: entry.id, branchId: entry.id, messageId: centralId, sourceRevision: 1 }],
                storySourceGroupId: 'retry-group',
            }],
        } as CharacterProfile);

        const memoryDb = await import('./memoryPalace/db');
        const transaction = vi.spyOn(memoryDb, 'runMemoryTransaction').mockRejectedValue(new Error('simulated archive transaction failure'));
        await invalidateStoryTheaterSource(
            (await DB.getMessagesByCharId(entry.id, true))[0],
            entry,
            async () => 'delete',
        );
        transaction.mockRestore();

        const savedEntry = (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
        expect(savedEntry.pendingSourceArchiveChoices).toHaveLength(1);
        expect((await DB.getCharacter(charId))?.memories).toHaveLength(1);

        const retry = await retryPendingStoryTheaterArchiveChoices(entry.id);
        expect(retry).toEqual({ completed: 1, remaining: 0 });
        expect((await DB.getCharacter(charId))?.memories).toEqual([]);
        expect((await DB.getStoryTheaters()).find(item => item.id === entry.id)?.pendingSourceArchiveChoices).toEqual([]);
    });

    it.each([
        ['keep', 'keep'],
        ['delete', 'delete'],
        ['cancel', null],
    ] as const)('source invalidation honors the Daily Archive %s choice', async (_label, choice) => {
        const entry: StoryTheaterEntry = { ...createStoryTheaterDraft(), id: `archive-choice-${_label}` };
        await DB.saveStoryTheater(entry);
        const centralId = await DB.saveMessage({
            charId: entry.id, role: 'assistant', type: 'text', content: '被修改的原始楼层',
            timestamp: 100, metadata: { source: 'story_theater', theaterId: entry.id, theaterRevision: 1 },
        });
        const charId = `archive-choice-character-${_label}`;
        const nodeId = `archive-choice-node-${_label}`;
        const sourceRef = {
            kind: 'story_theater' as const, storyId: entry.id, branchId: entry.id,
            messageId: centralId, originMessageId: centralId,
            originConfidence: 'stable' as const, sourceRevision: 1, recordedAt: 100,
        };
        const node: MemoryNode = {
            id: nodeId, charId, content: '旧楼层派生记忆', room: 'living_room',
            tags: [], importance: 5, mood: 'neutral', embedded: false,
            createdAt: 100, lastAccessedAt: 100, accessCount: 0, sourceRefs: [sourceRef],
        };
        const memories: MemoryFragment[] = [{
            id: 'linked-snapshot', date: '2026-12-27', summary: '原始日度快照', mood: 'palace',
            palaceMemoryId: nodeId,
            storySourceRefs: [{ storyId: entry.id, branchId: entry.id, messageId: centralId, sourceRevision: 1 }],
            storySourceGroupId: nodeId,
        }, {
            id: 'neural-only-snapshot', date: '2026-12-27', summary: '未启用记忆宫殿的故事快照', mood: 'story',
            storySourceRefs: [{ storyId: entry.id, branchId: entry.id, messageId: centralId, sourceRevision: 1 }],
            storySourceGroupId: 'neural-only-group',
        }];
        await MemoryNodeDB.save(node);
        await DB.saveCharacter({ id: charId, name: '测试角色', memories } as CharacterProfile);

        await invalidateStoryTheaterSource(
            (await DB.getMessagesByCharId(entry.id, true))[0],
            entry,
            async () => choice,
        );

        expect((await MemoryNodeDB.getById(nodeId))?.supersededAt).toBeGreaterThan(0);
        const saved = (await DB.getCharacter(charId))!.memories!;
        if (choice === 'keep') {
            expect(saved).toEqual([
                { id: 'linked-snapshot', date: '2026-12-27', summary: '原始日度快照', mood: 'palace' },
                { id: 'neural-only-snapshot', date: '2026-12-27', summary: '未启用记忆宫殿的故事快照', mood: 'story' },
            ]);
        } else if (choice === 'delete') {
            expect(saved).toEqual([]);
        } else {
            expect(saved).toEqual(memories);
        }
    });

});
