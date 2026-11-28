import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { ApplicationOffer } from "@/app/(portal)/mina-sidor/ansokningar/ApplicationOffer";

vi.mock("@/app/(portal)/mina-sidor/ansokningar/OfferResponseForm", () => ({
  OfferResponseForm: ({ offerId }: { offerId: string }) => offerId,
}));
afterEach(() => vi.unstubAllGlobals());

it("shows the Swedish deadline and exposes the response action for complete terms", () => {
  vi.stubGlobal("React", React);
  const offer = { id: "offer-action", expiresAt: "2026-12-01T13:30:00Z" };
  const render = (terms: object) => renderToStaticMarkup(React.createElement(ApplicationOffer, {
    offer: { ...offer, ...terms },
  }));
  expect(render({})).not.toContain("offer-action");
  const html = render({ offeredRent: 8000, offeredStartDate: "2027-01-01", offeredNoticePeriodMonths: 3 });
  expect(html).toMatch(/datetime="2026-12-01T13:30:00Z"/i);
  expect(html).toContain("14:30");
  expect(html).toContain("offer-action");
});
