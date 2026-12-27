import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./dateAnalytics', () => ({
    trackDateGeneration: vi.fn(),
}));

import { MeetingGeneration } from './meetingGeneration';
import { trackDateGeneration } from './dateAnalytics';

afterEach(() => vi.clearAllMocks());

describe('MeetingGeneration abort lifecycle', () => {
    it('records a user stop once and makes the generation signal aborted', () => {
        const generation = new MeetingGeneration('剧情见面生成');

        expect(generation.stop('停止')).toBe(true);
        expect(generation.signal.aborted).toBe(true);
        expect(generation.stop('退出')).toBe(false);
        expect(trackDateGeneration).toHaveBeenCalledTimes(1);
        expect(trackDateGeneration).toHaveBeenCalledWith('剧情见面生成', '停止');
    });

    it('stops waiting immediately even when the underlying request never settles', async () => {
        const generation = new MeetingGeneration('剧情见面生成');
        const pendingRequest = new Promise<string>(() => undefined);
        const waiting = generation.wait(pendingRequest);

        expect(generation.stop('停止')).toBe(true);
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('does not allow a completed generation to be stopped afterward', () => {
        const generation = new MeetingGeneration('剧情见面生成');

        generation.finish(true);

        expect(generation.stop('停止')).toBe(false);
        expect(generation.signal.aborted).toBe(false);
        expect(trackDateGeneration).toHaveBeenCalledTimes(1);
        expect(trackDateGeneration).toHaveBeenCalledWith('剧情见面生成', true);
    });

    it('does not let finish turn an aborted generation into success', () => {
        const generation = new MeetingGeneration('剧情见面生成');
        generation.stop('退出');

        expect(() => generation.finish(true)).toThrow();
        expect(trackDateGeneration).toHaveBeenCalledTimes(1);
        expect(trackDateGeneration).toHaveBeenCalledWith('剧情见面生成', '退出');
    });
});
