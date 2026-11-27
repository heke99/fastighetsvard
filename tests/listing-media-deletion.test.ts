import { describe, expect, it, vi } from "vitest";
import { removeQueuedListingMedia } from "@/lib/repositories/listing-media-deletion";

const mock = vi.hoisted(() => ({ remove: vi.fn(), exists: vi.fn(), update: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ remove: mock.remove, exists: mock.exists }) },
    from: () => {
      const chain = {
        update: (payload: unknown) => { mock.update(payload); return chain; },
        delete: () => { mock.delete(); return chain; },
        eq: () => chain,
        error: null,
      };
      return chain;
    },
  }),
}));

describe("listing media deletion retries", () => {
  it("retains a durable queued deletion after a Storage failure and removes it after verified absence", async () => {
    mock.remove.mockResolvedValueOnce({ error: new Error("Storage error") }).mockResolvedValueOnce({ error: null });
    mock.exists.mockResolvedValue({ data: false, error: { status: 404 } });
    expect(await removeQueuedListingMedia("org/unit/media.png")).toBe(false);
    expect(mock.update).toHaveBeenCalledWith({ attempts: 1 });
    expect(mock.delete).not.toHaveBeenCalled();
    expect(await removeQueuedListingMedia("org/unit/media.png", 1)).toBe(true);
    expect(mock.exists).toHaveBeenCalledWith("org/unit/media.png");
    expect(mock.delete).toHaveBeenCalledOnce();
  });
});
