import { beforeEach, describe, expect, it, vi } from "vitest";
import { activateInvitation } from "@/lib/services/accounts";
import { requestContractSigningCode } from "@/lib/services/contracts";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  signIn: vi.fn(),
  verifyPassword: vi.fn(),
  pending: vi.fn(),
  reserve: vi.fn(),
  invitation: vi.fn(),
  createChallenge: vi.fn(),
  confirmDelivery: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@/lib/repositories/rental-operations", () => ({
  claimInvitation: mocks.claim,
  InvitationClaimRejected: class extends Error {},
  createEmailSigningChallenge: mocks.createChallenge,
  confirmSigningChallengeDelivery: mocks.confirmDelivery,
}));
vi.mock("@/lib/repositories/account-lookups", () => ({ getInvitationClaimDetails: mocks.invitation }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth: { signInWithPassword: mocks.verifyPassword } }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseUrl: () => "http://supabase.invalid", getSupabasePublishableKey: () => "publishable" }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc: (operation: string, args: unknown) => operation === "reserve_invitation_auth_creation" ? mocks.reserve(args) : mocks.pending(args), auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser } } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { signInWithPassword: mocks.signIn } }),
}));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.sendEmail }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.reserve.mockResolvedValue({ data: true });
  vi.stubEnv("SIGNING_OTP_PEPPER", "test-pepper-for-account-signing-recovery");
});

describe("account and signing recovery", () => {
  it("preserves the claimed account when automatic sign-in fails", async () => {
    mocks.invitation.mockResolvedValue({
      id: "invitation", email: "fixture@example.invalid", person: { firstName: "Test", lastName: "User" },
      expiresAt: "2099-01-01T00:00:00Z",
    });
    mocks.createUser.mockResolvedValue({ data: { user: { id: "auth-user" } } });
    mocks.claim.mockResolvedValue({ userId: "app-user" });
    mocks.signIn.mockRejectedValue(new Error("temporary Auth service failure"));

    await expect(activateInvitation("fixture-token", "fixture-password")).resolves.toEqual({
      user: { userId: "app-user" }, session: null,
    });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("resumes only the invitation-bound identity after Auth creation loses its response", async () => {
    mocks.invitation.mockResolvedValue({ id: "invite", personId: "person", organizationId: "org",
      email: "fixture@example.invalid", expiresAt: "2099-01-01T00:00:00Z", person: { firstName: "Test", lastName: "User" } });
    mocks.createUser.mockRejectedValue(new Error("reply lost"));
    mocks.pending.mockResolvedValue({ data: "bound-id" });
    mocks.verifyPassword.mockResolvedValue({ data: { user: { id: "other-id" } } });
    await expect(activateInvitation("fixture-token", "password")).rejects.toThrow("samma lösenord");
    expect(mocks.claim).not.toHaveBeenCalled();

    mocks.verifyPassword.mockResolvedValue({ data: { user: { id: "bound-id" } } });
    mocks.claim.mockResolvedValue({ userId: "app-user" });
    await expect(activateInvitation("fixture-token", "password")).resolves.toMatchObject({ user: { userId: "app-user" } });
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({
      app_metadata: { faddebo_invitation_id: "invite", faddebo_invitation_person_id: "person", faddebo_invitation_org_id: "org" },
    }));
    expect(mocks.claim).toHaveBeenCalledWith(expect.objectContaining({ authUserId: "bound-id", requireBoundAuth: true }));
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it("returns a login result when a committed claim loses its response", async () => {
    mocks.invitation.mockResolvedValueOnce({ id: "invite", email: "fixture@example.invalid",
      expiresAt: "2099-01-01T00:00:00Z", person: { firstName: "Test", lastName: "User" } })
      .mockResolvedValueOnce({ acceptedAt: "2026-12-01" });
    mocks.createUser.mockResolvedValue({ data: { user: { id: "bound-id" } } });
    mocks.claim.mockRejectedValue(new Error("claim response lost"));
    await expect(activateInvitation("fixture-token", "password")).resolves.toEqual({ user: null, session: null });
    expect(mocks.deleteUser).not.toHaveBeenCalled();
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it("does not replace the delivered signing code when the resend email fails", async () => {
    mocks.createChallenge.mockResolvedValue({ challengeId: "pending", documentHash: "test-document-hash", email: "fixture@example.invalid" });
    mocks.sendEmail.mockRejectedValue(new Error("temporary mail failure"));

    await expect(requestContractSigningCode({
      contractId: "contract", personId: "person", verifiedEmail: "fixture@example.invalid", documentHash: "test-document-hash",
    })).rejects.toThrow("Leveranstjänsten kunde inte bekräfta koden");
    expect(mocks.confirmDelivery).not.toHaveBeenCalled();
  });

  it("uses the same code and provider key after an uncertain send and skips a confirmed replay", async () => {
    const input = {
      contractId: "contract", personId: "person", verifiedEmail: "fixture@example.invalid",
      documentHash: "test-document-hash", operationId: "4a76dbea-6dc9-4adf-acc5-e8355579a417",
    };
    const challenge = {
      challengeId: "pending", documentHash: input.documentHash, email: input.verifiedEmail,
      expiresAt: "2099-01-01T00:00:00",
    };
    mocks.createChallenge.mockResolvedValueOnce(challenge).mockResolvedValueOnce(challenge)
      .mockResolvedValueOnce({ ...challenge, deliveryConfirmed: true });
    mocks.sendEmail.mockRejectedValueOnce(new Error("delivery response lost")).mockResolvedValueOnce(undefined);
    await expect(requestContractSigningCode(input)).rejects.toThrow("samma begäran");
    await expect(requestContractSigningCode(input)).resolves.toMatchObject({ challengeId: "pending" });
    await expect(requestContractSigningCode(input)).resolves.toMatchObject({ challengeId: "pending" });
    expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
    expect(mocks.sendEmail.mock.calls[0][0]).toEqual(mocks.sendEmail.mock.calls[1][0]);
    expect(mocks.sendEmail.mock.calls[0][0].idempotencyKey).toBe("signing-code:pending");
    expect(mocks.confirmDelivery).toHaveBeenCalledExactlyOnceWith("pending");
    expect(mocks.createChallenge.mock.calls[0][0].codeHash).toBe(mocks.createChallenge.mock.calls[2][0].codeHash);
  });

});

it("FAD-043: an invalid or expired activation timestamp does not create an auth account",async()=>{for(const expiresAt of ["bad","2000-01-01T00:00:00"]){mocks.invitation.mockResolvedValueOnce({id:"invite",email:"fixture@example.invalid",expiresAt,person:{firstName:"Test",lastName:"User"}});await expect(activateInvitation("token","password")).rejects.toThrow("ogiltig");}expect(mocks.createUser).not.toHaveBeenCalled();});
