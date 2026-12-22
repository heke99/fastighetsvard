const paths: Record<string, string> = {
  admin: "M3 11 12 3 21 11 M5 10V21H10V14H14V21H19V10",
  sok: "M16 16L21 21 M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10",
  fastigheter: "M4 21V3H15V21 M15 9H20V21H3 M8 7H11 M8 11H11 M8 15H11",
  objekt: "M5 21V3H19V21 M3 21H21 M14 13H15",
  annonser: "M3 9H8L20 4V20L8 15H3Z M8 9V15L10 21H6L5 15",
  hyresgaster: "M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7 M4 21V19Q4 14 12 14T20 19V21",
  intresseanmalningar: "M12 21L3 12C-1 5 7 1 12 7C17 1 25 5 21 12Z",
  ansokningar: "M4 3H20V21H4Z M8 8H16 M8 13L11 16L16 11",
  visningar: "M3 6H21V21H3Z M3 11H21 M8 3V8 M16 3V8 M8 15H10 M14 15H16",
  avtal: "M5 3H14L19 8V21H5Z M14 3V8H19 M8 12H16 M8 17L11 15L13 18L16 16",
  omflyttningar: "M3 7H21L17 3 M21 17H3L7 21",
  uppsagningar: "M5 3H19V21H5Z M9 9L15 15 M9 15L15 9",
  fakturor: "M5 21V3H19V21L15 18L12 21L9 18Z M9 8H15 M9 12H13",
  besiktningar: "M8 5H4V21H20V5H16 M8 3H16V7H8Z M8 14L11 17L16 11",
  felanmalan: "M2 21L12 3L22 21Z M12 10V14 M12 17V18",
  arbetsorder: "M3 8H21V21H3Z M8 8V4H16V8 M3 13H21 M12 12V15",
  meddelanden: "M3 5H21V19H3Z M3 5L12 13L21 5",
  entreprenorer: "M3 17Q3 6 12 6T21 17 M2 17H22V20H2Z M10 12V4H14V12",
  rapporter: "M3 3V21H21 M8 16V10 M13 16V5 M18 16V12",
  installningar: "M3 6H8 M12 6H21 M3 17H13 M17 17H21 M8 4H12V8H8Z M13 15H17V19H13Z",
  integrationer: "M4 7Q14 -2 20 9H14 M20 9V3 M20 17Q10 26 4 15H10 M4 15V21",
  webhooks: "M8 8L3 12L8 16 M16 8L21 12L16 16 M14 4L10 20",
  "api-nycklar": "M13 8A5 5 0 1 1 3 8A5 5 0 1 1 13 8 M12 12L21 21 M17 17L20 14",
  anvandare: "M10 8A3 3 0 1 1 4 8A3 3 0 1 1 10 8 M20 8A3 3 0 1 1 14 8A3 3 0 1 1 20 8 M2 20Q2 14 7 14T12 20Q12 14 17 14T22 20",
  revisionslogg: "M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M12 6V12L16 15",
};

export function AdminNavIcon({href}: {href:string}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mx-auto hidden h-6 w-6 lg:block">
    <path d={paths[href.split("/").at(-1)!]} />
  </svg>;
}
