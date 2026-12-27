/**
 * Shared orchestration shell for independent-speaker Round-Robin generation.
 *
 * Each member gets a private context and draft request. The orchestrator receives
 * drafts only (never the context map); callbacks and dispatch may use the member
 * context map to keep each follow-up scoped to its own speaker.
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
    fallbackTimeline: (drafts: TDraft[]) => TTimeline;
    /** Receives drafts only. Do not pass private member contexts into this callback. */
    orchestrate?: (drafts: TDraft[]) => Promise<RoundRobinPlan<TTimeline, TCallback>>;
    onOrchestrationError?: (
        error: unknown,
        drafts: TDraft[],
        fallbackTimeline: TTimeline,
    ) => Promise<Partial<RoundRobinPlan<TTimeline, TCallback>> | void> | Partial<RoundRobinPlan<TTimeline, TCallback>> | void;
    /** Runs callbacks in the caller's chosen order; contexts are keyed by getMemberId. */
    applyCallbacks?: (
        timeline: TTimeline,
        callbacks: TCallback[],
        contexts: ReadonlyMap<string, TContext>,
    ) => Promise<TTimeline>;
    /** Dispatch is intentionally caller-owned so each app keeps its native persistence path. */
    dispatch?: (
        timeline: TTimeline,
        drafts: TDraft[],
        contexts: ReadonlyMap<string, TContext>,
    ) => Promise<void>;
    signal?: AbortSignal;
}

export interface RoundRobinPipelineResult<TDraft, TTimeline, TCallback, TContext> {
    drafts: TDraft[];
    timeline: TTimeline;
    callbacks: TCallback[];
    contexts: ReadonlyMap<string, TContext>;
    aborted: boolean;
}

export async function runRoundRobinPipeline<TMember, TContext, TDraft, TTimeline, TCallback>(
    options: RoundRobinPipelineOptions<TMember, TContext, TDraft, TTimeline, TCallback>,
): Promise<RoundRobinPipelineResult<TDraft, TTimeline, TCallback, TContext>> {
    const contexts = new Map<string, TContext>();
    const seenMemberIds = new Set<string>();
    for (const member of options.members) {
        const id = options.getMemberId(member).trim();
        if (!id || seenMemberIds.has(id)) throw new Error('Round-Robin member IDs must be non-empty and unique.');
        seenMemberIds.add(id);
    }

    const drafts = await Promise.all(options.members.map(async (member, index) => {
        try {
            const id = options.getMemberId(member);
            const context = await options.prepareMember(member, index);
            const draft = await options.requestDraft(member, context, index);
            contexts.set(id, context);
            return draft;
        } catch (error) {
            if (options.signal?.aborted) throw error;
            if (!options.onDraftError) throw error;
            return options.onDraftError(member, error, index);
        }
    }));

    let timeline = options.fallbackTimeline(drafts);
    let callbacks: TCallback[] = [];
    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, contexts, aborted: true };
    }

    if (options.orchestrate && contexts.size > 0) {
        try {
            const plan = await options.orchestrate(drafts);
            timeline = plan.timeline;
            callbacks = plan.callbacks;
        } catch (error) {
            if (options.signal?.aborted) {
                return { drafts, timeline, callbacks, contexts, aborted: true };
            }
            const fallback = await options.onOrchestrationError?.(error, drafts, timeline);
            if (fallback?.timeline !== undefined) timeline = fallback.timeline;
            if (fallback?.callbacks !== undefined) callbacks = fallback.callbacks;
        }
    }

    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, contexts, aborted: true };
    }
    if (options.applyCallbacks && callbacks.length > 0) {
        timeline = await options.applyCallbacks(timeline, callbacks, contexts);
    }
    if (options.signal?.aborted) {
        return { drafts, timeline, callbacks, contexts, aborted: true };
    }
    await options.dispatch?.(timeline, drafts, contexts);
    return { drafts, timeline, callbacks, contexts, aborted: !!options.signal?.aborted };
}
