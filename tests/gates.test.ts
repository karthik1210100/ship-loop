// Deploy gates: config consistency, server drift, and test-first money code.
import { afterAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { checkConfig, checkDrift, checkMoneyTests, parseSnapshot, type Finding } from "../skills/deploy-gates/scripts/gates.ts";
import { loadFacts } from "../skills/deploy-gates/scripts/facts.ts";
import { cleanup, commit, factsFile, git, repo, run, scripts, writeFiles } from "./helpers.ts";

const gates = join(scripts, "deploy-gates", "scripts", "gates.ts");
const roots: string[] = [];
afterAll(() => roots.forEach(cleanup));
const keep = (root: string) => (roots.push(root), root);
const rules = (findings: Finding[]) => findings.map((f) => `${f.severity} ${f.rule} ${f.subject}`).sort();

describe("config: every key the code needs is declared where the deploy reads it", () => {
  const root = keep(
    repo({
      "docs/ship-loop/facts.md": factsFile(`
env_sources:
  example: [.env.example]
  compose: [docker-compose.yml]
  ci: [.github/workflows/deploy.yml]
  code: [app, web/src]
`),
      ".env.example": "# server\nDATABASE_URL=\nREDIS_URL=\nSTRIPE_SECRET_KEY=sk_live_51abcdefghijkl\nLEGACY_FLAG=\nREACT_APP_API_URL=\n",
      "docker-compose.yml": [
        "services:",
        "  web:",
        "    env_file: .env",
        "    environment:",
        "      - SIDEKIQ_CONCURRENCY=${SIDEKIQ_CONCURRENCY}",
        "      - LOG_LEVEL=${LOG_LEVEL:-info}",
        "  frontend:",
        "    build:",
        "      context: web",
        "      args:",
        "        REACT_APP_API_URL: ${REACT_APP_API_URL}",
        "",
      ].join("\n"),
      "web/Dockerfile": "FROM node:18\nARG REACT_APP_API_URL\nRUN yarn build\n",
      ".github/workflows/deploy.yml": "jobs:\n  build:\n    steps:\n      - run: docker build --build-arg REACT_APP_API_URL=${{ vars.API_URL }} web\n",
      "app/services/payout.rb": 'secret = ENV.fetch("PAYOUT_WEBHOOK_SECRET")\nurl = ENV["DATABASE_URL"]\nworkers = ENV.fetch("WORKERS", 2)\nredis = ENV["REDIS_URL"]\nmode = ENV["RAILS_ENV"]\n',
      "web/src/api.ts": "export const api = process.env.REACT_APP_API_URL;\nexport const dsn = process.env.REACT_APP_SENTRY_DSN;\n",
    }),
  );
  const result = checkConfig(root, loadFacts(root));

  test("finds each gap with its rule and severity", () => {
    expect(rules(result.findings)).toEqual([
      "error build-time-not-passed REACT_APP_SENTRY_DSN",
      "error compose-interpolation-undeclared SIDEKIQ_CONCURRENCY",
      "error missing-key PAYOUT_WEBHOOK_SECRET",
      "error missing-key REACT_APP_SENTRY_DSN",
      "warning example-holds-secret STRIPE_SECRET_KEY",
      "warning missing-key-default WORKERS",
      "warning unused-key LEGACY_FLAG",
      "warning unused-key STRIPE_SECRET_KEY",
    ]);
  });

  test("points at the file and line that needs the key", () => {
    const f = result.findings.find((x) => x.rule === "missing-key" && x.subject === "PAYOUT_WEBHOOK_SECRET");
    expect(f?.where).toBe("app/services/payout.rb:1");
  });

  test("never prints a value from the example file", () => {
    expect(JSON.stringify(result)).not.toContain("sk_live_51abcdefghijkl");
  });

  test("the verdict is BLOCKED and the CLI exits 1 with JSON on request", () => {
    expect(result.verdict).toBe("BLOCKED");
    const r = run(["bun", gates, "config", "--root", root, "--format", "json"]);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out).verdict).toBe("BLOCKED");
  });
});

describe("config: Rails reads keys inside config/*.yml through ERB", () => {
  test("a key read in config/database.yml counts as used, and a missing one is reported", () => {
    const root = keep(
      repo({
        ".env.example": "DATABASE_URL=\n",
        "config/database.yml": "production:\n  url: <%= ENV[\"DATABASE_URL\"] %>\n  pool: <%= ENV.fetch(\"DB_POOL\") %>\n",
      }),
    );
    expect(rules(checkConfig(root, loadFacts(root)).findings)).toEqual(["error missing-key DB_POOL"]);
  });
});

describe("drift: what the server runs against what is about to ship", () => {
  const root = keep(
    repo({
      ".env.example": "DATABASE_URL=\nREDIS_URL=\nPAYMENTS_KEY=\nREACT_APP_API_URL=\n",
      "db/migrate/20250101000000_create_orders.rb": "class CreateOrders < ActiveRecord::Migration[7.1]\n  def change\n    create_table :orders\n  end\nend\n",
    }),
  );
  const deployed = git(root, ["rev-parse", "HEAD"]);
  commit(root, "drop legacy column, index orders", {
    "db/migrate/20250201000000_remove_legacy_code.rb": "class RemoveLegacyCode < ActiveRecord::Migration[7.1]\n  def change\n    remove_column :orders, :legacy_code, :string\n  end\nend\n",
    "db/migrate/20250202000000_add_orders_index.rb": "class AddOrdersIndex < ActiveRecord::Migration[7.1]\n  def change\n    add_index :orders, :created_at\n  end\nend\n",
  });
  const head = git(root, ["rev-parse", "HEAD"]);
  const snapshot = (lines: string[]) => lines.join("\n") + "\n";
  const facts = loadFacts(root);

  test("a drifted server is BLOCKED, with each difference named", () => {
    const result = checkDrift(
      root,
      facts,
      snapshot([
        `sha ${deployed}`,
        "branch main",
        "dirty  M docker-compose.yml",
        "env_key DATABASE_URL",
        "env_key REDIS_URL",
        "env_key OLD_KEY",
        "migration 20250101000000",
        "migration 20241201000000",
      ]),
      "HEAD",
    );
    expect(rules(result.findings)).toEqual([
      "checkpoint destructive-migration 20250201000000",
      "error env-missing-on-server PAYMENTS_KEY",
      "error server-edited docker-compose.yml",
      "error unknown-migration 20241201000000",
      "info pending-migration 20250202000000",
      "info server-behind 1",
      "warning env-undocumented OLD_KEY",
    ]);
    expect(result.verdict).toBe("BLOCKED");
    expect(result.findings.find((f) => f.rule === "destructive-migration")?.where).toBe("db/migrate/20250201000000_remove_legacy_code.rb:3");
  });

  test("a clean server one destructive migration behind NEEDS-YES (exit 3)", () => {
    const text = snapshot([`sha ${deployed}`, "env_key DATABASE_URL", "env_key REDIS_URL", "env_key PAYMENTS_KEY", "migration 20250101000000"]);
    expect(checkDrift(root, facts, text, "HEAD").verdict).toBe("NEEDS-YES");
    const file = join(root, "snapshot.txt");
    writeFiles(root, { "snapshot.txt": text });
    expect(run(["bun", gates, "drift", "--root", root, "--snapshot", file]).code).toBe(3);
  });

  test("a server already on the commit being shipped is READY", () => {
    const text = snapshot([`sha ${head}`, "env_key DATABASE_URL", "env_key REDIS_URL", "env_key PAYMENTS_KEY", "migration 20250101000000", "migration 20250201000000", "migration 20250202000000"]);
    const result = checkDrift(root, facts, text, "HEAD");
    expect(result.findings.filter((f) => f.severity !== "info")).toEqual([]);
    expect(result.verdict).toBe("READY");
  });

  test("a server commit that is not in the history being shipped is an error", () => {
    const result = checkDrift(root, facts, snapshot(["sha 0123456789abcdef0123456789abcdef01234567"]), "HEAD");
    expect(rules(result.findings)).toContain("error server-commit-unknown 0123456789abcdef0123456789abcdef01234567");
  });

  test("a snapshot line it does not understand is a usage error, not ignored", () => {
    expect(() => checkDrift(root, facts, "sha abc\nDATABASE_URL=postgres://secret\n", "HEAD")).toThrow(/snapshot line 2/);
  });
});

describe("money-tests: money code changes only with tests, tests first", () => {
  const moneyFacts = factsFile("money_paths: [app/services/payments/**]");
  const branch = (steps: Array<Record<string, string>>, uncommitted: Record<string, string> = {}) => {
    const root = keep(repo({ "docs/ship-loop/facts.md": moneyFacts, "app/services/payments/refund.rb": "# v1\n" }));
    git(root, ["checkout", "-q", "-b", "feature"]);
    steps.forEach((files, i) => commit(root, `step ${i + 1}`, files));
    writeFiles(root, uncommitted);
    return checkMoneyTests(root, loadFacts(root), "main");
  };

  test("money code with no test anywhere in the change is BLOCKED", () => {
    const result = branch([{ "app/services/payments/refund.rb": "# v2\n" }]);
    expect(rules(result.findings)).toEqual(["error code-before-test app/services/payments/refund.rb", "error money-without-tests app/services/payments/refund.rb"]);
    expect(result.verdict).toBe("BLOCKED");
  });

  test("a test commit before the code commit is READY", () => {
    expect(branch([{ "spec/services/payments/refund_spec.rb": "it\n" }, { "app/services/payments/refund.rb": "# v2\n" }]).verdict).toBe("READY");
  });

  test("test and code in the same commit is accepted: order inside a commit cannot be seen", () => {
    expect(branch([{ "spec/services/payments/refund_spec.rb": "it\n", "app/services/payments/refund.rb": "# v2\n" }]).verdict).toBe("READY");
  });

  test("code first and the test a commit later is BLOCKED as code-before-test", () => {
    const result = branch([{ "app/services/payments/refund.rb": "# v2\n" }, { "spec/services/payments/refund_spec.rb": "it\n" }]);
    expect(rules(result.findings)).toEqual(["error code-before-test app/services/payments/refund.rb"]);
  });

  test("uncommitted money changes count too", () => {
    const result = branch([], { "app/services/payments/refund.rb": "# edited, not committed\n" });
    expect(rules(result.findings)).toContain("error money-without-tests app/services/payments/refund.rb");
  });

  test("no money code touched is READY and says so", () => {
    const result = branch([{ "app/models/user.rb": "x\n" }]);
    expect(result.verdict).toBe("READY");
    expect(rules(result.findings)).toEqual(["info no-money-change main"]);
  });

  test("with no money_paths in the facts it refuses to guess (exit 2)", () => {
    const root = keep(repo());
    expect(run(["bun", gates, "money-tests", "--root", root, "--base", "main"]).code).toBe(2);
  });
});

describe("CLI", () => {
  test("an unknown command prints usage and exits 2", () => {
    const r = run(["bun", gates, "launch"]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/usage/i);
  });

  test("a base that looks like an option is refused", () => {
    const root = keep(repo({ "docs/ship-loop/facts.md": factsFile("money_paths: [pay/**]") }));
    const r = run(["bun", gates, "money-tests", "--root", root, "--base", "--output=/tmp/x"]);
    expect(r.code).toBe(2);
  });
});

describe("collect-snapshot.sh: what runs on the server", () => {
  const script = join(scripts, "deploy-gates", "scripts", "collect-snapshot.sh");
  const app = keep(
    repo({
      ".gitignore": ".env\n",
      "docker-compose.yml": "services: {}\n",
    }),
  );
  writeFiles(app, {
    ".env": "DATABASE_URL=postgres://app:supersecret@db/app\nSTRIPE_SECRET_KEY=sk_live_zzz9\n# a comment\n\nexport REDIS_URL=redis://cache:6379\n",
    "docker-compose.yml": "services: {web: {}}\n",
  });
  const head = git(app, ["rev-parse", "HEAD"]);

  test("prints the commit, server edits and env key names, never a value", () => {
    const r = run(["bash", script], { env: { APP_DIR: app, MIGRATIONS_CMD: "printf 'version\\n20250101000000\\n20250201000000\\n'" } });
    expect(r.code).toBe(0);
    expect(r.out).toContain(`sha ${head}`);
    expect(r.out).toContain("dirty  M docker-compose.yml");
    for (const k of ["DATABASE_URL", "REDIS_URL", "STRIPE_SECRET_KEY"]) expect(r.out).toContain(`env_key ${k}`);
    expect(r.out).toContain("migration 20250201000000");
    for (const secret of ["supersecret", "sk_live", "postgres://", "redis://", "version\n"]) expect(r.out).not.toContain(secret);
    expect(parseSnapshot(r.out).envKeys.size).toBe(3);
  });

  test("without a migrations command it says so in a comment the drift gate skips", () => {
    const r = run(["bash", script], { env: { APP_DIR: app } });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^# migrations not collected/m);
    expect(parseSnapshot(r.out).migrations.size).toBe(0);
  });

  test("refuses to run without APP_DIR", () => {
    expect(run(["bash", script], { env: { APP_DIR: "" } }).code).not.toBe(0);
  });
});
