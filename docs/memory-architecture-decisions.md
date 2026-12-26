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

