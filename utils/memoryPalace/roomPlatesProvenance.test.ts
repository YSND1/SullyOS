import { describe, expect, it } from 'vitest';
import { normalizeExtraMaterialWithSources } from './roomPlates';

describe('normalizeExtraMaterialWithSources', () => {
    it('keeps source IDs aligned when blank extra material lines are filtered', () => {
        const result = normalizeExtraMaterialWithSources(
            ['  第一条事实  ', '   ', '第三条事实'],
            [['source-a'], ['source-blank'], ['source-c', 'source-c']],
        );
        expect(result).toEqual({
            lines: ['第一条事实', '第三条事实'],
            sourceMemoryIdsByLine: [['source-a'], ['source-c']],
        });
    });

    it('keeps missing provenance explicitly empty and truncates text with its source pair', () => {
        const result = normalizeExtraMaterialWithSources(
            ['x'.repeat(400), '第二条'],
            [['source-long']],
        );
        expect(result.lines[0]).toHaveLength(320);
        expect(result.sourceMemoryIdsByLine).toEqual([['source-long'], []]);
    });
});
