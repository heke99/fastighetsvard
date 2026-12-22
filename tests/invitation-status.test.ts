import {describe,it,expect} from "vitest";
import {invitationPresentation} from "@/lib/invitation-status";
describe("FAD-232 invitation status",()=>{
 const now=Date.parse("2026-11-28T12:00:00Z");
 const invitation={expiresAt:"2026-12-01T12:00:00Z"};
 it("never treats a pending record as delivery confirmation",()=>expect(invitationPresentation(invitation,now)).toEqual({label:"Aktiv länk skapad – leverans ej verifierad",active:true,hasHistory:true}));
 it.each([{revokedAt:"2026-11-27T12:00:00Z"},{lockedAt:"2026-11-27T12:00:00Z"},{acceptedAt:"2026-11-27T12:00:00Z"},{expiresAt:"2026-11-28T12:00:00Z"}])("reports a non-usable link", fields=>expect(invitationPresentation({...invitation,...fields},now)).toMatchObject({active:false,hasHistory:true}));
});

import {portalAccountStatus} from "@/lib/invitation-status";
it("K50 distinguishes activity, verification and matching mailboxes",()=>{
 const account={email:"mail@example.invalid",isActive:true,emailVerifiedAt:new Date()};
 expect(portalAccountStatus(null,"").label).toContain("Inget");
 expect(portalAccountStatus({...account,isActive:false},account.email).label).toContain("Avstängt");
 expect(portalAccountStatus({...account,emailVerifiedAt:null},account.email).label).toContain("väntar");
 expect(portalAccountStatus(account,"other@example.invalid").channel).toContain("skiljer");
 expect(portalAccountStatus(account," MAIL@example.invalid ").channel).toContain("matchar");
});
