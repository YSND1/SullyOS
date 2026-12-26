# Memory architecture decisions

Character → Story/Continuity → Generation/Era → Branch → Event → Memory → Source Floor.

Story and generation IDs are hard isolation keys, not ordinary tags. Tags are search metadata only. A memory must keep its story, generation, branch, source floors, and knowledge scope. Event boxes may only merge nodes with matching scope.

Reality time (`recordedAt`) is immutable. Story time (`storyTimeLabel`) is an independent narrative label and may be corrected with provenance. No fixed conversion ratio is valid: story time can jump, loop, run backwards, or span multiple real-world sessions.

Generation IDs such as First Life and Second Life require explicit user confirmation or trusted structured source data. Words like “past life”, “rebirth” or “present life” alone are insufficient classification evidence. Uncertain items stay unclassified and cannot be automatically merged into classified event boxes.

Retrieval must hard-filter Character → Story → Generation → Branch → participant knowledge permissions before vector or keyword ranking. Whether an event happened and whether a participant knows/remembers it are separate facts.

Legacy records without IDs remain `unclassified/unknown`; do not infer, rewrite content, or modify original timestamps. Migration must back up first, preview diffs, and support rollback.

## Mature upstream systems: integration boundary

- Luker is the first implementation candidate for graph operations and a multi-view Lens. Reuse graph primitives, schema / edit draft models, and view logic where practical; do not inherit its SillyTavern FloorState / floor-index timeline as SullyOS persistence.
- Grimoire's World → Campaign copy-on-create and three-way hash manifest are a design reference for user-reviewed branch setting inheritance. A child's scope must remain separate; updates from the parent are offers, not silent overwrites.
- MemForks' immutable commit DAG is a reference for hypothesis branches and merge previews. Keep this local / lightweight; do not import chain-specific governance or storage.
- Saga's knowledge gates reinforce that truth and character awareness are different dimensions. Character knowledge filtering must happen before semantic ranking.
- A shared visual Lens may render Event, Person and Canon data, but it must not collapse them into one storage model or lifecycle.

## Reuse decision rule

Before adding any new graph, timeline, editor, branch or retrieval feature, search the current SullyOS implementation and the selected upstream source first. Only create new code for verified gaps; after every port, perform a second overlap audit and retain source notices.


## 2026-12-26: Epistemic state is a distinct layer

Current SullyOS types distinguish:
- `StoryPersonGraph`: who exists, identity links, and interpersonal relationship records.
- `StoryCanon`: what is established as story canon, its source, review state, version and validity.
- `MemoryNode / EventBox`: what a memory subsystem has extracted, retained, grouped and recalled.
- `Story / Generation / Branch`: where a record belongs and which branch can retrieve it.

They do **not yet** fully represent, for every story participant:
- what the person directly witnessed;
- what they were told and by whom;
- what they know, suspect, believe or misunderstand;
- what is intentionally hidden from them;
- what they have forgotten or later recalled;
- why a fact is visible to one person but not another.

Do not overload `StoryPersonRelationship.reviewStatus`, `StoryCanon.reviewStatus`, or `MemoryNode.charId` to represent these states. A relationship being user-confirmed does not mean either party knows every other story fact; a canon fact being prompt-eligible does not mean it is visible to every character.

### Epistemic architecture constraints

1. Canon truth, character knowledge, belief, observation / acquisition, awareness, and personal memory must remain separate dimensions with stable identifiers and evidence links.
2. Every perspective record is scoped to Story / Generation / Branch and a specific holder/person. A source event can support multiple holders, but permission is calculated per holder.
3. Acquisition distinguishes first-hand participant, witness, reported / hearsay (retain informant), and inference. Being present in a scene does not automatically grant knowledge.
4. Knowledge state distinguishes available, suppressed / hidden, inaccessible, forgotten, revoked, and superseded as appropriate; belief has polarity / attitude and can contradict canon.
5. Uncertain or model-proposed knowledge is not silently confirmed. Apply deterministic scope and source visibility before semantic search ranking and before Prompt assembly.
6. AI leak auditing can be a second layer, but it must never replace deterministic access control.
7. Revisions should preserve stable entry identity, supersedes / merges links, previous values and review provenance; users must be able to inspect and undo consequential updates.
8. Keep scene-local transient observations separate from durable character knowledge and long-term memories.
9. Use the consolidated candidate matrix in `docs/memory-feature-reuse-matrix.md`: Kallamo for contracts / taxonomy / quality gate / per-turn draft rollback; Bragi for deterministic knowledge boundary and leak auditing; Serene Pub for knowledge ties / relationship visibility; Aventuras for story-time reconciliation and branch-bound rollback.

## 2026-12-26: No duplicate memory engine or graph stack

- Continue using SullyOS native Embedding, cosine similarity, BM25, IndexedDB and Cytoscape / Dagre.
- Add character epistemic eligibility filters before BM25 / vector ranking and Prompt assembly. Do not add a parallel vector database or a second RAG service.
- Preserve the existing distinct EventBox, StoryPersonGraph and StoryCanon schemas. A shared Lens may render them, but it must not merge their write permissions, lifecycle, audit state or source semantics.
- A message-level edit / retry DAG is not the same as a Story Branch worldline tree. Keep the two identifiers and actions distinct; connect them only by explicit references.



## 2026-12-26: Story Theater must enforce epistemic scope, not only store per-character context

Source review of `StoryTheaterSession.tsx` shows:
- The builder reads a separate recent-history / vector-memory context for each actor, but then concatenates all actor blocks into one shared `actorContext` inserted into a single model request.
- The selected worldbooks are deduplicated from all `memoryActors` and sent together to one `buildWorldbookRequest` call whose `charName` argument is the joined name of every actor.
- Participant `memoryMode` decides whether each participant's prior profile memory is carried; it is not a per-fact knowledge permission model.
- `ContextBuilder.buildWorldbookRequest` resolves entries from the combined actors, user, and history; it does not by itself enforce a holder-specific Knowledge record.
- Thus individual storage does not equal deterministic view isolation. The generation model is currently exposed to multiple characters' personal contexts at once. Prompt instructions alone cannot prove that one character will not use another character's private knowledge.

Architecture decision:
1. Every fact / belief / observation / memory that is used to drive a character's action must carry an explicit holder / perspective (or an explicit public/narrator scope), evidence/source and accessibility.
2. For multi-character output, evaluate a speaker's knowledge against its holder-specific set. Decide and test whether the pipeline should use independent per-speaker generation, speaker-routed context slices, or a validated two-stage narrator workflow. Do not claim a hard boundary while all private contexts remain exposed in one shared request without a speaker gate.
3. Worldbook/Lore entries and Story Canon that declare per-character visibility must be filtered before becoming shared Prompt slots. Preserve public facts, narrator-only information, private/secret information, knownBy / keptFrom, and relationship visibility as distinct semantics.
4. A scene participant is not automatically a witness to every event. Record actual participant / witness / reported / inferred acquisition and source visibility.
5. Existing Story / Generation / Branch filtering remains the outermost boundary. The person-level knowledge filter is applied inside that allowed worldline, before BM25/vector ranking and before Prompt assembly.

## 2026-12-26: Generation replacement must be a revision transaction across derived state

Current behavior has a useful atomic operation: `replaceStoryTheaterReply` checks the prior central message and mirrors for conflicts, then replaces the same message IDs. However:
- The MemoryPalace background extraction uses per-character message-ID high-water marks; it processes messages whose IDs are after the last committed watermark. A replacement of an already processed message retains the same ID, so the replacement does not automatically re-enter the extraction queue.
- Story branch AI status tags have no origin message or generation-revision ID. The add/resolve protocol can update active tags, but it cannot reliably identify which tags were produced by the reply being replaced.
- Existing StoryTheaterReply tests prove central/mirror atomicity and concurrent edit rejection; they do not yet prove rollback of previously extracted MemoryNodes, event-box summaries, character knowledge, branch status, relationship updates, or other derived state.

Required design:
1. Give each generated reply a stable logical turn ID and an immutable revision ID / content fingerprint. A reroll creates a new revision under the same logical turn, not an unrelated new message identity.
2. Collect every derived delta (branch-state changes, extracted memories, person knowledge/beliefs, EventBox / summary changes, relationship updates, story-time anchor updates) under that revision ID.
3. Keep new derived changes provisional until the turn is confirmed/committed. Replacing a reply discards the old provisional revision and applies a new one.
4. If the old revision was already committed, use its source references to supersede / undo only derived records originating from that revision; do not rewind a character-wide message high-water mark or delete unrelated chat memories.
5. Preserve user-authored facts and state. Only AI-generated derived deltas tied to the replaced revision may be rolled back automatically. All rollback operations must verify Story / Generation / Branch and message/revision identity before mutation.
6. Maintain an append-only audit trail or supersedes chain so users can inspect what changed and undo a mistaken revision.
7. Add integration tests that confirm: a rerolled message no longer contributes its old memory / Knowledge / branch status; the new revision does contribute; unrelated later chat memories remain; a concurrent edit causes the whole replacement transaction to abort; a cross-branch snapshot is refused.

Use Kallamo turn-draft / replacement-draft semantics and Aventuras restore-scope validation as references. The existing message atomic-write helper is retained as one step inside the larger transaction, not replaced.

## 2026-12-26: Story-time reconciliation must respect opaque labels

SullyOS `storyChronology.ts` intentionally stores story dates as user-facing strings and handles branch anchors, inherited floors and explicit following anchors. Do not coerce arbitrary labels into real-world timestamps or impose a fixed story-time flow rate.
Aventuras `reconcileRange` is only an algorithm candidate when a branch has a user-defined, ordered, computable calendar and explicit interval constraints. Keep opaque labels as anchors; a repair preview must state which labels cannot be reconciled without user input.

