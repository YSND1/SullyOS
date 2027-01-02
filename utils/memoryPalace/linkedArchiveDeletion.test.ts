// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import { MemoryNodeDB } from './db';
import type { CharacterProfile, MemoryFragment } from '../../types';
import type { MemoryNode } from './types';
import { applyStorySourceArchiveChoice, askLinkedArchiveDeletion, LINKED_ARCHIVE_DELETED, storyArchiveSourceRefMatches } from './linkedArchiveDeletion';
import { deleteMemoryNode } from './deleteMemoryNode';

afterEach(() => { vi.restoreAllMocks(); document.querySelectorAll('dialog').forEach(dialog => dialog.remove()); });
async function seed(id: string) {
    const node: MemoryNode = { id, charId: `char-${id}`, content: '宫殿后来修改的内容', createdAt: 1, room: 'living_room', tags: [], importance: 5, mood: '', embedded: false, lastAccessedAt: 1, accessCount: 0 };
    const memories: MemoryFragment[] = [
        { id: 'linked', date: '2026-09-16', summary: '最初的快照', mood: 'palace', palaceMemoryId: id },
        { id: 'legacy', date: '2026-09-16', summary: '最初的快照', mood: 'palace' },
        { id: 'unrelated', date: '2026-09-16', summary: '其他关联', palaceMemoryId: 'other-node' },
    ];
    await DB.saveCharacter({ id: node.charId, name: '测试', memories } as CharacterProfile);
    await MemoryNodeDB.save(node);
    const storedNode = (await MemoryNodeDB.getById(id))!;
    return { node, storedNode, memories };
}
describe('palace deletion archive choice', () => {
    it('yes deletes only explicit linked archives and the source node', async () => {
        const { node, memories } = await seed('delete-yes');
        const event = vi.fn(); window.addEventListener(LINKED_ARCHIVE_DELETED, event);
        try {
            await deleteMemoryNode(node.id, { archiveChoice: 'delete' });
            expect(await MemoryNodeDB.getById(node.id)).toBeUndefined();
            expect((await DB.getCharacter(node.charId))?.memories).toEqual(memories.slice(1));
            expect(event).toHaveBeenCalledTimes(1);
        } finally { window.removeEventListener(LINKED_ARCHIVE_DELETED, event); }
    });
    it('no detaches links and keeps the original snapshot instead of current palace text', async () => {
        const { node, memories } = await seed('delete-no');
        await deleteMemoryNode(node.id, { archiveChoice: 'keep' });
        const saved = (await DB.getCharacter(node.charId))!.memories!;
        expect(saved[0]).toEqual({ id: 'linked', date: '2026-09-16', summary: '最初的快照', mood: 'palace' });
        expect(saved.slice(1)).toEqual(memories.slice(1));
        expect(await MemoryNodeDB.getById(node.id)).toBeUndefined();
    });
    it('aborts both writes if a new link appears without an explicit choice', async () => {
        const { node, storedNode, memories } = await seed('delete-no-choice');
        await expect(deleteMemoryNode(node.id)).rejects.toThrow('重新删除');
        expect(await MemoryNodeDB.getById(node.id)).toEqual(storedNode);
        expect((await DB.getCharacter(node.charId))?.memories).toEqual(memories);
    });
    it.each([
        ['是，删除', 'delete'], ['否，取消链接并保留原始快照', 'keep'], ['取消本次删除', null],
    ])('dialog action %s resolves the corresponding choice', async (label, choice) => {
        HTMLDialogElement.prototype.showModal = vi.fn();
        HTMLDialogElement.prototype.close = vi.fn();
        const answer = askLinkedArchiveDeletion();
        const dialog = document.querySelector('dialog')!;
        expect(dialog.textContent).toContain('神经链接的日度记忆中，有该记忆的备份');
        [...dialog.querySelectorAll('button')].find(button => button.textContent === label)!.click();
        expect(await answer).toBe(choice); expect(document.querySelector('dialog')).toBeNull();
    });
    it('matches legacy archive refs without allowing explicit generation crossover', () => {
        const keys = [
            JSON.stringify(['story-a', 'generation-a', 'branch-a', 10]),
            JSON.stringify(['story-a', '*', 'branch-a', 10]),
        ];
        expect(storyArchiveSourceRefMatches({ storyId: 'story-a', branchId: 'branch-a', messageId: 10 }, keys)).toBe(true);
        expect(storyArchiveSourceRefMatches({ storyId: 'story-a', generationId: 'generation-a', branchId: 'branch-a', messageId: 10 }, keys)).toBe(true);
        expect(storyArchiveSourceRefMatches({ storyId: 'story-a', generationId: 'generation-b', branchId: 'branch-a', messageId: 10 }, keys)).toBe(false);
    });

    it('deletes only individually addressable story snapshots and preserves mixed legacy snapshots', () => {
        const invalidated = { storyId: 'story-a', branchId: 'branch-a', messageId: 10, sourceRevision: 1 };
        const stillValid = { storyId: 'story-a', branchId: 'branch-a', messageId: 11, sourceRevision: 1 };
        const otherGeneration = { storyId: 'story-a', generationId: 'generation-b', branchId: 'branch-a', messageId: 10, sourceRevision: 1 };
        const memories: MemoryFragment[] = [{
            id: 'single-source', date: '2026-12-27', summary: '单条来源记忆', mood: 'story',
            storySourceRefs: [invalidated], storySourceGroupId: 'memory-1',
        }, {
            id: 'other-generation', date: '2026-12-27', summary: '另一世次的故事快照', mood: 'story',
            storySourceRefs: [otherGeneration], storySourceGroupId: 'memory-other-generation',
        }, {
            id: 'legacy-mixed', date: '2026-12-27', summary: '混合来源日度快照', mood: 'palace',
            storySourceRefs: [invalidated, stillValid],
        }];
        expect(applyStorySourceArchiveChoice(memories, [JSON.stringify(['story-a', 'generation-a', 'branch-a', 10]), JSON.stringify(['story-a', '*', 'branch-a', 10])], 'delete'))
            .toEqual([memories[1], memories[2]]);
        expect(applyStorySourceArchiveChoice(memories, [JSON.stringify(['story-a', '**', 'branch-a', 10])], 'delete'))
            .toEqual([memories[2]]);
        expect(applyStorySourceArchiveChoice(memories, [JSON.stringify(['story-a', '*', 'branch-a', 10])], 'keep'))
            .toEqual([
                { id: 'single-source', date: '2026-12-27', summary: '单条来源记忆', mood: 'story' },
                memories[1],
                {
                    id: 'legacy-mixed', date: '2026-12-27', summary: '混合来源日度快照', mood: 'palace',
                    storySourceRefs: [stillValid],
                },
            ]);
    });

    it('supports context-specific labels for source supersession choices', async () => {
        HTMLDialogElement.prototype.showModal = vi.fn();
        HTMLDialogElement.prototype.close = vi.fn();
        const answer = askLinkedArchiveDeletion('剧情修改影响了已链接的日度快照。', {
            delete: '删除失效备份',
            keep: '取消链接并保留快照',
            cancel: '保持不变',
        });
        const dialog = document.querySelector('dialog')!;
        expect(dialog.textContent).toContain('剧情修改影响了已链接的日度快照');
        expect([...dialog.querySelectorAll('button')].map(button => button.textContent))
            .toEqual(['删除失效备份', '取消链接并保留快照', '保持不变']);
        [...dialog.querySelectorAll('button')].find(button => button.textContent === '保持不变')!.click();
        expect(await answer).toBeNull();
    });
    it('Escape cancels the whole deletion instead of selecting keep', async () => {
        HTMLDialogElement.prototype.showModal = vi.fn(); HTMLDialogElement.prototype.close = vi.fn();
        const answer = askLinkedArchiveDeletion();
        document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
        expect(await answer).toBeNull();
    });
});
