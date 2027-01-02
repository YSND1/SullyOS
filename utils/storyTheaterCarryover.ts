/**
 * P3 structured branch carryback contract.
 *
 * This module only validates and projects explicitly approved carryback items.
 * Persistence, branch return and memory injection remain owned by the Story Theater
 * transaction layer; callers must commit the returned plan atomically with a fresh
 * branch/root snapshot.
 */
export type CarryoverKind = 'memory' | 'experience' | 'ability' | 'emotion' | 'relationship';
export type CarryoverTiming = 'on_return' | 'after_return_review';
export type CarryoverDecision = 'proposed' | 'approved' | 'rejected' | 'applied';

export interface BranchCarryoverItem {
  id: string;
  sourceBranchId: string;
  sourceRootId: string;
  destinationBranchId: string;
  holderPersonId: string;
  kind: CarryoverKind;
  summary: string;
  sourceMessageIds: number[];
  sourceRevision: string;
  timing: CarryoverTiming;
  decision: CarryoverDecision;
  approvedAt?: number;
  appliedAt?: number;
  idempotencyKey: string;
}

export interface CarryoverContext {
  sourceBranchId: string;
  sourceRootId: string;
  destinationBranchId: string;
  allowedHolderIds: string[];
  now?: number;
}

export interface CarryoverPlan {
  accepted: BranchCarryoverItem[];
  blocked: Array<{ itemId: string; reason: string }>;
}

const KINDS: CarryoverKind[] = ['memory', 'experience', 'ability', 'emotion', 'relationship'];
const TIMINGS: CarryoverTiming[] = ['on_return', 'after_return_review'];

export function validateBranchCarryoverItem(
  item: BranchCarryoverItem,
  context: CarryoverContext,
): string | undefined {
  if (!item.id.trim() || !item.sourceBranchId.trim() || !item.sourceRootId.trim()) return 'missing_identity';
  if (item.sourceBranchId !== context.sourceBranchId) return 'wrong_source_branch';
  if (item.sourceRootId !== context.sourceRootId) return 'wrong_story_root';
  if (item.destinationBranchId !== context.destinationBranchId) return 'wrong_destination';
  if (!context.allowedHolderIds.includes(item.holderPersonId)) return 'unknown_holder';
  if (!KINDS.includes(item.kind)) return 'unknown_content_kind';
  if (!TIMINGS.includes(item.timing)) return 'unknown_timing';
  if (!item.summary.trim() || item.summary.length > 4000) return 'invalid_summary';
  if (!item.sourceRevision.trim() || !item.sourceMessageIds.length
      || item.sourceMessageIds.some(id => !Number.isSafeInteger(id) || id < 0)) return 'missing_source_provenance';
  if (!item.idempotencyKey.trim()) return 'missing_idempotency_key';
  if (item.decision === 'approved' && (!Number.isFinite(item.approvedAt) || (item.approvedAt || 0) <= 0)) return 'approval_timestamp_missing';
  if (item.decision === 'applied' && (!Number.isFinite(item.appliedAt) || (item.appliedAt || 0) <= 0)) return 'applied_timestamp_missing';
  return undefined;
}

/**
 * Only explicitly approved, not-yet-applied items can enter the return transaction.
 * A missing/unknown rule is represented by no item and is never interpreted as "all".
 */
export function planBranchCarryover(
  items: BranchCarryoverItem[],
  context: CarryoverContext,
): CarryoverPlan {
  const accepted: BranchCarryoverItem[] = [];
  const blocked: CarryoverPlan['blocked'] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const item of items) {
    const invalid = validateBranchCarryoverItem(item, context);
    if (invalid) {
      blocked.push({ itemId: item.id, reason: invalid });
      continue;
    }

    // Decisions that are not eligible for this return are reported independently.
    // They must not reserve an idempotency key or make a later rejected/proposed
    // record look like a duplicate merely because both were supplied in one batch.
    if (item.decision !== 'approved') {
      blocked.push({ itemId: item.id, reason: item.decision === 'applied' ? 'already_applied' : 'not_approved' });
      continue;
    }

    if (seenIds.has(item.id) || seenKeys.has(item.idempotencyKey)) {
      blocked.push({ itemId: item.id, reason: 'duplicate_in_batch' });
      continue;
    }
    seenIds.add(item.id);
    seenKeys.add(item.idempotencyKey);

    if (item.timing === 'after_return_review' && !context.now) {
      blocked.push({ itemId: item.id, reason: 'review_time_required' });
      continue;
    }
    accepted.push({ ...item, sourceMessageIds: [...item.sourceMessageIds] });
  }
  return { accepted, blocked };
}
