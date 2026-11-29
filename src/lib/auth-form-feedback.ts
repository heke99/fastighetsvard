import type { AuthFormState } from "@/app/(public)/auth-actions";

/** Keep framework navigation intact while giving network failures a recoverable form state. */
export function withAuthFeedback(action: (previous: AuthFormState, form: FormData) => Promise<AuthFormState>) {
  return async (previous: AuthFormState, form: FormData): Promise<AuthFormState> => {
    try { return await action(previous, form); }
    catch (error) {
      const digest = error && typeof error === "object" && "digest" in error ? String(error.digest) : "";
      if (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK")) throw error;
      return { status: "error", message: "Anropet kunde inte bekräftas. Dina uppgifter finns kvar. Kontrollera anslutningen och försök igen." };
    }
  };
}
