// Supabase returns at most `max_rows` (1000 by default) per request and does so silently.
// fetchAll pages through a query until every row has been read.

// Keep at or below the project's "Max rows" API setting.
export const PAGE_SIZE = 500;

interface PagedQuery {
  order(column: string): PagedQuery;
  range(from: number, to: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
}

/** `build` must return a new query on every call. `tieBreaker` must be unique, so pages never overlap. */
export async function fetchAll(
  build: () => unknown,
  { tieBreaker = 'id', max = Infinity }: { tieBreaker?: string; max?: number } = {}
): Promise<{ data: any[] | null; error: { message: string } | null }> {
  const rows: any[] = [];
  while (rows.length < max) {
    const size = Math.min(PAGE_SIZE, max - rows.length);
    const { data, error } = await (build() as PagedQuery)
      .order(tieBreaker)
      .range(rows.length, rows.length + size - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < size) break;
  }
  return { data: rows, error: null };
}
