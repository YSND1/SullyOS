import { describe, expect, it } from 'vitest';
import { buildStoryChatSyncMetadata, createStoryChatSyncDeliveryId, isStoryChatSyncSupported } from './storyTheaterSync';
import type { Message } from '../types';

const message = (role: Message['role'], type: Message['type'], metadata?: Message['metadata']): Message => ({
    id: 1,
    charId: 'chat-a',
    role,
    type,
    content: 'content',
    timestamp: 123,
    metadata,
});

describe('story chat synchronization', () => {
    it('allows only text floors and user-supplied image floors', () => {
        expect(isStoryChatSyncSupported(message('user', 'text'))).toBe(true);
        expect(isStoryChatSyncSupported(message('assistant', 'text'))).toBe(true);
        expect(isStoryChatSyncSupported(message('user', 'image'))).toBe(true);
        expect(isStoryChatSyncSupported(message('assistant', 'image'))).toBe(false);
        expect(isStoryChatSyncSupported(message('system', 'text'))).toBe(false);
        expect(isStoryChatSyncSupported(message('user', 'text', { storyChatSync: { version: 1 } }))).toBe(false);
    });

    it('creates stable delivery IDs for retries and separates directions/targets', () => {
        const first = createStoryChatSyncDeliveryId('chat_to_story', 'chat-a', 42, 'story-a');
        expect(createStoryChatSyncDeliveryId('chat_to_story', 'chat-a', 42, 'story-a')).toBe(first);
        expect(createStoryChatSyncDeliveryId('story_to_chat', 'chat-a', 42, 'story-a')).not.toBe(first);
        expect(createStoryChatSyncDeliveryId('chat_to_story', 'chat-a', 42, 'story-b')).not.toBe(first);
    });

    it('retains source identity and original timestamp as provenance metadata', () => {
        const result = buildStoryChatSyncMetadata({
            direction: 'chat_to_story',
            sourceThreadId: 'chat-a',
            sourceMessageId: 42,
            targetThreadId: 'story-thread-a',
            theaterId: 'story-a',
            sourceTimestamp: 123456,
        });
        expect(result.deliveryId).toBe('story-chat-sync:v1:chat_to_story:chat-a:42:story-thread-a');
        expect(result.storyChatSync).toEqual({
            version: 1,
            direction: 'chat_to_story',
            sourceThreadId: 'chat-a',
            sourceMessageId: 42,
            targetThreadId: 'story-thread-a',
            theaterId: 'story-a',
            sourceTimestamp: 123456,
        });
    });
});
