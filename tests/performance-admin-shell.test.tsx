import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { AdminNav } from "@/app/admin/AdminNav";
import ImportPage from "@/app/admin/hyresgaster/import/page";

const reads = vi.hoisted(() => ({ history: vi.fn(), selected: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "actor", organizationId: "org", permissions: ["imports:create"] }) }));
vi.mock("@/lib/repositories/admin-records", () => ({ listAdminImportJobs: reads.history }));
vi.mock("@/lib/repositories/tenant-import-records", () => ({ tenantImportJobCommand: reads.selected }));
vi.mock("@/app/admin/hyresgaster/import/ImportInteractive", () => ({ ImportInteractive: () => null }));
vi.mock("@/app/admin/hyresgaster/import/kontakter/ContactForm", () => ({ ContactForm: () => null }));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("renders independent admin links while counters are pending and waits for the correct work-order destination", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(<AdminNav permissions={["*"]} pendingCounts={new Promise(() => {})} />);
  expect(html).toContain('href="/admin/hyresgaster"');
  expect(html).toContain('aria-busy="true"');
  expect(html).not.toContain('href="/admin/arbetsorder"');
});

it("starts the selected import and page two concurrently and keeps history on a failed job read", async () => {
  vi.stubGlobal("React", React);
  let finish!: () => void;
  reads.history.mockReturnValueOnce(new Promise(resolve => {
    finish = () => resolve({ items: [], total: 40 });
  }));
  reads.selected.mockRejectedValueOnce(new Error("unavailable"));
  const view = ImportPage({ searchParams: Promise.resolve({ jobb: "job", sida: "2", sidstorlek: "25", status: "PAUSED" }) });
  await vi.waitFor(() => expect(reads.selected).toHaveBeenCalledWith({
    organizationId: "org", actorUserId: "actor", command: "read", jobId: "job",
  }));
  expect(reads.history).toHaveBeenCalledWith("org", "tenants", "PAUSED", 25, 25);
  finish();
  const html = renderToStaticMarkup(await view);
  expect(html).toContain("Importlogg");
  expect(html).toContain("Det sparade importjobbet kunde inte hämtas");
});

it("surfaces failed history reads and skips the job lookup without an ID", async () => {
  reads.history.mockRejectedValueOnce(new Error("history failed"));
  await expect(ImportPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("history failed");
  expect(reads.selected).not.toHaveBeenCalled();
});
