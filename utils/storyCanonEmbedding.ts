import type { StoryCanonArchive, StoryCanonRecord, StoryCanonVector } from '../types';
import type { EmbeddingConfig } from './memoryPalace/types';
import { DB } from './db';
import { cosineSimilarity, getEmbedding, getEmbeddingConfig, getEmbeddings, modelSupportsDimensions } from './memoryPalace/embedding';
import {
    normalizeStoryCanonArchive,
    storyCanonRecordAtVersion,
    selectPromptEligibleStoryCanonRecords,
    type StoryCanonRecallScope,
} from './storyCanon';

export const STORY_CANON_CHUNK_CHARS = 1400;

export interface StoryCanonChunk {
    index: number;
    text: string;
}

export interface StoryCanonVectorizeResult {
    status: 'indexed' | 'unchanged' | 'skipped-unapproved' | 'missing-config';
    chunks: number;
    model?: string;
}

export interface StoryCanonSearchResult {
    record: StoryCanonRecord;
    similarity: number;
    matchedChunks: number;
}

/** Non-cryptographic content fingerprint used only to detect stale derived vectors. */
export function storyCanonContentHash(record: StoryCanonRecord): string {
    const text = JSON.stringify([
        record.title,
        record.category,
        record.tags,
        record.content.replace(/\r\n/g, '\n').trim(),
    ]);
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        first = Math.imul(first ^ code, 0x01000193);
        second = Math.imul(second ^ code, 0x85ebca6b);
    }
    return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}

function splitOversizedParagraph(value: string, maxChars: number): string[] {
    const chunks: string[] = [];
    let remaining = value.trim();
    const overlap = 100;
    while (remaining.length > maxChars) {
        // lastIndexOf's end index is inclusive. Search only through maxChars - 1,
        // then include the delimiter without ever producing a maxChars + 1 piece.
        const lastAllowedIndex = maxChars - 1;
        let cut = remaining.lastIndexOf('\n', lastAllowedIndex);
        if (cut < maxChars * 0.55) {
            const sentenceCuts = ['。', '！', '？', '.', '!', '?', '；', ';'];
            for (const delimiter of sentenceCuts) {
                cut = Math.max(cut, remaining.lastIndexOf(delimiter, lastAllowedIndex));
            }
        }
        if (cut < maxChars * 0.55) cut = maxChars;
        else cut = Math.min(maxChars, cut + 1);
        const piece = remaining.slice(0, cut).trim();
        if (!piece) throw new Error('Story Canon 分块失败：遇到空段落');
        chunks.push(piece);
        const nextStart = Math.max(1, cut - overlap);
        remaining = remaining.slice(nextStart).trim();
    }
    if (remaining) chunks.push(remaining);
    return chunks;
}

/** Preserve paragraph boundaries; only split a long paragraph when necessary. */
export function chunkStoryCanonRecord(
    record: StoryCanonRecord,
    maxChars: number = STORY_CANON_CHUNK_CHARS,
): StoryCanonChunk[] {
    if (!Number.isSafeInteger(maxChars) || maxChars < 300) throw new Error('Story Canon 分块长度无效');
    // Reserve at least half of every chunk for actual Canon content. Titles and
    // tags are useful retrieval context, but must never consume the whole chunk.
    const metadataBudget = Math.floor(maxChars / 2);
    const title = record.title.slice(0, Math.min(120, metadataBudget));
    const category = `设定类型：${record.category}`;
    const tagsPrefix = record.tags.length ? '\n标签：' : '';
    const metadata = [title, category].filter(Boolean).join('\n')
        + (tagsPrefix ? `${tagsPrefix}${record.tags.join('、').slice(0, Math.max(0, metadataBudget - title.length - category.length - tagsPrefix.length - 2))}` : '');
    const safeMetadata = metadata.slice(0, metadataBudget);
    const bodyBudget = maxChars - safeMetadata.length - 2;
    const paragraphs = record.content
        .replace(/\r\n/g, '\n')
        .split(/\n\s*\n/)
        .map(part => part.trim())
        .filter(Boolean);
    const parts = paragraphs.flatMap(paragraph => splitOversizedParagraph(paragraph, bodyBudget));
    const grouped: string[] = [];
    let current = '';
    for (const part of parts) {
        if (current && current.length + part.length + 2 > bodyBudget) {
            grouped.push(current);
            current = '';
        }
        current = current ? `${current}\n\n${part}` : part;
    }
    if (current) grouped.push(current);

    return grouped.map((part, index) => ({
        index,
        text: `${safeMetadata}\n\n${part}`,
    }));
}

function isPromptApproved(record: StoryCanonRecord): boolean {
    return record.active && (
        record.reviewStatus === 'user_confirmed'
        || (record.reviewStatus === 'source_verified' && record.sourceRefs.length > 0)
    );
}

async function readLatestStoryCanonRecord(record: StoryCanonRecord): Promise<StoryCanonRecord> {
    const root = (await DB.getStoryTheaters()).find(entry => entry.id === record.scope.storyId && !entry.branch);
    const latestArchive = root?.storyCanon
        ? normalizeStoryCanonArchive(root.storyCanon, record.scope.storyId)
        : undefined;
    const latest = latestArchive?.records.find(item => item.id === record.id);
    if (!latest
        || latest.version !== record.version
        || latest.active !== record.active
        || latest.reviewStatus !== record.reviewStatus
        || storyCanonContentHash(latest) !== storyCanonContentHash(record)
        || !sameCanonScope(latest.scope, record.scope)) {
        throw new Error('设定在向量化期间已被修改。为避免旧向量覆盖新版本，请重新打开设定后再建立索引。');
    }
    return latest;
}

function sameCanonScope(
    a: StoryCanonRecord['scope'],
    b: StoryCanonRecord['scope'],
): boolean {
    if (a.storyId !== b.storyId || a.level !== b.level) return false;
    if (a.level === 'story' && b.level === 'story') return true;
    if (a.level === 'generation' && b.level === 'generation') {
        return a.generationId === b.generationId;
    }
    if (a.level === 'branch' && b.level === 'branch') {
        return a.generationId === b.generationId
            && a.branchId === b.branchId
            && (a.inheritToDescendants === true) === (b.inheritToDescendants === true);
    }
    return false;
}

function vectorRowId(storyId: string, recordId: string, version: number, chunkIndex: number): string {
    return `${storyId}::${recordId}::v${version}::c${chunkIndex}`;
}

/**
 * Generate or refresh the independent Canon vector index for one approved record.
 * No MemoryNode or ordinary MemoryVector records are created.
 */
export async function indexStoryCanonRecord(
    record: StoryCanonRecord,
    config: EmbeddingConfig | null = getEmbeddingConfig(),
    now: number = Date.now(),
): Promise<StoryCanonVectorizeResult> {
    const latestRecord = await readLatestStoryCanonRecord(record);
    if (!isPromptApproved(latestRecord)) {
        await DB.replaceStoryCanonVectorVersion(record.scope.storyId, record.id, record.version, []);
        return { status: 'skipped-unapproved', chunks: 0 };
    }
    if (!config?.baseUrl || !config.apiKey || !config.model) {
        return { status: 'missing-config', chunks: 0 };
    }

    const chunks = chunkStoryCanonRecord(record);
    if (!chunks.length) throw new Error('正式设定正文为空，无法生成语义索引');
    const contentHash = storyCanonContentHash(record);
    const existing = (await DB.getStoryCanonVectors(record.scope.storyId))
        .filter(row => row.recordId === record.id);
    const requestedDimensions = modelSupportsDimensions(config.model) && config.dimensions
        ? config.dimensions
        : undefined;
    const unchanged = existing.length === chunks.length
        && existing.every(row => row.recordVersion === record.version
            && row.contentHash === contentHash
            && row.model === config.model
            && (requestedDimensions === undefined || row.dimensions === requestedDimensions)
            && row.chunkCount === chunks.length
            && row.vector.length === row.dimensions
            && row.vector.every(Number.isFinite));
    if (unchanged) return { status: 'unchanged', chunks: existing.length, model: config.model };

    const embeddings = await getEmbeddings(chunks.map(chunk => chunk.text), config);
    if (embeddings.length !== chunks.length
        || embeddings.some(vector => vector.length === 0 || !Array.from(vector).every(Number.isFinite))) {
        throw new Error('Embedding 返回的 Canon 向量不完整或无效，旧索引未被替换');
    }
    const dimensions = embeddings[0].length;
    if (embeddings.some(vector => vector.length !== dimensions)) {
        throw new Error('Embedding 返回的 Canon 向量维度不一致，旧索引未被替换');
    }
    if (requestedDimensions !== undefined && dimensions !== requestedDimensions) {
        throw new Error('Embedding 返回维度与配置的 dimensions 不一致，旧索引未被替换');
    }

    const rows: StoryCanonVector[] = chunks.map((chunk, index) => ({
        id: vectorRowId(record.scope.storyId, record.id, record.version, chunk.index),
        storyId: record.scope.storyId,
        recordId: record.id,
        recordVersion: record.version,
        chunkIndex: chunk.index,
        chunkCount: chunks.length,
        contentHash,
        model: config.model,
        dimensions,
        vector: Array.from(embeddings[index]),
        createdAt: now,
    }));
    // The Embedding call may take seconds. Re-read the authoritative Canon record
    // before replacing the old index so an edit in another tab cannot publish stale chunks.
    await readLatestStoryCanonRecord(record);
    await DB.replaceStoryCanonVectorVersion(record.scope.storyId, record.id, record.version, rows);
    return { status: 'indexed', chunks: rows.length, model: config.model };
}

/** Remove only the derived vector index; never changes the Canon source record. */
export async function removeStoryCanonVectorIndex(storyId: string, recordId: string): Promise<void> {
    await DB.replaceStoryCanonVectors(storyId, recordId, []);
}

/**
 * Scope- and review-filter first, then score matching vector chunks and collapse
 * hits back to full Canon records. This function does not inject any Prompt.
 */
export async function searchStoryCanonRecords(
    query: string,
    archive: { storyId: string; records: StoryCanonRecord[] },
    requestedScope: StoryCanonRecallScope,
    options: {
        config?: EmbeddingConfig | null;
        ancestorBranchIds?: string[];
        ancestorOriginKeys?: string[];
        originKeyStoryId?: string;
        forkSnapshotRecordVersions?: Record<string, number>;
        forkSnapshotRecords?: StoryCanonRecord[];
        topK?: number;
        threshold?: number;
    } = {},
): Promise<StoryCanonSearchResult[]> {
    const text = query.trim();
    if (!text) return [];
    const config = options.config ?? getEmbeddingConfig();
    if (!config?.baseUrl || !config.apiKey || !config.model) return [];

    if (archive.storyId !== requestedScope.storyId) return [];
    const latestRoot = (await DB.getStoryTheaters()).find(entry => entry.id === archive.storyId && !entry.branch);
    const rootArchive = latestRoot?.storyCanon
        ? normalizeStoryCanonArchive(latestRoot.storyCanon, archive.storyId)
        : options.forkSnapshotRecords?.length
            ? normalizeStoryCanonArchive(archive, archive.storyId)
            : undefined;
    // The persisted root remains authoritative. The only fallback is a self-contained
    // immutable fork snapshot carried by the branch itself.
    if (!rootArchive) return [];
    const recordsById = new Map(rootArchive.records.map(record => [record.id, record]));
    for (const snapshotRecord of options.forkSnapshotRecords || []) {
        const current = recordsById.get(snapshotRecord.id);
        const version = options.forkSnapshotRecordVersions?.[snapshotRecord.id];
        if (!current || (version !== undefined && !storyCanonRecordAtVersion(current, version))) {
            recordsById.set(snapshotRecord.id, snapshotRecord);
        }
    }
    const latestArchive: StoryCanonArchive = { ...rootArchive, records: [...recordsById.values()] };
    const visible = selectPromptEligibleStoryCanonRecords(
        latestArchive,
        requestedScope,
        options.ancestorBranchIds || [],
        options.ancestorOriginKeys || [],
        options.originKeyStoryId || requestedScope.storyId,
        options.forkSnapshotRecordVersions,
    );
    if (!visible.length) return [];
    const visibleById = new Map(visible.map(record => [record.id, record]));
    const vectors = await DB.getStoryCanonVectors(archive.storyId);
    const validVectors = vectors.filter(row => {
        const record = visibleById.get(row.recordId);
        if (!record) return false;
        return row.recordVersion === record.version
            && row.contentHash === storyCanonContentHash(record)
            && row.model === config.model
            && row.dimensions === row.vector.length;
    });
    if (!validVectors.length) return [];

    const queryVector = await getEmbedding(text, config);
    const best = new Map<string, { similarity: number; chunks: Set<number> }>();
    for (const row of validVectors) {
        if (row.vector.length !== queryVector.length) continue;
        const similarity = cosineSimilarity(queryVector, row.vector);
        if (similarity < (options.threshold ?? 0.28)) continue;
        const current = best.get(row.recordId) || { similarity: 0, chunks: new Set<number>() };
        current.similarity = Math.max(current.similarity, similarity);
        current.chunks.add(row.chunkIndex);
        best.set(row.recordId, current);
    }
    return [...best.entries()]
        .map(([recordId, match]) => ({
            record: visibleById.get(recordId)!,
            similarity: match.similarity,
            matchedChunks: match.chunks.size,
        }))
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, options.topK ?? 8);
}
