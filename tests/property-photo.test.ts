import { beforeEach, expect, it, vi } from "vitest";

const getPublicProperty = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
const getCurrentUser = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock("@/lib/repositories/public-catalog", () => ({ getPublicProperty }));
vi.mock("@/lib/auth", () => ({ getCurrentUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from, storage: { from: () => ({ download }) } }) }));

import { GET } from "@/app/api/media/fastighet/[id]/[token]/route";
import { propertyPhotoPath } from "@/lib/property-photo";

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockResolvedValue(null);
  getPublicProperty.mockResolvedValue(null);
  download.mockResolvedValue({ data: new Blob([new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgYPgPAAEDAQBdlO9aAAAAAElFTkSuQmCC", "base64"))], { type: "image/png" }), error: null });
});

it("serves only the photo selected by a published property", async () => {
  const id = "property-1";
  const token = "00000000-0000-4000-8000-000000000000";
  const params = Promise.resolve({ id, token });
  const request = new Request("https://example.test");
  getPublicProperty.mockResolvedValueOnce(null).mockResolvedValueOnce({ photoUrl: propertyPhotoPath(id, token) });
  download.mockResolvedValue({ data: new Blob([new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWNgYPgPAAEDAQBdlO9aAAAAAElFTkSuQmCC", "base64"))], { type: "image/png" }), error: null });

  expect((await GET(request, { params })).status).toBe(404);
  expect(download).not.toHaveBeenCalled();
  const response = await GET(request, { params });
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(download).toHaveBeenCalledWith(`property-photos/${id}/${token}`);
});

const privateId = "private-property";
const privateToken = "00000000-0000-4000-8000-000000000000";
function privatePhoto() {
  return GET(new Request("https://example.test"), { params: Promise.resolve({ id: privateId, token: privateToken }) });
}
function privateProperty(data: { photoUrl: string } | null) {
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data, error: null }) };
  query.select.mockReturnValue(query); query.eq.mockReturnValue(query); from.mockReturnValue(query);
  return query;
}

it("lets authorized staff preview only their organization’s currently selected private photo", async () => {
  getCurrentUser.mockResolvedValue({ organizationId: "org-a", permissions: ["properties:read"] });
  const query = privateProperty({ photoUrl: propertyPhotoPath(privateId, privateToken) });
  const response = await privatePhoto();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(from).toHaveBeenCalledWith("Property");
  expect(query.eq.mock.calls).toEqual([["organizationId", "org-a"], ["id", privateId]]);
});

it("does not use server storage for staff without property access", async () => {
  getCurrentUser.mockResolvedValue({ organizationId: "org-a", permissions: ["workorders:read"] });
  expect((await privatePhoto()).status).toBe(404);
  expect(from).not.toHaveBeenCalled(); expect(download).not.toHaveBeenCalled();
});

it.each([null, { photoUrl: "/api/media/fastighet/private-property/different-photo" }])("denies foreign or no-longer-selected private photos", async data => {
  getCurrentUser.mockResolvedValue({ organizationId: "org-b", permissions: ["*"] });
  const query = privateProperty(data);
  expect((await privatePhoto()).status).toBe(404);
  expect(query.eq).toHaveBeenCalledWith("organizationId", "org-b");
  expect(download).not.toHaveBeenCalled();
});

it("rejects a selected object with a non-image storage MIME type", async () => {
  getPublicProperty.mockResolvedValue({ photoUrl: propertyPhotoPath(privateId, privateToken) });
  download.mockResolvedValue({ data: new Blob(["script"], { type: "text/html" }), error: null });
  expect((await privatePhoto()).status).toBe(404);
});
