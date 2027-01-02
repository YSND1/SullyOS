/**
 * Normalise a drag gesture between graph nodes. A self-edge or incomplete
 * pointer gesture is not a relationship and must never reach persistence.
 */
export function resolveGraphNodeConnection(
    sourceId: unknown,
    targetId: unknown,
): { sourceId: string; targetId: string } | undefined {
    if (typeof sourceId !== 'string' || typeof targetId !== 'string') return undefined;
    const source = sourceId.trim();
    const target = targetId.trim();
    if (!source || !target || source === target) return undefined;
    return { sourceId: source, targetId: target };
}
