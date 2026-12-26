import { describe, expect, it } from 'vitest';
import { matchesAllSearchTerms } from './storyTextSearch';

describe('matchesAllSearchTerms', () => {
    it('requires every query term and permits matches anywhere in the searchable text', () => {
        expect(matchesAllSearchTerms('白塔入口规则\n谢寻确认离开许可\n北境', '白塔 谢寻')).toBe(true);
        expect(matchesAllSearchTerms('白塔入口规则 谢寻确认离开许可', '白塔 许可')).toBe(true);
        expect(matchesAllSearchTerms('白塔入口规则 谢寻确认离开许可', '白塔 不存在')).toBe(false);
    });

    it('is case-insensitive and handles multiple whitespace separators', () => {
        expect(matchesAllSearchTerms('North Gate and White Tower', 'north  WHITE')).toBe(true);
        expect(matchesAllSearchTerms('白塔入口', '白塔　入口')).toBe(true);
    });

    it('treats an empty query as an unfiltered match', () => {
        expect(matchesAllSearchTerms('anything', '')).toBe(true);
        expect(matchesAllSearchTerms('anything', '   ')).toBe(true);
    });
});
