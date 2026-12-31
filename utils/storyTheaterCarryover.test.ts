import { describe, expect, it } from 'vitest';
import { planBranchCarryover, type BranchCarryoverItem, type CarryoverContext } from './storyTheaterCarryover';

const context: CarryoverContext = {
  sourceBranchId: 'branch-a',
  sourceRootId: 'root-1',
  destinationBranchId: 'root-1',
  allowedHolderIds: ['char-1'],
  now: 1000,
};
const item = (patch: Partial<BranchCarryoverItem> = {}): BranchCarryoverItem => ({
  id: 'carry-1', sourceBranchId: 'branch-a', sourceRootId: 'root-1',
  destinationBranchId: 'root-1', holderPersonId: 'char-1', kind: 'experience',
  summary: '共同经历', sourceMessageIds: [10, 11], sourceRevision: 'rev-2',
  timing: 'on_return', decision: 'approved', approvedAt: 900,
  idempotencyKey: 'branch-a:carry-1', ...patch,
});

describe('structured branch carryover', () => {
  it('accepts only explicitly approved, provenance-backed items', () => {
    expect(planBranchCarryover([item()], context).accepted).toHaveLength(1);
  });
  it('keeps proposed and rejected items out', () => {
    const result = planBranchCarryover([
      item({ decision: 'proposed' }),
      item({ id: 'x', idempotencyKey: 'branch-a:x', decision: 'rejected' }),
    ], context);
    expect(result.accepted).toHaveLength(0);
    expect(result.blocked.map(x => x.reason)).toEqual(['not_approved', 'not_approved']);
  });
  it('rejects an item held by a character outside the branch participant set', () => {
    expect(planBranchCarryover([item({ holderPersonId: 'char-2' })], context).blocked[0].reason).toBe('unknown_holder');
  });
  it('rejects cross-story and cross-branch destinations', () => {
    const result = planBranchCarryover([item({ sourceRootId: 'root-2' }), item({ id: 'x', destinationBranchId: 'sibling' })], context);
    expect(result.blocked.map(x => x.reason)).toEqual(['wrong_story_root', 'wrong_destination']);
  });
  it('rejects records without a stable source revision or message provenance', () => {
    const result = planBranchCarryover([item({ sourceRevision: '', id: 'x' }), item({ sourceMessageIds: [], id: 'y' })], context);
    expect(result.blocked.map(x => x.reason)).toEqual(['missing_source_provenance', 'missing_source_provenance']);
  });
  it('rejects approved records without an approval timestamp', () => {
    expect(planBranchCarryover([item({ approvedAt: undefined })], context).blocked[0].reason).toBe('approval_timestamp_missing');
  });
  it('does not reapply an already applied item', () => {
    expect(planBranchCarryover([item({ decision: 'applied', appliedAt: 999 })], context).blocked[0].reason).toBe('already_applied');
  });
  it('rejects duplicate IDs or idempotency keys in one return batch', () => {
    const result = planBranchCarryover([item(), item({ id: 'carry-2' })], context);
    expect(result.accepted).toHaveLength(1);
    expect(result.blocked[0].reason).toBe('duplicate_in_batch');
  });
  it('does not mutate caller-owned source arrays', () => {
    const original = item();
    const planned = planBranchCarryover([original], context).accepted[0];
    planned.sourceMessageIds.push(99);
    expect(original.sourceMessageIds).toEqual([10, 11]);
  });
  it('preserves unknown rules by producing no implicit carryover', () => {
    expect(planBranchCarryover([], context)).toEqual({ accepted: [], blocked: [] });
  });
});
