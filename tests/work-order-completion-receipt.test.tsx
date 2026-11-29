import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkOrderActions } from "@/components/admin/WorkOrderActions";

beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());

describe("canonical contractor completion receipts", () => {
  const action = async () => ({ status: "idle" as const });

  it("keeps the received report visible when the completed order can be reopened", () => {
    const html = renderToStaticMarkup(<WorkOrderActions id="synthetic-order" status="DONE" action={action} contractor />);
    expect(html).toContain("Arbetsrapporten är mottagen.");
    expect(html).toContain("väntar på förvaltningens kontroll");
    expect(html).toContain("Begär fortsatt arbete");
    expect(html).toContain('value="IN_PROGRESS"');
    expect(html).not.toContain("Arbetet är godkänt av förvaltningen.");
  });

  it("does not announce receipt before the canonical status is complete", () => {
    const html = renderToStaticMarkup(<WorkOrderActions id="synthetic-order" status="IN_PROGRESS" action={action} contractor />);
    expect(html).not.toContain("Arbetsrapporten är mottagen.");
    expect(html).toContain("Granska före färdigrapportering");
  });

  it("distinguishes management approval from a report still awaiting review", () => {
    const html = renderToStaticMarkup(<WorkOrderActions id="synthetic-order" status="APPROVED" action={action} contractor />);
    expect(html).toContain("Arbetet är godkänt av förvaltningen.");
    expect(html).not.toContain("väntar på förvaltningens kontroll");
    expect(html).not.toContain("Begär fortsatt arbete");
  });
});
