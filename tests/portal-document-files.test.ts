import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMyDocumentFileUrl } from "@/lib/repositories/portal-document-files";

const { readMetadata, storageFrom, sign } = vi.hoisted(() => ({
  readMetadata: vi.fn(),
  storageFrom: vi.fn(),
  sign: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    rpc: () => ({ maybeSingle: readMetadata }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClientWithTimeout: () => ({ storage: { from: storageFrom } }),
}));

const metadata = {
  storageBucket: "signed-contracts",
  storageKey: "org-1/contract-1/avtal.pdf",
  mimeType: "application/pdf",
  organizationId: "org-1",
  personId: null,
  applicationId: null,
  contractId: "contract-1",
  maintenanceRequestId: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  storageFrom.mockReturnValue({ createSignedUrl: sign });
  sign.mockResolvedValue({ data: { signedUrl: "https://storage.example.test/signed" } });
});

describe("portal document files", () => {
  it("does not contact storage when the current actor has no matching document", async () => {
    readMetadata.mockResolvedValue({ data: null, error: null });
    await expect(createMyDocumentFileUrl("doc-1", false)).resolves.toBeNull();
    expect(storageFrom).not.toHaveBeenCalled();
  });

  it.each([
    { storageBucket: "listing-media" },
    { storageKey: "org-2/contract-1/avtal.pdf" },
    { storageKey: "org-1/contract-2/avtal.pdf" },
    { storageKey: "org-1/contract-1/../avtal.pdf" },
    { storageKey: "org-1/contract-1/%2e%2e/avtal.pdf" },
  ])("rejects a location outside the document's private scope (%j)", async (changes) => {
    readMetadata.mockResolvedValue({ data: { payload: { ...metadata, ...changes } }, error: null });
    await expect(createMyDocumentFileUrl("doc-1", false)).resolves.toBeNull();
    expect(storageFrom).not.toHaveBeenCalled();
  });

  it("returns no URL when Storage confirms the object is missing", async () => {
    readMetadata.mockResolvedValue({ data: { payload: metadata }, error: null });
    sign.mockResolvedValue({ data: null, error: { status: 400, statusCode: "404" } });
    await expect(createMyDocumentFileUrl("doc-1", false)).resolves.toBeNull();
  });

  it("propagates temporary Storage errors for the route to return 503", async () => {
    readMetadata.mockResolvedValue({ data: { payload: metadata }, error: null });
    sign.mockResolvedValue({ data: null, error: { status: 503 } });
    await expect(createMyDocumentFileUrl("doc-1", false)).rejects.toThrow("Dokumentfilen kan inte öppnas just nu.");
  });

  it("propagates a timed-out transport as temporary unavailability", async () => {
    readMetadata.mockResolvedValue({ data: { payload: metadata }, error: null });
    sign.mockRejectedValue(new DOMException("operation exceeded budget", "TimeoutError"));
    await expect(createMyDocumentFileUrl("doc-1", false)).rejects.toThrow("Dokumentfilen kan inte öppnas just nu.");
  });

  it.each([
    { download: false, mimeType: "application/pdf", expectedDownload: false },
    { download: true, mimeType: "application/pdf", expectedDownload: true },
    { download: false, mimeType: "text/html", expectedDownload: true },
  ])("requests a brief signed URL with the right disposition (%j)", async ({ download, mimeType, expectedDownload }) => {
    readMetadata.mockResolvedValue({ data: { payload: { ...metadata, mimeType } }, error: null });
    await expect(createMyDocumentFileUrl("doc-1", download)).resolves.toContain("/signed");
    expect(storageFrom).toHaveBeenCalledWith(metadata.storageBucket);
    expect(sign).toHaveBeenCalledWith(metadata.storageKey, 60, { download: expectedDownload });
  });
});

it("signs a new maintenance attachment URL on each click and checks access again", async () => {
  readMetadata.mockResolvedValue({ data: { payload: {
    ...metadata, storageBucket: "maintenance-files", storageKey: "org-1/person-1/request-1/proof.pdf", personId: "person-1",
    contractId: null, maintenanceRequestId: "request-1",
  } } });
  sign.mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/first" } })
    .mockResolvedValueOnce({ data: { signedUrl: "https://storage.example.test/second" } });
  await expect(createMyDocumentFileUrl("attachment", false)).resolves.toContain("/first");
  await expect(createMyDocumentFileUrl("attachment", false)).resolves.toContain("/second");
  readMetadata.mockResolvedValueOnce({ data: null });
  await expect(createMyDocumentFileUrl("attachment", false)).resolves.toBeNull();
  expect(readMetadata).toHaveBeenCalledTimes(3);
  expect(sign).toHaveBeenCalledTimes(2);
});
