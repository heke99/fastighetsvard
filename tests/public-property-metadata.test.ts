import { expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/(public)/vara-fastigheter/[id]/page";

vi.mock("@/lib/repositories/public-catalog", () => ({
  getPublicProperty: async (id: string) => id === "hidden" ? null : {
    name: id === "a" ? "Eken" : "Linden", address: "Testgatan", city: "Motala",
  },
}));

it("sets distinct metadata for public properties and suppresses indexing when absent", async () => {
  const metadata = (id: string) => generateMetadata({ params: Promise.resolve({ id }) });
  expect(await metadata("a")).toMatchObject({ title: "Eken – Motala", alternates: { canonical: "/vara-fastigheter/a" } });
  expect(await metadata("b")).toMatchObject({ title: "Linden – Motala", alternates: { canonical: "/vara-fastigheter/b" } });
  expect(await metadata("hidden")).toEqual({ robots: { index: false } });
});
