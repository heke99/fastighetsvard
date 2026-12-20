import { beforeEach, expect, it, vi } from "vitest";
import { cleanupMaintenanceUploads, reserveMaintenanceUpload } from "@/lib/repositories/maintenance-upload-recovery";

const state = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient: state.client}));
const key = "org/work-orders/order/before/" + "a".repeat(64) + ".png";
const remove = vi.fn(), info = vi.fn(), update = vi.fn(), clear = vi.fn(), reserve = vi.fn();
let linked = false, won = true, lookupError = false;
beforeEach(() => {
  vi.clearAllMocks();
  linked = false; won = true; lookupError = false;
  remove.mockResolvedValue({error:null});
  info.mockResolvedValue({data:null,error:{status:404}});
  reserve.mockResolvedValue({error:null});
  state.client.mockReturnValue({
    from: (table: string) => {
      const q = {
        eq: () => q, select: () => q, lt: () => q, order: () => q,
        upsert: reserve,
        update: (data: unknown) => {update(data);return q;},
        delete: () => {clear();return q;},
        maybeSingle: async () => ({data:won ? {storageKey:key} : null}),
        limit: async () => table === "Document"
          ? { data: linked ? [{id:"still-used"}] : [], error:lookupError ? {code:"offline"} : null }
          : { data: [{storageKey:key,notBefore:"2026-01-01",removed:false}] },
      };
      return q;
    },
    storage:{from: () => ({remove,info})},
  });
});
it("fails closed if a pending upload cannot be recorded", async () => {
  reserve.mockResolvedValueOnce({error:{code:"offline"}});
  await expect(reserveMaintenanceUpload(key)).rejects.toThrow();
});
it("expires an abandoned upload only after confirming absence", async () => {
  await cleanupMaintenanceUploads();
  expect(remove).toHaveBeenCalledWith([key]);
  expect(info).toHaveBeenCalledWith(key);
  expect(update).toHaveBeenLastCalledWith(expect.objectContaining({removed:true}));
});
it("does not delete an adopted document after an uncertain reply", async () => {
  linked = true;
  await cleanupMaintenanceUploads();
  expect(clear).toHaveBeenCalledOnce();
  expect(remove).not.toHaveBeenCalled();
});
it("does not delete files claimed by a concurrent worker", async () => {
  won = false;
  await cleanupMaintenanceUploads();
  expect(remove).not.toHaveBeenCalled();
});
it("keeps the recovery fence while document lookup or removal is uncertain", async () => {
  lookupError = true;
  await expect(cleanupMaintenanceUploads()).rejects.toThrow();
  expect(remove).not.toHaveBeenCalled();
  lookupError = false;
  info.mockResolvedValueOnce({data:null,error:{status:503}});
  await expect(cleanupMaintenanceUploads()).rejects.toThrow();
  expect(update).not.toHaveBeenCalledWith(expect.objectContaining({removed:true}));
  expect(clear).not.toHaveBeenCalled();
});
