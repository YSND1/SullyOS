/**
 * Audience projection for user-authored Story Theater instructions.
 *
 * User instructions are meta-level writing directives, not in-world evidence.
 * This resolver controls which generation request may receive the directive.
 * Missing legacy metadata preserves the historical all-participants behavior;
 * malformed explicit metadata fails closed.
 */

export type StoryInstructionAudience =
    | 'all_participants'
    | 'selected_participants'
    | 'director_only';

export type StoryInstructionTarget =
    | { kind: 'actor'; characterId: string }
    | { kind: 'director' }
    | { kind: 'public_scene' };

export interface StoryInstructionAudienceMetadata {
    theaterInstructionAudience?: unknown;
    theaterInstructionRecipientCharacterIds?: unknown;
    theaterInstructionPolicyVersion?: unknown;
}

export interface StoryInstructionAudienceDecision {
    allowed: boolean;
    audience: StoryInstructionAudience | 'legacy_all' | 'invalid';
    reason:
        | 'legacy_compatibility'
        | 'all_participants'
        | 'selected_recipient'
        | 'director_only'
        | 'not_selected'
        | 'invalid_audience'
        | 'missing_recipients'
        | 'invalid_recipients'
        | 'unknown_target';
}

const nonEmpty = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length > 0;

/**
 * Resolve a single instruction's audience before constructing any actor or director
 * prompt. The participant list is an allow-list, not evidence of in-world knowledge.
 */
export function resolveStoryInstructionAudience(
    metadata: StoryInstructionAudienceMetadata | undefined,
    target: StoryInstructionTarget,
    participantCharacterIds: readonly string[],
): StoryInstructionAudienceDecision {
    const rawAudience = metadata?.theaterInstructionAudience;
    const rawPolicyVersion = metadata?.theaterInstructionPolicyVersion;
    if (rawPolicyVersion !== undefined && rawPolicyVersion !== 1) {
        return { allowed: false, audience: 'invalid', reason: 'invalid_audience' };
    }

    // Existing user turns had no audience selector and were shown as meta-level
    // instructions to all participants. Preserve that behavior explicitly as legacy.
    if (rawAudience === undefined) {
        if (rawPolicyVersion !== undefined) {
            return { allowed: false, audience: 'invalid', reason: 'invalid_audience' };
        }
        return target.kind === 'actor' && nonEmpty(target.characterId)
            && participantCharacterIds.includes(target.characterId)
            ? { allowed: true, audience: 'legacy_all', reason: 'legacy_compatibility' }
            : target.kind === 'director' || target.kind === 'public_scene'
                ? { allowed: true, audience: 'legacy_all', reason: 'legacy_compatibility' }
                : { allowed: false, audience: 'legacy_all', reason: 'unknown_target' };
    }

    if (rawAudience !== 'all_participants'
        && rawAudience !== 'selected_participants'
        && rawAudience !== 'director_only') {
        return { allowed: false, audience: 'invalid', reason: 'invalid_audience' };
    }

    if (rawAudience === 'all_participants') {
        if (target.kind === 'director' || target.kind === 'public_scene') {
            return { allowed: true, audience: rawAudience, reason: 'all_participants' };
        }
        return nonEmpty(target.characterId) && participantCharacterIds.includes(target.characterId)
            ? { allowed: true, audience: rawAudience, reason: 'all_participants' }
            : { allowed: false, audience: rawAudience, reason: 'unknown_target' };
    }

    if (rawAudience === 'director_only') {
        return target.kind === 'director'
            ? { allowed: true, audience: rawAudience, reason: 'director_only' }
            : { allowed: false, audience: rawAudience, reason: 'not_selected' };
    }

    const rawRecipients = metadata?.theaterInstructionRecipientCharacterIds;
    if (!Array.isArray(rawRecipients) || rawRecipients.length === 0) {
        return { allowed: false, audience: rawAudience, reason: 'missing_recipients' };
    }
    if (rawRecipients.some(id => !nonEmpty(id) || !participantCharacterIds.includes(id))
        || new Set(rawRecipients).size !== rawRecipients.length) {
        return { allowed: false, audience: rawAudience, reason: 'invalid_recipients' };
    }
    const recipients = new Set(rawRecipients as string[]);
    if (target.kind !== 'actor') {
        return { allowed: false, audience: rawAudience, reason: 'not_selected' };
    }
    if (!nonEmpty(target.characterId) || !participantCharacterIds.includes(target.characterId)) {
        return { allowed: false, audience: rawAudience, reason: 'unknown_target' };
    }
    return recipients.has(target.characterId)
        ? { allowed: true, audience: rawAudience, reason: 'selected_recipient' }
        : { allowed: false, audience: rawAudience, reason: 'not_selected' };
}

/** User instructions remain meta-level and must never create a knowledge stamp. */
export function buildStoryInstructionAudienceProjection(
    content: string,
    metadata: StoryInstructionAudienceMetadata | undefined,
    target: StoryInstructionTarget,
    participantCharacterIds: readonly string[],
): { content: string; decision: StoryInstructionAudienceDecision } | undefined {
    const decision = resolveStoryInstructionAudience(metadata, target, participantCharacterIds);
    if (!decision.allowed) return undefined;
    return { content, decision };
}
