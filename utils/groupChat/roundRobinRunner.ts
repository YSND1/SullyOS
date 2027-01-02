/**
 * Shared orchestration shell for independent-speaker Round-Robin generation.
 *
 * Each member gets a private context and draft request. The orchestrator receives
 * drafts only (never the context map); each callback receives only its own speaker's
 * private context, while persistence remains caller-owned.
 */
export interface RoundRobinPlan<TTimeline, TCallback> {
    timeline: TTimeline;
    callbacks: TCallback[];
}

export interface RoundRobinPipelineOptions<TMember, TContext, TDraft, TTimeline, TCallback> {
    members: readonly TMember[];
    getMemberId: (member: TMember) => string;
    prepareMember: (member: TMember, index: number) => Promise<TContext>;
    requestDraft: (member: TMember, context: TContext, index: number) => Promise<TDraft>;
    onDraftError?: (member: TMember, error: unknown, index: number) => Promise<TDraft> | TDraft;
    /** Called after every member draft is ready, before orchestration or dispatch. Receives drafts only. */
    onDraftsReady?: (drafts: TDraft[]) => void;
    fallbackTimeline: (drafts: TDraft[]) => TTimeline;
    /** Receives drafts only. Do not pass private member contexts into this callback. */
    orchestrate?: (drafts: TDraft[]) => Promise<RoundRobinPlan<TTimeline, TCallback>>;
    onOrchestrationError?: (
        error: unknown,
        drafts: TDraft[],
        fallbackTimeline: TTimeline,
    ) => Promise<Partial<RoundRobinPlan<TTimeline, TCallback>> | void> | Partial<RoundRobinPlan<TTimeline, TCallback>> | void;
    /** Resolve one callback's speaker so only that speaker's private context is supplied. */
    getCallbackMemberId?: (callback: TCallback) => string;
    applyCallback?: (timeline: TTimeline, callback: TCallback, ownContext: TContext) => Promise<TTimeline>;
    /** Dispatch is intentionally caller-owned so each app keeps its native persistence path. */
    dispatch?: (timeline: TTimeline, drafts: TDraft[]) => Promise<void>;
    signal?: AbortSignal;
}

export interface RoundRobinPipelineResult<TDraft, TTimeline, TCallback> {
    drafts: TDraft[];
    timeline: TTimeline;
    callbacks: TCallback[];
    aborted: boolean;
}

export async function runRoundRobinPipeline<TMember, TContext, TDraft, TTimeline, TCallback>(
    options: RoundRobinPipelineOptions<TMember, TContext, TDraft, TTimeline, TCallback>,
): Promise<RoundRobinPipelineResult<TDraft, TTimeline, TCallback>> {
    const contexts = new Map<string, TContext>();
    const seenMemberIds = new Set<string>();
    for (const member of options.members) {
        const id = options.getMemberId(member).trim();
        if (!id || seenMemberIds.has(id)) throw new Error('Round-Robin member IDs must be non-empty and unique.');
        seenMemberIds.add(id);
    }

    let drafts: TDraft[];
    try {
        drafts = await Promise.all(options.members.map(async (member, index) => {
            try {
                const id = options.getMemberId(member).trim();
                const context = await options.prepareMember(member, index);
                // Preparation can await memory / worldbook reads. If the user stops the
                // round during that work, do not start a fresh model request afterwards.
                if (options.signal?.aborted) {
                    const aborted = new Error('Round-Robin generation aborted before draft request.');
                    aborted.name = 'AbortError';
                    throw aborted;
                }
                const draft = await options.requestDraft(member, context, index);
                contexts.set(id, context);
                return draft;
            } catch (error) {
                if (options.signal?.aborted) throw error;
                if (!options.onDraftError) throw error;
                return options.onDraftError(member, error, index);
            }
        }));
    } catch (error) {
        if (!options.signal?.aborted) throw error;
        return { drafts: [], timeline: options.fallbackTimeline([]), callbacks: [], aborted: true };
    }

    options.onDraftsReady?.(drafts);

    let timeline = options.fallbackTimeline(drafts);
    let callbacks: TCallback[] = [];
    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, aborted: true };
    }

    if (options.orchestrate && contexts.size > 0) {
        try {
            const plan = await options.orchestrate(drafts);
            timeline = plan.timeline;
            callbacks = plan.callbacks;
        } catch (error) {
            if (options.signal?.aborted) {
                return { drafts, timeline, callbacks, aborted: true };
            }
            if (options.onOrchestrationError) {
                const fallback = await options.onOrchestrationError(error, drafts, timeline);
                if (fallback?.timeline !== undefined) timeline = fallback.timeline;
                if (fallback?.callbacks !== undefined) callbacks = fallback.callbacks;
            } else {
                console.warn('[RoundRobin] orchestration failed; using fallback timeline', error);
            }
        }
    }

    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, aborted: true };
    }
    const getCallbackMemberId = options.getCallbackMemberId;
    const applyCallback = options.applyCallback;
    if (callbacks.length > 0 && (!applyCallback || !getCallbackMemberId)) {
        throw new Error('Round-Robin callbacks require both getCallbackMemberId and applyCallback.');
    }
    if (applyCallback && getCallbackMemberId && callbacks.length > 0) {
        for (const callback of callbacks) {
            if (options.signal?.aborted) break;
            const context = contexts.get(getCallbackMemberId(callback).trim());
            if (!context) continue;
            timeline = await applyCallback(timeline, callback, context);
        }
    }
    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, aborted: true };
    }
    await options.dispatch?.(timeline, drafts);
    return { drafts, timeline, callbacks, aborted: !!options.signal?.aborted };
}
