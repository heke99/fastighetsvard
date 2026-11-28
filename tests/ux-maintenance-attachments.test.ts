import { beforeEach, expect, it, vi } from "vitest";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { GET } from "@/app/admin/felanmalan/bilaga/[id]/route";

vi.mock("@/lib/auth", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
const actor: CurrentUser = { id: "staff", email: "staff@example.test", organizationId: "org", personId: null, supplierId: null, permissions: ["maintenance:read"], roleSlugs: ["caretaker"], roleNames: [], person: null };
const signedUrl = vi.fn();

function database(mimeType = "image/jpeg", protectedIdentity = false, storageKey = "org/person/request/image.jpg") {
  const from = vi.fn((table: string) => {
    const query = { select: () => query, eq: () => query, is: () => query, maybeSingle: async () => ({ error: null, data: table === "Document"
      ? { id: "document", organizationId: "org", personId: "person", maintenanceRequestId: "request", storageBucket: "maintenance-files", storageKey, mimeType }
      : table === "Person" ? { protectedIdentity } : { id: "request" } }) };
    return query;
  });
  signedUrl.mockResolvedValue({ data: { signedUrl: "https://storage.example.test/private-file?token=synthetic" }, error: null });
  vi.mocked(createAdminClient).mockReturnValue({ from, storage: { from: () => ({ createSignedUrl: signedUrl }) } } as unknown as ReturnType<typeof createAdminClient>);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getCurrentUser).mockResolvedValue(actor); });

it("uses a short private preview URL only for validated image types", async () => {
  database();
  const response = await GET(new Request("https://app.example.test/admin/felanmalan/bilaga/document?visning=bild"), { params: Promise.resolve({ id: "document" }) });
  expect(response.status).toBe(303);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(signedUrl).toHaveBeenCalledWith("org/person/request/image.jpg", 60, { download: false });
});
it("keeps ordinary downloads as attachments and rejects non-image previews", async () => {
  database("application/pdf");
  const preview = await GET(new Request("https://app.example.test/file?visning=bild"), { params: Promise.resolve({ id: "document" }) });
  expect(preview.status).toBe(415); expect(signedUrl).not.toHaveBeenCalled();
  const download = await GET(new Request("https://app.example.test/file"), { params: Promise.resolve({ id: "document" }) });
  expect(download.status).toBe(303); expect(signedUrl).toHaveBeenCalledWith(expect.any(String), 60, { download: true });
});
it("denies protected people and mismatched storage ownership before issuing a URL", async () => {
  database("image/jpeg", true);
  const protectedResponse = await GET(new Request("https://app.example.test/file?visning=bild"), { params: Promise.resolve({ id: "document" }) });
  expect(protectedResponse.status).toBe(403); expect(signedUrl).not.toHaveBeenCalled();
  database("image/jpeg", false, "other-org/person/request/image.jpg");
  const foreignResponse = await GET(new Request("https://app.example.test/file?visning=bild"), { params: Promise.resolve({ id: "document" }) });
  expect(foreignResponse.status).toBe(404); expect(signedUrl).not.toHaveBeenCalled();
});
it("denies readers lacking maintenance access without touching storage", async () => {
  vi.mocked(getCurrentUser).mockResolvedValue({ ...actor, permissions: [] });
  const response = await GET(new Request("https://app.example.test/file?visning=bild"), { params: Promise.resolve({ id: "document" }) });
  expect(response.status).toBe(403); expect(createAdminClient).not.toHaveBeenCalled();
});
