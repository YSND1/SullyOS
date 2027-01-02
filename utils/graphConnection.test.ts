import { describe, expect, it } from 'vitest';
import { resolveGraphNodeConnection } from './graphConnection';

describe('graph node drag connections', () => {
    it('preserves source to target direction for two different nodes', () => {
        expect(resolveGraphNodeConnection('event-a', 'event-b')).toEqual({
            sourceId: 'event-a',
            targetId: 'event-b',
        });
    });

    it('does not create self-edges, empty edges or edges from non-string node IDs', () => {
        expect(resolveGraphNodeConnection('event-a', 'event-a')).toBeUndefined();
        expect(resolveGraphNodeConnection(' ', 'event-b')).toBeUndefined();
        expect(resolveGraphNodeConnection('event-a', '')).toBeUndefined();
        expect(resolveGraphNodeConnection(undefined, 'event-b')).toBeUndefined();
        expect(resolveGraphNodeConnection('event-a', 3)).toBeUndefined();
    });
});
