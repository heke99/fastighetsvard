/** Read complete relation sets without depending on the PostgREST maximum row count. */
export const RELATION_PAGE_SIZE = 500;

export async function readAllRelationRows<T extends { id: string }, E>(
  fetchPage: (afterId: string | null) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[] | null; error: E | null }> {
  const rows: T[] = [];
  let afterId: string | null = null;
  for (;;) {
    const { data, error } = await fetchPage(afterId);
    if (error) return { data: null, error };
    if (!data?.length) return { data: rows, error: null };
    const nextId = data[data.length - 1].id;
    if (nextId === afterId) throw new Error("Relation pagination did not advance");
    rows.push(...data);
    afterId = nextId;
    // A server-side row cap can be lower than the requested page size.
    // Only an empty page proves that the relation has been exhausted.
  }
}
