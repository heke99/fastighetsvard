import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/media/annons/[id]/route";
import sharp from "sharp";
import { randomUUID } from "node:crypto";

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

const read = (query = "") => GET(new Request(`https://example.com/api/media/annons/image${query}`),
  { params: Promise.resolve({ id: "image" }) });

describe("private listing images", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.media.mockResolvedValue({ data: { unitId: "unit", storageKey: "org/unit/image.png" } });
    mock.createSignedUrl.mockResolvedValue({ data: { signedUrl: "https://storage.example.com/private.png?token=internal" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgYPgPAAEDAQBdlO9aAAAAAElFTkSuQmCC", "base64")), { headers: { "Content-Type": "image/png" } })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("streams an available listing image without exposing the token or permitting a shared cache", async () => {
    mock.published.mockResolvedValue({ data: { id: "published" } });
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("location")).toBe(false);
    expect(await sharp(Buffer.from(await response.arrayBuffer())).metadata()).toMatchObject({ width: 1, height: 1, format: "png" });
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
  it("checks publication on every cached variant and denies it immediately after unpublishing", async () => {
    const bytes = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: "green" } }).png().toBuffer();
    mock.media.mockResolvedValue({ data: { unitId: "unit", storageKey: `org/unit/${randomUUID()}.png` } });
    mock.published.mockResolvedValue({ data: { id: "published" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/png" } })));
    const first = await read("?w=480");
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("image/webp");
    expect(await sharp(Buffer.from(await first.arrayBuffer())).metadata()).toMatchObject({ width: 480, height: 300 });
    expect((await read("?w=480")).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
    mock.published.mockResolvedValue({ data: null });
    mock.getCurrentUser.mockResolvedValue(null);
    const denied = await read("?w=480");
    expect(denied.status).toBe(404);
    expect(denied.headers.get("cache-control")).toBe("private, no-store");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(mock.published).toHaveBeenCalledTimes(3);
  });
  it.each(["?w=1", "?w=480junk", "?w=999999", "?w="])("rejects unbounded image dimensions %s before accessing records", async query => {
    expect((await read(query)).status).toBe(400);
    expect(mock.media).not.toHaveBeenCalled();
  });
});
