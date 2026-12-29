import type {CharacterProfile,Message,StoryTheaterArchive,StoryTheaterEntry} from '../types';
import {DB,openDB} from './db';
import {parseLocalDateKey} from './localDate';
import {storyTheaterThreadId} from './storyTheater';
import {buildStoryEpistemicRecallContextForCharacter} from './storyPersonGraph';
import {canShareStoryEpistemicAcrossGenerations,createStoryEpistemicAuthorizationSnapshot,type StoryEpistemicRecord,type StoryEpistemicSource,type StoryEpistemicIdentityLink} from './storyEpistemic';
import {storyArchiveFloorTimes} from './storyChronology';
import {buildStoryMemorySourceRefs} from './memoryPalace/storyProvenance';
import {withMemorySourceDependencyKeys} from './memoryPalace/sourceDependency';
import {storySummaryBoxes} from './storySummaryBoxes';
import {extractMemoriesFromBuffer} from './memoryPalace/extraction';
import {buildAutoArchiveFragments,mergePalaceFragmentsIntoMemories,type LightLLMConfig} from './memoryPalace/pipeline';
import {vectorizeAndStore} from './memoryPalace/vectorStore';
import {ensureFloat32, MemoryNodeDB} from './memoryPalace/db';
import {bm25Index} from './memoryPalace/bm25Index';
import {notifyMemoryNodesChanged} from './memoryPalace/nodeChanges';
import {MEMORY_AUTO_ARCHIVE_SYNC_EVENT} from './memoryPalace/autoArchive';
import type {EmbeddingConfig,MemoryNode,MemorySourceRef,MemoryVector,RemoteVectorConfig} from './memoryPalace/types';

type Receipt=NonNullable<StoryTheaterArchive['memoryConversions']>[string];
type Entry={node:MemoryNode;vector:MemoryVector};
const running=new Set<string>();

/** A third-person archive summary is a private, AI-inferred memory for one holder only. */
export function buildStoryArchiveEpistemicRecord(
 entry:StoryTheaterEntry,charId:string,holderPersonId:string,sourceMessages:Message[],
 resolveSourcePersonId:(profileId:string,sourceBranchId:string)=>string,
 identityLinks:StoryEpistemicIdentityLink[],now=Date.now(),
):StoryEpistemicRecord|undefined{
 if(!entry.memoryIdentity||!holderPersonId||!sourceMessages.length||!entry.characterIds.includes(charId))return undefined;
 const sources:StoryEpistemicSource[]=[];
 for(const message of sourceMessages){
  const metadata=message.metadata||{};
  const audience=metadata.theaterKnowledgeAudience;
  const acquisition=metadata.theaterKnowledgeAcquisition;
  const recipients: string[] = Array.isArray(metadata.theaterKnowledgeRecipientCharacterIds)
   ?metadata.theaterKnowledgeRecipientCharacterIds.filter((id:unknown):id is string=>typeof id==='string'):[];
  const teller=typeof metadata.theaterKnowledgeTellerCharacterId==='string'
   ?metadata.theaterKnowledgeTellerCharacterId:'';
  const sourceBranchId=typeof metadata.theaterOriginBranchId==='string'?metadata.theaterOriginBranchId:'';
  const originMessageId=Number(metadata.theaterOriginMessageId);
  const sourceFloor=Number(metadata.theaterOriginFloor);
  const revision=Number(metadata.theaterRevision);
  const createdBy=message.role==='assistant'?'assistant':message.role==='user'?'user':undefined;
  const sourceRecipientPersonIds: string[] = recipients
   .map(profileId=>resolveSourcePersonId(profileId,sourceBranchId))
   .filter((personId):personId is string=>!!personId);
  const sourceHolderCharacterId=typeof metadata.theaterKnowledgeHolderCharacterId==='string'?metadata.theaterKnowledgeHolderCharacterId:'';
  const sourceHolderPersonId=sourceHolderCharacterId?resolveSourcePersonId(sourceHolderCharacterId,sourceBranchId):'';
  const audienceAllowsHolder=audience==='public_story'
   ||(audience==='recipients'&&sourceRecipientPersonIds.some(id=>id===holderPersonId||canShareStoryEpistemicAcrossGenerations(holderPersonId,id,identityLinks)))
   ||(audience==='holder_only'&&!!sourceHolderPersonId&&(sourceHolderPersonId===holderPersonId||canShareStoryEpistemicAcrossGenerations(holderPersonId,sourceHolderPersonId,identityLinks)));
  if(metadata.source!=='story_theater'||metadata.theaterId!==entry.id
   ||!audienceAllowsHolder
   ||!['participant','seen','heard','overheard','reported','inferred'].includes(String(acquisition))
   ||(acquisition==='reported'&&!teller)
   ||metadata.theaterOriginConfidence!=='stable'
   ||!sourceBranchId||!Number.isSafeInteger(originMessageId)||originMessageId<=0
   ||!Number.isSafeInteger(sourceFloor)||sourceFloor<=0
   ||!Number.isSafeInteger(revision)||revision<=0
   ||!Number.isSafeInteger(message.id)||message.id<=0
   ||!Number.isFinite(message.timestamp)||!createdBy)return undefined;
  const tellerPersonId=acquisition==='reported'?resolveSourcePersonId(teller,sourceBranchId):'';
  if(acquisition==='reported'&&!tellerPersonId)return undefined;
  const sourceId=`story-theater:${sourceBranchId}:${originMessageId}:r${revision}`;
  sources.push({
   kind:'story_message',sourceId,sourceBranchId,sourceFloor,sourceFloorBasis:'branch_ordinal_v1',
   authorization:{holderPersonId,audience:audience as StoryEpistemicRecord['audience'],recipientPersonIds:audience==='recipients'?[holderPersonId]:[],acquisition:acquisition as StoryEpistemicRecord['acquisition'],...(tellerPersonId?{tellerPersonId}:{}),snapshot:createStoryEpistemicAuthorizationSnapshot(sourceId,revision,message.timestamp)},
   createdBy,
   ...(createdBy==='assistant'?{generationRevisionId:sourceId}:{}),
  });
 }
 if(!sources.length)return undefined;
 return {
  id:`story-archive:${entry.id}:${charId}:${now}:${Math.random().toString(36).slice(2,8)}`,
  kind:'narrative_memory',
  holderPersonId,
  scope:{storyId:entry.memoryIdentity.storyId,generationId:entry.memoryIdentity.generationId,branchId:entry.id},
  acquisition:'inferred',
  audience:'holder_only',
  recipientPersonIds:[],
  source:sources[0],
  sources,
  reviewStatus:'ai_inferred',
  status:'active',
  createdAt:now,
  updatedAt:now,
 };
}


/** This is an explicit memory date, not a message timestamp or a story clock. */
export function storyMemoryDate(date:string):number {
 const parsed=parseLocalDateKey(date);
 if(!parsed)throw new Error('请填写有效的记忆日期');
 parsed.setHours(12,0,0,0);
 return parsed.getTime();
}

/** The normal extractor limits each message to 600 characters. Split without dropping the tail. */
export function storyArchiveExtractionMessages(archive:StoryTheaterArchive,charId:string,date:string):Message[]{
 const timestamp=storyMemoryDate(date),text=archive.summary?.trim();
 if(archive.strategy!=='summary'||!text)throw new Error('这个事件盒没有可转化的摘要');
 if(text.length>20000)throw new Error('单个事件盒超过 2 万字，请先导出后分段整理');
 const points=Array.from(text),messages:Message[]=[];
 for(let i=0;i<points.length;i+=240)messages.push({id:-(messages.length+1),charId,role:'system',type:'text',timestamp,content:`【剧情事件盒摘要，第 ${messages.length+1} 段】\n${points.slice(i,i+240).join('')}`} as Message);
 return messages;
}

const sourceKey=(entry:StoryTheaterEntry,archive:StoryTheaterArchive)=>JSON.stringify([
 entry.title,entry.mask,entry.writesToCharacterMemory,archive.id,archive.strategy,archive.summary,archive.fromMessageId,archive.toMessageId,
]);

/** Nodes, neural links and the per-box receipt either all commit or all roll back. */
export async function commitStoryMemoryConversion(
 snapshot:StoryTheaterEntry,archive:StoryTheaterArchive,char:CharacterProfile,date:string,
 nodes:MemoryNode[],entries:Entry[],skipped:number,reusedMemoryIds:string[]=[],
 sourceRefs:MemorySourceRef[]=nodes.flatMap(node=>node.sourceRefs||[]),
){
 const palace=!!char.memoryPalaceEnabled;
 const normalizedEntries=entries.map(({node,vector})=>({node:withMemorySourceDependencyKeys(node),vector}));
 const saved=reusedMemoryIds.length?[]:(palace?normalizedEntries.map(e=>e.node):nodes);
 const linked=buildAutoArchiveFragments(saved,0,true)?.fragments??[];
 const fragments=palace?linked:linked.map(({palaceMemoryId,...fragment})=>({...fragment,mood:'story'}));
 const receipt:Receipt={date,convertedAt:Date.now(),destination:palace?'palace':'neural',memoryIds:reusedMemoryIds.length?[...new Set(reusedMemoryIds)]:saved.map(n=>n.id),skipped};
 const db=await openDB();
 const updated=await new Promise<StoryTheaterEntry>((resolve,reject)=>{
  const tx=db.transaction(['story_theaters','characters','memory_nodes','memory_vectors','messages'],'readwrite');
  let failure:unknown,entry:StoryTheaterEntry;
  tx.oncomplete=()=>resolve(entry);
  tx.onerror=()=>reject(failure??tx.error);
  tx.onabort=()=>reject(failure??tx.error??new Error('记忆转化未保存，请重试'));
  const storyRead=tx.objectStore('story_theaters').get(snapshot.id),charRead=tx.objectStore('characters').get(char.id);
  const sourceReads=sourceRefs.map(ref=>tx.objectStore('messages').get(ref.messageId));
  let pending=2+sourceReads.length;
  const finish=()=>{
   if(--pending)return;
   try{
    const fresh=storyRead.result as StoryTheaterEntry|undefined,character=charRead.result as CharacterProfile|undefined;
    const source=fresh && storySummaryBoxes(fresh.archives).find(box=>box.id===archive.id);
    const currentSourceRows=sourceReads.map(read=>read.result as Message|undefined);
    const expectedStoryId=snapshot.memoryIdentity?.storyId||snapshot.branch?.rootId||snapshot.id;
    const currentStoryId=fresh?.memoryIdentity?.storyId||fresh?.branch?.rootId||fresh?.id;
    const expectedGenerationId=snapshot.memoryIdentity?.generationId;
    const currentGenerationId=fresh?.memoryIdentity?.generationId;
    if(currentStoryId!==expectedStoryId || (expectedGenerationId && currentGenerationId!==expectedGenerationId)
     || sourceRefs.some((ref,index)=>{
      const row=currentSourceRows[index];
      return ref.storyId!==expectedStoryId || (ref.generationId && ref.generationId!==expectedGenerationId)
       || !Number.isSafeInteger(ref.sourceRevision) || !row || row.metadata?.source!=='story_theater'
       || row.metadata?.theaterId!==ref.branchId || row.metadata?.theaterRevision!==ref.sourceRevision;
     }))throw new Error('剧情来源楼层已修改、跨越世界线或缺少版本号，本次记忆转化已取消，请重新整理事件盒');
    if(!fresh||!source||!character||!fresh.characterIds.includes(char.id))throw new Error('剧情、事件盒或接收角色已变更，请重新打开后再试');
    if(source.memoryConversions?.[char.id])throw new Error('这个事件盒已经转化给该角色，无需重复操作');
    if(sourceKey(fresh,source)!==sourceKey(snapshot,archive)||!!character.memoryPalaceEnabled!==palace)throw new Error('来源或角色记忆设置已变更，本次未保存，请重试');
    for(const {node,vector} of normalizedEntries){
     if(node.charId!==char.id||vector.charId!==char.id||node.id!==vector.memoryId||node.supersededAt)throw new Error('记忆所属角色不匹配或来源已失效');
     const floats=ensureFloat32(vector.vector);
     tx.objectStore('memory_nodes').put(node);
     tx.objectStore('memory_vectors').put({...vector,vector:new Uint8Array(floats.buffer.slice(floats.byteOffset,floats.byteOffset+floats.byteLength))});
    }
    if(fragments.length)tx.objectStore('characters').put({...character,memories:mergePalaceFragmentsIntoMemories(character.memories??[],fragments)});
    const archives=fresh.archives.map(batch=>{
     if(batch.id!==source.batchId)return batch;
     if(!source.reviewItemId)return {...batch,memoryConversions:{...batch.memoryConversions,[char.id]:receipt}};
     return {...batch,reviewItems:batch.reviewItems!.map(item=>item.id===source.reviewItemId
      ?{...item,memoryConversions:{...item.memoryConversions,[char.id]:receipt}}:item)};
    });
    entry={...fresh,archives,updatedAt:receipt.convertedAt};
    tx.objectStore('story_theaters').put(entry);
   }catch(error){failure=error;tx.abort();}
  };
  storyRead.onsuccess=finish;charRead.onsuccess=finish;sourceReads.forEach(read=>read.onsuccess=finish);
 });
 if(palace){bm25Index.onNodesSaved(saved);notifyMemoryNodesChanged(char.id);}
 if(typeof window!=='undefined'&&fragments.length)window.dispatchEvent(new CustomEvent(MEMORY_AUTO_ARCHIVE_SYNC_EVENT,{detail:{charId:char.id,fragments}}));
 return {entry:updated,receipt};
}

export async function convertStoryArchiveToMemory(options:{
 entryId:string;archiveId:string;charId:string;date:string;userName:string;identityName:string;
 llm:LightLLMConfig;embedding?:EmbeddingConfig;remote?:RemoteVectorConfig;onProgress?:(text:string)=>void;
}){
 const {entryId,archiveId,charId,date,llm,embedding,remote}=options;
 storyMemoryDate(date);
 const key=JSON.stringify([entryId,archiveId,charId]);
 if(running.has(key))throw new Error('这个事件盒正在转化，请稍候');
 running.add(key);
 try{
  const [stories,char]=await Promise.all([DB.getStoryTheaters(),DB.getCharacter(charId)]);
  const entry=stories.find(e=>e.id===entryId),archive=entry && storySummaryBoxes(entry.archives).find(box=>box.id===archiveId);
  if(!entry||!archive||!char||!entry.characterIds.includes(charId))throw new Error('找不到剧情事件盒或接收角色');
  if(archive.memoryConversions?.[charId])return {entry,receipt:archive.memoryConversions[charId],alreadyConverted:true};
  const messages=storyArchiveExtractionMessages(archive,charId,date);
  if(!llm?.baseUrl||!llm.model)throw new Error('请先配置记忆副 API 或主 API');
  if(char.memoryPalaceEnabled&&(!embedding?.baseUrl||!embedding.model||!embedding.apiKey))throw new Error('该角色已启用记忆宫殿，请先完成向量 API 配置');
  options.onProgress?.('LLM 正在把事件盒整理为角色记忆…');
  const context=`目标角色：${char.name}。用户：${options.userName||'用户'}。用户在剧情中使用的身份：${options.identityName}。\n来源是剧情《${entry.title}》的第三人称事件盒，不是角色亲口说出的对话。只转换目标角色参与或明确知晓的事件；其他人物保持原名，不得把用户扮演的角色当成用户现实身份。保留重要因果和情绪，不补写摘要里没有的细节。\n这是剧情经历，记忆正文须保留剧情来源，不得记成现实发生的共同经历。用户指定记忆日期为 ${date}，不使用故事正文中的虚构日期覆盖它。`;
  const extracted=await extractMemoriesFromBuffer(messages,char.id,char.name,{...llm,deferPlateMaintenance:true},context,options.userName,[],[]);
  if(!extracted.memories.length||extracted.memories.some(node=>typeof node.content!=='string'||!node.content.trim()))throw new Error('没有提取出可用记忆，本事件盒未标记为已转化，可稍后重试');
  const timestamp=storyMemoryDate(date);
  // Keep a verifiable pointer to every source floor covered by this archive.
  // A legacy archive may no longer have its original floors; in that case the
  // empty list is intentional and the UI must show that provenance is unavailable.
  const history=await DB.getMessagesByCharId(storyTheaterThreadId(entry.id),true);
  const sourceMessages=history.filter(message =>
   message.id>=archive.fromMessageId && message.id<=archive.toMessageId &&
   !message.groupId && message.metadata?.source==='story_theater' &&
   (!message.metadata?.theaterId || message.metadata.theaterId===entry.id)
  ).sort((a,b)=>a.id-b.id);
  const resolvedStoryTimes=sourceMessages.length
   ?storyArchiveFloorTimes(entry,history,sourceMessages):new Map<number,string>();
  const sourceRefs=buildStoryMemorySourceRefs(entry,sourceMessages,resolvedStoryTimes);
  if(sourceMessages.length && (sourceMessages.length!==archive.messageCount
   || sourceRefs.length!==sourceMessages.length || sourceMessages[0].id!==archive.fromMessageId
   || sourceMessages[sourceMessages.length-1].id!==archive.toMessageId)){
   throw new Error('事件盒原始楼层不完整，无法安全核验来源，请先拆开事件盒或重新归档');
  }
  // Storyhold-style idempotency: if the exact verified source window was already
  // converted from an ancestor branch, reuse those same role-memory nodes and
  // only write a receipt on this branch's copied event box.
  const sourceBatchId=sourceRefs.find(source=>source.sourceBatchId)?.sourceBatchId;
  // A source-floor batch can be represented by multiple reviewed event boxes.
  // Include the selected archive identity so one event's converted memories can
  // never be reused as another event's summary merely because their floors overlap.
  const conversionBatchId=sourceBatchId
   ?JSON.stringify([sourceBatchId, archive.batchId || archive.id, archive.reviewItemId || archive.id])
   :undefined;
  const conversionSourceRefs=conversionBatchId
   ?sourceRefs.map(source=>({...source,sourceBatchId:conversionBatchId})):sourceRefs;
  if(char.memoryPalaceEnabled&&conversionBatchId){
   const existing=(await MemoryNodeDB.getByCharId(char.id)).filter(node=>!node.supersededAt);
   const reusableNodes=existing.filter(node=>node.sourceRefs?.some(source=>source.sourceBatchId===conversionBatchId)
    && node.sourceRefs.every(source=>Number.isSafeInteger(source.sourceRevision)));
   const reusedIds: string[] = Array.from(new Set<string>(reusableNodes.map(node=>node.id)));
   const reusedSourceRefs=reusableNodes.flatMap(node=>node.sourceRefs||[]);
   if(reusedIds.length){
    const reused=await commitStoryMemoryConversion(entry,archive,char,date,[],[],0,reusedIds,reusedSourceRefs);
    return {...reused,alreadyConverted:true,sharedSourceReused:true};
   }
  }
  const storyScope=entry.memoryIdentity?{
   storyId:entry.memoryIdentity.storyId,
   storyLabel:entry.memoryIdentity.storyLabel,
   generationId:entry.memoryIdentity.generationId,
   branchId:entry.id,
   generationLabel:entry.memoryIdentity.generationLabel,
   confidence:'user_confirmed' as const,
  }:undefined;
  const personRootId=entry.branch?.rootId||entry.id;
  const personRootEntry=stories.find(item=>item.id===personRootId)||entry;
  const personScope=entry.memoryIdentity?{
   storyId:entry.memoryIdentity.storyId,generationId:entry.memoryIdentity.generationId,branchId:entry.id,
  }:undefined;
  const holderContext=personScope
   ?buildStoryEpistemicRecallContextForCharacter(personRootEntry.personGraph,char.id,personScope,[],[],personScope.storyId,entry.branch?.personGraphSnapshot)
   :undefined;
  const holderPersonId=holderContext?.requester.personId||'';
  const resolveSourcePersonId=(profileId:string,sourceBranchId:string)=>{
   const sourceEntry=stories.find(item=>item.id===sourceBranchId);
   if(!sourceEntry?.memoryIdentity)return '';
   const sourceRootId=sourceEntry.branch?.rootId||sourceEntry.id;
   const sourceRootEntry=stories.find(item=>item.id===sourceRootId)||sourceEntry;
   const sourceScope={storyId:sourceEntry.memoryIdentity.storyId,generationId:sourceEntry.memoryIdentity.generationId,branchId:sourceEntry.id};
   return buildStoryEpistemicRecallContextForCharacter(sourceRootEntry.personGraph,profileId,sourceScope,[],[],sourceScope.storyId,sourceEntry.branch?.personGraphSnapshot).requester.personId||'';
  };
  const archiveEpistemicRecord=holderPersonId
   ?buildStoryArchiveEpistemicRecord(entry,char.id,holderPersonId,sourceMessages,resolveSourcePersonId,holderContext?.identityLinks||[],timestamp):undefined;
  const nodes=extracted.memories.map((node):MemoryNode=>({...node,charId:char.id,content:`【剧情《${entry.title}》的经历】${node.content}`,sourceRefs:conversionSourceRefs,...(storyScope?{storyScope}:{}),...(archiveEpistemicRecord?{epistemic:{...archiveEpistemicRecord,id:`${archiveEpistemicRecord.id}:${node.id}`}}:{}),createdAt:timestamp,lastAccessedAt:Date.now(),pinnedUntil:null,relativeTimeAnchor:undefined,origin:'system'}));
  let result:Awaited<ReturnType<typeof commitStoryMemoryConversion>>|undefined;
  if(char.memoryPalaceEnabled){
   options.onProgress?.('正在写入记忆宫殿并关联神经链接…');
   await vectorizeAndStore(nodes,embedding!,remote,{commit:async entries=>{result=await commitStoryMemoryConversion(entry,archive,char,date,nodes,entries,nodes.length-entries.length,[],conversionSourceRefs);}});
  }else{
   options.onProgress?.('正在写入神经链接记忆…');
   result=await commitStoryMemoryConversion(entry,archive,char,date,nodes,[],0,[],conversionSourceRefs);
  }
  return {...result!,alreadyConverted:false};
 }finally{running.delete(key);}
}
