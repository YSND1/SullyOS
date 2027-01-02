import { describe, expect, it, vi } from 'vitest';
import { runRoundRobinPipeline } from './roundRobinRunner';

describe('shared Round-Robin pipeline', () => {
    it('keeps member contexts private from orchestration and gives callbacks only their own context', async () => {
        const orchestrate = vi.fn(async (drafts: Array<{ id: string; text: string }>) => ({
            timeline: drafts.map(draft => draft.text),
            callbacks: [{ memberId: 'a' }],
        }));
        const applyCallback = vi.fn(async (timeline: string[], callback: { memberId: string }, ownContext: { secret: string }) => [
            ...timeline,
            `callback:${callback.memberId}:${ownContext.secret}`,
        ]);
        const dispatch = vi.fn(async () => undefined);

        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }, { id: 'b' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ secret: `private-${member.id}` }),
            requestDraft: async (member, context) => ({ id: member.id, text: context.secret }),
            fallbackTimeline: drafts => drafts.map(draft => draft.text),
            orchestrate,
            applyCallback,
            getCallbackMemberId: callback => callback.memberId,
            dispatch,
        });

        expect(orchestrate).toHaveBeenCalledWith([
            { id: 'a', text: 'private-a' },
            { id: 'b', text: 'private-b' },
        ]);
        expect(applyCallback).toHaveBeenCalledTimes(1);
        expect(applyCallback).toHaveBeenCalledWith(['private-a', 'private-b'], { memberId: 'a' }, { secret: 'private-a' });
        expect(result.timeline).toEqual(['private-a', 'private-b', 'callback:a:private-a']);
        expect(dispatch).toHaveBeenCalledWith(result.timeline, result.drafts);
        expect(result).not.toHaveProperty('contexts');
    });

    it('falls back when one speaker draft fails and skips callbacks for speakers without a prepared context', async () => {
        const applyCallback = vi.fn(async (timeline: string[], callback: { memberId: string }, context: { secret: string }) => [
            ...timeline, `callback:${callback.memberId}:${context.secret}`,
        ]);
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }, { id: 'b' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ secret: `private-${member.id}` }),
            requestDraft: async member => {
                if (member.id === 'b') throw new Error('offline');
                return { memberId: member.id, kind: 'say' as const };
            },
            onDraftError: member => ({ memberId: member.id, kind: 'skip' as const }),
            fallbackTimeline: drafts => drafts.map(draft => draft.memberId),
            orchestrate: async () => ({ timeline: ['planned'], callbacks: [{ memberId: 'b' }, { memberId: 'a' }] }),
            getCallbackMemberId: callback => callback.memberId,
            applyCallback,
        });
        expect(result.drafts.map(draft => draft.kind)).toEqual(['say', 'skip']);
        expect(applyCallback).toHaveBeenCalledTimes(1);
        expect(applyCallback).toHaveBeenCalledWith(['planned'], { memberId: 'a' }, { secret: 'private-a' });
    });

    it('notifies when every private draft is ready before orchestration and dispatch', async () => {
        const events: string[] = [];
        const onDraftsReady = vi.fn((drafts: string[]) => {
            expect(drafts).toEqual(['draft-a', 'draft-b']);
            events.push('drafts-ready');
        });
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }, { id: 'b' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ secret: `private-${member.id}` }),
            requestDraft: async (_member, context) => `draft-${context.secret.slice(-1)}`,
            onDraftsReady,
            fallbackTimeline: drafts => drafts,
            orchestrate: async drafts => {
                events.push('orchestrate');
                return { timeline: drafts, callbacks: [] };
            },
            dispatch: async () => { events.push('dispatch'); },
        });
        expect(onDraftsReady).toHaveBeenCalledTimes(1);
        expect(result.timeline).toEqual(['draft-a', 'draft-b']);
        expect(events).toEqual(['drafts-ready', 'orchestrate', 'dispatch']);
    });

    it('uses the fallback timeline when orchestration fails', async () => {
        const onOrchestrationError = vi.fn((_error: unknown, _drafts: string[], fallbackTimeline: string[]) => ({ timeline: fallbackTimeline }));
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ id: member.id }),
            requestDraft: async member => member.id,
            fallbackTimeline: drafts => drafts.map(value => `fallback:${value}`),
            orchestrate: async () => { throw new Error('director unavailable'); },
            onOrchestrationError,
        });
        expect(result.timeline).toEqual(['fallback:a']);
        expect(onOrchestrationError).toHaveBeenCalledTimes(1);
    });

    it('logs orchestration failures when no error handler is configured', async () => {
        const error = new Error('director unavailable');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ id: member.id }),
            requestDraft: async member => member.id,
            fallbackTimeline: drafts => drafts.map(value => `fallback:${value}`),
            orchestrate: async () => { throw error; },
        });
        expect(result.timeline).toEqual(['fallback:a']);
        expect(warn).toHaveBeenCalledWith('[RoundRobin] orchestration failed; using fallback timeline', error);
        warn.mockRestore();
    });

    it('does not dispatch when aborted before dispatch', async () => {
        const controller = new AbortController();
        const dispatch = vi.fn(async () => undefined);
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }],
            getMemberId: member => member.id,
            prepareMember: async member => ({ id: member.id }),
            requestDraft: async member => member.id,
            fallbackTimeline: drafts => drafts,
            orchestrate: async drafts => {
                controller.abort();
                return { timeline: drafts, callbacks: [] };
            },
            dispatch,
            signal: controller.signal,
        });
        expect(result.aborted).toBe(true);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it('does not start a model request when cancellation happens during private context preparation', async () => {
        const controller = new AbortController();
        const requestDraft = vi.fn(async (member: { id: string }) => member.id);
        const dispatch = vi.fn(async () => undefined);
        const result = await runRoundRobinPipeline({
            members: [{ id: 'a' }, { id: 'b' }],
            getMemberId: member => member.id,
            prepareMember: async member => {
                if (member.id === 'a') controller.abort();
                return { private: member.id };
            },
            requestDraft,
            onDraftError: member => ({ id: member.id, skipped: true }),
            fallbackTimeline: drafts => drafts,
            dispatch,
            signal: controller.signal,
        });
        expect(requestDraft).not.toHaveBeenCalled();
        expect(result.aborted).toBe(true);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it('rejects duplicate member IDs before preparing any private context', async () => {
        const prepareMember = vi.fn(async (member: { id: string }) => ({ id: member.id }));
        await expect(runRoundRobinPipeline({
            members: [{ id: 'same' }, { id: 'same' }],
            getMemberId: member => member.id,
            prepareMember,
            requestDraft: async member => member.id,
            fallbackTimeline: drafts => drafts,
        })).rejects.toThrow('unique');
        expect(prepareMember).not.toHaveBeenCalled();
    });
});
