import type { ApplicationStatus } from "@/lib/database-types";

export const APPLICATION_PROCESS_STEPS = ["Ansökan", "Granskning", "Visning", "Erbjudande", "Avtal"] as const;
const stages: Partial<Record<ApplicationStatus, number>> = {
  DRAFT: 0, SUBMITTED: 0, RECEIVED: 0,
  UNDER_REVIEW: 1, NEEDS_SUPPLEMENT: 1, QUALIFIED: 1, NOT_QUALIFIED: 1,
  VIEWING_OFFERED: 2, VIEWING_BOOKED: 2,
  OFFER_SENT: 3, ACCEPTED: 3, DECLINED: 3,
  CONTRACT_SENT: 4, CONTRACT_SIGNED: 4,
};

/** Current position only: an offer can skip a viewing, and review can be reopened. */
export function applicationProcessStage(status: ApplicationStatus): number | null {
  return stages[status] ?? null;
}

export const employmentLabel = (value: string | null | undefined) => ({
  anstalld: "Anställd", egen_foretagare: "Egen företagare", student: "Student",
  pensionar: "Pensionär", arbetssokande: "Arbetssökande", annat: "Annat",
})[value ?? ""] ?? value ?? "Uppgift saknas";
