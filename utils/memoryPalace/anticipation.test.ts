import { describe, expect, it } from 'vitest';
import { isGeneralMemoryAnticipation } from './anticipation';

describe('anticipation provenance', () => {
    it('only admits explicitly general anticipations into ordinary recall', () => {
        expect(isGeneralMemoryAnticipation({ provenance: 'general' })).toBe(true);
        expect(isGeneralMemoryAnticipation({ provenance: 'story' })).toBe(false);
        expect(isGeneralMemoryAnticipation({ provenance: 'legacy_unclassified' })).toBe(false);
        expect(isGeneralMemoryAnticipation({})).toBe(false);
    });
});
