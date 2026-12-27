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


## 2026-12-26: Reuse native GroupChat Round-Robin, do not merge every actor context

SullyOS already contains a per-member Round-Robin path in GroupChat:
- Each member gets its own request with their own stable profile, recent private messages and per-character memory recall.
- Shared scene construction only lifts a Worldbook to the shared block when it is mounted by at least two members; unique Worldbooks stay in their owner's block. Worldviews are shared only when all members' worldview text is identical.
- The orchestrator receives public draft lines only. Private draft lines are stored separately and excluded from orchestrator input; a callback view filters other members' private lines.
- Existing tests cover per-member prompt construction, private-line redaction, unique/shared Worldbook assignment and no private recall receipt writes.

Source refs:
- apps/GroupChat.tsx: c2b9266519cadccc898d3e1cd53e8ab8fba3d268
- utils/groupChat/requestPipeline.ts: 770baf9da63e5eb93dde51ea3ad6aa6c38950318
- utils/groupChat/requestPipeline.test.ts: 56dad0775a371478d72ac1ba804f89621a89d6d9
- utils/groupChat/orchestrate.ts: b5485058087542eeddc05bf18712b076a95b05fd
- utils/groupChat/orchestrate.test.ts: f43ac93ce9566716bc3a430a7c5ff16547afb319
- docs/group-chat.md: 7f7215a320f73b1a9157d35cb292380a6e2e5706

Decision:
1. Reuse / generalize this native per-speaker generation + public-only orchestration path for Story Theater's multi-character conversational scenes. Do not build a new scheduler.
2. Keep a narrator path for presets that intentionally produce third-person prose; explicitly define narrator visibility separately from character POV.
3. Add the same holder-specific epistemic gate to each actor context, before any memory/worldbook retrieval and Prompt assembly. An aggregate allow-list or any target visible to one cast member must never be shared into all actors' prompts.
4. Keep actor-private Worldbooks out of shared context. Shared Worldbooks should require explicit public/shared membership, not merely inclusion in selected books.
5. The orchestrator may see public draft lines to arrange timeline, but never privateLines / hidden inner thoughts or a holder's private knowledge summary.
6. Public output still needs a source-aware leak check; per-actor prompt isolation reduces accidental cross-context exposure but does not prove every spoken claim is justified.
7. Before storing actor-specific memory, establish whether that character was a participant, witness or recipient of a report. The current storyTheaterMemoryRecipientIds returns every roster actor and the user-side character mask; this is not enough evidence for knowledge ownership.

## 2026-12-26: Story Theater memory writes must be holder-specific

Current source behavior:
- storyTheaterMemoryRecipientIds(entry) returns all entry.characterIds plus the user-side mask character ID. It does not inspect per-turn scene presence, who witnessed an event, who heard a line or who was told later.
- saveCentralAndMirrors copies the whole central assistant story reply into each memory recipient's normal character message stream when writesToCharacterMemory is enabled.
- The current actor context builder calculates individual memories first, but later joins all actor blocks into one shared actorContext. It excludes every actor's mounted Worldbook from those per-actor blocks and then injects a merged selectedBooks set through a single buildWorldbookRequest call with all character names.
- memoryMode='sealed' drops a participant's ordinary memory block, but does not prevent the merged selectedWorldbook prompt from exposing another actor's private book.

Required:
- Treat the story thread as the shared narrative source of truth. Character memory is a derived perspective, not a copy of the entire story for every cast member.
- Store per-holder Knowledge / Belief / Observation / Awareness references with source message + revision IDs and visibility. The record must say whether the person participated, witnessed, was told, inferred, or remains unaware.
- Shared narration can still be archived once; actor memory injection reads only records whose holder, source visibility and Story / Generation / Branch scope match.
- Preserve a compatibility path for existing writesToCharacterMemory data; migrations must not silently erase existing memories or assume all old mirrors are true knowledge.
- Add per-turn mirror tests: absent actor does not receive the event; present but not witness actor does not receive a hidden conversation; reported knowledge carries the teller and source; explicitly shared facts appear only after disclosure.

## 2026-12-26: Branch ancestry must use verified source-prefix identity, not branch IDs alone

Existing StoryPersonGraph, StoryCanon, and MemoryStoryRecallScope selectors currently accept ancestor branch IDs but do not apply a source cutoff. Story Theater stores forkFloor and inherited messages keep originBranchId / originMessageId; however, adding numeric floor comparisons alone is fragile because copied messages may preserve original identities across nested forks.

SullyOS already has `utils/memoryPalace/storyLineage.ts`:
- `getStoryFloorOrigin` and `storyFloorOriginKey` produce stable keys from original branch + original message identity.
- `findVerifiedStoryCommonPrefix(parent, child, parentRows, childRows)` compares the actual parent / child message sequence and produces `VerifiedStoryPrefix.originKeys`.
- `sourceRefBelongsToVerifiedPrefix` verifies whether a source reference belongs to that verified prefix.
- `storyLineage.test.ts` covers root → child and child → grandchild propagation of original source keys, and rejects legacy prefixes whose source markers cannot be verified.

**Memory recall cutoff — implemented in code; latest CI pending (2026-12-27):** Branch creation now invokes the existing `findVerifiedStoryCommonPrefix(parent, child, parentRows, childRows)` against the actual copied message prefix and stores only its verified `originKeys` as `branch.forkOriginKeys`. `StoryTheaterSession` accumulates those exact keys through the ancestor chain. `canRecallMemoryStoryScope` requires every source reference on an ancestor MemoryNode to be stable and match the verified origin-key allowlist; missing, legacy, mixed, or out-of-prefix sources fail closed. The same gate is applied before vector ranking, in BM25 / hybrid candidate filtering, during activation and in later pipeline post-filters. `shared_story` does not bypass an ancestor's verified prefix. No numeric floor comparator was introduced. Follow-up review aligned prefix and source-window keys to the user-confirmed `memoryIdentity.storyId`; newly written native floors inside a branch now receive that branch's own stable origin identity, while old inherited floors without proof remain legacy. Pure and IndexedDB fork regression tests cover both cases; latest HEAD CI remains pending.

**Still open:** EventBox membership remains exact-branch-only; ancestor EventBox summaries are not made visible by this recall change. StoryPersonGraph and StoryCanon selectors still need the same verified-prefix rule. Manual graph / Canon settings without source messages still need child-specific base snapshots / hashes and per-record reconciliation. Cross-generation private memory still requires identity-link and per-record audience authorization.



## 2026-12-26: Expanded fit matrix for per-character knowledge and story branches

### Native type boundaries and storage decision

The current SullyOS types were re-audited directly:
- `MemoryNode.charId` identifies the storage / chat thread and is not a stable epistemic holder ID. `MemoryStoryScope` identifies Story / Generation / Branch; `MemorySourceRef` proves source message and dual-time location. None alone proves participant / witness / heard / told / believed.
- `StoryPersonGraph` already owns stable person IDs, aliases, identity links and relationship history. Do not create a second character or relationship store.
- `StoryCanon` already owns formal world truth, review status, source refs and revision snapshots. Do not turn Canon into character memory; Knowledge / Belief should reference Canon/source IDs.
- Required additions are limited to holder-scoped Observation / Witness, Knowledge / Disclosure, Belief and generation-revision provenance / audience. Do not overload tags, MemoryRoom, charId or EventBox membership as knowledge proof.
- Existing `MemoryStoryRecallScope.sharedWorldlines` can widen recall across generations and branches inside one story continuity. It cannot be used as a substitute for a user-confirmed `same_person` / `reincarnation_of` identity link; cross-generation personal recall needs link + audience + record-type policy.
- Existing StoryPersonGraph / StoryCanon visible selectors accept ancestor branch IDs but do not verify the source against the child's stable inherited prefix. Reuse `findVerifiedStoryCommonPrefix` / `VerifiedStoryPrefix.originKeys` and `sourceRefBelongsToVerifiedPrefix` from `storyLineage.ts`; a numeric floor map or ancestor ID allow-list alone is not sufficient.
- IndexedDB is already version 82 with `story_theaters`, `story_canon_vectors`, `memory_nodes`, `memory_vectors`, and `event_boxes`. Consider a dedicated object store in the same DB for high-volume epistemic records only after schema / index / migration / backup review; do not add a second DB or embedding engine. IndexedDB transactions must stay short; no LLM/network await inside readwrite transactions.



The current source comparison in `docs/memory-feature-reuse-matrix.md` now includes Kallamo, Bragi, Serene Pub, Kataki, Smart Memory, Noveler, ChungusHub, Aventuras, Luker, Quillgon, Lorekeeper and Pyre.

Adopt one coherent architecture, not one database per product:

- **Kallamo** is the closest public contract / taxonomy / quality-gate specification for separating fact, knowledge, belief, observation, awareness and personal memory. It is AGPL-3.0; do not copy its source while SullyOS license compatibility is unresolved. Implement independently against SullyOS types.
- **Kataki** is the strongest behavioral test benchmark for a hard knowledge gate, hearsay attribution, absent-character denial, abandoned-branch filtering, story-time forgetting and explicit same-person cross-story memory links. The repo says licence TBD / all rights reserved; no source code copying or adaptation.
- **Gamentic** is the highest-priority MIT narrow adaptation candidate for event-time witness stamping, private beat audience and per-character recap boundaries. Reuse only a small pure witness / provenance module after mapping to SullyOS stable person IDs, source refs and Story / Generation / Branch; preserve its MIT LICENSE / copyright. Do not copy the Python / SQLite engine or assume that everyone at one location is a witness.
- Gamentic's witness is stamped when a beat is inserted, and private beats are recipient-only. Its per-character recap reads only witnessed beats and has a stale-fold cursor guard; tests cover late arrivals, private whisper exclusion and stale fold rejection. But it defines public witnesses as every living character at that location and has a legacy NULL-witness fallback to current-location matching. SullyOS must use evidence-backed seen/heard/participant/reported states and quarantine provenance-free legacy rows rather than copying those permissive fallbacks.

- **Bragi** is the highest-priority MIT narrow adaptation candidate for retrieval-time deterministic knowledge eligibility, source/message visibility and fail-closed boundaries. Preserve its MIT LICENSE and copyright on any reuse. Model audit is only a second layer, never the access-control mechanism.
- Bragi's `allowed_character_scoped_targets` is an aggregate over targets with per-holder scope labels; a target may appear because one present character knows it while another does not. Never inject this aggregate into a shared cast prompt. Project the aggregate to the current speaker's own holder labels first, or keep each actor's request fully separate. Bragi's gate also relies on the upstream knowledge edge and message-visibility data; acquisition semantics and evidence quote validation remain separate requirements for SullyOS.
- **Chronicler** (MIT) is a useful visibility-ACL and audience-provenance test reference, not a safe ACL implementation to reuse as-is: it filters only after YantrikDB top-k, missing `visible_to` metadata fails open, some record helpers default to public audience, and endSession writes recap with `visible_to=["*"]`. Do not import YantrikDB or its duplicate vector engine; require audience-aware recap splitting and pre-ranking ACL.
- **Serene Pub** supplies useful relationship visibility and Lore / History / Graph workspace semantics; its code is AGPL and stays a behavior reference.
- **Smart Memory** is a useful UI and terminology comparison for knows / suspects / unaware / believes / hiding, but name-keyed records and cross-chat non-rollback are insufficient for SullyOS identity and worldline requirements; its code is AGPL.
- **Noveler** is MIT and can inform branch-tree navigation or transaction patterns, but its project-global character cards and branch-scoped relationship/event records do not replace person-level epistemic state.
- **ChungusHub** remains the message-DAG / Story Map behavior benchmark; clean-room implement tree invariants, do not copy AGPL source.
- **Aventuras** remains a story-time reconciliation and restore-scope behavior benchmark. README declares AGPL-3.0, but the audited master tree has no root LICENSE / LICENSE.md / COPYING / NOTICE; actual license text is unresolved. Do not copy its code.
- **Quillgon** and **Lorekeeper** are optional later checks for continuity auditing and evidence-grounded / stale-memory handling. Lorekeeper uses a custom source-available non-commercial license; do not treat it as MIT.
- **Pyre** is a later whole-product UX comparator, not a replacement architecture; AGPL-3.0 runtime is not copied.
- Story Theater's `memoryRecallMode='shared_story'` is a deliberate user opt-in (the editor explicitly says other branches and generations may participate), but the current `canRecallMemoryStoryScope` implementation only checks same `storyId` before returning true. Treat this as a story-level sharing preference, not a person-identity or private-memory authorization. Shared public Canon / story archive can follow its own visibility policy; cross-generation private Knowledge / Memory still requires user-confirmed `same_person` or `reincarnation_of` identity link plus per-record audience. `parallel_version_of` / `same_name_only` never opens personal-memory recall.
- Branch-mode MemoryNode recall now uses `storyLineage.ts` verified source-prefix `originKeys` and fails closed for missing / legacy ancestor provenance. EventBox, PersonGraph and Canon selectors are not yet fully covered; continue wiring the same lineage proof into their visibility rules. Do not invent a second numeric floor calculator. An allowed ancestor branch ID alone is not enough, and legacy / mixed-source summaries must fail closed or be rebuilt. Its two-fingerprint checkpoint design is a useful behavior benchmark: path identity (message IDs + selected variants) and covered-content identity (IDs / kind / selected text / visibility) must both match before a recap is injected. Orphaned summaries stay preserved for the original path; in-place edits invalidate stale content hashes. SullyOS should implement the equivalent on its native revision / source graph, with explicit legacy-provenance state rather than assuming missing hashes are always valid.

- **LettuceAI** (AGPL behavior reference) demonstrates why memory-cycle undo must check downstream dependencies, user edits, running status and already-reverted state before restore. A simple undo stack is not sufficient. Preserve manual user edits and stop with a conflict report rather than overwriting dependent records.
- **Dunoon Daemon** (MIT behavior reference) demonstrates persona-scoped locking, monotonic memory-generation tokens for stale background jobs, and atomic durable file writes. SullyOS already has IndexedDB transactions, so only adopt an equivalent generation-token check if a real stale-write path is found; do not add a file persistence system.
- **Persistence is one lifecycle, not a local store only:** IndexedDB v82 is per-UserSpace and full backups require `FullBackupData`, export sharding, `availableStores`, restore sections, and deletion cascades to move together. No Epistemic object store should be created until its indexes / query plan and migration path from v82 are reviewed; if created, it must stay in the same database, be exported/imported, cascade-delete with its Story / Branch, and remain isolated by UserSpace. Do not put large holder-scoped history in a root `StoryTheaterEntry` blob or global localStorage.
The epistemic pipeline must have two non-substitutable stages:
- **Write-time witness / audience stamping:** when an event is committed, record exactly which stable person IDs participated, saw, heard, overheard, or were explicitly told, together with source message / event and evidence. Later location changes cannot rewrite that witness set. Legacy rows without provenance remain unknown / review-required rather than being inferred from current location.
- **Read-time permission gate:** before BM25 / vector ranking and before Prompt assembly, require that the current speaker has an eligible knowledge / disclosure record. A source available to one member must not appear in another member's prompt through a shared aggregate. New disclosure creates a new holder/audience-scoped record; it does not widen the original private record.
- Gamentic demonstrates write-time witness stamps and separate personal recaps; Bragi demonstrates deterministic read-time eligibility. Neither alone is sufficient. Bragi's returned aggregate target sets must be projected to the current speaker before use. Chronicler demonstrates why filtering only after top-k and allowing missing ACL metadata are insufficient.
- The existing SullyOS GroupChat Round-Robin per-member request path is the generation substrate; no second role scheduler should be introduced. For Story Theater's omniscient narrator, retain an explicit narrator mode, but any in-character claims / dialogue / state changes must be validated against the corresponding character's own knowledge projection.

Implementation order:
1. Define one SullyOS Epistemic contract with stable person IDs, explicit Story / Generation / Branch, acquisition and evidence, holder-specific knowledge / belief / awareness, event-time witnesses, disclosure audience, visibility and review states. Gamentic's witness-stamp / per-person recap semantics inform the write contract; Kallamo's Fact / Knowledge / Belief / Memory taxonomy informs distinct record types.
2. Apply deterministic read-time knowledge eligibility before BM25 / vector ranking and before any shared Prompt is assembled. Add write-time witness stamps for each source event. Reuse the native GroupChat per-speaker Round-Robin path for character dialogue; keep narrator prose as a separately defined perspective mode.
3. Attach AI-derived changes to a logical turn + immutable generation revision. Promote only confirmed revisions; discard or supersede only derived changes from a replaced revision, with Story / Generation / Branch guards. For any summary / checkpoint derived from message ranges, separately validate both the selected message path and the source content fingerprint before prompt injection; a reroll or in-place edit must stale only the summaries that cover that revision, while preserving them for the original path.
4. Add source-backed cross-story identity links only after explicit user confirmation; a same name is never enough. Cross-life private-memory recall requires a user-confirmed `same_person` / `reincarnation_of` link and matching record audience; `source_verified`, `parallel_version_of`, and `same_name_only` are not sufficient. Cross-life recall is a perspective permission, not Canon inheritance. Story-wide shared mode may share public story records but cannot substitute for this identity gate.
5. Extend fork visibility using the existing verified `originKeys` prefix from `storyLineage.ts`, not bare ancestor IDs or a duplicate numeric floor calculator. Integrate into `MemoryStoryRecallScope`, MemoryNode/EventBox candidate filtering, StoryPersonGraph and StoryCanon selectors; preserve child-specific base snapshots for records without source messages. Shared-story opt-in may widen public story archives, but cannot bypass private-record identity / audience checks.
6. Before any new IndexedDB store lands, review version-83 migration, FullBackupData, paged export, import/restore, Story / Branch deletion cascade and UserSpace isolation as one change set; a local CRUD-only implementation is not acceptable.

All Copyleft / unlicensed candidates remain behavior-spec references unless compatibility or explicit authorization is separately resolved. Bragi and Noveler are MIT-compatible source candidates, but only a small pure module should be considered after overlap, dependency, license and test review. Desktop and Android manual acceptance remains paused; automated tests and CI continue.



## 2026-12-26: Memory Organizer rules, generation resolution, and overwrite import are separate controls

The user's new requirements add three distinct capabilities to the existing Memory Organizer. They must reuse the current Story / Generation / Branch and Memory Palace stores; they are not permission to introduce a parallel memory engine.

### Organizer rules are a dedicated prompt surface

- Add a dedicated Memory Organizer settings area for the memory-organization prompt. Seed it with the reusable rules confirmed during the Su Yu memory cleanup (source fidelity, story chronology, generation / branch separation, user corrections, no fabricated events, and pending review when uncertain).
- Keep generic workflow rules separate from story-specific facts. The Su Yu-specific facts and exceptions belong to that Story's own configuration, not a global template for every character.
- Allow editing, custom additions, persistence, reset-to-default and preview of the effective prompt. Feed it into extraction, consolidation, EventBox split / merge review and memory correction paths only.
- Separate user-editable prompt text from code-enforced invariants. No prompt edit may bypass source provenance, Recorded Time vs Story Time, Generation / Branch scope, user-confirmed facts or explicit destructive-operation confirmation.
- Do not inject organizer rules into normal role chat or Story Theater requests.

### Generation assignment is canonical-ID resolution, not free-text tagging

- Resolve AI candidates against the existing Generation registry and persist the canonical Generation ID. Display the canonical ordinal / name; aliases are matching hints, never new generation identities.
- Candidate generation must expose confidence and source evidence. Sufficient explicit story evidence may be auto-filled according to the chosen threshold; ambiguity, missing evidence or conflicting chronology remains pending / unassigned for review.
- Recorded Time, export time and message timestamp are not evidence of story generation. Use only explicit story content, user-confirmed generation records and verified story-order / source relationships.
- User-confirmed generation assignments are locked against silent AI overwrite and retain before / after audit. Same-name people in different generations remain separate unless the existing explicit identity-link workflow confirms otherwise.

### Overwrite import is explicit, scoped, previewed and reversible

- Keep the current append / merge import as the default and preserve its semantics. Add overwrite as a distinct opt-in operation.
- A full-character overwrite may replace the entire selected character's importable Memory Palace data only after explicit confirmation. A Story / Generation / Branch overwrite replaces only records with an exact, verified matching scope; out-of-scope and scope-unknown legacy records remain untouched.
- Dry-run and diff must enumerate additions, replacements, deletions, preserved and unresolved items across MemoryNode, EventBox, Anticipation, MemoryVector and RoomPlate.
- Create and verify a pre-import snapshot before destructive writes. Stage the replacement, maintain stable ID remapping and all internal references, and restore the snapshot on failure.
- Remove stale vectors when replaced content has no compatible embedding; never let vectors from old text retrieve new text. Keep EventBox membership, summary links, source references and anticipation references consistent.
- RoomPlate currently has character / room scope rather than Story / Generation / Branch scope. Scoped overwrite must preserve RoomPlate; only full-character overwrite may replace it, with the effect shown in the diff.
- Test on a disposable copy before using any unique user memory archive.


## 2026-12-27 — Legacy memory association is user-confirmed metadata, not reconstruction

- Legacy memories without verified storyScope enter a dedicated pending-association workflow. The user selects an existing Story, Generation, and Branch; only explicit confirmation writes the complete scope tuple.
- Scope association and source provenance are independent. Resolve sourceRefs only from actual Story Theater records and verified branch-origin mappings. If no exact source floor is found, keep sourceRefs absent and expose a no-verifiable-source status; never synthesize a floor ID or timestamp.
- EventBox scope inheritance requires every relevant member to have the exact same verified Story / Generation / Branch tuple. A missing, ambiguous, or conflicting member blocks inheritance. Summary text, box name, majority vote, and recency are not evidence.
- Associating a legacy memory must not rewrite its content, tags, room, importance, mood, timestamp, vector, EventBox membership, summary, or archive state.
- storyScope does not imply epistemic knowledge. No presence, witness, hearsay, belief, memory, or audience record is inferred from Generation assignment, branch membership, cast roster, location, or relationship links. Epistemic review is separate and fail-closed.
- Association commits reread authoritative memory, registry, branch ancestry, and source records in a short IndexedDB transaction; stale fingerprints fail closed. All changes retain before/after audit and backup lifecycle coverage.
- Historical association is scheduled before Extras runtime so old records can be safely indexed without corrupting canon or existing EventBox structures.


## 2026-12-27 — Child-floor provenance must be explicit

An unmarked message in a child branch cannot be treated as a native child floor: legacy rows may be inherited copies. Only root-thread unmarked rows can use the root fallback. New child-local floors are already stamped by StoryTheaterSession with stable origin message / branch metadata; copied rows preserve verified markers, and uncertain legacy rows remain fail-closed. This avoids manufacturing a stable identity from branch membership alone.


## 2026-12-27 — Story reply revision and deletion are derivative invalidation events

Replacing a Story Theater reply currently guards and atomically updates only the central message plus mirrors. Deleting a Story Theater suffix currently deletes those message rows and ordinary message-linked assets, but not source-derived MemoryNodes / vectors / links / EventBoxes or other evidence stores. These paths must be treated as revision / source invalidation, not ordinary message CRUD. Do not blindly cascade-delete every node with a matching Story scope: require exact source identity and revision dependency analysis, preserve mixed-source and user-maintained records, and reconcile EventBox ownership / summaries, MemoryLinks, remote vectors, PersonGraph / Canon evidence and extraction waterlines. The implementation must use short IndexedDB transactions with fresh reads / fingerprints; never rewind a character-wide extraction high-water mark to replay one edited message.


## 2026-12-27 — Provenance stamping belongs at the persistence boundary

A branch integration test exposed that UI-only origin stamping leaves other legitimate `DB.saveMessage()` callers without stable origin metadata. The safe correction is to stamp at the persistence boundary, but only for messages whose source is `story_theater`, whose `theaterId` is explicit, and whose `charId` exactly matches that theater thread. The generated IndexedDB message ID becomes the origin message ID and theaterId the origin branch ID in the same transaction. Do not weaken the lineage verifier: unmarked legacy child rows remain unverified.


## 2026-12-27：fork-time revision 必须显式建模

当前 ancestor allow-list 只足以证明“带稳定来源引用的记录是否落在某个祖先 fork prefix 内”。它不能证明无来源手工记录在 fork 时是否已存在，也不能自动为 Story-wide / Generation-wide 记录建立历史快照。

决策约束：
- 不使用 createdAt / updatedAt / recordedAt / wall-clock 或 scene_header 作为 fork-time 版本证明。
- 不因 Story-wide / Generation-wide scope 就绕过 fork boundary；范围宽度和时间可见性是两个独立维度。
- 需要显式、可持久化的 per-ancestor baseVersion / snapshot token，且必须在 fork 创建事务中捕获。
- StoryCanonArchive 与 StoryPersonGraph 当前保存在 root entry；先审计 root-only archive 的所有写入和 fork 复制语义，再决定 checkpoint 放在 branch metadata 还是 archive revision ledger。不得直接把 root-only archive 拆成 branch-local copies。
- 版本边界必须覆盖编辑、删除、撤销、fork、恢复备份和旧数据迁移；旧记录缺 checkpoint 时 fail closed 或要求用户显式确认，不能推测补齐。


## 2026-12-27 源码生命周期审计：分支快照边界

已对当前 feature branch 的 `types.ts`、`utils/storyTheaterBranches.ts`、`utils/storyCanon.ts`、`utils/storyTheaterArchive.ts`、`components/date/story/StoryTheater.tsx`、`StoryCanonPanel.tsx`、`StoryPersonGraphPanel.tsx`、`utils/db.ts` 和相关测试做源码级检查，确认：

1. `StoryCanonArchive` 目前只有 archive `updatedAt`；`StoryCanonRecord` 有单记录 `version` 和最多 100 条 previous revisions。revision 不含 archive sequence，因此不能仅凭 record.version 推断某条记录在某次分支 fork 时是否存在。
2. `StoryPersonGraph` 只有 graph `updatedAt`，person / relationship 有 createdAt、updatedAt，但没有版本历史。createdAt / updatedAt 是墙钟时间，不得用作 fork cutoff。
3. 两个档案都在故事家族 root entry；`StoryTheater.tsx` 的保存路径会重新读取 root，Canon 通过 `saveStoryCanonArchiveAtomic` 在 IndexedDB transaction 中按 expectedUpdatedAt CAS 写入，PersonGraph 通过 root reread + preserving save，但没有相同粒度的 graph revision CAS。
4. `forkStoryBranch` 当前事务包含 story_theaters、messages、memory_nodes、memory_vectors、memory_links、event_boxes；它从 parent 读取 entry，并通过 `{ ...parent }` 构造 child。因而 root-only 的 `personGraph` / `storyCanon` 也会被 spread 到 child，虽然面板实际始终定位 root entry。应显式清理 child 上的 root-only duplicate，避免陈旧副本成为未来误读来源。
5. fork transaction 当前没有显式读取 root archive / graph 版本并捕获快照。对 Story-wide / Generation-wide Canon，`canSeeStoryCanonRecord` 当前直接返回 true / generation match；因此后来新增或编辑的 global record 可能进入旧 branch view。PersonGraph 手工无 sourceRefs 的记录则因祖先 selector 的 fail-closed 规则而不可见，缺少“确实在 fork 时已存在”的证据。
6. `normalizeStoryTheater` 会 spread entry，因此新嵌套字段不会立即丢失，但仍需为 snapshot 自身实现严格 schema normalization；不能把未经验证的导入 JSON 当作可信 snapshot。
7. Full backup 已直接包含 `storyTheaters` entries，Canon vectors 单独导出 / 恢复；不需要新 IndexedDB store，但任何 snapshot schema 都必须随 storyTheaters 一起备份、恢复、分支删除和独立用户迁移。

实施方向（先写测试，再落代码）：在现有 branch metadata 中增加显式、不可由时间推断的 fork snapshot；Canon 使用 fork 时捕获的 record ID → version 映射并从 record.revisions 还原历史版本；PersonGraph 因没有 revisions，需要捕获经过父分支可见性过滤的 immutable graph projection，或先为 graph 增加完整 revision ledger。嵌套 fork 必须从 parent branch 的有效 snapshot + parent-local facts 构造，不得读取 root 当前全量数据后误把 fork 后的 global facts带入。snapshot 必须在同一 IndexedDB fork transaction 中捕获；旧 branch 缺 snapshot 时对无来源记录 fail closed，不按 timestamp 补造。

分支局部 Canon 仍遵循 inheritToDescendants；即使记录存在于 root archive，也不能因 snapshot 自动越过该显式继承开关。带来源记录仍须通过 exact forkOriginKeys；snapshot 只补足无来源手工事实的“存在性证明”，不能放宽 source-prefix。


## 2026-12-27: Shared Round-Robin and speaker-private context

- The shared runner owns only scheduling and context routing. It does not own persistence.
- Orchestrators receive drafts only, never the context map.
- A callback receives only the private context of the speaker it is addressing.
- Dispatch receives timeline / drafts only; each app retains its own native write path.
- Story Theater multi-actor generation uses one private prompt per actor plus a director prompt. The director receives public transcript, public scene context and actor drafts, not actor memory blocks or raw affinity inputs.

## 2026-12-27: Explicit message-level knowledge audience

- Assistant-authored transcript history is not automatically public to every character.
- A character sees only assistant messages with a valid knowledge stamp whose recipient list includes that character.
- The director sees only messages stamped `public_story`.
- User-side instructions remain visible as generation instructions but are explicitly not treated as evidence of character knowledge.
- Knowledge acquisition types remain distinct: participant, seen, heard, overheard, reported, inferred. Reported knowledge requires a valid teller in the current story recipient set.
- The default audience is unknown / fail-closed. A compact per-turn UI lets the user explicitly choose public_story or recipients and acquisition mode.
- Current scope is message-level; mixed-event replies need event-level audience segments before the model can safely represent different knowledge scopes within one reply.

## 2026-12-27: Manual facts and historical fork floors

- Source-backed PersonGraph / StoryCanon records must match the verified origin-key prefix.
- Source-less manual records have no message chronology evidence. Include them in a new fork snapshot only when the selected fork floor is the parent branch tip.
- A historical floor fork excludes source-less manual records; never use wall-clock createdAt to infer their story-time position.
- A nested fork inherits the parent's already-frozen snapshot, but does not pull parent-local source-less records created after the parent's fork into an earlier child floor.
- This is a conservative interim boundary. Arbitrary historical placement of manual facts requires explicit revisions / per-branch baseVersion, not a timestamp heuristic.
