export const moveChecklists = {
  move_in: {
    identityVerified: "Identiteten är verifierad",
    inspectionCompleted: "Inflyttningsbesiktningen är genomförd",
    keyReceiptCompleted: "Nycklarna har kvitterats",
    tenantInformationAccepted: "Hyresgästen har bekräftat informationen",
  },
  move_out: {
    inspectionCompleted: "Avflyttningsbesiktningen är genomförd",
    keysReturned: "Nycklarna är återlämnade",
    meterReadingRecorded: "Mätarställningen är dokumenterad",
    settlementReviewed: "Slutavräkningen har granskats",
  },
} as const;

export type MoveChecklistKind = keyof typeof moveChecklists;

export type MoveOutStep = keyof typeof moveChecklists.move_out;
