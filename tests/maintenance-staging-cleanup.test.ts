import { expect, it, vi } from "vitest";
import { cleanupMaintenanceStaging } from "@/lib/repositories/maintenance-files";

const mocks = vi.hoisted(() => ({ from: vi.fn(), list: vi.fn(), remove: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({lt: () => ({ order: () => ({limit: async () => ({data:[]})}) })}) }), storage: { from: mocks.from } }) }));

it("drains multiple expired batches and preserves recent attachments in staging", async () => {
  const old = new Date(Date.now() - 4 * 3_600_000).toISOString();
  const recent = new Date().toISOString();
  let files = Array.from({ length: 215 }, (_, id) => ({
    id: String(id), name: `old-${id}`, created_at: old,
  }));
  files.push({ id: "recent", name: "recent", created_at: recent });
  mocks.from.mockReturnValue({ list: mocks.list, remove: mocks.remove });
  mocks.list.mockImplementation(async () => ({ data: files.slice(0, 100), error: null }));
  mocks.remove.mockImplementation(async (names: string[]) => {
    const deleted = files.filter(file => names.includes(file.name));
    files = files.filter(file => !names.includes(file.name));
    return { data: deleted, error: null };
  });

  await expect(cleanupMaintenanceStaging()).resolves.toEqual({ removed: 215 });
  expect(mocks.from).toHaveBeenCalledWith("maintenance-staging");
  expect(mocks.remove).toHaveBeenCalledTimes(3);
  expect(files.map(file => file.name)).toEqual(["recent"]);
});

it("reports a transient remove error and can retry the same batch", async () => {
  const old = new Date(Date.now() - 4 * 3_600_000).toISOString();
  const file = { id: "file", name: "file", created_at: old };
  mocks.list.mockResolvedValue({ data: [file], error: null });
  mocks.remove.mockResolvedValueOnce({ data: null, error: { message: "unavailable" } });
  await expect(cleanupMaintenanceStaging()).rejects.toThrow("kunde inte ta bort");
  mocks.remove.mockResolvedValueOnce({ data: [file], error: null });
  await expect(cleanupMaintenanceStaging()).resolves.toEqual({ removed: 1 });
});
