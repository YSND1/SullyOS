import { afterEach, describe, expect, it } from 'vitest';
import {
    DEFAULT_MEMORY_ORGANIZER_PROMPT,
    MEMORY_ORGANIZER_HARD_BOUNDARIES,
    MEMORY_ORGANIZER_PROMPT_MAX_CHARS,
    buildMemoryOrganizerPrompt,
    normalizeMemoryOrganizerPrompt,
    readMemoryOrganizerPrompt,
} from './organizerRules';

const original = localStorage.getItem('os_memory_palace_config');

afterEach(() => {
    if (original === null) localStorage.removeItem('os_memory_palace_config');
    else localStorage.setItem('os_memory_palace_config', original);
});

describe('Memory Organizer prompt rules', () => {
    it('provides a reusable default without hardcoding story-specific facts', () => {
        expect(DEFAULT_MEMORY_ORGANIZER_PROMPT).toContain('原文优先');
        expect(DEFAULT_MEMORY_ORGANIZER_PROMPT).toContain('Story、Generation、Branch');
        expect(DEFAULT_MEMORY_ORGANIZER_PROMPT).toContain('Recorded Time');
        expect(DEFAULT_MEMORY_ORGANIZER_PROMPT).not.toContain('苏予');
        expect(DEFAULT_MEMORY_ORGANIZER_PROMPT).not.toContain('谢寻');
    });

    it('keeps hard boundaries even when the user customizes the editable prompt', () => {
        const prompt = buildMemoryOrganizerPrompt('只保留我自己的整理补充。');
        expect(prompt).toContain('只保留我自己的整理补充。');
        expect(prompt).toContain(MEMORY_ORGANIZER_HARD_BOUNDARIES);
        expect(prompt).toContain('不得创造 sourceRefs');
        expect(prompt).toContain('任何破坏性导入');
    });

    it('uses the default when no stored custom prompt exists and reads a saved custom prompt', () => {
        localStorage.removeItem('os_memory_palace_config');
        expect(readMemoryOrganizerPrompt()).toContain(DEFAULT_MEMORY_ORGANIZER_PROMPT);

        localStorage.setItem('os_memory_palace_config', JSON.stringify({
            organizerPrompt: '本 Story 的补充：先核对这条事件的原文。',
        }));
        const prompt = readMemoryOrganizerPrompt();
        expect(prompt).toContain('本 Story 的补充：先核对这条事件的原文。');
        expect(prompt).toContain(MEMORY_ORGANIZER_HARD_BOUNDARIES);
    });

    it('preserves an intentional empty customization and safely caps input length', () => {
        expect(normalizeMemoryOrganizerPrompt('')).toBe('');
        expect(normalizeMemoryOrganizerPrompt('x'.repeat(MEMORY_ORGANIZER_PROMPT_MAX_CHARS + 1)))
            .toHaveLength(MEMORY_ORGANIZER_PROMPT_MAX_CHARS);
        expect(normalizeMemoryOrganizerPrompt(undefined)).toBe(DEFAULT_MEMORY_ORGANIZER_PROMPT);
    });
});
