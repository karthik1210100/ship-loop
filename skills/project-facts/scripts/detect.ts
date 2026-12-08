#!/usr/bin/env bun
// A first draft of docs/ship-loop/facts.md from what the repository shows: stack, commands, environment branches,
// env sources, money code and roles. Everything it cannot see (hosts, which branch moves live money, smoke flows)
// is marked "# CHECK" and listed under "Check these" for a human.
//
//   bun detect.ts [--root DIR]            print the draft
//   bun detect.ts [--root DIR] --write    write docs/ship-loop/facts.md (refuses to overwrite: exit 2)
//   bun detect.ts [--root DIR] --check    check the written file: exit 0 usable, 1 gaps to fill, 2 does not parse
//
// Bun only, no dependencies, no network. Reads files and git refs; changes nothing without --write.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULTS, FACTS_FILE, loadFacts, matches } from "./facts.ts";

const SKIP = new Set(["node_modules", "vendor", ".git", "dist", "build", "coverage", "tmp", "log", ".next", "out", ".cache", "public"]);

function walk(root: string, dir = "", out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (SKIP.has(name)) continue;
    const rel = dir ? `${dir}/${name}` : name;
    if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out);
    else out.push(rel);
  }
  return out;
}

const MONEY = /(payment|payout|refund|billing|invoice|wallet|escrow|charge|checkout|subscription|ledger|settlement|stripe|razorpay|paypal|braintree|adyen)/i;
const ENV_BRANCHES: Array<[RegExp, string]> = [
  [/^(main|master|production|prod)$/, "production"],
  [/^release$/, "release"],
  [/^(staging|stage)$/, "staging"],
  [/^uat$/, "uat"],
  [/^qa$/, "qa"],
  [/^(develop|dev)$/, "development"],
  [/^preview$/, "preview"],
];
const BRANCH_ORDER = ["main", "master", "production", "prod", "release", "staging", "stage", "uat", "qa", "develop", "dev", "preview"];

const list = (items: string[]) => JSON.stringify(items);

interface Pkg {
  dir: string;
  deps: Set<string>;
  scripts: Record<string, string>;
}

export function detect(root: string): string {
  const files = walk(root);
  const has = (f: string) => files.includes(f);
  const stack: string[] = [];
  const test: string[] = [];
  const dev: string[] = [];

  const gemfile = has("Gemfile") ? readFileSync(join(root, "Gemfile"), "utf8") : "";
  const gem = (name: string) => new RegExp(`gem\\s+["']${name}["']`).test(gemfile);
  if (gem("rails")) stack.push("rails"), dev.push("bundle exec rails s");
  if (gem("rspec-rails")) stack.push("rspec"), test.push("bundle exec rspec");
  else if (gem("rails") && files.some((f) => f.startsWith("test/"))) test.push("bin/rails test");
  if (gem("sidekiq")) stack.push("sidekiq");

  const bun = has("bun.lock") || has("bun.lockb");
  if (bun) stack.push("bun");
  const pkgs: Pkg[] = files
    .filter((f) => f.endsWith("package.json") && f.split("/").length <= 3)
    .map((f) => {
      const json = JSON.parse(readFileSync(join(root, f), "utf8")) as { dependencies?: object; devDependencies?: object; scripts?: Record<string, string> };
      return { dir: dirname(f) === "." ? "" : dirname(f), deps: new Set([...Object.keys(json.dependencies ?? {}), ...Object.keys(json.devDependencies ?? {})]), scripts: json.scripts ?? {} };
    });
  for (const p of pkgs) {
    for (const [dep, word] of [["react", "react"], ["next", "next"], ["vite", "vite"], ["typescript", "typescript"], ["jest", "jest"], ["vitest", "vitest"], ["@playwright/test", "playwright"], ["cypress", "cypress"]] as const) {
      if (p.deps.has(dep) && !stack.includes(word)) stack.push(word);
    }
    const lock = (f: string) => has(p.dir ? `${p.dir}/${f}` : f) || has(f);
    const runner = bun || lock("bun.lock") ? "bun" : lock("yarn.lock") ? "yarn" : lock("pnpm-lock.yaml") ? "pnpm" : "npm";
    const cd = p.dir ? `cd ${p.dir} && ` : "";
    if (p.scripts.test) test.push(`${cd}${runner === "bun" && p.scripts.test.startsWith("bun test") ? "bun test" : `${runner} ${runner === "npm" ? "test" : "run test"}`}`);
    const devScript = p.scripts.dev ? "dev" : p.scripts.start ? "start" : null;
    if (devScript) dev.push(`${cd}${runner} run ${devScript}`);
  }
  const dockerfiles = files.filter((f) => /(^|\/)Dockerfile(\.|$)/.test(f));
  const compose = files.filter((f) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(f));
  if (dockerfiles.length || compose.length) stack.push("docker");

  const example = DEFAULTS.env_sources.example.filter(has);
  const ci = files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || f === "Jenkinsfile" || f === ".gitlab-ci.yml").sort();
  const codeDirs = ["app", "src", "lib", "config", "web", "client", "server", "packages", "frontend", "backend"].filter((d) => files.some((f) => f.startsWith(`${d}/`)));

  // Money code: files whose path names money, never tests, docs or migrations; two or more in a folder become a glob.
  const money = files.filter((f) => MONEY.test(f) && !matches(DEFAULTS.test_paths, f) && !/(^|\/)(docs?|db\/migrate|migrations)\//.test(f) && !/\.(md|txt|lock)$/.test(f));
  const byDir = new Map<string, string[]>();
  for (const f of money) byDir.set(dirname(f), [...(byDir.get(dirname(f)) ?? []), f]);
  const moneyPaths = [...byDir].flatMap(([dir, fs]) => (fs.length >= 2 ? [`${dir}/**`] : fs)).sort();

  // Roles: an enum of roles if there is one; admin if the code mentions it.
  const roleNames = new Set<string>();
  for (const f of files.filter((f) => /\.(rb|ts|tsx|js)$/.test(f))) {
    const text = readFileSync(join(root, f), "utf8");
    const m = text.match(/enum\s+:?role:?\s*[:=]?\s*\{([^}]*)\}/);
    if (m) for (const r of m[1]!.matchAll(/(\w+)\s*:/g)) roleNames.add(r[1]!);
  }
  const mentionsAdmin = roleNames.has("admin") || files.some((f) => /(^|\/)admin(\/|_)/.test(f));
  const userRoles = [...roleNames].filter((r) => !/admin|staff|superuser/i.test(r));
  const adminRoles = [...roleNames].filter((r) => /admin|staff|superuser/i.test(r));

  // Environment branches from local and remote branch names.
  const gitOut = (args: string[]) => Bun.spawnSync(["git", ...args], { cwd: root, stderr: "ignore" }).stdout.toString().split("\n").filter(Boolean);
  const local = gitOut(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"]);
  const remote = gitOut(["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes"]);
  const branchNames = [...new Set([...local, ...remote])];
  const envBranches = BRANCH_ORDER.filter((b) => branchNames.includes(b));

  const envYaml = envBranches.length
    ? envBranches
        .map((b) => {
          const name = ENV_BRANCHES.find(([r]) => r.test(b))![1];
          return [
            `${`  - name: ${name}`.padEnd(32)}# CHECK: is this what ${b} deploys to?`,
            `    branch: ${b}`,
            `${"    hosts: []".padEnd(32)}# CHECK: app, SSH and database hosts, so the guard knows ${name} when a command names it`,
            `${"    money: none".padEnd(32)}# CHECK: live (real money), sandbox, or none`,
            `${"    deploys_on_push: false".padEnd(32)}# CHECK: does a push to ${b} build and deploy?`,
          ].join("\n");
        })
        .join("\n")
    : "  []   # CHECK: no environment branches found; add one entry per deployed environment";

  const yaml = [
    `stack: ${list(stack)}`,
    "commands:",
    `  test: ${list(test)}`,
    `  dev: ${list(dev)}`,
    "environments:",
    envYaml,
    `money_paths: ${list(moneyPaths)}   # CHECK: every folder that creates, moves, refunds or pays out money`,
    "env_sources:",
    `  example: ${list(example)}`,
    `  compose: ${list(compose)}`,
    `  ci: ${list(ci)}`,
    `  code: ${list(codeDirs.length ? codeDirs : ["."])}`,
    "roles:",
    `  user: ${list(userRoles.length ? userRoles : ["user"])}`,
    `  admin: ${list(adminRoles.length ? adminRoles : mentionsAdmin ? ["admin"] : [])}`,
    "paths:",
    `  changes: ${DEFAULTS.paths.changes}`,
    `  incidents: ${DEFAULTS.paths.incidents}`,
    `  retros: ${DEFAULTS.paths.retros}`,
  ].join("\n");

  const checks = [
    ...envBranches.map((b) => `- \`${b}\`: which environment, its hosts, live or sandbox money, and whether a push deploys.`),
    "- Money paths: add any folder the scan missed (webhooks, jobs, admin tools that move money).",
    "- Smoke tests: one user-side and one admin-side flow per release, filled in below.",
    "- Traps: anything that has bitten this project before, one line each with the fix.",
  ];
  if (!example.length) checks.push("- No .env.example found: the config gate needs one list of every key the app reads.");

  return [
    "# Project facts",
    "",
    "Every ship-loop skill reads this file before it acts. The yaml block is for the scripts (guard hook, deploy gates,",
    "retro numbers); the sections under it are for people and agents. Drafted by project-facts; every `# CHECK` needs a",
    "human answer before the guard and the gates can be trusted.",
    "",
    "```yaml",
    yaml,
    "```",
    "",
    "## Check these",
    "",
    ...checks,
    "",
    "## Smoke tests after deploy",
    "",
    "| Side | Flow | Test account | Expected |",
    "|---|---|---|---|",
    `| user (${(userRoles.length ? userRoles : ["user"]).join(", ")}) | CHECK | CHECK | CHECK |`,
    `| admin | CHECK | CHECK | CHECK |`,
    "",
    "## Traps",
    "",
    "- CHECK: none written down yet.",
    "",
  ].join("\n");
}

// What the guard and the gates will act on, and what is still missing for them to be trusted.
export function check(root: string): { ok: boolean; lines: string[] } {
  const facts = loadFacts(root);
  if (!facts.source) return { ok: false, lines: [`no ${FACTS_FILE}: run with --write first`] };
  const text = readFileSync(facts.source, "utf8");
  const lines: string[] = [];
  const problems: string[] = [];
  for (const e of facts.environments) {
    lines.push(`${e.name} (${e.branch ?? "no branch"}): ${e.hosts.length} host${e.hosts.length === 1 ? "" : "s"}, ${e.money === "none" ? "no" : e.money} money, ${e.deploys_on_push ? "push deploys" : "push does not deploy"}`);
    if (e.production && !e.hosts.length) problems.push(`${e.name} has no hosts: the guard only sees $*PROD* variables and RAILS_ENV=production, not a host name`);
  }
  const files = walk(root);
  for (const g of facts.money_paths) {
    const n = files.filter((f) => matches([g], f)).length;
    if (n) lines.push(`${g}: ${n} file${n === 1 ? "" : "s"}`);
    else problems.push(`${g} matches no file: a typo here switches the money gate off for that code`);
  }
  if (!facts.money_paths.length) problems.push("no money_paths: if nothing moves money, write money_paths: [] and say so under Traps");
  const markers = (text.match(/\bCHECK\b/g) ?? []).length;
  if (markers) problems.push(`${markers} CHECK marker${markers === 1 ? "" : "s"} left to answer`);
  return { ok: !problems.length, lines: [...lines, ...problems.map((p) => `problem: ${p}`)] };
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const rootAt = args.indexOf("--root");
  const root = rootAt >= 0 ? args[rootAt + 1]! : process.cwd();
  if (args.includes("--check")) {
    try {
      const r = check(root);
      console.log(r.lines.join("\n"));
      process.exit(r.ok ? 0 : 1);
    } catch (error) {
      console.error(`detect: ${(error as Error).message}`);
      process.exit(2);
    }
  }
  const draft = detect(root);
  if (!args.includes("--write")) {
    process.stdout.write(draft);
    process.exit(0);
  }
  const file = join(root, FACTS_FILE);
  if (existsSync(file)) {
    console.error(`detect: ${FACTS_FILE} already exists; refusing to overwrite it. Print a fresh draft without --write and merge by hand.`);
    process.exit(2);
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, draft);
  console.log(`wrote ${FACTS_FILE}`);
}
