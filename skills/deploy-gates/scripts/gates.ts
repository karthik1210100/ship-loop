#!/usr/bin/env bun
// Deploy gates. Each answers READY, NEEDS-YES (a human must approve something irreversible) or BLOCKED.
//
//   bun gates.ts config      [--root .]                         every env key the code needs is declared where the deploy reads it
//   bun gates.ts drift       --snapshot FILE [--expect REF]     what the server runs against what is about to ship
//   bun gates.ts money-tests --base REF                         money code changed only with tests, tests first
//
// Add --format json for tools. Exit 0 READY, 3 NEEDS-YES, 1 BLOCKED, 2 a usage or setup problem.
// Bun only, no dependencies, no network. It never prints a value from an env file or a snapshot.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { loadFacts, matches, type Facts } from "./facts.ts";

export type Severity = "error" | "checkpoint" | "warning" | "info";
export interface Finding {
  severity: Severity;
  rule: string;
  subject: string;
  where?: string;
  message: string;
}
export type Verdict = "READY" | "NEEDS-YES" | "BLOCKED";
export interface Result {
  gate: "config" | "drift" | "money-tests";
  verdict: Verdict;
  findings: Finding[];
}

export class UsageError extends Error {}

const verdictOf = (findings: Finding[]): Verdict =>
  findings.some((f) => f.severity === "error") ? "BLOCKED" : findings.some((f) => f.severity === "checkpoint") ? "NEEDS-YES" : "READY";

const result = (gate: Result["gate"], findings: Finding[]): Result => ({ gate, verdict: verdictOf(findings), findings });

// ---------- files ----------

const SKIP_DIRS = new Set(["node_modules", "vendor", ".git", "dist", "build", "coverage", "tmp", "log", ".next", "out", ".cache", "public"]);

function walk(root: string, dir: string, out: string[] = []): string[] {
  const abs = join(root, dir);
  if (!existsSync(abs)) return out;
  if (statSync(abs).isFile()) return (out.push(dir), out);
  for (const name of readdirSync(abs)) {
    if (SKIP_DIRS.has(name)) continue;
    const rel = dir === "." ? name : join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out);
    else out.push(rel);
  }
  return out;
}

function expand(root: string, globs: string[]): string[] {
  const found = new Set<string>();
  for (const g of globs) {
    if (!/[*?[{]/.test(g)) {
      if (existsSync(join(root, g))) found.add(g);
      continue;
    }
    for (const f of new Bun.Glob(g).scanSync({ cwd: root, dot: true, onlyFiles: true })) if (!f.split("/").some((p) => SKIP_DIRS.has(p))) found.add(f);
  }
  return [...found].sort();
}

const read = (root: string, rel: string) => readFileSync(join(root, rel), "utf8");
const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

// ---------- config ----------

const BUILTIN = new Set(["NODE_ENV", "RAILS_ENV", "RACK_ENV", "APP_ENV", "PATH", "HOME", "CI", "TZ", "PWD", "HOSTNAME", "LANG", "SHELL", "USER", "TERM", "DEBUG", "PUBLIC_URL", "BASE_URL", "MODE", "DEV", "PROD", "SSR"]);
export const BUILD_TIME = /^(REACT_APP_|VITE_|NEXT_PUBLIC_|EXPO_PUBLIC_|GATSBY_|VUE_APP_|PUBLIC_)/;
const SECRET_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_KEY|ACCESS_KEY|_KEY$|CREDENTIAL|DSN)/;
const PLACEHOLDER = /^(|changeme|change_me|xxx+|\.\.\.|<.*>|your[_-].*|example.*|placeholder|todo|dummy|test|none|null|false|true|\d{1,6})$/i;
const CODE_FILE = /\.(rb|erb|rake|ts|tsx|js|jsx|mjs|cjs|py|go|ex|exs|php|java|kt|cs)$/;

const USE_PATTERNS = [
  /process\.env\.([A-Z_][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
  /import\.meta\.env\.([A-Z_][A-Z0-9_]*)/g,
  /Bun\.env\.([A-Z_][A-Z0-9_]*)/g,
  /Deno\.env\.get\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
  /ENV\[\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\]/g,
  /ENV\.fetch\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
  /os\.environ(?:\.get\(|\[)\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
  /os\.getenv\(\s*['"]([A-Z_][A-Z0-9_]*)['"]/g,
  /os\.Getenv\(\s*"([A-Z_][A-Z0-9_]*)"/g,
];

interface Use {
  key: string;
  where: string;
  hasDefault: boolean;
}

function codeUses(root: string, facts: Facts): Use[] {
  // Code files, plus YAML that Rails renders through ERB (config/database.yml reading ENV["DATABASE_URL"]).
  const files = facts.env_sources.code.flatMap((d) => walk(root, d)).filter((f) => (CODE_FILE.test(f) || /\.ya?ml$/.test(f)) && !matches(facts.test_paths, f));
  const uses: Use[] = [];
  for (const file of [...new Set(files)].sort()) {
    const text = read(root, file);
    if (/\.ya?ml$/.test(file) && !text.includes("<%")) continue;
    for (const pattern of USE_PATTERNS) {
      for (const m of text.matchAll(pattern)) {
        const key = m[1]!;
        if (BUILTIN.has(key)) continue;
        const after = text.slice(m.index! + m[0].length, text.indexOf("\n", m.index!) === -1 ? undefined : text.indexOf("\n", m.index!));
        const hasDefault = /^['"]?\s*\]?\s*(,|\)\s*\{|\)\s*do\b)/.test(after) || /^['"]?\s*[\])]*\s*(\|\||\?\?|\bor\b|\|\|=)/.test(after);
        uses.push({ key, where: `${file}:${lineOf(text, m.index!)}`, hasDefault });
      }
    }
  }
  return uses;
}

function exampleKeys(root: string, facts: Facts): Map<string, { where: string; value: string }> {
  const keys = new Map<string, { where: string; value: string }>();
  for (const file of expand(root, facts.env_sources.example)) {
    read(root, file)
      .split("\n")
      .forEach((line, i) => {
        const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
        if (!m) return;
        const value = m[2]!.replace(/\s+#.*$/, "").trim().replace(/^(['"])(.*)\1$/, "$2");
        if (!keys.has(m[1]!)) keys.set(m[1]!, { where: `${file}:${i + 1}`, value });
      });
  }
  return keys;
}

interface Compose {
  declared: Set<string>;
  buildArgs: Set<string>;
  interpolations: Array<{ key: string; where: string; required: boolean }>;
  mentioned: Set<string>;
}

function composeFacts(root: string, facts: Facts): Compose {
  const out: Compose = { declared: new Set(), buildArgs: new Set(), interpolations: [], mentioned: new Set() };
  const names = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((x) => String(x).split("=")[0]!.trim()) : v && typeof v === "object" ? Object.keys(v) : [];
  for (const file of expand(root, facts.env_sources.compose)) {
    const text = read(root, file);
    for (const m of text.matchAll(/(?<!\$)\$\{([A-Za-z_][A-Za-z0-9_]*)(:?[-?+][^}]*)?\}|(?<!\$)\$([A-Za-z_][A-Za-z0-9_]*)/g)) {
      const key = (m[1] ?? m[3])!;
      const modifier = m[2] ?? "";
      out.mentioned.add(key);
      out.interpolations.push({ key, where: `${file}:${lineOf(text, m.index!)}`, required: !/^:?[-+]/.test(modifier) });
    }
    let doc: Record<string, unknown>;
    try {
      doc = (Bun.YAML.parse(text) ?? {}) as Record<string, unknown>;
    } catch (error) {
      throw new UsageError(`${file} does not parse as YAML: ${(error as Error).message}`);
    }
    for (const service of Object.values((doc.services ?? {}) as Record<string, Record<string, unknown>>)) {
      for (const k of names(service?.environment)) (out.declared.add(k), out.mentioned.add(k));
      const build = service?.build;
      if (build && typeof build === "object") for (const k of names((build as Record<string, unknown>).args)) (out.buildArgs.add(k), out.mentioned.add(k));
    }
  }
  return out;
}

function ciFacts(root: string, facts: Facts): { buildArgs: Set<string>; text: string } {
  const buildArgs = new Set<string>();
  let all = "";
  for (const file of expand(root, facts.env_sources.ci)) {
    const text = read(root, file);
    all += text + "\n";
    for (const m of text.matchAll(/--build-arg[=\s]+["']?([A-Za-z_][A-Za-z0-9_]*)/g)) buildArgs.add(m[1]!);
    for (const block of text.matchAll(/build-args:\s*\|?\s*\n((?:[ \t]+\S.*\n?)*)/g)) {
      for (const line of block[1]!.split("\n")) {
        const m = line.match(/^\s*-?\s*([A-Za-z_][A-Za-z0-9_]*)=/);
        if (m) buildArgs.add(m[1]!);
      }
    }
  }
  return { buildArgs, text: all };
}

function dockerFacts(root: string): { files: string[]; args: Set<string>; env: Set<string>; text: string } {
  const files = expand(root, ["Dockerfile", "Dockerfile.*", "**/Dockerfile", "**/Dockerfile.*", "*.Dockerfile", "**/*.Dockerfile"]);
  const args = new Set<string>();
  const env = new Set<string>();
  let text = "";
  for (const f of files) {
    const t = read(root, f);
    text += t + "\n";
    for (const m of t.matchAll(/^\s*ARG\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) args.add(m[1]!);
    for (const m of t.matchAll(/^\s*ENV\s+([A-Za-z_][A-Za-z0-9_]*)[=\s]/gm)) env.add(m[1]!);
  }
  return { files, args, env, text };
}

const mentions = (text: string, key: string) => new RegExp(`(?<![A-Za-z0-9_])${key}(?![A-Za-z0-9_])`).test(text);

export function checkConfig(root: string, facts: Facts): Result {
  const uses = codeUses(root, facts);
  const example = exampleKeys(root, facts);
  const compose = composeFacts(root, facts);
  const ci = ciFacts(root, facts);
  const docker = dockerFacts(root);
  const declared = new Set([...example.keys(), ...compose.declared, ...docker.env]);
  const findings: Finding[] = [];
  const firstUse = new Map<string, Use>();
  for (const u of uses) {
    const seen = firstUse.get(u.key);
    if (!seen || (seen.hasDefault && !u.hasDefault)) firstUse.set(u.key, u);
  }

  for (const [key, use] of firstUse) {
    if (!declared.has(key)) {
      findings.push(
        use.hasDefault
          ? { severity: "warning", rule: "missing-key-default", subject: key, where: use.where, message: `used with a default but not in the example file: production silently runs on the default` }
          : { severity: "error", rule: "missing-key", subject: key, where: use.where, message: `used by the code but declared nowhere the deploy reads (example file, compose environment, Dockerfile ENV)` },
      );
    }
    if (BUILD_TIME.test(key) && (ci.text || compose.buildArgs.size || docker.files.length)) {
      const passed = ci.buildArgs.has(key) || compose.buildArgs.has(key);
      const arg = !docker.files.length || docker.args.has(key);
      if (!passed || !arg) {
        const missing = [!passed && "a build arg in CI or compose", !arg && "an ARG in any Dockerfile"].filter(Boolean).join(" or ");
        findings.push({ severity: "error", rule: "build-time-not-passed", subject: key, where: use.where, message: `baked into the bundle at build time but not ${missing}: setting it on the server changes nothing` });
      }
    }
  }

  const reported = new Set<string>();
  for (const i of compose.interpolations) {
    if (!i.required || example.has(i.key) || BUILTIN.has(i.key) || reported.has(i.key)) continue;
    reported.add(i.key);
    findings.push({ severity: "error", rule: "compose-interpolation-undeclared", subject: i.key, where: i.where, message: "compose needs it at start-up and it is not in the example file: on a fresh server it is blank" });
  }

  for (const [key, { where, value }] of example) {
    if (!firstUse.has(key) && !compose.mentioned.has(key) && !mentions(ci.text, key) && !mentions(docker.text, key)) {
      findings.push({ severity: "warning", rule: "unused-key", subject: key, where, message: "declared but nothing reads it: remove it, or find what should" });
    }
    if (SECRET_NAME.test(key) && value.length >= 8 && !PLACEHOLDER.test(value)) {
      findings.push({ severity: "warning", rule: "example-holds-secret", subject: key, where, message: "the example file holds a real-looking value for a secret: replace it with a placeholder and rotate it if it was ever real" });
    }
  }
  return result("config", findings);
}

// ---------- drift ----------

interface Snapshot {
  sha?: string;
  branch?: string;
  dirty: Array<{ status: string; path: string }>;
  envKeys: Set<string>;
  migrations: Set<string>;
}

export function parseSnapshot(text: string): Snapshot {
  const snap: Snapshot = { dirty: [], envKeys: new Set(), migrations: new Set() };
  text.split("\n").forEach((line, i) => {
    if (!line.trim() || line.startsWith("#")) return;
    const m = line.match(/^(sha|branch|dirty|env_key|migration) (.*)$/);
    if (!m) throw new UsageError(`snapshot line ${i + 1} is not one of sha, branch, dirty, env_key, migration (its content is not shown, in case it holds a value)`);
    const [, kind, rest] = m as unknown as [string, string, string];
    if (kind === "sha") snap.sha = rest.trim();
    else if (kind === "branch") snap.branch = rest.trim();
    else if (kind === "dirty") snap.dirty.push({ status: rest.slice(0, 2), path: rest.slice(3).trim() });
    else if (kind === "env_key") {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(rest.trim())) throw new UsageError(`snapshot line ${i + 1}: env_key must be a bare name; collect names only (cut -d= -f1)`);
      snap.envKeys.add(rest.trim());
    } else snap.migrations.add(rest.trim());
  });
  return snap;
}

function git(root: string, args: string[]): { ok: boolean; out: string } {
  const r = Bun.spawnSync(["git", ...args], { cwd: root, stderr: "pipe" });
  return { ok: r.exitCode === 0, out: r.stdout.toString().trim() };
}

function resolveRef(root: string, ref: string): string {
  if (ref.startsWith("-")) throw new UsageError(`refusing a ref that looks like an option: ${ref}`);
  const r = git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]);
  if (!r.ok) throw new UsageError(`not a commit in this repository: ${ref}`);
  return r.out;
}

const DESTRUCTIVE_RUBY =
  /\b(remove_column|remove_columns|drop_table|drop_join_table|rename_column|rename_table|change_column|change_column_null|remove_reference|remove_belongs_to|remove_timestamps)\b|\bexecute\b.*\b(delete|update|drop|truncate|alter)\b/i;
const DESTRUCTIVE_SQL = /\b(drop\s+(table|column|index|schema|view|type)|truncate|delete\s+from|update\s+\S+\s+set|alter\s+table\s+\S+\s+(drop|rename|alter\s+column))\b/i;

function repoMigrations(root: string, facts: Facts): Map<string, string> {
  const versions = new Map<string, string>();
  for (const file of expand(root, facts.migrations)) {
    const name = basename(file) === "migration.sql" ? basename(file.slice(0, -"/migration.sql".length)) : basename(file);
    const v = name.match(/^(\d{3,})/)?.[1];
    if (v) versions.set(v, file);
  }
  return versions;
}

export function checkDrift(root: string, facts: Facts, snapshotText: string, expect = "HEAD"): Result {
  const snap = parseSnapshot(snapshotText);
  const expected = resolveRef(root, expect);
  const findings: Finding[] = [];

  if (!snap.sha) findings.push({ severity: "warning", rule: "no-sha", subject: "sha", message: "the snapshot has no sha line: the deployed commit was not compared" });
  else if (snap.sha !== expected && !expected.startsWith(snap.sha)) {
    if (!git(root, ["cat-file", "-e", `${snap.sha}^{commit}`]).ok) {
      findings.push({ severity: "error", rule: "server-commit-unknown", subject: snap.sha, message: "the server runs a commit this repository does not have: fetch, or someone committed on the server" });
    } else if (git(root, ["merge-base", "--is-ancestor", snap.sha, expected]).ok) {
      const n = git(root, ["rev-list", "--count", `${snap.sha}..${expected}`]).out;
      findings.push({ severity: "info", rule: "server-behind", subject: n, message: `the deploy moves the server forward ${n} commit(s)` });
    } else {
      findings.push({ severity: "error", rule: "server-diverged", subject: snap.sha, message: "the server's commit is not in the history being shipped: a hotfix on the server or a force-push would be lost" });
    }
  }

  for (const d of snap.dirty) {
    findings.push({ severity: "error", rule: "server-edited", subject: d.path, message: `edited on the server (${d.status.trim()}): the deploy overwrites it or fails; fold the change into the repository first` });
  }

  const example = [...exampleKeys(root, facts).keys()];
  if (!snap.envKeys.size) findings.push({ severity: "warning", rule: "no-env-keys", subject: "env", message: "the snapshot has no env_key lines: server env was not compared" });
  else {
    for (const key of example) if (!snap.envKeys.has(key) && !BUILD_TIME.test(key)) findings.push({ severity: "error", rule: "env-missing-on-server", subject: key, message: "in the example file but not on the server: the new code boots without it" });
    for (const key of snap.envKeys) if (!example.includes(key) && !BUILTIN.has(key)) findings.push({ severity: "warning", rule: "env-undocumented", subject: key, message: "on the server but not in the example file: undocumented, or left over" });
  }

  const migrations = repoMigrations(root, facts);
  if (!snap.migrations.size) findings.push({ severity: "warning", rule: "no-migrations", subject: "migrations", message: "the snapshot has no migration lines: database state was not compared" });
  else {
    for (const [version, file] of [...migrations].sort()) {
      if (snap.migrations.has(version)) continue;
      const text = read(root, file);
      const lines = text.split("\n");
      const at = lines.findIndex((l) => (file.endsWith(".rb") ? DESTRUCTIVE_RUBY : DESTRUCTIVE_SQL).test(l));
      findings.push(
        at >= 0
          ? { severity: "checkpoint", rule: "destructive-migration", subject: version, where: `${file}:${at + 1}`, message: `pending and destructive (${lines[at]!.trim()}): it cannot be undone on a shared database; a human says yes, and a backup exists first` }
          : { severity: "info", rule: "pending-migration", subject: version, where: file, message: "pending: the deploy runs it" },
      );
    }
    for (const version of [...snap.migrations].sort()) {
      if (!migrations.has(version)) findings.push({ severity: "error", rule: "unknown-migration", subject: version, message: "applied on the server but not in this repository: migrated by hand or from another branch" });
    }
  }
  return result("drift", findings);
}

// ---------- money-tests ----------

const changedSince = (root: string, from: string): string[] => [
  ...new Set([...git(root, ["diff", "--name-only", from]).out.split("\n"), ...git(root, ["ls-files", "--others", "--exclude-standard"]).out.split("\n")].filter(Boolean)),
];

export function checkMoneyTests(root: string, facts: Facts, base: string): Result {
  if (!facts.money_paths.length) throw new UsageError("no money_paths in docs/ship-loop/facts.md: say which code moves money before this gate can check it");
  const baseSha = resolveRef(root, base);
  const mb = git(root, ["merge-base", baseSha, "HEAD"]);
  if (!mb.ok) throw new UsageError(`no common history between ${base} and HEAD`);
  const isMoney = (f: string) => matches(facts.money_paths, f) && !matches(facts.test_paths, f);
  const isTest = (f: string) => matches(facts.test_paths, f);

  const changed = changedSince(root, mb.out);
  const money = changed.filter(isMoney).sort();
  if (!money.length) return result("money-tests", [{ severity: "info", rule: "no-money-change", subject: base, message: "no money code changed since the base" }]);

  const findings: Finding[] = [];
  if (!changed.some(isTest)) {
    for (const f of money) findings.push({ severity: "error", rule: "money-without-tests", subject: f, message: "money code changed with no test changed anywhere in this change" });
  }

  const commits = git(root, ["rev-list", "--reverse", `${mb.out}..HEAD`]).out.split("\n").filter(Boolean);
  const steps = commits.map((c) => ({ id: c.slice(0, 7), files: git(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", c]).out.split("\n").filter(Boolean) }));
  steps.push({ id: "uncommitted", files: changedSince(root, "HEAD") });
  let seenTest = false;
  const flagged = new Set<string>();
  for (const step of steps) {
    if (step.files.some(isTest)) seenTest = true;
    if (seenTest) continue;
    for (const f of step.files.filter(isMoney)) {
      if (flagged.has(f)) continue;
      flagged.add(f);
      findings.push({ severity: "error", rule: "code-before-test", subject: f, where: step.id, message: `changed in ${step.id} before any test in this change: write the failing test first` });
    }
  }
  return result("money-tests", findings);
}

// ---------- CLI ----------

const EXIT: Record<Verdict, number> = { READY: 0, BLOCKED: 1, "NEEDS-YES": 3 };
const USAGE = `usage: bun gates.ts <config|drift|money-tests> [--root DIR] [--format text|json] [--snapshot FILE] [--expect REF] [--base REF]`;

function render(r: Result, root: string): string {
  const order: Severity[] = ["error", "checkpoint", "warning", "info"];
  const rows = [...r.findings].sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || a.rule.localeCompare(b.rule));
  const lines = [`${r.gate}: ${r.verdict}`, ""];
  if (rows.length) {
    lines.push("| Severity | Rule | Subject | Where | What it means |", "|---|---|---|---|---|");
    for (const f of rows) lines.push(`| ${f.severity} | ${f.rule} | \`${f.subject}\` | ${f.where ?? ""} | ${f.message.replace(/\|/g, "\\|")} |`);
  } else lines.push(`Nothing found in ${relative(process.cwd(), root) || "."}.`);
  return lines.join("\n");
}

if (import.meta.main) {
  const [command, ...rest] = Bun.argv.slice(2);
  const opts: Record<string, string> = {};
  try {
    for (let i = 0; i < rest.length; i++) {
      const flag = rest[i]!;
      if (!/^--(root|format|snapshot|expect|base)$/.test(flag) || rest[i + 1] === undefined) throw new UsageError(`unknown or incomplete option: ${flag}`);
      opts[flag.slice(2)] = rest[++i]!;
    }
    const root = opts.root ?? process.cwd();
    const facts = loadFacts(root);
    let r: Result;
    if (command === "config") r = checkConfig(root, facts);
    else if (command === "drift") {
      if (!opts.snapshot) throw new UsageError("drift needs --snapshot FILE (collect it with the read-only script in the skill's references)");
      r = checkDrift(root, facts, readFileSync(opts.snapshot, "utf8"), opts.expect ?? "HEAD");
    } else if (command === "money-tests") {
      if (!opts.base) throw new UsageError("money-tests needs --base REF (the branch this change merges into)");
      r = checkMoneyTests(root, facts, opts.base);
    } else throw new UsageError(command ? `unknown command: ${command}` : "no command");
    console.log(opts.format === "json" ? JSON.stringify(r, null, 2) : render(r, root));
    process.exit(EXIT[r.verdict]);
  } catch (error) {
    console.error(`gates: ${(error as Error).message}\n${USAGE}`);
    process.exit(2);
  }
}
