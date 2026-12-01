/** Preserve input order and individual results without exhausting mobile connections. */
export async function settleWithConcurrency<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Invalid concurrency limit");
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {
    while (next < items.length) {
      const index = next++;
      try { results[index] = {status:"fulfilled",value:await task(items[index])}; }
      catch (reason) { results[index] = {status:"rejected",reason}; }
    }
  }));
  return results;
}
