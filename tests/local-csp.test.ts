import { afterEach, beforeEach, expect, it, vi } from "vitest";
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("VERCEL", ""); vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_URL", "http://127.0.0.1:3000"); vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
});
afterEach(() => vi.unstubAllEnvs());
async function headers() {
  const { default: config } = await import("../next.config");
  return (await config.headers!())[0].headers;
}
it("allows the exact isolated Storage origin while still enforcing CSP", async () => {
  const result = await headers(); const policy = result.find(header => header.key === "Content-Security-Policy")!.value;
  expect(policy).toContain("http://127.0.0.1:54321 ws://127.0.0.1:54321");
  expect(policy).toContain("img-src 'self' data: blob: https: http://127.0.0.1:54321;");
  expect(policy).toContain("object-src 'none'"); expect(policy).not.toContain("unsafe-eval");
  expect(policy).not.toContain("upgrade-insecure-requests");
});
it.each([
  ["VERCEL", "1"], ["VERCEL_ENV", "production"], ["VERCEL_ENV", "preview"],
  ["APP_URL", "https://fastighetsvard.vercel.app"],
  ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1.example.test:54321"],
  ["NEXT_PUBLIC_SUPABASE_URL", "http://user@127.0.0.1:54321"],
])("keeps production protections when %s is %s", async (name, value) => {
  vi.stubEnv(name, value);
  const result = await headers(); const policy = result.find(header => header.key === "Content-Security-Policy")!.value;
  expect(policy).not.toContain("http://127.0.0.1:54321");
  expect(policy).toContain("img-src 'self' data: blob: https:;");
  expect(policy).toContain("upgrade-insecure-requests");
  expect(result.some(header => header.key === "Strict-Transport-Security")).toBe(true);
});
