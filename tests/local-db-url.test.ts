import { describe, expect, it, vi } from "vitest";
import { requireLocalDatabaseUrl } from "../scripts/lib/local-db-url.mjs";

describe("disposable database destination guard", () => {
  it.each([
    "postgresql://fixture:local@127.0.0.1:54322/test?host=db.example.invalid",
    "postgresql://fixture:local@127.0.0.1:54322/test?%68ost=db.example.invalid",
    "postgresql://fixture:local@db.example.invalid:5432/test",
    "https://127.0.0.1:54322/test",
    "socket://127.0.0.1/test",
    "postgresql://127.0.0.1/test?application_name=fixture",
    "postgresql://127.0.0.1/test#fragment",
    "postgresql://127.0.0.1/test?",
  ])("rejects an unsafe destination before constructing or connecting a client (%s)", value => {
    const connect = vi.fn();
    const constructClient = vi.fn(() => ({ connect }));
    expect(() => {
      const database = requireLocalDatabaseUrl(value);
      constructClient().connect(database.href);
    }).toThrow("Local database tests require");
    expect(constructClient).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it.each(["postgres", "postgresql"])("accepts a canonical local %s URL", protocol => {
    const value = `${protocol}://fixture:local@127.0.0.1:54322/test`;
    const connect = vi.fn();
    const database = requireLocalDatabaseUrl(value);
    connect(database.href);
    expect(database.hostname).toBe("127.0.0.1");
    expect(connect).toHaveBeenCalledExactlyOnceWith(value);
  });

  it.each([
    "postgresql://fixture:do-not-expose@hosted.example.invalid/test",
    "postgresql://fixture:do-not-expose@[",
  ])("does not include a rejected or malformed URL in its error", value => {
    try {
      requireLocalDatabaseUrl(value);
      throw new Error("Expected destination rejection");
    } catch (error) {
      expect((error as Error).message).toContain("Local database tests require");
      expect(String(error)).not.toContain("do-not-expose");
      expect(String(error)).not.toContain("hosted.example.invalid");
    }
  });
});
