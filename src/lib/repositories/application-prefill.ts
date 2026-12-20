import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
export async function getMyApplicationPrefill(): Promise<{ submittedAt: string; answers: Record<string,string> } | null> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_person_application_prefill");
  if (error) throw new Error("Tidigare ansökningsuppgifter kunde inte hämtas. Försök igen.");
  if (!data?.answers) return null;
  const answers = Object.fromEntries(Object.entries(data.answers).filter((entry): entry is [string,string] =>
    typeof entry[1] === "string" && entry[1].trim().length > 0));
  return Object.keys(answers).length ? { submittedAt: data.submittedAt, answers } : null;
}
