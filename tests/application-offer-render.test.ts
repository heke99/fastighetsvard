import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ApplicationOffer } from "@/app/(portal)/mina-sidor/ansokningar/ApplicationOffer";

vi.mock("@/app/(portal)/mina-sidor/ansokningar/OfferResponseForm", () => ({
  OfferResponseForm: ({ offerId }: { offerId: string }) => offerId,
}));
afterEach(() => {vi.unstubAllGlobals();vi.useRealTimers();});

it("shows the Swedish deadline and exposes the response action for complete terms", () => {
  vi.stubGlobal("React", React);
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
  const offer = { id: "offer-action", status: "SENT", expiresAt: "2026-12-01T13:30:00Z" };
  const render = (terms: object) => renderToStaticMarkup(React.createElement(ApplicationOffer, {
    offer: { ...offer, ...terms },
  }));
  expect(render({})).not.toContain("offer-action");
  const html = render({ offeredRent: 8000, offeredStartDate: "2027-01-01", offeredNoticePeriodMonths: 3 });
  expect(html).toMatch(/datetime="2026-12-01T13:30:00.000Z"/i);
  expect(html).toContain("14:30");
  expect(html).toContain("offer-action");
});

it.each(["ACCEPTED","DECLINED","WITHDRAWN","EXPIRED","CANCELLED","REVOKED"])("FAD-017: %s offer never exposes response form",status=>{vi.stubGlobal("React",React);vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));expect(renderToStaticMarkup(React.createElement(ApplicationOffer,{offer:{id:"closed",status,expiresAt:"2026-12-01T13:30:00Z",offeredRent:5000,offeredStartDate:"2027-01-01"}}))).toBe("");});
it("FAD-017: expiry at the exact boundary is not actionable",()=>{vi.stubGlobal("React",React);vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-01T13:30:00Z"));expect(renderToStaticMarkup(React.createElement(ApplicationOffer,{offer:{id:"expired",status:"SENT",expiresAt:"2026-12-01T13:30:00Z",offeredRent:5000,offeredStartDate:"2027-01-01"}}))).toBe("");});

it("FAD170: malformed start day or nonfinite rent never exposes an offer response action",()=>{
  vi.stubGlobal("React",React);vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
  const base={id:"offer-action",status:"SENT",expiresAt:"2026-12-01T13:30:00Z",offeredStartDate:"2027-01-01",offeredRent:5000};
  for(const terms of [{offeredStartDate:"2026-02-30"},{offeredRent:Infinity},{offeredRent:-1}]){
    const html=renderToStaticMarkup(React.createElement(ApplicationOffer,{offer:{...base,...terms}}));
    expect(html).not.toContain("offer-action");
    expect(html).toContain("Kontakta uthyraren");
  }
});
