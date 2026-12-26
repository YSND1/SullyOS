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
