/** Serialize a UTC database timestamp as an unambiguous instant for clients. */
export function utcTimestampForClient(value: string | null | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i.test(value)) return undefined;
  const timestamp = value.replace(" ", "T");
  // PostgREST omits the zone for timestamp-without-time-zone columns stored in UTC.
  const withZone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(timestamp)
    ? timestamp.replace(/([+-]\d{2})$/, "$1:00")
    : `${timestamp}Z`;
  const instant = new Date(withZone);
  return Number.isFinite(instant.getTime()) ? instant.toISOString() : undefined;
}
