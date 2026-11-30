export const RENTAL_OCCUPANCY_DEFINITION = "Aktuell avtalsbeläggning är andelen av hyresbeståndets objekt som har ett aktivt avtal på referensdagen i svensk tid. Startdag och slutdag ingår; bekräftad uppsägning kan tidigarelägga slutdagen. Varje objekt räknas en gång. Hyresbeståndet utesluter försäljningsobjekt, sålda, arkiverade och ej uthyrningsbara objekt. Objekt som renoveras eller är spärrade ingår. Tillgängligt utbud är objekt med status Publicerad eller Ansökan öppen som saknar aktuellt aktivt avtal.";

export type RentalOccupancySummary = {
  referenceDay: string;
  eligible: number;
  occupied: number;
  available: number;
  vacant: number;
  property: { id: string; name: string } | null;
  unitType: string | null;
};

export const rentalOccupancyRate = (occupied: number, eligible: number) => eligible > 0 ? Math.round(occupied / eligible * 1000) / 10 : 0;
