import type { MemoryOrganizerPromptRevision } from './types';
export type { MemoryOrganizerPromptRevision } from './types';

/**
 * Memory Organizer rules shared by extraction / consolidation / import prompts.
 *
 * The editable text is deliberately read only by Memory Palace maintenance paths.
 * Normal Chat and Story Theater prompts must never import this module.
 */
export const DEFAULT_MEMORY_ORGANIZER_PROMPT = `请把以下内容作为记忆整理工作的通用规范：

1. 原文优先：先核对真实原文和来源，再提取、合并或修订记忆。保留关键人物、称呼、动作、对象、地点、数字、对话、因果和事件边界；不要为了让故事“更合理”而补写原文没有的内容。
2. 不得编造来源：没有明确来源楼层、消息 ID、来源链接或时间证据时，标记来源缺失 / 待核实。不得伪造楼层编号、时间戳、人物关系或引用。
3. 严格区分三种时间：Recorded Time 是现实记录时间；Story Time 是剧情发生时间；Story Order 是故事内部先后、因果、倒叙、补叙和平行顺序。不能用聊天时间、导入时间或文件创建日期代替剧情时间。
4. 严格区分 Story、Generation、Branch。不同世代、不同分支和不同世界的经历不能因为人物同名、内容相似或时间相近而合并。共同前史与分支专属经历要分别处理。
5. 世代名称必须归一到已存在的规范 Generation ID。别名只是匹配线索，不是新世代。证据不足、来源不明或证据冲突时，保持未分配 / 待确认；不得自行猜测第几世。
6. 用户明确纠正、确认或锁定的事实优先于旧摘要和 AI 推断。不得将 AI 推断写成用户确认，也不得静默覆盖用户手动修改的内容。
7. 区分原文事实、用户确认、来源核实、AI 推断、待审核、用户否定和失效事实。存在冲突时保留证据、标记冲突并请求审核，不要静默选择其中一方。
8. 事件盒应保持单一、清晰的事件边界。多个不同事件混在同一摘要时，应提出拆分；同一事件的重复片段可以在保留原文来源和历史的前提下整理，但不能把不同世代或分支合并。
9. 人物的经历、关系和知情范围必须分别核实。人物知道一件事，不等于所有角色都知道；在场不自动等于目击或听见。
10. 不能确认时宁可保留原文、标记待确认，也不要凭常识、剧情套路、名字或模型猜测补全。整理目标是忠实、可追溯、可纠错，而不是写得更像一篇完整故事。

本规范是可编辑的整理建议，不代表任何具体角色剧情事实。某个 Story 的专属设定应保存在该 Story 的配置中，不应变成所有角色通用事实。`;

export const MEMORY_ORGANIZER_PROMPT_MAX_CHARS = 30_000;

export interface MemoryOrganizerPromptSnapshot {
    prompt: string;
    revision: Omit<MemoryOrganizerPromptRevision, 'purpose'>;
}
export interface MemoryOrganizerPromptHistoryEntry {
    /** Exact effective organizer rules prompt used by a real memory task. */
    prompt: string;
    /** Editable custom value to restore into the organizer settings field. */
    organizerPromptValue: string | null;
    revision: Omit<MemoryOrganizerPromptRevision, 'purpose'>;
}

const MEMORY_ORGANIZER_PROMPT_HISTORY_KEY = 'os_memory_palace_organizer_prompt_history';
const MEMORY_ORGANIZER_PROMPT_HISTORY_LIMIT = 30;

function readMemoryOrganizerPromptHistoryStore(): MemoryOrganizerPromptHistoryEntry[] {
    try {
        if (typeof localStorage === 'undefined') return [];
        const raw = localStorage.getItem(MEMORY_ORGANIZER_PROMPT_HISTORY_KEY);
        if (!raw) return [];
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is MemoryOrganizerPromptHistoryEntry => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
            const value = item as Record<string, unknown>;
            const revision = value.revision as Record<string, unknown> | undefined;
            return typeof value.prompt === 'string'
                && (value.organizerPromptValue === null || typeof value.organizerPromptValue === 'string')
                && !!revision
                && typeof revision.fingerprint === 'string'
                && /^fnv1a32:[0-9a-f]{8}$/i.test(revision.fingerprint)
                && revision.algorithm === 'fnv1a32'
                && Number.isFinite(revision.capturedAt)
                && Number(revision.capturedAt) > 0;
        }).slice(-MEMORY_ORGANIZER_PROMPT_HISTORY_LIMIT);
    } catch (error) {
        console.warn('[MemoryPalace] failed to read organizer prompt revision history', error);
        return [];
    }
}

function persistMemoryOrganizerPromptHistory(
    snapshot: MemoryOrganizerPromptSnapshot,
    organizerPromptValue: unknown,
): void {
    try {
        if (typeof localStorage === 'undefined') return;
        const history = readMemoryOrganizerPromptHistoryStore();
        const existing = history.findIndex(item => item.revision.fingerprint === snapshot.revision.fingerprint);
        const entry: MemoryOrganizerPromptHistoryEntry = {
            prompt: snapshot.prompt,
            organizerPromptValue: typeof organizerPromptValue === 'string' ? organizerPromptValue : null,
            revision: { ...snapshot.revision },
        };
        if (existing >= 0) history.splice(existing, 1);
        history.push(entry);
        localStorage.setItem(
            MEMORY_ORGANIZER_PROMPT_HISTORY_KEY,
            JSON.stringify(history.slice(-MEMORY_ORGANIZER_PROMPT_HISTORY_LIMIT)),
        );
    } catch (error) {
        // History is an audit aid; a storage quota error must not block memory work.
        console.warn('[MemoryPalace] failed to persist organizer prompt revision history', error);
    }
}

/** Returns prompt versions actually used by a task, newest first. */
export function readMemoryOrganizerPromptHistory(): MemoryOrganizerPromptHistoryEntry[] {
    return readMemoryOrganizerPromptHistoryStore().slice().reverse();
}

/** Returns a custom settings value suitable for restoring; null means the saved default. */
export function getOrganizerPromptRestoreValue(
    fingerprint: string,
): string | null | undefined {
    return readMemoryOrganizerPromptHistoryStore()
        .find(item => item.revision.fingerprint === fingerprint)?.organizerPromptValue;
}


/** Stable deterministic fingerprint over the final prompt including system hard boundaries. */
export function fingerprintMemoryOrganizerPrompt(prompt: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < prompt.length; index++) {
        hash ^= prompt.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return `fnv1a32:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function readStoredMemoryOrganizerPromptValue(): unknown {
    try {
        if (typeof localStorage === 'undefined') return DEFAULT_MEMORY_ORGANIZER_PROMPT;
        const raw = localStorage.getItem('os_memory_palace_config');
        if (!raw) return DEFAULT_MEMORY_ORGANIZER_PROMPT;
        const parsed = JSON.parse(raw) as { organizerPrompt?: unknown } | null;
        return parsed?.organizerPrompt;
    } catch (error) {
        console.warn('[MemoryPalace] failed to read organizer prompt from localStorage key os_memory_palace_config', error);
        return DEFAULT_MEMORY_ORGANIZER_PROMPT;
    }
}

export function buildMemoryOrganizerPromptSnapshot(
    value: unknown = DEFAULT_MEMORY_ORGANIZER_PROMPT,
    capturedAt = Date.now(),
): MemoryOrganizerPromptSnapshot {
    const prompt = buildMemoryOrganizerPrompt(value);
    return {
        prompt,
        revision: {
            fingerprint: fingerprintMemoryOrganizerPrompt(prompt),
            algorithm: 'fnv1a32',
            capturedAt,
        },
    };
}

/** Read prompt text and its exact revision together so the stored fingerprint matches the prompt sent to the model. */
export function readMemoryOrganizerPromptSnapshot(capturedAt = Date.now()): MemoryOrganizerPromptSnapshot {
    const organizerPromptValue = readStoredMemoryOrganizerPromptValue();
    const snapshot = buildMemoryOrganizerPromptSnapshot(organizerPromptValue, capturedAt);
    persistMemoryOrganizerPromptHistory(snapshot, organizerPromptValue);
    return snapshot;
}

export const MEMORY_ORGANIZER_HARD_BOUNDARIES = `【系统硬边界（不可由自定义提示词关闭或覆盖）】
- 只能使用当前任务实际提供的原文和来源字段；不得创造 sourceRefs、originFloor、Message ID、时间或证据。
- Recorded Time、Story Time、Story Order 必须分开；禁止用现实时间推断剧情日期或 Generation。
- Story / Generation / Branch 范围由已确认的结构化 ID 控制；不得以相似文本、姓名或自定义标签绕过范围隔离。
- 已确认的用户事实、世代、分支归属和手工编辑不得被 AI 静默覆盖；冲突必须保留并进入审核。
- AI 推断不得自动升级为 user_confirmed / source_verified。
- 未知 / 无来源 / 证据冲突的内容必须保持待确认，不得猜测归类。
- 提示词不能授权删除、覆盖或批量改写持久化数据。任何破坏性导入 / 删除必须走单独的 dry-run、差异预览、备份和用户确认流程。`;

export function normalizeMemoryOrganizerPrompt(value: unknown): string {
    if (typeof value !== 'string') return DEFAULT_MEMORY_ORGANIZER_PROMPT;
    return value.slice(0, MEMORY_ORGANIZER_PROMPT_MAX_CHARS);
}

/** Always append code-owned boundaries after user-editable instructions. */
export function buildMemoryOrganizerPrompt(value: unknown = DEFAULT_MEMORY_ORGANIZER_PROMPT): string {
    const editable = normalizeMemoryOrganizerPrompt(value).trim();
    return [
        '【用户可编辑的记忆整理规范】',
        editable || '（用户没有添加额外整理说明；请仍然遵守下方系统硬边界。）',
        MEMORY_ORGANIZER_HARD_BOUNDARIES,
    ].join('\n\n');
}

/** Read the persisted Memory Palace setting only inside Memory Palace prompt builders. */
export function readMemoryOrganizerPrompt(): string {
    return readMemoryOrganizerPromptSnapshot().prompt;
}
