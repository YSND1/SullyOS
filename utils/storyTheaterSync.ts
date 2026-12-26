import type { Message } from '../types';

export type StoryChatSyncDirection = 'chat_to_story' | 'story_to_chat';

export interface StoryChatSyncMetadataInput {
    direction: StoryChatSyncDirection;
    sourceThreadId: string;
    sourceMessageId: number;
    targetThreadId: string;
    theaterId: string;
    sourceTimestamp: number;
}

/** Only plain text and user-supplied image floors have an unambiguous representation in both views. */
export const isStoryChatSyncSupported = (
    message: Pick<Message, 'role' | 'type'> & { metadata?: any },
): boolean => {
    if (message.metadata?.storyChatSync || (message.role !== 'user' && message.role !== 'assistant')) return false;
    if (message.type === 'text') return true;
    return message.role === 'user' && message.type === 'image';
};

export const createStoryChatSyncDeliveryId = (
    direction: StoryChatSyncDirection,
    sourceThreadId: string,
    sourceMessageId: number,
    targetThreadId: string,
): string => `story-chat-sync:v1:${direction}:${sourceThreadId}:${sourceMessageId}:${targetThreadId}`;

export const buildStoryChatSyncMetadata = (input: StoryChatSyncMetadataInput) => {
    const deliveryId = createStoryChatSyncDeliveryId(
        input.direction,
        input.sourceThreadId,
        input.sourceMessageId,
        input.targetThreadId,
    );
    return {
        deliveryId,
        storyChatSync: {
            version: 1,
            direction: input.direction,
            sourceThreadId: input.sourceThreadId,
            sourceMessageId: input.sourceMessageId,
            targetThreadId: input.targetThreadId,
            theaterId: input.theaterId,
            sourceTimestamp: input.sourceTimestamp,
        },
    };
}

export interface StoryChatSyncEventDetail {
    direction: StoryChatSyncDirection;
    sourceThreadId: string;
    sourceMessageId: number;
    targetThreadId: string;
    theaterId: string;
    targetCharId?: string;
}

export const STORY_THEATER_SYNC_EVENT = 'sullyos:story-theater-sync';

export const emitStoryChatSyncEvent = (detail: StoryChatSyncEventDetail): void => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent<StoryChatSyncEventDetail>(STORY_THEATER_SYNC_EVENT, { detail }));
};
