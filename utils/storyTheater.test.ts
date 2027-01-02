import { ContextBuilder } from './context';
import { describe, expect, it } from 'vitest';
import { buildStoryChatSyncMetadata, createStoryChatSyncDeliveryId, isStoryChatSyncSupported } from './storyTheaterSync';
import type { CharacterProfile, Message, StoryTheaterPreset, UserProfile } from '../types';
import { STORY_PRESET_SIMPLE_CHOICES } from '../components/date/story/StoryPresetMaker';
import {
    appendStoryAffinityInput,
    appendStoryAffinityInputs,
    appendStoryUserTurn,
    applyStoryPresetChoice,
    BUILTIN_NIGHT_SCREENING_PRESET,
    buildStoryMiniTheaterReminder,
    buildStoryHistory,
    buildStoryUserTurnContent,
    buildStoryActorMemoryEnvelope,
    buildStoryCharacterTagsContext,
    buildBareTheaterActorContext,
    buildStoryArchiveMemoryEnvelope,
    buildTheaterPersona,
    buildStoryAffinityAwarenessReminder,
    buildStoryBackstageAftermathReminder,
    buildStoryIdentityGuard,
    buildStoryPrefillInstruction,
    buildStoryMultiAffinityGuide,
    buildStoryWorldbookScanMessages,
    compileStoryPreset,
    prepareStoryGenerationSettings,
    reconcileStoryAffinityScores,
    createBlankStoryPreset,
    createStoryTheaterDraft,
    createStoryTheaterMirrorMessage,
    hasStoryTheaterParticipant,
    dedupeTheaterWorldbooks,
    extractStoryTheaterPublicDraft,
    describeEmptyStoryCompletion,
    describeStoryApiError,
    getStoryPresetPromptGroups,
    getActiveStoryMiniTheaterPrompt,
    getPendingStoryRetryInput,
    isProtectedStoryPrompt,
    isStoryUserLastCompatibilityError,
    storyTimelineTimestampForCharacter,
    parseStoryDisplayBlocks,
    parseStoryMiniTheater,
    parseStoryTheaterPreset,
    normalizeStoryTheater,
    REAL_COMPANION_MEMORY_GUARD,
    RELATIONSHIP_TEXTURE_GUIDE,
    resolveStoryPresetDocument,
    resolveStoryTheaterMask,
    selectStoryArchiveBatch,
    resolveStoryTheaterKnowledgeStamp,
    selectStoryTheaterMessagesVisibleToCharacter,
    selectStoryTheaterWorldbooksForPrompt,
    selectSharedStoryTheaterWorldbooks,
    shouldIncludeStoryTheaterMaskMemory,
    shouldIncludeStoryTheaterArchiveSummaries,
    selectStoryTheaterPublicMessages,
    selectStoryTheaterPromptHistory,
    selectStoryTheaterPublicMessages,
    projectStoryTheaterUserInstruction,
    shouldMirrorStoryTheaterMessage,
    buildStoryTheaterUserInstructionEnvelope,
    storyTheaterMemoryRecipientIds,
    filterStoryTheaterMirrorsFromUnscopedRecentContext,
    buildStoryTheaterCharacterMemoryProjection,
    formatActorRecentMessages,
    formatStoryTheaterExport,
    makeStoryPresetFileName,
    makeStoryTheaterFileName,
} from './storyTheater';

describe('Story Theater archive summary visibility', () => {
    it('keeps unprojected archive summaries out of every character prompt', () => {
        expect(shouldIncludeStoryTheaterArchiveSummaries(2, 'user')).toBe(false);
        expect(shouldIncludeStoryTheaterArchiveSummaries(1, 'character')).toBe(false);
        expect(shouldIncludeStoryTheaterArchiveSummaries(0, 'character')).toBe(false);
        expect(shouldIncludeStoryTheaterArchiveSummaries(0, 'user')).toBe(true);
    });
});

describe('Story Theater prompt-level history isolation', () => {
    const entry = {
        id: 'branch-a',
        characterIds: ['actor-a', 'actor-b'],
        branch: { world: { participants: [] } },
    } as unknown as import('../types').StoryTheaterEntry;
    const publicFloor = {
        id: 1, role: 'assistant', content: 'inherited public', timestamp: 1,
        metadata: {
            theaterInheritedFloor: true,
            theaterKnowledgeAudience: 'public_story',
            theaterKnowledgeAcquisition: 'seen',
        },
    } as Message;
    const currentPublic = {
        id: 2, role: 'assistant', content: 'current public', timestamp: 2,
        metadata: { theaterKnowledgeAudience: 'public_story', theaterKnowledgeAcquisition: 'seen' },
    } as Message;
    const recipientA = {
        id: 3, role: 'assistant', content: 'A private', timestamp: 3,
        metadata: {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'heard',
            theaterKnowledgeRecipientCharacterIds: ['actor-a'],
        },
    } as Message;
    const userInstruction = { id: 4, role: 'user', content: '用户侧推进指令', timestamp: 4 } as Message;
    const legacy = { id: 5, role: 'assistant', content: 'legacy unmarked', timestamp: 5 } as Message;
    const rows = [publicFloor, currentPublic, recipientA, userInstruction, legacy];

    it('removes inherited floors from sealed/custom actors but retains their explicitly authorized current facts', () => {
        const sealed = selectStoryTheaterPromptHistory(entry, rows, {
            recipientCharacterId: 'actor-a',
            recipientMemoryMode: 'sealed',
        });
        expect(sealed.map(row => row.id)).toEqual([2, 3, 4]);
        const custom = selectStoryTheaterPromptHistory(entry, rows, {
            recipientCharacterId: 'actor-b',
            recipientMemoryMode: 'custom',
        });
        expect(custom.map(row => row.id)).toEqual([2, 4]);
    });

    it('keeps inherited floors out of a director prompt when any participant is restricted', () => {
        const director = selectStoryTheaterPromptHistory(entry, rows, {
            publicHistoryOnly: true,
            hasRestrictedParticipant: true,
        });
        expect(director.map(row => row.id)).toEqual([2, 4]);
    });

    it('filters saved user instructions by the actor recipient and the director audience', () => {
        const selectedForA = {
            id: 6, role: 'user', content: '只给 A 的幕后指令', timestamp: 6,
            metadata: {
                theaterInstructionAudience: 'selected_participants',
                theaterInstructionRecipientCharacterIds: ['actor-a'],
                theaterInstructionPolicyVersion: 1,
            },
        } as Message;
        const directorOnly = {
            id: 7, role: 'user', content: '只给导演的幕后指令', timestamp: 7,
            metadata: { theaterInstructionAudience: 'director_only', theaterInstructionPolicyVersion: 1 },
        } as Message;
        const allParticipants = {
            id: 8, role: 'user', content: '所有人可见的幕后指令', timestamp: 8,
            metadata: { theaterInstructionAudience: 'all_participants', theaterInstructionPolicyVersion: 1 },
        } as Message;
        const history = [...rows, selectedForA, directorOnly, allParticipants];
        const actorA = selectStoryTheaterPromptHistory(entry, history, { recipientCharacterId: 'actor-a' });
        const actorB = selectStoryTheaterPromptHistory(entry, history, { recipientCharacterId: 'actor-b' });
        const director = selectStoryTheaterPromptHistory(entry, history, { publicHistoryOnly: true });

        expect(actorA.map(row => row.id)).toContain(6);
        expect(actorA.map(row => row.id)).not.toContain(7);
        expect(actorB.map(row => row.id)).not.toContain(6);
        expect(actorB.map(row => row.id)).not.toContain(7);
        expect(director.map(row => row.id)).not.toContain(6);
        expect(director.map(row => row.id)).toContain(7);
        expect(director.map(row => row.id)).toContain(8);
        expect(actorA.map(row => row.id)).toContain(4);
        expect(director.map(row => row.id)).toContain(4);
    });

    it('never mirrors user-authored instructions into character memory', () => {
        expect(shouldMirrorStoryTheaterMessage('user', { ...entry, writesToCharacterMemory: true })).toBe(false);
        expect(shouldMirrorStoryTheaterMessage('assistant', { ...entry, writesToCharacterMemory: true })).toBe(true);
        expect(shouldMirrorStoryTheaterMessage('assistant', { ...entry, writesToCharacterMemory: false })).toBe(false);
    });

    it('projects the live user instruction only to its selected actor or director target', () => {
        const selectedMetadata = {
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a'],
        };
        expect(projectStoryTheaterUserInstruction(entry, 'secret directive', selectedMetadata, {
            kind: 'actor', characterId: 'actor-a',
        })).toBe('secret directive');
        expect(projectStoryTheaterUserInstruction(entry, 'secret directive', selectedMetadata, {
            kind: 'actor', characterId: 'actor-b',
        })).toBeUndefined();
        expect(projectStoryTheaterUserInstruction(entry, 'secret directive', selectedMetadata, {
            kind: 'director',
        })).toBeUndefined();
        expect(projectStoryTheaterUserInstruction(entry, 'director note', {
            theaterInstructionAudience: 'director_only',
        }, { kind: 'director' })).toBe('director note');
        expect(projectStoryTheaterUserInstruction(entry, 'director note', {
            theaterInstructionAudience: 'director_only',
        }, { kind: 'actor', characterId: 'actor-a' })).toBeUndefined();
    });

    it('excludes director-only and selected-participant instructions from shared scene recall', () => {
        const history = [
            { id: 20, role: 'user', content: 'public directive', timestamp: 20, metadata: { theaterInstructionAudience: 'all_participants' } },
            { id: 21, role: 'user', content: 'director directive', timestamp: 21, metadata: { theaterInstructionAudience: 'director_only' } },
            { id: 22, role: 'user', content: 'actor directive', timestamp: 22, metadata: {
                theaterInstructionAudience: 'selected_participants',
                theaterInstructionRecipientCharacterIds: ['actor-a'],
            } },
        ] as Message[];
        expect(selectStoryTheaterPublicMessages(entry, history).map(row => row.id)).toEqual([20]);
        const director = selectStoryTheaterPromptHistory(entry, history, { publicHistoryOnly: true });
        expect(director.map(row => row.id)).toEqual([20, 21]);
    });

    it('allows public inherited floors for a fully retaining cast, never private or legacy assistant rows', () => {
        const director = selectStoryTheaterPromptHistory(entry, rows, {
            publicHistoryOnly: true,
            hasRestrictedParticipant: false,
        });
        expect(director.map(row => row.id)).toEqual([1, 2, 4]);
    });
});

describe('Story Theater live user instruction boundary', () => {
    it('labels the live turn as meta-level direction, not character knowledge evidence', () => {
        const wrapped = buildStoryTheaterUserInstructionEnvelope('让甲知道乙已经离开。');
        expect(wrapped).toContain('【用户侧推进指令｜元叙事层】');
        expect(wrapped).toContain('让甲知道乙已经离开。');
        expect(wrapped).toContain('不自动使任何角色知情');
        expect(wrapped).toContain('只对被明确指定的角色建立该设定');
        expect(wrapped).toContain('\n\n');
        expect(wrapped).not.toContain('\\n\\n');
    });
});

describe('Story Theater 知情标记历史序列化', () => {
    it('adds message-level knowledge labels before serializing and preserves image payloads', () => {
        const rows = [
            { id: 1, role: 'assistant', content: '公开剧情', timestamp: 1, type: 'text' },
            { id: 2, role: 'user', content: 'https://example.com/scene.png', timestamp: 2, type: 'image' },
        ] as Message[];
        const history = buildStoryHistory(rows, false, message => message.role === 'assistant' ? '[获取方式：亲眼看见]\n' : '[用户侧指令]\n');
        expect(history[0].content).toBe('[获取方式：亲眼看见]\n公开剧情');
        expect(history[1].content).toEqual([
            { type: 'text', text: '[用户侧指令]\n[用户在剧情中发送了一张图片]' },
            { type: 'image_url', image_url: { url: 'https://example.com/scene.png' } },
        ]);
    });
});

describe('Story Theater 多演员公开草稿过滤', () => {
    it('passes only observable scene and story blocks to the shared director', () => {
        const content = [
            '<scene_header>地点：大厅</scene_header>',
            '<story_text>她走到门边，开口问：“你找我？”</story_text>',
            '<backstage>她想起了只有自己知道的旧事。</backstage>',
            '<mind_weather>她其实很害怕。</mind_weather>',
            '<mini_theater><mt_ai>私人心声</mt_ai></mini_theater>',
            '<reply_choices>选项 A</reply_choices>',
        ].join('\n');
        const draft = extractStoryTheaterPublicDraft(content);
        expect(draft).toContain('地点：大厅');
        expect(draft).toContain('她走到门边');
        expect(draft).not.toContain('只有自己知道');
        expect(draft).not.toContain('其实很害怕');
        expect(draft).not.toContain('私人心声');
        expect(draft).not.toContain('选项 A');
    });

    it('decodes before classifying so encoded private tags never enter public drafts', () => {
        const draft = extractStoryTheaterPublicDraft(
            '&lt;story_text&gt;公开动作。&lt;secret&gt;PRIVATE&lt;/secret&gt;继续公开动作。&lt;/story_text&gt;',
        );
        expect(draft).toContain('公开动作');
        expect(draft).toContain('继续公开动作');
        expect(draft).not.toContain('PRIVATE');
    });

    it('removes private tags nested inside story_text and truncates unclosed private blocks', () => {
        const nested = extractStoryTheaterPublicDraft('<story_text>公开动作。<secret>私密事实。</secret>继续公开动作。</story_text>');
        expect(nested).toContain('公开动作');
        expect(nested).not.toContain('私密事实');
        const unclosed = extractStoryTheaterPublicDraft('<story_text>公开动作。</story_text><backstage>未闭合的秘密内容');
        expect(unclosed).toContain('公开动作');
        expect(unclosed).not.toContain('未闭合的秘密内容');
    });

    it('removes nested same-name private blocks without exposing their trailing text', () => {
        const draft = extractStoryTheaterPublicDraft('<story_text>开场。<secret>外层秘密<secret>内层秘密</secret>外层后半段</secret>公开结尾。</story_text>');
        expect(draft).toContain('开场');
        expect(draft).toContain('公开结尾');
        expect(draft).not.toContain('外层秘密');
        expect(draft).not.toContain('内层秘密');
        expect(draft).not.toContain('外层后半段');
    });

    it('returns no director draft when the actor produced only private backstage content', () => {
        expect(extractStoryTheaterPublicDraft('<backstage>未说出口的秘密。</backstage><mind_weather>心情。</mind_weather>')).toBe('');
    });
});

describe('Story Theater mask persona projection', () => {
    it('does not expose an existing character mask system prompt or worldview to other actors', () => {
        const mask = resolveStoryTheaterMask(
            { type: 'character', id: 'mask-char' },
            { name: '用户' } as UserProfile,
            [{ id: 'mask-char', name: '苏予', description: '公开身份描述', systemPrompt: 'PRIVATE_SYSTEM_PROMPT', worldview: 'PRIVATE_WORLDVIEW' } as CharacterProfile],
            [],
        );
        const persona = buildTheaterPersona(mask);
        expect(persona).toContain('苏予');
        expect(persona).toContain('公开身份描述');
        expect(persona).not.toContain('PRIVATE_SYSTEM_PROMPT');
        expect(persona).not.toContain('PRIVATE_WORLDVIEW');
    });

    it('keeps guidance explicitly authored for a custom user mask', () => {
        const mask = resolveStoryTheaterMask(
            { type: 'custom', id: 'custom-mask' },
            { name: '用户' } as UserProfile,
            [],
            [{ id: 'custom-mask', name: '旅人', description: '旅人身份', coreInstruction: 'CUSTOM_GUIDANCE', worldview: 'CUSTOM_WORLDVIEW', createdAt: 1, updatedAt: 1 }],
        );
        const persona = buildTheaterPersona(mask);
        expect(persona).toContain('CUSTOM_GUIDANCE');
        expect(persona).toContain('CUSTOM_WORLDVIEW');
    });
});

describe('Story Theater mask memory isolation', () => {
    it('allows user-side memory only in narrator-only sessions', () => {
        expect(shouldIncludeStoryTheaterMaskMemory(0, true)).toBe(true);
        expect(shouldIncludeStoryTheaterMaskMemory(1, true)).toBe(false);
        expect(shouldIncludeStoryTheaterMaskMemory(2, true)).toBe(false);
        expect(shouldIncludeStoryTheaterMaskMemory(0, false)).toBe(false);
    });
});

describe('Story Theater 多演员 Worldbook 隔离', () => {
    it('does not treat same-ID worldbooks with different content as shared', () => {
        const actorA = { id: 'actor-a', mountedWorldbooks: [
            { id: 'same-id', title: 'Shared title', content: 'A version.' },
            { id: 'exact', title: 'Exact', content: 'Identical content.' },
        ] } as CharacterProfile;
        const actorB = { id: 'actor-b', mountedWorldbooks: [
            { id: 'same-id', title: 'Shared title', content: 'B version.' },
            { id: 'exact', title: 'Exact', content: 'Identical content.' },
        ] } as CharacterProfile;
        expect(selectSharedStoryTheaterWorldbooks([actorA, actorB], ['same-id', 'exact']).map(book => book.id)).toEqual(['exact']);
    });

    it('gives each speaker their own private books while shared-stage orchestration gets only common books', () => {
        const actorA = {
            id: 'actor-a',
            mountedWorldbooks: [
                { id: 'shared', title: 'Shared', content: 'Public world rule.' },
                { id: 'private-a', title: 'A private', content: 'Only A knows this.' },
            ],
        } as CharacterProfile;
        const actorB = {
            id: 'actor-b',
            mountedWorldbooks: [
                { id: 'shared', title: 'Shared', content: 'Public world rule.' },
                { id: 'private-b', title: 'B private', content: 'Only B knows this.' },
            ],
        } as CharacterProfile;
        const sharedBooks = [{ id: 'shared', title: 'Shared', content: 'Public world rule.' }];
        const selectedWorldbookIds = ['shared', 'private-a', 'private-b'];
        const forA = selectStoryTheaterWorldbooksForPrompt([actorA, actorB], sharedBooks, 'actor-a', selectedWorldbookIds);
        const forB = selectStoryTheaterWorldbooksForPrompt([actorA, actorB], sharedBooks, 'actor-b', selectedWorldbookIds);
        const forDirector = selectStoryTheaterWorldbooksForPrompt([actorA, actorB], sharedBooks);

        expect(forA.map(book => book.id).sort()).toEqual(['private-a', 'shared']);
        expect(forB.map(book => book.id).sort()).toEqual(['private-b', 'shared']);
        expect(forDirector.map(book => book.id)).toEqual(['shared']);
        expect(forA.some(book => book.id === 'private-b')).toBe(false);
        expect(forB.some(book => book.id === 'private-a')).toBe(false);
    });
});

describe('聊天与剧情模式双向同步契约', () => {
    it('只允许文字和用户图片同步，并阻止同步副本再次来回复制', () => {
        expect(isStoryChatSyncSupported({ role: 'user', type: 'text' })).toBe(true);
        expect(isStoryChatSyncSupported({ role: 'assistant', type: 'text' })).toBe(true);
        expect(isStoryChatSyncSupported({ role: 'user', type: 'image' })).toBe(true);
        expect(isStoryChatSyncSupported({ role: 'assistant', type: 'image' })).toBe(false);
        expect(isStoryChatSyncSupported({ role: 'user', type: 'voice' })).toBe(false);
        expect(isStoryChatSyncSupported({ role: 'system', type: 'text' })).toBe(false);
        expect(isStoryChatSyncSupported({ role: 'user', type: 'text', metadata: { storyChatSync: { version: 1 } } })).toBe(false);
    });

    it('为同一来源、目标生成稳定 deliveryId，并保存可追溯的同步来源', () => {
        const input = {
            direction: 'chat_to_story' as const,
            sourceThreadId: 'char-1',
            sourceMessageId: 42,
            targetThreadId: 'story-theater:main',
            theaterId: 'main',
            sourceTimestamp: 123456,
        };
        const metadata = buildStoryChatSyncMetadata(input);
        expect(metadata.deliveryId).toBe(createStoryChatSyncDeliveryId('chat_to_story', 'char-1', 42, 'story-theater:main'));
        expect(metadata.storyChatSync).toEqual({
            version: 1,
            direction: 'chat_to_story',
            sourceThreadId: 'char-1',
            sourceMessageId: 42,
            targetThreadId: 'story-theater:main',
            theaterId: 'main',
            sourceTimestamp: 123456,
        });
        expect(buildStoryChatSyncMetadata({ ...input, direction: 'story_to_chat', targetThreadId: 'char-2' }).deliveryId)
            .not.toBe(metadata.deliveryId);
    });
});

describe('Story Theater 人物知情镜像边界', () => {
    const entry = {
        characterIds: ['actor-a', 'actor-b'],
        mask: { type: 'character', id: 'mask-char' },
    } as any;

    it('名单或开关本身不构成目击证据；缺少消息级 audience/acquisition 时不创建镜像', () => {
        expect(resolveStoryTheaterKnowledgeStamp(entry, undefined)).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, {})).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, { theaterKnowledgeAudience: 'public_story' })).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'public_story',
            theaterKnowledgeAcquisition: 'heard',
        })?.recipientCharacterIds).toEqual(['actor-a', 'actor-b', 'mask-char']);
    });

    it('角色历史和导演历史只读取明确授权的消息级知情范围', () => {
        const rows = [
            { id: 1, role: 'user', content: '用户侧推进', timestamp: 1 },
            { id: 2, role: 'assistant', content: '公开事件', timestamp: 2, metadata: { theaterKnowledgeAudience: 'public_story', theaterKnowledgeAcquisition: 'seen' } },
            { id: 3, role: 'assistant', content: '只告知 A', timestamp: 3, metadata: { theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'reported', theaterKnowledgeTellerCharacterId: 'actor-b', theaterKnowledgeRecipientCharacterIds: ['actor-a'] } },
            { id: 4, role: 'assistant', content: '只告知 B', timestamp: 4, metadata: { theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'heard', theaterKnowledgeRecipientCharacterIds: ['actor-b'] } },
            { id: 5, role: 'assistant', content: '受众未知', timestamp: 5, metadata: { theaterKnowledgeAudience: 'unknown' } },
            { id: 6, role: 'assistant', content: '仅被提及', timestamp: 6, metadata: { theaterKnowledgeAudience: 'recipients', theaterKnowledgeAcquisition: 'mentioned', theaterKnowledgeRecipientCharacterIds: ['actor-a'] } },
        ] as Message[];
        expect(selectStoryTheaterMessagesVisibleToCharacter(entry, rows, 'actor-a').map(row => row.id)).toEqual([1, 2, 3]);
        expect(selectStoryTheaterMessagesVisibleToCharacter(entry, rows, 'actor-b').map(row => row.id)).toEqual([1, 2, 4]);
        expect(selectStoryTheaterPublicMessages(entry, rows).map(row => row.id)).toEqual([1, 2]);
    });

    it('只有全部收件人都在允许名单内时才创建角色知情记录', () => {
        const stamp = resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'reported',
            theaterKnowledgeTellerCharacterId: 'actor-a',
            theaterKnowledgeRecipientCharacterIds: ['actor-b', 'actor-b'],
        });
        expect(stamp).toEqual({
            audience: 'recipients',
            acquisition: 'reported',
            recipientCharacterIds: ['actor-b'],
            tellerCharacterId: 'actor-a',
        });
    });

    it('收件人列表混入名单外角色、空值或非字符串时整条授权失败关闭', () => {
        for (const recipients of [
            ['actor-b', 'not-in-cast'],
            ['actor-b', ''],
            ['actor-b', null],
            [],
            undefined,
        ]) {
            expect(resolveStoryTheaterKnowledgeStamp(entry, {
                theaterKnowledgeAudience: 'recipients',
                theaterKnowledgeAcquisition: 'heard',
                theaterKnowledgeRecipientCharacterIds: recipients,
            })).toBeUndefined();
        }
    });

    it('把经过明确范围判定的知情元数据写入各自角色的镜像，而不自行扩大受众', () => {
        const mirror = createStoryTheaterMirrorMessage(
            {
                id: 'theater-1',
                title: '雨夜',
                createdAt: 1,
                characterMemoryDates: {},
                memoryIdentity: { storyId: 'story-1', generationId: 'life-1', storyLabel: '雨夜', generationLabel: '第一世' },
            } as any,
            'actor-b',
            {
                id: 10,
                role: 'assistant',
                type: 'text',
                content: '谢寻告诉苏予一件事。',
                timestamp: 100,
                metadata: {
                    theaterOriginBranchId: 'theater-1',
                    theaterOriginMessageId: 10,
                    theaterOriginFloor: 7,
                    theaterOriginConfidence: 'stable',
                    theaterRevision: 2,
                    theaterKnowledgeAudience: 'recipients',
                    theaterKnowledgeAcquisition: 'reported',
                    theaterKnowledgeRecipientCharacterIds: ['actor-b'],
                    theaterKnowledgeTellerCharacterId: 'actor-a',
                    theaterKnowledgeHolderPersonId: 'person-b',
                    theaterKnowledgeRecipientPersonIds: ['person-b'],
                    theaterKnowledgeTellerPersonId: 'person-a',
                },
            },
        );
        expect(mirror.metadata).toMatchObject({
            source: 'story_theater_memory',
            theaterOriginBranchId: 'theater-1',
            theaterOriginMessageId: 10,
            theaterOriginFloor: 7,
            theaterOriginConfidence: 'stable',
            theaterRevision: 2,
            theaterKnowledgeHolderCharacterId: 'actor-b',
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'reported',
            theaterKnowledgeRecipientCharacterIds: ['actor-b'],
            theaterKnowledgeTellerCharacterId: 'actor-a',
            theaterKnowledgeHolderPersonId: 'person-b',
            theaterKnowledgeRecipientPersonIds: ['person-b'],
            theaterKnowledgeTellerPersonId: 'person-a',
        });
    });

    it('报告型知识必须指定告知者；未知受众和名单外角色全部拒绝', () => {
        expect(resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'reported',
            theaterKnowledgeRecipientCharacterIds: ['actor-b'],
        })).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'narrator_only',
            theaterKnowledgeAcquisition: 'seen',
        })).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'heard',
            theaterKnowledgeRecipientCharacterIds: ['not-in-cast'],
        })).toBeUndefined();
        expect(resolveStoryTheaterKnowledgeStamp(entry, {
            theaterKnowledgeAudience: 'recipients',
            theaterKnowledgeAcquisition: 'reported',
            theaterKnowledgeRecipientCharacterIds: ['actor-b'],
            theaterKnowledgeTellerCharacterId: 'not-in-cast',
        })).toBeUndefined();
    });
});

describe('剧情图片消息', () => {
    const image = { id: 2, charId: 'story-theater:rain', role: 'user', type: 'image', content: 'blobref:b_story_image', timestamp: 2 } as Message;

    it('把历史图片楼层转换成 OpenAI 多模态消息，而不是把 BlobRef 当普通文本', () => {
        const [message] = buildStoryHistory([image]);
        expect(message.role).toBe('user');
        expect(message.content).toEqual([
            { type: 'text', text: '[用户在剧情中发送了一张图片]' },
            { type: 'image_url', image_url: { url: 'blobref:b_story_image' } },
        ]);
        expect(getPendingStoryRetryInput([image])).toContain('图片');
    });

    it('将当前文字与多张图片合成单个多模态用户回合', () => {
        expect(buildStoryUserTurnContent('继续这段剧情', ['blobref:b_one', 'blobref:b_two'])).toEqual([
            { type: 'text', text: '继续这段剧情' },
            { type: 'image_url', image_url: { url: 'blobref:b_one' } },
            { type: 'image_url', image_url: { url: 'blobref:b_two' } },
        ]);
    });

    it('中断重试时保留同一用户回合里的文字与图片楼层', () => {
        const text = { ...image, id: 1, type: 'text', content: '看看这张图里的细节。' } as Message;
        expect(getPendingStoryRetryInput([text, image])).toBe('看看这张图里的细节。');
    });
});

describe('剧情记忆召回范围默认值', () => {
    it('默认采用分支隔离；只有显式选择时才共享整个故事', () => {
        const draft = createStoryTheaterDraft();
        expect(normalizeStoryTheater(draft).memoryRecallMode).toBe('branch');
        expect(normalizeStoryTheater({ ...draft, memoryRecallMode: 'shared_story' }).memoryRecallMode).toBe('shared_story');
        expect(normalizeStoryTheater({ ...draft, memoryRecallMode: 'unknown' as any }).memoryRecallMode).toBe('branch');
    });
});

describe('剧情接口报错诊断', () => {
    it('保留上游 400 的具体原因', () => {
        expect(describeStoryApiError(400, { error: { message: 'context_length_exceeded: maximum 32768' } }))
            .toBe('API Error 400：context_length_exceeded: maximum 32768');
        expect(describeStoryApiError(400, { error: '最后一条消息必须是 user' }))
            .toBe('API Error 400：最后一条消息必须是 user');
    });

    it('只在上游明确拒绝末条角色时建议 400 兼容模式', () => {
        expect(isStoryUserLastCompatibilityError('API Error 400: final message role must be user')).toBe(true);
        expect(isStoryUserLastCompatibilityError('API Error 400：最后一条消息必须是 user')).toBe(true);
        expect(isStoryUserLastCompatibilityError('API Error 400: context_length_exceeded')).toBe(false);
    });

    it('空正文会暴露 finish_reason，而不是统一叫用户盲目重试', () => {
        expect(describeEmptyStoryCompletion({ choices: [{ finish_reason: 'length', message: { content: '' } }] }))
            .toContain('已用完输出额度');
        expect(describeEmptyStoryCompletion({ choices: [{ finish_reason: 'content_filter', message: { content: '' } }] }))
            .toContain('内容过滤');
        expect(describeEmptyStoryCompletion({ choices: [{ finish_reason: 'stop', message: { content: '' } }] }))
            .toContain('finish_reason=stop');
    });
});

describe('剧情原文导出', () => {
    it('按原始楼层顺序导出真实陪伴的完整推进与正文', () => {
        const output = formatStoryTheaterExport(
            { title: '雨夜', premise: '从车站开始', writesToCharacterMemory: true },
            '条条',
            ['林星', 'Noir'],
            [
                { id: 2, charId: 'story', role: 'assistant', type: 'text', content: '<story_text>他撑开伞。</story_text>', timestamp: 2 },
                { id: 1, charId: 'story', role: 'user', type: 'text', content: '走出车站。', timestamp: 1 },
            ] as Message[],
            new Date(2026, 7, 13, 20, 0, 0).getTime(),
        );

        expect(output).toContain('模式：真实时间陪伴');
        expect(output).toContain('角色：林星、Noir');
        expect(output.indexOf('走出车站。')).toBeLessThan(output.indexOf('<story_text>他撑开伞。</story_text>'));
        expect(makeStoryTheaterFileName('雨/夜', new Date(2026, 7, 13).getTime())).toBe('雨_夜_剧情记录_2026-08-13.txt');
        expect(makeStoryPresetFileName('雨/夜：预设')).toBe('雨_夜：预设.json');
    });
});

describe('Story Theater 角色卡标签识别', () => {
    it('按角色姓名单独注入角色卡 tags，并明确标签不等于剧情事实', () => {
        const actorA = {
            id: 'actor-a',
            name: '苏予',
            tags: ['探花', '书生', ' 现代生活 ', '探花', '', '   '],
            systemPrompt: '角色设定',
        } as CharacterProfile;
        const actorB = {
            id: 'actor-b',
            name: '谢寻',
            tags: ['丞相', '克制'],
        } as CharacterProfile;
        const a = buildStoryCharacterTagsContext(actorA);
        const b = buildStoryCharacterTagsContext(actorB);
        expect(a).toContain('苏予 的角色卡标签');
        expect(a).toContain('- 探花');
        expect(a).toContain('- 书生');
        expect(a).toContain('- 现代生活');
        expect(a.match(/- 探花/g)).toHaveLength(1);
        expect(a).toContain('标签不是本轮剧情事实');
        expect(a).not.toContain('谢寻');
        expect(b).toContain('谢寻 的角色卡标签');
        expect(b).not.toContain('探花');
    });

    it('没有角色标签时不添加空白提示', () => {
        expect(buildStoryCharacterTagsContext({ id: 'actor-empty', name: '无标签' } as CharacterProfile)).toBe('');
    });

    it('不启用角色记忆的剧情上下文也会携带标签', () => {
        const prompt = buildBareTheaterActorContext({
            id: 'actor-a',
            name: '苏予',
            systemPrompt: '角色资料',
            tags: ['探花', '书生'],
        } as CharacterProfile);
        expect(prompt).toContain('苏予 的角色卡标签');
        expect(prompt).toContain('- 探花');
        expect(prompt).toContain('- 书生');
    });
});

describe('Story Theater 真实陪伴记忆的来源隔离', () => {
    it('从普通最近原文历史中剔除所有 Story 镜像，不论其世代或原分支', () => {
        const messages = [
            { id: 1, role: 'assistant', content: '普通聊天记忆', timestamp: 1, metadata: { source: 'chat' } },
            { id: 2, role: 'assistant', content: '当前世 Story 镜像', timestamp: 2, metadata: { source: 'story_theater_memory', theaterId: 'current-life', theaterCentralId: 20 } },
            { id: 3, role: 'assistant', content: '旧世 Story 镜像', timestamp: 3, metadata: { source: 'story_theater_memory', theaterId: 'old-life', theaterCentralId: 30 } },
            { id: 4, role: 'assistant', content: '旧版本缺少 source 的 Story 镜像', timestamp: 4, metadata: { theaterCentralId: 40, memoryStoryScope: { storyId: 'story-a', generationId: 'life-a', branchId: 'branch-a' } } },
            { id: 5, role: 'user', content: '普通用户消息', timestamp: 5, metadata: { source: 'chat' } },
        ] as Message[];

        expect(filterStoryTheaterMirrorsFromUnscopedRecentContext(messages).map(message => message.id))
            .toEqual([1, 5]);
    });

    it('保留普通日度记忆，剔除带来源引用、旧 story mood、关联 Story 节点的摘要', () => {
        const profile = {
            memories: [
                { id: 'ordinary', date: '2027-01-01', summary: '普通生活记忆', mood: 'palace' },
                { id: 'source-backed', date: '2027-01-01', summary: '有 Story 来源的日度摘要', mood: 'palace', storySourceRefs: [{ storyId: 'story-a', generationId: 'life-a', branchId: 'branch-a', messageId: 9 }], storySourceGroupId: 'node-a' },
                { id: 'legacy-story', date: '2026-12-31', summary: '旧版剧情摘要', mood: 'story' },
                { id: 'linked-story', date: '2026-12-30', summary: '通过 palaceMemoryId 关联到 Story 节点', mood: 'palace', palaceMemoryId: 'node-b' },
            ],
            refinedMemories: {
                '2026-12': '混合月度摘要：可能包含已经失去来源血缘的剧情事实',
            },
        } as CharacterProfile;

        const projection = buildStoryTheaterCharacterMemoryProjection(profile, new Set(['node-b']));
        expect(projection.memories?.map(memory => memory.id)).toEqual(['ordinary']);
        expect(projection.refinedMemories).toEqual({});
    });

    it('没有可证明的 Story 来源时仍保留普通日度记忆，但不把月度汇总当作授权证据', () => {
        const profile = {
            memories: [
                { id: 'ordinary-a', date: '2027-01-01', summary: '普通记忆 A', mood: 'palace' },
                { id: 'ordinary-b', date: '2027-01-02', summary: '普通记忆 B', mood: 'archive' },
            ],
            refinedMemories: { '2026-12': '未经来源分解的月度摘要' },
        } as CharacterProfile;
        const projection = buildStoryTheaterCharacterMemoryProjection(profile);
        expect(projection.memories?.map(memory => memory.id)).toEqual(['ordinary-a', 'ordinary-b']);
        expect(projection.refinedMemories).toEqual({});
    });

    it('经 ContextBuilder 组装后的角色提示词仍保留普通记忆并排除 Story 派生旁路', async () => {
        const month = new Date();
        const monthKey = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`;
        const profile = {
            id: 'story-memory-context-isolation',
            name: '隔离验收角色',
            systemPrompt: '角色核心设定',
            memoryPalaceEnabled: false,
            activeMemoryMonths: [monthKey],
            memories: [
                { id: 'ordinary-context', date: monthKey + '-01', summary: '普通日度记忆应保留-P3', mood: 'palace' },
                { id: 'story-context', date: monthKey + '-01', summary: '来源引用的旧世记忆不得注入-P3', mood: 'palace', storySourceRefs: [{ storyId: 'story-a', generationId: 'life-old', branchId: 'branch-a', messageId: 11 }] },
                { id: 'legacy-context', date: monthKey + '-01', summary: '旧版剧情记忆不得注入-P3', mood: 'story' },
                { id: 'linked-context', date: monthKey + '-01', summary: '链接 Story 节点的记忆不得注入-P3', mood: 'palace', palaceMemoryId: 'story-node-context' },
            ],
            refinedMemories: { [monthKey]: '不透明月度剧情总结不得注入-P3' },
            mountedWorldbooks: [],
        } as CharacterProfile;
        const projection = buildStoryTheaterCharacterMemoryProjection(profile, new Set(['story-node-context']));
        const context = await ContextBuilder.buildCoreContext(
            { ...profile, ...projection },
            { id: 'story-memory-context-user', name: '验收用户', bio: '' } as UserProfile,
            true,
            undefined,
            { skipUserProfile: true },
            { skipTimeAwareness: true },
            { skipRoomPlates: true },
        );

        expect(context).toContain('普通日度记忆应保留-P3');
        expect(context).not.toContain('来源引用的旧世记忆不得注入-P3');
        expect(context).not.toContain('旧版剧情记忆不得注入-P3');
        expect(context).not.toContain('链接 Story 节点的记忆不得注入-P3');
        expect(context).not.toContain('不透明月度剧情总结不得注入-P3');
    });
});

describe('多人剧情记忆的人称与归属', () => {
    it('把每位角色的召回包进具名专属信封，并阻止把“你”重绑定到面具', () => {
        const result = buildStoryActorMemoryEnvelope('林星', '我记得你那天留下了伞。', '条条', 'Noir');

        expect(result).toContain('林星 的专属既有记忆');
        expect(result).toContain('第一人称“我/我的”，默认指「林星」');
        expect(result).toContain('第二人称“你/你的”');
        expect(result).toContain('原互动对象「条条」');
        expect(result).toContain('不得因此把旧记忆里的“你”从「条条」改绑到当前身份');
        expect(result).toContain('不得归给、共享给或改写成其他角色的亲历记忆');
    });

    it('近期原文显式标出记忆中的你，不把 user 行伪装成当前面具', () => {
        const actor = { id: 'lin', name: '林星' } as CharacterProfile;
        const ts = new Date('2026-11-03T11:22:33Z').getTime();
        const messages = [
            { id: 1, charId: 'lin', role: 'user', type: 'text', content: '把伞递给他。', timestamp: ts },
            { id: 2, charId: 'lin', role: 'assistant', type: 'text', content: '<scene_header><time>2026年3月14日 · 星期六 · 23:40</time></scene_header>我接住了。', timestamp: ts },
        ] as Message[];

        const result = formatActorRecentMessages(actor, messages, '条条', 'Noir');
        expect(result).toContain('林星 最近携带的专属原文上下文');
        expect(result).toContain('- 记忆中的你（条条）：把伞递给他。');
        expect(result).toContain('- 林星：我接住了。');
        expect(result).not.toContain('2026');
        expect(result).not.toContain('<scene_header>');
        expect(result).toContain('不得把下列“记忆中的你”重新解释成当前身份');
    });

    it('把独立剧情向量召回标成共享档案而不是某个角色的脑内记忆', () => {
        const result = buildStoryArchiveMemoryEnvelope('我在雨里等你。');

        expect(result).toContain('本剧情共享档案召回');
        expect(result).toContain('不属于任何一位角色的个人记忆');
        expect(result).toContain('不得擅自把“我/你”归给当前面具或任一角色');
    });
});

describe('糯米机原生剧情预设边界', () => {
    it('内置 V6.30 已经是精简的原生文档', () => {
        const document = BUILTIN_NIGHT_SCREENING_PRESET.document;
        expect(document.schema).toBe('sullyos.story-preset');
        expect(document.version).toBe(1);
        expect(document.name).toContain('V6.30');
        expect(document.prompts).toHaveLength(130);
        expect(document.prompts.filter(prompt => prompt.enabled)).toHaveLength(53);
        const serialized = JSON.stringify(document);
        expect(serialized).not.toContain('prompt_order');
        expect(serialized).not.toContain('extensions');
        expect(serialized).not.toContain('openai_max_context');
        expect(serialized).not.toContain('{{setvar::');
        expect(serialized).not.toContain('{{getvar::');
    });

    it('内置预设把亲密场景限定在成年人物之间', () => {
        const serialized = JSON.stringify(BUILTIN_NIGHT_SCREENING_PRESET);
        expect(serialized).toContain('亲密场景只发生在成年人物之间');
        expect(serialized).not.toContain('校园、制服');
        // 这句在默认开启的条目里才会真的发给模型
        const carrier = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.filter(prompt => prompt.content.includes('亲密场景只发生在成年人物之间'));
        expect(carrier).toHaveLength(1);
        expect(carrier[0].enabled).toBe(true);
    });

    it('默认开启项都有真实发送内容或原生插槽，且关系与组合输出协议没有旧结构冲突', () => {
        const document = BUILTIN_NIGHT_SCREENING_PRESET.document;
        const enabled = document.prompts.filter(prompt => prompt.enabled);
        expect(new Set(document.prompts.map(prompt => prompt.id)).size).toBe(document.prompts.length);
        expect(enabled.every(prompt => Boolean(prompt.marker || prompt.content.trim()))).toBe(true);
        const affinity = document.prompts.find(prompt => prompt.id === 'nmj-v65-affinity-control')!;
        expect(affinity.content).toContain('<affinity_person>');
        expect(affinity.content).toContain('<character_id>');
        expect(affinity.content).toContain('<c_to_u_score>');
        expect(affinity.content).toContain('<trust>');
        expect(affinity.content).toContain('<repair_will>');
        expect(affinity.content).not.toContain('<c_score>');
        expect(affinity.content).not.toContain('<u_score>');
        const scene = document.prompts.find(prompt => prompt.id === 'nmj-v3-scene-header')!;
        expect(scene.content).toContain('幕后与余波”（幕后暗格后紧接镜头债）');
        expect(scene.content).not.toContain('幕后暗格、世界线、镜头债');
        const exit = document.prompts.find(prompt => prompt.id === 'nmj-v3-exit-check')!;
        expect(exit.content).toContain('按 character_id 独立续接 C→U、U→C 与五维状态');
        expect(exit.content).toContain('幕后与余波（幕后暗格 → 镜头债）');
        expect(exit.content).not.toContain('单一“当前 C”');
        expect(exit.content).not.toContain('幕后暗格 → 世界线 → 镜头债');
        const preflight = document.prompts.find(prompt => prompt.id === 'nmj-v616-silent-preflight')!;
        expect(preflight.content).toContain('按 character_id 逐人续接 C→U、U→C 与五维关系混音');
        expect(preflight.content).not.toContain('由酒馆折叠显示');
    });

    it('旧剧情继续使用已保存的完整文档，只有重新载入才使用当前版本', () => {
        const legacyOverride = {
            ...BUILTIN_NIGHT_SCREENING_PRESET.document,
            name: '糯米鸡｜夜班放映室 V6.14',
            prompts: BUILTIN_NIGHT_SCREENING_PRESET.document.prompts
                .filter(prompt => prompt.id !== 'nmj-v616-silent-preflight')
                .map(prompt => prompt.id === 'nmj-v3-pov-second' ? { ...prompt, enabled: false, content: '旧第二人称正文' }
                    : prompt.id === 'nmj-v3-pov-third' ? { ...prompt, enabled: true, content: '旧第三人称正文' }
                        : prompt),
        };
        const resolved = resolveStoryPresetDocument(BUILTIN_NIGHT_SCREENING_PRESET, legacyOverride);
        expect(resolved).toBe(legacyOverride);
        expect(resolveStoryPresetDocument(BUILTIN_NIGHT_SCREENING_PRESET)).toBe(BUILTIN_NIGHT_SCREENING_PRESET.document);
    });

    it('拒绝其它应用的 prompt/completion JSON', () => {
        expect(() => parseStoryTheaterPreset(JSON.stringify({ prompts: [], prompt_order: [] }), 'foreign.json')).toThrow('只接受糯米机剧情预设');
        expect(() => parseStoryTheaterPreset(JSON.stringify({ model: 'x', messages: [] }), 'completion.json')).toThrow('只接受糯米机剧情预设');
    });

    it('内置小剧场对外只使用“你”和“角色”的称呼', () => {
        const miniTheaterLabels = STORY_PRESET_SIMPLE_CHOICES.find(choice => choice.label === '小剧场')?.options.map(option => option.label).join(' ') || '';
        expect(miniTheaterLabels).toContain('角色与你');
        expect(miniTheaterLabels).toContain('你和角色们');
        expect(miniTheaterLabels).not.toMatch(/\bAI\b|用户|演员/);
        for (const id of ['nmj-v3-theater-ai', 'nmj-v3-theater-user-sim', 'nmj-v3-theater-group']) {
            const prompt = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.find(item => item.id === id);
            expect(prompt?.name).not.toMatch(/\bAI\b|用户|演员/);
            expect(prompt?.content).not.toMatch(/\bAI\b|用户|演员/);
        }
    });

    it('相处场景保留原分区及默认档位，标题说明不进入默认请求', () => {
        const preset = BUILTIN_NIGHT_SCREENING_PRESET;
        const prompts = preset.document.prompts;
        const section = prompts.slice(prompts.findIndex(p => p.id === 'nmj-v64-section-intimacy-start'),
            prompts.findIndex(p => p.id === 'nmj-v64-section-intimacy-end') + 1);
        expect(section).toHaveLength(19);
        expect(section[0]).toMatchObject({ enabled: false, content: '本分区的相处场景仅适用于所有参与角色均已成年的情形。' });
        expect(section[0].name).toContain('↓相处场景');
        expect(section.find(p => p.id.endsWith('custom-a'))?.name).toContain('相处自填 A');
        expect(section.find(p => p.id.endsWith('custom-b'))?.name).toContain('相处自填 B');
        expect(prompts.some(p => p.name.includes('亲密'))).toBe(false);
        expect(section.filter(p => p.enabled).map(p => p.id)).toEqual([
            'nmj-v69-intimacy-control', 'nmj-v610-intimacy-follow-through',
            'nmj-v69-intimacy-contact-note', 'nmj-v69-intimacy-contact-l1',
            'nmj-v69-intimacy-camera-note', 'nmj-v69-intimacy-camera-m1',
            'nmj-v69-intimacy-aftermath-note', 'nmj-v69-intimacy-aftermath-a1',
        ]);
        const { messages } = compileStoryPreset({ preset, userName: '甲', characterNames: ['乙'],
            slots: { actors: '乙', persona: '甲', scenario: '重逢', worldBefore: '', worldAfter: '' } });
        const text = messages.map(message => message.content).join('\n');
        expect(text).toContain('不让人物逐拍复核。');
        expect(text).not.toContain('青涩气质');
        expect(text).not.toContain(section[0].content);
    });

    it('本地快照独立于默认预设，历史内置条目的校园例外不会发给模型', () => {
        const preset = BUILTIN_NIGHT_SCREENING_PRESET;
        const legacy = { ...preset.document, prompts: preset.document.prompts.map(p => p.id === 'nmj-v69-intimacy-control'
            ? { ...p, content: '旧场景设置，也不把校园、制服、同学关系或青涩气质作为例外。' } : p) };
        const document = resolveStoryPresetDocument(preset, legacy);
        const { messages } = compileStoryPreset({ preset: { ...preset, document }, userName: '甲', characterNames: ['乙'],
            slots: { actors: '乙', persona: '甲', scenario: '重逢', worldBefore: '', worldAfter: '' } });
        const text = messages.map(message => message.content).join('\n');
        expect(text).toContain('重逢');
        expect(text).toContain('旧场景设置。');
        expect(text).not.toContain('青涩气质');
        expect(legacy.prompts.find(p => p.id === 'nmj-v69-intimacy-control')?.content).toContain('青涩气质');
    });

    it('只导入 sullyos.story-preset 并归一化参数', () => {
        const imported = parseStoryTheaterPreset(JSON.stringify({
            schema: 'sullyos.story-preset',
            version: 1,
            name: '雨夜',
            generation: { temperature: 9, topP: -1, maxTokens: 10 },
            prompts: [{ id: 'p1', name: '规则', enabled: true, role: 'system', content: '你好 {{user}}' }],
        }), 'rain.json', 42);
        expect(imported.format).toBe('sullyos-story-preset');
        expect(imported.document.generation.temperature).toBe(2);
        expect(imported.document.generation.topP).toBe(0);
        expect(imported.document.generation.maxTokens).toBe(256);
        expect(imported.createdAt).toBe(42);
    });
});

describe('剧情预设发送器', () => {
    const preset: StoryTheaterPreset = {
        id: 'native',
        name: '顺序测试',
        format: 'sullyos-story-preset',
        createdAt: 1,
        updatedAt: 1,
        document: {
            schema: 'sullyos.story-preset',
            version: 1,
            name: '顺序测试',
            generation: { temperature: 0.7, topP: 0.8, frequencyPenalty: 0.1, presencePenalty: 0.2, maxTokens: 2048 },
            assistantPrefill: '正文：',
            prompts: [
                { id: 'a', name: '开头', enabled: true, role: 'system', content: '为 {{user}} 写 {{group}} 的故事' },
                { id: 'b', name: '演员', enabled: true, role: 'user', content: '', marker: 'characters' },
                { id: 'c', name: '重复演员', enabled: true, role: 'assistant', content: '', marker: 'characters' },
                { id: 'd', name: '关闭', enabled: false, role: 'system', content: '不应发送' },
                { id: 'e', name: '历史', enabled: true, role: 'system', content: '', marker: 'history' },
            ],
        },
    };

    it('默认完整发送预设参数，只有显式兼容开关才省略三项', () => {
        const settings = {
            temperature: 0.9,
            top_p: 1,
            frequency_penalty: 0,
            presence_penalty: 0,
            max_tokens: 8000,
        };
        expect(prepareStoryGenerationSettings(settings)).toEqual(settings);
        expect(prepareStoryGenerationSettings(settings, true)).toEqual({ temperature: 0.9, max_tokens: 8000 });

        expect(prepareStoryGenerationSettings({
            temperature: 0.7,
            top_p: 0.8,
            frequency_penalty: 0.1,
            presence_penalty: 0.2,
            max_tokens: 2048,
        }, true)).toEqual({ temperature: 0.7, max_tokens: 2048 });
    });

    it('遵守顺序、enabled、role、marker 去重、宏和 prefill', () => {
        const result = compileStoryPreset({
            preset,
            userName: '条条',
            characterNames: ['苏利', '糯糯'],
            slots: { actors: 'ACTOR_BLOCK', persona: '', scenario: '', worldBefore: '', worldAfter: '', history: 'HISTORY_BLOCK' },
        });
        const joined = result.messages.map(message => `${message.role}:${message.content}`).join('\n');
        expect(joined).toContain('system:为 条条 写 苏利、糯糯 的故事');
        expect(joined.match(/ACTOR_BLOCK/g)).toHaveLength(1);
        expect(joined).toContain('system:HISTORY_BLOCK');
        expect(joined).not.toContain('不应发送');
        expect(result.assistantPrefill).toEqual({ role: 'assistant', content: '正文：' });
        expect(result.settings).toMatchObject({ temperature: 0.7, top_p: 0.8, max_tokens: 2048 });
    });

    it('把角色设定前世界书放在角色资料前，并兼容缺少槽位的旧预设', () => {
        const result = compileStoryPreset({
            preset,
            userName: '条条',
            characterNames: ['苏利'],
            slots: {
                actors: 'ACTOR_BLOCK',
                persona: '',
                scenario: '',
                worldBefore: 'WORLD_BEFORE_BLOCK',
                worldAfter: '',
                history: '',
            },
        });
        const contents = result.messages.map(message => message.content);
        expect(contents.indexOf('WORLD_BEFORE_BLOCK')).toBeGreaterThanOrEqual(0);
        expect(contents.indexOf('WORLD_BEFORE_BLOCK')).toBeLessThan(contents.indexOf('ACTOR_BLOCK'));

        const blank = createBlankStoryPreset('空白', 1);
        const beforeIndex = blank.document.prompts.findIndex(prompt => prompt.marker === 'world_before');
        const characterIndex = blank.document.prompts.findIndex(prompt => prompt.marker === 'characters');
        expect(beforeIndex).toBeGreaterThanOrEqual(0);
        expect(beforeIndex).toBeLessThan(characterIndex);

        const builtInBeforeIndex = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.findIndex(prompt => prompt.marker === 'world_before');
        const builtInCharacterIndex = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.findIndex(prompt => prompt.marker === 'characters');
        expect(builtInBeforeIndex).toBeLessThan(builtInCharacterIndex);
    });

    it('会把旧预设中放错位置的角色设定前槽位纠正到角色资料之前', () => {
        const misplacedPreset: StoryTheaterPreset = {
            ...preset,
            document: {
                ...preset.document,
                prompts: [
                    { id: 'actor', name: '演员', enabled: true, role: 'user', content: '', marker: 'characters' },
                    { id: 'before', name: '设定前', enabled: true, role: 'user', content: '', marker: 'world_before' },
                ],
            },
        };
        const result = compileStoryPreset({
            preset: misplacedPreset,
            userName: '条条',
            characterNames: ['Noir'],
            slots: { actors: 'ACTOR_BLOCK', persona: '', scenario: '', worldBefore: 'WORLD_BEFORE_BLOCK', worldAfter: '', history: '' },
        });
        const contents = result.messages.map(message => message.content);
        expect(contents.indexOf('WORLD_BEFORE_BLOCK')).toBeLessThan(contents.indexOf('ACTOR_BLOCK'));
        expect(contents.filter(content => content === 'WORLD_BEFORE_BLOCK')).toHaveLength(1);
    });

    it('默认保留原生 assistant prefill，只有显式兼容时才由 user 收尾', () => {
        const prefill = { role: 'assistant' as const, content: '<scene_header>\n' };
        const nativePayload = appendStoryUserTurn([{ role: 'system', content: '规则' }], '继续', prefill);
        expect(nativePayload[nativePayload.length - 1]).toEqual(prefill);

        const compatiblePayload = appendStoryUserTurn([{ role: 'system', content: '规则' }], '继续', prefill, true);
        expect(compatiblePayload[compatiblePayload.length - 1]).toEqual({ role: 'user', content: '继续' });
        expect(compatiblePayload[compatiblePayload.length - 2]).toMatchObject({ role: 'system', content: expect.stringContaining('<scene_header>') });
        expect(buildStoryPrefillInstruction({ role: 'assistant', content: '<scene_header>\n' })).toEqual({
            role: 'system',
            content: expect.stringContaining('<scene_header>'),
        });
        expect(buildStoryPrefillInstruction(undefined)).toBeUndefined();
    });

    it('内置幕后与余波已合为同一发送条目并确实进入最终消息', () => {
        const backstage = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.find(prompt => prompt.id === 'nmj-v48-backstage');
        const legacyDebts = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.find(prompt => prompt.id === 'nmj-v61-shot-debts');
        expect(backstage?.enabled).toBe(true);
        expect(backstage?.name).toContain('幕后与余波');
        expect(backstage?.content).toContain('<backstage>');
        expect(backstage?.content).toContain('<shot_debts>');
        expect(legacyDebts?.enabled).toBe(false);
        const result = compileStoryPreset({
            preset: BUILTIN_NIGHT_SCREENING_PRESET,
            userName: '条条',
            characterNames: ['Noir'],
            slots: { actors: '演员', persona: '用户', scenario: '剧情', worldBefore: '', worldAfter: '', history: '' },
        });
        const payload = result.messages.map(message => message.content).join('\n');
        const preflight = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.find(prompt => prompt.id === 'nmj-v616-silent-preflight')!;
        expect(preflight.enabled).toBe(true);
        expect(payload).toContain('正文前静默完成一次排片检查');
        expect(payload).toContain('呈现合同：人称、条条 执笔权');
        expect(payload).toContain('依照当前启用的人称模式书写的故事正文');
        expect(payload).toContain('true_monologue 只在人物自我解释产生真正裂口时稀有掉落');
        expect(payload).toContain('紧接 </backstage> 后，收录一至三笔');
        expect(payload).toContain('本轮没有真实镜头债时，仅保留空标题并闭合');
        expect(buildStoryBackstageAftermathReminder(BUILTIN_NIGHT_SCREENING_PRESET.document)).toContain('界面只显示一个“幕后与余波”折叠区');
    });
});

describe('剧情沙盒辅助逻辑', () => {
    it('allows an existing character mask to start a solo fictional story, but rejects empty or missing participants', () => {
        const entry = { ...createStoryTheaterDraft(), writesToCharacterMemory: false, characterIds: [], mask: { type: 'character' as const, id: 'solo' } };
        const characters = [{ id: 'solo', name: '独白角色' }] as CharacterProfile[];
        expect(hasStoryTheaterParticipant(entry, characters)).toBe(true);
        expect(hasStoryTheaterParticipant(entry, [])).toBe(false);
        expect(hasStoryTheaterParticipant({ ...entry, mask: { type: 'user' } }, characters)).toBe(false);
        expect(hasStoryTheaterParticipant({ ...entry, writesToCharacterMemory: true }, characters)).toBe(false);
        expect(hasStoryTheaterParticipant({ ...entry, mask: { type: 'user' }, characterIds: ['solo'] }, characters)).toBe(true);
    });
    it('新虚构剧场默认不读取记忆，真实陪伴强制摘下面具', () => {
        expect(createStoryTheaterDraft(1)).toMatchObject({ openingMode: 'user', writesToCharacterMemory: false, carryCharacterMemory: false, forceUserLastMessage: false, omitSamplingParams: false });
        const normalized = normalizeStoryTheater({
            ...createStoryTheaterDraft(1),
            openingMode: 'assistant',
            mask: { type: 'character', id: 'a' },
            writesToCharacterMemory: true,
            carryCharacterMemory: false,
        });
        expect(normalized.openingMode).toBe('assistant');
        expect(normalized.omitSamplingParams).toBe(false);
        expect(normalized.mask).toEqual({ type: 'user' });
        expect(normalized.carryCharacterMemory).toBe(true);
        const legacyFictional = normalizeStoryTheater({
            ...createStoryTheaterDraft(1),
            writesToCharacterMemory: false,
            carryCharacterMemory: undefined as unknown as boolean,
        });
        expect(legacyFictional.carryCharacterMemory).toBe(false);
        expect(REAL_COMPANION_MEMORY_GUARD).toContain('不得捏造两人曾经发生过的经历');
        expect(REAL_COMPANION_MEMORY_GUARD).toContain('不得添油加醋');
    });

    it('按世界书 id 去重且不修改角色挂载', () => {
        const first = { id: 'a', title: 'A', content: '一', category: '共同' };
        const duplicate = { id: 'a', title: 'A copy', content: '二', category: '共同' };
        const chars = [
            { id: 'c1', name: '一', mountedWorldbooks: [first] },
            { id: 'c2', name: '二', mountedWorldbooks: [duplicate, { id: 'b', title: 'B', content: '三', category: '共同' }] },
        ] as CharacterProfile[];
        const result = dedupeTheaterWorldbooks(chars);
        expect(result.map(book => book.id)).toEqual(['a', 'b']);
        expect(chars[1].mountedWorldbooks).toHaveLength(2);
    });

    it('不会把不同世界书文件里 sourceUid 相同的条目误判成同一本', () => {
        const chars = [
            { id: 'c1', name: '一', mountedWorldbooks: [{ id: 'a', title: 'A', content: '一', category: '甲', sourceUid: 0 }] },
            { id: 'c2', name: '二', mountedWorldbooks: [{ id: 'b', title: 'B', content: '二', category: '乙', sourceUid: 0 }] },
        ] as CharacterProfile[];

        expect(dedupeTheaterWorldbooks(chars).map(book => book.id).sort()).toEqual(['a', 'b']);
    });

    it('用当前轮输入立即触发关键词世界书，并保持最多二十条扫描窗口', () => {
        const history = Array.from({ length: 25 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `旧消息 ${index}` }));
        const scanMessages = buildStoryWorldbookScanMessages(history, '我现在肘击他');
        const payload = ContextBuilder.buildWorldbookRequest({ scene: 'apps.storyTheater', books: [{
            id: 'elbow',
            title: '肘击规则',
            content: '触发成功',
            category: '测试',
            key: ['肘击'],
            constant: false,
            position: 1,
        }], history: scanMessages.map(message => ({ role: message.role || 'user', content: message.content })), userName: '条条', charName: '苏利',
            render: slots => [{ role: 'system', content: slots.before + slots.after }],
        });

        expect(scanMessages).toHaveLength(20);
        expect(scanMessages.at(-1)).toEqual({ role: 'user', content: '我现在肘击他' });
        expect(JSON.stringify(payload)).toContain('触发成功');
    });

    it('把同一正文映射到每位角色自己的时间锚点', () => {
        const createdAt = new Date('2026-08-01T10:00:00Z').getTime();
        const output = storyTimelineTimestampForCharacter({
            id: 's', title: 't', premise: '', characterIds: ['a'], writesToCharacterMemory: true,
            characterMemoryDates: { a: '2020-01-02T03:04' }, carryCharacterMemory: true,
            characterContextLimits: {}, archiveAfter: 40, archiveStrategy: 'summary', archives: [],
            selectedWorldbookIds: [], createdAt, updatedAt: createdAt,
        }, 'a', createdAt + 5000);
        expect(output).toBe(new Date('2020-01-02T03:04').getTime() + 5000);
    });

    it('角色面具不会重复出演，但会加入共享记忆接收者', () => {
        const entry = {
            id: 's', title: 't', premise: '', mask: { type: 'character' as const, id: 'a' }, characterIds: ['b'],
            writesToCharacterMemory: true, characterMemoryDates: {}, carryCharacterMemory: true,
            characterContextLimits: {}, archiveAfter: 40, archiveStrategy: 'summary' as const,
            archives: [{
                id: 'archive-parent', strategy: 'summary' as const, fromMessageId: 1, toMessageId: 2,
                messageCount: 2, createdAt: 1,
                memoryConversions: { 'archive-recipient': { date: '2026-01-01', convertedAt: 1, destination: 'palace' as const, memoryIds: [], skipped: 0 } },
                reviewItems: [{
                    id: 'reviewed-event', content: '独立事件。',
                    memoryConversions: { 'review-recipient': { date: '2026-01-01', convertedAt: 1, destination: 'neural' as const, memoryIds: [], skipped: 0 } },
                }],
            }],
            selectedWorldbookIds: [], createdAt: 1, updatedAt: 1,
        };
        expect(storyTheaterMemoryRecipientIds(entry)).toEqual(['b', 'a', 'archive-recipient', 'review-recipient']);
        const mask = resolveStoryTheaterMask(entry.mask, { name: '用户' } as UserProfile, [{ id: 'a', name: '林星', systemPrompt: '冷静', worldview: '雨城' } as CharacterProfile], []);
        expect(mask).toMatchObject({ name: '林星', characterId: 'a', coreInstruction: '冷静', worldview: '雨城' });
    });

    it('仅在最后一条是用户推进时提供中断续跑输入', () => {
        const userMessage = { id: 1, charId: 'story', role: 'user', type: 'text', content: '推开那扇门', timestamp: 1, metadata: { source: 'story_theater' } } as any;
        const assistantMessage = { ...userMessage, id: 2, role: 'assistant', content: '门后亮起灯。' } as any;
        expect(getPendingStoryRetryInput([userMessage])).toBe('推开那扇门');
        expect(getPendingStoryRetryInput([userMessage, assistantMessage])).toBe('');
        expect(getPendingStoryRetryInput([{ ...userMessage, metadata: { ...userMessage.metadata, theaterArchived: true } }])).toBe('');
    });

    it('旧剧情默认保留最近五层，并按归档阈值约束用户设置', () => {
        const legacy = { ...createStoryTheaterDraft(1), archiveAfter: 40, archiveKeepRecent: undefined };
        expect(normalizeStoryTheater(legacy).archiveKeepRecent).toBe(5);
        expect(normalizeStoryTheater({ ...legacy, archiveAfter: 4, archiveKeepRecent: 99 }).archiveKeepRecent).toBe(3);
    });

    it('回复落地后只归档最旧部分，并且不会拆散一轮对话', () => {
        const rows = Array.from({ length: 40 }, (_, index) => ({
            id: index + 1,
            charId: 'story',
            role: index % 2 === 0 ? 'user' : 'assistant',
            type: 'text',
            content: String(index + 1),
            timestamp: index + 1,
            metadata: { source: 'story_theater' },
        } as Message));
        const batch = selectStoryArchiveBatch(rows, 40, 5);
        expect(batch).toHaveLength(34);
        expect(batch.at(-1)?.role).toBe('assistant');
        expect(rows.slice(batch.length)).toHaveLength(6);
        expect(selectStoryArchiveBatch(rows.slice(0, 39), 40, 5)).toEqual([]);
    });
});

describe('剧场输出展示解析', () => {
    it('隐藏协议标签并拆成可读区块', () => {
        const blocks = parseStoryDisplayBlocks([
            '<scene_header><time>深夜</time><place>客厅</place></scene_header>',
            '<story_text>林星把手机扣在桌上。</story_text>',
            '<backstage><mind_weather><owner>林星</owner><surface>松了一口气</surface><undertow>仍在紧张</undertow></mind_weather></backstage>',
            '<world_line><world_line_title>小喇叭</world_line_title><world_event>冰箱响了一声。</world_event></world_line>',
            '<shot_debts><debt><origin>迟疑</origin><unpaid>真相未说</unpaid><trigger>下次见面</trigger></debt></shot_debts>',
        ].join('\n'));
        expect(blocks.map(block => block.kind)).toEqual(['scene', 'story', 'backstage', 'worldline', 'debts']);
        const visible = blocks.map(block => block.text).join('\n');
        expect(visible).toContain('表层反应：松了一口气');
        expect(visible).toContain('尚未偿还：真相未说');
        expect(visible).not.toMatch(/<\/?[a-z_]+/i);
    });

    it('未知或未闭合标签也不会原样暴露', () => {
        const visible = parseStoryDisplayBlocks('<odd_box>正文<broken>余波 &lt;surface&gt;编码标签&lt;/surface&gt;').map(block => block.text).join('\n');
        expect(visible).toContain('正文');
        expect(visible).toContain('余波');
        expect(visible).not.toContain('<');
    });

    it('旧版关系温度仍只展示原先允许的角色侧记录', () => {
        const visible = parseStoryDisplayBlocks('<affinity_panel><c_score>62</c_score><c_delta>+2</c_delta><c_note>他主动留下</c_note><u_score>77</u_score><u_delta>-3</u_delta><u_note>用户自己的说明</u_note><relation_note>仍有余温</relation_note><relation_fragment>他把门留了一条缝。</relation_fragment></affinity_panel>')
            .map(block => block.text)
            .join('\n');
        expect(visible).toContain('关系温度：62');
        expect(visible).toContain('本轮变化：+2');
        expect(visible).toContain('关系天气：仍有余温');
        expect(visible).toContain('关系碎片：他把门留了一条缝。');
        expect(visible).not.toContain('77');
        expect(visible).not.toContain('-3');
        expect(visible).not.toContain('用户自己的说明');
        expect(visible).not.toContain('面具');
    });

    it('新版多人关系面板把双向温度与五个维度转换为前端可读字段', () => {
        const visible = parseStoryDisplayBlocks('<affinity_panel><affinity_person><character_id>lin</character_id><character_name>林星</character_name><c_to_u_score>68</c_to_u_score><c_to_u_delta>+2</c_to_u_delta><c_to_u_note>她留下来听完了</c_to_u_note><u_to_c_score>74</u_to_c_score><u_to_c_delta>-1</u_to_c_delta><u_to_c_note>他仍在回避</u_to_c_note><awareness_state>未察觉</awareness_state><trust>71</trust><security>62</security><possessive_pull>55</possessive_pull><emotional_pressure>66</emotional_pressure><repair_will>80</repair_will><state_note>想靠近，又决定先把话说明白</state_note><relation_note>有余温，也有裂口</relation_note></affinity_person></affinity_panel>')
            .map(block => block.text)
            .join('\n');
        expect(visible).toContain('人物：林星');
        expect(visible).toContain('角色对你的温度：68');
        expect(visible).toContain('你对角色的温度：74');
        expect(visible).toContain('信任：71');
        expect(visible).toContain('安全感：62');
        expect(visible).toContain('占有拉力：55');
        expect(visible).toContain('情绪压强：66');
        expect(visible).toContain('修复意愿：80');
        expect(visible).not.toContain('<affinity_person>');
    });

    it('把小剧场的嵌套 name/text 合并为连续消息，而不是逐标签拆卡', () => {
        const block = parseStoryDisplayBlocks('<mini_theater><mt_title>内存粉碎机</mt_title><mt_system>系统后台：进程活跃</mt_system><mt_ai><name>系统合规模块</name><text>检测到异常。</text></mt_ai><mt_user><name>Noir</name><text>闭嘴。</text></mt_user></mini_theater>')[0];
        expect(block.kind).toBe('theater');
        expect(block.theater).toEqual({
            title: '内存粉碎机',
            system: '系统后台：进程活跃',
            messages: [
                { side: 'left', name: '系统合规模块', text: '检测到异常。' },
                { side: 'right', name: 'Noir', text: '闭嘴。' },
            ],
        });
        expect(block.text).not.toContain('人物：');
        expect(block.text).not.toContain('右侧：');
    });

    it('容忍缺失消息闭合标签和未闭合的 mini_theater 外层', () => {
        const direct = parseStoryMiniTheater('<mt_title>故障频道</mt_title><mt_ai><name>AI</name><text>仍在运行</text><mt_user><name>Noir</name><text>停止。</text>');
        expect(direct.messages).toHaveLength(2);
        expect(direct.messages[1]).toMatchObject({ side: 'right', name: 'Noir', text: '停止。' });
        const block = parseStoryDisplayBlocks('正文。<mini_theater><mt_title>未闭合频道</mt_title><mt_ai><name>AI</name><text>收到</text>');
        expect(block.map(item => item.kind)).toEqual(['story', 'theater']);
        expect(block[1].theater?.messages[0].text).toBe('收到');
    });
});

describe('手机端预设分层', () => {
    it('默认版包含可关闭的小剧场区间', () => {
        const theater = STORY_PRESET_SIMPLE_CHOICES.find(choice => choice.label === '小剧场');
        expect(theater?.options[0]).toEqual({ label: '关闭' });
        expect(theater?.ids).toContain('nmj-v3-theater-ai');
        expect(theater?.ids).toContain('nmj-v6-side-channel-wrong-reel');
    });

    it('把 V6.30 合并为九个大区并锁定角色与世界', () => {
        const groups = getStoryPresetPromptGroups(BUILTIN_NIGHT_SCREENING_PRESET.document);
        expect(groups.map(group => group.key)).toEqual(['startup', 'input', 'sources', 'story', 'tone', 'camera', 'output', 'extras', 'exit']);
        expect(groups.find(group => group.key === 'sources')?.protected).toBe(true);
        const sourcePrompts = BUILTIN_NIGHT_SCREENING_PRESET.document.prompts.filter(prompt => groups.find(group => group.key === 'sources')?.promptIds.includes(prompt.id));
        expect(sourcePrompts.every(isProtectedStoryPrompt)).toBe(true);
    });

    it('默认选项会互斥切换且不触碰其它条目', () => {
        const document = BUILTIN_NIGHT_SCREENING_PRESET.document;
        const ids = ['nmj-v3-pov-second', 'nmj-v3-pov-third'];
        const next = applyStoryPresetChoice(document, ids, 'nmj-v3-pov-third');
        expect(next.prompts.find(prompt => prompt.id === 'nmj-v3-pov-second')?.enabled).toBe(false);
        expect(next.prompts.find(prompt => prompt.id === 'nmj-v3-pov-third')?.enabled).toBe(true);
        expect(next.prompts.find(prompt => prompt.id === 'nmj-v3-house-rules')?.enabled).toBe(true);
    });

    it('应用小剧场后会生成临近本轮输入的强制执行提示', () => {
        const choice = STORY_PRESET_SIMPLE_CHOICES.find(item => item.label === '小剧场')!;
        const document = applyStoryPresetChoice(BUILTIN_NIGHT_SCREENING_PRESET.document, choice.ids, 'nmj-v3-theater-ai');
        expect(getActiveStoryMiniTheaterPrompt(document)?.id).toBe('nmj-v3-theater-ai');
        const reminder = buildStoryMiniTheaterReminder(document, '条条', ['林星']);
        expect(reminder).toContain('本轮结尾模块');
        expect(reminder).toContain('不得因其它输出规则而省略');
        expect(reminder).toContain('不得把“… / ...');
        expect(reminder).toContain('<mt_ai><name>左侧显示名</name><text>完整消息</text></mt_ai>');
        expect(reminder).toContain('</mini_theater>');
        expect(reminder).not.toContain('{{user}}');
    });

    it('默认版暴露的每一种小剧场都能落到同一个可渲染协议', () => {
        const choice = STORY_PRESET_SIMPLE_CHOICES.find(item => item.label === '小剧场')!;
        for (const id of choice.ids) {
            const document = applyStoryPresetChoice(BUILTIN_NIGHT_SCREENING_PRESET.document, choice.ids, id);
            expect(getActiveStoryMiniTheaterPrompt(document)?.id).toBe(id);
            const reminder = buildStoryMiniTheaterReminder(document, '条条', ['林星', 'Noir']);
            expect(reminder).toContain('<mini_theater>');
            expect(reminder).toContain('<mt_title>');
            expect(reminder).toContain('<name>左侧显示名</name><text>完整消息</text>');
            expect(reminder).toContain('</mini_theater>');
        }
    });
});

describe('本轮关系备注', () => {
    it('只把填写内容附在模型输入里并转义用户文本', () => {
        const modelInput = appendStoryAffinityInput('推开门。', { delta: 4, reason: '因为他 <留下> & 等我' });
        expect(modelInput).toContain('<delta>+4</delta>');
        expect(modelInput).toContain('<reason>因为他 &lt;留下&gt; &amp; 等我</reason>');
        expect(modelInput).toContain('<awareness>unnoticed</awareness>');
        expect(appendStoryAffinityInput('推开门。', { delta: 0, reason: '' })).toBe('推开门。');
    });

    it('多人关系备注按角色分别发送并要求逐人输出双向五维面板', () => {
        const modelInput = appendStoryAffinityInputs('继续。', [
            { characterId: 'lin', characterName: '林星', delta: 2, reason: '他接住了话', awareness: 'noticed' },
            { characterId: 'noir', characterName: 'Noir', delta: -1, reason: '他又在回避', awareness: 'unnoticed' },
        ]);
        expect(modelInput).toContain('<u_affinity_updates>');
        expect(modelInput).toContain('<character_id>lin</character_id>');
        expect(modelInput).toContain('<character_id>noir</character_id>');
        expect(modelInput.match(/<u_affinity>/g)).toHaveLength(2);
        const guide = buildStoryMultiAffinityGuide([{ id: 'lin', name: '林星' }, { id: 'noir', name: 'Noir' }]);
        expect(guide).toContain('禁止共享数值');
        expect(guide).toContain('<affinity_person>');
        expect(guide).toContain('<character_name>角色名</character_name>');
        expect(guide).toContain('<c_to_u_score>50</c_to_u_score>');
        expect(guide).toContain('<trust>50</trust>');
        expect(guide).toContain('<repair_will>50</repair_will>');
        expect(guide).toContain('不得用某个角色的变化影响另一位角色');
    });

    it('第三人称最终锚点明确“你”属于用户侧，而不是生成回复的一方', () => {
        const thirdPerson = applyStoryPresetChoice(
            BUILTIN_NIGHT_SCREENING_PRESET.document,
            ['nmj-v3-pov-second', 'nmj-v3-pov-third'],
            'nmj-v3-pov-third',
        );
        const guard = buildStoryIdentityGuard(thirdPerson, '条条', ['林星', 'Noir']);
        expect(guard).toContain('用户侧剧情身份：条条');
        expect(guard).toContain('关系协议中的 U 只指「条条」');
        expect(guard).toContain('生成回复的一方不属于故事人物');
        expect(guard).toContain('旁白中的“你／你的”必须改掉');
        expect(guard).toContain('角色对白里对「条条」说“你”是正常称呼');
        expect(guard).toContain('剧场时间线锚点');
        expect(guard).toContain('推进剧情到X天后');
        expect(guard).toContain('不得覆盖本剧场的时间线');
    });

    it('已察觉要求角色在当幕自然反应，未察觉只保留氛围', () => {
        const noticed = buildStoryAffinityAwarenessReminder({ delta: 3, reason: '他留下来了', awareness: 'noticed' }, 'Noir');
        expect(noticed).toContain('角色完全透视');
        expect(noticed).toContain('Noir明确知道');
        expect(noticed).toContain('准确幅度');
        expect(noticed).toContain('必须给出一次');
        const unnoticed = buildStoryAffinityAwarenessReminder({ delta: -2, reason: '感到失望', awareness: 'unnoticed' }, 'Noir');
        expect(unnoticed).toContain('角色未察觉');
        expect(unnoticed).toContain('叙事氛围');
        expect(unnoticed).toContain('不覆盖用户对其他角色单独设置的察觉状态');
    });

    it('满值后保持数值底座，允许关系质地继续变化', () => {
        expect(RELATIONSHIP_TEXTURE_GUIDE).toContain('95—100');
        expect(RELATIONSHIP_TEXTURE_GUIDE).toContain('<relation_fragment>');
        expect(RELATIONSHIP_TEXTURE_GUIDE).toContain('不写散乱 Markdown');
    });

    it('绝对关系值由前端按上一轮加减 delta，纠正模型把 41 - 1 算成 42', () => {
        const previous = '<affinity_panel><affinity_person><character_id>lin</character_id><character_name>林星</character_name><c_to_u_score>60</c_to_u_score><u_to_c_score>41</u_to_c_score></affinity_person></affinity_panel>';
        const generated = '<affinity_panel><affinity_person><character_id>lin</character_id><character_name>林星</character_name><c_to_u_score>64</c_to_u_score><c_to_u_delta>+2</c_to_u_delta><u_to_c_score>42</u_to_c_score><u_to_c_delta>-1</u_to_c_delta></affinity_person></affinity_panel>';
        const reconciled = reconcileStoryAffinityScores(
            generated,
            previous,
            [{ characterId: 'lin', characterName: '林星', delta: -1, reason: '有些失望' }],
            [{ id: 'lin', name: '林星' }],
        );
        expect(reconciled).toContain('<c_to_u_score>62</c_to_u_score>');
        expect(reconciled).toContain('<u_to_c_score>40</u_to_c_score>');
        expect(reconciled).toContain('<u_to_c_delta>-1</u_to_c_delta>');
        expect(reconciled).not.toContain('<u_to_c_score>42</u_to_c_score>');
    });

    it('真实陪伴镜像携带用户确认的世代范围与剧情日期', () => {
        const entry = {
            ...createStoryTheaterDraft(1_700_000_000_000),
            id: 'suyu-second-life',
            title: '苏予第二世',
            memoryIdentity: {
                storyId: 'suyu-mainline',
                storyLabel: '苏予主线',
                generationId: 'second-life',
                generationLabel: '第二世',
                confirmedBy: 'user' as const,
                updatedAt: 1_700_000_000_000,
            },
        };
        const mirror = createStoryTheaterMirrorMessage(entry, 'suyu-char', {
            id: 42,
            role: 'assistant',
            type: 'image',
            content: 'blobref:b_story_image',
            timestamp: 1_710_000_000_000,
            metadata: { theaterStoryDate: '兰历三十二年六月' },
        });

        expect(mirror.type).toBe('image');
        expect(mirror.content).toBe('blobref:b_story_image');
        expect(mirror.metadata).toMatchObject({
            source: 'story_theater_memory',
            theaterId: 'suyu-second-life',
            theaterCentralId: 42,
            theaterStoryDate: '兰历三十二年六月',
            memoryStoryScope: {
                storyId: 'suyu-mainline',
                storyLabel: '苏予主线',
                generationId: 'second-life',
                generationLabel: '第二世',
                branchId: 'suyu-second-life',
                confidence: 'user_confirmed',
            },
        });
    });

    it('旧的真实陪伴记录没有用户确认的世代时不自动添加范围', () => {
        const entry = { ...createStoryTheaterDraft(1_700_000_000_000), id: 'legacy-companion' };
        const mirror = createStoryTheaterMirrorMessage(entry, 'suyu-char', {
            id: 7, role: 'assistant', content: '旧剧情内容', timestamp: 1_710_000_000_000,
        });
        expect(mirror.metadata?.memoryStoryScope).toBeUndefined();
    });

    it('多人关系分别复算，未填写的角色保持上一轮 U→C', () => {
        const previous = '<affinity_panel><affinity_person><character_id>a</character_id><character_name>A</character_name><c_to_u_score>50</c_to_u_score><u_to_c_score>31</u_to_c_score></affinity_person><affinity_person><character_id>b</character_id><character_name>B</character_name><c_to_u_score>70</c_to_u_score><u_to_c_score>80</u_to_c_score></affinity_person></affinity_panel>';
        const generated = '<affinity_panel><affinity_person><character_id>a</character_id><character_name>A</character_name><c_to_u_score>49</c_to_u_score><c_to_u_delta>-2</c_to_u_delta><u_to_c_score>34</u_to_c_score><u_to_c_delta>+3</u_to_c_delta></affinity_person><affinity_person><character_id>b</character_id><character_name>B</character_name><c_to_u_score>72</c_to_u_score><c_to_u_delta>+1</c_to_u_delta><u_to_c_score>79</u_to_c_score><u_to_c_delta>-1</u_to_c_delta></affinity_person></affinity_panel>';
        const reconciled = reconcileStoryAffinityScores(
            generated,
            previous,
            [{ characterId: 'a', characterName: 'A', delta: 3, reason: '更信任了' }],
            [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
        );
        expect(reconciled).toContain('<c_to_u_score>48</c_to_u_score>');
        expect(reconciled).toContain('<u_to_c_score>34</u_to_c_score>');
        expect(reconciled).toContain('<c_to_u_score>71</c_to_u_score>');
        expect(reconciled).toContain('<u_to_c_score>80</u_to_c_score>');
        expect(reconciled).toContain('<u_to_c_delta>+0</u_to_c_delta>');
    });
});
