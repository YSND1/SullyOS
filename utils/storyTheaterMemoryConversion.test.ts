import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {CharacterProfile,StoryTheaterEntry} from '../types';
import type {MemoryNode} from './memoryPalace/types';
import {DB} from './db';
import {MemoryNodeDB,MemoryVectorDB} from './memoryPalace/db';
import {extractMemoriesFromBuffer} from './memoryPalace/extraction';
import {getEmbeddings} from './memoryPalace/embedding';
import {buildStoryArchiveEpistemicRecord,convertStoryArchiveToMemory,storyArchiveExtractionMessages,storyMemoryDate} from './storyTheaterMemoryConversion';
import {storySummaryBoxes,storyArchiveRecipientIds} from './storySummaryBoxes';
import {getLocalDateKey} from './localDate';
import {storyTheaterThreadId} from './storyTheater';
import {mergePalaceFragmentsIntoMemories} from './memoryPalace/pipeline';
vi.mock('./memoryPalace/extraction',()=>({extractMemoriesFromBuffer:vi.fn()}));
vi.mock('./memoryPalace/embedding',async original=>({...await original<any>(),getEmbeddings:vi.fn()}));
let serial=0,entry:StoryTheaterEntry,char:CharacterProfile;
const llm={baseUrl:'https://llm.invalid/v1',apiKey:'test',model:'test'},embedding={...llm,dimensions:2};
const node=():MemoryNode=>({id:`converted-${serial}`,charId:char.id,content:'我和小雨在车站等待，最后一起走回家。',room:'bedroom',importance:7,tags:['车站'],mood:'tender',embedded:false,createdAt:0,lastAccessedAt:0,accessCount:0,eventBoxId:null});
const call=()=>convertStoryArchiveToMemory({entryId:entry.id,archiveId:'box',charId:char.id,date:'2025-02-03',identityName:'小雨',userName:'用户',llm,embedding});
beforeEach(async()=>{
 serial++;vi.clearAllMocks();
 char={id:`convert-char-${serial}`,name:'阿泽',memoryPalaceEnabled:true,autoArchiveEnabled:false,hideBeforeMessageId:88,memories:[{id:'old',date:'2025-02-03',summary:'旧记忆',mood:'archive'}]} as CharacterProfile;
 entry={id:`convert-story-${serial}`,title:'雨夜车站',mask:{type:'custom',id:'rain'},characterIds:[char.id],writesToCharacterMemory:false,carryCharacterMemory:false,characterMemoryDates:{},characterContextLimits:{},archiveAfter:40,archiveStrategy:'summary',archives:[{id:'box',strategy:'summary',fromMessageId:1,toMessageId:8,messageCount:8,summary:'小雨和阿泽在车站等待，最后一起走回家。',createdAt:12}],selectedWorldbookIds:[],premise:'',createdAt:10,updatedAt:12};
 await DB.saveCharacter(char);await DB.saveStoryTheater(entry);localStorage.setItem(`mp_lastMsgId_${char.id}`,'77');
 vi.mocked(extractMemoriesFromBuffer).mockImplementation(async()=>({memories:[node()],crossTimeLinks:[],eventBoxHints:[],unpinIds:[],corrections:[]}));
 vi.mocked(getEmbeddings).mockResolvedValue([new Float32Array([1,0])]);
});
describe('story box → character memory',()=>{
 it('creates a private inferred Epistemic record only when every source was visible to the target',()=>{
  const identityEntry={...entry,memoryIdentity:{
   storyId:'story-main',storyLabel:'主线',generationId:'life-1',generationLabel:'第一世',confirmedBy:'user',updatedAt:1,
  }};
  const publicSource={
   id:10,charId:storyTheaterThreadId(entry.id),role:'assistant',type:'text',content:'公开事件。',timestamp:100,
   metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:2,theaterOriginMessageId:10,theaterOriginFloor:1,
    theaterOriginBranchId:entry.id,theaterOriginConfidence:'stable',theaterKnowledgeAudience:'public_story',
    theaterKnowledgeAcquisition:'participant'},
  } as any;
  const recipientSource={
   id:11,charId:storyTheaterThreadId(entry.id),role:'user',type:'text',content:'告知阿泽。',timestamp:200,
   metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1,theaterOriginMessageId:11,theaterOriginFloor:2,
    theaterOriginBranchId:entry.id,theaterOriginConfidence:'stable',theaterKnowledgeAudience:'recipients',
    theaterKnowledgeRecipientCharacterIds:[char.id],theaterKnowledgeAcquisition:'reported',theaterKnowledgeTellerCharacterId:'teller-1',
    theaterKnowledgeTellerPersonId:'person-azhe'},
  } as any;
  const record=buildStoryArchiveEpistemicRecord(identityEntry,char.id,'person-azhe',[publicSource,recipientSource],(profileId)=>profileId===char.id?'person-azhe':profileId==='teller-1'?'person-teller':'',[],500);
  expect(record).toMatchObject({
   holderPersonId:'person-azhe',
   scope:{storyId:'story-main',generationId:'life-1',branchId:entry.id},
   kind:'narrative_memory',acquisition:'inferred',audience:'holder_only',
   recipientPersonIds:[],reviewStatus:'ai_inferred',status:'active',
  });
  expect(record?.sources).toHaveLength(2);
  expect(record?.sources?.[0]).toMatchObject({authorization:{holderPersonId:'person-azhe',audience:'public_story',recipientPersonIds:[],acquisition:'participant'},sourceBranchId:entry.id,sourceFloor:1,sourceFloorBasis:'branch_ordinal_v1',createdBy:'assistant',generationRevisionId:`story-theater:${entry.id}:10:r2`});
  expect(record?.sources?.[1]).toMatchObject({authorization:{holderPersonId:'person-azhe',audience:'recipients',recipientPersonIds:['person-azhe'],acquisition:'reported',tellerPersonId:'person-teller',snapshot:{revision:1,capturedAt:200,sourceRevisionId:`story-theater:${entry.id}:11:r1`}},sourceBranchId:entry.id,sourceFloor:2,sourceFloorBasis:'branch_ordinal_v1',createdBy:'user'});
  expect(buildStoryArchiveEpistemicRecord(identityEntry,char.id,'person-azhe',[
   {...recipientSource,metadata:{...recipientSource.metadata,theaterKnowledgeRecipientCharacterIds:['another-character']}},
  ],(profileId)=>profileId===char.id?'person-azhe':profileId==='teller-1'?'person-teller':'',[],500)).toBeUndefined();
  expect(buildStoryArchiveEpistemicRecord(identityEntry,char.id,'person-azhe',[
   {...publicSource,metadata:{...publicSource.metadata,theaterOriginConfidence:'legacy_fallback'}},
  ],(profileId)=>profileId===char.id?'person-azhe':profileId==='teller-1'?'person-teller':'',[],500)).toBeUndefined();
  expect(buildStoryArchiveEpistemicRecord(identityEntry,char.id,'person-azhe',[recipientSource],()=> 'source-person',[],500)).toBeUndefined();
  expect(buildStoryArchiveEpistemicRecord(identityEntry,char.id,'person-azhe',[recipientSource],()=> 'source-person',[
   {fromPersonId:'person-azhe',toPersonId:'source-person',type:'reincarnation_of',reviewStatus:'user_confirmed'},
  ],500)).toBeDefined();
 });

 it('转化只取选中的校对事件，回执不占用同批另一盒',async()=>{
  char.memoryPalaceEnabled=false;
  await DB.saveCharacter(char);
  entry.archives[0].reviewItems=[{id:'a',content:'交还信物。',storyDate:'登基前夕'},{id:'b',content:'前往海岛。',storyDate:'四年后'}];
  await DB.saveStoryTheater(entry);
  const convertBox=(archiveId:string)=>convertStoryArchiveToMemory({entryId:entry.id,archiveId,charId:char.id,date:'2025-02-03',identityName:'小雨',userName:'用户',llm,embedding});
  const [first,second]=storySummaryBoxes(entry.archives);
  await expect(convertBox('box')).rejects.toThrow('找不到');
  const result=await convertBox(first.id);
  const text=vi.mocked(extractMemoriesFromBuffer).mock.calls[0][0].map(row=>row.content).join('');
  expect(text).toContain('【登基前夕】交还信物。');
  expect(text).not.toContain('海岛');
  const projected=storySummaryBoxes(result.entry.archives);
  expect(projected[0].memoryConversions?.[char.id]).toBeDefined();
  expect(projected[1].memoryConversions).toBeUndefined();
  expect(storyArchiveRecipientIds(result.entry.archives[0])).toEqual([char.id]);
  expect((await convertBox(first.id)).alreadyConverted).toBe(true);
  expect((await convertBox(second.id)).alreadyConverted).toBe(false);
  expect(extractMemoriesFromBuffer).toHaveBeenCalledTimes(2);
 });
 it('does not reuse converted memories across distinct reviewed events sharing the same source floors',async()=>{
  const thread=storyTheaterThreadId(entry.id);
  const floor=await DB.saveMessage({
   charId:thread,role:'assistant',type:'text',content:'同一批原文楼层',timestamp:1_710_000_000_000,
   metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1},
  });
  entry={...entry,archives:[{
   ...entry.archives[0],
   fromMessageId:floor,toMessageId:floor,messageCount:1,
   reviewItems:[
    {id:'review-a',content:'事件甲：在车站相遇。'},
    {id:'review-b',content:'事件乙：在海岛分别。'},
   ],
  }]};
  await DB.saveStoryTheater(entry);
  const [first,second]=storySummaryBoxes(entry.archives);
  vi.mocked(extractMemoriesFromBuffer)
   .mockImplementationOnce(async()=>({memories:[{...node(),id:`converted-${serial}-review-a`,content:'我和小雨在车站相遇。'}],crossTimeLinks:[],eventBoxHints:[],unpinIds:[],corrections:[]}))
   .mockImplementationOnce(async()=>({memories:[{...node(),id:`converted-${serial}-review-b`,content:'我和小雨在海岛分别。'}],crossTimeLinks:[],eventBoxHints:[],unpinIds:[],corrections:[]}));
  vi.mocked(getEmbeddings).mockReset()
   .mockResolvedValueOnce([new Float32Array([1,0])])
   .mockResolvedValueOnce([new Float32Array([0,1])]);
  const convertBox=(archiveId:string)=>convertStoryArchiveToMemory({
   entryId:entry.id,archiveId,charId:char.id,date:'2025-02-03',identityName:'小雨',userName:'用户',llm,embedding,
  });
  const a=await convertBox(first.id);
  const b=await convertBox(second.id);
  expect(a.alreadyConverted).toBe(false);
  expect(b.alreadyConverted).toBe(false);
  expect(extractMemoriesFromBuffer).toHaveBeenCalledTimes(2);
  const saved=await MemoryNodeDB.getByCharId(char.id);
  expect(saved.filter(item=>!item.supersededAt)).toHaveLength(2);
  const batchIds=saved.filter(item=>!item.supersededAt).map(item=>item.sourceRefs?.[0]?.sourceBatchId);
  expect(new Set(batchIds).size).toBe(2);
 });

 it('requires an explicit valid date and passes every character of a long summary to extraction',async()=>{
  for(const date of ['','2025-02-30','nonsense'])expect(()=>storyMemoryDate(date)).toThrow();
  const summary='开头'+ '甲😀'.repeat(1500)+'最后的承诺';
  const messages=storyArchiveExtractionMessages({...entry.archives[0],summary},char.id,'2025-02-03');
  expect(messages.map(m=>m.content.replace(/^.*?\n/, '')).join('')).toBe(summary);
  expect(messages.every(m=>m.content.length<600)).toBe(true);
  await expect(convertStoryArchiveToMemory({entryId:entry.id,archiveId:'box',charId:char.id,date:'',userName:'U',identityName:'U',llm,embedding})).rejects.toThrow('日期');
  expect(extractMemoriesFromBuffer).not.toHaveBeenCalled();
 });
 it('atomically writes palace nodes, vectors, linked neural memories and receipt without moving chat watermarks',async()=>{
  const result=await call();
  const saved=await MemoryNodeDB.getById(node().id),actor=await DB.getCharacter(char.id);
  expect(saved).toMatchObject({embedded:true,charId:char.id,origin:'system'});
  expect(saved!.content).toContain('剧情《雨夜车站》的经历');expect(getLocalDateKey(new Date(saved!.createdAt))).toBe('2025-02-03');
  expect(await MemoryVectorDB.getByMemoryId(node().id)).toBeDefined();
  expect(actor!.memories).toHaveLength(2);expect(actor!.memories[1]).toMatchObject({palaceMemoryId:node().id,date:'2025-02-03',summary:saved!.content});
  expect(actor!.hideBeforeMessageId).toBe(88);expect(localStorage.getItem(`mp_lastMsgId_${char.id}`)).toBe('77');
  expect(result.entry.archives[0].memoryConversions?.[char.id]).toMatchObject({date:'2025-02-03',destination:'palace',memoryIds:[node().id]});
  expect(result.entry.writesToCharacterMemory).toBe(false);expect(result.entry.archives[0].summary).toBe(entry.archives[0].summary);
  expect((await call()).alreadyConverted).toBe(true);expect(extractMemoriesFromBuffer).toHaveBeenCalledTimes(1);
 });
 it('keeps user-confirmed story generations on converted memories and provenance',async()=>{
  const thread=storyTheaterThreadId(entry.id);
  const recordedAt=1_710_000_000_000;
  const floor=await DB.saveMessage({charId:thread,role:'assistant',type:'text',content:'第二世的剧情楼层。',timestamp:recordedAt,metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1,theaterStoryDate:'兰历三十二年'}});

  entry={...entry,memoryIdentity:{
   storyId:'suyu-mainline',
   storyLabel:'苏予主线',
   generationId:'second-life',
   generationLabel:'第二世',
   confirmedBy:'user',
   updatedAt:123,
  },archives:[{...entry.archives[0],fromMessageId:floor,toMessageId:floor,messageCount:1}]};
  await DB.saveStoryTheater(entry);

  await call();
  const saved=await MemoryNodeDB.getById(node().id);
  expect(saved?.storyScope).toEqual({
   storyId:'suyu-mainline',
   storyLabel:'苏予主线',
   generationId:'second-life',
   branchId:entry.id,
   generationLabel:'第二世',
   confidence:'user_confirmed',
  });
  expect(saved?.sourceRefs?.[0]).toMatchObject({generationId:'second-life',storyId:'suyu-mainline'});
 });

 it('attaches source floor ids and both clocks when converting an archive',async()=>{
  const thread=storyTheaterThreadId(entry.id);
  const recordedAt=1_710_000_000_000;
  const first=await DB.saveMessage({charId:thread,role:'user',type:'text',content:'她在上元节收下玉佩。',timestamp:recordedAt,metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1,theaterStoryDate:'上元节'}});
  const second=await DB.saveMessage({charId:thread,role:'assistant',type:'text',content:'他答应会一直记得。',timestamp:recordedAt+60_000,metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1}});
  entry={...entry,archives:[{...entry.archives[0],fromMessageId:first,toMessageId:second,messageCount:2}]};
  await DB.saveStoryTheater(entry);

  await call();
  const saved=await MemoryNodeDB.getById(node().id);
  expect(saved?.sourceRefs).toHaveLength(2);
  expect(saved?.sourceRefs?.[0]).toMatchObject({
   kind:'story_theater',storyId:entry.id,branchId:entry.id,messageId:first,originMessageId:first,
   originConfidence:'stable',recordedAt,storyTime:{label:'上元节',confidence:'explicit'},
  });
  expect(saved?.sourceRefs?.[1]).toMatchObject({
   messageId:second,recordedAt:recordedAt+60_000,
   storyTime:{label:'上元节',confidence:'inherited'},
  });
  expect(saved?.sourceDependencyKeys).toHaveLength(4);
  expect(await MemoryNodeDB.getBySourceRef({kind:'story_theater',storyId:entry.id,branchId:entry.id,messageId:first}))
   .toHaveLength(1);
 });

 it('writes neural-only memories with source provenance and does not merge or duplicate them on runtime sync',async()=>{
  char.memoryPalaceEnabled=false;await DB.saveCharacter(char);
  const floor=await DB.saveMessage({
   charId:storyTheaterThreadId(entry.id),role:'assistant',type:'text',content:'神经链接关闭时的来源楼层',
   timestamp:1_710_000_000_000,metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1},
  });
  entry={...entry,archives:[{...entry.archives[0],fromMessageId:floor,toMessageId:floor,messageCount:1}]};
  await DB.saveStoryTheater(entry);
  await call();const saved=await DB.getCharacter(char.id);
  expect(getEmbeddings).not.toHaveBeenCalled();expect(await MemoryNodeDB.getById(node().id)).toBeUndefined();
  expect(saved!.memories[1]).toMatchObject({
   mood:'story',date:'2025-02-03',storySourceGroupId:node().id,
   storySourceRefs:[{storyId:entry.id,branchId:entry.id,messageId:floor,sourceRevision:1}],
  });
  expect(saved!.memories[1].palaceMemoryId).toBeUndefined();
  expect(mergePalaceFragmentsIntoMemories(saved!.memories,[saved!.memories[1]])).toEqual(saved!.memories);
 });
 it('keeps inputs retryable on empty extraction or embedding failure',async()=>{
  vi.mocked(extractMemoriesFromBuffer).mockResolvedValueOnce({memories:[],crossTimeLinks:[],eventBoxHints:[],unpinIds:[],corrections:[]});
  await expect(call()).rejects.toThrow('没有提取');
  vi.mocked(getEmbeddings).mockRejectedValueOnce(new Error('embedding failed'));
  await expect(call()).rejects.toThrow('embedding failed');
  expect(await MemoryNodeDB.getById(node().id)).toBeUndefined();
  expect((await DB.getStoryTheaters()).find(e=>e.id===entry.id)!.archives[0].memoryConversions).toBeUndefined();
  await expect(call()).resolves.toMatchObject({alreadyConverted:false});
 });
 it('rejects stale sources while retaining concurrent changes to the character and other boxes',async()=>{
  vi.mocked(getEmbeddings).mockImplementationOnce(async()=>{
   await DB.saveStoryTheater({...entry,archives:[{...entry.archives[0],summary:'已改写'}]});return [new Float32Array([1,0])];
  });
  await expect(call()).rejects.toThrow('来源');expect(await MemoryNodeDB.getById(node().id)).toBeUndefined();
  await DB.saveStoryTheater(entry);
  vi.mocked(getEmbeddings).mockImplementationOnce(async()=>{
   await DB.saveCharacter({...char,name:'新的名字'});
   await DB.saveStoryTheater({...entry,archives:[...entry.archives,{...entry.archives[0],id:'new-box'}]});return [new Float32Array([1,0])];
  });
  const result=await call();expect(result.entry.archives).toHaveLength(2);expect((await DB.getCharacter(char.id))!.name).toBe('新的名字');
 });
 it('rejects an archive conversion if a source floor revision changes while embedding is in flight',async()=>{
  const thread=storyTheaterThreadId(entry.id);
  const floor=await DB.saveMessage({
   charId:thread,role:'assistant',type:'text',content:'原始楼层',timestamp:1_710_000_000_000,
   metadata:{source:'story_theater',theaterId:entry.id,theaterRevision:1},
  });
  entry={...entry,archives:[{...entry.archives[0],fromMessageId:floor,toMessageId:floor,messageCount:1}]};
  await DB.saveStoryTheater(entry);
  vi.mocked(getEmbeddings).mockImplementationOnce(async()=>{
   await DB.updateMessageMetadata(floor,previous=>({...previous,theaterRevision:2}));
   return [new Float32Array([1,0])];
  });
  await expect(call()).rejects.toThrow('剧情来源楼层已修改');
  expect(await MemoryNodeDB.getById(node().id)).toBeUndefined();
  expect(await MemoryVectorDB.getByMemoryId(node().id)).toBeUndefined();
  expect((await DB.getCharacter(char.id))!.memories).toHaveLength(1);
  expect((await DB.getStoryTheaters()).find(item=>item.id===entry.id)!.archives[0].memoryConversions).toBeUndefined();
 });
 it('rolls back the whole local write if saving the vector fails',async()=>{
  const original=IDBObjectStore.prototype.put;
  const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){if(this.name==='memory_vectors')throw new Error('disk full');return original.apply(this,args);});
  try{await expect(call()).rejects.toThrow('disk full');}finally{spy.mockRestore();}
  expect(await MemoryNodeDB.getById(node().id)).toBeUndefined();expect((await DB.getCharacter(char.id))!.memories).toHaveLength(1);
  expect((await DB.getStoryTheaters()).find(e=>e.id===entry.id)!.archives[0].memoryConversions).toBeUndefined();
 });
 it('records an all-duplicate batch without linking to nonexistent nodes',async()=>{
  const old={...node(),id:`existing-${serial}`,embedded:true};await MemoryNodeDB.saveVectorizedMany([{node:old,vector:{memoryId:old.id,charId:char.id,vector:[1,0],dimensions:2,model:'test'}}]);
  const result=await call();expect(result.receipt).toMatchObject({memoryIds:[],skipped:1});expect((await DB.getCharacter(char.id))!.memories).toHaveLength(1);
 });
});
