import { describe, expect, it } from 'vitest';
import {
    buildStoryEpistemicRecallContextForCharacter,
    buildStoryPersonGraphElements,
    createEmptyStoryPersonGraph,
    createStoryPersonGraphForkSnapshot,
    normalizeStoryPersonGraph,
    selectConfirmedStoryPeople,
    selectConfirmedStoryRelationships,
    selectConfirmedPersonIdentityLinks,
    selectUserConfirmedPersonForCharacter,
    selectVisibleStoryPeople,
    selectVisibleStoryRelationships,
} from './storyPersonGraph';

const source = (branchId: string, messageId = 1, generationId = 'life-1') => ({
    kind: 'story_theater' as const,
    storyId: 'story-1',
    generationId,
    branchId,
    messageId,
    originMessageId: messageId,
    recordedAt: 1000 + messageId,
});
const stableSource = (branchId: string, messageId = 1, generationId = 'life-1') => ({
    ...source(branchId, messageId, generationId),
    originBranchId: branchId,
});

const person = (id: string, branchId: string, generationId = 'life-1') => ({
    id,
    scope: { storyId: 'story-1', branchId, generationId },
    name: id,
    aliases: [],
    state: 'active',
    firstSeenRefs: [source(branchId)],
    sourceRefs: [source(branchId)],
    reviewStatus: 'source_verified',
    createdAt: 1,
    updatedAt: 1,
});

describe('story person graph foundations', () => {
    it('freezes manual and prefix-backed people at fork while excluding later root graph changes', () => {
        const manual = { ...person('manual', 'story-1'), firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const };
        const before = { ...person('before', 'story-1'), firstSeenRefs: [stableSource('story-1', 1)], sourceRefs: [stableSource('story-1', 1)] };
        const future = { ...person('future', 'story-1'), firstSeenRefs: [stableSource('story-1', 9)], sourceRefs: [stableSource('story-1', 9)] };
        const relationship = {
            id: 'manual-link', scope: { storyId: 'story-1', branchId: 'story-1', generationId: 'life-1' },
            fromPersonId: 'manual', toPersonId: 'before', type: 'friend' as const, direction: 'mutual' as const,
            state: 'active' as const, sourceRefs: [], reviewStatus: 'user_confirmed' as const, createdAt: 1, updatedAt: 1,
        };
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [manual, before, future], relationships: [relationship],
        }, 'story-1', 20);
        const snapshot = createStoryPersonGraphForkSnapshot(graph, {
            parentBranchId: 'story-1', rootBranchId: 'story-1',
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: true,
        });
        expect(snapshot.people.map(item => item.id).sort()).toEqual(['before', 'manual']);
        expect(snapshot.relationships.map(item => item.id)).toEqual(['manual-link']);

        const historicalSnapshot = createStoryPersonGraphForkSnapshot(graph, {
            parentBranchId: 'story-1', rootBranchId: 'story-1',
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: false,
        });
        expect(historicalSnapshot.people.map(item => item.id)).toEqual(['before']);
        expect(historicalSnapshot.relationships).toEqual([]);

        const changedManual = { ...manual, name: 'Changed after fork.' };
        const latest = { ...graph, people: [changedManual, before, future, { ...person('late', 'story-1'), firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const }] };
        const visible = selectVisibleStoryPeople(latest, { storyId: 'story-1', branchId: 'child', generationId: 'life-1' }, ['story-1'], [], 'story-1', snapshot);
        expect(visible.map(item => item.id).sort()).toEqual(['before', 'manual']);
        expect(visible.find(item => item.id === 'manual')?.name).toBe('manual');
        expect(selectVisibleStoryRelationships(latest, { storyId: 'story-1', branchId: 'child', generationId: 'life-1' }, ['story-1'], [], 'story-1', snapshot).map(item => item.id))
            .toEqual(['manual-link']);
    });

    it('nested snapshots inherit the parent projection plus only parent-local facts', () => {
        const rootPerson = { ...person('root-person', 'story-1'), firstSeenRefs: [stableSource('story-1', 1)], sourceRefs: [stableSource('story-1', 1)] };
        const rootFuture = { ...person('root-future', 'story-1'), firstSeenRefs: [stableSource('story-1', 4)], sourceRefs: [stableSource('story-1', 4)] };
        const rootGraph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [rootPerson, rootFuture],
            relationships: [{
                id: 'root-future-edge', scope: { storyId: 'story-1', branchId: 'story-1', generationId: 'life-1' },
                fromPersonId: rootPerson.id, toPersonId: rootFuture.id, type: 'friend', direction: 'mutual',
                state: 'active', sourceRefs: [stableSource('story-1', 4)], reviewStatus: 'source_verified', createdAt: 1, updatedAt: 1,
            }],
            identityLinks: [{
                id: 'root-future-identity', fromPersonId: rootPerson.id, toPersonId: rootFuture.id,
                type: 'same_person', sourceRefs: [stableSource('story-1', 4)], reviewStatus: 'source_verified',
                createdInBranchId: 'story-1', createdAt: 1, updatedAt: 1,
            }],
        }, 'story-1', 20);
        const parentSnapshot = createStoryPersonGraphForkSnapshot(rootGraph, {
            parentBranchId: 'story-1', rootBranchId: 'story-1',
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1]), JSON.stringify(['story-1', 'story-1', 4])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: true,
        });
        const parentManual = { ...person('parent-manual', 'parent'), firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const };
        const parentEvidence = { ...person('parent-evidence', 'parent'), firstSeenRefs: [stableSource('parent', 2)], sourceRefs: [stableSource('parent', 2)] };
        const sibling = { ...person('sibling', 'sibling'), firstSeenRefs: [], sourceRefs: [], reviewStatus: 'user_confirmed' as const };
        const latest = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [rootPerson, parentManual, parentEvidence, sibling],
        }, 'story-1', 30);
        const nested = createStoryPersonGraphForkSnapshot(latest, {
            parentBranchId: 'parent', rootBranchId: 'story-1', inheritedSnapshot: parentSnapshot,
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1]), JSON.stringify(['story-1', 'parent', 2])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: true,
        });
        expect(nested.people.map(item => item.id).sort()).toEqual(['parent-evidence', 'parent-manual', 'root-person']);
        expect(nested.relationships.map(item => item.id)).toEqual([]);
        expect(nested.identityLinks.map(item => item.id)).toEqual([]);
        const nestedHistorical = createStoryPersonGraphForkSnapshot(latest, {
            parentBranchId: 'parent', rootBranchId: 'story-1', inheritedSnapshot: parentSnapshot,
            verifiedOriginKeys: [JSON.stringify(['story-1', 'story-1', 1]), JSON.stringify(['story-1', 'parent', 2])],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: false,
        });
        expect(nestedHistorical.people.map(item => item.id).sort()).toEqual(['parent-evidence', 'root-person']);
    });

    it('keeps relationship endpoints inside the 10,000 retained people', () => {
        const people = Array.from({ length: 10_001 }, (_, index) => person(`person-${index}`, 'main'));
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people,
            relationships: [{
                id: 'edge-to-truncated-person',
                scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' },
                fromPersonId: 'person-0',
                toPersonId: 'person-10000',
                type: 'friend',
                direction: 'mutual',
                state: 'active',
                sourceRefs: [source('main')],
                reviewStatus: 'source_verified',
                createdAt: 1,
                updatedAt: 1,
            }],
        }, 'story-1', 20);
        expect(graph.people).toHaveLength(10_000);
        expect(graph.relationships).toEqual([]);
        expect(normalizeStoryPersonGraph(graph, 'story-1', 20).relationships).toEqual([]);
    });

    it('creates an empty, versioned graph bound to one story family', () => {
        expect(createEmptyStoryPersonGraph('story-1', 10)).toEqual({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [],
            relationships: [],
            identityLinks: [],
            updatedAt: 10,
        });
    });

    it('drops malformed, duplicate, and foreign-story people without guessing identities', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                person('p1', 'main'),
                person('p1', 'branch-a'),
                { ...person('p2', 'main'), scope: { storyId: 'story-other', branchId: 'main', generationId: 'life-1' } },
                { ...person('p3', 'main'), name: '  ' },
            ],
            relationships: [],
            identityLinks: [],
        }, 'story-1', 20);
        expect(graph.people.map(item => item.id)).toEqual(['p1']);
    });

    it('deduplicates aliases and evidence references while retaining original floor identity', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [{
                ...person('p1', 'main'),
                aliases: ['谢寻', ' 谢寻 ', 'Xie Xun', 'p1'],
                sourceRefs: [source('main', 7), source('main', 7), { ...source('main', 8), originMessageId: 0 }],
            }],
        }, 'story-1', 20);
        expect(graph.people[0].aliases).toEqual(['谢寻', 'Xie Xun']);
        expect(graph.people[0].sourceRefs).toHaveLength(1);
        expect(graph.people[0].sourceRefs[0].originMessageId).toBe(7);
    });

    it('rejects source evidence copied from a sibling branch or another generation', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [{
                ...person('p1', 'branch-a', 'life-1'),
                sourceRefs: [source('branch-a'), source('branch-b'), { ...source('branch-a', 3), generationId: 'life-2' }],
            }],
        }, 'story-1', 20);
        expect(graph.people[0].sourceRefs.map(ref => ref.branchId)).toEqual(['branch-a']);
        expect(graph.people[0].sourceRefs).toHaveLength(1);
    });

    it('does not invent missing story or origin-floor source references', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [{
                ...person('p1', 'main'),
                reviewStatus: 'source_verified',
                sourceRefs: [
                    source('main', 1),
                    { ...source('main', 2), storyId: undefined },
                    { ...source('main', 3), originMessageId: undefined },
                ],
            }],
        }, 'story-1', 20);
        expect(graph.people[0].sourceRefs).toHaveLength(1);
        expect(graph.people[0].reviewStatus).toBe('source_verified');
    });

    it('downgrades source-verified records without evidence and exposes only confirmed facts to prompts', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                { ...person('confirmed-person', 'main'), sourceRefs: [stableSource('main')], firstSeenRefs: [stableSource('main')] },
                { ...person('confirmed-peer', 'main'), sourceRefs: [stableSource('main')], firstSeenRefs: [stableSource('main')] },
                { ...person('inferred-person', 'main'), reviewStatus: 'ai_inferred' },
                { ...person('unproven-person', 'main'), reviewStatus: 'source_verified', sourceRefs: [], firstSeenRefs: [] },
            ],
            relationships: [
                { id: 'confirmed-edge', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'confirmed-person', toPersonId: 'confirmed-peer', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [source('main')], reviewStatus: 'user_confirmed', createdAt: 1, updatedAt: 1 },
                { id: 'edge-to-inferred-person', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'confirmed-person', toPersonId: 'inferred-person', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [source('main')], reviewStatus: 'user_confirmed', createdAt: 1, updatedAt: 1 },
                { id: 'inferred-edge', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'confirmed-person', toPersonId: 'unproven-person', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [], reviewStatus: 'ai_inferred', createdAt: 1, updatedAt: 1 },
            ],
        }, 'story-1', 20);
        expect(graph.people.find(item => item.id === 'unproven-person')?.reviewStatus).toBe('pending_review');
        expect(selectConfirmedStoryPeople(graph, { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }).map(item => item.id)).toEqual(['confirmed-person', 'confirmed-peer']);
        expect(selectConfirmedStoryRelationships(graph, { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }).map(item => item.id)).toEqual(['confirmed-edge']);
    });

    it('builds Cytoscape nodes and edges only for present people', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [person('p1', 'main'), person('p2', 'main')],
            relationships: [
                { id: 'r1', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'p1', toPersonId: 'p2', type: 'spouse', direction: 'mutual', state: 'active', sourceRefs: [source('main')], reviewStatus: 'user_confirmed', createdAt: 1, updatedAt: 1 },
                { id: 'r2', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'p1', toPersonId: 'missing', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [], reviewStatus: 'pending_review', createdAt: 1, updatedAt: 1 },
            ],
        }, 'story-1', 20);
        const elements = buildStoryPersonGraphElements(graph.people, graph.relationships);
        expect(elements.nodes).toHaveLength(2);
        expect(elements.edges).toHaveLength(1);
        expect(elements.edges[0].data.label).toBe('夫妻');
    });

    it('keeps relationships branch- and generation-scoped, and rejects cross-generation edges', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                person('p1', 'main', 'life-1'),
                person('p2', 'main', 'life-1'),
                person('p3', 'main', 'life-2'),
            ],
            relationships: [
                { id: 'r1', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'p1', toPersonId: 'p2', type: 'spouse', direction: 'mutual', state: 'active', sourceRefs: [source('main')], reviewStatus: 'source_verified', createdAt: 1, updatedAt: 1 },
                { id: 'r2', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'p1', toPersonId: 'p3', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [source('main')], reviewStatus: 'source_verified', createdAt: 1, updatedAt: 1 },
            ],
        }, 'story-1', 20);
        expect(graph.relationships.map(item => item.id)).toEqual(['r1']);
    });

    it('exposes ancestor history only when explicitly supplied; sibling branches remain hidden', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                { ...person('root-person', 'main'), sourceRefs: [stableSource('main')], firstSeenRefs: [stableSource('main')] },
                { ...person('late-parent-person', 'main'), sourceRefs: [stableSource('main', 99)], firstSeenRefs: [stableSource('main', 99)] },
                { ...person('unproven-parent-person', 'main'), sourceRefs: [], firstSeenRefs: [] },
                person('branch-a-person', 'branch-a'),
                person('branch-b-person', 'branch-b'),
            ],
            relationships: [
                { id: 'r-main', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'root-person', toPersonId: 'root-person', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [], reviewStatus: 'pending_review', createdAt: 1, updatedAt: 1 },
                { id: 'r-main-future', scope: { storyId: 'story-1', branchId: 'main', generationId: 'life-1' }, fromPersonId: 'root-person', toPersonId: 'root-person', type: 'enemy', direction: 'mutual', state: 'active', sourceRefs: [stableSource('main', 99)], reviewStatus: 'user_confirmed', createdAt: 1, updatedAt: 1 },
                { id: 'r-a', scope: { storyId: 'story-1', branchId: 'branch-a', generationId: 'life-1' }, fromPersonId: 'root-person', toPersonId: 'branch-a-person', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [], reviewStatus: 'pending_review', createdAt: 1, updatedAt: 1 },
                { id: 'r-b', scope: { storyId: 'story-1', branchId: 'branch-b', generationId: 'life-1' }, fromPersonId: 'root-person', toPersonId: 'branch-b-person', type: 'friend', direction: 'mutual', state: 'active', sourceRefs: [], reviewStatus: 'pending_review', createdAt: 1, updatedAt: 1 },
            ],
        }, 'story-1', 20);
        const target = { storyId: 'story-1', branchId: 'branch-a', generationId: 'life-1' };
        const forkOriginKeys = [JSON.stringify(['story-1', 'main', 1])];
        const visible = selectVisibleStoryPeople(graph, target, ['main'], forkOriginKeys);
        expect(visible.map(item => item.id)).toEqual(['root-person', 'branch-a-person']);
        expect(selectVisibleStoryRelationships(graph, target, ['main'], forkOriginKeys).map(item => item.id)).toEqual(['r-a']);
        expect(selectVisibleStoryPeople(graph, target, ['main'], []).map(item => item.id)).toEqual(['branch-a-person']);
        expect(selectVisibleStoryPeople(graph, { storyId: 'story-1', branchId: 'branch-a', generationId: 'life-2' }, ['main'])).toEqual([]);
    });

    it('resolves a character profile only through an explicit user-confirmed link in the exact branch and generation', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                { ...person('confirmed', 'main'), characterProfileId: 'char-1', characterProfileLinkStatus: 'user_confirmed' },
                { ...person('pending', 'main'), characterProfileId: 'char-2', characterProfileLinkStatus: 'pending_review' },
                { ...person('other-life', 'main', 'life-2'), characterProfileId: 'char-3', characterProfileLinkStatus: 'user_confirmed' },
                { ...person('other-branch', 'branch-a'), characterProfileId: 'char-4', characterProfileLinkStatus: 'user_confirmed' },
            ],
        }, 'story-1', 20);
        const target = { storyId: 'story-1', branchId: 'main', generationId: 'life-1' };
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-1', target)?.id).toBe('confirmed');
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-2', target)).toBeUndefined();
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-3', target)).toBeUndefined();
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-4', target)).toBeUndefined();
        expect(selectUserConfirmedPersonForCharacter(graph, 'matching-name-is-not-a-link', target)).toBeUndefined();
    });

    it('inherits a confirmed character mapping only when its source is inside the verified fork prefix', () => {
        const inherited = {
            ...person('parent-person', 'main'),
            sourceRefs: [stableSource('main')],
            firstSeenRefs: [stableSource('main')],
            characterProfileId: 'char-parent',
            characterProfileLinkStatus: 'user_confirmed' as const,
        };
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1', people: [inherited],
        }, 'story-1', 20);
        const target = { storyId: 'story-1', branchId: 'child', generationId: 'life-1' };
        const keys = [JSON.stringify(['story-1', 'main', 1])];
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-parent', target, ['main'], keys)?.id).toBe('parent-person');
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-parent', target, ['main'], [])).toBeUndefined();
        const futureGraph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [{ ...inherited, sourceRefs: [stableSource('main', 9)], firstSeenRefs: [stableSource('main', 9)] }],
        }, 'story-1', 20);
        expect(selectUserConfirmedPersonForCharacter(futureGraph, 'char-parent', target, ['main'], keys)).toBeUndefined();
    });

    it('uses the confirmed story identity namespace while validating root-scoped evidence', () => {
        const evidence = {
            ...stableSource('main'),
            storyId: 'root-record-id',
        };
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'root-record-id',
            people: [{
                ...person('parent-person', 'main'),
                scope: { storyId: 'root-record-id', branchId: 'main', generationId: 'life-1' },
                firstSeenRefs: [evidence],
                sourceRefs: [evidence],
                characterProfileId: 'char-parent',
                characterProfileLinkStatus: 'user_confirmed',
            }],
        }, 'root-record-id', 20);
        const target = { storyId: 'root-record-id', branchId: 'child', generationId: 'life-1' };
        const keys = [JSON.stringify(['confirmed-story-identity', 'main', 1])];
        expect(selectUserConfirmedPersonForCharacter(
            graph, 'char-parent', target, ['main'], keys, 'confirmed-story-identity',
        )?.id).toBe('parent-person');
        expect(selectUserConfirmedPersonForCharacter(
            graph, 'char-parent', target, ['main'], keys,
        )).toBeUndefined();
    });

    it('builds a fail-closed recall context when no explicit profile mapping exists', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                { ...person('confirmed', 'main'), characterProfileId: 'char-1', characterProfileLinkStatus: 'user_confirmed' },
            ],
        }, 'story-1', 20);
        const target = { storyId: 'story-1', branchId: 'main', generationId: 'life-1' };
        const known = buildStoryEpistemicRecallContextForCharacter(graph, 'char-1', target);
        expect(known.requester.personId).toBe('confirmed');
        const cutoffContext = buildStoryEpistemicRecallContextForCharacter(graph, 'char-1', target, [], [], 'story-1', undefined, { main: 12 });
        expect(cutoffContext.requester.ancestorCutoffs).toEqual({ main: 12 });
        const sharedContext = buildStoryEpistemicRecallContextForCharacter(graph, 'char-1', target, [], [], 'story-1', undefined, { main: 12 }, ['sibling'], { sibling: { main: 10 } });
        expect(sharedContext.requester.sharedBranchIds).toEqual(['sibling']);
        expect(sharedContext.requester.sharedBranchAncestorCutoffs).toEqual({ sibling: { main: 10 } });
        const unknown = buildStoryEpistemicRecallContextForCharacter(graph, 'same-name-char', target);
        expect(unknown.requester.personId).toBe('');
    });

    it('refuses ambiguous duplicate confirmed profile bindings', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [
                { ...person('one', 'main'), characterProfileId: 'char-1', characterProfileLinkStatus: 'user_confirmed' },
                { ...person('two', 'main'), characterProfileId: 'char-1', characterProfileLinkStatus: 'user_confirmed' },
            ],
        }, 'story-1', 20);
        expect(selectUserConfirmedPersonForCharacter(graph, 'char-1', {
            storyId: 'story-1', branchId: 'main', generationId: 'life-1',
        })).toBeUndefined();
    });

    it('resolves one character profile to different confirmed people by exact Generation scope', () => {
        const firstLife = {
            ...person('same-character-first-life', 'main', 'life-1'),
            characterProfileId: 'char-1',
            characterProfileLinkStatus: 'user_confirmed' as const,
        };
        const secondLife = {
            ...person('same-character-second-life', 'main', 'life-2'),
            firstSeenRefs: [source('main', 2, 'life-2')],
            sourceRefs: [source('main', 2, 'life-2')],
            characterProfileId: 'char-1',
            characterProfileLinkStatus: 'user_confirmed' as const,
        };
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [firstLife, secondLife],
        }, 'story-1', 20);

        const firstContext = buildStoryEpistemicRecallContextForCharacter(
            graph, 'char-1', { storyId: 'story-1', branchId: 'main', generationId: 'life-1' },
        );
        const secondContext = buildStoryEpistemicRecallContextForCharacter(
            graph, 'char-1', { storyId: 'story-1', branchId: 'main', generationId: 'life-2' },
        );
        expect(firstContext.requester.personId).toBe(firstLife.id);
        expect(secondContext.requester.personId).toBe(secondLife.id);
    });

    it('keeps explicitly confirmed cross-generation identity links inside a branch snapshot', () => {
        const first = {
            id: 'first-life-person', scope: { storyId: 'story-1', branchId: 'story-1', generationId: 'life-1' },
            name: 'First life', aliases: [], state: 'active' as const, firstSeenRefs: [], sourceRefs: [],
            reviewStatus: 'user_confirmed' as const, characterProfileId: 'char-1', characterProfileLinkStatus: 'user_confirmed' as const,
            createdAt: 1, updatedAt: 1,
        };
        const second = {
            id: 'second-life-person', scope: { storyId: 'story-1', branchId: 'story-1', generationId: 'life-2' },
            name: 'Second life', aliases: [], state: 'active' as const, firstSeenRefs: [], sourceRefs: [],
            reviewStatus: 'user_confirmed' as const, createdAt: 1, updatedAt: 1,
        };
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1', people: [first, second],
            identityLinks: [{ id: 'reincarnation', fromPersonId: first.id, toPersonId: second.id, type: 'reincarnation_of',
                sourceRefs: [], reviewStatus: 'user_confirmed', createdInBranchId: 'story-1', createdAt: 1, updatedAt: 1 }],
        }, 'story-1', 20);
        const snapshot = createStoryPersonGraphForkSnapshot(graph, {
            parentBranchId: 'story-1', rootBranchId: 'story-1', verifiedOriginKeys: [],
            originKeyStoryId: 'story-1', parentPrefixVerified: true, includeUnreferencedManualRecords: true,
        });
        const context = buildStoryEpistemicRecallContextForCharacter(
            graph, 'char-1', { storyId: 'story-1', branchId: 'child', generationId: 'life-1' },
            ['story-1'], [], 'story-1', snapshot,
        );
        expect(context.requester.personId).toBe(first.id);
        expect(context.identityLinks.map(link => link.type)).toEqual(['reincarnation_of']);
    });

    it('limits identity links to the current branch when no ancestors are supplied', () => {
        const root = {
            ...person('root-person', 'main'),
            characterProfileId: 'char-root',
            characterProfileLinkStatus: 'user_confirmed' as const,
        };
        const sibling = person('sibling-person', 'sibling');
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [root, sibling],
            identityLinks: [{
                id: 'sibling-only-link',
                fromPersonId: root.id,
                toPersonId: sibling.id,
                type: 'reincarnation_of',
                sourceRefs: [source('sibling')],
                reviewStatus: 'user_confirmed',
                createdInBranchId: 'sibling',
                createdAt: 1,
                updatedAt: 1,
            }],
        }, 'story-1', 20);
        const context = buildStoryEpistemicRecallContextForCharacter(
            graph, 'char-root', { storyId: 'story-1', branchId: 'main', generationId: 'life-1' },
        );
        expect(context.identityLinks).toEqual([]);
    });

    it('recovers verified ancestor identity links omitted by an older fork snapshot', () => {
        const rootPerson = {
            ...person('root-person', 'child-branch'),
            characterProfileId: 'char-root',
            characterProfileLinkStatus: 'user_confirmed' as const,
        };
        const parentPerson = {
            ...person('parent-person', 'parent-branch'),
            sourceRefs: [stableSource('parent-branch')],
            firstSeenRefs: [stableSource('parent-branch')],
        };
        const identityLink = {
            id: 'verified-parent-identity',
            fromPersonId: rootPerson.id,
            toPersonId: parentPerson.id,
            type: 'same_person' as const,
            sourceRefs: [stableSource('parent-branch')],
            reviewStatus: 'source_verified' as const,
            createdInBranchId: 'parent-branch',
            createdAt: 1,
            updatedAt: 1,
        };
        const baseGraph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [rootPerson, parentPerson], identityLinks: [identityLink],
        }, 'story-1', 20);
        const oldForkSnapshot = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph', version: 1, storyId: 'story-1',
            people: [rootPerson, parentPerson], identityLinks: [],
        }, 'story-1', 20);
        const context = buildStoryEpistemicRecallContextForCharacter(
            baseGraph,
            'char-root',
            { storyId: 'story-1', generationId: 'life-1', branchId: 'child-branch' },
            ['parent-branch'],
            [JSON.stringify(['story-1', 'parent-branch', 1])],
            'story-1',
            oldForkSnapshot,
        );
        expect(context.identityLinks).toEqual([{
            fromPersonId: rootPerson.id,
            toPersonId: parentPerson.id,
            type: 'same_person',
            reviewStatus: 'source_verified',
        }]);
    });

    it('does not expose inferred cross-world identity mappings as confirmed identity', () => {
        const graph = normalizeStoryPersonGraph({
            schema: 'sullyos.story-person-graph',
            version: 1,
            storyId: 'story-1',
            people: [person('p1', 'main'), person('p2', 'branch-a', 'life-2')],
            identityLinks: [
                { id: 'inferred', fromPersonId: 'p1', toPersonId: 'p2', type: 'reincarnation_of', sourceRefs: [], reviewStatus: 'ai_inferred', createdAt: 1, updatedAt: 1 },
                { id: 'confirmed', fromPersonId: 'p1', toPersonId: 'p2', type: 'reincarnation_of', sourceRefs: [source('branch-a')], reviewStatus: 'user_confirmed', createdAt: 1, updatedAt: 1 },
            ],
        }, 'story-1', 20);
        expect(selectConfirmedPersonIdentityLinks(graph, 'p1').map(item => item.id)).toEqual(['confirmed']);
    });
});
