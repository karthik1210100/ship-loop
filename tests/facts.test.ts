// The facts file every skill reads: parsing, defaults, glob matching, and the copies kept in step.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isExampleFile, loadFacts, matches, parseFacts } from "../skills/project-facts/scripts/facts.ts";
import { cleanup, factsFile, scripts, tempDir, writeFiles } from "./helpers.ts";

describe("parseFacts", () => {
  const facts = parseFacts(
    factsFile(`
environments:
  - name: production
    branch: main
    hosts: [app.example.com, db.prod.internal]
    money: live
    deploys_on_push: true
  - name: staging
    branch: staging
    hosts: [staging.example.com]
    money: sandbox
money_paths: [app/services/payments/**]
roles:
  user: [client, designer]
  admin: [admin]
`),
  );

  test("reads environments and marks production by name or live money", () => {
    expect(facts.environments.map((e) => [e.name, e.branch, e.production, e.money, e.deploys_on_push])).toEqual([
      ["production", "main", true, "live", true],
      ["staging", "staging", false, "sandbox", false],
    ]);
    expect(facts.environments[0]!.hosts).toEqual(["app.example.com", "db.prod.internal"]);
  });

  test("keeps what is set and defaults the rest", () => {
    expect(facts.money_paths).toEqual(["app/services/payments/**"]);
    expect(facts.roles).toEqual({ user: ["client", "designer"], admin: ["admin"] });
    expect(facts.test_paths).toContain("spec/**");
    expect(facts.secret_files).toContain(".env");
    expect(facts.paths.changes).toBe("docs/ship-loop/changes");
  });

  test("a file with no yaml block gives the defaults, which guard main, master and production", () => {
    const defaults = parseFacts("# nothing here\n");
    expect(defaults.environments.map((e) => e.branch)).toEqual(["main", "master", "production"]);
    expect(defaults.environments.every((e) => e.production && e.deploys_on_push)).toBe(true);
  });

  test("a broken yaml block is an error, not silently the defaults", () => {
    expect(() => parseFacts("```yaml\nenvironments: [\n```\n")).toThrow(/facts/i);
  });

  test("an unknown money value is an error", () => {
    expect(() => parseFacts(factsFile("environments:\n  - name: x\n    money: maybe\n"))).toThrow(/money/);
  });
});

describe("loadFacts", () => {
  test("reads docs/ship-loop/facts.md under the root, or defaults when it is missing", () => {
    const root = tempDir();
    try {
      expect(loadFacts(root).source).toBeNull();
      writeFiles(root, { "docs/ship-loop/facts.md": factsFile("money_paths: [lib/pay/**]") });
      const facts = loadFacts(root);
      expect(facts.source).toBe(join(root, "docs/ship-loop/facts.md"));
      expect(facts.money_paths).toEqual(["lib/pay/**"]);
    } finally {
      cleanup(root);
    }
  });
});

describe("matches", () => {
  test("patterns without a slash also match the file name anywhere", () => {
    expect(matches([".env"], "deploy/server/.env")).toBe(true);
    expect(matches([".env.*"], "./.env.production")).toBe(true);
    expect(matches(["spec/**"], "spec/models/order_spec.rb")).toBe(true);
    expect(matches(["spec/**"], "app/spec_helper.rb")).toBe(false);
  });

  test("example files are never secrets", () => {
    for (const f of [".env.example", ".env.sample", "web/.env.template", "config/.env.dist", ".env.example.local"]) expect(isExampleFile(f)).toBe(true);
    for (const f of [".env", ".env.production", "config/master.key"]) expect(isExampleFile(f)).toBe(false);
  });
});

describe("copies of facts.ts", () => {
  // Each skill installs on its own, so each carries its own copy; they must not drift apart.
  const original = readFileSync(join(scripts, "project-facts", "scripts", "facts.ts"), "utf8");
  for (const skill of ["agent-guardrails", "deploy-gates", "weekly-retro"]) {
    test(`${skill} carries the same facts.ts as project-facts`, () => {
      expect(readFileSync(join(scripts, skill, "scripts", "facts.ts"), "utf8")).toBe(original);
    });
  }
});
