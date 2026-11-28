"use client";
import { PageError } from "@/components/ui/PageFeedback";
export default function ErrorPage(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageError {...props} homeHref="/entreprenor" />;
}
