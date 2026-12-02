import "server-only";
import { createAdminClientWithTimeout } from "@/lib/supabase/admin";

export async function readOperationalQueueHealth() {
  const { data, error } = await createAdminClientWithTimeout(5000).rpc("operational_queue_health");
  if (error || !Array.isArray(data)) throw new Error("queue_health_unavailable");
  return data as {
    queue: string;
    pending: number;
    retrying: number;
    terminalFailures: number;
    oldestPendingAt: string | null;
  }[];
}
