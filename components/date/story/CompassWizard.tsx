import React, { useMemo, useState } from 'react';
import { ArrowLeft, Compass, Sparkle, X } from '@phosphor-icons/react';
import type {
    StoryBranchAuthor,
    StoryBranchIdentityAuthor,
    StoryBranchMemoryMode,
    StoryBranchParticipantSetup,
    StoryBranchWorldConfig,
    StoryBranchWorldKind,
} from '../../../types';
import { BRANCH_WORLD_KIND_LABELS } from '../../../utils/storyBranchWorld';

interface ParticipantOption {
    id: string;
    name: string;
}
interface Props {
    promptText: string;
    defaultKind: StoryBranchWorldKind;
    participants: ParticipantOption[];
    onCancel: () => void;
    onCreate: (world: StoryBranchWorldConfig) => void;
    busy?: boolean;
    initialWorld?: StoryBranchWorldConfig;
    mode?: 'create' | 'edit';
}

const authorOptions: { value: StoryBranchAuthor; label: string }[] = [
    { value: 'user', label: '用户填写' },
    { value: 'character', label: '角色自主随机创作' },
    { value: 'shared', label: '双方共同创作' },
];
const identityOptions: { value: StoryBranchIdentityAuthor; label: string }[] = [
    { value: 'user', label: '用户设定身份' },
    { value: 'character', label: '角色随机生成身份' },
    { value: 'shared', label: '双方共同设定' },
    { value: 'preserve', label: '沿用主线身份' },
];
const memoryOptions: { value: StoryBranchMemoryMode; label: string }[] = [
    { value: 'retain', label: '保留主线记忆' },
    { value: 'sealed', label: '封存主线记忆（不知情）' },
    { value: 'custom', label: '自定义记忆规则' },
];

const fieldStyle = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs leading-5 text-slate-800 outline-none focus:border-violet-400';
const labelStyle = 'block text-[10px] font-bold text-slate-500';
const modeLabel = (value: string) => value === 'user' ? '用户填写' : value === 'character' ? '角色生成' : value === 'shared' ? '共同创作' : '沿用主线';

export default function CompassWizard({ promptText, defaultKind, participants, onCancel, onCreate, busy = false, initialWorld, mode = 'create' }: Props) {
    const initialParticipants = useMemo(() => participants.map(person => ({
        participantId: person.id,
        participantName: person.name,
        identityAuthor: person.id === 'user' ? 'user' as const : 'character' as const,
        identityText: '',
        memoryMode: 'retain' as const,
        memoryText: '',
        appearanceAuthor: 'preserve' as const,
        appearanceText: '',
        personalityAuthor: 'preserve' as const,
        personalityText: '',
        genderAuthor: 'preserve' as const,
        genderText: '',
    })), [participants]);
    const [kind, setKind] = useState<StoryBranchWorldKind>(initialWorld?.kind || defaultKind);
    const [creator, setCreator] = useState<StoryBranchAuthor>(initialWorld?.creator || 'character');
    const [characterAuthorId, setCharacterAuthorId] = useState(initialWorld?.characterAuthorId || participants.find(person => person.id !== 'user')?.id || '');
    const [worldName, setWorldName] = useState(initialWorld?.worldName || '');
    const [worldNameAuthor, setWorldNameAuthor] = useState<'user' | 'character'>(initialWorld?.worldNameAuthor || 'character');
    const [settingAuthor, setSettingAuthor] = useState<StoryBranchAuthor>(initialWorld?.settingAuthor || 'character');
    const [setting, setSetting] = useState(initialWorld?.setting || '');
    const [eraAuthor, setEraAuthor] = useState<StoryBranchAuthor>(initialWorld?.eraAuthor || 'character');
    const [era, setEra] = useState(initialWorld?.era || '');
    const [sceneAuthor, setSceneAuthor] = useState<StoryBranchAuthor>(initialWorld?.sceneAuthor || 'character');
    const [scene, setScene] = useState(initialWorld?.scene || '');
    const [rulesAuthor, setRulesAuthor] = useState<StoryBranchAuthor>(initialWorld?.rulesAuthor || 'character');
    const [rules, setRules] = useState(initialWorld?.rules || '');
    const [people, setPeople] = useState<StoryBranchParticipantSetup[]>(initialWorld?.participants?.length ? initialWorld.participants : initialParticipants);
    const [allowMidCourseChanges, setAllowMidCourseChanges] = useState(initialWorld?.allowMidCourseChanges ?? true);
    const [allowedChanges, setAllowedChanges] = useState(initialWorld?.allowedChanges || {
        cognition: true, hypnosis: true, appearance: true, personality: true,
        gender: true, compulsions: true, worldRules: true,
    });
    const [worldEditor, setWorldEditor] = useState<'user' | 'character' | 'shared'>(initialWorld?.worldEditor || 'character');
    const [endControl, setEndControl] = useState<'user' | 'character' | 'either'>(initialWorld?.endControl || 'either');
    const [exitCarryover, setExitCarryover] = useState<'none' | 'review'>(initialWorld?.exitCarryover || 'review');
    const [formError, setFormError] = useState('');

    function patchPerson(id: string, patch: Partial<StoryBranchParticipantSetup>) {
        setPeople(current => current.map(person => person.participantId === id ? { ...person, ...patch } : person));
    }

    function submit() {
        const missing: string[] = [];
        if (worldNameAuthor === 'user' && !worldName.trim()) missing.push('世界名称');
        if (creator === 'character' && !characterAuthorId) missing.push('造世角色');
        if (settingAuthor === 'user' && !setting.trim()) missing.push('世界观设定');
        if (eraAuthor === 'user' && !era.trim()) missing.push('时代与背景');
        if (sceneAuthor === 'user' && !scene.trim()) missing.push('初始场景');
        if (rulesAuthor === 'user' && !rules.trim()) missing.push('核心法则');
        for (const person of people) {
            if (person.identityAuthor === 'user' && !person.identityText?.trim()) missing.push(`${person.participantName}的身份`);
            if (person.memoryMode === 'custom' && !person.memoryText?.trim()) missing.push(`${person.participantName}的记忆规则`);
            if (person.appearanceAuthor === 'user' && !person.appearanceText?.trim()) missing.push(`${person.participantName}的外貌`);
            if (person.personalityAuthor === 'user' && !person.personalityText?.trim()) missing.push(`${person.participantName}的性格`);
            if (person.genderAuthor === 'user' && !person.genderText?.trim()) missing.push(`${person.participantName}的性别/身体设定`);
        }
        if (mode === 'create' && missing.length) {
            setFormError(`请先填写：${missing.join('、')}`);
            return;
        }
        setFormError('');
        const world: StoryBranchWorldConfig = {
            version: 1,
            kind,
            ...(initialWorld?.categoryId ? { categoryId: initialWorld.categoryId } : {}),
            tagIds: initialWorld?.tagIds || [],
            worldName: worldName.trim(),
            worldNameAuthor,
            creator,
            characterAuthorId: creator === 'character' ? characterAuthorId : undefined,
            settingAuthor,
            setting: setting.trim(),
            eraAuthor,
            era: era.trim(),
            sceneAuthor,
            scene: scene.trim(),
            rulesAuthor,
            rules: rules.trim(),
            participants: people,
            allowMidCourseChanges,
            allowedChanges,
            worldEditor,
            endControl,
            exitCarryover,
            entryRequest: initialWorld?.entryRequest || promptText.trim(),
            entryRequestSent: initialWorld?.entryRequestSent ?? mode === 'edit',
            ...(initialWorld?.status ? { status: initialWorld.status } : {}),
            ...(initialWorld?.returnedAt ? { returnedAt: initialWorld.returnedAt } : {}),
            ...(initialWorld?.returnSummary ? { returnSummary: initialWorld.returnSummary } : {}),
            createdAt: initialWorld?.createdAt || Date.now(),
        };
        onCreate(world);
    }

    const selectClass = fieldStyle;
    const toggle = (key: keyof typeof allowedChanges, label: string, desc: string) => (
        <label key={key} className='flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5'>
            <input type='checkbox' checked={allowedChanges[key]} onChange={event => setAllowedChanges(current => ({ ...current, [key]: event.target.checked }))} className='mt-0.5 accent-violet-600' />
            <span className='min-w-0'><strong className='block text-[11px] text-slate-700'>{label}</strong><span className='mt-0.5 block text-[9px] leading-4 text-slate-400'>{desc}</span></span>
        </label>
    );

    return (
        <div className='fixed inset-0 z-[90] flex items-end justify-center bg-slate-950/55 sm:items-center sm:p-5' onClick={onCancel}>
            <section className='story-safe-sheet flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-stone-100 shadow-2xl sm:rounded-3xl' onClick={event => event.stopPropagation()}>
                <header className='shrink-0 border-b border-amber-200 bg-gradient-to-r from-amber-50 to-stone-100 px-5 pt-5 pb-4'>
                    <div className='flex items-center gap-3'>
                        <div className='grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-700'><Compass size={25} weight='duotone' /></div>
                        <div className='min-w-0 flex-1'><div className='text-[9px] font-bold uppercase tracking-[.22em] text-amber-700'>Dream Compass · 分支世界设置</div><h2 className='mt-1 text-lg font-serif font-semibold text-slate-900'>{mode === 'edit' ? '调整造梦罗盘' : '造梦罗盘'}</h2><p className='mt-1 text-[10px] leading-4 text-slate-500'>{mode === 'edit' ? '更新当前分支的世界规则与参与者设定；修改只影响本分支。' : '先设定世界权限和双方的初始身份，再进入独立分支。'}</p></div>
                        <button type='button' onClick={onCancel} disabled={busy} aria-label='关闭造梦罗盘' className='grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-white'><X size={18} /></button>
                    </div>
                </header>
                <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>
                    <div className='rounded-2xl border border-amber-200 bg-amber-50/70 p-3'>
                        <div className='flex items-center gap-2 text-[11px] font-bold text-amber-900'><Sparkle size={14} /> 罗盘检测到可能的世界转场</div>
                        <p className='mt-1 whitespace-pre-wrap break-words text-[10px] leading-5 text-amber-900/80'>{promptText || '请配置新的分支世界。'}</p>
                    </div>

                    <section className='mt-5 space-y-3'>
                        <div><h3 className='text-xs font-bold text-slate-800'>一、世界由谁开启与创造？</h3><p className='mt-1 text-[9px] text-slate-400'>创世主导者和具体字段的作者可以不同。</p></div>
                        <div className='grid grid-cols-2 gap-2'>
                            <label className={labelStyle}>世界类型<select value={kind} onChange={event => setKind(event.target.value as StoryBranchWorldKind)} className={selectClass}>{Object.entries(BRANCH_WORLD_KIND_LABELS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                            <label className={labelStyle}>造世主导者<select value={creator} onChange={event => setCreator(event.target.value as StoryBranchAuthor)} className={selectClass}>{authorOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                        </div>
                        {creator === 'character' && <label className={labelStyle}>哪位角色掌握创世权？<select value={characterAuthorId} onChange={event => setCharacterAuthorId(event.target.value)} className={selectClass}>{participants.filter(person => person.id !== 'user').map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}
                        <div className='grid grid-cols-2 gap-2'>

                            <label className={labelStyle}>世界名称由谁决定？<select value={worldNameAuthor} onChange={event => setWorldNameAuthor(event.target.value as 'user' | 'character')} className={selectClass}><option value='user'>用户命名</option><option value='character'>角色随机命名</option></select></label>
                            <label className={labelStyle}>世界名称<input value={worldName} onChange={event => setWorldName(event.target.value)} disabled={worldNameAuthor === 'character'} placeholder={worldNameAuthor === 'character' ? '由角色生成' : '例如：白塔与恶魔'} className={fieldStyle + (worldNameAuthor === 'character' ? ' opacity-50' : '')} /></label>
                        </div>
                    </section>

                    <section className='mt-5 space-y-3'>
                        <div><h3 className='text-xs font-bold text-slate-800'>二、世界观由谁写？</h3><p className='mt-1 text-[9px] text-slate-400'>选“角色随机创作”时不需要填内容；选“双方共同”时，用户提供方向，角色补齐细节。</p></div>
                        {([
                            ['setting','世界观设定',settingAuthor,setSettingAuthor,setting,setSetting],
                            ['era','时代与背景',eraAuthor,setEraAuthor,era,setEra],
                            ['scene','初始地点与场景',sceneAuthor,setSceneAuthor,scene,setScene],
                            ['rules','核心法则与禁忌',rulesAuthor,setRulesAuthor,rules,setRules],
                        ] as const).map(([key,label,author,setAuthor,value,setValue]) => (
                            <div key={key} className='rounded-2xl border border-slate-200 bg-white p-3'>
                                <div className='flex items-center justify-between gap-2'><strong className='text-[11px] text-slate-700'>{label}</strong><select value={author} onChange={event => setAuthor(event.target.value as StoryBranchAuthor)} className='max-w-[58%] rounded-lg border border-slate-200 bg-stone-50 px-2 py-1.5 text-[10px]'>{authorOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
                                {author !== 'character' && <textarea value={value} onChange={event => setValue(event.target.value)} rows={2} placeholder={author === 'shared' ? '写下你的核心想法，角色会补齐其余设定…' : `填写你希望的${label}…`} className='mt-2 w-full resize-y rounded-xl border border-slate-200 bg-stone-50 px-3 py-2 text-[11px] leading-5 outline-none focus:border-violet-300' />}
                                {author === 'character' && <p className='mt-2 text-[10px] text-violet-700'>角色将自主随机生成该部分，并保持与其他设定一致。</p>}
                            </div>
                        ))}
                    </section>

                    <section className='mt-5 space-y-3'>
                        <div><h3 className='text-xs font-bold text-slate-800'>三、双方在新世界中的身份与记忆</h3><p className='mt-1 text-[9px] leading-4 text-slate-500'>每个人独立设置。当前剧场仍使用一次多角色共享生成：retain 只会注入已明确公开的共同事实；sealed 不注入主线记忆；角色私有记忆与 custom 白名单暂不注入，避免跨角色泄漏。</p></div>
                        {people.map(person => (
                            <article key={person.participantId} className='rounded-2xl border border-slate-200 bg-white p-3'>
                                <div className='mb-3 text-[11px] font-bold text-slate-800'>{person.participantName}</div>
                                <label className={labelStyle}>身份由谁设定？<select value={person.identityAuthor} onChange={event => patchPerson(person.participantId,{identityAuthor:event.target.value as StoryBranchIdentityAuthor})} className={selectClass}>{identityOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                                {(person.identityAuthor === 'user' || person.identityAuthor === 'shared') && <textarea value={person.identityText || ''} onChange={event => patchPerson(person.participantId,{identityText:event.target.value})} rows={2} placeholder={person.identityAuthor === 'shared' ? '写下身份方向，由角色补齐细节…' : '填写这个人在新世界中的身份、姓名、来历…'} className={fieldStyle + ' resize-y'} />}
                                {person.identityAuthor === 'character' && <p className='mt-2 text-[9px] text-violet-700'>由角色随机生成身份、姓名、来历与新世界中的社会关系。</p>}
                                <div className='mt-3 grid grid-cols-2 gap-2'>
                                    <label className={labelStyle}>进入时的记忆<select value={person.memoryMode} onChange={event => patchPerson(person.participantId,{memoryMode:event.target.value as StoryBranchMemoryMode})} className={selectClass}>{memoryOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                                    <label className={labelStyle}>外貌设定<select value={person.appearanceAuthor} onChange={event => patchPerson(person.participantId,{appearanceAuthor:event.target.value as StoryBranchIdentityAuthor})} className={selectClass}>{identityOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                                </div>
                                {person.memoryMode === 'custom' && <><textarea value={person.memoryText || ''} onChange={event => patchPerson(person.participantId,{memoryText:event.target.value})} rows={2} placeholder='说明哪些记忆保留、遗忘或被封印…' className={fieldStyle + ' resize-y'} /><p className='mt-1 text-[9px] leading-4 text-amber-700'>当前多角色共享生成暂不注入角色私有自定义记忆；此规则会保存，但在独立角色上下文完成前不会发送给模型，以免跨角色泄漏。</p></>}
                                {person.appearanceAuthor === 'user' || person.appearanceAuthor === 'shared' ? <textarea value={person.appearanceText || ''} onChange={event => patchPerson(person.participantId,{appearanceText:event.target.value})} rows={2} placeholder='填写新世界的外貌或身体设定…' className={fieldStyle + ' resize-y'} /> : null}
                                <div className='mt-3 grid grid-cols-2 gap-2'>
                                    <label className={labelStyle}>性格设定<select value={person.personalityAuthor} onChange={event => patchPerson(person.participantId,{personalityAuthor:event.target.value as StoryBranchIdentityAuthor})} className={selectClass}>{identityOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                                    <label className={labelStyle}>性别/身体设定<select value={person.genderAuthor} onChange={event => patchPerson(person.participantId,{genderAuthor:event.target.value as StoryBranchIdentityAuthor})} className={selectClass}>{identityOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
                                </div>
                                {person.personalityAuthor === 'user' || person.personalityAuthor === 'shared' ? <textarea value={person.personalityText || ''} onChange={event => patchPerson(person.participantId,{personalityText:event.target.value})} rows={2} placeholder='填写性格变化或保留要求…' className={fieldStyle + ' resize-y'} /> : null}
                                {person.genderAuthor === 'user' || person.genderAuthor === 'shared' ? <textarea value={person.genderText || ''} onChange={event => patchPerson(person.participantId,{genderText:event.target.value})} rows={2} placeholder='填写性别或身体形态设定…' className={fieldStyle + ' resize-y'} /> : null}
                            </article>
                        ))}
                    </section>

                    <section className='mt-5 space-y-3'>
                        <div><h3 className='text-xs font-bold text-slate-800'>四、罗盘允许修改哪些规则？</h3><p className='mt-1 text-[9px] text-slate-400'>这是权限列表，不代表每一项都会自动发生。</p></div>
                        <div className='grid grid-cols-2 gap-2'>
                            {([
                                ['cognition','认知与记忆','可设定记忆封存、认知盲区或认知变化。'],
                                ['hypnosis','催眠与精神影响','可设定催眠、暗示等世界内效果。'],
                                ['appearance','外貌变化','可修改外貌与身体特征。'],
                                ['personality','性格变化','可设定性格或行为倾向变化。'],
                                ['gender','性别与身体形态','可设定性别、身体形态变化。'],
                                ['compulsions','习惯与执念','可设定习惯、执念或特定倾向。'],
                                ['worldRules','世界法则','可在剧情中修改世界规则。'],
                            ] as const).map(([key,label,desc]) => toggle(key,label,desc))}
                        </div>
                        <label className='flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3'><input type='checkbox' checked={allowMidCourseChanges} onChange={event => setAllowMidCourseChanges(event.target.checked)} className='mt-0.5 accent-violet-600' /><span><strong className='block text-[11px] text-slate-700'>允许剧情中途修改世界</strong><span className='mt-0.5 block text-[9px] text-slate-400'>允许在分支进行中再次调整身份、规则和当前场景。</span></span></label>
                        <div className='grid grid-cols-2 gap-2'>
                            <label className={labelStyle}>中途修改权<select value={worldEditor} onChange={event => setWorldEditor(event.target.value as typeof worldEditor)} className={selectClass}><option value='user'>用户决定</option><option value='character'>角色决定</option><option value='shared'>双方共同决定</option></select></label>
                            <label className={labelStyle}>谁能结束世界？<select value={endControl} onChange={event => setEndControl(event.target.value as typeof endControl)} className={selectClass}><option value='user'>用户</option><option value='character'>角色</option><option value='either'>双方任一方</option></select></label>
                        </div>
                        <label className={labelStyle}>返回主线时如何处理后果？<select value={exitCarryover} onChange={event => setExitCarryover(event.target.value as typeof exitCarryover)} className={selectClass}><option value='review'>先列出候选变化，用户确认后带回</option><option value='none'>不自动带回任何分支状态</option></select></label>
                    </section>
                </div>
                <footer className='shrink-0 border-t border-slate-200 bg-stone-100 px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]'>
                    {formError && <p role='alert' className='mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] leading-5 text-rose-700'>{formError}</p>}
                    <div className='flex gap-2'>
                        <button type='button' disabled={busy} onClick={onCancel} className='h-11 flex-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 disabled:opacity-40'>取消，留在主线</button>
                        <button type='button' disabled={busy} onClick={submit} className='h-11 flex-[1.4] rounded-xl bg-amber-600 text-xs font-bold text-white disabled:opacity-40'>{busy ? (mode === 'edit' ? '正在保存…' : '正在开启世界…') : (mode === 'edit' ? '保存世界设定' : '创建并进入分支世界')}</button>
                    </div>
                </footer>
            </section>
        </div>
    );
}
