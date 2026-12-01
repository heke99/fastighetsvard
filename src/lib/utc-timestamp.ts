/** Serialize a UTC database timestamp as an unambiguous instant for clients. */
export function utcTimestampForClient(value: string | null | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i.test(value)) return undefined;
  // Date accepts rollover dates (e.g. February 30 and 24:00).
  // Database timestamps must identify a real day and a real clock time.
  const day = value.slice(0, 10);
  const calendar = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== day ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value.slice(11, 19))) return undefined;
  const timestamp = value.replace(" ", "T");
  // PostgREST omits the zone for timestamp-without-time-zone columns stored in UTC.
  const withZone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(timestamp)
    ? timestamp.replace(/([+-]\d{2})$/, "$1:00")
    : `${timestamp}Z`;
  const instant = new Date(withZone);
  return Number.isFinite(instant.getTime()) ? instant.toISOString() : undefined;
}
