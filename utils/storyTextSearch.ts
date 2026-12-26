/**
 * Shared multi-term text matching used by Story Theater search and Story Canon.
 * Every whitespace-separated query term must occur in the searchable text.
 */
export function matchesAllSearchTerms(text: string, query: string): boolean {
    const terms = String(query ?? '').trim().toLocaleLowerCase().split(/\\s+/).filter(Boolean);
    if (terms.length === 0) return true;
    const searchable = String(text ?? '').toLocaleLowerCase();
    return terms.every(term => searchable.includes(term));
}
