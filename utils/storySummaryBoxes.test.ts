import { describe, expect, it } from 'vitest';
import type { StoryTheaterArchive } from '../types';
import { storySummaryBoxes } from './storySummaryBoxes';

describe('storySummaryBoxes conversion receipts', () => {
    it('exposes reviewed-event conversion receipts to generation identity locking', () => {
        const archive = {
            id: 'archive-reviewed',
            strategy: 'summary',
            fromMessageId: 10,
            toMessageId: 20,
            messageCount: 3,
            createdAt: 100,
            reviewItems: [{
                id: 'event-1',
                content: 'Reviewed event',
                storyDate: 'Day 1',
                memoryConversions: {
                    'actor-a': {
                        date: 'Day 1',
                        convertedAt: 110,
                        destination: 'palace',
                        memoryIds: ['memory-1'],
                        skipped: 0,
                    },
                },
            }],
        } as StoryTheaterArchive;

        const boxes = storySummaryBoxes([archive]);

        expect(boxes).toHaveLength(1);
        expect(Object.keys(boxes[0].memoryConversions || {})).toEqual(['actor-a']);
    });

    it('keeps archive-level conversion receipts visible when no review items exist', () => {
        const archive = {
            id: 'archive-direct',
            strategy: 'summary',
            fromMessageId: 1,
            toMessageId: 2,
            messageCount: 2,
            createdAt: 100,
            memoryConversions: {
                'actor-b': {
                    date: 'Day 2',
                    convertedAt: 120,
                    destination: 'neural',
                    memoryIds: ['memory-2'],
                    skipped: 0,
                },
            },
        } as StoryTheaterArchive;

        expect(Object.keys(storySummaryBoxes([archive])[0].memoryConversions || {})).toEqual(['actor-b']);
    });
});
