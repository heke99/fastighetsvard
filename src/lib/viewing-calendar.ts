import { utcTimestampForClient } from "@/lib/utc-timestamp";

function text(value: string) { return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,"); }
function timestamp(value: string) {
  const utc = utcTimestampForClient(value);
  if (!utc) throw new Error("Ogiltig kalendertid.");
  return utc.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}
/** RFC 5545 lines are limited to 75 octets, including the continuation space. */
function fold(value: string) {
  const lines: string[] = []; let line = ""; let bytes = 0;
  for (const character of value) {
    const size = new TextEncoder().encode(character).length;
    if (bytes + size > 75) { lines.push(line); line = " "; bytes = 1; }
    line += character; bytes += size;
  }
  lines.push(line);
  return lines.join("\r\n");
}

export function viewingCalendar(input: { uid: string; title: string; startsAt: string; endsAt: string; location: string; notes?: string | null; waitlisted: boolean }, now = new Date()) {
  const start = utcTimestampForClient(input.startsAt), end = utcTimestampForClient(input.endsAt);
  if (!start || !end || end <= start || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.uid)) throw new Error("Ogiltig kalenderpost.");
  const description = [input.waitlisted ? "Du står på väntelista. Din visningsplats är ännu inte bekräftad." : "Din visningsplats är bokad.", input.notes, "Aktuell bokning och avbokning finns på Mina sidor."].filter(Boolean).join("\n\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FaddeBo//Visningar//SV", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:${input.uid}@viewings.faddebo`, `DTSTAMP:${timestamp(now.toISOString())}`, `DTSTART:${timestamp(start)}`, `DTEND:${timestamp(end)}`, `SUMMARY:${text(`Visning: ${input.title}${input.waitlisted ? " (väntelista)" : ""}`)}`, `LOCATION:${text(input.location)}`, `DESCRIPTION:${text(description)}`, `STATUS:${input.waitlisted ? "TENTATIVE" : "CONFIRMED"}`, "END:VEVENT", "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
