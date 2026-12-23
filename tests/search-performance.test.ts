import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { favoriteChanged, watchFavorites } from "@/lib/favorite-refresh";
import { POST } from "@/app/api/auth/saved-searches/status/route";

const { user, check } = vi.hoisted(() => ({ user: vi.fn(), check: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: user }));
vi.mock("@/lib/repositories/portal-records", () => ({ hasMySavedSearch: check }));

function status(criteria: unknown) {
  return POST(new NextRequest("https://example.test/api/auth/saved-searches/status", {
    method: "POST",
    body: JSON.stringify({ criteria, personId: "other", organizationId: "other" }),
  }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("checks only the current person's canonical criteria without shared caching", async () => {
  user.mockResolvedValue({ personId: "person", organizationId: "org" });
  check.mockResolvedValue(true);
  const response = await status({ q: " Vadstena ", page: "3" });
  expect(check).toHaveBeenCalledWith("org", "person", { basePath: "/lediga-bostader", q: "Vadstena" });
  const result = await response.json();
  expect(result).toEqual({ saved: true, scope: expect.stringMatching(/^[a-f0-9]{64}$/) });
  user.mockResolvedValue({ personId: "another", organizationId: "org" });
  expect((await (await status({ q: "Vadstena" })).json()).scope).not.toBe(result.scope);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});

it("does not mistake sign-out, malformed input or unavailable storage for an unsaved search", async () => {
  user.mockResolvedValueOnce(null).mockResolvedValue({ personId: "person", organizationId: "org" });
  expect((await status({})).status).toBe(401);
  expect((await status({ q: [] })).status).toBe(422);
  expect(check).not.toHaveBeenCalled();
  check.mockRejectedValueOnce(new Error("offline"));
  expect((await status({})).status).toBe(503);
});

it("groups favorite updates from multiple cards and revalidates a hidden tab once on return", () => {
  vi.useFakeTimers();
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("document", document);
  const channel = { postMessage: vi.fn(), close: vi.fn(), onmessage: () => {} };
  vi.stubGlobal("BroadcastChannel", vi.fn(() => channel));
  const refresh = vi.fn();
  const first = watchFavorites(refresh);
  const second = watchFavorites(refresh);
  favoriteChanged(refresh);
  favoriteChanged(refresh);
  vi.advanceTimersByTime(250);
  expect(refresh).toHaveBeenCalledOnce();
  expect(channel.postMessage).toHaveBeenCalledWith("changed");
  first();
  expect(channel.close).not.toHaveBeenCalled();
  document.visibilityState = "hidden";
  channel.onmessage();
  channel.onmessage();
  vi.advanceTimersByTime(500);
  expect(refresh).toHaveBeenCalledOnce();
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(250);
  expect(refresh).toHaveBeenCalledTimes(2);
  second();
  expect(channel.close).toHaveBeenCalledOnce();
});
