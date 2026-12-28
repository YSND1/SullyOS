import { describe, expect, it } from 'vitest';
import type { CharacterProfile, MountedWorldbook } from '../types';
import {
    selectSharedStoryTheaterWorldbooks,
    selectStoryTheaterWorldbooksForPrompt,
} from './storyTheater';

const book = (id: string, content: string): MountedWorldbook => ({
    id,
    title: id,
    content,
} as MountedWorldbook);

const actor = (id: string, mountedWorldbooks: MountedWorldbook[]): CharacterProfile => ({
    id,
    name: id,
    mountedWorldbooks,
} as CharacterProfile);

describe('Story Theater worldbook isolation', () => {
    it('keeps owner-only books in that actor request and shares only exact common books with the director', () => {
        const common = book('common', 'shared lore');
        const privateA = book('private-a', 'A-only secret');
        const privateB = book('private-b', 'B-only secret');
        const a = actor('a', [common, privateA]);
        const b = actor('b', [book('common', 'shared lore'), privateB]);
        const owners = [a, b];
        const selected = ['common', 'private-a', 'private-b'];

        const shared = selectSharedStoryTheaterWorldbooks(owners, selected);
        expect(shared.map(item => item.id)).toEqual(['common']);
        expect(selectStoryTheaterWorldbooksForPrompt(owners, shared, 'a', selected).map(item => item.id))
            .toEqual(['common', 'private-a']);
        expect(selectStoryTheaterWorldbooksForPrompt(owners, shared, 'b', selected).map(item => item.id))
            .toEqual(['common', 'private-b']);
        expect(selectStoryTheaterWorldbooksForPrompt(owners, shared, undefined, selected).map(item => item.id))
            .toEqual(['common']);
    });

    it('does not share a same-ID book when the contents differ', () => {
        const a = actor('a', [book('common', 'version A')]);
        const b = actor('b', [book('common', 'version B')]);
        expect(selectSharedStoryTheaterWorldbooks([a, b], ['common'])).toEqual([]);
    });

    it('does not inject unselected private books into a character prompt', () => {
        const privateBook = book('private-a', 'private');
        const a = actor('a', [privateBook]);
        expect(selectStoryTheaterWorldbooksForPrompt([a], [], 'a', [])).toEqual([]);
    });
});
