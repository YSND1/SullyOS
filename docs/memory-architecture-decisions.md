# Memory architecture decisions

Character → Story/Continuity → Generation/Era → Branch → Event → Memory → Source Floor.

Story and generation IDs are hard isolation keys, not ordinary tags. Tags are search metadata only. A memory must keep its story, generation, branch, source floors, and knowledge scope. Event boxes may only merge nodes with matching scope.

Reality time (`recordedAt`) is immutable. Story time (`storyTimeLabel`) is an independent narrative label and may be corrected with provenance. No fixed conversion ratio is valid: story time can jump, loop, run backwards, or span multiple real-world sessions.

Generation IDs such as First Life and Second Life require explicit user confirmation or trusted structured source data. Words like “past life”, “rebirth” or “present life” alone are insufficient classification evidence. Uncertain items stay unclassified and cannot be automatically merged into classified event boxes.

Retrieval must hard-filter Character → Story → Generation → Branch → participant knowledge permissions before vector or keyword ranking. Whether an event happened and whether a participant knows/remembers it are separate facts.

Legacy records without IDs remain `unclassified/unknown`; do not infer, rewrite content, or modify original timestamps. Migration must back up first, preview diffs, and support rollback.