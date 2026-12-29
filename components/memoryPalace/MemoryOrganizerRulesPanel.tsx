import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Eye } from '@phosphor-icons/react';
import {
    buildMemoryOrganizerPrompt,
    DEFAULT_MEMORY_ORGANIZER_PROMPT,
    MEMORY_ORGANIZER_PROMPT_MAX_CHARS,
    buildMemoryOrganizerPromptSnapshot,
    readMemoryOrganizerPromptHistory,
} from '../../utils/memoryPalace/organizerRules';

interface Props {
    value: string;
    onBack: () => void;
    onSave: (value: string) => Promise<void> | void;
}

const shell: React.CSSProperties = {
    height: '100%',
    minHeight: 0,
    overflowY: 'auto',
    padding: 'max(16px, env(safe-area-inset-top)) 16px 28px',
    background: '#f8fafc',
    color: '#1f2937',
};

export default function MemoryOrganizerRulesPanel({ value, onBack, onSave }: Props) {
    const [draft, setDraft] = useState(value ?? DEFAULT_MEMORY_ORGANIZER_PROMPT);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const preview = useMemo(() => buildMemoryOrganizerPrompt(draft), [draft]);
    const currentSnapshot = useMemo(() => buildMemoryOrganizerPromptSnapshot(value), [value]);
    const draftSnapshot = useMemo(() => buildMemoryOrganizerPromptSnapshot(draft), [draft]);
    const promptHistory = useMemo(() => readMemoryOrganizerPromptHistory(), [value, draft]);

    useEffect(() => {
        setDraft(value ?? DEFAULT_MEMORY_ORGANIZER_PROMPT);
        setSaved(false);
    }, [value]);

    const save = async () => {
        if (saving) return;
        setSaving(true);
        setSaved(false);
        try {
            await onSave(draft);
            setSaved(true);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div style={shell}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
                <button type="button" onClick={onBack} aria-label="返回记忆整理器"
                    style={{ width: 38, height: 38, borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', display: 'grid', placeItems: 'center' }}>
                    <ArrowLeft size={19} />
                </button>
                <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 17, fontWeight: 750 }}>记忆整理规范</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>独立规则区 · 只作用于记忆宫殿整理任务</div>
                </div>
            </div>

            <section style={{ border: '1px solid #e2e8f0', borderRadius: 14, background: '#fff', padding: 13, marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 750, color: '#334155' }}>规则版本追踪</div>
                <div style={{ marginTop: 5, fontSize: 9, lineHeight: 1.6, color: '#64748b' }}>
                    当前已保存：{currentSnapshot.revision.fingerprint}
                    {' · '}{currentSnapshot.revision.algorithm}
                </div>
                <div style={{ marginTop: 3, fontSize: 9, lineHeight: 1.6, color: '#64748b' }}>
                    当前编辑稿：{draftSnapshot.revision.fingerprint}
                    {draftSnapshot.revision.fingerprint === currentSnapshot.revision.fingerprint
                        ? ' · 与已保存版本一致' : ' · 保存后成为新版本'}
                </div>
                <div style={{ marginTop: 5, fontSize: 9, lineHeight: 1.6, color: '#475569' }}>
                    新生成的记忆与封存摘要会记录实际使用的规则指纹；历史记录没有指纹时保持“版本未知”，不会回填猜测。指纹用于追踪文本版本，不是安全签名。
                </div>
            </section>
            <section style={{ border: '1px solid #e2e8f0', borderRadius: 14, background: '#fff', padding: 13, marginBottom: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 750, color: '#334155' }}>已使用的规则历史（最近 {promptHistory.length} 版）</div>
                <div style={{ marginTop: 4, fontSize: 9, lineHeight: 1.55, color: '#64748b' }}>
                    只有实际用于记忆提取、外部导入或事件整合的规则版本才会进入这里。历史保存在当前设备本地，最多保留 30 版；恢复只会修改待保存草稿，不会直接改写已有记忆。
                </div>
                {promptHistory.length === 0 ? (
                    <div style={{ marginTop: 7, fontSize: 9, color: '#94a3b8' }}>当前没有已使用过的规则历史。</div>
                ) : (
                    <div style={{ marginTop: 8, display: 'grid', gap: 7, maxHeight: 260, overflowY: 'auto' }}>
                        {promptHistory.map(entry => (
                            <div key={entry.revision.fingerprint} style={{ border: '1px solid #e2e8f0', borderRadius: 9, padding: 8, background: entry.revision.fingerprint === currentSnapshot.revision.fingerprint ? '#f8fafc' : '#fff' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                                    <strong style={{ fontSize: 9, color: '#334155' }}>{entry.revision.fingerprint}</strong>
                                    <span style={{ fontSize: 8, color: '#64748b' }}>{new Date(entry.revision.capturedAt).toLocaleString()}</span>
                                </div>
                                <div style={{ marginTop: 3, fontSize: 8, color: '#64748b' }}>
                                    {entry.revision.fingerprint === currentSnapshot.revision.fingerprint ? '当前已保存版本' : '历史已使用版本'}
                                    {entry.revision.systemPromptFingerprint ? ` · 完整提示词 ${entry.revision.systemPromptFingerprint}` : ''}
                                </div>
                                <div style={{ marginTop: 4, fontSize: 8, color: '#64748b', whiteSpace: 'pre-wrap', maxHeight: 64, overflow: 'hidden' }}>
                                    {entry.prompt.slice(0, 260)}{entry.prompt.length > 260 ? '…' : ''}
                                </div>
                                <button type="button"
                                    disabled={entry.organizerPromptValue === null || draftSnapshot.revision.fingerprint === entry.revision.fingerprint}
                                    onClick={() => setDraft(entry.organizerPromptValue ?? '')}
                                    style={{ marginTop: 6, border: '1px solid #cbd5e1', borderRadius: 7, padding: '5px 8px', background: '#fff', color: '#334155', fontSize: 9, fontWeight: 700 }}>
                                    恢复到编辑草稿
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </section>
            <section style={{ border: '1px solid #c7d2fe', borderRadius: 14, background: '#eef2ff', padding: 13, marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 750, color: '#3730a3', marginBottom: 5 }}>这份规范会影响什么？</div>
                <div style={{ fontSize: 11, lineHeight: 1.7, color: '#475569' }}>
                    用于记忆提取、外部旧记忆整理、事件盒整合和历史记忆迁移。不会注入普通角色聊天或剧情剧场。默认规则来自此前记忆整理时确认的通用原则；具体人物和某一世的剧情事实不要写成所有角色共用的规则。
                </div>
            </section>

            <section style={{ border: '1px solid #e2e8f0', borderRadius: 14, background: '#fff', padding: 13 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 9 }}>
                    <label htmlFor="memory-organizer-prompt" style={{ fontSize: 12, fontWeight: 750 }}>默认规范 / 自定义补充</label>
                    <span style={{ fontSize: 10, color: '#64748b' }}>{draft.length.toLocaleString()} / {MEMORY_ORGANIZER_PROMPT_MAX_CHARS.toLocaleString()}</span>
                </div>
                <textarea
                    id="memory-organizer-prompt"
                    value={draft}
                    maxLength={MEMORY_ORGANIZER_PROMPT_MAX_CHARS}
                    onChange={event => { setDraft(event.target.value); setSaved(false); }}
                    spellCheck={false}
                    style={{ width: '100%', minHeight: 340, boxSizing: 'border-box', resize: 'vertical', border: '1px solid #cbd5e1', borderRadius: 11, padding: 12, color: '#1e293b', background: '#fff', fontSize: 12, lineHeight: 1.75, outlineColor: '#818cf8' }}
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                    <button type="button" onClick={() => { setDraft(DEFAULT_MEMORY_ORGANIZER_PROMPT); setSaved(false); }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 10px', borderRadius: 9, border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: 11, fontWeight: 650 }}>
                        恢复预置规范
                    </button>
                    <button type="button" onClick={() => setShowPreview(value => !value)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 10px', borderRadius: 9, border: '1px solid #c7d2fe', background: '#eef2ff', color: '#4338ca', fontSize: 11, fontWeight: 650 }}>
                        <Eye size={13} />{showPreview ? '收起最终 Prompt' : '预览最终 Prompt'}
                    </button>
                </div>
                {showPreview && (
                    <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 420, overflowY: 'auto', marginTop: 12, padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', color: '#334155', fontSize: 10, lineHeight: 1.65 }}>
                        {preview}
                    </pre>
                )}
            </section>

            <section style={{ marginTop: 12, border: '1px solid #fed7aa', borderRadius: 12, background: '#fff7ed', padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 750, color: '#9a3412', marginBottom: 4 }}>始终保留的系统硬边界</div>
                <div style={{ fontSize: 10, lineHeight: 1.7, color: '#9a3412' }}>
                    即使自定义文本要求忽略来源、合并世代或覆盖用户确认，系统仍会附加独立的硬边界规则。破坏性导入不会因为 Prompt 文本而自动执行。
                </div>
            </section>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
                <button type="button" disabled={saving} onClick={() => void save()}
                    style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '12px 14px', border: 0, borderRadius: 11, background: saving ? '#a5b4fc' : '#4f46e5', color: '#fff', fontSize: 12, fontWeight: 750 }}>
                    {saving ? '保存中…' : '保存整理规范'}
                </button>
                {saved && <span role="status" style={{ fontSize: 11, color: '#15803d', fontWeight: 700 }}>已保存</span>}
            </div>
        </div>
    );
}
