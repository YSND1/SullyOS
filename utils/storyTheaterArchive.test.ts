import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message, StoryTheaterEntry } from '../types';
import type { MemoryNode } from './memoryPalace/types';
import { MemoryNodeDB } from './memoryPalace/db';
import { DB } from './db';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { createEmptyStoryPersonGraph } from './storyPersonGraph';
import {
    archiveStoryManually,
    buildUnpackStoryArchiveConfirmMessage,
    commitStoryArchiveBatch,
    describeStoryMessageFloorActions,
    generateStoryArchiveSummary,
    parseStoryArchiveSummary,
    regenerateStoryArchiveSummary,
    restoreTrailingOrphanStoryMessages,
    runStoryAutoArchive,
    saveStoryTheaterPreservingArchives,
    saveStoryPersonGraphAtomic,
    patchStoryTheaterRootTriggerConfig,
    patchStoryTheaterBranchWorld,
    returnStoryTheaterBranchAtomic,
    truncateStoryTheaterFrom,
    unpackLatestStoryArchive,
} from './storyTheaterArchive';

const api = { baseUrl: 'https://llm.invalid/v1/', apiKey: 'test', model: 'test' };
const completion = (content: unknown, finish_reason = 'stop', reasoning_content = '思考过程') => ({ choices: [{ finish_reason, message: { content, reasoning_content } }] });
const response = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
let entry: StoryTheaterEntry, messages: Message[], serial = 0;
const fetchMock = vi.fn();
const fresh = async () => (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
const regenerate = () => regenerateStoryArchiveSummary(entry.id, 'box', api);

beforeEach(async () => {
    serial++;
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset().mockResolvedValue(response(completion('两人在车站等雨停，一起走回家。')));
    entry = { ...createStoryTheaterDraft(), id: `archive-qa-${serial}`, title: '雨夜车站', writesToCharacterMemory: false };
    messages = [];
    for (const [role, content] of [['user', '我们先在车站等雨停。'], ['assistant', '<think>先计划情节</think>阿泽答应陪小雨走回家。']] as const) {
        const row = { charId: storyTheaterThreadId(entry.id), role, type: 'text' as const, content, timestamp: 10, metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true } };
        messages.push({ ...row, id: await DB.saveMessage(row) });
    }
    entry.archives = [{ id: 'box', strategy: 'summary', fromMessageId: messages[0].id, toMessageId: messages[1].id, messageCount: 2, summary: '旧摘要里只有思考过程', createdAt: 10,
        memoryConversions: { actor: { date: '2026-10-01', convertedAt: 12, destination: 'neural', memoryIds: ['kept'], skipped: 0 } } }];
    await DB.saveStoryTheater(entry);
});
afterEach(() => vi.unstubAllGlobals());

describe('story summary final channel', () => {
    it('strips inline thinking and ignores native or typed reasoning, while retaining final text', () => {
        expect(parseStoryArchiveSummary(completion('<thinking>计划</thinking>回家途中他们约定下周再见。'))).toBe('回家途中他们约定下周再见。');
        expect(parseStoryArchiveSummary(completion([{ type: 'thinking', text: '计划' }, { type: 'text', text: '正文' }]))).toBe('正文');
        for (const content of ['', null, '<think>只有推理</think>', '<thought>未闭合推理', [{ type: 'reasoning', text: '只有推理' }]]) {
            expect(() => parseStoryArchiveSummary(completion(content))).toThrow('没有返回事件盒正文');
        }
    });
    it('rejects incomplete, filtered and recognizable untagged reasoning instead of overwriting summaries', () => {
        expect(() => parseStoryArchiveSummary(completion('部分摘要', 'length'))).toThrow('上限');
        expect(() => parseStoryArchiveSummary(completion('摘要', 'content_filter'))).toThrow('拦截');
        expect(() => parseStoryArchiveSummary(completion('Paragraph 1: 31 chars\nStill too long'))).toThrow('推理过程');
        expect(parseStoryArchiveSummary(completion('他说「Let’s count together」，两人一起数星星。'))).toContain('数星星');
    });
    it('does not retry automatically and rejects upstream errors', async () => {
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: '服务不可用' } }), { status: 503 }));
        await expect(generateStoryArchiveSummary(entry.title, messages, api)).rejects.toThrow('服务不可用');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe('story vector archive empty retry commit', () => {
    async function prepareVectorAutoArchive() {
        entry = {
            ...entry,
            archives: [],
            archiveMode: 'auto',
            archiveStrategy: 'vector',
            archiveAfter: 1,
            archiveKeepRecent: 0,
            writesToCharacterMemory: false,
        };
        await DB.saveStoryTheater(entry);
        const tailRow = {
            id: messages[messages.length - 1].id + 1,
            charId: storyTheaterThreadId(entry.id), role: 'assistant', type: 'text' as const,
            content: '第三条消息留在最近楼层。',
            timestamp: 11,
            metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: false },
        };
        await DB.saveMessage(tailRow);
        messages.push(tailRow);
        for (const message of messages) {
            await DB.updateMessageMetadata(message.id, previous => ({
                ...previous,
                theaterArchived: false,
                theaterArchiveStrategy: undefined,
            }));
        }
    }

    it('commits floor flags when all vectors were exact retry duplicates and allowEmpty is explicit', async () => {
        await prepareVectorAutoArchive();
        const committed = await runStoryAutoArchive(entry.id, async (_fresh, unarchivedRows) => ({
            strategy: 'vector',
            batch: unarchivedRows.slice(0, 2),
            storeVectors: async commit => commit([], { allowEmpty: true }),
        }));
        expect(committed?.archives).toHaveLength(1);
        expect(committed?.archives[0]).toMatchObject({
            strategy: 'vector',
            memoryNodeIds: [],
            fromMessageId: messages[0].id,
            toMessageId: messages[1].id,
        });
        const archivedRows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
        expect(archivedRows.filter(row => row.metadata?.theaterArchived)).toHaveLength(2);
    });

    it('still rejects an empty vector batch without the explicit retry flag', async () => {
        await prepareVectorAutoArchive();
        await expect(runStoryAutoArchive(entry.id, async (_fresh, unarchivedRows) => ({
            strategy: 'vector',
            batch: unarchivedRows.slice(0, 2),
            storeVectors: async commit => commit([]),
        }))).rejects.toThrow('本批没有可保存的独立向量');
        expect((await fresh()).archives).toHaveLength(0);
    });
});

describe('story archive regeneration', () => {
    it('regenerates only the exact archived source, saves in place and preserves concurrent unrelated edits/receipts', async () => {
        const { id: _id, ...newMessage } = messages[0];
        await DB.saveMessage({ ...newMessage, content: '盒外的新剧情' });
        fetchMock.mockImplementationOnce(async () => {
            await DB.saveStoryTheater({ ...entry, premise: '另一个窗口编辑的介绍', archives: [...entry.archives, { ...entry.archives[0], id: 'later' }] });
            return response(completion('新摘要'));
        });
        const result = await regenerate();
        const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(payload.messages[0].content).toContain('严格保留故事内已确立的时间线');
        expect(payload.messages[0].content).toContain('当前场景的时间与地点落点');
        expect(payload.messages[1].content).toContain('阿泽答应陪小雨走回家');
        expect(payload.messages[1].content).not.toContain('先计划情节');
        expect(payload.messages[1].content).not.toContain('盒外');
        expect(payload.messages[1].content).not.toContain('旧摘要');
        expect(payload).toMatchObject({ model: 'test', stream: false, max_tokens: 4096 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(result.archives[0]).toEqual({ ...entry.archives[0], summary: '新摘要' });
        expect(result.archives).toHaveLength(2);
        expect(result.premise).toBe('另一个窗口编辑的介绍');
        expect((await fresh()).archives[0].summary).toBe('新摘要');
        const savedMessages = (await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).slice(0, 2);
        expect(savedMessages.map(message => message.content)).toEqual(messages.map(message => message.content));
        savedMessages.forEach(message => expect(message.metadata).toMatchObject({
            theaterOriginBranchId: entry.id,
            theaterOriginMessageId: message.id,
            theaterOriginConfidence: 'stable',
            theaterInheritedFloor: false,
        }));
    });
    it('keeps the old summary on reasoning-only response and unlocks for an explicit retry', async () => {
        fetchMock.mockResolvedValueOnce(response(completion('', 'stop', '只有推理')));
        await expect(regenerate()).rejects.toThrow('思维链');
        expect((await fresh()).archives[0]).toEqual(entry.archives[0]);
        await expect(regenerate()).resolves.toMatchObject({ archives: [{ summary: '两人在车站等雨停，一起走回家。' }] });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    it('allows recovery of an empty summary but refuses incomplete source before making a request', async () => {
        entry.archives[0].summary = '';
        await DB.saveStoryTheater(entry);
        await expect(regenerate()).resolves.toBeDefined();
        await DB.deleteMessage(messages[0].id);
        await expect(regenerate()).rejects.toThrow('原文不完整');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it.each(['summary', 'message', 'delete'] as const)('rejects stale %s while the request is running', async change => {
        fetchMock.mockImplementationOnce(async () => {
            if (change === 'summary') await DB.saveStoryTheater({ ...entry, archives: [{ ...entry.archives[0], summary: '其他窗口的新摘要' }] });
            if (change === 'message') await DB.updateMessage(messages[1].id, '已编辑的原文');
            if (change === 'delete') await DB.deleteStoryTheater(entry.id);
            return response(completion('本次旧请求结果'));
        });
        await expect(regenerate()).rejects.toThrow('已变更');
        if (change !== 'delete') expect((await fresh()).archives[0].summary).toBe(change === 'summary' ? '其他窗口的新摘要' : entry.archives[0].summary);
        else expect(await fresh()).toBeUndefined();
    });
    it('guards duplicate clicks while a request is pending', async () => {
        let release!: (result: Response) => void;
        fetchMock.mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }));
        const pending = regenerate();
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        await expect(regenerate()).rejects.toThrow('正在重新总结');
        release(response(completion('新摘要')));
        await pending;
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    it('preserves the saved box if the replacement cannot be written', async () => {
        const original = IDBObjectStore.prototype.put;
        const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
            if (this.name === 'story_theaters') throw new Error('磁盘写入失败');
            return original.apply(this, args);
        });
        try { await expect(regenerate()).rejects.toThrow('磁盘写入失败'); }
        finally { spy.mockRestore(); }
        expect((await fresh()).archives[0]).toEqual(entry.archives[0]);
    });
});

async function addPending(role: 'user' | 'assistant', content: string) {
 return DB.saveMessage({ charId: storyTheaterThreadId(entry.id), role, type: 'text', content, metadata: { source: 'story_theater', theaterId: entry.id } });
}
describe('manual story archive', () => {
 it('includes the latest completed pair, preserves old boxes/originals and does not touch character memory', async () => {
  await addPending('user', '本段最后的输入'); await addPending('assistant', '本段最后的回复');
  const before = await DB.getAllCharacters();
  const result = await archiveStoryManually(entry, api);
  expect(result).toMatchObject({ archiveMode: 'manual', archiveStrategy: 'summary' });
  expect(result.archives).toHaveLength(2); expect(result.archives[0]).toEqual(entry.archives[0]);
  expect(result.archives[1].messageCount).toBe(2);
  const prompt = JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content;
  expect(prompt).toContain('本段最后的回复'); expect(prompt).not.toContain('我们先在车站等雨停');
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(rows).toHaveLength(4); expect(rows.every(row => row.metadata.theaterArchived)).toBe(true);
  expect(await DB.getAllCharacters()).toEqual(before);
  await expect(archiveStoryManually(result, api)).rejects.toThrow('没有待总结');
 });
 it('leaves text unarchived on model failure and permits retry', async () => {
  await addPending('assistant', '完整的一段');
  fetchMock.mockResolvedValueOnce(response(completion('', 'stop', '只有思考')));
  await expect(archiveStoryManually(entry, api)).rejects.toThrow();
  expect((await fresh()).archives).toHaveLength(1);
  expect((await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).at(-1)?.metadata.theaterArchived).not.toBe(true);
  await expect(archiveStoryManually(entry, api)).resolves.toMatchObject({ archiveMode: 'manual' });
 });
 it('refuses unfinished replies and real-time companion stories', async () => {
  await addPending('user', '等待回复');
  await expect(archiveStoryManually(entry, api)).rejects.toThrow('回复完成');
  await expect(archiveStoryManually({...entry, writesToCharacterMemory:true}, api)).rejects.toThrow('虚构剧场');
  expect(fetchMock).not.toHaveBeenCalled();
 });
 it('rejects duplicate clicks and discards a summary when the source changes during generation', async () => {
  await addPending('assistant', '原剧情');
  fetchMock.mockImplementationOnce(async () => {
   await expect(archiveStoryManually(entry, api)).rejects.toThrow('正在总结');
   await addPending('user', '新增输入');
   return response(completion('已过期的摘要'));
  });
  await expect(archiveStoryManually(entry, api)).rejects.toThrow('剧情已变更');
  expect((await fresh()).archives).toHaveLength(1);
  const rows=await DB.getMessagesByCharId(storyTheaterThreadId(entry.id),true);
  expect(rows.slice(-2).every(row=>!row.metadata.theaterArchived)).toBe(true);
 });
});

it('manual archive rolls back message flags and the box together when commit fails', async () => {
 await addPending('assistant', '事务失败时仍保留原文');
 const put = IDBObjectStore.prototype.put;
 const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
  const request = put.apply(this, args);
  if (this.name === 'story_theaters') request.addEventListener('success', () => this.transaction.abort());
  return request;
 });
 try { await expect(archiveStoryManually(entry, api)).rejects.toThrow(); } finally { spy.mockRestore(); }
 expect((await fresh()).archives).toHaveLength(1);
 expect((await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).at(-1)?.metadata.theaterArchived).not.toBe(true);
});

describe('atomic automatic archive commit (regression guard)', () => {
 it('appends to the latest persisted archives instead of overwriting an earlier box from a stale caller snapshot', async () => {
  const staleSnapshot = structuredClone(entry);
  const id3 = await addPending('user', '第一批新推进');
  const id4 = await addPending('assistant', '第一批新正文');
  const id5 = await addPending('user', '第二批新推进');
  const id6 = await addPending('assistant', '第二批新正文');
  const allRows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  const firstBatch = allRows.filter(row => row.id === id3 || row.id === id4);
  const secondBatch = allRows.filter(row => row.id === id5 || row.id === id6);

  await commitStoryArchiveBatch({ entryId: staleSnapshot.id, strategy: 'summary', batch: firstBatch, summary: '第二只盒子' });
  // Simulate second archiveIfNeeded() in the same send() turn still holding staleSnapshot in closure.
  const secondResult = await commitStoryArchiveBatch({ entryId: staleSnapshot.id, strategy: 'summary', batch: secondBatch, summary: '第三只盒子' });

  expect(secondResult.archives.map(item => item.summary)).toEqual(['旧摘要里只有思考过程', '第二只盒子', '第三只盒子']);
  expect((await fresh()).archives).toHaveLength(3);
  const finalRows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(finalRows.every(row => row.metadata?.theaterArchived === true)).toBe(true);
 });

 it('rolls back message archive flags if story_theaters write aborts', async () => {
  const id3 = await addPending('user', '待归档推进');
  const id4 = await addPending('assistant', '待归档正文');
  const batch = (await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).filter(row => row.id === id3 || row.id === id4);
  const put = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, ...args: Parameters<typeof put>) {
   const request = put.apply(this, args);
   if (this.name === 'story_theaters') request.addEventListener('success', () => this.transaction.abort());
   return request;
  });
  try {
   await expect(commitStoryArchiveBatch({ entryId: entry.id, strategy: 'summary', batch, summary: '不会落盘' })).rejects.toThrow();
  } finally {
   spy.mockRestore();
  }
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(rows.filter(row => row.id === id3 || row.id === id4).every(row => !row.metadata?.theaterArchived)).toBe(true);
 });
});

describe('unpacking latest story archive and rewinding floors', () => {
 it('unpacks the latest summary box, restores message flags while keeping custom metadata, and rejects regenerating the removed box', async () => {
  const orphanId = await DB.saveMessage({
   charId: storyTheaterThreadId(entry.id),
   role: 'user',
   type: 'text',
   content: '历史遗留孤儿归档楼层',
   metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary', theaterContinue: true },
  });
  const box2First = await DB.saveMessage({
   charId: storyTheaterThreadId(entry.id),
   role: 'user',
   type: 'text',
   content: '第二幕推进',
   metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary', theaterPromptTokens: 128 },
  });
  const box2Last = await DB.saveMessage({
   charId: storyTheaterThreadId(entry.id),
   role: 'assistant',
   type: 'text',
   content: '第二幕正文',
   metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary' },
  });
  await DB.saveStoryTheater({
   ...entry,
   archives: [
    ...entry.archives,
    { id: 'box-2', strategy: 'summary', fromMessageId: box2First, toMessageId: box2Last, messageCount: 2, summary: '第二幕摘要', createdAt: 20 },
   ],
  });

  // Cannot unpack box 1 while box 2 is behind it.
  await expect(unpackLatestStoryArchive(entry.id, 'box')).rejects.toThrow('最新的事件盒');

  const unpacked = await unpackLatestStoryArchive(entry.id, 'box-2');
  expect(unpacked.restoredCount).toBe(3); // box-2's 2 rows + the orphan row after box 1
  expect(unpacked.entry.archives.map(item => item.id)).toEqual(['box']);

  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  const byId = new Map(rows.map(row => [row.id, row]));
  expect(byId.get(messages[0].id)?.metadata?.theaterArchived).toBe(true);
  expect(byId.get(orphanId)?.metadata?.theaterArchived).toBeUndefined();
  expect(byId.get(orphanId)?.metadata?.theaterContinue).toBe(true);
  expect(byId.get(box2First)?.metadata?.theaterArchived).toBeUndefined();
  expect(byId.get(box2First)?.metadata?.theaterPromptTokens).toBe(128);
  expect(byId.get(box2Last)?.metadata?.theaterArchived).toBeUndefined();

  await expect(regenerateStoryArchiveSummary(entry.id, 'box-2', api)).rejects.toThrow('找不到剧情事件盒');
 });

 it('blocks unpacking an earlier summary box when a vector archive batch follows it', async () => {
  await DB.saveStoryTheater({
   ...entry,
   archives: [
    ...entry.archives,
    { id: 'vec-1', strategy: 'vector', fromMessageId: messages[1].id + 1, toMessageId: messages[1].id + 2, messageCount: 2, createdAt: 30 },
   ],
  });
  await expect(unpackLatestStoryArchive(entry.id, 'box')).rejects.toThrow('独立向量归档');
  await expect(truncateStoryTheaterFrom(entry.id, { archiveId: 'box' })).rejects.toThrow('独立向量归档');
 });

 it('blocks unpacking if a vector orphan floor sits after the summary floors', async () => {
  await DB.saveMessage({
   charId: storyTheaterThreadId(entry.id),
   role: 'assistant',
   type: 'text',
   content: '末尾向量孤儿',
   metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'vector' },
  });
  await expect(unpackLatestStoryArchive(entry.id, 'box')).rejects.toThrow('向量记录');
 });

 it('restores trailing summary orphan floors without removing existing boxes', async () => {
  const orphanId = await DB.saveMessage({
   charId: storyTheaterThreadId(entry.id),
   role: 'assistant',
   type: 'text',
   content: '末尾无盒孤儿',
   metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary' },
  });
  const restored = await restoreTrailingOrphanStoryMessages(entry.id);
  expect(restored.restoredCount).toBe(1);
  expect((await fresh()).archives).toHaveLength(1);
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(rows.find(row => row.id === orphanId)?.metadata?.theaterArchived).toBeUndefined();
 });

 it('truncates from the latest summary box through all trailing active floors, preserving earlier boxes', async () => {
  const b2u = await DB.saveMessage({ charId: storyTheaterThreadId(entry.id), role: 'user', type: 'text', content: '第二盒输入', metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary' } });
  const b2a = await DB.saveMessage({ charId: storyTheaterThreadId(entry.id), role: 'assistant', type: 'text', content: '第二盒回复', metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary' } });
  await addPending('user', '盒后未归档输入');
  await DB.saveStoryTheater({
   ...entry,
   archives: [
    ...entry.archives,
    { id: 'box-2', strategy: 'summary', fromMessageId: b2u, toMessageId: b2a, messageCount: 2, summary: '待作废摘要', createdAt: 25 },
   ],
  });

  const result = await truncateStoryTheaterFrom(entry.id, { archiveId: 'box-2' });
  expect(result.deletedFloorCount).toBe(3);
  expect((await fresh()).archives.map(item => item.id)).toEqual(['box']);
  const remaining = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(remaining.map(row => row.id)).toEqual([messages[0].id, messages[1].id]);
 });

 it('truncates unarchived tail floors and their character mirror copies in real-time companion mode while refusing archived floors', async () => {
  const realId = `real-${serial}`;
  const actorCharId = `actor-${serial}`;
  const mirrorOld = await DB.saveMessage({ charId: actorCharId, role: 'user', type: 'text', content: '已过水位线的镜像', metadata: { source: 'story_theater_memory', theaterId: realId } });
  const mirrorTail1 = await DB.saveMessage({ charId: actorCharId, role: 'user', type: 'text', content: '未归档镜像1', metadata: { source: 'story_theater_memory', theaterId: realId } });
  const mirrorTail2 = await DB.saveMessage({ charId: actorCharId, role: 'assistant', type: 'text', content: '未归档镜像2', metadata: { source: 'story_theater_memory', theaterId: realId } });
  localStorage.setItem(`mp_lastMsgId_${actorCharId}`, String(mirrorOld));

  const realEntry: StoryTheaterEntry = { ...createStoryTheaterDraft(), id: realId, title: '真实陪伴', writesToCharacterMemory: true, characterIds: [actorCharId] };
  await DB.saveStoryTheater(realEntry);
  const cOld = await DB.saveMessage({ charId: storyTheaterThreadId(realId), role: 'user', type: 'text', content: '已归档中央层', metadata: { source: 'story_theater', theaterId: realId, theaterMirrorIds: { [actorCharId]: mirrorOld } } });
  const cTail1 = await DB.saveMessage({ charId: storyTheaterThreadId(realId), role: 'user', type: 'text', content: '未归档中央1', metadata: { source: 'story_theater', theaterId: realId, theaterMirrorIds: { [actorCharId]: mirrorTail1 } } });
  await DB.saveMessage({ charId: storyTheaterThreadId(realId), role: 'assistant', type: 'text', content: '未归档中央2', metadata: { source: 'story_theater', theaterId: realId, theaterMirrorIds: { [actorCharId]: mirrorTail2 } } });
  const direct: MemoryNode = {
   id: `tail-source-${serial}`, charId: actorCharId, content: '被删除剧情楼层派生的记忆',
   room: 'living_room', tags: [], importance: 6, mood: 'neutral', embedded: false,
   createdAt: 100, lastAccessedAt: 100, accessCount: 0,
   sourceRefs: [{
    kind: 'story_theater', storyId: realId, branchId: realId, messageId: cTail1,
    originMessageId: cTail1, originConfidence: 'legacy_fallback', recordedAt: 100,
   }],
  };
  const derived: MemoryNode = {
   ...direct, id: `tail-derived-${serial}`, content: '派生记忆的后代', sourceRefs: [], sourceId: direct.id,
  };
  await MemoryNodeDB.saveMany([direct, derived]);

  await expect(truncateStoryTheaterFrom(realId, { fromMessageId: cOld })).rejects.toThrow('已归档');

  const res = await truncateStoryTheaterFrom(realId, { fromMessageId: cTail1 });
  expect(res.deletedFloorCount).toBe(2);
  expect((await MemoryNodeDB.getById(direct.id))?.supersededAt).toBeGreaterThan(0);
  expect((await MemoryNodeDB.getById(derived.id))?.supersededAt).toBeGreaterThan(0);
  expect((await DB.getMessagesByCharId(storyTheaterThreadId(realId), true)).map(r => r.id)).toEqual([cOld]);
  expect((await DB.getMessagesByCharId(actorCharId, true)).map(r => r.id)).toEqual([mirrorOld]);
  localStorage.removeItem(`mp_lastMsgId_${actorCharId}`);
 });

 it('computes floor menu states accurately across active, latest box, older box, and vector-blocked cases', async () => {
  const b2u = await DB.saveMessage({ charId: storyTheaterThreadId(entry.id), role: 'user', type: 'text', content: '二盒1', metadata: { source: 'story_theater', theaterId: entry.id, theaterArchived: true, theaterArchiveStrategy: 'summary' } });
  const active1 = await addPending('user', '未归档1');
  const active2 = await addPending('assistant', '未归档2');
  const twoBoxEntry: StoryTheaterEntry = {
   ...entry,
   archives: [
    ...entry.archives,
    { id: 'box-2', strategy: 'summary', fromMessageId: b2u, toMessageId: b2u, messageCount: 1, summary: '二盒摘要', createdAt: 20 },
   ],
  };
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  const byId = new Map(rows.map(row => [row.id, row]));

  expect(describeStoryMessageFloorActions(twoBoxEntry, rows, byId.get(messages[0].id)!)).toMatchObject({
   kind: 'locked_archived',
   title: '事件盒 1',
   shortcut: 'archives',
  });
  expect(describeStoryMessageFloorActions(twoBoxEntry, rows, byId.get(b2u)!)).toEqual({
   kind: 'latest_summary_box',
   archive: twoBoxEntry.archives[1],
   boxNumber: 2,
   restorableFloorCount: 1,
   tailFloorCount: 3,
  });
  expect(describeStoryMessageFloorActions(twoBoxEntry, rows, byId.get(active1)!)).toEqual({
   kind: 'active',
   tailFloorCount: 2,
   canDeleteFromHere: true,
  });
  expect(describeStoryMessageFloorActions(twoBoxEntry, rows, byId.get(active2)!)).toEqual({
   kind: 'active',
   tailFloorCount: 1,
   canDeleteFromHere: false,
  });
 });

 it('refuses to commit a later archive batch when an earlier box was unpacked, preserving the archived-prefix invariant', async () => {
  await unpackLatestStoryArchive(entry.id, 'box');
  const id3 = await addPending('user', '后面的新推进');
  const id4 = await addPending('assistant', '后面的新正文');
  const laterBatch = (await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true)).filter(r => r.id === id3 || r.id === id4);

  await expect(
   commitStoryArchiveBatch({ entryId: entry.id, strategy: 'summary', batch: laterBatch, summary: '不应越过未归档楼层保存' }),
  ).rejects.toThrow('未归档楼层');
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(rows.every(row => !row.metadata?.theaterArchived)).toBe(true);
  expect((await fresh()).archives).toHaveLength(0);
 });

 it('holds per-story lock across runStoryAutoArchive generation and preserves archives on non-archive saves', async () => {
  const id3 = await addPending('user', '自动归档输入');
  const id4 = await addPending('assistant', '自动归档正文');
  let releaseSummary!: () => void;
  const archiveTask = runStoryAutoArchive(entry.id, async (_fresh, rows) => {
   await new Promise<void>(resolve => { releaseSummary = resolve; });
   return { strategy: 'summary', batch: rows.filter(r => r.id === id3 || r.id === id4), summary: '后台新盒子' };
  });

  await vi.waitFor(() => expect(releaseSummary).toBeTypeOf('function'));
  // Cross-panel unpack or truncate on the same story is blocked while summary generation is in flight.
  await expect(unpackLatestStoryArchive(entry.id, 'box')).rejects.toThrow('正在整理事件盒');
  await expect(truncateStoryTheaterFrom(entry.id, { fromMessageId: id3 })).rejects.toThrow('正在整理事件盒');

  releaseSummary();
  const committed = await archiveTask;
  expect(committed?.archives).toHaveLength(2);

  // Saving stale draft metadata from editor/preset never clobbers the newly committed archive list.
  const staleEditorDraft: StoryTheaterEntry = { ...entry, premise: '编辑器修改后的前提', archives: [entry.archives[0]] };
  const merged = await saveStoryTheaterPreservingArchives(staleEditorDraft);
  expect(merged.premise).toBe('编辑器修改后的前提');
  expect(merged.archives.map(item => item.summary)).toEqual(['旧摘要里只有思考过程', '后台新盒子']);
 });

 it('preserves a concurrently updated Story Canon when saving stale theater settings', async () => {
  const canon = {
   schema: 'sullyos.story-canon',
   version: 1,
   storyId: entry.id,
   records: [],
   updatedAt: 9_999,
  } as any;
  const pendingSourceArchiveChoices = [{
   charId: 'pending-char', sourceKeys: ['source-key'], sourceRefs: [], nodeIds: ['node-1'], choice: 'delete' as const, createdAt: 1,
  }];
  await DB.saveStoryTheater({ ...(await fresh()), storyCanon: canon, pendingSourceArchiveChoices });
  const staleSettings = { ...entry, premise: '新的前提' };
  const merged = await saveStoryTheaterPreservingArchives(staleSettings);
  expect(merged.premise).toBe('新的前提');
  expect(merged.storyCanon).toEqual(canon);
  expect(merged.pendingSourceArchiveChoices).toEqual(pendingSourceArchiveChoices);
 });

 it('leaves the database in a clean unpacked state if DB.deleteMessages fails during archive-tail truncation', async () => {
  const spy = vi.spyOn(DB, 'deleteMessages').mockRejectedValueOnce(new Error('模拟删除阶段中断'));
  try {
   await expect(truncateStoryTheaterFrom(entry.id, { archiveId: 'box' })).rejects.toThrow('模拟删除阶段中断');
  } finally {
   spy.mockRestore();
  }
  expect((await fresh()).archives).toHaveLength(0);
  const rows = await DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);
  expect(rows).toHaveLength(2);
  expect(rows.every(row => !row.metadata?.theaterArchived)).toBe(true);
 });

 it('describes re-archive API notice for both summary and vector auto-archive modes in unpack confirmation', () => {
  const summaryMsg = buildUnpackStoryArchiveConfirmMessage({ ...entry, archiveMode: 'auto', archiveStrategy: 'summary', archiveAfter: 30 }, entry.archives[0]);
  const vectorMsg = buildUnpackStoryArchiveConfirmMessage({ ...entry, archiveMode: 'auto', archiveStrategy: 'vector', archiveAfter: 30 }, entry.archives[0]);
  expect(summaryMsg).toContain('下一次推进会重新总结');
  expect(vectorMsg).toContain('自动向量归档');
  expect(summaryMsg).toContain('换一种写法');
 });
});


// Regression coverage for the selectively ported PR #3 atomic helpers.
describe('atomic branch-world field patch', () => {
it('merges concurrent branch-world field patches against the latest record', async () => {
  const world = {
   version: 1 as const, kind: 'compass' as const, worldName: '白塔', worldNameAuthor: 'user' as const,
   creator: 'user' as const, settingAuthor: 'user' as const, setting: '', eraAuthor: 'user' as const,
   era: '', sceneAuthor: 'user' as const, scene: '', rulesAuthor: 'user' as const, rules: '',
   participants: [], allowMidCourseChanges: true,
   allowedChanges: { cognition: false, hypnosis: false, appearance: false, personality: false, gender: false, compulsions: false, worldRules: false },
   worldEditor: 'user' as const, endControl: 'user' as const, exitCarryover: 'none' as const,
   entryRequest: '', entryRequestSent: true, status: 'active' as const,
   categoryId: 'old-category', tagIds: ['old-tag'], createdAt: 10,
  };
  const branchEntry: StoryTheaterEntry = {
   ...entry,
   branch: { rootId: 'root', parentId: 'root', name: '白塔分支', forkFloor: 0, world },
  };
  await DB.saveStoryTheater(branchEntry);

  await Promise.all([
   patchStoryTheaterBranchWorld(entry.id, { categoryId: 'new-category' }),
   patchStoryTheaterBranchWorld(entry.id, { tagIds: ['new-tag'] }),
  ]);

  const saved = await fresh();
  expect(saved.branch?.world).toMatchObject({
   worldName: '白塔',
   categoryId: 'new-category',
   tagIds: ['new-tag'],
  });
  expect(saved.archives).toEqual(branchEntry.archives);
 });
});

describe('story person graph atomic persistence', () => {
    it('rejects stale tabs instead of replacing a graph written by another tab', async () => {
        const initialGraph = createEmptyStoryPersonGraph(entry.id, 20);
        const firstSave = await saveStoryPersonGraphAtomic(entry.id, initialGraph, null);
        expect(firstSave.personGraph?.updatedAt).toBe(20);

        const latestGraph = {
            ...initialGraph,
            updatedAt: 30,
            people: [{
                id: 'person-from-tab-a',
                scope: { storyId: entry.id, branchId: entry.id },
                name: 'Tab A',
                aliases: [],
                state: 'active' as const,
                firstSeenRefs: [],
                sourceRefs: [],
                reviewStatus: 'user_confirmed' as const,
                createdAt: 30,
                updatedAt: 30,
            }],
        };
        const secondSave = await saveStoryPersonGraphAtomic(entry.id, latestGraph, 20);
        expect(secondSave.personGraph?.people.map(item => item.id)).toEqual(['person-from-tab-a']);

        const staleGraph = {
            ...initialGraph,
            updatedAt: 40,
            people: [{
                id: 'person-from-tab-b',
                scope: { storyId: entry.id, branchId: entry.id },
                name: 'Tab B',
                aliases: [],
                state: 'active' as const,
                firstSeenRefs: [],
                sourceRefs: [],
                reviewStatus: 'user_confirmed' as const,
                createdAt: 40,
                updatedAt: 40,
            }],
        };
        await expect(saveStoryPersonGraphAtomic(entry.id, staleGraph, 20))
            .rejects.toThrow('人物关系网已在其他页面更新');
        const persisted = await fresh();
        expect(persisted.personGraph?.people.map(item => item.id)).toEqual(['person-from-tab-a']);
        expect(persisted.archives).toEqual(entry.archives);
    });
});

describe('root world trigger config field patch', () => {
    it('preserves a newer Canon archive when a stale world-index editor saves trigger settings', async () => {
        const latestCanon = {
            schema: 'sullyos.story-canon' as const,
            version: 1 as const,
            storyId: entry.id,
            records: [],
            updatedAt: 777,
        };
        await DB.saveStoryTheater({ ...entry, storyCanon: latestCanon });
        const base = { enabled: true, keywords: [], allowNestedWorlds: true };
        const next = { ...base, enabled: false };

        const saved = await patchStoryTheaterRootTriggerConfig(entry.id, base, next);

        expect(saved.branchWorldTriggerConfig?.enabled).toBe(false);
        expect(saved.storyCanon).toEqual(latestCanon);
    });

    it('rejects a conflicting edit to the same trigger-config field', async () => {
        const base = {
            enabled: true,
            keywords: [{ id: 'base', phrase: 'base', kind: 'compass' as const }],
            allowNestedWorlds: false,
        };
        const concurrentlySaved = {
            ...entry,
            branchWorldTriggerConfig: {
                ...base,
                keywords: [{ id: 'other-tab', phrase: 'other tab', kind: 'compass' as const }],
            },
        };
        await DB.saveStoryTheater(concurrentlySaved);

        await expect(patchStoryTheaterRootTriggerConfig(entry.id, base, {
            ...base,
            keywords: [{ id: 'this-tab', phrase: 'this tab', kind: 'compass' as const }],
        })).rejects.toThrow('主线世界分类或标签目录已在其他页面更新');
    });
});


describe('atomic branch-world return', () => {
    async function seedReturnBranch() {
        const branchId = `return-branch-${serial}`;
        const world = {
            version: 1, kind: 'compass', worldName: '白塔', worldNameAuthor: 'user',
            creator: 'user', settingAuthor: 'user', setting: '', eraAuthor: 'user',
            era: '', sceneAuthor: 'user', scene: '', rulesAuthor: 'user', rules: '',
            participants: [], allowMidCourseChanges: true,
            allowedChanges: { cognition: false, hypnosis: false, appearance: false, personality: false, gender: false, compulsions: false, worldRules: false },
            worldEditor: 'user', endControl: 'user', exitCarryover: 'review',
            entryRequest: '', entryRequestSent: true, status: 'active', createdAt: 10,
        } as any;
        const branch: StoryTheaterEntry = {
            ...entry,
            id: branchId,
            characterIds: ['char-return'],
            branch: { rootId: entry.id, parentId: entry.id, name: '白塔分支', forkFloor: 0, world },
        };
        await DB.saveStoryTheater(branch);
        return branch;
    }

    it('writes the returned branch and confirmed root note together', async () => {
        const branch = await seedReturnBranch();
        const item = {
            id: 'carry-1', sourceBranchId: branch.id, sourceRootId: branch.branch!.rootId,
            destinationBranchId: branch.branch!.rootId, holderPersonId: 'char-return',
            kind: 'experience' as const, summary: '曾在白塔见过雪。',
            sourceMessageIds: [11], sourceRevision: 'revision-1',
            timing: 'on_return' as const, decision: 'approved' as const,
            approvedAt: 900, idempotencyKey: 'branch-return:carry-1',
        };
        const result = await returnStoryTheaterBranchAtomic(branch.id, '她把信留在白塔。', [item]);
        expect(result.branch.branch?.world).toMatchObject({
            status: 'returned',
            returnSummary: '她把信留在白塔。',
        });
        expect(result.root.branchWorldCarryoverRecords).toEqual([expect.objectContaining({ id: 'carry-1', decision: 'applied', appliedAt: expect.any(Number), holderPersonId: 'char-return' })]);
        expect(result.root.branchWorldReturnNotes).toEqual([expect.objectContaining({
            sourceBranchId: branch.id,
            worldName: '白塔',
            summary: '她把信留在白塔。',
        })]);
        const stored = await DB.getStoryTheaters();
        expect(stored.find(item => item.id === branch.id)?.branch?.world?.status).toBe('returned');
        expect(stored.find(item => item.id === entry.id)?.branchWorldReturnNotes).toHaveLength(1);
    });

    it('persists approved carryover when no free-text return note is provided', async () => {
        const branch = await seedReturnBranch();
        const item = {
            id: 'carry-without-note',
            sourceBranchId: branch.id,
            sourceRootId: branch.branch!.rootId,
            destinationBranchId: branch.branch!.rootId,
            holderPersonId: 'char-return',
            kind: 'experience' as const,
            summary: '仅带回经明确批准的结构化经历。',
            sourceMessageIds: [12],
            sourceRevision: 'revision-without-note',
            timing: 'on_return' as const,
            decision: 'approved' as const,
            approvedAt: 901,
            idempotencyKey: 'branch-return:carry-without-note',
        };

        const result = await returnStoryTheaterBranchAtomic(branch.id, '', [item]);
        expect(result.branch.branch?.world?.status).toBe('returned');
        expect(result.root.branchWorldCarryoverRecords).toEqual([
            expect.objectContaining({
                id: 'carry-without-note',
                decision: 'applied',
                holderPersonId: 'char-return',
                sourceMessageIds: [12],
            }),
        ]);
        expect(result.root.branchWorldReturnNotes).toBeUndefined();

        const stored = await DB.getStoryTheaters();
        const storedRoot = stored.find(item => item.id === entry.id)!;
        expect(storedRoot.branchWorldCarryoverRecords).toHaveLength(1);
        expect(storedRoot.branchWorldReturnNotes).toBeUndefined();
    });

    it('does not partially return a branch when the root write fails', async () => {
        const branch = await seedReturnBranch();
        const originalPut = IDBObjectStore.prototype.put;
        const failRootWrite = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: any[]) {
            const value = args[0] as { id?: string };
            if (this.name === 'story_theaters' && value?.id === entry.id) throw new Error('simulated root write failure');
            return originalPut.apply(this, args as [any, IDBValidKey?]);
        });
        try {
            await expect(returnStoryTheaterBranchAtomic(branch.id, '不应留下半次返回')).rejects.toThrow('simulated root write failure');
        } finally {
            failRootWrite.mockRestore();
        }
        const stored = await DB.getStoryTheaters();
        expect(stored.find(item => item.id === branch.id)?.branch?.world?.status).toBe('active');
        expect(stored.find(item => item.id === entry.id)?.branchWorldReturnNotes).toBeUndefined();
    });

    it('rejects duplicate return attempts without adding a second root note', async () => {
        const branch = await seedReturnBranch();
        await returnStoryTheaterBranchAtomic(branch.id, '只记录一次。');
        await expect(returnStoryTheaterBranchAtomic(branch.id, '重复记录。')).rejects.toThrow('已结束或不可返回');
        const root = (await DB.getStoryTheaters()).find(item => item.id === entry.id)!;
        expect(root.branchWorldReturnNotes).toHaveLength(1);
    });
});
