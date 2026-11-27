import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/media/annons/[id]/route";

const mock = vi.hoisted(() => ({
  media: vi.fn(),
  published: vi.fn(),
  getCurrentUser: vi.fn(),
  listingTargetInScope: vi.fn(),
  createSignedUrl: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mock.getCurrentUser }));
vi.mock("@/lib/branding", () => ({ getBranding: () => ({ brandSlug: "test" }) }));
vi.mock("@/lib/repositories/operational-property", () => ({ listingTargetInScope: mock.listingTargetInScope }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        limit: () => chain,
        maybeSingle: table === "UnitMedia" ? mock.media : mock.published,
      };
      return chain;
    },
    storage: { from: () => ({ createSignedUrl: mock.createSignedUrl }) },
  }),
}));

const read = () => GET(new Request("https://example.com/api/media/annons/image"),
  { params: Promise.resolve({ id: "image" }) });

describe("private listing images", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.media.mockResolvedValue({ data: { unitId: "unit", storageKey: "org/unit/image.png" } });
    mock.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://storage.example.com/private.png?token=internal" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("content", { headers: { "Content-Type": "image/png" } })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("streams an available listing image without exposing the token or permitting a shared cache", async () => {
    mock.published.mockResolvedValue({ data: { id: "published" } });
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("location")).toBe(false);
    expect(await response.text()).toBe("content");
  });

  it("denies draft and unpublished images to anonymous visitors", async () => {
    mock.published.mockResolvedValue({ data: null });
    mock.getCurrentUser.mockResolvedValue(null);
    expect((await read()).status).toBe(404);
    expect(mock.createSignedUrl).not.toHaveBeenCalled();
  });

  it("lets authorized staff preview draft images only within their scope", async () => {
    mock.published.mockResolvedValue({ data: null });
    mock.getCurrentUser.mockResolvedValue({ organizationId: "owner-org", permissions: ["listings:read"] });
    mock.listingTargetInScope.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await read()).status).toBe(200);
    expect((await read()).status).toBe(404);
    expect(mock.createSignedUrl).toHaveBeenCalledOnce();
  });
});
