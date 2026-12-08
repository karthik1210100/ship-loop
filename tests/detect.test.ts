// project-facts: a first draft of the facts file from what the repository shows.
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { detect } from "../skills/project-facts/scripts/detect.ts";
import { parseFacts } from "../skills/project-facts/scripts/facts.ts";
import { cleanup, git, repo, run, scripts } from "./helpers.ts";

const cli = join(scripts, "project-facts", "scripts", "detect.ts");

describe("detect on a Rails API + React repository", () => {
  const root = repo({
    Gemfile: 'source "https://rubygems.org"\ngem "rails", "~> 7.1"\ngem "sidekiq"\ngroup :test do\n  gem "rspec-rails"\nend\n',
    "spec/models/order_spec.rb": "describe Order do\nend\n",
    "web/package.json": JSON.stringify({ dependencies: { react: "18.3.0" }, devDependencies: { typescript: "5.6.0", jest: "29.0.0" }, scripts: { test: "jest" } }),
    "docker-compose.yml": "services:\n  web:\n    env_file: .env\n",
    Jenkinsfile: "sh 'docker build --build-arg REACT_APP_API_URL=$API_URL web'\n",
    ".env.example": "DATABASE_URL=\n",
    "app/services/payments/payout.rb": "class Payout; end\n",
    "app/services/payments/refund.rb": "class Refund; end\n",
    "app/models/invoice.rb": "class Invoice; end\n",
    "app/models/user.rb": "class User\n  enum role: { client: 0, admin: 1 }\nend\n",
    "app/policies/admin/order_policy.rb": "class Admin::OrderPolicy; end\n",
  });
  git(root, ["branch", "staging"]);
  git(root, ["branch", "feature/x"]);
  afterAll(() => cleanup(root));

  const draft = detect(root);
  const facts = parseFacts(draft);

  test("the draft is a valid facts file", () => {
    expect(draft).toContain("```yaml");
    expect(facts.environments.length).toBeGreaterThan(0);
  });

  test("environment branches come from the branch names, with money left for a human to set", () => {
    expect(facts.environments.map((e) => e.branch)).toEqual(["main", "staging"]);
    expect(draft).toMatch(/money: none\s+# CHECK/);
  });

  test("money paths group sibling files into a folder glob and keep lone files", () => {
    expect(facts.money_paths).toEqual(["app/models/invoice.rb", "app/services/payments/**"]);
  });

  test("names the stack and the commands it found", () => {
    for (const word of ["rails", "rspec", "sidekiq", "react", "typescript", "jest", "docker"]) expect(draft).toContain(word);
    expect(draft).toContain("bundle exec rspec");
  });

  test("finds the env sources the deploy gates read", () => {
    expect(facts.env_sources.example).toEqual([".env.example"]);
    expect(facts.env_sources.compose).toEqual(["docker-compose.yml"]);
    expect(facts.env_sources.ci).toEqual(["Jenkinsfile"]);
  });

  test("lists what it could not know as questions", () => {
    expect(draft).toContain("## Check these");
    expect(draft).toMatch(/hosts/);
  });

  test("--write creates the file once and refuses to overwrite it (exit 2)", () => {
    expect(run(["bun", cli, "--root", root, "--write"]).code).toBe(0);
    const file = join(root, "docs/ship-loop/facts.md");
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(detect(root));
    const again = run(["bun", cli, "--root", root, "--write"]);
    expect(again.code).toBe(2);
    expect(again.err).toMatch(/exists/);
  });
});

describe("detect on a Bun + React repository", () => {
  const root = repo({
    "package.json": JSON.stringify({ dependencies: { react: "19.0.0" }, devDependencies: { "@playwright/test": "1.50.0" }, scripts: { test: "bun test", dev: "bun --hot src/index.ts" } }),
    "bun.lock": "{}\n",
    "src/billing/charge.ts": "export {}\n",
  });
  afterAll(() => cleanup(root));

  test("uses bun's commands and finds the billing code", () => {
    const draft = detect(root);
    expect(draft).toContain("bun test");
    expect(draft).toContain("playwright");
    expect(parseFacts(draft).money_paths).toEqual(["src/billing/charge.ts"]);
  });
});

describe("--check on a written facts file", () => {
  const filled = (yaml: string) =>
    repo({ "app/services/payments/refund.rb": "x\n", "docs/ship-loop/facts.md": `# Project facts\n\n\`\`\`yaml\n${yaml}\n\`\`\`\n` });

  test("a filled file passes and says what the guard will protect", () => {
    const root = filled("environments:\n  - name: production\n    branch: main\n    hosts: [db.example.com]\n    money: live\n    deploys_on_push: true\nmoney_paths: [app/services/payments/**]");
    try {
      const r = run(["bun", cli, "--root", root, "--check"]);
      expect(r.code).toBe(0);
      expect(r.out).toContain("production (main): 1 host, live money, push deploys");
      expect(r.out).toContain("app/services/payments/**: 1 file");
    } finally {
      cleanup(root);
    }
  });

  test("CHECK markers left, a production environment with no hosts, and a money path that matches nothing all fail (exit 1)", () => {
    const root = filled("environments:\n  - name: production   # CHECK: confirm\n    branch: main\n    money: live\nmoney_paths: [app/billing/**]");
    try {
      const r = run(["bun", cli, "--root", root, "--check"]);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/1 CHECK marker/);
      expect(r.out).toMatch(/production has no hosts/);
      expect(r.out).toMatch(/app\/billing\/\*\* matches no file/);
    } finally {
      cleanup(root);
    }
  });

  test("a facts file that does not parse exits 2", () => {
    const root = repo({ "docs/ship-loop/facts.md": "```yaml\nenvironments: [\n```\n" });
    try {
      expect(run(["bun", cli, "--root", root, "--check"]).code).toBe(2);
    } finally {
      cleanup(root);
    }
  });
});
