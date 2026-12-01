import { beforeEach, describe, expect, it, vi } from "vitest";
import { activateInvitation } from "@/lib/services/accounts";
import { requestContractSigningCode } from "@/lib/services/contracts";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  signIn: vi.fn(),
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
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ auth: { admin: { createUser: mocks.createUser, deleteUser: mocks.deleteUser } } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: { signInWithPassword: mocks.signIn } }),
}));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.sendEmail }));

beforeEach(() => {
  vi.resetAllMocks();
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
