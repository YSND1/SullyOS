import type { CharacterProfile, Message, StoryTheaterEntry } from '../types';
import { openDB } from './db';
import { loadCharacterContextMessages } from './chatContextRange';
import { createStoryTheaterMirrorMessage, resolveStoryTheaterKnowledgeStamp } from './storyTheater';

/** 本剧情原文已有独立历史槽位，角色镜像不得重复注入或带回待重写回复。 */
export async function loadStoryActorContext(char: CharacterProfile, theaterId: string, limit: number): Promise<Message[]> {
    if (limit <= 0) return [];
    const messages = await loadCharacterContextMessages(char);
    return messages.filter(message => !(message.metadata?.source === 'story_theater_memory' && message.metadata?.theaterId === theaterId)).slice(-limit);
}

export const STORY_REROLL_INSTRUCTION = '本轮是重新生成：从同一处故事落点重新写这一轮，换一个合理的切入角度、对白和细节展开；保留已确立的事实和用户输入，不把这次操作写进故事，不把尚未发生的旧版本当作既定经历。';

/** 成功后一次事务替换正文和镜像；失败/并发编辑时保留原文，不先删后写。 */
export async function replaceStoryTheaterReply(
    original: Message,
    content: string,
    metadata: Record<string, unknown>,
    entry?: StoryTheaterEntry,
): Promise<void> {
    const oldMirrorIds = (original.metadata?.theaterMirrorIds || {}) as Record<string, number>;
    const mirrorRows = Object.entries(oldMirrorIds)
        .map(([characterId, rawId]) => ({ characterId, id: Number(rawId) }))
        .filter(item => Number.isSafeInteger(item.id) && item.id > 0);
    const ids = [...new Set([original.id, ...mirrorRows.map(item => item.id)])];
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('messages', 'readwrite');
        const store = transaction.objectStore('messages');
        let failure: Error | undefined;
        let remainingReads = ids.length;
        const rows = new Map<number, Message | undefined>();
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(failure || transaction.error || new Error('重写保存失败，原回复已保留'));

        const commitReplacement = () => {
            const current = rows.get(original.id);
            if (!current || current.content !== original.content) {
                failure = new Error('这条回复已被修改或删除，请刷新后重试');
                transaction.abort();
                return;
            }
            for (const mirror of mirrorRows) {
                const currentMirror = rows.get(mirror.id);
                if (!currentMirror || currentMirror.content !== original.content) {
                    failure = new Error('这条回复的角色镜像已被修改或删除，请刷新后重试');
                    transaction.abort();
                    return;
                }
            }

            // Legacy callers without an entry retain the original in-place behavior.
            if (!entry) {
                store.put({ ...current, content, metadata: { ...current.metadata, ...metadata } });
                for (const mirror of mirrorRows) {
                    const row = rows.get(mirror.id)!;
                    store.put({ ...row, content });
                }
                return;
            }

            const centralMetadata = { ...current.metadata, ...metadata };
            const stamp = entry.writesToCharacterMemory
                ? resolveStoryTheaterKnowledgeStamp(entry, centralMetadata)
                : undefined;
            const recipients = stamp?.recipientCharacterIds || [];
            const recipientSet = new Set(recipients);
            const nextMirrorIds: Record<string, number> = {};

            // Existing recipients keep their message IDs. Removed recipients lose
            // the mirror; newly approved recipients get a fresh mirror in this same
            // transaction. The central mapping is committed only after all new IDs exist.
            for (const mirror of mirrorRows) {
                const row = rows.get(mirror.id)!;
                if (!recipientSet.has(mirror.characterId)) {
                    store.delete(mirror.id);
                    continue;
                }
                const nextMirror = createStoryTheaterMirrorMessage(entry, mirror.characterId, {
                    id: current.id,
                    role: current.role,
                    type: current.type,
                    content,
                    timestamp: current.timestamp,
                    metadata: centralMetadata,
                });
                store.put({ ...nextMirror, id: mirror.id });
                nextMirrorIds[mirror.characterId] = mirror.id;
            }

            const newRecipients = recipients.filter(characterId => !Object.prototype.hasOwnProperty.call(nextMirrorIds, characterId));
            const saveCentral = () => {
                const nextMetadata: Record<string, unknown> = { ...centralMetadata, theaterMirrorIds: nextMirrorIds };
                if (!stamp) {
                    nextMetadata.theaterKnowledgeAudience = 'unknown';
                    delete nextMetadata.theaterKnowledgeRecipientCharacterIds;
                    delete nextMetadata.theaterKnowledgeTellerCharacterId;
                }
                store.put({ ...current, content, metadata: nextMetadata });
            };

            if (newRecipients.length === 0) {
                saveCentral();
                return;
            }
            let remainingAdds = newRecipients.length;
            for (const characterId of newRecipients) {
                const mirror = createStoryTheaterMirrorMessage(entry, characterId, {
                    id: current.id,
                    role: current.role,
                    type: current.type,
                    content,
                    timestamp: current.timestamp,
                    metadata: centralMetadata,
                });
                const request = store.add(mirror);
                request.onsuccess = () => {
                    nextMirrorIds[characterId] = Number(request.result);
                    remainingAdds -= 1;
                    if (remainingAdds === 0) saveCentral();
                };
                request.onerror = () => {
                    failure = request.error || new Error('新增角色镜像失败');
                    try { transaction.abort(); } catch { /* already aborting */ }
                };
            }
        };

        for (const id of ids) {
            const request = store.get(id);
            request.onsuccess = () => {
                rows.set(id, request.result as Message | undefined);
                remainingReads -= 1;
                if (remainingReads === 0) commitReplacement();
            };
            request.onerror = () => {
                failure = request.error || new Error('读取剧情回复失败');
                try { transaction.abort(); } catch { /* already aborting */ }
            };
        }
    });
}
