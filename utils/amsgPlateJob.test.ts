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
  items: [{ room: 'user_room', text: '新事实', basedOn: 'U0' }],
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

  it('round-trips per-line source IDs and strips cloud result IDs outside the submitted whitelist', () => {
    const job = buildPlateJobInput({
      ...input(),
      materials: [{
        room: 'user_room',
        lines: ['新事实'],
        sourceMemoryIdsByLine: [['memory-real-1']],
      }],
    });
    const restored = parsePlateJobInput(JSON.parse(JSON.stringify(job)))!;
    expect(restored.materials[0].sourceMemoryIdsByLine).toEqual([['memory-real-1']]);

    const payload = buildPlateConsolidateResult({
      jobId: 'j-provenance',
      charId: 'c1',
      rooms: job.rooms,
      items: [{
        room: 'user_room',
        text: '新事实',
        sourceMemoryIds: ['memory-real-1', 'invented-by-model'],
      }],
      allowedSourceIdsByRoom: { user_room: ['memory-real-1'] },
    });
    const parsed = parsePlateConsolidateResult(JSON.parse(JSON.stringify(payload)))!;
    expect(parsed.items[0].sourceMemoryIds).toEqual(['memory-real-1']);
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

  it('preserves legacy items without sourceMemoryIds but normalizes malformed provenance to an empty list', () => {
    const legacy = parsePlateConsolidateResult(result())!;
    expect(legacy.items[0]).not.toHaveProperty('sourceMemoryIds');

    const malformed = parsePlateConsolidateResult({
      ...result(),
      items: [{ room: 'user_room', text: '新事实', basedOn: 'U0', sourceMemoryIds: 'not-an-array' }],
      allowedSourceIdsByRoom: { user_room: ['memory-real-1'] },
    })!;
    expect(malformed.items[0].sourceMemoryIds).toEqual([]);
  });

});
