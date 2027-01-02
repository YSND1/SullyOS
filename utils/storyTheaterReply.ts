import type { CharacterProfile, Message, StoryTheaterEntry, StoryTheaterPendingArchiveChoice } from '../types';
import { DB } from './db';
import { openDB } from './db';
import { loadCharacterContextMessages } from './chatContextRange';
import { createStoryTheaterMirrorMessage, resolveStoryTheaterKnowledgeStamp } from './storyTheater';
import { storyArchiveRecipientIds } from './storySummaryBoxes';
import type { MemorySourceRef } from './memoryPalace/types';
import { applyLinkedArchiveDeletion, applyStorySourceArchiveChoice, askLinkedArchiveDeletion, LINKED_ARCHIVE_DELETED, STORY_SOURCE_ARCHIVE_UPDATED, storyArchiveSourceRefMatches } from './memoryPalace/linkedArchiveDeletion';
const pendingArchiveChoiceKey = (item: StoryTheaterPendingArchiveChoice): string =>
    JSON.stringify([item.charId, item.sourceKeys, item.nodeIds, item.choice]);

async function persistPendingArchiveChoices(
    entryId: string,
    additions: StoryTheaterPendingArchiveChoice[],
): Promise<void> {
    const latest = (await DB.getStoryTheaters()).find(item => item.id === entryId);
    if (!latest) throw new Error('剧情已不存在，无法保存待完成的日度记忆处理');
    const pending = new Map((latest.pendingSourceArchiveChoices || []).map(item => [pendingArchiveChoiceKey(item), item]));
    for (const item of additions) pending.set(pendingArchiveChoiceKey(item), item);
    await DB.saveStoryTheater({ ...latest, pendingSourceArchiveChoices: [...pending.values()] });
}

async function removePendingArchiveChoices(
    entryId: string,
    completed: StoryTheaterPendingArchiveChoice[],
): Promise<void> {
    const completedKeys = new Set(completed.map(pendingArchiveChoiceKey));
    const latest = (await DB.getStoryTheaters()).find(item => item.id === entryId);
    if (!latest) return;
    const pending = (latest.pendingSourceArchiveChoices || []).filter(item => !completedKeys.has(pendingArchiveChoiceKey(item)));
    await DB.saveStoryTheater({ ...latest, pendingSourceArchiveChoices: pending });
}

/** Best-effort invalidation after central Story Theater source floors are edited, rerolled or deleted. */
export async function invalidateStoryTheaterSources(
    messages: Message[],
    entry: StoryTheaterEntry,
    chooseArchive = askLinkedArchiveDeletion,
): Promise<void> {
    const sourceRefs: MemorySourceRef[] = messages
        .filter(message => message.metadata?.source === 'story_theater')
        .map(message => ({
            kind: 'story_theater',
            storyId: entry.memoryIdentity?.storyId || entry.branch?.rootId || entry.id,
            ...(entry.memoryIdentity?.generationId ? { generationId: entry.memoryIdentity.generationId } : {}),
            branchId: entry.id,
            messageId: message.id,
            originMessageId: message.id,
            originConfidence: 'legacy_fallback',
            ...(Number.isSafeInteger(message.metadata?.theaterRevision)
                ? { sourceRevision: Number(message.metadata.theaterRevision) } : {}),
            recordedAt: Number.isFinite(message.timestamp) ? message.timestamp : Date.now(),
        }));
    if (!sourceRefs.length) return;
    let pendingChoices: StoryTheaterPendingArchiveChoice[] = [];
    try {
        const memoryDb = await import('./memoryPalace/db');
        let invalidatedIds: string[] = [];
        try {
            invalidatedIds = await memoryDb.MemoryNodeDB.supersedeBySourceRefs(sourceRefs);
        } catch (error) {
            // Continue to the Daily Archive choice: neural-only snapshots have no
            // MemoryNode row, and their sourceRefs still let us preserve/remove them.
            console.error('[StoryTheater] physical memory supersession failed; source gates remain active', error);
        }
        const fallbackDirectNodes = invalidatedIds.length ? [] : (await Promise.all(
            sourceRefs.map(ref => memoryDb.MemoryNodeDB.getBySourceRef(ref)),
        )).flat();
        const fallbackDescendants = fallbackDirectNodes.length ? (await Promise.all(fallbackDirectNodes.map(node =>
            memoryDb.MemoryNodeDB.getDescendantsBySourceIds([node.id], node.charId),
        ))).flat() : [];
        const invalidatedNodes = invalidatedIds.length
            ? await Promise.all(invalidatedIds.map(id => memoryDb.MemoryNodeDB.getById(id)))
            : [...fallbackDirectNodes, ...fallbackDescendants];
        const idsByCharacter = new Map<string, string[]>();
        for (const node of invalidatedNodes) {
            if (!node) continue;
            const ids = idsByCharacter.get(node.charId) || [];
            ids.push(node.id);
            idsByCharacter.set(node.charId, ids);
        }
        // RoomPlate entries are derived facts too. Quarantine every entry that
        // cites an invalidated source or descendant before archive-choice UI runs;
        // their old text and source IDs are retained in each entry's history.
        if (idsByCharacter.size > 0) {
            const { invalidateRoomPlateEntriesForMemoryIds } = await import('./memoryPalace/roomPlates');
            await Promise.all([...idsByCharacter.entries()].map(([charId, nodeIds]) =>
                invalidateRoomPlateEntriesForMemoryIds(charId, nodeIds),
            ));
        }
        if (typeof document === 'undefined') return;
        const sourceKeys = [...new Set(sourceRefs.flatMap(ref => [
            JSON.stringify([ref.storyId, ref.generationId || '', ref.branchId, ref.messageId]),
            // Legacy Daily Archive fragments may not carry generationId; the matcher
            // only applies this wildcard to those legacy fragments.
            JSON.stringify([ref.storyId, ref.generationId ? '*' : '**', ref.branchId, ref.messageId]),
        ]))];
        const convertedCharacterIds = (entry.archives || []).flatMap(storyArchiveRecipientIds);
        const candidateCharacterIds = [...new Set([...(entry.characterIds || []), ...convertedCharacterIds, ...idsByCharacter.keys()])];
        const profiles = await Promise.all(candidateCharacterIds.map(charId => DB.getCharacter(charId)));
        const hasLinkedArchive = profiles.some(profile => {
            if (!profile?.memories) return false;
            const nodeIds = idsByCharacter.get(profile.id) || [];
            return profile.memories.some(memory => Boolean(
                (memory.palaceMemoryId && nodeIds.includes(memory.palaceMemoryId))
                || (memory.storySourceRefs || []).some(ref => storyArchiveSourceRefMatches(ref, sourceKeys)),
            ));
        });
        if (!hasLinkedArchive) return;
        const choice = await chooseArchive(
            '这次剧情修改影响了已关联到日度记忆的内容。可删除可精确定位的备份；无法安全拆分的旧版混合快照会保留。是否同步处理？',
            { delete: '是，删除备份', keep: '否，取消链接并保留原始快照', cancel: '保持不变' },
        );
        if (!choice) return;
        pendingChoices = candidateCharacterIds.map(charId => ({
            charId,
            sourceKeys,
            sourceRefs: sourceRefs.map(ref => ({ ...ref })),
            nodeIds: idsByCharacter.get(charId) || [],
            choice,
            createdAt: Date.now(),
        }));
        // Persist the user's choice before attempting the character-memory transaction.
        // If IndexedDB aborts, the source floors are already gone; this record makes the
        // exact cleanup decision retryable on the next Story Theater open.
        await persistPendingArchiveChoices(entry.id, pendingChoices);
        const { runMemoryTransaction, txRequest } = memoryDb;
        const changedNodes: Array<{ charId: string; nodeId: string }> = [];
        const changedSourceCharacters = new Set<string>();
        await runMemoryTransaction(['characters'], async tx => {
            const store = tx.objectStore('characters');
            const rows = await Promise.all(candidateCharacterIds.map(charId =>
                txRequest<CharacterProfile | undefined>(store.get(charId)),
            ));
            rows.forEach(profile => {
                if (!profile?.memories?.length) return;
                const charId = profile.id;
                const nodeIds = idsByCharacter.get(charId) || [];
                let memories = profile.memories;
                let profileChanged = false;
                for (const nodeId of nodeIds) {
                    if (!memories.some(memory => memory.palaceMemoryId === nodeId)) continue;
                    memories = applyLinkedArchiveDeletion(memories, nodeId, choice);
                    changedNodes.push({ charId, nodeId });
                    profileChanged = true;
                }
                const hasSourceLinkedFragments = memories.some(memory => (memory.storySourceRefs || []).some(ref =>
                    storyArchiveSourceRefMatches(ref, sourceKeys),
                ));
                if (hasSourceLinkedFragments) {
                    memories = applyStorySourceArchiveChoice(memories, sourceKeys, choice);
                    changedSourceCharacters.add(charId);
                    profileChanged = true;
                }
                if (profileChanged) store.put({ ...profile, memories });
            });
        });
        if (typeof window !== 'undefined') {
            for (const item of changedNodes) window.dispatchEvent(new CustomEvent(LINKED_ARCHIVE_DELETED, {
                detail: { ...item, choice },
            }));
            for (const charId of changedSourceCharacters) window.dispatchEvent(new CustomEvent(STORY_SOURCE_ARCHIVE_UPDATED, {
                detail: { charId, sourceKeys, choice },
            }));
        }
        if (pendingChoices.length) await removePendingArchiveChoices(entry.id, pendingChoices);
    } catch (error) {
        // The source revision gate remains authoritative for direct story memories.
        // Never turn a committed story edit/delete into a false transaction failure.
        console.error('[StoryTheater] source dependency invalidation or archive-choice handling failed', error);
    }
}

/** Retry persisted Daily Archive choices whose first transaction failed after source deletion. */
export async function retryPendingStoryTheaterArchiveChoices(entryId: string): Promise<{ completed: number; remaining: number }> {
    const entry = (await DB.getStoryTheaters()).find(item => item.id === entryId);
    const pending = entry?.pendingSourceArchiveChoices || [];
    if (!entry || !pending.length) return { completed: 0, remaining: pending.length };
    const completed: StoryTheaterPendingArchiveChoice[] = [];
    const { MemoryNodeDB } = await import('./memoryPalace/db');
    for (const item of pending) {
        try {
            const profile = await DB.getCharacter(item.charId);
            if (profile?.memories?.length) {
                let memories = profile.memories;
                const changedNodes: string[] = [];
                for (const nodeId of item.nodeIds) {
                    if (!memories.some(memory => memory.palaceMemoryId === nodeId)) continue;
                    memories = applyLinkedArchiveDeletion(memories, nodeId, item.choice);
                    changedNodes.push(nodeId);
                }
                const hasSourceLinkedFragments = memories.some(memory => (memory.storySourceRefs || []).some(ref =>
                    storyArchiveSourceRefMatches(ref, item.sourceKeys),
                ));
                if (hasSourceLinkedFragments) memories = applyStorySourceArchiveChoice(memories, item.sourceKeys, item.choice);
                if (memories !== profile.memories) await DB.saveCharacter({ ...profile, memories });
                if (typeof window !== 'undefined') {
                    for (const nodeId of changedNodes) window.dispatchEvent(new CustomEvent(LINKED_ARCHIVE_DELETED, {
                        detail: { charId: item.charId, nodeId, choice: item.choice },
                    }));
                    if (hasSourceLinkedFragments) window.dispatchEvent(new CustomEvent(STORY_SOURCE_ARCHIVE_UPDATED, {
                        detail: { charId: item.charId, sourceKeys: item.sourceKeys, choice: item.choice },
                    }));
                }
            }
            const invalidatedIds = await MemoryNodeDB.supersedeBySourceRefs(item.sourceRefs);
            if (invalidatedIds.length) {
                const { invalidateRoomPlateEntriesForMemoryIds } = await import('./memoryPalace/roomPlates');
                await invalidateRoomPlateEntriesForMemoryIds(item.charId, invalidatedIds);
            }
            completed.push(item);
        } catch (error) {
            console.warn('[StoryTheater] pending Daily Archive cleanup retry failed', {
                entryId,
                charId: item.charId,
                createdAt: item.createdAt,
                error,
            });
        }
    }
    if (completed.length) await removePendingArchiveChoices(entryId, completed);
    return { completed: completed.length, remaining: pending.length - completed.length };
}

export async function invalidateStoryTheaterSource(
    message: Message,
    entry: StoryTheaterEntry,
    chooseArchive = askLinkedArchiveDeletion,
): Promise<void> {
    return invalidateStoryTheaterSources([message], entry, chooseArchive);
}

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
        transaction.oncomplete = () => {
            if (!entry) { resolve(); return; }
            void invalidateStoryTheaterSource(original, entry).finally(resolve);
        };
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(failure || transaction.error || new Error('重写保存失败，原回复已保留'));

        const commitReplacement = () => {
            const current = rows.get(original.id);
            const currentMirrorMap = (current?.metadata?.theaterMirrorIds || {}) as Record<string, number>;
            const originalMirrorMapKey = JSON.stringify(Object.entries(oldMirrorIds).sort(([a], [b]) => a.localeCompare(b)));
            const currentMirrorMapKey = JSON.stringify(Object.entries(currentMirrorMap).sort(([a], [b]) => a.localeCompare(b)));
            if (!current || current.content !== original.content
                || current.metadata?.theaterRevision !== original.metadata?.theaterRevision
                || (entry && currentMirrorMapKey !== originalMirrorMapKey)) {
                failure = new Error('这条回复已被修改或删除，请刷新后重试');
                transaction.abort();
                return;
            }
            for (const mirror of mirrorRows) {
                const currentMirror = rows.get(mirror.id);
                if (!currentMirror || currentMirror.content !== original.content
                    || (entry && (currentMirror.metadata?.theaterCentralId !== original.id
                        || currentMirror.metadata?.theaterKnowledgeHolderCharacterId !== mirror.characterId
                        || currentMirror.metadata?.theaterRevision !== original.metadata?.theaterRevision))) {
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

            const previousRevision = Number.isSafeInteger(current.metadata?.theaterRevision)
                ? Math.max(1, Number(current.metadata?.theaterRevision)) : 1;
            const centralMetadata = { ...current.metadata, ...metadata, theaterRevision: previousRevision + 1 };
            const stamp = entry.writesToCharacterMemory
                ? resolveStoryTheaterKnowledgeStamp(entry, centralMetadata)
                : undefined;
            const recipients = stamp?.recipientCharacterIds || [];
            const nextMirrorIds: Record<string, number> = {};

            // A reroll is a new source revision. Replace every old mirror with a
            // fresh message ID so per-holder high-water processing can see the new
            // version; old derived nodes are separately revision-tagged for later
            // invalidation and must never be mistaken for this revision.
            for (const mirror of mirrorRows) store.delete(mirror.id);
            const newRecipients = recipients;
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
