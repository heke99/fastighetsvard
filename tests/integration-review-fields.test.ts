import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ReviewMatchFields } from "@/app/admin/integrationer/ReviewMatchFields";

const persons = [{ id: "p1", firstName: "Test", lastName: "Person" }];

it("shows the payment invoice reference and omits person matching", () => {
  const html = renderToStaticMarkup(createElement(ReviewMatchFields, {
    reviewId: "payment", entityType: "payment", invoiceId: "invoice-42", persons,
  }));
  expect(html).toContain("invoice-42");
  expect(html).toContain("fakturan är importerad");
  expect(html).not.toContain("personId");
});

it.each(["invoice", "customer"])("requires person matching for %s", (entityType) => {
  const html = renderToStaticMarkup(createElement(ReviewMatchFields, { reviewId: "review", entityType, persons }));
  expect(html).toMatch(/<select[^>]*name="personId"[^>]*required/);
  expect(html).toContain('value="p1"');
});

it("FAD-207: contract reference review explains immutable identity without a person selection",()=>{
 const html=renderToStaticMarkup(createElement(ReviewMatchFields,{reviewId:"contract-review",entityType:"contract",persons}));
 expect(html).toContain("redan bunden");
 expect(html).not.toContain('name="personId"');
});

it("K90 distinguishes customers without email and requires explicit confirmation", () => {
  const html = renderToStaticMarkup(createElement(ReviewMatchFields, {
    reviewId: "review", entityType: "customer", persons: [...persons, { ...persons[0], id: "p2" }],
  }));
  expect(html).toContain("Kund-ID p1");
  expect(html).toContain("Kund-ID p2");
  expect(html).toMatch(/type="checkbox"[^>]*required/);
});
