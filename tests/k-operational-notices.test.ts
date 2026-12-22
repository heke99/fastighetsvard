import { describe, expect, it } from "vitest";
import { SYSTEM_ROLES } from "@/lib/permissions";
import { canSendOperationalNotice } from "@/lib/staff-messages";

describe("K08 / K36 current staff portal notices", () => {
  it.each(SYSTEM_ROLES)("uses a separate operational grant for $slug", ({ slug, permissions }) => {
    expect(canSendOperationalNotice(permissions)).toBe(slug === "superadmin");
  });
  it("only combines explicit operational permission with global read and create", () => {
    const ordinary = ["messages:read", "messages:create"];
    const special = "messages:operational";
    expect(canSendOperationalNotice(ordinary)).toBe(false);
    expect(canSendOperationalNotice(["messages:*", "imports:*", "users:*"])).toBe(false);
    expect(canSendOperationalNotice([special])).toBe(false);
    expect(canSendOperationalNotice(["messages:create", special])).toBe(false);
    expect(canSendOperationalNotice(["messages:read", special])).toBe(false);
    expect(canSendOperationalNotice([...ordinary, special])).toBe(true);
    expect(canSendOperationalNotice(["messages:*", special])).toBe(true);
  });
});
