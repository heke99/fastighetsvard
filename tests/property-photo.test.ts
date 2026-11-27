import { expect, it, vi } from "vitest";

const getPublicProperty = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());

vi.mock("@/lib/repositories/public-catalog", () => ({ getPublicProperty }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: () => ({ download }) } }) }));

import { GET } from "@/app/api/media/fastighet/[id]/[token]/route";
import { propertyPhotoPath } from "@/lib/property-photo";

it("serves only the photo selected by a published property", async () => {
  const id = "property-1";
  const token = "f1e95ff3-8a09-441a-a5ea-228a97b07be8";
  const params = Promise.resolve({ id, token });
  const request = new Request("https://example.test");
  getPublicProperty.mockResolvedValueOnce(null).mockResolvedValueOnce({ photoUrl: propertyPhotoPath(id, token) });
  download.mockResolvedValue({ data: new Blob(["fixture"], { type: "image/png" }), error: null });

  expect((await GET(request, { params })).status).toBe(404);
  expect(download).not.toHaveBeenCalled();
  const response = await GET(request, { params });
  expect(response.status).toBe(200);
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(download).toHaveBeenCalledWith(`property-photos/${id}/${token}`);
});
