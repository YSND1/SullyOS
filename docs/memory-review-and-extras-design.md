# Memory Review Gate & Extras System Design

Status: design accepted for implementation planning; this document does not claim runtime implementation.
Target: Story Archive 1.0 / SullyOS fork.
Date: 2026-12-27

## Goals

1. Introduce one auditable review workflow for extracted memories, real-world recorded timestamps, EventBox membership/merge proposals, and EventBox summary archival.
2. Preserve source messages and source references until the user explicitly approves any hide/archive action.
3. Separate pipeline progress from user approval and from message visibility.
4. Add an independent Extras workspace for supplementary narrative content without silently promoting it into canon.
5. Reuse SullyOS IndexedDB, Story/Generation/Branch scope, EventBox, StoryPersonGraph, StoryCanon, native search, and existing Cytoscape infrastructure. Do not introduce a parallel RAG engine, graph engine, or message database.

## Non-negotiable invariants

- Processing a message batch is not equivalent to reviewing or approving its extracted memories.
- The extraction high-water mark may advance only under existing pipeline success rules; it must not implicitly advance the UI hide boundary.
- Recorded Time is the immutable real-world message timestamp copied from source evidence. It must not be rewritten to match Story Time.
- Story Time is explicit/inherited story metadata only. Missing Story Time remains unknown; Recorded Time must never be used to infer it.
- Memory content, Recorded Time/source evidence, Story scope, EventBox membership, and summary/archive are separate review dimensions.
- AI suggestions remain pending until a user confirms them. A custom organizer prompt cannot override source, scope, time, privacy, or approval checks.
- Every merge, split, move, archive, unarchive, and canon-promotion action must be previewed, scope-checked, audited, and reversible where technically safe.
- A stale review draft must fail closed if any source/member fingerprint changed after preview.
- Unreviewed, rejected, source-missing, or scope-ambiguous material must not be injected as confirmed canon or silently hide its source messages.
- Legacy data must remain readable. No migration may invent source floors, Recorded Time, Story Time, generation IDs, branch IDs, or user approvals.

## Review workflow

### Stage A — Extraction review
Each extraction batch creates a review batch containing candidate MemoryNode IDs and immutable source references/fingerprints. The user can inspect/edit, accept, reject, or defer each candidate. AI confidence is advisory only. Accepted facts retain provenance and a review audit entry; rejection does not delete the source messages.

### Stage B — Time and provenance review
Show Recorded Time (read-only, source-derived) beside Story Time (editable only when the user supplies/validates an explicit story-time label). Show source branch, floor/message ID, origin floor, and evidence status. Missing source/time fields are explicitly labelled missing/unverified. Time confirmation cannot infer story chronology from real-world chronology.

### Stage C — EventBox proposal review
AI may propose create / add / merge / split / move relationships, but must first generate a dry-run plan. Display source and target boxes, all affected members, Story/Generation/Branch scope, existing summaries and summaryCoveredMemoryIds, and the exact membership delta. Cross-scope operations are rejected in code, not merely warned in UI. User approval applies the plan with transaction-time fingerprint checks and an audit record.

### Stage D — Summary/archive review
Compression produces a draft summary and metadata without archiving source nodes or replacing the active summary. Show every source node and the coverage set. The user may edit, regenerate, accept, reject, or defer. Only accepted summaries may be committed and source members archived. If embedding/vectorization fails, keep original members and the prior summary unchanged.

### Batch UX
Provide a unified Review Inbox with filters by character, Story, Generation, Branch, stage, age, and status. Support per-item review and safe bulk actions for items sharing the same scope and operation. Never bulk-approve ambiguous time, missing provenance, cross-scope, or stale-fingerprint records.

## Persistence and transaction plan

Before adding an IndexedDB object store, audit the current DB version, migration chain, full backup export/import, restore, user-space isolation, character/story deletion cascades, and all supported backup shards. If a dedicated review store is added, it must be included in all of those lifecycle paths in the same schema version. Do not store review queues in localStorage.

Proposed records:
- ReviewBatch: stable ID, character ID, created/updated timestamps, pipeline source, scope snapshot, status, candidate IDs, source message range, batch fingerprint.
- ReviewItem: stable ID, batch ID, item kind, target IDs, source refs, Recorded Time evidence, Story Time candidate, proposed patch/operation, review status, reviewer audit, fingerprint.
- ReviewAudit: immutable operation ID, actor, timestamp, before/after fingerprints, source IDs, action, outcome, and undo reference.
- EventBoxPlan: scope, operation, source/target box IDs, member delta, summary coverage delta, snapshot fingerprints, and expiration/revalidation metadata.

Do not duplicate MemoryNode or Message content in review records unless a minimal immutable evidence snapshot is required; prefer stable IDs + fingerprints and re-read authoritative records during commit.

All final writes use short IndexedDB transactions. Never await network/model calls inside an IndexedDB transaction. The workflow is: read snapshot → perform LLM proposal outside transaction → display draft → user approves → open transaction → reread authoritative records → compare fingerprints and scope → atomically commit local records/audit → enqueue remote vector metadata sync after commit.

## Pipeline integration boundaries

- processNewMessages / extraction: may store pending candidates and advance processing progress after successful extraction, but cannot imply review approval.
- processNewMessagesWithAutoArchive / persistAutoArchiveResult: must not update character memories or hideBeforeMessageId for items requiring review. Legacy automatic behavior may remain behind an explicit compatibility setting during migration, but default behavior for the new review workflow is pending review.
- bindMemoriesIntoEventBox: automatic relation hints must be converted to proposals when review is enabled; do not mutate membership or merge boxes before approval.
- maybeCompressEventBoxes: automatic compression becomes draft generation only; no source archive or active summary replacement until approval.
- migration/import/manual-range paths: each path must declare whether it creates pending review items or is explicitly user-approved. No silent bypass.
- source visibility: hideBeforeMessageId must be derived only from explicitly approved/eligible source ranges, not merely the extraction waterline.

## Extras system

Extras are first-class supplementary narrative records, not a new kind of ordinary Branch and not synonymous with IF.
Each Extra has a stable ID, title, synopsis, body/linked story messages, category, story/generation/branch scope, optional story-time anchors, linked people/events/memories, source provenance, canon status, and created/updated timestamps.

Suggested categories: daily life, character POV, background/context, special episode, author note, alternate/what-if (the last may link to an IF branch but remains a content category, not a Branch replacement).

Canon status:
- extra_only (default; excluded from mainline canon prompt)
- proposed_for_canon
- partially_promoted
- promoted_to_canon (only after explicit review and a source-aware promotion transaction)
- rejected_promotion

An Extra may link to canonical events and people, but linking never mutates canonical facts. Promotion must preview exact facts, source evidence, target scope, and conflicts. User may keep as extra, promote selected facts, or create a new Branch using existing branch creation services. Do not implement a second world/branch creator.

Extras should reuse native Story Theater message storage where content is conversational, native search for indexing, StoryPersonGraph for people, EventBox for event links, and StoryCanon only for explicitly promoted/approved canon facts. Extras must respect branch/generation visibility and narrator-vs-character knowledge gates.

## UI plan

1. Memory Palace: Review Inbox entry and pending count.
2. Review item: evidence panel, immutable Recorded Time, separate Story Time, scope badge, source jump, edit/accept/reject/defer.
3. EventBox plan: before/after graph and membership diff, summary coverage, affected nodes, approve/cancel.
4. Summary review: draft vs source comparison; accept only after review.
5. Extras: independent workspace entry, list/search/filter, detail/editor, linked people/events, promotion review.
6. All destructive operations require explicit confirmation and visible undo/audit history.

## Implementation phases

P0 — Data lifecycle audit and contract tests:
- Audit DB schema version and every migration.
- Audit backup/restore, UserSpace isolation, delete cascades.
- Define pure review contracts, status transitions, stable fingerprints, and transaction tests.

P1 — Safe extraction review vertical slice:
- Persist extraction candidates in pending state.
- Build Review Inbox for extraction + Recorded Time/source verification.
- Separate processing waterline from hide boundary.
- Route all automatic entry points through the same gate.

P2 — EventBox proposal and summary review:
- Dry-run merge/move/split plan.
- Revalidate scope and fingerprints at commit.
- Draft compression without archiving.
- Approval transaction and undo/audit.

P3 — Extras data + UI:
- Add schema with full backup/restore/deletion/UserSpace lifecycle.
- Add isolated Extras workspace and native search.
- Add links to people/events without canon side effects.

P4 — Canon promotion and full integration:
- Selective promotion preview, conflict resolution, branch creation reuse.
- Prompt-safe inclusion policy and narrator/character perspective checks.
- Automated tests, typecheck, production build, then consolidated browser/Android acceptance.

## Acceptance tests (minimum)

- A successful extraction does not hide source messages or auto-approve facts.
- Recorded Time is immutable and remains unchanged when Story Time is edited.
- Missing Story Time remains missing.
- Story/Generation/Branch mismatch rejects an EventBox merge even if UI is bypassed.
- A stale plan fails after a source node, member list, summary coverage, or scope changes.
- Summary generation failure or embedding failure leaves original members and previous summary unchanged.
- Rejected/deferred items remain reviewable and their source messages remain accessible.
- Bulk approval cannot cross scope boundaries or include stale/ambiguous items.
- Review queue survives backup/export/import/restore and UserSpace switching.
- Character/story deletion removes or safely tombstones associated review records and Extras according to existing deletion semantics.
- Extras are excluded from mainline canon prompts by default.
- Linking an Extra to a canonical event does not mutate that event.
- Promotion affects only selected facts and is fully audited.
- Creating a branch from an Extra reuses existing branch creation services and does not copy private knowledge across generations without explicit identity authorization.

## Current implementation status

This document is a design and implementation contract only. At the time of writing, the current code has:
- automatic extraction and high-water progress;
- automatic EventBox binding/merging;
- automatic EventBox compression and source archival;
- existing EventBox membership audit/undo and graph UI;
- existing Story/Generation/Branch scope checks;
- existing StoryPersonGraph, StoryCanon, native message/search/IndexedDB infrastructure.

The unified review inbox, review persistence, pre-archive approval gate, Extras runtime, and Extras UI are not yet implemented. Do not mark these complete until code, tests, backup lifecycle, and CI prove them.
