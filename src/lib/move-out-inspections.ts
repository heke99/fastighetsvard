export const moveOutInspectionLabels = {
  PRE_MOVE_OUT: "Förbesiktning",
  FINAL: "Slutbesiktning",
} as const;

export const inspectionActionLabels = {
  book: "Bokad",
  reschedule: "Ombokad",
  cancel: "Avbokad",
} as const;

export type MoveOutInspection = {
  type: keyof typeof moveOutInspectionLabels;
  scheduledAt: string | null;
  completedAt: string | null;
  history: {
    action: keyof typeof inspectionActionLabels;
    previousAt: string | null;
    scheduledAt: string | null;
    changedAt: string;
  }[];
};
