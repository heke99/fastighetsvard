/**
 * One destination rule for destructive/disposable test harnesses.
 * pg accepts ?host= as an override, so URL.hostname alone is insufficient.
 * Reject every query/fragment before a Client can be constructed. Never echo
 * a rejected connection string: it may contain credentials.
 * @param {string | undefined} value
 * @returns {URL}
 */
export function requireLocalDatabaseUrl(value) {
  const message = 'Local database tests require postgres/postgresql, host 127.0.0.1, and no query parameters or fragment.';
  let database;
  try {
    if (typeof value !== 'string') throw new Error(message);
    database = new URL(value);
  } catch {
    throw new Error(message);
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)
    || database.hostname !== '127.0.0.1' || /[?#]/.test(database.href)) {
    throw new Error(message);
  }
  return database;
}
