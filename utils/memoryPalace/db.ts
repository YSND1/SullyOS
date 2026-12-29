/**
 * Memory Palace — IndexedDB CRUD 操作
 *
 * 封装 6 张表的增删改查，复用主 db.ts 的 openDB()。
 */

import { openDB } from '../db';
import { createSpaceStorage, listUserSpaces, rawSpaceStorage } from '../userSpaces';
import type {
    MemoryNode, MemoryVector, MemoryLink, MemoryBatch,
    TopicBox, Anticipation, MemoryRoom, BoxStatus, AnticipationStatus,
    EventBox, EventBoxRestoreAudit, RoomPlate, PlateRoom, DigestReport, RemoteVectorConfig, MemoryRelationAudit, MemoryMembershipAudit, MemoryStoryScope, MemorySourceRef, LinkType,
} from './types';
import { DIGEST_REPORT_KEEP, EVENT_BOX_SEAL_THRESHOLD, EVENT_BOX_LIVE_HARD_CAP } from './types';
import { bm25Index } from './bm25Index';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { compactMemoryLink } from './linkPrecision';
import { getMemoryNodeStoryScopes, intersectMemoryNodeStoryScopes, memorySourceDependencyLookupKeys, withMemorySourceDependencyKeys, type MemoryStorySourceScope } from './sourceDependency';
import type { VectorIndexEntry as VectorBackupIndexEntry } from '../backupFormat';
import { buildEventBoxSplitSnapshot, type EventBoxSplitSnapshot, type EventBoxSemanticSplitGroup } from './eventSplitAnalysis';

// ─── Store 名称常量 ────────────────────────────────────

const STORE_MEMORY_NODES   = 'memory_nodes';
const STORE_MEMORY_VECTORS = 'memory_vectors';
const STORE_MEMORY_LINKS   = 'memory_links';
const STORE_MEMORY_BATCHES = 'memory_batches';
const STORE_TOPIC_BOXES    = 'topic_boxes';
const STORE_ANTICIPATIONS  = 'anticipations';
const STORE_EVENT_BOXES    = 'event_boxes';
const STORE_ROOM_PLATES    = 'room_plates';
const STORE_DIGEST_REPORTS = 'digest_reports';

// ─── 通用辅助 ──────────────────────────────────────────

/** 通用 getAll by index */
async function getAllByIndex<T>(
    storeName: string, indexName: string, value: IDBValidKey
): Promise<T[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const index = store.index(indexName);
        const req = index.getAll(IDBKeyRange.only(value));
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

/** 通用 put */
async function put<T>(storeName: string, data: T): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(data);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

/** 通用 get by key */
async function getByKey<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

/** 通用 delete by key */
async function deleteByKey(storeName: string, key: IDBValidKey): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

/**
 * 把一个 IDB 请求包成 Promise。只能在同一事务里接着 await 别的请求：
 * 中间插进事务外的异步（网络、别的事务、动态 import），事务会因为没有待办请求而提前提交。
 */
export function txRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * 在一个读写事务里跑 body，整笔要么全部提交、要么全部回滚。
 * body 抛错会中止事务并把这个错误原样抛给调用方；事务完整提交后才 resolve。
 */
export async function runMemoryTransaction(
    storeNames: string[],
    body: (tx: IDBTransaction) => Promise<void>,
): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeNames, 'readwrite');
        let failure: unknown;
        let settled = false;
        tx.oncomplete = () => {
            if (failure) reject(failure);
            // body 还没跑完事务就提交了：它中途等了事务之外的东西（网络、定时器、另一个事务），之后的写入进不了这一笔
            else if (!settled) reject(new Error('记忆写入没有在同一笔里完成'));
            else resolve();
        };
        // 没等结果的写入失败时，还在等的读请求先收到中止错误；事务自己记的才是起因
        tx.onabort = () => reject(tx.error ?? failure ?? new Error('记忆写入未完成，已回滚'));
        let run: Promise<void>;
        try { run = body(tx); } catch (error) { run = Promise.reject(error); }
        run.then(() => { settled = true; }, error => {
            failure = error;
            try { tx.abort(); } catch { /* 事务已经因请求失败自行中止 */ }
        });
    });
}

/** 通用 getAll (全表) */
async function getAll<T>(storeName: string): Promise<T[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

// ─── MemoryNode CRUD ──────────────────────────────────

/** 读取远程向量配置（轻量，仅 localStorage 读取） */
function getRemoteVectorConfig(): { enabled: boolean; supabaseUrl: string; supabaseAnonKey: string; initialized: boolean } | null {
    try {
        const raw = localStorage.getItem('os_remote_vector_config');
        if (!raw) return null;
        const c = JSON.parse(raw);
        return (c.enabled && c.initialized) ? c : null;
    } catch { return null; }
}

/** save 后按 ID 排队，并在轮到自己时读取最新节点+向量，再同步远程 metadata。 */
function syncNodeMetadataToRemote(node: MemoryNode): void {
    if (!node.embedded) return;
    const rc = getRemoteVectorConfig();
    if (!rc) return;
    import('./supabaseVector')
        .then(({ syncLatestLocalVectors }) => syncLatestLocalVectors(rc, [node.id]))
        .catch(() => {});
}

/**
 * 用户能在界面上改的那几项。后台整理写回前拿它跟开始时读到的那份比：
 * 不一样就说明整理期间用户动过这条，整理结果作废（见 MemoryNodeDB.commitGuarded）。
 */
export function memoryEditKey(node: MemoryNode): string {
    return JSON.stringify([
        node.charId, node.eventBoxId, node.content, node.room, node.createdAt,
        node.importance, node.mood, node.tags, node.pinnedUntil ?? null,
    ]);
}

/** 后台整理对一条已有记忆的写回 */
export interface GuardedMemoryEdit {
    /** 整理开始时读到的那份（整理自己的改动不能先改在它身上） */
    snapshot: MemoryNode;
    /** 整理要改的字段。不给 = 只核对这条还在且没被改过（给派生结果当源用） */
    patch?: Partial<MemoryNode>;
    /** 同时写入的向量；只在这条核对通过时写 */
    vector?: MemoryVector;
    /**
     * 比对什么，默认 'edits'（用户能改的那几项都要没变）。
     * 'content'：只看正文，给只依赖正文的向量用；'exists'：只要还在，给用户自己的保存用（以这次保存为准）。
     * 'scope'：Story / Generation / Branch 与 sourceRefs 必须保持不变，给提取产生的定向修改用。
     */
    check?: 'edits' | 'content' | 'exists' | 'scope' | 'epistemic';
}

/** 后台整理由几条源记忆产出的新记忆（合并、反刍出的困惑等） */
export interface GuardedDerivedNode {
    /** 源记忆 id，必须都出现在同一次调用的 edits 里；任何一条被删或被改，这条就不写 */
    sourceIds: string[];
    node: MemoryNode;
    vector?: MemoryVector;
}

export interface GuardedCommitResult {
    /** 核对通过（还在、没被用户改过）的源记忆 id */
    intactIds: Set<string>;
    /** 实际写回的节点（只改了 patch 字段的最新那份） */
    written: MemoryNode[];
    /** 实际写入的派生节点 */
    derived: MemoryNode[];
}

/**
 * 在同一笔只读事务中读取可上传的最新节点与向量。
 * 远程同步必须在进入 per-ID 写队列后调用它，不能把调用方早先读到的 MemoryNode 快照上传，
 * 否则较晚发出的旧元数据请求可能覆盖本地更新。
 */
export async function getLocalVectorUploadSnapshots(
    memoryIds: string[],
): Promise<Array<MemoryVector & { node: MemoryNode }>> {
    const ids = [...new Set(memoryIds.filter(id => typeof id === 'string' && id.length > 0))];
    if (ids.length === 0) return [];
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], 'readonly');
        const nodes = tx.objectStore(STORE_MEMORY_NODES);
        const vectors = tx.objectStore(STORE_MEMORY_VECTORS);
        const nodeResults: Array<MemoryNode | undefined> = new Array(ids.length);
        const vectorResults: Array<MemoryVector | undefined> = new Array(ids.length);
        let pending = ids.length * 2;
        let result: Array<MemoryVector & { node: MemoryNode }> = [];
        const finishRead = () => {
            pending -= 1;
            if (pending !== 0) return;
            result = ids.flatMap((id, index) => {
                const node = nodeResults[index];
                const vector = vectorResults[index];
                if (!node || !vector || !node.embedded
                    || node.id !== id || vector.memoryId !== id || node.charId !== vector.charId) return [];
                return [{ ...vector, node }];
            });
        };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || new Error('读取本地记忆向量失败'));
        tx.onabort = () => reject(tx.error || new Error('读取本地记忆向量已取消'));
        ids.forEach((id, index) => {
            const nodeRequest = nodes.get(id);
            const vectorRequest = vectors.get(id);
            nodeRequest.onsuccess = () => {
                nodeResults[index] = nodeRequest.result;
                finishRead();
            };
            vectorRequest.onsuccess = () => {
                vectorResults[index] = vectorRequest.result;
                finishRead();
            };
        });
    });
}

export const MemoryNodeDB = {
    /**
     * 后台整理（消化、向量化、摘便利贴、门牌回填打标…）的写回入口。
     *
     * 整理照常跑、不拦用户删改，代价由写回这一步承担：在同一个读写事务里重读每条源记忆，
     * - 读不到（用户删了）→ 跳过，不把它写回来；
     * - 用户可改的内容跟开始时那份不一样（用户改了）→ 这条的整理结果作废，保持未整理，下一轮再处理；
     * - 其余只把 patch 里的字段盖到库里最新那份上，不拿开始时的旧对象整份 put。
     * 派生结果只要有一条源没通过就整条不写，免得被删的内容换个形式活在新记忆里。
     */
    commitGuarded: async (edits: GuardedMemoryEdit[], derived: GuardedDerivedNode[] = []): Promise<GuardedCommitResult> => {
        const result: GuardedCommitResult = { intactIds: new Set(), written: [], derived: [] };
        if (!edits.length && !derived.length) return result;
        await runMemoryTransaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], async tx => {
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const vectors = tx.objectStore(STORE_MEMORY_VECTORS);
            const fresh = await Promise.all(edits.map(edit => txRequest<MemoryNode | undefined>(nodes.get(edit.snapshot.id))));
            edits.forEach((edit, i) => {
                const current = fresh[i];
                if (!current || current.supersededAt || current.charId !== edit.snapshot.charId) return;
                const check = edit.check ?? 'edits';
                if (check === 'edits' && memoryEditKey(current) !== memoryEditKey(edit.snapshot)) return;
                if (check === 'content' && current.content !== edit.snapshot.content) return;
                if (check === 'scope' && JSON.stringify({
                    storyScope: current.storyScope || null,
                    sourceRefs: current.sourceRefs || [],
                }) !== JSON.stringify({
                    storyScope: edit.snapshot.storyScope || null,
                    sourceRefs: edit.snapshot.sourceRefs || [],
                })) return;
                if (check === 'epistemic' && JSON.stringify(current.epistemic || null)
                    !== JSON.stringify(edit.snapshot.epistemic || null)) return;
                result.intactIds.add(current.id);
                if (edit.patch) {
                    const next: MemoryNode = withMemorySourceDependencyKeys({ ...current, ...edit.patch, id: current.id, charId: current.charId });
                    nodes.put(next);
                    result.written.push(next);
                }
                if (edit.vector) vectors.put({ ...edit.vector, vector: vecForStorage(edit.vector.vector) });
            });
            for (const item of derived) {
                if (!item.sourceIds.every(id => result.intactIds.has(id))) continue;
                const derivedNode = withMemorySourceDependencyKeys(item.node);
                nodes.put(derivedNode);
                if (item.vector) vectors.put({ ...item.vector, vector: vecForStorage(item.vector.vector) });
                result.derived.push(derivedNode);
            }
        });
        const saved = [...result.written, ...result.derived];
        if (!saved.length) return result;
        bm25Index.onNodesSaved(saved);
        // 带向量的由调用方随新向量一起推远端；只改元数据的照 save() 的做法同步
        const withVector = new Set(edits.filter(edit => edit.vector).map(edit => edit.snapshot.id));
        for (const node of result.written) if (!withVector.has(node.id)) syncNodeMetadataToRemote(node);
        for (const charId of new Set(saved.map(node => node.charId))) notifyMemoryNodesChanged(charId);
        return result;
    },

    /** A vectorized batch is all-or-nothing: never expose new text with missing/old vectors. */
    saveVectorizedMany: async (entries: { node: MemoryNode; vector: MemoryVector }[]): Promise<void> => {
        if (!entries.length) return;
        const normalizedEntries = entries.map(({ node, vector }) => ({ node: withMemorySourceDependencyKeys(node), vector }));
        const savedEntries: typeof normalizedEntries = [];
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], 'readwrite');
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const vectors = tx.objectStore(STORE_MEMORY_VECTORS);
            let failure: unknown;
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('记忆和向量保存已回滚'));
            const existing: Array<MemoryNode | undefined> = new Array(normalizedEntries.length);
            let pending = normalizedEntries.length;
            const commit = () => {
                if (pending !== 0) return;
                try {
                    normalizedEntries.forEach(({ node, vector }, index) => {
                        // An in-flight embedding must not resurrect a node superseded
                        // while the embedding request was running.
                        if (existing[index]?.supersededAt) return;
                        nodes.put(node);
                        vectors.put({ ...vector, vector: vecForStorage(vector.vector) });
                        savedEntries.push({ node, vector });
                    });
                } catch (error) { tx.abort(); reject(error); }
            };
            if (normalizedEntries.length === 0) { commit(); return; }
            normalizedEntries.forEach(({ node }, index) => {
                const request = nodes.get(node.id);
                request.onsuccess = () => {
                    existing[index] = request.result as MemoryNode | undefined;
                    pending -= 1;
                    commit();
                };
                request.onerror = () => { failure = request.error || new Error('读取待向量化记忆失败'); try { tx.abort(); } catch {} };
            });
        });
        bm25Index.onNodesSaved(savedEntries.map(entry => entry.node));
        for (const charId of new Set(savedEntries.map(entry => entry.node.charId))) notifyMemoryNodesChanged(charId);
    },
    save: async (node: MemoryNode) => {
        const normalizedNode = withMemorySourceDependencyKeys(node);
        let savedNode = normalizedNode;
        await runMemoryTransaction([STORE_MEMORY_NODES], async tx => {
            const store = tx.objectStore(STORE_MEMORY_NODES);
            const current = await txRequest<MemoryNode | undefined>(store.get(normalizedNode.id));
            // A generic stale snapshot write may update metadata, but it may never
            // clear a supersession marker established by source invalidation.
            if (current?.supersededAt && !savedNode.supersededAt) {
                savedNode = { ...savedNode, supersededAt: current.supersededAt };
            }
            store.put(savedNode);
        });
        const verify = await getByKey<MemoryNode>(STORE_MEMORY_NODES, savedNode.id);
        if (!verify) {
            console.error(`❌ [MemoryNodeDB] WRITE VERIFICATION FAILED for ${savedNode.id}`);
            throw new Error(`Memory node write failed: ${savedNode.id}`);
        }
        bm25Index.onNodeSaved(savedNode);
        if (!savedNode.supersededAt) syncNodeMetadataToRemote(savedNode);
        notifyMemoryNodesChanged(savedNode.charId);
    },

    getById: (id: string) => getByKey<MemoryNode>(STORE_MEMORY_NODES, id),

    delete: async (id: string) => {
        await deleteByKey(STORE_MEMORY_NODES, id);
        bm25Index.onNodeDeleted(id);
        notifyMemoryNodesChanged();
    },

    getByCharId: (charId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId),

    getByRoom: (charId: string, room: MemoryRoom): Promise<MemoryNode[]> =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId)
            .then(nodes => nodes.filter(n => n.room === room)),

    getUnembedded: (charId: string): Promise<MemoryNode[]> =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId)
            .then(nodes => nodes.filter(n => !n.embedded && !n.supersededAt)),

    /** @deprecated 旧话题盒 ID 查询，保留以兼容残留数据；新代码请用 getByEventBoxId */
    getByBoxId: (boxId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'boxId', boxId),

    /** 按 EventBox ID 查询所属记忆节点（含 live + archived + summary） */
    getByEventBoxId: (eventBoxId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'eventBoxId', eventBoxId),

    /** Exact source-floor lookup; the key deliberately spans all source revisions. */
    getBySourceRef: async (ref: Pick<MemorySourceRef, 'kind' | 'storyId' | 'generationId' | 'branchId' | 'messageId'>): Promise<MemoryNode[]> => {
        const keys = memorySourceDependencyLookupKeys(ref);
        if (!keys.length) return [];
        const rows = await Promise.all(keys.map(key =>
            getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'sourceDependencyKeys', key),
        ));
        return [...new Map(rows.flat().map(node => [node.id, node])).values()];
    },

    /**
     * Return all transitive descendants of the supplied node IDs.
     * Each generation is expanded through sourceId and derivedFromMemoryIds indexes;
     * explicit multi-source edges remain authoritative across legacy scope mismatches. Roots are excluded.
     */
    getDescendantsBySourceIds: async (sourceIds: string[], charId?: string): Promise<MemoryNode[]> => {
        const roots = [...new Set(sourceIds.filter(id => typeof id === 'string' && id.length > 0))];
        if (roots.length === 0) return [];
        const db = await openDB();
        return new Promise<MemoryNode[]>((resolve, reject) => {
            let tx: IDBTransaction;
            try {
                tx = db.transaction(STORE_MEMORY_NODES, 'readonly');
                const store = tx.objectStore(STORE_MEMORY_NODES);
                const sourceIndex = store.index('sourceId');
                const derivedIndex = store.index('derivedFromMemoryIds');
                const rootIds = new Set(roots);
                const scheduled = new Set(roots);
                const descendants = new Map<string, MemoryNode>();
                const queue: Array<{ id: string; scopes: MemoryStorySourceScope[] }> = [];
                let failure: unknown;
                const rootReads = roots.map(id => ({ id, request: store.get(id) }));
                let pendingRoots = rootReads.length;
                const drain = () => {
                    while (queue.length > 0) {
                        const parent = queue.shift()!;
                        const processChildren = (request: IDBRequest<MemoryNode[]>, explicitDerived: boolean) => {
                            request.onsuccess = () => {
                                for (const node of request.result as MemoryNode[]) {
                                    if (charId && node.charId !== charId) continue;
                                    if (rootIds.has(node.id) || descendants.has(node.id)) continue;
                                    // An explicit derivedFromMemoryIds edge is authoritative even
                                    // when legacy source scopes disagree: the child depends on
                                    // this source and must be invalidated with it.
                                    const childScopes = explicitDerived
                                        ? parent.scopes
                                        : intersectMemoryNodeStoryScopes(node, parent.scopes);
                                    if (childScopes === null) continue;
                                    descendants.set(node.id, node);
                                    if (!scheduled.has(node.id)) {
                                        scheduled.add(node.id);
                                        queue.push({ id: node.id, scopes: childScopes });
                                    }
                                }
                                drain();
                            };
                            request.onerror = () => {
                                failure = request.error || new Error('读取记忆派生节点失败');
                                try { tx.abort(); } catch {}
                            };
                        };
                        processChildren(sourceIndex.getAll(IDBKeyRange.only(parent.id)), false);
                        processChildren(derivedIndex.getAll(IDBKeyRange.only(parent.id)), true);
                    }
                };
                tx.oncomplete = () => resolve([...descendants.values()]);
                tx.onerror = () => reject(failure || tx.error || new Error('读取记忆派生链失败'));
                tx.onabort = () => reject(failure || tx.error || new Error('读取记忆派生链已中止'));
                rootReads.forEach(({ id, request }) => {
                    request.onsuccess = () => {
                        const root = request.result as MemoryNode | undefined;
                        // Missing roots are not traversed: without their scope there is
                        // no safe boundary for descendants that may share sourceId values.
                        if (root && (!charId || root.charId === charId)) queue.push({ id, scopes: getMemoryNodeStoryScopes(root) });
                        pendingRoots -= 1;
                        if (pendingRoots === 0) drain();
                    };
                    request.onerror = () => { failure = request.error || new Error('读取派生链根节点失败'); try { tx.abort(); } catch {} };
                });
            } catch (error) { reject(error); }
        });
    },

    /**
     * Fail-closed local invalidation for changed story floors. The original
     * nodes and their provenance remain stored for audit; vectors and graph
     * edges are removed in the same transaction and BM25 is evicted afterwards.
     * Character daily archives are deliberately untouched.
     */
    supersedeBySourceRefs: async (
        refs: MemorySourceRef[],
        supersededAt = Date.now(),
        traversalRootIds: string[] = [],
    ): Promise<string[]> => {
        const rootIds = [...new Set(traversalRootIds.filter(id => typeof id === 'string' && id.trim()))];
        const protectedRootIds = new Set(rootIds);
        const refsByKey = new Map<string, MemorySourceRef>();
        for (const ref of refs) {
            for (const key of memorySourceDependencyLookupKeys(ref)) refsByKey.set(key, ref);
        }
        const keys = [...new Set([...refsByKey.values()].flatMap(memorySourceDependencyLookupKeys))];
        if (keys.length === 0 && rootIds.length === 0) return [];
        const db = await openDB();
        const changedCharacters = new Set<string>();
        let invalidatedIds: string[] = [];
        await new Promise<void>((resolve, reject) => {
            let tx: IDBTransaction;
            try {
                // Discover the direct sourceRefs and the full sourceId / derivedFromMemoryIds closure
                // while holding one readwrite transaction, closing the race where a new
                // derived child could be written between lookup and invalidation.
                tx = db.transaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS, STORE_MEMORY_LINKS], 'readwrite');
                const nodes = tx.objectStore(STORE_MEMORY_NODES);
                const vectors = tx.objectStore(STORE_MEMORY_VECTORS);
                const links = tx.objectStore(STORE_MEMORY_LINKS);
                const dependencyIndex = nodes.index('sourceDependencyKeys');
                const sourceIndex = nodes.index('sourceId');
                const derivedIndex = nodes.index('derivedFromMemoryIds');
                const linkSourceIndex = links.index('sourceId');
                const linkTargetIndex = links.index('targetId');
                const nodeMap = new Map<string, MemoryNode>();
                const scheduled = new Set<string>();
                const queue: Array<{ id: string; charId: string; scopes: MemoryStorySourceScope[] }> = [];
                const linkIds = new Set<string>();
                let directPending = keys.length + rootIds.length;
                let descendantPending = 0;
                let linkPending = 0;
                let traversalStarted = false;
                let finalized = false;
                let failure: unknown;
                const fail = (request?: IDBRequest) => {
                    failure = request?.error || new Error('读取来源失效依赖失败');
                    try { tx.abort(); } catch {}
                };
                const finalize = () => {
                    if (finalized || queue.length || descendantPending) return;
                    finalized = true;
                    invalidatedIds = [...nodeMap.keys()].filter(id => !protectedRootIds.has(id));
                    for (const node of nodeMap.values()) {
                        // A content revision keeps its root node active with the new text/vector;
                        // only descendants derived from the old revision are invalidated.
                        if (protectedRootIds.has(node.id)) continue;
                        if (!node.supersededAt) {
                            nodes.put({ ...node, supersededAt });
                            changedCharacters.add(node.charId);
                        }
                        vectors.delete(node.id);
                    }
                    linkPending = invalidatedIds.length * 2;
                    if (linkPending === 0) return;
                    const collectLinks = (request: IDBRequest<MemoryLink[]>) => {
                        request.onsuccess = () => {
                            for (const link of request.result as MemoryLink[]) linkIds.add(link.id);
                            linkPending -= 1;
                            if (linkPending === 0) for (const id of linkIds) links.delete(id);
                        };
                        request.onerror = () => fail(request);
                    };
                    for (const id of invalidatedIds) {
                        collectLinks(linkSourceIndex.getAll(IDBKeyRange.only(id)));
                        collectLinks(linkTargetIndex.getAll(IDBKeyRange.only(id)));
                    }
                };
                const drain = () => {
                    while (queue.length > 0) {
                        const parent = queue.shift()!;
                        const processChildren = (request: IDBRequest<MemoryNode[]>, explicitDerived: boolean) => {
                            descendantPending += 1;
                            request.onsuccess = () => {
                                for (const child of request.result as MemoryNode[]) {
                                    if (child.charId !== parent.charId || nodeMap.has(child.id)) continue;
                                    const childScopes = explicitDerived
                                        ? parent.scopes
                                        : intersectMemoryNodeStoryScopes(child, parent.scopes);
                                    if (childScopes === null) continue;
                                    nodeMap.set(child.id, child);
                                    const childKey = JSON.stringify([child.id, child.charId]);
                                    if (!scheduled.has(childKey)) {
                                        scheduled.add(childKey);
                                        queue.push({ id: child.id, charId: child.charId, scopes: childScopes });
                                    }
                                }
                                descendantPending -= 1;
                                drain();
                            };
                            request.onerror = () => fail(request);
                        };
                        processChildren(sourceIndex.getAll(IDBKeyRange.only(parent.id)), false);
                        processChildren(derivedIndex.getAll(IDBKeyRange.only(parent.id)), true);
                    }
                    finalize();
                };
                const startTraversal = () => {
                    if (traversalStarted || directPending !== 0) return;
                    traversalStarted = true;
                    for (const node of nodeMap.values()) {
                        const key = JSON.stringify([node.id, node.charId]);
                        if (!scheduled.has(key)) {
                            scheduled.add(key);
                            queue.push({ id: node.id, charId: node.charId, scopes: getMemoryNodeStoryScopes(node) });
                        }
                    }
                    drain();
                };
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(failure || tx.error || new Error('失效记忆依赖时事务失败'));
                tx.onabort = () => reject(failure || tx.error || new Error('失效记忆依赖已回滚'));
                for (const key of keys) {
                    const request = dependencyIndex.getAll(IDBKeyRange.only(key));
                    request.onsuccess = () => {
                        for (const node of request.result as MemoryNode[]) {
                            if (nodeMap.has(node.id)) continue;
                            nodeMap.set(node.id, node);
                        }
                        directPending -= 1;
                        startTraversal();
                    };
                    request.onerror = () => fail(request);
                }
                for (const id of rootIds) {
                    const request = nodes.get(id);
                    request.onsuccess = () => {
                        const root = request.result as MemoryNode | undefined;
                        if (root && !nodeMap.has(root.id)) nodeMap.set(root.id, root);
                        directPending -= 1;
                        startTraversal();
                    };
                    request.onerror = () => fail(request);
                }
            } catch (error) { reject(error); }
        });
        for (const id of invalidatedIds) bm25Index.onNodeDeleted(id);
        for (const charId of changedCharacters) notifyMemoryNodesChanged(charId);
        const remoteConfig = getRemoteVectorConfig();
        if (remoteConfig?.enabled && remoteConfig.initialized && invalidatedIds.length) {
            // Local invalidation is authoritative and already committed. Remote cleanup
            // is best-effort; hybridSearch independently whitelists remote hits locally.
            void import('./supabaseVector')
                .then(({ deleteVector }) => Promise.all(invalidatedIds.map(id => deleteVector(remoteConfig, id))))
                .catch(error => console.warn('[MemoryPalace] remote superseded-vector cleanup failed', error));
        }
        return invalidatedIds;
    },

    /** Invalidate transitive derived descendants while leaving the edited source node active. */
    supersedeDescendantsBySourceIds: async (sourceIds: string[], supersededAt = Date.now()): Promise<string[]> => {
        return MemoryNodeDB.supersedeBySourceRefs([], supersededAt, sourceIds);
    },

    /** 批量保存 */
    saveMany: async (nodes: MemoryNode[]): Promise<void> => {
        const normalizedNodes = nodes.map(withMemorySourceDependencyKeys);
        const savedNodes: MemoryNode[] = [];
        await runMemoryTransaction([STORE_MEMORY_NODES], async tx => {
            const store = tx.objectStore(STORE_MEMORY_NODES);
            const currentRows = await Promise.all(normalizedNodes.map(node =>
                txRequest<MemoryNode | undefined>(store.get(node.id)),
            ));
            normalizedNodes.forEach((node, index) => {
                const current = currentRows[index];
                const saved = current?.supersededAt && !node.supersededAt
                    ? { ...node, supersededAt: current.supersededAt }
                    : node;
                store.put(saved);
                savedNodes.push(saved);
            });
        });
        bm25Index.onNodesSaved(savedNodes);
        for (const charId of new Set(savedNodes.map(node => node.charId))) notifyMemoryNodesChanged(charId);
    },

    /** 按最新本地节点+向量快照批量同步远程 metadata；节点快照只用于提供待同步 ID。 */
    syncRemoteMetadataMany: (nodes: MemoryNode[], remoteConfigOverride?: RemoteVectorConfig): void => {
        const memoryIds = [...new Set(nodes.filter(node => node.embedded && !node.supersededAt).map(node => node.id))];
        if (memoryIds.length === 0) return;
        const rc = (remoteConfigOverride?.enabled && remoteConfigOverride.initialized)
            ? remoteConfigOverride
            : getRemoteVectorConfig();
        if (!rc) return;
        import('./supabaseVector')
            .then(({ syncLatestLocalVectors }) => syncLatestLocalVectors(rc, memoryIds))
            .catch(() => {});
    },

    /** 更新访问记录（检索后调用），以 guarded patch 保留并发成员移动。 */
    touchAccess: async (id: string): Promise<void> => {
        const snapshot = await getByKey<MemoryNode>(STORE_MEMORY_NODES, id);
        if (!snapshot) return;
        await MemoryNodeDB.commitGuarded([{
            snapshot,
            patch: { lastAccessedAt: Date.now(), accessCount: snapshot.accessCount + 1 },
        }]);
    },
};

// ─── Float32Array 工具 ───────────────────────────────
//
// 历史包袱：早期版本把 Float32Array 用 Array.from() 转成普通 number[] 存进
// IndexedDB，结果每个 number 是 V8 的 boxed double（约 50 字节），1024 维
// 向量在磁盘上膨胀到 ~50 KB / 条，10k 向量就 500 MB+。
//
// 现在改成存 Uint8Array（直接拿 Float32 的底层字节）：4 字节 / 维度无损，
// ~12-13× 缩盘，读取时一行 new Float32Array(buf) 零拷贝转回去，余弦相似度
// 算出来字节级一致 — 召回效果与旧格式完全等同。
//
// 旧 number[] 数据读取时会被透明地转为 Float32Array，下次 saveMany 写回会
// 自动持久化为 Uint8Array；getAllByCharId 还会顺手做批量迁移。

/** 解码任一储存形态为 Float32Array（零拷贝走 Uint8Array.buffer 路径） */
export function ensureFloat32(vec: number[] | Float32Array | Uint8Array): Float32Array {
    if (vec instanceof Float32Array) return vec;
    if (vec instanceof Uint8Array) {
        // IndexedDB 结构化克隆给的是新 ArrayBuffer，可以直接 view 不用复制。
        return new Float32Array(vec.buffer, vec.byteOffset, vec.byteLength >>> 2);
    }
    // 旧 number[] 路径
    return new Float32Array(vec);
}

/**
 * 把 memory_vectors 的原始记录归一化成「Float32 原始字节拼成的一根 bin + 索引」，供 v2 备份的
 * 向量二进制旁路使用（见 utils/backupFormat.ts）。vector 可能是 Uint8Array（已迁移）/ Float32Array /
 * 遗留 number[]，必须先过 ensureFloat32 统一——遗留 number[] 不归一化直接当字节读会写出无效数据（R4·F4）。
 * dimensions 用实际 f32 长度，钉死 byteLength === dimensions*4 不变量（导入端据此校验）。
 */
export function encodeVectorsForBackup(
    rawVectors: Array<{ memoryId?: string; charId?: string; dimensions?: number; model?: string; vector?: unknown }>,
): { bin: Uint8Array; index: VectorBackupIndexEntry[] } {
    const index: VectorBackupIndexEntry[] = [];
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (const v of rawVectors) {
        if (!v || !v.vector || !v.memoryId) continue;
        const f32 = ensureFloat32(v.vector as number[] | Float32Array | Uint8Array);
        const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
        parts.push(bytes);
        index.push({
            memoryId: v.memoryId,
            charId: (v.charId ?? '') as string,
            dimensions: f32.length,
            model: v.model,
            byteOffset: offset,
            byteLength: bytes.byteLength,
        });
        offset += bytes.byteLength;
    }
    const bin = new Uint8Array(offset);
    let p = 0;
    for (const part of parts) { bin.set(part, p); p += part.byteLength; }
    return { bin, index };
}

type RawBackupVector = {
    memoryId?: string;
    charId?: string;
    dimensions?: number;
    model?: string;
    vector?: unknown;
};

/**
 * 低内存向量备份编码：调用方提供一个可重复执行的分批扫描器，本函数第一遍只统计总字节数
 * 和索引，第二遍才把每批字节拷进最终 bin。这样 4500+ 条旧 number[] 向量不会与最终 bin
 * 同时整表驻留；峰值约为「最终紧凑 bin + 一个小批次」，备份格式仍与旧版完全一致。
 *
 * 两遍之间若数据发生变化会中止并给出明确错误，避免生成索引与 bin 错位的损坏备份。
 */
export async function encodeVectorsForBackupChunked(
    scanBatches: (onBatch: (batch: RawBackupVector[]) => void) => Promise<void>,
): Promise<{ bin: Uint8Array; index: VectorBackupIndexEntry[] }> {
    const index: VectorBackupIndexEntry[] = [];
    let totalBytes = 0;

    await scanBatches((batch) => {
        const encoded = encodeVectorsForBackup(batch);
        for (const entry of encoded.index) {
            index.push({ ...entry, byteOffset: entry.byteOffset + totalBytes });
        }
        totalBytes += encoded.bin.byteLength;
    });

    const bin = new Uint8Array(totalBytes);
    let byteCursor = 0;
    let indexCursor = 0;

    await scanBatches((batch) => {
        const encoded = encodeVectorsForBackup(batch);
        if (byteCursor + encoded.bin.byteLength > bin.byteLength) {
            throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
        }
        for (const entry of encoded.index) {
            const expected = index[indexCursor++];
            if (!expected
                || expected.memoryId !== entry.memoryId
                || expected.charId !== entry.charId
                || expected.dimensions !== entry.dimensions
                || expected.model !== entry.model
                || expected.byteOffset !== byteCursor + entry.byteOffset
                || expected.byteLength !== entry.byteLength) {
                throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
            }
        }
        bin.set(encoded.bin, byteCursor);
        byteCursor += encoded.bin.byteLength;
    });

    if (byteCursor !== totalBytes || indexCursor !== index.length) {
        throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
    }
    return { bin, index };
}

/** 编码为 IndexedDB 存储形态（Uint8Array of Float32 raw bytes） */
export function vecForStorage(vec: number[] | Float32Array | Uint8Array): Uint8Array {
    if (vec instanceof Uint8Array) return vec;
    const f32 = vec instanceof Float32Array ? vec : new Float32Array(vec);
    return new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
}

/** 该向量是否还是旧 number[] 形态（用于判断是否需要迁移写回） */
function isLegacyVec(vec: unknown): boolean {
    return Array.isArray(vec);
}

/**
 * 「这个用户空间的向量表已经完整扫过一遍」的本机记录，值是扫完的时间戳。
 * localStorage 按用户空间隔离，每个空间各有一份；它描述的是这台设备的状态，不进备份。
 */
export const VECTOR_COMPACT_SCAN_KEY = 'mp_vector_compact_scan_v1';
// 记录只在 7 天内有效：万一有哪条写入旧格式的路径没让记录作废，最迟一周后也会重扫一次。
const VECTOR_COMPACT_SCAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let vectorCompactScanEpoch = 0;

function isVectorCompactScanFresh(): boolean {
    try {
        const at = Number(localStorage.getItem(VECTOR_COMPACT_SCAN_KEY));
        const age = Date.now() - at;
        return at > 0 && age >= 0 && age < VECTOR_COMPACT_SCAN_TTL_MS;
    } catch { return false; }
}

/**
 * 恢复或导入开始写库前调用：备份可能带进旧格式向量，所有空间的记录一并作废，下次启动重新扫。
 * 正在跑的那一轮扫描也不再留记录——它扫过的位置之后还可能被写入。
 */
export function invalidateVectorCompactScan(): void {
    vectorCompactScanEpoch++;
    if (!rawSpaceStorage) return;
    try {
        for (const { id } of listUserSpaces()) createSpaceStorage(rawSpaceStorage, id).removeItem(VECTOR_COMPACT_SCAN_KEY);
    } catch { /* 目录读不出来时，记录靠 7 天时效自行失效 */ }
}

// ─── MemoryVector CRUD ────────────────────────────────

/** Snapshot keys only. Read each upload page with its matching nodes in a single transaction. */
export async function getUploadKeys(): Promise<IDBValidKey[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const req = db.transaction(STORE_MEMORY_VECTORS).objectStore(STORE_MEMORY_VECTORS).getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function getUploadPage(keys: IDBValidKey[]): Promise<(MemoryVector & { node: MemoryNode })[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_MEMORY_VECTORS, STORE_MEMORY_NODES]);
        const pairs = keys.map(key => ({
            vector: tx.objectStore(STORE_MEMORY_VECTORS).get(key),
            node: tx.objectStore(STORE_MEMORY_NODES).get(key),
        }));
        tx.oncomplete = () => resolve(pairs.flatMap(({ vector, node }) =>
            vector.result && node.result && (!vector.result.charId || vector.result.charId === node.result.charId)
                ? [{ ...vector.result, node: node.result, charId: node.result.charId }] : []));
        tx.onabort = () => reject(tx.error || new Error('读取本地向量失败'));
    });
}

export const MemoryVectorDB = {
    save: async (vec: MemoryVector) => {
        const stored = { ...vec, vector: vecForStorage(vec.vector) };
        await put<MemoryVector>(STORE_MEMORY_VECTORS, stored);
        // 写入验证
        const verify = await getByKey<MemoryVector>(STORE_MEMORY_VECTORS, vec.memoryId);
        if (!verify) {
            console.error(`❌ [MemoryVectorDB] WRITE VERIFICATION FAILED for ${vec.memoryId}`);
            throw new Error(`Memory vector write failed: ${vec.memoryId}`);
        }
    },

    getByMemoryId: async (memoryId: string): Promise<MemoryVector | undefined> => {
        const v = await getByKey<MemoryVector>(STORE_MEMORY_VECTORS, memoryId);
        if (!v) return undefined;
        return { ...v, vector: ensureFloat32(v.vector) };
    },

    delete: (memoryId: string) => deleteByKey(STORE_MEMORY_VECTORS, memoryId),

    /**
     * 获取角色的全部向量 — 优先使用 charId 索引直查，避免全表扫描。
     * 向量出 DB 层一律是 Float32Array。读到旧 number[] 形态会顺手在背景
     * 重写为 Uint8Array，以渐进释放磁盘空间（首次访问后省 ~12×）。
     *
     * 迁移用的是 IDB cursor.update() 而不是先快照再 put — 后者会跟用户
     * 并发的 vec.save() 撞车（快照里是旧向量、save 写入新向量、迁移后再
     * 用旧向量覆盖 = 静默数据丢失）。cursor 在同一个 readwrite tx 里读改
     * 写，IDB 自动顺序化，无论谁先到都能保留最新数据。
     *
     * 兼容旧数据（无 charId 字段）：回退到 memory_nodes 联合查询。
     */
    getAllByCharId: async (charId: string): Promise<MemoryVector[]> => {
        // 后台游标迁移 — 按 charId 索引扫这个角色的向量记录，发现还是
        // number[] 形态的就 cursor.update() 写回 Uint8Array。
        const migrateLegacyByCharId = (charId: string): void => {
            (async () => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    const idx = store.index('charId');
                    const req = idx.openCursor(IDBKeyRange.only(charId));
                    req.onsuccess = () => {
                        const cursor = req.result;
                        if (!cursor) return;
                        const v = cursor.value;
                        // 此时 cursor.value 是 IDB 当前最新值，如果用户刚 save
                        // 过，这里读到的已是 Uint8Array，会被下面的检查跳过。
                        if (isLegacyVec(v.vector)) {
                            cursor.update({ ...v, vector: vecForStorage(v.vector) });
                        }
                        cursor.continue();
                    };
                } catch (e) {
                    console.warn('[MemoryVectorDB] cursor migration failed', e);
                }
            })();
        };

        // 尝试通过 charId 索引直查（新数据路径）
        try {
            const indexed = await getAllByIndex<MemoryVector>(STORE_MEMORY_VECTORS, 'charId', charId);
            if (indexed.length > 0) {
                if (indexed.some(v => isLegacyVec(v.vector))) {
                    migrateLegacyByCharId(charId);
                }
                return indexed.map(v => ({ ...v, vector: ensureFloat32(v.vector) }));
            }
        } catch {
            // 索引不存在（旧版本 DB），走兼容路径
        }

        // 兼容旧数据回退：通过 memory_nodes 联合查询
        const nodes = await getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId);
        const embeddedIds = new Set(nodes.filter(n => n.embedded).map(n => n.id));
        if (embeddedIds.size === 0) return [];

        const allVectors = await getAll<MemoryVector>(STORE_MEMORY_VECTORS);
        const matched = allVectors.filter(v => embeddedIds.has(v.memoryId));

        // 回填 charId + 顺手把旧 number[] 升级到 Uint8Array — 这里也走
        // cursor.update 避免覆盖并发 save。primaryKey 直查每条记录的 cursor。
        if (matched.length > 0) {
            (async () => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    for (const m of matched) {
                        const req = store.openCursor(IDBKeyRange.only(m.memoryId));
                        req.onsuccess = () => {
                            const cursor = req.result;
                            if (!cursor) return;
                            const cur = cursor.value;
                            const needsCharId = !cur.charId;
                            const needsMigration = isLegacyVec(cur.vector);
                            if (needsCharId || needsMigration) {
                                cursor.update({
                                    ...cur,
                                    charId: cur.charId || charId,
                                    vector: vecForStorage(cur.vector),
                                });
                            }
                        };
                    }
                } catch (e) {
                    console.warn('[MemoryVectorDB] charId backfill failed', e);
                }
            })();
        }

        return matched.map(v => ({ ...v, charId, vector: ensureFloat32(v.vector) }));
    },

    /** 批量保存 */
    saveMany: async (vectors: MemoryVector[]): Promise<void> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
            const store = tx.objectStore(STORE_MEMORY_VECTORS);
            for (const vec of vectors) {
                store.put({ ...vec, vector: vecForStorage(vec.vector) });
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    /**
     * 一次性扫描整个向量表，把还停留在 number[] 老格式的记录全部升级为
     * Uint8Array 紧凑存储。OSContext 启动时调用一次；用户首次进 App 后
     * 12× 释放磁盘。已经是新格式的记录会被跳过，重复调用幂等无副作用。
     *
     * 用 cursor.update() 而不是先快照再 put 避免并发 save 数据丢失。
     *
     * 分批 tx：每批 500 条用一个独立 readwrite tx，批间 setTimeout(50)
     * 让其他向量搜索/save tx 有机会插队，避免 10k 向量的重度用户感受到
     * 长达 10s 的全局停顿。
     *
     * @param onProgress 收到 (migrated, scanned) 的回调，用于上层 UI 显示进度
     * @returns 实际被升级的记录数
     */
    scanAndMigrateLegacy: async (
        onProgress?: (migrated: number, scanned: number) => void,
    ): Promise<number> => {
        const BATCH_SIZE = 500;
        let migrated = 0;
        let scanned = 0;
        let lastKey: IDBValidKey | null = null;
        let done = false;

        while (!done) {
            const batch = await new Promise<{
                migrated: number; scanned: number; lastKey: IDBValidKey | null; done: boolean;
            }>(async (resolve, reject) => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    const range = lastKey !== null
                        ? IDBKeyRange.lowerBound(lastKey, true)  // exclusive 跳过已扫的
                        : undefined;
                    const req = store.openCursor(range);
                    let bMig = 0, bScan = 0;
                    let bLast: IDBValidKey | null = lastKey;
                    let bDone = false;

                    req.onsuccess = () => {
                        const cursor = req.result;
                        if (!cursor) { bDone = true; return; }
                        if (bScan >= BATCH_SIZE) return; // 不再 continue，等 tx 自己关
                        const v = cursor.value;
                        bScan++;
                        bLast = cursor.primaryKey;
                        if (isLegacyVec(v.vector)) {
                            cursor.update({ ...v, vector: vecForStorage(v.vector) });
                            bMig++;
                        }
                        cursor.continue();
                    };
                    req.onerror = () => reject(req.error);
                    tx.oncomplete = () => resolve({
                        migrated: bMig, scanned: bScan, lastKey: bLast, done: bDone,
                    });
                    tx.onerror = () => reject(tx.error);
                } catch (e) { reject(e); }
            });

            migrated += batch.migrated;
            scanned += batch.scanned;
            lastKey = batch.lastKey;
            done = batch.done;

            if (onProgress) onProgress(migrated, scanned);

            // 让其他 IDB tx 有机会插队
            if (!done) await new Promise(r => setTimeout(r, 50));
        }
        return migrated;
    },

    /**
     * 开机用的扫描入口：这个空间近期完整扫过就直接跳过，否则照常整表扫。
     * 手动「优化资源存储」直接调 scanAndMigrateLegacy，不看这条记录。
     */
    scanAndMigrateLegacyIfNeeded: async (
        onProgress?: (migrated: number, scanned: number) => void,
    ): Promise<number> => {
        if (isVectorCompactScanFresh()) return 0;
        const epoch = vectorCompactScanEpoch;
        const migrated = await MemoryVectorDB.scanAndMigrateLegacy(onProgress);
        // 走到这里说明整表扫完且没有报错；中途失败会直接抛出去，不留记录。
        if (epoch === vectorCompactScanEpoch) {
            try { localStorage.setItem(VECTOR_COMPACT_SCAN_KEY, String(Date.now())); } catch { /* 记不下来就下次再扫 */ }
        }
        return migrated;
    },
};

// ─── MemoryLink CRUD ──────────────────────────────────

export const MemoryLinkDB = {
    /**
     * Add/remove a directed relationship between two EventBoxes in one IndexedDB
     * transaction. The actual edge remains a native MemoryLink between member
     * MemoryNodes; the source EventBox keeps the audit record for undo.
     */
    changeEventBoxRelation: async (
        charId: string, sourceBoxId: string, targetBoxId: string,
        relationType: LinkType, action: 'add' | 'remove', strength = 0.7,
    ): Promise<{ changed: boolean; audit?: MemoryRelationAudit }> => {
        if (!sourceBoxId || !targetBoxId || sourceBoxId === targetBoxId) {
            throw new Error('请选择两个不同的事件盒');
        }
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_LINKS, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const links = tx.objectStore(STORE_MEMORY_LINKS);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            const targetReq = boxes.get(targetBoxId);
            let sourceBox: EventBox | undefined;
            let targetBox: EventBox | undefined;
            let sourceLoaded = false;
            let targetLoaded = false;
            let linkSearchStarted = false;
            let linkSearchComplete = false;
            let sourceLinks: MemoryLink[] = [];
            let result: { changed: boolean; audit?: MemoryRelationAudit } = { changed: false };
            let failure: unknown;
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('关系修改已回滚'));

            const commit = () => {
                if (!sourceLoaded || !targetLoaded || !linkSearchComplete || !sourceBox || !targetBox) return;
                const sourceBoxForWrite = sourceBox;
                const targetBoxForWrite = targetBox;
                try {
                    const members = (box: EventBox) => [...new Set([
                        ...box.liveMemoryIds, ...box.archivedMemoryIds, ...(box.summaryNodeId ? [box.summaryNodeId] : []),
                    ])];
                    const sourceIds = new Set(members(sourceBoxForWrite));
                    const targetIds = new Set(members(targetBoxForWrite));
                    if (!sourceIds.size || !targetIds.size) throw new Error('事件盒没有可关联的记忆节点');
                    const matching = sourceLinks.filter(link => sourceIds.has(link.sourceId)
                        && targetIds.has(link.targetId) && link.type === relationType);
                    const audit: MemoryRelationAudit = {
                        id: `mra_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
                        at: Date.now(), action, sourceBoxId, targetBoxId, relationType,
                    };
                    if (action === 'add') {
                        if (matching.length) { result = { changed: false }; return; }
                        const sourceNodeId = sourceBoxForWrite.summaryNodeId || sourceBoxForWrite.liveMemoryIds[0] || sourceBoxForWrite.archivedMemoryIds[0];
                        const targetNodeId = targetBoxForWrite.summaryNodeId || targetBoxForWrite.liveMemoryIds[0] || targetBoxForWrite.archivedMemoryIds[0];
                        if (!sourceNodeId || !targetNodeId) throw new Error('事件盒没有可用的代表记忆');
                        const sourceNodeReq = nodes.get(sourceNodeId);
                        const targetNodeReq = nodes.get(targetNodeId);
                        let sourceNodeReady = false;
                        let targetNodeReady = false;
                        let sourceNode: MemoryNode | undefined;
                        let targetNode: MemoryNode | undefined;
                        const finishAdd = () => {
                            if (!sourceNodeReady || !targetNodeReady) return;
                            try {
                                if (!sourceNode || !targetNode || sourceNode.charId !== charId || targetNode.charId !== charId) {
                                    throw new Error('事件盒的代表记忆已不存在，无法建立关系');
                                }
                                const link: MemoryLink = {
                                    id: `ml_manual_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
                                    sourceId: sourceNodeId, targetId: targetNodeId,
                                    type: relationType, strength: Math.max(0.1, Math.min(1, strength)),
                                };
                                links.put(compactMemoryLink(link));
                                audit.addedLink = link;
                                sourceBoxForWrite.relationHistory = [...(sourceBoxForWrite.relationHistory || []), audit].slice(-100);
                                sourceBoxForWrite.updatedAt = audit.at;
                                boxes.put(sourceBoxForWrite);
                                result = { changed: true, audit };
                            } catch (error) { failure = error; tx.abort(); }
                        };
                        sourceNodeReq.onsuccess = () => { sourceNode = sourceNodeReq.result; sourceNodeReady = true; finishAdd(); };
                        targetNodeReq.onsuccess = () => { targetNode = targetNodeReq.result; targetNodeReady = true; finishAdd(); };
                        sourceNodeReq.onerror = targetNodeReq.onerror = () => {
                            failure = sourceNodeReq.error || targetNodeReq.error || new Error('读取事件盒记忆失败');
                            tx.abort();
                        };
                        return;
                    }
                    if (!matching.length) { result = { changed: false }; return; }
                    audit.removedLinks = matching;
                    for (const link of matching) links.delete(link.id);
                    sourceBoxForWrite.relationHistory = [...(sourceBoxForWrite.relationHistory || []), audit].slice(-100);
                    sourceBoxForWrite.updatedAt = audit.at;
                    boxes.put(sourceBoxForWrite);
                    result = { changed: true, audit };
                } catch (error) { failure = error; tx.abort(); }
            };

            const startLinkSearch = () => {
                if (!sourceLoaded || !targetLoaded || linkSearchStarted) return;
                linkSearchStarted = true;
                try {
                    if (!sourceBox || !targetBox || sourceBox.charId !== charId || targetBox.charId !== charId) {
                        throw new Error('事件盒不存在或不属于当前角色');
                    }
                    const sourceIds = [...new Set([
                        ...sourceBox.liveMemoryIds, ...sourceBox.archivedMemoryIds,
                        ...(sourceBox.summaryNodeId ? [sourceBox.summaryNodeId] : []),
                    ])];
                    if (!sourceIds.length) throw new Error('事件盒没有可关联的记忆节点');
                    const sourceIndex = links.index('sourceId');
                    let pending = sourceIds.length;
                    for (const id of sourceIds) {
                        const request = sourceIndex.getAll(IDBKeyRange.only(id));
                        request.onsuccess = () => {
                            sourceLinks.push(...request.result as MemoryLink[]);
                            pending--;
                            if (pending === 0) {
                                linkSearchComplete = true;
                                commit();
                            }
                        };
                        request.onerror = () => { failure = request.error || new Error('读取事件关联失败'); tx.abort(); };
                    }
                } catch (error) { failure = error; tx.abort(); }
            };
            sourceReq.onsuccess = () => { sourceBox = sourceReq.result; sourceLoaded = true; startLinkSearch(); };
            targetReq.onsuccess = () => { targetBox = targetReq.result; targetLoaded = true; startLinkSearch(); };
            sourceReq.onerror = targetReq.onerror = () => {
                failure = sourceReq.error || targetReq.error || new Error('读取事件盒失败');
                tx.abort();
            };
        });
    },

    /** Revert exactly one recorded edit, preserving all unrelated link changes. */
    undoEventBoxRelation: async (
        charId: string, sourceBoxId: string, auditId: string,
    ): Promise<{ undone: boolean; restored: number }> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_LINKS, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const links = tx.objectStore(STORE_MEMORY_LINKS);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            let sourceBox: EventBox | undefined;
            let targetBox: EventBox | undefined;
            let audit: MemoryRelationAudit | undefined;
            let currentAddedLink: MemoryLink | undefined;
            let relatedLinks: MemoryLink[] = [];
            const endpointNodes = new Map<string, MemoryNode | undefined>();
            let sourceLoaded = false;
            let targetLoaded = false;
            let linksLoaded = false;
            let endpointsLoaded = false;
            let searchStarted = false;
            let result = { undone: false, restored: 0 };
            let failure: unknown;
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('撤销关系修改失败'));

            const commit = () => {
                if (!sourceLoaded || !targetLoaded || !linksLoaded || !endpointsLoaded || !sourceBox) return;
                try {
                    if (sourceBox.charId !== charId) throw new Error('事件盒不属于当前角色');
                    if (!audit || audit.undoneAt) return;
                    if (audit.action === 'add' && audit.addedLink) {
                        const current = currentAddedLink;
                        if (current && current.sourceId === audit.addedLink.sourceId
                            && current.targetId === audit.addedLink.targetId && current.type === audit.addedLink.type) {
                            links.delete(current.id);
                        }
                    } else if (audit.action === 'remove') {
                        // A removed edge must not be restored after its destination box was deleted.
                        if ((audit.removedLinks || []).length && (!targetBox || targetBox.charId !== charId)) {
                            throw new Error('目标事件盒已不存在，无法恢复原关系');
                        }
                        const byId = new Map(relatedLinks.map(link => [link.id, link]));
                        for (const link of audit.removedLinks || []) {
                            if (byId.has(link.id)) continue;
                            const sourceNode = endpointNodes.get(link.sourceId);
                            const targetNode = endpointNodes.get(link.targetId);
                            // Undo restores the recorded edge only while both endpoints still
                            // belong to the boxes captured by the audit. A node moved to a new
                            // box must not silently acquire an edge from its former world.
                            const sourceStillMember = !!sourceBox && (
                                sourceBox.summaryNodeId === link.sourceId
                                || sourceBox.liveMemoryIds.includes(link.sourceId)
                                || sourceBox.archivedMemoryIds.includes(link.sourceId)
                            );
                            const targetStillMember = !!targetBox && (
                                targetBox.summaryNodeId === link.targetId
                                || targetBox.liveMemoryIds.includes(link.targetId)
                                || targetBox.archivedMemoryIds.includes(link.targetId)
                            );
                            if (!sourceNode || !targetNode
                                || sourceNode.charId !== charId || targetNode.charId !== charId
                                || !sourceStillMember || !targetStillMember) continue;
                            const equivalent = relatedLinks.some(current => current.sourceId === link.sourceId
                                && current.targetId === link.targetId && current.type === link.type);
                            if (equivalent) continue;
                            links.put(compactMemoryLink(link));
                            result.restored++;
                        }
                    }
                    audit.undoneAt = Date.now();
                    sourceBox.relationHistory = (sourceBox.relationHistory || []).map(item => item.id === audit!.id ? audit! : item);
                    sourceBox.updatedAt = audit.undoneAt;
                    boxes.put(sourceBox);
                    result.undone = true;
                } catch (error) { failure = error; tx.abort(); }
            };

            const startLookup = () => {
                if (!sourceLoaded || searchStarted || !sourceBox) return;
                searchStarted = true;
                if (sourceBox.charId !== charId) {
                    failure = new Error('事件盒不属于当前角色');
                    tx.abort();
                    return;
                }
                audit = (sourceBox.relationHistory || []).find(item => item.id === auditId);
                if (!audit || audit.undoneAt) {
                    targetLoaded = true;
                    linksLoaded = true;
                    commit();
                    return;
                }
                if (audit.action === 'add' && audit.addedLink) {
                    const request = links.get(audit.addedLink.id);
                    request.onsuccess = () => { currentAddedLink = request.result; targetLoaded = true; linksLoaded = true; endpointsLoaded = true; commit(); };
                    request.onerror = () => { failure = request.error || new Error('读取待撤销关系失败'); tx.abort(); };
                    return;
                }
                if (audit.action === 'remove') {
                    const removed = audit.removedLinks || [];
                    if (!removed.length) {
                        targetLoaded = true;
                        linksLoaded = true;
                        endpointsLoaded = true;
                        commit();
                        return;
                    }
                    const targetReq = boxes.get(audit.targetBoxId);
                    targetReq.onsuccess = () => { targetBox = targetReq.result; targetLoaded = true; commitIfReady(); };
                    targetReq.onerror = () => { failure = targetReq.error || new Error('读取目标事件盒失败'); tx.abort(); };
                    const sourceIds = [...new Set(removed.map(link => link.sourceId))];
                    let pending = sourceIds.length;
                    const sourceIndex = links.index('sourceId');
                    for (const id of sourceIds) {
                        const request = sourceIndex.getAll(IDBKeyRange.only(id));
                        request.onsuccess = () => {
                            relatedLinks.push(...request.result as MemoryLink[]);
                            pending--;
                            if (!pending) {
                                linksLoaded = true;
                                commitIfReady();
                            }
                        };
                        request.onerror = () => { failure = request.error || new Error('读取待恢复关系失败'); tx.abort(); };
                    }
                    const endpointIds = [...new Set(removed.flatMap(link => [link.sourceId, link.targetId]))];
                    let endpointPending = endpointIds.length;
                    for (const id of endpointIds) {
                        const request = nodes.get(id);
                        request.onsuccess = () => {
                            endpointNodes.set(id, request.result as MemoryNode | undefined);
                            endpointPending--;
                            if (!endpointPending) {
                                endpointsLoaded = true;
                                commitIfReady();
                            }
                        };
                        request.onerror = () => { failure = request.error || new Error('读取关系端点失败'); tx.abort(); };
                    }
                    return;
                }
                targetLoaded = true;
                linksLoaded = true;
                commit();
            };
            const commitIfReady = () => commit();
            sourceReq.onsuccess = () => { sourceBox = sourceReq.result; sourceLoaded = true; startLookup(); };
            sourceReq.onerror = () => { failure = sourceReq.error || new Error('读取关系历史失败'); tx.abort(); };
        });
    },

    save: (link: MemoryLink) => put<MemoryLink>(STORE_MEMORY_LINKS, compactMemoryLink(link)),

    delete: (id: string) => deleteByKey(STORE_MEMORY_LINKS, id),

    getBySourceId: (sourceId: string) =>
        getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'sourceId', sourceId),

    getByTargetId: (targetId: string) =>
        getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'targetId', targetId),

    /** Load all edges touching many nodes in one IndexedDB transaction. */
    getByNodeIds: async (nodeIds: string[]): Promise<MemoryLink[]> => {
        const ids = [...new Set(nodeIds.filter(Boolean))];
        if (!ids.length) return [];
        const db = await openDB();
        const found = new Map<string, MemoryLink>();
        // Keep each transaction bounded (500 index requests at most) so very large
        // event graphs do not monopolize IndexedDB with thousands of queued reads.
        for (let offset = 0; offset < ids.length; offset += 250) {
            const batch = ids.slice(offset, offset + 250);
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(STORE_MEMORY_LINKS, 'readonly');
                const store = tx.objectStore(STORE_MEMORY_LINKS);
                const sourceIndex = store.index('sourceId');
                const targetIndex = store.index('targetId');
                let failure: unknown;
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(failure || tx.error);
                tx.onabort = () => reject(failure || tx.error || new Error('读取批量事件关系失败'));
                const collect = (request: IDBRequest<MemoryLink[]>) => {
                    request.onsuccess = () => {
                        for (const link of request.result || []) found.set(link.id, link);
                    };
                    request.onerror = () => { failure = request.error || new Error('读取批量事件关系失败'); tx.abort(); };
                };
                for (const id of batch) {
                    collect(sourceIndex.getAll(IDBKeyRange.only(id)));
                    collect(targetIndex.getAll(IDBKeyRange.only(id)));
                }
            });
        }
        return [...found.values()];
    },

    /** 获取与某节点相关的所有链接（source 或 target） */
    getByNodeId: async (nodeId: string): Promise<MemoryLink[]> => {
        const [asSource, asTarget] = await Promise.all([
            getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'sourceId', nodeId),
            getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'targetId', nodeId),
        ]);
        // 去重（同一条 link 不会同时出现在两个结果中，因为 sourceId ≠ targetId）
        const seen = new Set<string>();
        const result: MemoryLink[] = [];
        for (const link of [...asSource, ...asTarget]) {
            if (!seen.has(link.id)) {
                seen.add(link.id);
                result.push(link);
            }
        }
        return result;
    },

    /** 批量保存 */
    saveMany: async (links: MemoryLink[]): Promise<void> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_MEMORY_LINKS, 'readwrite');
            const store = tx.objectStore(STORE_MEMORY_LINKS);
            for (const link of links) {
                store.put(compactMemoryLink(link));
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    /** Only round weights, never prune edges. Each batch updates the live cursor
     * value in one transaction, so concurrent strengthening is not overwritten
     * by an older snapshot. A failed batch can safely be retried. */
    compactStrengths: async (onProgress?: (changed: number, scanned: number) => void): Promise<number> => {
        let lastKey: IDBValidKey | undefined;
        let changed = 0;
        let scanned = 0;
        for (;;) {
            const db = await openDB();
            const batch = await new Promise<{ count: number; changed: number; lastKey?: IDBValidKey }>((resolve, reject) => {
                const tx = db.transaction(STORE_MEMORY_LINKS, 'readwrite');
                const req = tx.objectStore(STORE_MEMORY_LINKS).openCursor(
                    lastKey === undefined ? undefined : IDBKeyRange.lowerBound(lastKey, true),
                );
                let count = 0;
                let updated = 0;
                let key = lastKey;
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) return;
                    const original = cursor.value;
                    const compacted = compactMemoryLink(original);
                    if (compacted !== original) { cursor.update(compacted); updated++; }
                    key = cursor.primaryKey;
                    if (++count < 500) cursor.continue();
                };
                tx.oncomplete = () => resolve({ count, changed: updated, lastKey: key });
                tx.onerror = tx.onabort = () => reject(tx.error || new Error('记忆连接整理未完成'));
            });
            changed += batch.changed;
            scanned += batch.count;
            lastKey = batch.lastKey;
            onProgress?.(changed, scanned);
            if (batch.count < 500) return changed;
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    },
};

// ─── MemoryBatch CRUD ─────────────────────────────────

export const MemoryBatchDB = {
    save: (batch: MemoryBatch) => put<MemoryBatch>(STORE_MEMORY_BATCHES, batch),

    getByCharId: (charId: string) =>
        getAllByIndex<MemoryBatch>(STORE_MEMORY_BATCHES, 'charId', charId),
};

// ─── TopicBox CRUD ────────────────────────────────────

export const TopicBoxDB = {
    save: (box: TopicBox) => put<TopicBox>(STORE_TOPIC_BOXES, box),

    getById: (id: string) => getByKey<TopicBox>(STORE_TOPIC_BOXES, id),

    getByCharId: (charId: string) =>
        getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId),

    /** 获取角色当前 open 的盒子（最多一个） */
    getOpenBox: async (charId: string): Promise<TopicBox | undefined> => {
        const boxes = await getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId);
        return boxes.find(b => b.status === 'open');
    },

    /** 按状态过滤 */
    getByStatus: (charId: string, status: BoxStatus): Promise<TopicBox[]> =>
        getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId)
            .then(boxes => boxes.filter(b => b.status === status)),
};

// ─── EventBox CRUD ────────────────────────────────────

/** 整合期间原料被改、被删或盒子被别的整合更新：这次结果作废，原内容不动。后台压缩据此只记 warn、下轮再试。 */
export class MemoryCommitConflictError extends Error {
    name = 'MemoryCommitConflictError';
}

/**
 * Keep relation audit entries when an older UI snapshot saves an EventBox.
 * IndexedDB serializes readwrite transactions for this store, so the merge always
 * sees the latest committed history instead of trusting a stale component snapshot.
 */
function mergeAuditHistory<T extends { id: string; at: number; undoneAt?: number }>(
    incoming: T[] | undefined, current: T[] | undefined,
): T[] | undefined {
    const byId = new Map<string, T>();
    for (const audit of current || []) byId.set(audit.id, audit);
    for (const audit of incoming || []) {
        const previous = byId.get(audit.id);
        byId.set(audit.id, {
            ...previous,
            ...audit,
            // An older UI snapshot must never make a completed undo active again.
            undoneAt: audit.undoneAt ?? previous?.undoneAt,
        });
    }
    const merged = [...byId.values()].sort((a, b) => a.at - b.at).slice(-100);
    return merged.length ? merged : undefined;
}

function mergeEventBoxAuditHistory(snapshot: EventBox, existing?: EventBox): EventBox {
    if (!existing || existing.charId !== snapshot.charId) return snapshot;
    const relationHistory = mergeAuditHistory(snapshot.relationHistory, existing.relationHistory);
    const membershipHistory = mergeAuditHistory(snapshot.membershipHistory, existing.membershipHistory);
    const restoreHistory = mergeAuditHistory(snapshot.restoreHistory, existing.restoreHistory);
    const staleStructuralSnapshot = snapshot.updatedAt < existing.updatedAt;
    return {
        ...snapshot,
        // A stale editor may still save presentation fields (name/tags), but it
        // cannot resurrect removed members or roll back a newer compression.
        ...(staleStructuralSnapshot ? {
            summaryNodeId: existing.summaryNodeId,
            liveMemoryIds: [...existing.liveMemoryIds],
            archivedMemoryIds: [...existing.archivedMemoryIds],
            compressionCount: existing.compressionCount,
            lastCompressedAt: existing.lastCompressedAt,
            sealed: existing.sealed,
            predecessorBoxId: existing.predecessorBoxId,
            storyScope: existing.storyScope,
            summaryCoveredMemoryIds: existing.summaryCoveredMemoryIds ? [...existing.summaryCoveredMemoryIds] : undefined,
            restoreHistory: existing.restoreHistory ? [...existing.restoreHistory] : undefined,
        } : {}),
        updatedAt: Math.max(snapshot.updatedAt, existing.updatedAt),
        ...(relationHistory ? { relationHistory } : {}),
        ...(membershipHistory ? { membershipHistory } : {}),
        ...(restoreHistory ? { restoreHistory } : {}),
    };
}

function sameMemoryStoryScope(a?: MemoryStoryScope, b?: MemoryStoryScope): boolean {
    if (!a || !b) return !a && !b;
    return a.storyId === b.storyId && a.generationId === b.generationId && a.branchId === b.branchId;
}

async function saveEventBoxesPreservingRelationHistory(boxes: EventBox[]): Promise<void> {
    if (!boxes.length) return;
    const uniqueBoxes = [...new Map(boxes.map(box => [box.id, box])).values()];
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_EVENT_BOXES, 'readwrite');
        const store = tx.objectStore(STORE_EVENT_BOXES);
        let failure: unknown;
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(failure || tx.error);
        tx.onabort = () => reject(failure || tx.error || new Error('事件盒保存失败'));
        for (const box of uniqueBoxes) {
            const request = store.get(box.id);
            request.onsuccess = () => {
                store.put(mergeEventBoxAuditHistory(box, request.result as EventBox | undefined));
            };
            request.onerror = () => {
                failure = request.error || new Error('读取事件盒历史失败');
                tx.abort();
            };
        }
    });
}

export const EventBoxDB = {
    /**
     * Summary/vector, member flags and box lists commit together (manual regeneration and automatic compression).
     * `previousSummary`: the old summary the LLM was fed (incremental compression). If it was edited or deleted meanwhile, abort.
     */
    commitRegeneration: async (
        snapshot: EventBox,
        sources: MemoryNode[],
        entry: { node: MemoryNode; vector: MemoryVector },
        name: string,
        now: number,
        previousSummary?: MemoryNode,
        staleLiveIds: string[] = [],
        staleArchivedIds: string[] = [],
    ): Promise<{ box: EventBox; archived: MemoryNode[] }> => {
        const db = await openDB();
        const committed = await new Promise<{ box: EventBox; archived: MemoryNode[] }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], 'readwrite');
            let failure: unknown;
            let result: { box: EventBox; archived: MemoryNode[] };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('整合保存失败，原内容已保留'));
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const boxRequest = boxes.get(snapshot.id);
            const reads = sources.map(source => nodes.get(source.id));
            const summaryRequest = previousSummary ? nodes.get(previousSummary.id) : null;
            const staleMemberIds = [...new Set([...staleLiveIds, ...staleArchivedIds])];
            const staleReads = staleMemberIds.map(id => nodes.get(id));
            let pending = reads.length + staleReads.length + 1 + (summaryRequest ? 1 : 0);
            const finish = () => {
                if (--pending) return;
                try {
                    const fresh = boxRequest.result as EventBox | undefined;
                    if (!fresh || fresh.charId !== snapshot.charId) throw new MemoryCommitConflictError('事件盒已删除，整合未保存');
                    if (fresh.summaryNodeId !== snapshot.summaryNodeId || fresh.lastCompressedAt !== snapshot.lastCompressedAt) {
                        throw new MemoryCommitConflictError('事件盒已被其他整合更新，请重新整合');
                    }
                    const members = new Set([...fresh.archivedMemoryIds, ...fresh.liveMemoryIds]);
                    const current = reads.map(read => read.result as MemoryNode | undefined);
                    if (!sources.length || current.some((node, i) => !node || node.supersededAt || node.isBoxSummary
                        || !members.has(node.id) || memoryEditKey(node) !== memoryEditKey(sources[i]))) {
                        throw new MemoryCommitConflictError('原始记忆已被修改、移出或删除，请重新整合；原总结已保留');
                    }
                    const summaryNow = summaryRequest?.result as MemoryNode | undefined;
                    if (previousSummary && (!summaryNow || summaryNow.supersededAt || memoryEditKey(summaryNow) !== memoryEditKey(previousSummary))) {
                        throw new MemoryCommitConflictError('原总结已被修改或删除，本次整合未保存');
                    }
                    const included = new Set(sources.map(source => source.id));
                    // Live-pool ids the caller skipped (node missing or already archived): drop the missing ones and
                    // retire the archived ones, otherwise they pin the pool above the compression threshold forever.
                    // Re-read here so a node restored or re-added meanwhile stays live.
                    const dropped = new Set<string>();
                    const retired: string[] = [];
                    staleMemberIds.forEach((id, i) => {
                        if (included.has(id) || (!fresh.liveMemoryIds.includes(id) && !fresh.archivedMemoryIds.includes(id))) return;
                        const node = staleReads[i].result as MemoryNode | undefined;
                        if (!node || node.supersededAt || node.isBoxSummary || (node.eventBoxId && node.eventBoxId !== snapshot.id)) {
                            dropped.add(id);
                        } else if (fresh.liveMemoryIds.includes(id) && node.archived && (!node.eventBoxId || node.eventBoxId === snapshot.id)) {
                            dropped.add(id);
                            retired.push(id);
                        }
                    });
                    const archived = current.map(node => ({ ...node!, archived: true }));
                    const hasNewArchive = current.some(node => !node!.archived) || fresh.liveMemoryIds.some(id => included.has(id));
                    const archivedMemoryIds = [...new Set([
                        ...fresh.archivedMemoryIds.filter(id => !dropped.has(id)), ...included, ...retired,
                    ])];
                    // Keep previous summary coverage (including revived members), then add exactly
                    // the sources used by this regeneration. Late arrivals are intentionally excluded.
                    const previouslyCovered = fresh.summaryCoveredMemoryIds
                        ?? (fresh.summaryNodeId ? fresh.archivedMemoryIds : []);
                    const previouslySummarizedStale = fresh.summaryNodeId ? retired : [];
                    const summaryCoveredMemoryIds = [...new Set([
                        ...previouslyCovered.filter(id => !dropped.has(id)), ...included, ...previouslySummarizedStale,
                    ])];
                    const box: EventBox = {
                        ...fresh, name, tags: entry.node.tags, summaryNodeId: entry.node.id,
                        // Members added while the API was running were not summarized: leave them live.
                        liveMemoryIds: fresh.liveMemoryIds.filter(id => !included.has(id) && !dropped.has(id)),
                        archivedMemoryIds,
                        summaryCoveredMemoryIds,
                        compressionCount: fresh.compressionCount + (hasNewArchive ? 1 : 0),
                        sealed: fresh.sealed || archivedMemoryIds.length >= EVENT_BOX_SEAL_THRESHOLD,
                        updatedAt: now, lastCompressedAt: now,
                    };
                    for (const node of archived) nodes.put(withMemorySourceDependencyKeys(node));
                    nodes.put(withMemorySourceDependencyKeys(entry.node));
                    tx.objectStore(STORE_MEMORY_VECTORS).put({ ...entry.vector, vector: vecForStorage(entry.vector.vector) });
                    boxes.put(box);
                    result = { box, archived };
                } catch (error) { failure = error; tx.abort(); }
            };
            boxRequest.onsuccess = finish;
            if (summaryRequest) summaryRequest.onsuccess = finish;
            for (const read of [...reads, ...staleReads]) read.onsuccess = finish;
        });
        bm25Index.onNodesSaved([...committed.archived, entry.node]);
        for (const node of committed.archived) syncNodeMetadataToRemote(node);
        notifyMemoryNodesChanged(snapshot.charId);
        return committed;
    },
    /**
     * Move one ordinary member memory to another EventBox, or detach it from its
     * current EventBox. The box lists, node flags and audit are one IDB transaction.
     * Story/generation/branch scope is never widened by a manual edit.
     */
    /**
     * Create a new EventBox from explicitly selected unboxed MemoryNodes.
     * The entire selection is validated and committed in one IDB transaction.
     * Every attachment receives an undo record; unclassified nodes are never
     * assigned a Story scope merely because their content or tags look similar.
     */
    createFromUnboxedMembers: async (
        charId: string,
        memoryNodeIds: string[],
        name?: string,
        tags?: string[],
    ): Promise<{ changed: boolean; targetBox?: EventBox; auditIds: string[] }> => {
        const ids = [...new Set((memoryNodeIds || []).filter(id => typeof id === 'string' && id.trim()))];
        if (!charId.trim() || ids.length === 0) throw new Error('请选择至少一条未归盒记忆');
        if (ids.length > EVENT_BOX_LIVE_HARD_CAP) {
            throw new Error(`一次最多整理 ${EVENT_BOX_LIVE_HARD_CAP} 条未归盒记忆，请分批处理`);
        }
        const db = await openDB();
        let committedNodes: MemoryNode[] = [];
        let targetBox: EventBox | undefined;
        const auditIds: string[] = [];
        const result = await new Promise<{ changed: boolean; targetBox?: EventBox; auditIds: string[] }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxesStore = tx.objectStore(STORE_EVENT_BOXES);
            const nodesStore = tx.objectStore(STORE_MEMORY_NODES);
            const allBoxesRequest = boxesStore.getAll();
            const nodeRequests = ids.map(id => nodesStore.get(id));
            let allBoxes: EventBox[] = [];
            let boxesLoaded = false;
            const loadedNodes: Array<MemoryNode | undefined> = new Array(ids.length);
            let pendingNodes = ids.length;
            let finished = false;
            let failure: unknown;
            let value: { changed: boolean; targetBox?: EventBox; auditIds: string[] } = { changed: false, auditIds: [] };
            tx.oncomplete = () => resolve(value);
            tx.onerror = () => reject(failure || tx.error || new Error('未归盒整理事务失败'));
            tx.onabort = () => reject(failure || tx.error || new Error('未归盒整理已回滚，原始记忆保持不变'));

            const commit = () => {
                if (finished || !boxesLoaded || pendingNodes !== 0) return;
                finished = true;
                try {
                    const members = loadedNodes as MemoryNode[];
                    if (members.some(node => !node || node.charId !== charId || node.supersededAt
                        || node.archived || node.isBoxSummary || node.eventBoxId)) {
                        throw new Error('所选记录中存在已失效、已归档、已归盒或不属于当前角色的记忆；未执行整理');
                    }

                    const membershipCounts = new Map<string, number>();
                    for (const box of allBoxes) {
                        for (const id of [
                            ...box.liveMemoryIds,
                            ...box.archivedMemoryIds,
                            ...(box.summaryNodeId ? [box.summaryNodeId] : []),
                        ]) membershipCounts.set(id, (membershipCounts.get(id) || 0) + 1);
                    }
                    if (members.some(node => (membershipCounts.get(node.id) || 0) !== 0)) {
                        throw new Error('部分记忆已经出现在事件盒成员列表中，但节点指针缺失；请先核对成员索引，不能当作未归盒记录处理');
                    }

                    const scopeKey = (node: MemoryNode): string | undefined => {
                        const scopes = getMemoryNodeStoryScopes(node);
                        if (scopes.length > 1) return undefined;
                        if (scopes.length === 1) {
                            const scope = scopes[0];
                            return JSON.stringify([scope.storyId, scope.generationId || '', scope.branchId]);
                        }
                        return 'unclassified';
                    };
                    const firstScopeKey = scopeKey(members[0]);
                    if (!firstScopeKey || members.some(node => scopeKey(node) !== firstScopeKey)) {
                        throw new Error('所选记忆包含相互冲突或不同的故事/世代/分支来源，请分组后分别整理');
                    }
                    const confirmedScope = members[0].storyScope;
                    if (confirmedScope && members.some(node => !sameMemoryStoryScope(node.storyScope, confirmedScope))) {
                        throw new Error('所选记忆的确认剧情范围不一致，未执行整理');
                    }

                    const now = Date.now();
                    const id = `eb_${now}_${Math.random().toString(36).slice(2, 8)}`;
                    const boxName = (name || '').replace(/\s+/g, ' ').trim().slice(0, 100)
                        || `整理后的事件（${members.length} 条）`;
                    const boxTags = Array.isArray(tags)
                        ? [...new Set(tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))].slice(0, 20)
                        : [...new Set(members.flatMap(node => node.tags || []).filter(Boolean))].slice(0, 20);
                    const created: EventBox = {
                        id,
                        charId,
                        ...(confirmedScope ? { storyScope: { ...confirmedScope } } : {}),
                        name: boxName,
                        tags: boxTags,
                        summaryNodeId: null,
                        liveMemoryIds: [],
                        archivedMemoryIds: [],
                        compressionCount: 0,
                        createdAt: now,
                        updatedAt: now,
                        lastCompressedAt: null,
                        sealed: false,
                        membershipHistory: [],
                    };
                    let at = Math.max(now, ...members.map(node => node.lastAccessedAt || 0));
                    const groupId = `attach_${at}_${Math.random().toString(36).slice(2, 8)}`;
                    committedNodes = [];

                    for (let index = 0; index < members.length; index++) {
                        const node = members[index];
                        const targetWasSealed = Boolean(created.sealed);
                        created.liveMemoryIds.push(node.id);
                        created.sealed = created.liveMemoryIds.length >= EVENT_BOX_SEAL_THRESHOLD
                            || created.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP;
                        at = Math.max(Date.now(), at + 1);
                        const audit: MemoryMembershipAudit = {
                            id: `mma_${at}_${Math.random().toString(36).slice(2, 9)}`,
                            at,
                            action: 'attach',
                            operationGroupId: groupId,
                            sourceBoxId: id,
                            targetBoxId: null,
                            memoryNodeId: node.id,
                            sourceCollection: 'unboxed',
                            sourceIndex: index,
                            previousArchived: node.archived,
                            sourceWasSealed: false,
                            sourceLiveMemoryIdsAfterMove: [],
                            sourceArchivedMemoryIdsAfterMove: [],
                            targetWasSealed,
                            targetSealedAfterMove: Boolean(created.sealed),
                            targetLiveMemoryIdsAfterMove: [...created.liveMemoryIds],
                            targetArchivedMemoryIdsAfterMove: [],
                        };
                        created.membershipHistory = [...(created.membershipHistory || []), audit];
                        auditIds.push(audit.id);
                        committedNodes.push({ ...node, eventBoxId: id, archived: false });
                    }

                    created.updatedAt = at;
                    boxesStore.add(created);
                    for (const node of committedNodes) nodesStore.put(withMemorySourceDependencyKeys(node));
                    targetBox = created;
                    value = { changed: true, targetBox: created, auditIds: [...auditIds] };
                } catch (error) {
                    failure = error;
                    tx.abort();
                }
            };

            allBoxesRequest.onsuccess = () => {
                allBoxes = allBoxesRequest.result as EventBox[];
                boxesLoaded = true;
                commit();
            };
            allBoxesRequest.onerror = () => {
                failure = allBoxesRequest.error || new Error('读取事件盒索引失败');
                tx.abort();
            };
            nodeRequests.forEach((request, index) => {
                request.onsuccess = () => {
                    loadedNodes[index] = request.result as MemoryNode | undefined;
                    pendingNodes -= 1;
                    commit();
                };
                request.onerror = () => {
                    failure = request.error || new Error('读取待归盒记忆失败');
                    tx.abort();
                };
            });
        });

        if (result.changed && targetBox) {
            bm25Index.onNodesSaved(committedNodes);
            for (const node of committedNodes) syncNodeMetadataToRemote(node);
            notifyMemoryNodesChanged(charId);
        }
        return result;
    },

    restoreAndSplitMembers: async (
        charId: string,
        sourceBoxId: string,
        groups: EventBoxSemanticSplitGroup[],
        expectedSnapshot: EventBoxSplitSnapshot,
        now = Date.now(),
    ): Promise<{
        changed: boolean;
        sourceBox?: EventBox;
        targetBoxes: EventBox[];
        auditId?: string;
        invalidatedDerivedMemoryIds: string[];
        invalidationError?: string;
    }> => {
        if (!charId.trim() || !sourceBoxId.trim() || !Number.isFinite(now) || now < 0) {
            throw new Error('恢复与拆分参数无效');
        }
        if (!expectedSnapshot || !Array.isArray(expectedSnapshot.memberIds)
            || expectedSnapshot.memberIds.length < 2 || !expectedSnapshot.snapshot) {
            throw new Error('缺少完整的事件盒快照，请重新分析');
        }
        if (!Array.isArray(groups) || groups.length < 2
            || groups.some(group => group.uncertain || !group.label?.trim()
                || !Array.isArray(group.memoryNodeIds) || group.memoryNodeIds.length === 0
                || group.memoryNodeIds.length > EVENT_BOX_LIVE_HARD_CAP)) {
            throw new Error(\`必须先得到完整、无待定成员的分组；每组最多 \${EVENT_BOX_LIVE_HARD_CAP} 条\`);
        }
        const expectedIds = [...expectedSnapshot.memberIds];
        if (new Set(expectedIds).size !== expectedIds.length) throw new Error('事件盒快照包含重复成员');
        const groupedIds = groups.flatMap(group => group.memoryNodeIds);
        if (new Set(groupedIds).size !== groupedIds.length
            || groupedIds.length !== expectedIds.length
            || expectedIds.some(id => !groupedIds.includes(id))
            || groupedIds.some(id => !expectedIds.includes(id))) {
            throw new Error('拆分分组必须把事件盒全部原始成员不重不漏地分配一次');
        }

        const db = await openDB();
        let sourceBox: EventBox | undefined;
        let targetBoxes: EventBox[] = [];
        let committedNodes: MemoryNode[] = [];
        let supersededSummary: MemoryNode | undefined;
        let auditId: string | undefined;
        const result = await new Promise<{ changed: boolean; sourceBox?: EventBox; targetBoxes: EventBox[]; auditId?: string }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxesStore = tx.objectStore(STORE_EVENT_BOXES);
            const nodesStore = tx.objectStore(STORE_MEMORY_NODES);
            let source: EventBox | undefined;
            let loadedNodes = new Map<string, MemoryNode | undefined>();
            let sourceLoaded = false;
            let pendingNodes = 0;
            let finished = false;
            let failure: unknown;
            let value: { changed: boolean; sourceBox?: EventBox; targetBoxes: EventBox[]; auditId?: string } = {
                changed: false, targetBoxes: [],
            };
            tx.oncomplete = () => resolve(value);
            tx.onerror = () => reject(failure || tx.error || new Error('恢复并拆分事件盒事务失败'));
            tx.onabort = () => reject(failure || tx.error || new Error('恢复并拆分已回滚，原始事件盒保持不变'));

            const commit = () => {
                if (finished || !sourceLoaded || pendingNodes !== 0) return;
                finished = true;
                try {
                    if (!source || source.charId !== charId) throw new Error('来源事件盒不存在或不属于当前角色');
                    const currentIds = [...source.liveMemoryIds, ...source.archivedMemoryIds];
                    if (new Set(currentIds).size !== currentIds.length
                        || JSON.stringify([...currentIds].sort()) !== JSON.stringify([...expectedIds].sort())) {
                        throw new Error('事件盒成员列表已变化，请重新分析后再恢复拆分');
                    }
                    const members = expectedIds.map(id => loadedNodes.get(id));
                    if (members.some((node): node is undefined => !node)) {
                        throw new Error('部分原始成员已不存在，请先修复成员索引');
                    }
                    const memberRows = members as MemoryNode[];
                    const currentSnapshot = buildEventBoxSplitSnapshot(source, memberRows);
                    if (currentSnapshot.snapshot !== expectedSnapshot.snapshot
                        || JSON.stringify([...currentSnapshot.memberIds].sort()) !== JSON.stringify([...expectedIds].sort())) {
                        throw new Error('事件盒或成员内容已变化，AI 分组建议已过期；请重新分析');
                    }

                    const summaryNode = source.summaryNodeId ? loadedNodes.get(source.summaryNodeId) : undefined;
                    if (source.summaryNodeId && (!summaryNode || summaryNode.charId !== charId
                        || !summaryNode.isBoxSummary || summaryNode.supersededAt
                        || (summaryNode.eventBoxId && summaryNode.eventBoxId !== sourceBoxId))) {
                        throw new Error('当前摘要节点缺失、已失效或归属不一致；未执行恢复拆分');
                    }
                    const liveIds = [...source.liveMemoryIds];
                    const archivedIds = [...source.archivedMemoryIds];
                    const liveSet = new Set(liveIds);
                    const archivedSet = new Set(archivedIds);
                    const coveredSet = new Set(source.summaryCoveredMemoryIds || []);
                    if ([...coveredSet].some(id => !expectedIds.includes(id))) {
                        throw new Error('摘要覆盖列表包含不属于当前事件盒的成员；请先修复索引');
                    }
                    for (const node of memberRows) {
                        if (node.charId !== charId || node.supersededAt || node.isBoxSummary
                            || node.id === source.summaryNodeId || (node.eventBoxId && node.eventBoxId !== sourceBoxId)) {
                            throw new Error('原始成员中存在已失效、已归盒到其他事件或不属于当前角色的记录');
                        }
                        const inLive = liveSet.has(node.id);
                        const inArchived = archivedSet.has(node.id);
                        if (inLive === inArchived
                            || (inLive && node.archived === true)
                            || (inArchived && node.archived === false)) {
                            throw new Error('成员归属或归档状态与事件盒列表不一致；未执行恢复拆分');
                        }
                    }

                    const scopeKeyFromScope = (scope: MemoryStoryScope): string =>
                        JSON.stringify([scope.storyId, scope.generationId || '', scope.branchId]);
                    const resolveNodeScopeKey = (node: MemoryNode): string | undefined => {
                        const keys = new Set<string>();
                        if (node.storyScope) keys.add(scopeKeyFromScope(node.storyScope));
                        for (const ref of node.sourceRefs || []) {
                            if (ref.kind !== 'story_theater' || !ref.storyId || !ref.branchId) continue;
                            keys.add(JSON.stringify([ref.storyId, ref.generationId || '', ref.branchId]));
                        }
                        return keys.size > 1 ? undefined : [...keys][0] || 'unclassified';
                    };
                    const resolveGroupStoryScope = (groupNodes: MemoryNode[], groupScopeKey: string): MemoryStoryScope | undefined => {
                        const explicitScopes = groupNodes.map(node => node.storyScope).filter(
                            (scope): scope is MemoryStoryScope => Boolean(scope),
                        );
                        if (explicitScopes.length > 0) {
                            const first = explicitScopes[0];
                            if (explicitScopes.some(scope => !sameMemoryStoryScope(scope, first))
                                || scopeKeyFromScope(first) !== groupScopeKey) return undefined;
                            return { ...first };
                        }
                        if (source.storyScope && scopeKeyFromScope(source.storyScope) === groupScopeKey) {
                            return { ...source.storyScope };
                        }
                        return undefined;
                    };
                    const groupRows = groups.map(group => {
                        const rows = group.memoryNodeIds.map(id => memberRows.find(node => node.id === id)!);
                        const groupScopeKey = resolveNodeScopeKey(rows[0]);
                        if (!groupScopeKey || rows.some(node => resolveNodeScopeKey(node) !== groupScopeKey)) {
                            throw new Error(\`“\${group.label}”包含不同或冲突的剧情范围，不能合并成一个新事件盒\`);
                        }
                        return {
                            group,
                            rows,
                            storyScope: resolveGroupStoryScope(rows, groupScopeKey),
                        };
                    });

                    const operationAt = Math.max(now, source.updatedAt + 1);
                    const operationGroupId = \`restore_split_\${operationAt}_\${Math.random().toString(36).slice(2, 8)}\`;
                    const makeBoxName = (label: string) =>
                        \`\${source!.name} · \${label.trim()}\`.replace(/\s+/g, ' ').slice(0, 100);
                    const makeGroupTags = (rows: MemoryNode[]) => {
                        const shared = source!.tags.filter(tag => rows.every(node => (node.tags || []).includes(tag)));
                        return [...new Set([...shared, ...rows.flatMap(node => node.tags || [])])].filter(Boolean).slice(0, 20);
                    };
                    const makeSealed = (count: number) =>
                        count >= EVENT_BOX_SEAL_THRESHOLD || count >= EVENT_BOX_LIVE_HARD_CAP;
                    const groupBoxIds = groupRows.map((_, index) => index === 0
                        ? sourceBoxId
                        : \`eb_\${operationAt}_\${index}_\${Math.random().toString(36).slice(2, 7)}\`);
                    const firstGroup = groupRows[0];
                    const postSourceName = makeBoxName(firstGroup.group.label);
                    const postSourceTags = makeGroupTags(firstGroup.rows);
                    const postSourceSealed = makeSealed(firstGroup.rows.length);
                    const postSourceLiveMemoryIds = [...firstGroup.group.memoryNodeIds];
                    let auditAt = operationAt;
                    const membershipHistory = [...(source.membershipHistory || [])];
                    const createdTargets: EventBox[] = [];
                    const movedNodes: MemoryNode[] = [];
                    const originalLiveIndex = new Map(liveIds.map((id, index) => [id, index]));
                    const originalArchivedIndex = new Map(archivedIds.map((id, index) => [id, index]));

                    for (let groupIndex = 1; groupIndex < groupRows.length; groupIndex++) {
                        const entry = groupRows[groupIndex];
                        const targetId = groupBoxIds[groupIndex];
                        const targetName = makeBoxName(entry.group.label);
                        const targetTags = makeGroupTags(entry.rows);
                        const targetSealed = makeSealed(entry.rows.length);
                        const target: EventBox = {
                            id: targetId,
                            charId,
                            ...(entry.storyScope ? { storyScope: { ...entry.storyScope } } : {}),
                            name: targetName,
                            tags: targetTags,
                            summaryNodeId: null,
                            summaryCoveredMemoryIds: [],
                            liveMemoryIds: [...entry.group.memoryNodeIds],
                            archivedMemoryIds: [],
                            compressionCount: 0,
                            createdAt: operationAt,
                            updatedAt: operationAt,
                            lastCompressedAt: null,
                            splitFromBoxId: sourceBoxId,
                            sealed: targetSealed,
                            membershipHistory: [],
                        };
                        for (const node of entry.rows) {
                            const sourceCollection: 'live' | 'archived' = originalLiveIndex.has(node.id) ? 'live' : 'archived';
                            const sourceIndex = sourceCollection === 'live'
                                ? originalLiveIndex.get(node.id)!
                                : originalArchivedIndex.get(node.id)!;
                            auditAt = Math.max(Date.now(), auditAt + 1);
                            const membershipAudit: MemoryMembershipAudit = {
                                id: \`mma_\${auditAt}_\${Math.random().toString(36).slice(2, 9)}\`,
                                at: auditAt,
                                action: 'split',
                                operationGroupId,
                                sourceBoxId,
                                targetBoxId: targetId,
                                targetCollection: 'live',
                                memoryNodeId: node.id,
                                sourceCollection,
                                sourceIndex,
                                ...(node.archived !== undefined ? { previousArchived: node.archived } : {}),
                                sourceWasSealed: Boolean(source.sealed),
                                sourceLiveMemoryIdsAfterMove: postSourceLiveMemoryIds,
                                sourceArchivedMemoryIdsAfterMove: [],
                                targetWasSealed: false,
                                targetSealedAfterMove: targetSealed,
                                targetLiveMemoryIdsAfterMove: [...entry.group.memoryNodeIds],
                                targetArchivedMemoryIdsAfterMove: [],
                            };
                            membershipHistory.push(membershipAudit);
                            target.membershipHistory = [...(target.membershipHistory || []), membershipAudit];
                            movedNodes.push({ ...node, eventBoxId: targetId, archived: false });
                        }
                        target.updatedAt = auditAt;
                        createdTargets.push(target);
                    }

                    const finalAt = auditAt;
                    const postTargetGroups = createdTargets.map(target => ({
                        boxId: target.id,
                        memberIds: [...target.liveMemoryIds],
                        name: target.name,
                        tags: [...target.tags],
                        ...(target.storyScope ? { storyScope: { ...target.storyScope } } : {}),
                        sealed: Boolean(target.sealed),
                        updatedAt: target.updatedAt,
                    }));
                    const restoreAudit: EventBoxRestoreAudit = {
                        id: \`er_\${finalAt}_\${Math.random().toString(36).slice(2, 8)}\`,
                        at: finalAt,
                        action: 'restore_and_split',
                        operationGroupId,
                        previousSummaryNodeId: source.summaryNodeId || null,
                        previousSummaryCoveredMemoryIds: source.summaryCoveredMemoryIds === undefined
                            ? null : [...source.summaryCoveredMemoryIds],
                        previousLiveMemoryIds: [...liveIds],
                        previousArchivedMemoryIds: [...archivedIds],
                        previousSealed: Boolean(source.sealed),
                        previousName: source.name,
                        previousTags: [...source.tags],
                        ...(source.storyScope ? { previousStoryScope: { ...source.storyScope } } : {}),
                        previousCompressionCount: source.compressionCount,
                        previousLastCompressedAt: source.lastCompressedAt ?? null,
                        ...(summaryNode ? {
                            previousSummaryNodeArchived: summaryNode.archived,
                            previousSummaryNodeSupersededAt: summaryNode.supersededAt,
                            previousSummaryNodeUpdatedAt: summaryNode.updatedAt,
                            postSummaryNodeUpdatedAt: finalAt,
                        } : {}),
                        postSourceLiveMemoryIds,
                        postSourceArchivedMemoryIds: [],
                        postSourceName,
                        postSourceTags,
                        ...(firstGroup.storyScope ? { postSourceStoryScope: { ...firstGroup.storyScope } } : {}),
                        postSourceSealed,
                        postSourceUpdatedAt: finalAt,
                        createdTargetBoxIds: createdTargets.map(target => target.id),
                        postTargetGroups,
                    };
                    const updatedSource: EventBox = {
                        ...source,
                        name: postSourceName,
                        tags: postSourceTags,
                        storyScope: firstGroup.storyScope ? { ...firstGroup.storyScope } : undefined,
                        summaryNodeId: null,
                        summaryCoveredMemoryIds: [],
                        liveMemoryIds: postSourceLiveMemoryIds,
                        archivedMemoryIds: [],
                        compressionCount: 0,
                        lastCompressedAt: null,
                        sealed: postSourceSealed,
                        membershipHistory: membershipHistory.slice(-100),
                        restoreHistory: [...(source.restoreHistory || []), restoreAudit].slice(-50),
                        updatedAt: finalAt,
                    };
                    const sourceRows = firstGroup.rows.map(node => ({ ...node, eventBoxId: sourceBoxId, archived: false }));
                    committedNodes = [...sourceRows, ...movedNodes];
                    sourceBox = updatedSource;
                    targetBoxes = createdTargets;
                    supersededSummary = summaryNode ? {
                        ...summaryNode,
                        archived: true,
                        supersededAt: finalAt,
                        updatedAt: finalAt,
                    } : undefined;
                    boxesStore.put(updatedSource);
                    createdTargets.forEach(target => boxesStore.add(target));
                    committedNodes.forEach(node => nodesStore.put(withMemorySourceDependencyKeys(node)));
                    if (supersededSummary) nodesStore.put(withMemorySourceDependencyKeys(supersededSummary));
                    auditId = restoreAudit.id;
                    value = { changed: true, sourceBox: updatedSource, targetBoxes: createdTargets, auditId };
                } catch (error) {
                    failure = error;
                    try { tx.abort(); } catch { /* transaction may already be aborting */ }
                }
            };

            const sourceRequest = boxesStore.get(sourceBoxId);
            sourceRequest.onsuccess = () => {
                source = sourceRequest.result as EventBox | undefined;
                sourceLoaded = true;
                if (!source || source.charId !== charId) {
                    failure = new Error('来源事件盒不存在或不属于当前角色');
                    tx.abort();
                    return;
                }
                const readIds = [...new Set([...expectedIds, ...(source.summaryNodeId ? [source.summaryNodeId] : [])])];
                pendingNodes = readIds.length;
                if (pendingNodes === 0) { commit(); return; }
                readIds.forEach(id => {
                    const request = nodesStore.get(id);
                    request.onsuccess = () => {
                        loadedNodes.set(id, request.result as MemoryNode | undefined);
                        pendingNodes--;
                        commit();
                    };
                    request.onerror = () => {
                        failure = request.error || new Error('读取事件盒成员失败');
                        tx.abort();
                    };
                });
            };
            sourceRequest.onerror = () => {
                failure = sourceRequest.error || new Error('读取来源事件盒失败');
                tx.abort();
            };
        });

        let invalidatedDerivedMemoryIds: string[] = [];
        let invalidationError: string | undefined;
        if (result.changed && sourceBox) {
            bm25Index.onNodesSaved(committedNodes);
            if (supersededSummary) {
                bm25Index.onNodeDeleted(supersededSummary.id);
                syncNodeMetadataToRemote(supersededSummary);
                try {
                    invalidatedDerivedMemoryIds = await MemoryNodeDB.supersedeDescendantsBySourceIds(
                        [supersededSummary.id], supersededSummary.supersededAt || now,
                    );
                    if (auditId) {
                        const auditDb = await openDB();
                        await new Promise<void>((resolve, reject) => {
                            const tx = auditDb.transaction(STORE_EVENT_BOXES, 'readwrite');
                            const store = tx.objectStore(STORE_EVENT_BOXES);
                            const request = store.get(sourceBoxId);
                            request.onsuccess = () => {
                                const current = request.result as EventBox | undefined;
                                if (current) {
                                    const history = [...(current.restoreHistory || [])];
                                    const index = history.findIndex(item => item.id === auditId);
                                    if (index >= 0) history[index] = { ...history[index], invalidatedDerivedMemoryIds };
                                    store.put({ ...current, restoreHistory: history });
                                }
                            };
                            tx.oncomplete = () => resolve();
                            tx.onerror = () => reject(tx.error || new Error('保存派生失效审计失败'));
                            tx.onabort = () => reject(tx.error || new Error('保存派生失效审计已回滚'));
                        });
                    }
                } catch (error) {
                    invalidationError = error instanceof Error ? error.message : '派生记忆失效传播失败';
                }
            }
            committedNodes.forEach(syncNodeMetadataToRemote);
            notifyMemoryNodesChanged(charId);
        }
        return {
            ...result,
            invalidatedDerivedMemoryIds,
            ...(invalidationError ? { invalidationError } : {}),
        };
    },

    undoRestoreAndSplit: async (
        charId: string,
        sourceBoxId: string,
        auditId: string,
        now = Date.now(),
    ): Promise<{ changed: boolean; restoredMemberCount: number; reactivatedSummary: boolean }> => {
        if (!charId.trim() || !sourceBoxId.trim() || !auditId.trim() || !Number.isFinite(now) || now < 0) {
            throw new Error('撤销恢复拆分参数无效');
        }
        const db = await openDB();
        let restoredNodes: MemoryNode[] = [];
        let restoredSummary: MemoryNode | undefined;
        const result = await new Promise<{ changed: boolean; restoredMemberCount: number; reactivatedSummary: boolean }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxesStore = tx.objectStore(STORE_EVENT_BOXES);
            const nodesStore = tx.objectStore(STORE_MEMORY_NODES);
            let source: EventBox | undefined;
            let audit: EventBoxRestoreAudit | undefined;
            let loadedTargets: Array<EventBox | undefined> = [];
            let loadedNodes = new Map<string, MemoryNode | undefined>();
            let pending = 0;
            let sourceLoaded = false;
            let failure: unknown;
            let finished = false;
            let value = { changed: false, restoredMemberCount: 0, reactivatedSummary: false };
            tx.oncomplete = () => resolve(value);
            tx.onerror = () => reject(failure || tx.error || new Error('撤销恢复拆分事务失败'));
            tx.onabort = () => reject(failure || tx.error || new Error('撤销恢复拆分已回滚'));

            const commit = () => {
                if (finished || !sourceLoaded || pending !== 0 || !source || !audit) return;
                finished = true;
                try {
                    if (audit.undoneAt) throw new Error('这次恢复拆分已经撤销');
                    const sameIds = (left: string[], right: string[]) =>
                        JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
                    if (source.charId !== charId
                        || !sameIds(source.liveMemoryIds, audit.postSourceLiveMemoryIds)
                        || !sameIds(source.archivedMemoryIds, audit.postSourceArchivedMemoryIds)
                        || source.summaryNodeId
                        || (source.summaryCoveredMemoryIds || []).length > 0
                        || source.name !== audit.postSourceName
                        || JSON.stringify(source.tags) !== JSON.stringify(audit.postSourceTags)
                        || !sameMemoryStoryScope(source.storyScope, audit.postSourceStoryScope)
                        || Boolean(source.sealed) !== audit.postSourceSealed
                        || source.updatedAt !== audit.postSourceUpdatedAt) {
                        throw new Error('来源事件盒在拆分后又发生变化，不能安全撤销；请先检查当前关系');
                    }
                    const targetById = new Map(loadedTargets.filter((box): box is EventBox => Boolean(box)).map(box => [box.id, box]));
                    if (targetById.size !== audit.postTargetGroups.length) {
                        throw new Error('部分拆分目标盒已不存在，不能安全撤销');
                    }
                    for (const group of audit.postTargetGroups) {
                        const target = targetById.get(group.boxId);
                        if (!target || target.charId !== charId
                            || !sameIds(target.liveMemoryIds, group.memberIds)
                            || target.archivedMemoryIds.length > 0 || target.summaryNodeId
                            || (target.summaryCoveredMemoryIds || []).length > 0
                            || target.name !== group.name || JSON.stringify(target.tags) !== JSON.stringify(group.tags)
                            || !sameMemoryStoryScope(target.storyScope, group.storyScope)
                            || Boolean(target.sealed) !== group.sealed || target.updatedAt !== group.updatedAt) {
                            throw new Error('拆分目标盒已被编辑或移动，不能安全撤销');
                        }
                    }
                    const assignment = new Map<string, string>();
                    audit.postSourceLiveMemoryIds.forEach(id => assignment.set(id, sourceBoxId));
                    for (const group of audit.postTargetGroups) {
                        for (const id of group.memberIds) {
                            if (assignment.has(id)) throw new Error('恢复审计中存在重复成员分配');
                            assignment.set(id, group.boxId);
                        }
                    }
                    const originalIds = [...audit.previousLiveMemoryIds, ...audit.previousArchivedMemoryIds];
                    if (assignment.size !== originalIds.length || originalIds.some(id => !assignment.has(id))) {
                        throw new Error('恢复审计无法完整还原原始成员集合');
                    }
                    const memberRows = originalIds.map(id => loadedNodes.get(id));
                    if (memberRows.some((node): node is undefined => !node)) {
                        throw new Error('部分原始成员已不存在，不能安全撤销');
                    }
                    for (const node of memberRows as MemoryNode[]) {
                        if (node.charId !== charId || node.supersededAt || node.isBoxSummary
                            || node.archived !== false || node.eventBoxId !== assignment.get(node.id)) {
                            throw new Error('拆分后的成员归属或状态已变化，不能安全撤销');
                        }
                    }
                    const summaryNode = audit.previousSummaryNodeId
                        ? loadedNodes.get(audit.previousSummaryNodeId)
                        : undefined;
                    if (audit.previousSummaryNodeId && (!summaryNode || summaryNode.charId !== charId
                        || !summaryNode.isBoxSummary || summaryNode.supersededAt !== audit.at
                        || summaryNode.updatedAt !== audit.postSummaryNodeUpdatedAt || summaryNode.archived !== true)) {
                        throw new Error('旧摘要节点已变化，不能安全重新启用');
                    }

                    const history = (source.restoreHistory || []).map(item =>
                        item.id === auditId ? { ...item, undoneAt: now } : item);
                    const splitAuditIds = new Set((source.membershipHistory || [])
                        .filter(item => item.operationGroupId === audit.operationGroupId)
                        .map(item => item.id));
                    const restoredSource: EventBox = {
                        ...source,
                        name: audit.previousName,
                        tags: [...audit.previousTags],
                        storyScope: audit.previousStoryScope ? { ...audit.previousStoryScope } : undefined,
                        summaryNodeId: audit.previousSummaryNodeId,
                        summaryCoveredMemoryIds: audit.previousSummaryCoveredMemoryIds === null
                            ? undefined : [...audit.previousSummaryCoveredMemoryIds],
                        liveMemoryIds: [...audit.previousLiveMemoryIds],
                        archivedMemoryIds: [...audit.previousArchivedMemoryIds],
                        compressionCount: audit.previousCompressionCount,
                        lastCompressedAt: audit.previousLastCompressedAt,
                        sealed: audit.previousSealed,
                        membershipHistory: (source.membershipHistory || []).map(item =>
                            splitAuditIds.has(item.id) ? { ...item, undoneAt: now } : item),
                        restoreHistory: history,
                        updatedAt: now,
                    };
                    restoredNodes = (memberRows as MemoryNode[]).map(node => ({
                        ...node,
                        eventBoxId: sourceBoxId,
                        archived: audit.previousArchivedMemoryIds.includes(node.id),
                    }));
                    restoredSummary = undefined;
                    if (summaryNode) {
                        const summaryBase = { ...summaryNode };
                        if (audit.previousSummaryNodeSupersededAt === undefined) delete summaryBase.supersededAt;
                        else summaryBase.supersededAt = audit.previousSummaryNodeSupersededAt;
                        restoredSummary = {
                            ...summaryBase,
                            archived: audit.previousSummaryNodeArchived ?? false,
                            updatedAt: audit.previousSummaryNodeUpdatedAt ?? summaryNode.updatedAt,
                        };
                    }
                    boxesStore.put(restoredSource);
                    audit.createdTargetBoxIds.forEach(id => boxesStore.delete(id));
                    restoredNodes.forEach(node => nodesStore.put(withMemorySourceDependencyKeys(node)));
                    if (restoredSummary) nodesStore.put(withMemorySourceDependencyKeys(restoredSummary));
                    value = {
                        changed: true,
                        restoredMemberCount: restoredNodes.length,
                        reactivatedSummary: Boolean(restoredSummary),
                    };
                } catch (error) {
                    failure = error;
                    try { tx.abort(); } catch { /* transaction may already be aborting */ }
                }
            };

            const sourceRequest = boxesStore.get(sourceBoxId);
            sourceRequest.onsuccess = () => {
                source = sourceRequest.result as EventBox | undefined;
                sourceLoaded = true;
                if (!source || source.charId !== charId) {
                    failure = new Error('来源事件盒不存在或不属于当前角色');
                    tx.abort();
                    return;
                }
                audit = (source.restoreHistory || []).find(item => item.id === auditId);
                if (!audit) {
                    failure = new Error('找不到这次恢复拆分的审计记录');
                    tx.abort();
                    return;
                }
                const targetRequests = audit.createdTargetBoxIds.map(id => boxesStore.get(id));
                const memberIds = [...new Set([
                    ...audit.previousLiveMemoryIds,
                    ...audit.previousArchivedMemoryIds,
                    ...(audit.previousSummaryNodeId ? [audit.previousSummaryNodeId] : []),
                ])];
                pending = targetRequests.length + memberIds.length;
                loadedTargets = new Array(targetRequests.length);
                targetRequests.forEach((request, index) => {
                    request.onsuccess = () => {
                        loadedTargets[index] = request.result as EventBox | undefined;
                        pending--;
                        commit();
                    };
                    request.onerror = () => {
                        failure = request.error || new Error('读取拆分目标盒失败');
                        tx.abort();
                    };
                });
                memberIds.forEach(id => {
                    const request = nodesStore.get(id);
                    request.onsuccess = () => {
                        loadedNodes.set(id, request.result as MemoryNode | undefined);
                        pending--;
                        commit();
                    };
                    request.onerror = () => {
                        failure = request.error || new Error('读取原始成员失败');
                        tx.abort();
                    };
                });
                if (pending === 0) commit();
            };
            sourceRequest.onerror = () => {
                failure = sourceRequest.error || new Error('读取来源事件盒失败');
                tx.abort();
            };
        });

        if (result.changed) {
            bm25Index.onNodesSaved(restoredNodes);
            if (restoredSummary) bm25Index.onNodesSaved([restoredSummary]);
            restoredNodes.forEach(syncNodeMetadataToRemote);
            if (restoredSummary) syncNodeMetadataToRemote(restoredSummary);
            notifyMemoryNodesChanged(charId);
        }
        return result;
    },

    /**
     * Merge two uncompressed EventBoxes without discarding either member history.
     * The source box remains as an empty audit container so every move can be
     * undone in reverse order. Summarized boxes are rejected until their members
     * are restored or the summaries are explicitly regenerated.
     */
    mergeBoxes: async (
        charId: string,
        sourceBoxId: string,
        targetBoxId: string,
    ): Promise<{ changed: boolean; movedMemoryIds: string[]; auditIds: string[] }> => {
        if (!charId.trim() || !sourceBoxId.trim() || !targetBoxId.trim() || sourceBoxId === targetBoxId) {
            throw new Error('请选择两个不同的事件盒');
        }
        const db = await openDB();
        let committedNodes: MemoryNode[] = [];
        const auditIds: string[] = [];
        const movedMemoryIds: string[] = [];
        const result = await new Promise<{ changed: boolean; movedMemoryIds: string[]; auditIds: string[] }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            const targetReq = boxes.get(targetBoxId);
            let source: EventBox | undefined;
            let target: EventBox | undefined;
            let sourceLoaded = false;
            let targetLoaded = false;
            let pendingNodes = 0;
            let nodeReadsStarted = false;
            const loaded = new Map<string, MemoryNode | undefined>();
            let finished = false;
            let failure: unknown;
            let value = { changed: false, movedMemoryIds: [] as string[], auditIds: [] as string[] };
            tx.oncomplete = () => resolve(value);
            tx.onerror = () => reject(failure || tx.error || new Error('事件盒合并事务失败'));
            tx.onabort = () => reject(failure || tx.error || new Error('事件盒合并已回滚，原成员关系保持不变'));

            const commit = () => {
                if (finished || !sourceLoaded || !targetLoaded || !nodeReadsStarted || pendingNodes !== 0) return;
                finished = true;
                try {
                    if (!source || !target || source.charId !== charId || target.charId !== charId) {
                        throw new Error('来源或目标事件盒不存在，或不属于当前角色');
                    }
                    if (target.sealed) throw new Error('目标事件盒已封盒，不能接收合并成员');
                    if (!sameMemoryStoryScope(source.storyScope, target.storyScope)) {
                        throw new Error('只有相同故事、世代和分支范围的事件盒才能合并');
                    }
                    if (source.summaryNodeId || target.summaryNodeId
                        || (source.summaryCoveredMemoryIds?.length || 0) > 0
                        || (target.summaryCoveredMemoryIds?.length || 0) > 0) {
                        throw new Error('来源或目标事件盒已有摘要覆盖；请先拆开/重新整合摘要，再执行合并，避免丢失覆盖边界');
                    }
                    if (source.liveMemoryIds.length + target.liveMemoryIds.length > EVENT_BOX_LIVE_HARD_CAP) {
                        throw new Error(`合并后的活跃成员会超过容量上限 ${EVENT_BOX_LIVE_HARD_CAP}，请分批整理`);
                    }
                    const sourceLive = [...source.liveMemoryIds];
                    const sourceArchived = [...source.archivedMemoryIds];
                    const allSourceIds = [...sourceLive, ...sourceArchived];
                    if (allSourceIds.length === 0) throw new Error('来源事件盒没有可合并成员');
                    const targetLive = [...target.liveMemoryIds];
                    const targetArchived = [...target.archivedMemoryIds];
                    const allTargetIds = [...targetLive, ...targetArchived];
                    if (new Set(allSourceIds).size !== allSourceIds.length
                        || new Set(allTargetIds).size !== allTargetIds.length
                        || allSourceIds.some(id => allTargetIds.includes(id))) {
                        throw new Error('两个事件盒的成员索引存在重复或冲突；请先修复成员索引');
                    }
                    const members = allSourceIds.map(id => loaded.get(id));
                    const targetMembers = allTargetIds.map(id => loaded.get(id));
                    if (members.some(node => !node || node.charId !== charId || node.supersededAt
                        || node.isBoxSummary || node.eventBoxId !== sourceBoxId)) {
                        throw new Error('来源事件盒包含失效、缺失或成员指针不一致的记录；未执行合并');
                    }
                    const liveNodes = sourceLive.map(id => loaded.get(id)!);
                    const archivedNodes = sourceArchived.map(id => loaded.get(id)!);
                    for (const node of [...liveNodes, ...archivedNodes]) {
                        if (!sameMemoryStoryScope(node.storyScope, source.storyScope)) {
                            throw new Error('来源事件成员的故事/世代/分支范围与事件盒不一致；未执行合并');
                        }
                    }
                    if (liveNodes.some(node => node.archived === true) || archivedNodes.some(node => node.archived === false)) {
                        throw new Error('来源事件盒的归档成员标记与节点状态不一致；未执行合并');
                    }
                    if (targetMembers.some(node => !node || node.charId !== charId || node.supersededAt
                        || node.isBoxSummary || node.eventBoxId !== targetBoxId)) {
                        throw new Error('目标事件盒包含失效、缺失或成员指针不一致的记录；未执行合并');
                    }
                    const targetLiveNodes = targetLive.map(id => loaded.get(id)!);
                    const targetArchivedNodes = targetArchived.map(id => loaded.get(id)!);
                    if (targetLiveNodes.some(node => node.archived === true)
                        || targetArchivedNodes.some(node => node.archived === false)) {
                        throw new Error('目标事件盒的归档成员标记与节点状态不一致；未执行合并');
                    }
                    const scopeKey = (node: MemoryNode): string | undefined => {
                        const scopes = getMemoryNodeStoryScopes(node);
                        if (scopes.length > 1) return undefined;
                        if (scopes.length === 0) return 'unclassified';
                        return JSON.stringify([scopes[0].storyId, scopes[0].generationId || '', scopes[0].branchId]);
                    };
                    const allScopeKeys = [...liveNodes, ...archivedNodes, ...targetLiveNodes, ...targetArchivedNodes]
                        .map(scopeKey);
                    if (allScopeKeys.some(key => !key) || new Set(allScopeKeys).size > 1) {
                        throw new Error('两个事件盒的成员来源跨越不同或冲突的故事/世代/分支范围；未执行合并');
                    }

                    const sourceWasSealed = Boolean(source.sealed);
                    const now = Date.now();
                    let at = Math.max(now, source.updatedAt + 1, target.updatedAt + 1);
                    const groupId = `merge_${at}_${Math.random().toString(36).slice(2, 8)}`;
                    const history = [...(source.membershipHistory || [])];
                    const append = (node: MemoryNode, collection: 'live' | 'archived') => {
                        const targetWasSealedAtMove = Boolean(target!.sealed);
                        const sourceIndex = collection === 'live'
                            ? source!.liveMemoryIds.indexOf(node.id)
                            : source!.archivedMemoryIds.indexOf(node.id);
                        if (sourceIndex < 0) throw new Error('来源成员索引在合并期间发生变化');
                        if (collection === 'live') {
                            source!.liveMemoryIds.splice(sourceIndex, 1);
                            target!.liveMemoryIds.push(node.id);
                        } else {
                            source!.archivedMemoryIds.splice(sourceIndex, 1);
                            target!.archivedMemoryIds.push(node.id);
                        }
                        target!.sealed = target!.liveMemoryIds.length >= EVENT_BOX_SEAL_THRESHOLD
                            || target!.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP;
                        at = Math.max(Date.now(), at + 1);
                        const audit: MemoryMembershipAudit = {
                            id: `mma_${at}_${Math.random().toString(36).slice(2, 9)}`,
                            at,
                            action: 'merge',
                            operationGroupId: groupId,
                            sourceBoxId,
                            targetBoxId,
                            targetCollection: collection,
                            memoryNodeId: node.id,
                            sourceCollection: collection,
                            sourceIndex,
                            previousArchived: node.archived,
                            sourceWasSealed,
                            sourceLiveMemoryIdsAfterMove: [...source!.liveMemoryIds],
                            sourceArchivedMemoryIdsAfterMove: [...source!.archivedMemoryIds],
                            targetWasSealed: targetWasSealedAtMove,
                            targetSealedAfterMove: Boolean(target!.sealed),
                            targetLiveMemoryIdsAfterMove: [...target!.liveMemoryIds],
                            targetArchivedMemoryIdsAfterMove: [...target!.archivedMemoryIds],
                        };
                        history.push(audit);
                        auditIds.push(audit.id);
                        movedMemoryIds.push(node.id);
                        committedNodes.push({ ...node, eventBoxId: targetBoxId });
                    };
                    for (const node of liveNodes) append(node, 'live');
                    for (const node of archivedNodes) append(node, 'archived');

                    source.membershipHistory = history.slice(-100);
                    source.updatedAt = at;
                    target.updatedAt = at;
                    boxes.put(source);
                    boxes.put(target);
                    for (const node of committedNodes) nodes.put(withMemorySourceDependencyKeys(node));
                    value = { changed: movedMemoryIds.length > 0, movedMemoryIds: [...movedMemoryIds], auditIds: [...auditIds] };
                } catch (error) {
                    failure = error;
                    tx.abort();
                }
            };

            const startReads = () => {
                if (!sourceLoaded || !targetLoaded || nodeReadsStarted) return;
                nodeReadsStarted = true;
                if (!source || !target) {
                    commit();
                    return;
                }
                const ids = [...new Set([
                    ...source.liveMemoryIds, ...source.archivedMemoryIds,
                    ...target.liveMemoryIds, ...target.archivedMemoryIds,
                ])];
                pendingNodes = ids.length;
                if (pendingNodes === 0) {
                    commit();
                    return;
                }
                for (const id of ids) {
                    const request = nodes.get(id);
                    request.onsuccess = () => {
                        loaded.set(id, request.result as MemoryNode | undefined);
                        pendingNodes -= 1;
                        commit();
                    };
                    request.onerror = () => {
                        failure = request.error || new Error('读取来源事件成员失败');
                        tx.abort();
                    };
                }
            };
            sourceReq.onsuccess = () => { source = sourceReq.result as EventBox | undefined; sourceLoaded = true; startReads(); };
            targetReq.onsuccess = () => { target = targetReq.result as EventBox | undefined; targetLoaded = true; startReads(); };
            sourceReq.onerror = () => { failure = sourceReq.error || new Error('读取来源事件盒失败'); tx.abort(); };
            targetReq.onerror = () => { failure = targetReq.error || new Error('读取目标事件盒失败'); tx.abort(); };
        });

        if (result.changed) {
            bm25Index.onNodesSaved(committedNodes);
            for (const node of committedNodes) syncNodeMetadataToRemote(node);
            notifyMemoryNodesChanged(charId);
        }
        return result;
    },

    /**
     * Split several uncovered members from one EventBox into a new EventBox.
     * Membership, node pointers and per-member undo snapshots commit in one
     * IndexedDB transaction. Summary-covered members are never split out.
     */
    splitMembers: async (
        charId: string,
        sourceBoxId: string,
        memoryNodeIds: string[],
        name?: string,
        tags?: string[],
        expectedSnapshot?: EventBoxSplitSnapshot,
    ): Promise<{ changed: boolean; targetBox?: EventBox; auditIds: string[] }> => {
        const ids = [...new Set((memoryNodeIds || []).filter(id => typeof id === 'string' && id.trim()))];
        if (!charId.trim() || !sourceBoxId.trim() || ids.length === 0) {
            throw new Error('请选择至少一条需要拆分的事件成员');
        }
        if (ids.length > EVENT_BOX_LIVE_HARD_CAP) {
            throw new Error(`一次最多拆分 ${EVENT_BOX_LIVE_HARD_CAP} 条成员，请分批处理`);
        }
        if (expectedSnapshot && (new Set(expectedSnapshot.memberIds).size !== expectedSnapshot.memberIds.length
            || ids.some(id => !expectedSnapshot.memberIds.includes(id)))) {
            throw new Error('AI 拆分快照与所选成员不匹配，请重新分析');
        }
        const readIds = expectedSnapshot
            ? [...new Set([...ids, ...expectedSnapshot.memberIds])]
            : ids;
        const db = await openDB();
        let updatedNodes: MemoryNode[] = [];
        let committedBox: EventBox | undefined;
        const auditIds: string[] = [];
        const result = await new Promise<{ changed: boolean; targetBox?: EventBox; auditIds: string[] }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceRequest = boxes.get(sourceBoxId);
            const nodeRequests = readIds.map(id => nodes.get(id));
            let source: EventBox | undefined;
            let loadedNodes: Array<MemoryNode | undefined> = new Array(readIds.length);
            let sourceLoaded = false;
            let pendingNodes = readIds.length;
            let finished = false;
            let value: { changed: boolean; targetBox?: EventBox; auditIds: string[] } = {
                changed: false, auditIds: [],
            };
            let failure: unknown;
            tx.oncomplete = () => resolve(value);
            tx.onerror = () => reject(failure || tx.error || new Error('事件拆分事务失败'));
            tx.onabort = () => reject(failure || tx.error || new Error('事件拆分事务已回滚'));

            const commit = () => {
                if (finished || !sourceLoaded || pendingNodes !== 0) return;
                finished = true;
                try {
                    if (!source || source.charId !== charId) {
                        throw new Error('来源事件盒不存在或不属于当前角色');
                    }
                    const currentSource = source;
                    if (currentSource.summaryNodeId && currentSource.summaryCoveredMemoryIds === undefined) {
                        throw new Error('这个旧事件盒尚未记录摘要覆盖范围；请先重新整合摘要，再拆分成员');
                    }

                    const loadedById = new Map(readIds.map((id, index) => [id, loadedNodes[index]]));
                    if (expectedSnapshot) {
                        const snapshotMembers = expectedSnapshot.memberIds.map(id => loadedById.get(id));
                        if (snapshotMembers.some(node => !node)) {
                            throw new Error('AI 拆分建议涉及的成员已变化，请重新分析');
                        }
                        const currentSnapshot = buildEventBoxSplitSnapshot(currentSource, snapshotMembers as MemoryNode[]);
                        if (currentSnapshot.snapshot !== expectedSnapshot.snapshot) {
                            throw new Error('事件盒或成员内容已变化，AI 拆分建议已过期；请重新分析');
                        }
                    }
                    const selected = ids.map(id => loadedById.get(id)) as MemoryNode[];
                    if (selected.some(node => !node || node.charId !== charId || node.supersededAt
                        || node.isBoxSummary || node.id === currentSource.summaryNodeId)) {
                        throw new Error('所选成员中存在已删除、失效或属于其他角色的记录；未执行拆分');
                    }

                    const live = [...currentSource.liveMemoryIds];
                    const archived = [...currentSource.archivedMemoryIds];
                    const covered = new Set(currentSource.summaryCoveredMemoryIds || []);
                    const seenPools = new Set<string>();
                    const resolveNodeScopeKey = (node: MemoryNode): string | undefined => {
                        const keys = new Set<string>();
                        if (node.storyScope) keys.add(JSON.stringify([
                            node.storyScope.storyId, node.storyScope.generationId, node.storyScope.branchId,
                        ]));
                        for (const ref of node.sourceRefs || []) {
                            if (ref.kind !== 'story_theater' || !ref.storyId || !ref.branchId) continue;
                            keys.add(JSON.stringify([ref.storyId, ref.generationId || '', ref.branchId]));
                        }
                        return keys.size > 1 ? undefined : [...keys][0] || 'unclassified';
                    };
                    const targetScopeKey = resolveNodeScopeKey(selected[0]);
                    if (!targetScopeKey || selected.some(node => resolveNodeScopeKey(node) !== targetScopeKey)) {
                        throw new Error('所选成员跨越不同或冲突的故事/世代/分支范围，请按同一范围分组后分别拆分');
                    }
                    const targetStoryScope = selected[0].storyScope;
                    for (const node of selected) {
                        if (covered.has(node.id)) {
                            throw new Error('所选成员已被当前事件摘要覆盖；请先重新整合摘要，不能单独拆出');
                        }
                        if (node.eventBoxId && node.eventBoxId !== sourceBoxId) {
                            throw new Error('所选成员已属于其他事件盒；请刷新后重试');
                        }
                        const liveCount = live.filter(id => id === node.id).length;
                        const archivedCount = archived.filter(id => id === node.id).length;
                        const inLive = liveCount === 1;
                        const inArchived = archivedCount === 1;
                        if (seenPools.has(node.id) || (inLive === inArchived)
                            || liveCount > 1 || archivedCount > 1) {
                            throw new Error('所选成员在事件盒中的归属不唯一或不存在；未执行拆分');
                        }
                        if ((inLive && node.archived === true) || (inArchived && node.archived === false)) {
                            throw new Error('所选成员的归档状态与事件盒列表不一致；未执行拆分');
                        }
                        seenPools.add(node.id);
                    }

                    const now = Date.now();
                    const targetId = `eb_${now}_${Math.random().toString(36).slice(2, 8)}`;
                    const targetName = (name || '').replace(/\s+/g, ' ').trim().slice(0, 100)
                        || `${currentSource.name} · 拆分`;
                    const targetTags = Array.isArray(tags)
                        ? [...new Set(tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))].slice(0, 20)
                        : [...currentSource.tags];
                    const target: EventBox = {
                        id: targetId,
                        charId,
                        ...(targetStoryScope ? { storyScope: { ...targetStoryScope } } : {}),
                        name: targetName,
                        tags: targetTags,
                        summaryNodeId: null,
                        liveMemoryIds: [],
                        archivedMemoryIds: [],
                        compressionCount: 0,
                        createdAt: now,
                        updatedAt: now,
                        lastCompressedAt: null,
                        splitFromBoxId: sourceBoxId,
                        sealed: false,
                    };

                    const sourceWasSealed = Boolean(currentSource.sealed);
                    const sourceLive = [...currentSource.liveMemoryIds];
                    const sourceArchived = [...currentSource.archivedMemoryIds];
                    const targetLive: string[] = [];
                    const history = [...(currentSource.membershipHistory || [])];
                    let at = Math.max(now, currentSource.updatedAt + 1);
                    const groupId = `split_${at}_${Math.random().toString(36).slice(2, 8)}`;

                    for (let index = 0; index < selected.length; index++) {
                        const node = selected[index];
                        const liveIndex = sourceLive.indexOf(node.id);
                        const archivedIndex = sourceArchived.indexOf(node.id);
                        const sourceCollection: 'live' | 'archived' = liveIndex >= 0 ? 'live' : 'archived';
                        const sourceIndex = liveIndex >= 0 ? liveIndex : archivedIndex;
                        const previousArchived = node.archived;
                        if (liveIndex >= 0) sourceLive.splice(liveIndex, 1);
                        else sourceArchived.splice(archivedIndex, 1);
                        targetLive.push(node.id);

                        const targetWasSealed = Boolean(target.sealed);
                        target.liveMemoryIds = [...targetLive];
                        target.sealed = target.liveMemoryIds.length >= EVENT_BOX_SEAL_THRESHOLD
                            || target.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP;
                        at = Math.max(Date.now(), at + 1);
                        const audit: MemoryMembershipAudit = {
                            id: `mma_${at}_${Math.random().toString(36).slice(2, 9)}`,
                            at,
                            action: 'split',
                            operationGroupId: groupId,
                            sourceBoxId,
                            targetBoxId: targetId,
                            memoryNodeId: node.id,
                            sourceCollection,
                            sourceIndex,
                            ...(previousArchived !== undefined ? { previousArchived } : {}),
                            sourceWasSealed,
                            sourceLiveMemoryIdsAfterMove: [...sourceLive],
                            sourceArchivedMemoryIdsAfterMove: [...sourceArchived],
                            targetWasSealed,
                            targetSealedAfterMove: Boolean(target.sealed),
                            targetLiveMemoryIdsAfterMove: [...target.liveMemoryIds],
                            targetArchivedMemoryIdsAfterMove: [],
                        };
                        history.push(audit);
                        auditIds.push(audit.id);
                        updatedNodes.push({ ...node, eventBoxId: targetId, archived: false });
                    }

                    currentSource.liveMemoryIds = sourceLive;
                    currentSource.archivedMemoryIds = sourceArchived;
                    currentSource.membershipHistory = history.slice(-100);
                    currentSource.updatedAt = at;
                    target.updatedAt = at;
                    boxes.put(source);
                    boxes.add(target);
                    for (const node of updatedNodes) nodes.put(withMemorySourceDependencyKeys(node));
                    committedBox = target;
                    value = { changed: true, targetBox: target, auditIds: [...auditIds] };
                } catch (error) {
                    failure = error;
                    tx.abort();
                }
            };

            sourceRequest.onsuccess = () => {
                source = sourceRequest.result as EventBox | undefined;
                sourceLoaded = true;
                commit();
            };
            sourceRequest.onerror = () => {
                failure = sourceRequest.error || new Error('读取来源事件盒失败');
                tx.abort();
            };
            nodeRequests.forEach((request, index) => {
                request.onsuccess = () => {
                    loadedNodes[index] = request.result as MemoryNode | undefined;
                    pendingNodes -= 1;
                    commit();
                };
                request.onerror = () => {
                    failure = request.error || new Error('读取待拆分成员失败');
                    tx.abort();
                };
            });
        });

        if (result.changed && committedBox) {
            for (const node of updatedNodes) {
                bm25Index.onNodeSaved(node);
                syncNodeMetadataToRemote(node);
            }
            notifyMemoryNodesChanged(charId);
        }
        return result;
    },

    moveMemory: async (
        charId: string, sourceBoxId: string, memoryNodeId: string, targetBoxId: string | null,
    ): Promise<{ changed: boolean; audit?: MemoryMembershipAudit }> => {
        if (!sourceBoxId || !memoryNodeId || targetBoxId === sourceBoxId) {
            throw new Error('请选择有效的记忆和不同的目标事件盒');
        }
        const db = await openDB();
        return new Promise<{ changed: boolean; audit?: MemoryMembershipAudit }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            const nodeReq = nodes.get(memoryNodeId);
            const targetReq = targetBoxId ? boxes.get(targetBoxId) : null;
            let sourceBox: EventBox | undefined;
            let targetBox: EventBox | undefined;
            let node: MemoryNode | undefined;
            let sourceLoaded = false;
            let targetLoaded = !targetBoxId;
            let nodeLoaded = false;
            let result: { changed: boolean; audit?: MemoryMembershipAudit } = { changed: false };
            let failure: unknown;
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('事件盒成员修改已回滚'));

            const commit = () => {
                if (!sourceLoaded || !targetLoaded || !nodeLoaded) return;
                try {
                    if (!sourceBox || !node || sourceBox.charId !== charId || node.charId !== charId) {
                        throw new Error('事件盒或记忆不存在，或不属于当前角色');
                    }
                    const source = sourceBox;
                    const memory = node;
                    const target = targetBox;
                    if (targetBoxId && (!target || target.charId !== charId)) {
                        throw new Error('目标事件盒不存在或不属于当前角色');
                    }
                    if (memory.isBoxSummary || source.summaryNodeId === memoryNodeId) {
                        throw new Error('事件盒摘要不能单独移动或解绑');
                    }
                    if (source.summaryNodeId && source.summaryCoveredMemoryIds === undefined) {
                        throw new Error('此旧事件盒尚未记录摘要覆盖范围；请先重新整理摘要，再移动或解绑');
                    }
                    if (source.summaryCoveredMemoryIds?.includes(memoryNodeId)) {
                        throw new Error('这条记忆已纳入事件盒摘要；请先重新整理摘要，再移动或解绑');
                    }
                    if (memory.eventBoxId && memory.eventBoxId !== sourceBoxId) {
                        throw new Error('这条记忆已属于另一个事件盒，请刷新后重试');
                    }
                    if (!sameMemoryStoryScope(memory.storyScope, source.storyScope)) {
                        throw new Error('记忆与来源事件盒的剧情范围不一致，已阻止修改');
                    }
                    const liveIndex = source.liveMemoryIds.indexOf(memoryNodeId);
                    const archivedIndex = source.archivedMemoryIds.indexOf(memoryNodeId);
                    if ((liveIndex >= 0) === (archivedIndex >= 0)) {
                        throw new Error('来源事件盒中的成员索引不唯一或已不存在，请刷新后重试');
                    }
                    const sourceCollection = liveIndex >= 0 ? 'live' : 'archived';
                    const sourceIndex = liveIndex >= 0 ? liveIndex : archivedIndex;
                    if (sourceCollection === 'archived' && memory.archived === false) {
                        throw new Error('记忆归档状态与事件盒成员列表不一致，已阻止修改');
                    }
                    if (sourceCollection === 'live' && memory.archived === true) {
                        throw new Error('记忆归档状态与事件盒成员列表不一致，已阻止修改');
                    }

                    if (target) {
                        if (target.sealed) throw new Error('目标事件盒已封盒，不能再接收成员');
                        if (!sameMemoryStoryScope(source.storyScope, target.storyScope)) {
                            throw new Error('只能在相同故事、世代和分支范围的事件盒之间移动记忆');
                        }
                        if (memory.storyScope && !sameMemoryStoryScope(memory.storyScope, target.storyScope)) {
                            throw new Error('目标事件盒的剧情范围与这条记忆不一致');
                        }
                        if (target.summaryNodeId === memoryNodeId
                            || target.liveMemoryIds.includes(memoryNodeId)
                            || target.archivedMemoryIds.includes(memoryNodeId)) {
                            throw new Error('目标事件盒已经包含这条记忆');
                        }
                        if (target.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP) {
                            throw new Error('目标事件盒的活记忆已达到容量上限');
                        }
                    }

                    const at = Math.max(Date.now(), source.updatedAt + 1, target?.updatedAt ? target.updatedAt + 1 : 0);
                    if (sourceCollection === 'live') {
                        source.liveMemoryIds = source.liveMemoryIds.filter(id => id !== memoryNodeId);
                    } else {
                        source.archivedMemoryIds = source.archivedMemoryIds.filter(id => id !== memoryNodeId);
                    }
                    const audit: MemoryMembershipAudit = {
                        id: `mma_${at}_${Math.random().toString(36).slice(2, 9)}`,
                        at, action: target ? 'move' : 'detach',
                        sourceBoxId, targetBoxId: target?.id || null, memoryNodeId,
                        sourceCollection, sourceIndex,
                        ...(memory.archived !== undefined ? { previousArchived: memory.archived } : {}),
                        sourceWasSealed: Boolean(source.sealed),
                        sourceLiveMemoryIdsAfterMove: [...source.liveMemoryIds],
                        sourceArchivedMemoryIdsAfterMove: [...source.archivedMemoryIds],
                    };
                    if (target) {
                        audit.targetWasSealed = Boolean(target.sealed);
                        target.liveMemoryIds = [...target.liveMemoryIds, memoryNodeId];
                        const totalMembers = target.liveMemoryIds.length + target.archivedMemoryIds.length;
                        target.sealed = Boolean(target.sealed) || target.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP
                            || totalMembers >= EVENT_BOX_SEAL_THRESHOLD;
                        target.updatedAt = at;
                        // Capture the post-move state too, so undo rejects later edits but restores threshold sealing.
                        audit.targetSealedAfterMove = Boolean(target.sealed);
                        audit.targetLiveMemoryIdsAfterMove = [...target.liveMemoryIds];
                        audit.targetArchivedMemoryIdsAfterMove = [...target.archivedMemoryIds];
                        boxes.put(target);
                    }

                    // Store the complete audit only after every post-move snapshot is populated.
                    source.membershipHistory = [...(source.membershipHistory || []), audit].slice(-100);
                    source.updatedAt = at;
                    boxes.put(source);
                    memory.eventBoxId = target?.id || null;
                    memory.archived = false;
                    nodes.put(withMemorySourceDependencyKeys(memory));
                    result = { changed: true, audit };
                } catch (error) { failure = error; tx.abort(); }
            };

            sourceReq.onsuccess = () => { sourceBox = sourceReq.result; sourceLoaded = true; commit(); };
            nodeReq.onsuccess = () => { node = nodeReq.result; nodeLoaded = true; commit(); };
            if (targetReq) targetReq.onsuccess = () => { targetBox = targetReq.result; targetLoaded = true; commit(); };
            sourceReq.onerror = nodeReq.onerror = () => {
                failure = sourceReq.error || nodeReq.error || new Error('读取事件盒成员失败');
                tx.abort();
            };
            if (targetReq) targetReq.onerror = () => { failure = targetReq.error || new Error('读取目标事件盒失败'); tx.abort(); };
        }).then(async result => {
            if (result.changed) {
                const updated = await getByKey<MemoryNode>(STORE_MEMORY_NODES, memoryNodeId);
                if (updated) {
                    bm25Index.onNodeSaved(updated);
                    syncNodeMetadataToRemote(updated);
                    notifyMemoryNodesChanged(charId);
                }
            }
            return result;
        });
    },

    /** Undo one membership change only while the node is still in that edit's resulting location. */
    undoMemoryMove: async (
        charId: string, sourceBoxId: string, auditId: string,
    ): Promise<{ undone: boolean }> => {
        const db = await openDB();
        let changedMemoryId: string | undefined;
        return new Promise<{ undone: boolean }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            let sourceBox: EventBox | undefined;
            let targetBox: EventBox | undefined;
            let node: MemoryNode | undefined;
            let audit: MemoryMembershipAudit | undefined;
            let sourceLoaded = false;
            let targetLoaded = false;
            let nodeLoaded = false;
            let detailRequestsStarted = false;
            let result = { undone: false };
            let failure: unknown;
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('撤销成员修改失败'));

            const commit = () => {
                if (!sourceLoaded || !targetLoaded || !nodeLoaded || !sourceBox) return;
                try {
                    const source = sourceBox;
                    if (source.charId !== charId) throw new Error('来源事件盒不属于当前角色');
                    if (!audit || audit.undoneAt) return;
                    const memory = node;
                    if (!memory || memory.charId !== charId) throw new Error('原记忆已不存在，无法撤销');
                    if (audit.action === 'attach') {
                        const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
                        if (audit.sourceCollection !== 'unboxed' || audit.targetBoxId !== null
                            || memory.eventBoxId !== source.id || memory.archived !== false
                            || source.liveMemoryIds.filter(id => id === memory.id).length !== 1
                            || source.archivedMemoryIds.includes(memory.id)
                            || !sameIds(source.liveMemoryIds, audit.targetLiveMemoryIdsAfterMove || [])
                            || !sameIds(source.archivedMemoryIds, audit.targetArchivedMemoryIdsAfterMove || [])
                            || (audit.targetSealedAfterMove !== undefined && Boolean(source.sealed) !== audit.targetSealedAfterMove)) {
                            throw new Error('新事件盒或成员在归盒后又发生变化；为避免覆盖后续整理，本次撤销已停止');
                        }
                        if (!sameMemoryStoryScope(memory.storyScope, source.storyScope)) {
                            throw new Error('记忆的故事范围与新事件盒已不一致，无法撤销归盒');
                        }
                        const at = Math.max(Date.now(), source.updatedAt + 1);
                        source.liveMemoryIds = source.liveMemoryIds.filter(id => id !== memory.id);
                        source.sealed = audit.targetWasSealed ?? false;
                        source.updatedAt = at;
                        audit.undoneAt = at;
                        source.membershipHistory = (source.membershipHistory || []).map(item => item.id === audit!.id ? audit! : item);
                        boxes.put(source);
                        memory.eventBoxId = null;
                        memory.archived = audit.previousArchived ?? false;
                        nodes.put(withMemorySourceDependencyKeys(memory));
                        changedMemoryId = memory.id;
                        result.undone = true;
                        return;
                    }
                    if (memory.eventBoxId !== (audit.targetBoxId || null)) {
                        throw new Error('这条记忆之后又被移动过，本次撤销已停止以免覆盖新修改');
                    }
                    const sourceAlreadyContains = source.liveMemoryIds.includes(memory.id)
                        || source.archivedMemoryIds.includes(memory.id);
                    const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);
                    if (sourceAlreadyContains
                        || !sameIds(source.liveMemoryIds, audit.sourceLiveMemoryIdsAfterMove)
                        || !sameIds(source.archivedMemoryIds, audit.sourceArchivedMemoryIdsAfterMove)
                        || Boolean(source.sealed) !== audit.sourceWasSealed) {
                        throw new Error('来源事件盒在移动后又发生了成员或封盒变化，本次撤销已停止');
                    }
                    const target = targetBox;
                    const expectedTargetCollection = audit.targetCollection || 'live';
                    if (expectedTargetCollection === 'live' && memory.archived) {
                        throw new Error('这条记忆已被归档到目标事件盒的摘要，无法撤销原移动');
                    }
                    if (memory.archived !== (expectedTargetCollection === 'archived')) {
                        throw new Error('这条记忆当前归档状态与合并/移动记录不一致，无法撤销');
                    }
                    if (!sameMemoryStoryScope(memory.storyScope, source.storyScope)) {
                        throw new Error('原记忆与来源事件盒的剧情范围已不一致，无法撤销');
                    }
                    if (audit.targetBoxId) {
                        if (!target || target.charId !== charId) throw new Error('目标事件盒已不存在，无法恢复原成员关系');
                        const destinationList = expectedTargetCollection === 'archived'
                            ? target.archivedMemoryIds : target.liveMemoryIds;
                        const otherDestinationList = expectedTargetCollection === 'archived'
                            ? target.liveMemoryIds : target.archivedMemoryIds;
                        if (!destinationList.includes(memory.id) || otherDestinationList.includes(memory.id)) {
                            throw new Error('目标事件盒成员归档状态或归属已变化，本次撤销已停止');
                        }
                        if (!sameMemoryStoryScope(source.storyScope, target.storyScope)) {
                            throw new Error('目标事件盒的剧情范围已变化，无法撤销');
                        }
                        if ((audit.targetLiveMemoryIdsAfterMove
                                && !sameIds(target.liveMemoryIds, audit.targetLiveMemoryIdsAfterMove))
                            || (audit.targetArchivedMemoryIdsAfterMove
                                && !sameIds(target.archivedMemoryIds, audit.targetArchivedMemoryIdsAfterMove))
                            || (audit.targetSealedAfterMove !== undefined
                                && Boolean(target.sealed) !== audit.targetSealedAfterMove)) {
                            throw new Error('目标事件盒在移动后又发生了成员或封盒变化，本次撤销已停止');
                        }
                        if (expectedTargetCollection === 'archived') {
                            target.archivedMemoryIds = target.archivedMemoryIds.filter(id => id !== memory.id);
                        } else {
                            target.liveMemoryIds = target.liveMemoryIds.filter(id => id !== memory.id);
                        }
                        target.sealed = audit.targetWasSealed ?? target.sealed;
                        target.updatedAt = Math.max(Date.now(), source.updatedAt + 1, target.updatedAt + 1);
                        boxes.put(target);
                    } else if (memory.eventBoxId !== null) {
                        throw new Error('这条记忆当前并非独立记忆，无法安全撤销解绑');
                    }

                    const at = Math.max(Date.now(), source.updatedAt + 1, target?.updatedAt ? target.updatedAt + 1 : 0);
                    const restoredList = audit.sourceCollection === 'live' ? source.liveMemoryIds : source.archivedMemoryIds;
                    const restored = [...restoredList];
                    restored.splice(Math.max(0, Math.min(audit.sourceIndex, restored.length)), 0, memory.id);
                    if (audit.sourceCollection === 'live') source.liveMemoryIds = restored;
                    else source.archivedMemoryIds = restored;
                    const restoredTotal = source.liveMemoryIds.length + source.archivedMemoryIds.length;
                    source.sealed = audit.sourceWasSealed || source.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP
                        || restoredTotal >= EVENT_BOX_SEAL_THRESHOLD;
                    audit.undoneAt = at;
                    source.membershipHistory = (source.membershipHistory || []).map(item => item.id === audit!.id ? audit! : item);
                    source.updatedAt = at;
                    boxes.put(source);
                    memory.eventBoxId = source.id;
                    memory.archived = audit.sourceCollection === 'archived'
                        ? (audit.previousArchived ?? true)
                        : (audit.previousArchived ?? false);
                    nodes.put(withMemorySourceDependencyKeys(memory));
                    changedMemoryId = memory.id;
                    result.undone = true;
                } catch (error) { failure = error; tx.abort(); }
            };

            const loadDetails = () => {
                if (!sourceLoaded || detailRequestsStarted) return;
                detailRequestsStarted = true;
                if (!sourceBox) {
                    failure = new Error('来源事件盒已不存在，无法撤销');
                    tx.abort();
                    return;
                }
                audit = (sourceBox.membershipHistory || []).find(item => item.id === auditId);
                if (!audit || audit.undoneAt) {
                    targetLoaded = true;
                    nodeLoaded = true;
                    commit();
                    return;
                }
                const nodeReq = nodes.get(audit.memoryNodeId);
                nodeReq.onsuccess = () => { node = nodeReq.result; nodeLoaded = true; commit(); };
                nodeReq.onerror = () => { failure = nodeReq.error || new Error('读取待撤销记忆失败'); tx.abort(); };
                if (audit.targetBoxId) {
                    const targetReq = boxes.get(audit.targetBoxId);
                    targetReq.onsuccess = () => { targetBox = targetReq.result; targetLoaded = true; commit(); };
                    targetReq.onerror = () => { failure = targetReq.error || new Error('读取目标事件盒失败'); tx.abort(); };
                } else {
                    targetLoaded = true;
                    commit();
                }
            };

            sourceReq.onsuccess = () => { sourceBox = sourceReq.result; sourceLoaded = true; loadDetails(); };
            sourceReq.onerror = () => { failure = sourceReq.error || new Error('读取来源事件盒失败'); tx.abort(); };
        }).then(async result => {
            if (result.undone && changedMemoryId) {
                const updated = await getByKey<MemoryNode>(STORE_MEMORY_NODES, changedMemoryId);
                if (updated) {
                    bm25Index.onNodeSaved(updated);
                    syncNodeMetadataToRemote(updated);
                }
                notifyMemoryNodesChanged(charId);
            }
            return result;
        });
    },

    /**
     * Detach every live member from one EventBox in a single IndexedDB transaction.
     * Each member gets a sequential audit snapshot; undo them in reverse order to
     * restore the exact original member order without overwriting later changes.
     */
    detachAllLiveMemories: async (
        charId: string, sourceBoxId: string, expectedLiveMemoryIds: string[],
    ): Promise<{ changed: boolean; memoryIds: string[]; audits: MemoryMembershipAudit[] }> => {
        const db = await openDB();
        let committedNodes: MemoryNode[] = [];
        const result = await new Promise<{
            changed: boolean; memoryIds: string[]; audits: MemoryMembershipAudit[];
        }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES], 'readwrite');
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const sourceReq = boxes.get(sourceBoxId);
            let sourceBox: EventBox | undefined;
            let failure: unknown;
            let outcome = { changed: false, memoryIds: [] as string[], audits: [] as MemoryMembershipAudit[] };
            let nodeReadsStarted = false;
            tx.oncomplete = () => resolve(outcome);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('批量解绑已回滚，原成员关系保持不变'));

            const abort = (error: unknown) => {
                failure = error;
                tx.abort();
            };

            sourceReq.onsuccess = () => {
                sourceBox = sourceReq.result;
                try {
                    const source = sourceBox;
                    if (!source || source.charId !== charId) throw new Error('来源事件盒不存在或不属于当前角色');
                    if (nodeReadsStarted) return;
                    nodeReadsStarted = true;
                    const ids = [...source.liveMemoryIds];
                    if (ids.length !== expectedLiveMemoryIds.length
                        || ids.some((id, index) => id !== expectedLiveMemoryIds[index])) {
                        throw new Error('事件盒近期成员在确认后发生变化；请刷新后再试，未执行任何解绑');
                    }
                    if (ids.length === 0) return;
                    if (ids.length > 100) throw new Error('单次批量解绑最多处理 100 条近期记忆，请分批整理');
                    if (new Set(ids).size !== ids.length) throw new Error('事件盒的活跃成员列表存在重复 ID，已停止批量解绑');
                    if (source.summaryNodeId && source.summaryCoveredMemoryIds === undefined) {
                        throw new Error('此旧事件盒尚未记录摘要覆盖范围；为避免重复记忆，请先重新整合摘要');
                    }
                    const requests = ids.map(id => nodes.get(id));
                    const found: Array<MemoryNode | undefined> = new Array(ids.length);
                    let pending = requests.length;
                    const finish = () => {
                        if (--pending > 0) return;
                        try {
                            for (let index = 0; index < ids.length; index++) {
                                const memory = found[index];
                                if (!memory || memory.charId !== charId || memory.eventBoxId !== source.id) {
                                    throw new Error('有近期记忆已被删除或移出事件盒；请刷新后重试，未执行任何解绑');
                                }
                                if (memory.archived === true) {
                                    throw new Error('近期成员中存在已归档记忆，列表状态不一致；未执行任何解绑');
                                }
                                if (!sameMemoryStoryScope(memory.storyScope, source.storyScope)) {
                                    throw new Error('有近期记忆的故事/世代/分支范围与事件盒不一致；未执行任何解绑');
                                }
                                if (source.summaryCoveredMemoryIds?.includes(memory.id)) {
                                    throw new Error('有近期记忆已纳入事件盒摘要；请先重新整合摘要，未执行任何解绑');
                                }
                            }

                            const remaining = [...source.liveMemoryIds];
                            const archivedSnapshot = [...source.archivedMemoryIds];
                            const audits: MemoryMembershipAudit[] = [];
                            const now = Math.max(Date.now(), source.updatedAt + 1);
                            found.forEach((memory, index) => {
                                const current = memory!;
                                const sourceIndex = remaining.indexOf(current.id);
                                if (sourceIndex < 0) throw new Error('近期成员顺序在批量解绑期间发生变化');
                                remaining.splice(sourceIndex, 1);
                                const at = now + index;
                                audits.push({
                                    id: `mma_${at}_${Math.random().toString(36).slice(2, 9)}`,
                                    at,
                                    action: 'detach',
                                    sourceBoxId: source.id,
                                    targetBoxId: null,
                                    memoryNodeId: current.id,
                                    sourceCollection: 'live',
                                    sourceIndex,
                                    ...(current.archived !== undefined ? { previousArchived: current.archived } : {}),
                                    sourceWasSealed: Boolean(source.sealed),
                                    sourceLiveMemoryIdsAfterMove: [...remaining],
                                    sourceArchivedMemoryIdsAfterMove: archivedSnapshot,
                                });
                                current.eventBoxId = null;
                                current.archived = false;
                                nodes.put(withMemorySourceDependencyKeys(current));
                            });

                            source.liveMemoryIds = remaining;
                            source.membershipHistory = [...(source.membershipHistory || []), ...audits].slice(-100);
                            source.updatedAt = now + ids.length - 1;
                            boxes.put(source);
                            committedNodes = found.map(node => node!);
                            outcome = { changed: true, memoryIds: ids, audits };
                        } catch (error) { abort(error); }
                    };
                    requests.forEach((request, index) => {
                        request.onsuccess = () => { found[index] = request.result; finish(); };
                        request.onerror = () => abort(request.error || new Error('读取待解绑成员失败'));
                    });
                } catch (error) { abort(error); }
            };
            sourceReq.onerror = () => abort(sourceReq.error || new Error('读取来源事件盒失败'));
        });

        if (result.changed) {
            for (const node of committedNodes) {
                bm25Index.onNodeSaved(node);
                syncNodeMetadataToRemote(node);
            }
            notifyMemoryNodesChanged(charId);
        }
        return result;
    },

    save: (box: EventBox) => saveEventBoxesPreservingRelationHistory([box]),

    getById: (id: string) => getByKey<EventBox>(STORE_EVENT_BOXES, id),

    delete: (id: string) => deleteByKey(STORE_EVENT_BOXES, id),

    getByCharId: (charId: string) =>
        getAllByIndex<EventBox>(STORE_EVENT_BOXES, 'charId', charId),

    /** 批量保存（merge/compression 场景用） */
    saveMany: async (boxes: EventBox[]): Promise<void> => saveEventBoxesPreservingRelationHistory(boxes),
};

// ─── RoomPlate CRUD（房间门牌） ───────────────────────

/** 门牌主键：一角色一房间一块 */
export function plateId(charId: string, room: PlateRoom): string {
    return `${charId}:${room}`;
}

export const RoomPlateDB = {
    save: (plate: RoomPlate) => put<RoomPlate>(STORE_ROOM_PLATES, plate),

    get: (charId: string, room: PlateRoom) =>
        getByKey<RoomPlate>(STORE_ROOM_PLATES, plateId(charId, room)),

    getByCharId: (charId: string) =>
        getAllByIndex<RoomPlate>(STORE_ROOM_PLATES, 'charId', charId),

    delete: (charId: string, room: PlateRoom) =>
        deleteByKey(STORE_ROOM_PLATES, plateId(charId, room)),
};

/**
 * 「门牌被后台改写过了」的窗口事件（`detail: { charId, rooms }`）。
 *
 * 给云端整理用的：结果晚几分钟才回来，那时用户多半正开着记忆宫殿。门牌已经写进
 * IndexedDB，界面却还挂着提交前那份——不派这个事件的话得关掉再打开才看得见，看上去
 * 就像整理压根没跑。名字放在门牌读写这一层，派发方和监听方都别手抄字符串。
 */
export const ROOM_PLATES_UPDATED_EVENT = 'room-plates-updated';

/**
 * 读一块门牌，没有就现造一块空的（不落库，由调用方决定要不要存）。
 *
 * 住在这儿是因为两条整理路径（本地的 roomPlates、上云的 roomPlateCloud）都要它，
 * 而新门牌的初始形态——尤其是 `version: 0` 这个乐观锁起点——两边必须一模一样。
 */
export async function loadOrCreatePlate(charId: string, room: PlateRoom): Promise<RoomPlate> {
    const existing = await RoomPlateDB.get(charId, room);
    if (existing) return existing;
    return {
        id: plateId(charId, room),
        charId,
        room,
        entries: [],
        updatedAt: Date.now(),
        version: 0,
    };
}

/**
 * 每块门牌一条落库队列（见 mutatePlate）。
 *
 * 键是门牌主键，所以上限是「角色数 × 4」，用不着回收；存的也只是一个已 settle 的 Promise。
 */
const plateWriteQueues = new Map<string, Promise<unknown>>();

/**
 * 改一块门牌：**现读一份 → 改 → 整块存回去**，同一块门牌上的改动排队走，不并发。
 *
 * 门牌是「整块对象存回去」的形状，而动它的路有四条，彼此完全不知道对方存在：
 * 云端整理结果落地、本地整理落库、送达保证兜底并入、以及门牌面板上用户手改。任意两条
 * 撞在一起就是后写的把先写的整块盖掉——用户刚敲的字没了，或者一整轮整理的成果没了，
 * 而两边日志都显示成功。各自在自己那条路里排队是不够的（面板原先就是这么做的），
 * 队伍必须是**按门牌**的一条，所有路共用。
 *
 * `change` 要是纯的——只回答「这份门牌该改成什么样」，回 null 表示不用改。要往界面上
 * 说话、要记日志的，在外面等这个 promise 落定之后再说。
 *
 * @returns 存进去的那一份；`change` 回 null（不用改）时是 null。落库出错照常抛。
 */
export async function mutatePlate(
    charId: string,
    room: PlateRoom,
    change: (plate: RoomPlate) => RoomPlate | null,
): Promise<RoomPlate | null> {
    const key = plateId(charId, room);
    const run = async (): Promise<RoomPlate | null> => {
        const fresh = await loadOrCreatePlate(charId, room);
        const next = change(fresh);
        if (!next) return null;
        await RoomPlateDB.save(next);
        return next;
    };
    // 前一次的成败不影响后一次排上队（两个分支都是 run），但队尾要吞掉异常——
    // 不吞的话一次落库失败会变成后面每一次的 unhandled rejection。
    const write = (plateWriteQueues.get(key) ?? Promise.resolve()).then(run, run);
    plateWriteQueues.set(key, write.catch(() => {}));
    return write;
}

// ─── DigestReport CRUD（消化日志） ────────────────────

export const DigestReportDB = {
    /** 保存并修剪：每角色只留最近 DIGEST_REPORT_KEEP 条 */
    save: async (report: DigestReport): Promise<void> => {
        await put<DigestReport>(STORE_DIGEST_REPORTS, report);
        try {
            const all = await getAllByIndex<DigestReport>(STORE_DIGEST_REPORTS, 'charId', report.charId);
            if (all.length > DIGEST_REPORT_KEEP) {
                const overflow = all
                    .sort((a, b) => b.createdAt - a.createdAt)
                    .slice(DIGEST_REPORT_KEEP);
                for (const old of overflow) {
                    await deleteByKey(STORE_DIGEST_REPORTS, old.id);
                }
            }
        } catch { /* 修剪失败不影响本条保存 */ }
    },

    /** 按时间倒序（最新在前） */
    getByCharId: (charId: string): Promise<DigestReport[]> =>
        getAllByIndex<DigestReport>(STORE_DIGEST_REPORTS, 'charId', charId)
            .then(list => list.sort((a, b) => b.createdAt - a.createdAt)),

    delete: (id: string) => deleteByKey(STORE_DIGEST_REPORTS, id),
};

// ─── Anticipation CRUD ────────────────────────────────

export const AnticipationDB = {
    save: (ant: Anticipation) => put<Anticipation>(STORE_ANTICIPATIONS, ant),

    getById: (id: string) => getByKey<Anticipation>(STORE_ANTICIPATIONS, id),

    delete: (id: string) => deleteByKey(STORE_ANTICIPATIONS, id),

    getByCharId: (charId: string) =>
        getAllByIndex<Anticipation>(STORE_ANTICIPATIONS, 'charId', charId),

    getByStatus: (charId: string, status: AnticipationStatus): Promise<Anticipation[]> =>
        getAllByIndex<Anticipation>(STORE_ANTICIPATIONS, 'charId', charId)
            .then(ants => ants.filter(a => a.status === status)),

    getActive: (charId: string) =>
        AnticipationDB.getByStatus(charId, 'active'),
};
