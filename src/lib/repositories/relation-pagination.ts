/** Read complete relation sets without depending on the PostgREST maximum row count. */
export const RELATION_PAGE_SIZE = 500;

export async function readAllRelationRows<T extends { id: string }, E>(
  fetchPage: (afterId: string | null) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[] | null; error: E | null }> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let afterId: string | null = null;
  for (;;) {
    const { data, error } = await fetchPage(afterId);
    if (error) return { data: null, error };
    if (!Array.isArray(data)) throw new Error("Relation pagination returned no valid page");
    if (!data.length) return { data: rows, error: null };
    // Do not assume JS lexical comparison matches PostgreSQL collation.
    // Repeated identities anywhere in the stream prove the cursor is unsafe.
    for (const row of data) {
      if (!row || typeof row.id !== "string" || !row.id.trim() || seen.has(row.id)) {
        throw new Error("Relation pagination did not advance or returned an invalid identity");
      }
      seen.add(row.id);
    }
    const nextId = data[data.length - 1].id;
    rows.push(...data);
    afterId = nextId;
    // A server-side row cap can be lower than the requested page size.
    // Only an empty page proves that the relation has been exhausted.
  }
}
