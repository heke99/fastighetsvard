import { PageLoading } from "@/components/ui/PageFeedback";

export default function PublicLoading() {
  // Keep the footer below the fold until the route replaces this placeholder.
  return <div className="min-h-screen"><PageLoading /></div>;
}
