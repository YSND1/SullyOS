import { describe, expect, it } from 'vitest';
import {
  buildPlateJobInput, parsePlateJobInput, buildPlateJobMessages,
  buildPlateConsolidateResult, parsePlateConsolidateResult,
} from './amsgPlateJob';

const input = () => buildPlateJobInput({
  charId: 'c1', charName: '小满', userName: '小明', identityContext: '',
  rooms: [{ room: 'user_room', entries: ['旧事实'], entryIds: ['e1'] }],
  materials: [{ room: 'user_room', lines: ['新事实'] }],
});
const result = () => buildPlateConsolidateResult({
  jobId: 'j1', charId: 'c1', rooms: input().rooms,
  items: [{ room: 'user_room', text: '新事实', basedOn: 'U0', sourceMemoryIds: ['memory-a'] }],
});

describe('门牌快照时间随任务和结果往返', () => {
  it('保留客户端读快照的时刻，不换成生成或收件时刻', () => {
    const snapshotAt = 1_800_000_000_000;
    const job = parsePlateJobInput(JSON.stringify({ ...input(), snapshotAt }))!;
    const payload = buildPlateConsolidateResult({ ...job, jobId: 'j1', items: result().items });
    expect(parsePlateConsolidateResult(JSON.parse(JSON.stringify(payload))))
      .toHaveProperty('snapshotAt', snapshotAt);
  });

  it('兼容没有快照时间的旧输入与旧结果', () => {
    expect(parsePlateJobInput(input())).toEqual(input());
    expect(parsePlateConsolidateResult(result())).toEqual(result());
  });

  it('RoomPlate source IDs and provenance status survive cloud job and result round-trips', () => {
    const provenanceInput = buildPlateJobInput({
      ...input(),
      rooms: [{
        room: 'user_room', entries: ['旧事实'], entryIds: ['e1'],
        sourceMemoryIds: ['memory-a', 'memory-b'], provenanceStatus: 'verified_general',
      }],
      materials: [{
        room: 'user_room', lines: ['新事实'],
        evidenceLines: [{ sourceMemoryId: 'memory-a', text: '新事实' }],
        unattributedLines: ['未核验补充材料'],
        sourceMemoryIds: ['memory-a', 'memory-b'], provenanceStatus: 'verified_general',
      }],
    });
    const restoredInput = parsePlateJobInput(JSON.parse(JSON.stringify(provenanceInput)))!;
    expect(restoredInput.rooms[0].sourceMemoryIds).toEqual(['memory-a']);
    expect(restoredInput.materials[0].provenanceStatus).toBe('verified_general');
    expect(restoredInput.materials[0].evidenceLines).toEqual([{ sourceMemoryId: 'memory-a', text: '新事实' }]);
    expect(restoredInput.materials[0].unattributedLines).toEqual(['未核验补充材料']);
    const prompt = buildPlateJobMessages(restoredInput)[0].content;
    expect(prompt).toContain('[来源ID: memory-a] 新事实');
    expect(prompt).toContain('[来源未核验] 未核验补充材料');
    const payload = buildPlateConsolidateResult({
      ...restoredInput, jobId: 'j-provenance',
      items: [{ room: 'user_room', text: '新事实', basedOn: 'U0', sourceMemoryIds: ['memory-a'] }],
    });
    const restoredResult = parsePlateConsolidateResult(JSON.parse(JSON.stringify(payload)))!;
    expect(restoredResult.rooms[0].sourceMemoryIds).toEqual(['memory-a']);
    expect(restoredResult.rooms[0].provenanceStatus).toBe('verified_general');
    expect(restoredResult.items[0].sourceMemoryIds).toEqual(['memory-a']);
  });

  it('旧云端任务只有房间来源并集、没有逐行证据时继续可读但不能验证来源', () => {
    const legacyJob = buildPlateJobInput({
      ...input(),
      rooms: [{
        room: 'user_room', entries: ['旧事实'], entryIds: ['e1'],
        sourceMemoryIds: ['legacy-a', 'legacy-b'], provenanceStatus: 'verified_general',
      }],
      materials: [{
        room: 'user_room', lines: ['旧任务中的未标注材料'],
        sourceMemoryIds: ['legacy-a', 'legacy-b'], provenanceStatus: 'verified_general',
      }],
    });
    const restored = parsePlateJobInput(JSON.parse(JSON.stringify(legacyJob)))!;
    expect(restored.rooms[0].sourceMemoryIds).toEqual([]);
    expect(restored.rooms[0].provenanceStatus).toBe('legacy_unknown');
    expect(buildPlateJobMessages(restored)[0].content).toContain('[来源未核验] 旧任务中的未标注材料');
  });

  it('RoomPlate 规则版本随云端任务往返，旧结果缺失时保持未知', () => {
    const organizerPromptRevision = {
      fingerprint: 'fnv1a32:1234abcd',
      algorithm: 'fnv1a32' as const,
      capturedAt: 1_800_000_000_000,
    };
    const job = buildPlateJobInput({ ...input(), organizerPromptRevision });
    const restored = parsePlateJobInput(JSON.parse(JSON.stringify(job)))!;
    expect(restored.organizerPromptRevision).toEqual(organizerPromptRevision);

    const resultWithRevision = {
      ...result(),
      items: [{
        ...result().items[0],
        organizerPromptRevision: {
          ...organizerPromptRevision,
          systemPromptFingerprint: 'fnv1a32:abcdef12',
          purpose: 'room_plate',
        },
      }],
    };
    expect(parsePlateConsolidateResult(resultWithRevision)?.items[0].organizerPromptRevision).toEqual({
      ...organizerPromptRevision,
      systemPromptFingerprint: 'fnv1a32:abcdef12',
      purpose: 'room_plate',
    });
    expect(parsePlateConsolidateResult(result())?.items[0].organizerPromptRevision).toBeUndefined();
  });

  it('自定义记忆整理规范会随云端门牌任务往返并进入实际 system prompt', () => {
    const organizerRules = '本次整理先核对用户确认过的世代，不得把来源不明的记忆自动归类。';
    const job = buildPlateJobInput({ ...input(), organizerRules });
    const restored = parsePlateJobInput(JSON.parse(JSON.stringify(job)));
    expect(restored?.organizerRules).toBe(organizerRules);
    expect(buildPlateJobMessages(restored!)[0].content).toContain(organizerRules);
  });

  it.each([0, -1, NaN, Infinity, '1800000000000', null, 1.5])(
    '无效快照时间 %s 不用于放宽本地编辑保护', snapshotAt => {
      expect(parsePlateJobInput({ ...input(), snapshotAt })).toEqual(input());
      expect(parsePlateConsolidateResult({ ...result(), snapshotAt })).toEqual(result());
    },
  );
});
