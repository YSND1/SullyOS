// PR regression coverage is intentionally kept beside the resolver contract.
import { describe, expect, it } from 'vitest';
import {
    buildStoryInstructionAudienceProjection,
    resolveStoryInstructionAudience,
} from './storyTheaterInstructionAudience';

const participants = ['actor-a', 'actor-b'];

describe('Story Theater user instruction audience projection', () => {
    it('preserves legacy all-participant visibility for old user turns', () => {
        expect(resolveStoryInstructionAudience(undefined, { kind: 'actor', characterId: 'actor-a' }, participants).allowed).toBe(true);
        expect(resolveStoryInstructionAudience(undefined, { kind: 'actor', characterId: 'actor-b' }, participants).allowed).toBe(true);
        expect(resolveStoryInstructionAudience(undefined, { kind: 'director' }, participants).allowed).toBe(true);
    });

    it('exposes an all-participant instruction to actors and director', () => {
        const metadata = { theaterInstructionAudience: 'all_participants' };
        for (const target of [
            { kind: 'actor' as const, characterId: 'actor-a' },
            { kind: 'actor' as const, characterId: 'actor-b' },
            { kind: 'director' as const },
        ]) expect(resolveStoryInstructionAudience(metadata, target, participants).allowed).toBe(true);
    });

    it('exposes selected-participant instructions only to named actors', () => {
        const metadata = {
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a'],
        };
        expect(resolveStoryInstructionAudience(metadata, { kind: 'actor', characterId: 'actor-a' }, participants).allowed).toBe(true);
        expect(resolveStoryInstructionAudience(metadata, { kind: 'actor', characterId: 'actor-b' }, participants).allowed).toBe(false);
        expect(resolveStoryInstructionAudience(metadata, { kind: 'director' }, participants).allowed).toBe(false);
    });

    it('fails closed for selected audience with missing or empty recipients', () => {
        for (const ids of [undefined, [], null]) {
            expect(resolveStoryInstructionAudience({
                theaterInstructionAudience: 'selected_participants',
                theaterInstructionRecipientCharacterIds: ids,
            }, { kind: 'actor', characterId: 'actor-a' }, participants)).toMatchObject({
                allowed: false, reason: 'missing_recipients',
            });
        }
    });

    it('fails closed when a recipient is not in the current participant allow-list', () => {
        expect(resolveStoryInstructionAudience({
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a', 'not-in-cast'],
        }, { kind: 'actor', characterId: 'actor-a' }, participants)).toMatchObject({
            allowed: false, reason: 'invalid_recipients',
        });
    });

    it('does not infer audience from the cast roster for malformed metadata', () => {
        expect(resolveStoryInstructionAudience({
            theaterInstructionAudience: 'everyone',
            theaterInstructionRecipientCharacterIds: participants,
        }, { kind: 'actor', characterId: 'actor-a' }, participants)).toMatchObject({
            allowed: false, audience: 'invalid', reason: 'invalid_audience',
        });
    });

    it('supports director-only instructions without exposing them to actors', () => {
        const metadata = { theaterInstructionAudience: 'director_only' };
        expect(resolveStoryInstructionAudience(metadata, { kind: 'director' }, participants).allowed).toBe(true);
        expect(resolveStoryInstructionAudience(metadata, { kind: 'actor', characterId: 'actor-a' }, participants).allowed).toBe(false);
    });

    it('does not expose instructions to non-participant actor IDs', () => {
        expect(resolveStoryInstructionAudience(
            { theaterInstructionAudience: 'all_participants' },
            { kind: 'actor', characterId: 'actor-c' },
            participants,
        )).toMatchObject({ allowed: false, reason: 'unknown_target' });
    });

    it('fails closed for unknown policy versions, incomplete explicit metadata and duplicate recipients', () => {
        expect(resolveStoryInstructionAudience({
            theaterInstructionPolicyVersion: 2,
            theaterInstructionAudience: 'all_participants',
        }, { kind: 'director' }, participants).allowed).toBe(false);
        expect(resolveStoryInstructionAudience({
            theaterInstructionPolicyVersion: 1,
        }, { kind: 'director' }, participants).allowed).toBe(false);
        expect(resolveStoryInstructionAudience({
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a', 'actor-a'],
        }, { kind: 'actor', characterId: 'actor-a' }, participants).allowed).toBe(false);
    });

    it('keeps director-only and selected instructions out of shared-scene projections', () => {
        const selected = {
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a'],
        };
        const directorOnly = { theaterInstructionAudience: 'director_only' };
        const allParticipants = { theaterInstructionAudience: 'all_participants' };
        expect(resolveStoryInstructionAudience(selected, { kind: 'public_scene' }, participants).allowed).toBe(false);
        expect(resolveStoryInstructionAudience(directorOnly, { kind: 'public_scene' }, participants).allowed).toBe(false);
        expect(resolveStoryInstructionAudience(allParticipants, { kind: 'public_scene' }, participants).allowed).toBe(true);
        expect(resolveStoryInstructionAudience(undefined, { kind: 'public_scene' }, participants).allowed).toBe(true);
    });

    it('returns no projection for a denied target and does not mutate source metadata', () => {
        const metadata = {
            theaterInstructionAudience: 'selected_participants',
            theaterInstructionRecipientCharacterIds: ['actor-a'],
        };
        const before = JSON.stringify(metadata);
        expect(buildStoryInstructionAudienceProjection(
            'private instruction', metadata, { kind: 'actor', characterId: 'actor-b' }, participants,
        )).toBeUndefined();
        expect(JSON.stringify(metadata)).toBe(before);
    });

    it('keeps projected text as meta-level payload; it does not mint epistemic facts', () => {
        const result = buildStoryInstructionAudienceProjection(
            '请让 A 暂时隐瞒消息。',
            { theaterInstructionAudience: 'selected_participants', theaterInstructionRecipientCharacterIds: ['actor-a'] },
            { kind: 'actor', characterId: 'actor-a' },
            participants,
        );
        expect(result?.content).toBe('请让 A 暂时隐瞒消息。');
        expect(result?.decision.reason).toBe('selected_recipient');
    });
});
