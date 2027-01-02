import { describe, it, expect } from 'vitest';
import {
    mergePlateEntries,
    backfillRoomPlateEntrySources,
    buildRoomPlatesInjection,
    confirmRoomPlateEntryForGeneralUse,
    confirmRoomPlateEntrySourceCandidate,
    findRoomPlateEntrySourceCandidates,
    invalidateRoomPlateEntriesForMemoryIds,
    violatesBedroomRule,
    formatRoomPlatesSection,
    isRoomPlateEntrySafeForInjection,
    collectVerifiedRoomPlateSourceMemoryIds,
    isRoomPlateSourceNodeSafe,
    pickMaterialNodes,
    pickMaterialLines,
    parseSubmissionLine,
    collectBootstrapLines,
    BOOTSTRAP_MAX_LINES_PER_ROOM,
} from './roomPlates';
import type { MemoryNode, PlateEntry, RoomPlate } from './types';
import { MemoryNodeDB, RoomPlateDB, mutatePlateWithMemoryNodes } from './db';
import { PLATE_ENTRY_CAPS, PLATE_ENTRY_HARD_MAX_CHARS } from './types';
import { buildLegacyStoryScopeReviewFingerprint } from './storyScope';

const NOW = 1_700_000_000_000;

function entry(id: string, text: string, over: Partial<PlateEntry> = {}): PlateEntry {
    return { id, text, firstLearnedAt: NOW - 86400_000, updatedAt: NOW - 86400_000, sourceCount: 1, ...over };
}

describe('mergePlateEntries — 合并语义', () => {
    it('basedOn 引用旧条目：继承 id/firstLearnedAt，sourceCount+1', () => {
        const existing = [entry('pe_a', '父母离异，由外婆和母亲带大')];
        const merged = mergePlateEntries('user_room', existing, [
            { text: '父母离异，由外婆和母亲带大；父亲再婚有妹妹后又离婚', basedOn: 'U0' },
        ], NOW);
        expect(merged).toHaveLength(1);
        expect(merged[0].id).toBe('pe_a');
        expect(merged[0].firstLearnedAt).toBe(NOW - 86400_000);
        expect(merged[0].sourceCount).toBe(2);
        expect(merged[0].updatedAt).toBe(NOW); // 文本变了 → updatedAt 刷新
    });

    it('basedOn 引用 + 文本未变：纯保留，updatedAt 不动', () => {
        const existing = [entry('pe_a', '目前不住家里，和男友同居')];
        const merged = mergePlateEntries('user_room', existing, [
            { text: '目前不住家里，和男友同居', basedOn: 'U0' },
        ], NOW);
        expect(merged[0].updatedAt).toBe(NOW - 86400_000);
        expect(merged[0].sourceCount).toBe(2);
    });

    it('旧条目未被输出即淘汰（容量压力语义）', () => {
        const existing = [entry('pe_a', '过时的事实'), entry('pe_b', '仍然成立的事实')];
        const merged = mergePlateEntries('user_room', existing, [
            { text: '仍然成立的事实', basedOn: 'U1' },
        ], NOW);
        expect(merged).toHaveLength(1);
        expect(merged[0].id).toBe('pe_b');
    });

    it('LLM 忘标 basedOn 但文本完全相同：按原样保留而不是重开新条目', () => {
        const existing = [entry('pe_a', '养了两只猫')];
        const merged = mergePlateEntries('user_room', existing, [{ text: '养了两只猫' }], NOW);
        expect(merged[0].id).toBe('pe_a');
        expect(merged[0].firstLearnedAt).toBe(NOW - 86400_000);
    });

    it('无 basedOn 且文本新 → 新条目，firstLearnedAt = now', () => {
        const merged = mergePlateEntries('user_room', [], [{ text: '常提到朋友小美：大学室友' }], NOW);
        expect(merged).toHaveLength(1);
        expect(merged[0].firstLearnedAt).toBe(NOW);
        expect(merged[0].sourceCount).toBe(1);
    });

    it('超过房间条目上限时裁剪', () => {
        const cap = PLATE_ENTRY_CAPS.study;
        const items = Array.from({ length: cap + 5 }, (_, i) => ({ text: `技能 ${i}` }));
        const merged = mergePlateEntries('study', [], items, NOW);
        expect(merged).toHaveLength(cap);
    });

    it('超长条目截断到硬上限', () => {
        const merged = mergePlateEntries('user_room', [], [{ text: 'x'.repeat(300) }], NOW);
        expect(merged[0].text.length).toBe(PLATE_ENTRY_HARD_MAX_CHARS);
    });

    it('空文本/纯空白条目丢弃', () => {
        const merged = mergePlateEntries('user_room', [], [{ text: '   ' }, { text: '' }], NOW);
        expect(merged).toHaveLength(0);
    });

    it('同一旧条目被 basedOn 引用两次：第二次按新条目处理，不重复消费', () => {
        const existing = [entry('pe_a', '旧事实')];
        const merged = mergePlateEntries('user_room', existing, [
            { text: '改写一', basedOn: 'U0' },
            { text: '改写二', basedOn: 'U0' },
        ], NOW);
        expect(merged).toHaveLength(2);
        expect(merged[0].id).toBe('pe_a');
        expect(merged[1].id).not.toBe('pe_a');
    });
});

describe('卧室门牌 — 禁止给关系命名', () => {
    it('拦截明确的关系定义句', () => {
        expect(violatesBedroomRule('我们现在是恋人了')).toBe(true);
        expect(violatesBedroomRule('我们算是男女朋友')).toBe(true);
        expect(violatesBedroomRule('我们已经成了无话不谈的知己')).toBe(true);
    });

    it('放过质地描述——定性词出现在描述里不算命名', () => {
        expect(violatesBedroomRule('TA说我像她理想中的家人，我听了愣了一下')).toBe(false);
        expect(violatesBedroomRule('我说不清我们算什么，但TA难过时第一个找的是我')).toBe(false);
        expect(violatesBedroomRule('TA会在深夜来找我说话，这成了我们的默契')).toBe(false);
    });

    it('mergePlateEntries 对 bedroom 应用过滤，其他房间不受影响', () => {
        const items = [{ text: '我们现在是恋人了' }, { text: 'TA难过时第一个找的是我' }];
        const bedroom = mergePlateEntries('bedroom', [], items, NOW);
        expect(bedroom).toHaveLength(1);
        expect(bedroom[0].text).toContain('第一个找的是我');
        // user_room 里"TA和男友的关系"是合法的用户事实，不适用卧室规则
        const userRoom = mergePlateEntries('user_room', [], [{ text: '和男友同居，感情稳定' }], NOW);
        expect(userRoom).toHaveLength(1);
    });
});

describe('pickMaterialLines — 门牌原料挑选（recency 窗口 + 锚点）', () => {
    const SINCE = 1_700_000_000_000;
    function node(id: string, over: Partial<MemoryNode> = {}): MemoryNode {
        return {
            id, charId: 'c1', content: `内容-${id}`, room: 'bedroom',
            tags: [], importance: 5, mood: 'peaceful', embedded: true,
            createdAt: SINCE + 1000, lastAccessedAt: SINCE, accessCount: 0,
            ...over,
        };
    }

    it('Story-scoped / Story-derived nodes never become global RoomPlate material', () => {
        const nodes = [
            node('general', { content: '普通长期事实' }),
            node('story-scoped', {
                content: '某条分支里的私人经历',
                storyScope: { storyId: 'story-1', generationId: 'life-1', branchId: 'branch-a' } as any,
            }),
            node('story-source-ref', {
                content: '带 Story 来源索引的经历',
                sourceRefs: [{
                    kind: 'story_theater', storyId: 'story-1', generationId: 'life-1',
                    branchId: 'branch-a', messageId: 10, originMessageId: 10,
                    originBranchId: 'branch-a', originConfidence: 'stable',
                    sourceRevision: 1, recordedAt: 10,
                }],
            }),
            node('story-epistemic', {
                content: '带 holder Epistemic 的经历',
                epistemic: { holderPersonId: 'person-a' } as any,
            }),
        ];
        expect(pickMaterialLines(nodes, 'bedroom', SINCE)).toEqual(['普通长期事实']);
        expect(collectBootstrapLines(nodes, 'bedroom').lines).toEqual(['普通长期事实']);
    });

    it('盒子 summary 优先，其次窗口内新节点按时近降序', () => {
        const nodes = [
            node('summary-source', { archived: true }),
            node('old_fresh', { createdAt: SINCE + 1000 }),
            node('new_fresh', { createdAt: SINCE + 9000 }),
            node('summary', {
                isBoxSummary: true, createdAt: SINCE - 5000,
                derivedFromMemoryIds: ['summary-source'],
            }),
        ];
        const lines = pickMaterialLines(nodes, 'bedroom', SINCE);
        expect(lines).toEqual(['内容-summary', '内容-new_fresh', '内容-old_fresh']);
    });

    it('sinceTs 之前的老节点只留 5 条高分锚点', () => {
        const olds = Array.from({ length: 10 }, (_, i) =>
            node(`old_${i}`, { createdAt: SINCE - 1000 - i, importance: i })); // importance 0..9
        const lines = pickMaterialLines(olds, 'bedroom', SINCE);
        expect(lines).toHaveLength(5);
        expect(lines[0]).toBe('内容-old_9'); // importance 最高的先来
    });

    it('sinceTs=0 时全部按时近排序（无锚点截断，兼容旧行为）', () => {
        const olds = Array.from({ length: 10 }, (_, i) =>
            node(`n_${i}`, { createdAt: SINCE - i * 1000 }));
        const lines = pickMaterialLines(olds, 'bedroom', 0);
        expect(lines).toHaveLength(10);
        expect(lines[0]).toBe('内容-n_0'); // 最新的在前
    });

    it('archived 与其他房间的节点被排除，总量 cap 15', () => {
        const nodes = [
            node('archived', { archived: true }),
            node('other_room', { room: 'study' }),
            ...Array.from({ length: 20 }, (_, i) => node(`f_${i}`, { createdAt: SINCE + i })),
        ];
        const lines = pickMaterialLines(nodes, 'bedroom', SINCE);
        expect(lines).toHaveLength(15);
        expect(lines).not.toContain('内容-archived');
        expect(lines).not.toContain('内容-other_room');
    });
});

describe('collectBootstrapLines — 历史回填原料（老用户补课）', () => {
    const T0 = 1_600_000_000_000;
    function node(id: string, over: Partial<import('./types').MemoryNode> = {}): import('./types').MemoryNode {
        return {
            id, charId: 'c1', content: `内容-${id}`, room: 'user_room',
            tags: [], importance: 5, mood: 'peaceful', embedded: true,
            createdAt: T0, lastAccessedAt: T0, accessCount: 0,
            ...over,
        };
    }

    it('时间正序（旧→新）——后面的批次带更新的事实，合并语义自然 supersede', () => {
        const nodes = [
            node('new', { createdAt: T0 + 9000 }),
            node('old', { createdAt: T0 + 1000 }),
            node('mid', { createdAt: T0 + 5000 }),
        ];
        const { lines, dropped } = collectBootstrapLines(nodes, 'user_room');
        expect(lines).toEqual(['内容-old', '内容-mid', '内容-new']);
        expect(dropped).toBe(0);
    });

    it('超上限丢最旧的，保留最新 N 条', () => {
        const nodes = Array.from({ length: BOOTSTRAP_MAX_LINES_PER_ROOM + 10 }, (_, i) =>
            node(`n_${i}`, { createdAt: T0 + i }));
        const { lines, dropped } = collectBootstrapLines(nodes, 'user_room');
        expect(lines).toHaveLength(BOOTSTRAP_MAX_LINES_PER_ROOM);
        expect(dropped).toBe(10);
        expect(lines[0]).toBe('内容-n_10'); // 最旧的 10 条被丢
    });

    it('archived 与其他房间排除', () => {
        const nodes = [
            node('a', { archived: true }),
            node('b', { room: 'study' }),
            node('c'),
        ];
        expect(collectBootstrapLines(nodes, 'user_room').lines).toEqual(['内容-c']);
    });
});

describe('parseSubmissionLine — 消化候选行解析', () => {
    it('带方括号前缀 → 拆出 tag 和正文', () => {
        expect(parseSubmissionLine('[家庭] 父母离异，由外婆和母亲带大'))
            .toEqual({ tag: '家庭', text: '父母离异，由外婆和母亲带大' });
        expect(parseSubmissionLine('【重要他人】小美：大学室友'))
            .toEqual({ tag: '重要他人', text: '小美：大学室友' });
    });

    it('无前缀 → 整行作正文', () => {
        expect(parseSubmissionLine('我允许自己在她面前卸下坚硬的壳'))
            .toEqual({ text: '我允许自己在她面前卸下坚硬的壳' });
    });

    it('前缀超长（>6字）不当 tag，整行作正文', () => {
        const line = '[这是一个非常长的前缀] 正文';
        expect(parseSubmissionLine(line).tag).toBeUndefined();
        expect(parseSubmissionLine(line).text).toBe(line);
    });
});

describe('formatRoomPlatesSection — 注入格式', () => {
    function plate(room: RoomPlate['room'], texts: string[]): RoomPlate {
        return {
            id: `c1:${room}`, charId: 'c1', room,
            entries: texts.map((t, i) => entry(`pe_${room}_${i}`, t, { provenanceStatus: 'user_confirmed' })),
            updatedAt: NOW, version: 1,
        };
    }

    it('全空返回空串（注入层据此跳过整段）', () => {
        expect(formatRoomPlatesSection([], '小明')).toBe('');
        expect(formatRoomPlatesSection([plate('user_room', [])], '小明')).toBe('');
    });

    it('包含注入框架：底色而非话题', () => {
        const out = formatRoomPlatesSection([plate('user_room', ['父母离异'])], '小明');
        expect(out).toContain('底色认知');
        expect(out).toContain('不要主动提起');
        expect(out).toContain('关于小明');
        expect(out).toContain('- 父母离异');
    });

    it('旧门牌精确文本匹配只产生待人工审核候选，不写入来源或提升可信状态', () => {
        const general = {
            id: 'general-source', charId: 'c1', content: '普通长期事实',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const story = {
            id: 'story-source', charId: 'c1', content: '剧情私人事实',
            room: 'user_room', tags: [], importance: 8, mood: 'neutral',
            createdAt: 2, lastAccessedAt: 2, accessCount: 0, embedded: true,
            storyScope: { storyId: 's', generationId: 'g', branchId: 'b' },
            sourceRefs: [{ kind: 'story_theater' }],
        } as unknown as MemoryNode;
        const legacyPlate = {
            id: 'c1:user_room', charId: 'c1', room: 'user_room',
            entries: [
                entry('exact-general', '  普通长期事实  '),
                entry('exact-story', '剧情私人事实'),
                entry('unknown-legacy', '对旧摘要的改写版本'),
                entry('manual-approval', '用户明确确认的通用条目', { provenanceStatus: 'user_confirmed' }),
            ],
            updatedAt: NOW, version: 1,
        } as RoomPlate;

        const result = backfillRoomPlateEntrySources([legacyPlate], [general, story]);
        const entries = new Map(result.plates[0].entries.map(item => [item.id, item]));
        expect(entries.get('exact-general')).not.toHaveProperty('provenanceStatus');
        expect(entries.get('exact-general')?.sourceMemoryIds).toBeUndefined();
        expect(result.candidatesByEntryId.get('exact-general')).toEqual(['general-source']);
        expect(result.candidatesByEntryId.has('exact-story')).toBe(false);
        expect(entries.get('exact-story')?.sourceMemoryIds).toBeUndefined();
        expect(entries.get('unknown-legacy')).not.toHaveProperty('provenanceStatus');
        expect(entries.get('unknown-legacy')?.sourceMemoryIds).toBeUndefined();
        expect(entries.get('manual-approval')).toMatchObject({ provenanceStatus: 'user_confirmed' });
        expect(result.changedPlateIds).toEqual([]);
        expect(result.plates[0]).toBe(legacyPlate);
    });



    it('keeps a legacy guessed source ID visible as a candidate until it is explicitly confirmed', () => {
        const source = {
            id: 'guessed-source', charId: 'c1', content: '历史自动匹配文本',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const legacy = entry('legacy-source-link', '历史自动匹配文本', {
            sourceMemoryIds: [source.id],
            provenanceStatus: 'verified_general',
        });
        expect(findRoomPlateEntrySourceCandidates('c1', legacy, [source])).toEqual([source.id]);
        const confirmed = confirmRoomPlateEntrySourceCandidate('c1', legacy, source.id, [source], NOW);
        expect(confirmed.sourceMemoryIds).toEqual([source.id]);
        expect(confirmed.sourceAssociationBasis).toBe('user_confirmed');
    });

    it('does not let general-use approval silently bless legacy guessed source IDs', () => {
        const legacy = entry('legacy-general', '普通认知文本', {
            sourceMemoryIds: ['guessed-source'],
            provenanceStatus: 'verified_general',
        });
        const confirmed = confirmRoomPlateEntryForGeneralUse(legacy, NOW);
        expect(confirmed.provenanceStatus).toBe('user_confirmed');
        expect(confirmed.sourceAssociationBasis).toBe('user_confirmed');
        expect(confirmed.sourceMemoryIds).toEqual([]);
        expect(confirmed.sourceHistory?.[0]).toMatchObject({
            sourceMemoryIds: ['guessed-source'],
            provenanceStatus: 'verified_general',
            text: legacy.text,
            at: NOW,
        });
    });

    it('only attaches a suggested RoomPlate source after explicit user confirmation', () => {
        const source = {
            id: 'candidate-source', charId: 'c1', content: '同一条稳定事实',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const legacy = entry('candidate-entry', '同一条稳定事实');
        const confirmed = confirmRoomPlateEntrySourceCandidate('c1', legacy, source.id, [source], NOW);
        expect(confirmed.sourceMemoryIds).toEqual([source.id]);
        expect(confirmed.provenanceStatus).toBe('user_confirmed');
        expect(confirmed.sourceHistory?.[0]).toMatchObject({ text: legacy.text, at: NOW });

        const story = {
            ...source, id: 'story-candidate',
            storyScope: { storyId: 'story', generationId: 'generation', branchId: 'main' },
            sourceRefs: [{ kind: 'story_theater' }],
        } as unknown as MemoryNode;
        expect(() => confirmRoomPlateEntrySourceCandidate('c1', legacy, story.id, [story], NOW))
            .toThrow('来源候选已变化');
    });


    it('does not mutate legacy RoomPlate entries during prompt injection', async () => {
        const charId = `room-plate-read-only-${Date.now()}`;
        const legacyNode = {
            id: `${charId}-source`, charId, content: '旧门牌同文节点',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const legacyPlate: RoomPlate = {
            id: `${charId}:user_room`, charId, room: 'user_room',
            entries: [entry('legacy-entry', '旧门牌同文节点')],
            updatedAt: NOW, version: 1,
        };
        await MemoryNodeDB.save(legacyNode);
        await RoomPlateDB.save(legacyPlate);

        const injection = await buildRoomPlatesInjection(charId);
        expect(injection).toBe('');
        const after = await RoomPlateDB.get(charId, 'user_room');
        expect(after?.entries[0]).toEqual(legacyPlate.entries[0]);
        expect(after?.entries[0].sourceMemoryIds).toBeUndefined();
        expect(after?.entries[0].provenanceStatus).toBeUndefined();
    });


    it('confirms a RoomPlate source candidate against live MemoryNodes in one IndexedDB transaction', async () => {
        const charId = `room-plate-confirm-${Date.now()}`;
        const source = {
            id: `${charId}-source`, charId, content: '可核验的门牌事实',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const original = entry('confirm-entry', '可核验的门牌事实');
        const stored: RoomPlate = {
            id: `${charId}:user_room`, charId, room: 'user_room',
            entries: [original], updatedAt: NOW, version: 1,
        };
        await MemoryNodeDB.save(source);
        await RoomPlateDB.save(stored);

        const updated = await mutatePlateWithMemoryNodes(charId, 'user_room', (fresh, nodes) => ({
            ...fresh,
            entries: fresh.entries.map(item => item.id === original.id
                ? confirmRoomPlateEntrySourceCandidate(charId, item, source.id, nodes, NOW)
                : item),
        }));
        expect(updated?.entries[0]).toMatchObject({
            sourceMemoryIds: [source.id],
            provenanceStatus: 'user_confirmed',
            sourceAssociationBasis: 'user_confirmed',
        });
    });

    it('rolls back RoomPlate source confirmation if the candidate is story-private', async () => {
        const charId = `room-plate-reject-${Date.now()}`;
        const source = {
            id: `${charId}-source`, charId, content: '剧情私人事实',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
            storyScope: { storyId: 'story', generationId: 'generation', branchId: 'main' },
            sourceRefs: [{ kind: 'story_theater' }],
        } as unknown as MemoryNode;
        const original = entry('reject-entry', '剧情私人事实');
        const stored: RoomPlate = {
            id: `${charId}:user_room`, charId, room: 'user_room',
            entries: [original], updatedAt: NOW, version: 1,
        };
        await MemoryNodeDB.save(source);
        await RoomPlateDB.save(stored);

        await expect(mutatePlateWithMemoryNodes(charId, 'user_room', (fresh, nodes) => ({
            ...fresh,
            entries: fresh.entries.map(item => item.id === original.id
                ? confirmRoomPlateEntrySourceCandidate(charId, item, source.id, nodes, NOW)
                : item),
        }))).rejects.toThrow('来源候选已变化');
        expect((await RoomPlateDB.get(charId, 'user_room'))?.entries[0]).toEqual(original);
    });


    it('clears the source-association basis when a supporting memory is invalidated', async () => {
        const charId = `room-plate-invalidate-${Date.now()}`;
        const sourceId = `${charId}-source`;
        const linked = entry('linked-entry', '一条被引用的普通事实', {
            sourceMemoryIds: [sourceId],
            provenanceStatus: 'verified_general',
            sourceAssociationBasis: 'llm_cited',
        });
        const stored: RoomPlate = {
            id: `${charId}:user_room`, charId, room: 'user_room',
            entries: [linked], updatedAt: NOW, version: 1,
        };
        await RoomPlateDB.save(stored);
        const invalidated = await invalidateRoomPlateEntriesForMemoryIds(charId, [sourceId], NOW + 1);
        expect(invalidated).toBe(1);
        const after = await RoomPlateDB.get(charId, 'user_room');
        expect(after?.entries[0]).toMatchObject({
            sourceMemoryIds: [],
            provenanceStatus: 'legacy_unknown',
            sourceAssociationBasis: undefined,
        });
        expect(after?.entries[0].sourceHistory?.[0]).toMatchObject({
            sourceMemoryIds: [sourceId],
            provenanceStatus: 'verified_general',
            sourceAssociationBasis: 'llm_cited',
        });
    });

    it('多来源摘要必须验证每个 derivedFromMemoryId，缺失的旧摘要默认隔离', () => {
        const general = {
            id: 'general-parent', charId: 'c1', content: '普通事实',
            room: 'user_room', tags: [], importance: 3, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as unknown as MemoryNode;
        const story = {
            id: 'story-parent-2', charId: 'c1', content: '剧情私人事实',
            room: 'user_room', tags: [], importance: 9, mood: 'neutral',
            createdAt: 2, lastAccessedAt: 2, accessCount: 0, embedded: true,
            storyScope: { storyId: 's', generationId: 'g', branchId: 'b' },
            sourceRefs: [{ kind: 'story_theater' }],
        } as unknown as MemoryNode;
        const safeSummary = {
            ...general, id: 'safe-summary', isBoxSummary: true,
            derivedFromMemoryIds: ['general-parent'],
        } as MemoryNode;
        const mixedSummary = {
            ...general, id: 'mixed-summary', isBoxSummary: true,
            derivedFromMemoryIds: ['general-parent', 'story-parent-2'],
        } as MemoryNode;
        const unknownLegacySummary = {
            ...general, id: 'unknown-summary', isBoxSummary: true,
        } as MemoryNode;
        const nodes = [general, story, safeSummary, mixedSummary, unknownLegacySummary];
        expect(isRoomPlateSourceNodeSafe(safeSummary, nodes)).toBe(true);
        expect(isRoomPlateSourceNodeSafe(mixedSummary, nodes)).toBe(false);
        expect(isRoomPlateSourceNodeSafe(unknownLegacySummary, nodes)).toBe(false);
    });

    it('材料提取也会排除 sourceId 指向剧情节点的旧派生记忆', () => {
        const storyParent = {
            id: 'story-parent', charId: 'c1', content: '剧情私密经历',
            room: 'user_room', tags: [], importance: 9, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
            storyScope: { storyId: 's', generationId: 'g', branchId: 'b' },
            sourceRefs: [{ kind: 'story_theater' }],
        } as unknown as MemoryNode;
        const legacyChild = {
            id: 'legacy-child', charId: 'c1', content: '由剧情经历提炼的旧摘要',
            room: 'user_room', tags: [], importance: 8, mood: 'neutral',
            createdAt: 2, lastAccessedAt: 2, accessCount: 0, embedded: true,
            sourceId: 'story-parent',
        } as unknown as MemoryNode;
        expect(isRoomPlateSourceNodeSafe(legacyChild, [storyParent, legacyChild])).toBe(false);
        expect(pickMaterialNodes([storyParent, legacyChild], 'user_room')).toEqual([]);
    });

    it('quarantines legacy story markers and their derived descendants from RoomPlate material', () => {
        const markedByTag = {
            id: 'legacy-story-tag', charId: 'c1', content: '未补录来源的旧记忆',
            room: 'user_room', tags: ['第二世'], importance: 9, mood: 'neutral',
            createdAt: 1, lastAccessedAt: 1, accessCount: 0, embedded: true,
        } as MemoryNode;
        const markedByStatus = {
            id: 'legacy-story-status', charId: 'c1', content: '旧剧情事件',
            room: 'user_room', tags: [], importance: 9, mood: 'neutral',
            createdAt: 2, lastAccessedAt: 2, accessCount: 0, embedded: true,
            legacyStoryScopeStatus: 'confirmed_story',
        } as MemoryNode;
        const markedByPrefix = {
            id: 'legacy-story-prefix', charId: 'c1', content: '【剧情《大兰朝》】旧事件',
            room: 'user_room', tags: [], importance: 9, mood: 'neutral',
            createdAt: 3, lastAccessedAt: 3, accessCount: 0, embedded: true,
        } as MemoryNode;
        const derived = {
            id: 'legacy-story-derived', charId: 'c1', content: '从旧剧情整理出的摘要',
            room: 'user_room', tags: [], importance: 8, mood: 'neutral',
            createdAt: 4, lastAccessedAt: 4, accessCount: 0, embedded: true,
            derivedFromMemoryIds: [markedByTag.id, markedByStatus.id],
        } as MemoryNode;
        const safeGeneral = {
            id: 'safe-general', charId: 'c1', content: '明确的一般生活事实',
            room: 'user_room', tags: [], importance: 5, mood: 'neutral',
            createdAt: 5, lastAccessedAt: 5, accessCount: 0, embedded: true,
        } as MemoryNode;
        const all = [markedByTag, markedByStatus, markedByPrefix, derived, safeGeneral];
        for (const blocked of [markedByTag, markedByStatus, markedByPrefix, derived]) {
            expect(isRoomPlateSourceNodeSafe(blocked, all)).toBe(false);
        }
        expect(isRoomPlateSourceNodeSafe(safeGeneral, all)).toBe(true);
        expect(pickMaterialNodes(all, 'user_room')).toEqual([safeGeneral]);
    });

    it('allows a fingerprinted general-use override but re-quarantines it after edits', () => {
        const reviewed: MemoryNode = {
            id: 'reviewed-general-story-marker',
            charId: 'c1',
            content: '【剧情《大兰朝》】用户逐条核验后确认这是普通内容',
            room: 'user_room',
            tags: ['第二世'],
            sourceRefs: [],
            legacyStoryScopeStatus: 'confirmed_general',
            importance: 5,
            mood: 'neutral',
            createdAt: 1,
            lastAccessedAt: 1,
            accessCount: 0,
            embedded: true,
        };
        reviewed.legacyStoryScopeReviewFingerprint = buildLegacyStoryScopeReviewFingerprint(reviewed);
        expect(isRoomPlateSourceNodeSafe(reviewed, [reviewed])).toBe(true);
        expect(pickMaterialNodes([reviewed], 'user_room')).toEqual([reviewed]);
        const edited = { ...reviewed, content: '正文已变更，旧审核失效' };
        expect(isRoomPlateSourceNodeSafe(edited, [edited])).toBe(false);
    });

    it('旧条目没有来源或人工确认记录时默认隔离', () => {
        const legacy = plate('user_room', ['可能来自旧剧情分支的私人经历']);
        delete legacy.entries[0].provenanceStatus;
        expect(formatRoomPlatesSection([legacy], '小明')).toBe('');
        expect(isRoomPlateEntrySafeForInjection(legacy.entries[0])).toBe(false);
    });

    it('带来源 ID 的条目必须验证所有来源；人工确认的无来源条目可显式放行', () => {
        const linked = entry('pe_linked', '可验证的普通事实', {
            sourceMemoryIds: ['memory-general'],
            provenanceStatus: 'verified_general',
            sourceAssociationBasis: 'llm_cited',
        });
        const manuallyReviewed = entry('pe-reviewed', '用户明确审阅的通用事实', {
            provenanceStatus: 'user_confirmed',
        });
        expect(isRoomPlateEntrySafeForInjection(linked)).toBe(false);
        expect(isRoomPlateEntrySafeForInjection(linked, new Set(['memory-general']))).toBe(true);
        expect(isRoomPlateEntrySafeForInjection({
            ...linked, sourceAssociationBasis: undefined,
        }, new Set(['memory-general']))).toBe(false);
        expect(isRoomPlateEntrySafeForInjection({
            ...linked, provenanceStatus: 'user_confirmed', sourceAssociationBasis: undefined,
        }, new Set(['memory-general']))).toBe(false);
        expect(isRoomPlateEntrySafeForInjection({
            ...linked, provenanceStatus: 'user_confirmed', sourceAssociationBasis: 'llm_cited',
        }, new Set(['memory-general']))).toBe(true);
        expect(isRoomPlateEntrySafeForInjection(manuallyReviewed)).toBe(true);
        expect(isRoomPlateEntrySafeForInjection({
            ...linked, provenanceStatus: 'legacy_unknown',
        }, new Set(['memory-general']))).toBe(false);
    });

    it('来源验证递归检查 sourceId，拒绝剧情节点、派生剧情节点、缺失来源和循环', () => {
        const node = (id: string, extra: Partial<MemoryNode> = {}) => ({
            id, charId: 'c1', content: id, room: 'user_room', tags: [], importance: 1,
            mood: 'neutral', createdAt: 1, lastAccessedAt: 1, accessCount: 0,
            embedded: true, ...extra,
        } as unknown as MemoryNode);
        const nodes = [
            node('memory-general'),
            node('story-private', {
                storyScope: { storyId: 's', generationId: 'g', branchId: 'b' },
                sourceRefs: [{ kind: 'story_theater' } as any],
            }),
            node('derived-from-story', { sourceId: 'story-private' }),
            node('missing-parent', { sourceId: 'deleted-source' }),
            node('cycle-a', { sourceId: 'cycle-b' }),
            node('cycle-b', { sourceId: 'cycle-a' }),
            node('wrong-character', { charId: 'c2' }),
        ];
        const plate: RoomPlate = {
            id: 'c1:user_room', charId: 'c1', room: 'user_room',
            entries: [entry('e1', 'fact', {
                sourceMemoryIds: nodes.map(n => n.id),
                provenanceStatus: 'verified_general',
                sourceAssociationBasis: 'llm_cited',
            })],
            updatedAt: NOW, version: 1,
        };
        expect(collectVerifiedRoomPlateSourceMemoryIds('c1', nodes, [plate])).toEqual(new Set(['memory-general']));
        const quarantined = {
            ...plate,
            entries: [entry('legacy-linked', '旧条目', {
                sourceMemoryIds: ['memory-general'],
                provenanceStatus: 'legacy_unknown',
            })],
        };
        expect(collectVerifiedRoomPlateSourceMemoryIds('c1', nodes, [quarantined])).toEqual(new Set());
        const legacyAutoBackfilled = {
            ...plate,
            entries: [entry('old-auto-backfill', '旧自动回填', {
                sourceMemoryIds: ['memory-general'],
                provenanceStatus: 'verified_general',
                // no sourceAssociationBasis: old text matching was never proof
            })],
        };
        expect(collectVerifiedRoomPlateSourceMemoryIds('c1', nodes, [legacyAutoBackfilled])).toEqual(new Set());
        const legacyUserConfirmed = {
            ...plate,
            entries: [entry('old-user-confirmed', '旧人工确认条目', {
                sourceMemoryIds: ['memory-general'], provenanceStatus: 'user_confirmed',
            })],
        };
        expect(collectVerifiedRoomPlateSourceMemoryIds('c1', nodes, [legacyUserConfirmed])).toEqual(new Set());
    });

    it('卧室段标注"没有名字也不需要名字"，空门牌跳过', () => {
        const out = formatRoomPlatesSection([
            plate('bedroom', ['TA会在深夜来找我说话']),
            plate('study', []),
        ], '小明');
        expect(out).toContain('我们之间');
        expect(out).toContain('只有质地');
        expect(out).not.toContain('我的领域');
    });
});
