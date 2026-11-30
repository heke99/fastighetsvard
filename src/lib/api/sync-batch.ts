/** A partial import is not a completed success. Failed rows can be retried with the same key. */
export function summarizeSyncBatch(results: { external_id: string; external_system?: string; result: string }[]) {
  const failed = results.filter(row => row.result === "error").length;
  const review = results.filter(row => row.result === "review").length;
  return {
    status: failed === results.length && failed > 0 ? 503 : failed || review ? 207 : 200,
    retryable: failed > 0,
    body: { data: { results, failed, review, succeeded: results.length - failed - review, retryable: failed > 0 } },
  };
}
