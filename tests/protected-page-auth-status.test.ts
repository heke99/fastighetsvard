import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("keeps protected page session checks distinct from sign-out during client navigation", () => {
  const pageFiles = ["src/app/admin", "src/app/(portal)/mina-sidor"].flatMap(root =>
    readdirSync(root, { withFileTypes: true, recursive: true })
      .filter(entry => entry.isFile() && entry.name === "page.tsx")
      .map(entry => join(entry.parentPath, entry.name))
  );
  let checks = 0;
  for (const file of pageFiles) {
    const source = readFileSync(file, "utf8");
    const sessionReads = source.matchAll(/\b(?:getCurrentUser|requirePermission)\(([^\n()]*)\)/g);
    for (const [, args] of sessionReads) {
      checks++;
      expect(args, file).toMatch(/\bonUnavailable:\s*"throw"/);
    }
  }
  expect(checks).toBeGreaterThan(0);
});
