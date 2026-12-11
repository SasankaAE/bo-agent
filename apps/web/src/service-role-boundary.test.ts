import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function filesIn(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      files.push(...filesIn(path));
    } else if ((path.endsWith(".ts") || path.endsWith(".tsx")) && !path.endsWith(".test.ts")) {
      files.push(path);
    }
  }
  return files;
}

describe("request path boundary", () => {
  it("does not reference the service role key in request paths", () => {
    const files = filesIn(join(process.cwd(), "apps/web/src")).filter((file) => !file.includes(`${join("src", "inngest")}`));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(source, file).not.toContain("service_role");
    }
  });

  it("keeps the service role inside the background admin helper", () => {
    const background = filesIn(join(process.cwd(), "apps/web/src/inngest"));
    const withKey = background.filter((file) => readFileSync(file, "utf8").includes("SUPABASE_SERVICE_ROLE_KEY"));
    expect(withKey.map((file) => file.split(/[/\\]/).pop())).toEqual(["admin-db.ts"]);
  });
});
