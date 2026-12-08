#!/usr/bin/env bun
// The numbers behind a retro, for one window of history: commits, fixes, reverts, the files that changed most,
// how much of the change was tests, and the incidents written up in the window.
//
//   bun retro-stats.ts [--root DIR] [--since YYYY-MM-DD] [--until YYYY-MM-DD]   (default: the last 7 days)
//
// Bun only, no dependencies, no network. Reads git history and the incidents folder; writes nothing.
// It reports no per-person numbers: a retro is about the system, not a leaderboard.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadFacts, matches } from "./facts.ts";

export interface Commit {
  sha: string;
  subject: string;
}
export interface RetroStats {
  since: string;
  until: string;
  commits: number;
  fixes: Commit[];
  reverts: Commit[];
  hotFiles: Array<{ path: string; commits: number }>;
  lines: { test: number; code: number };
  incidents: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDoc = (f: string) => /\.(md|mdx|txt|rst)$/i.test(f);

export function retroStats(root: string, window: { since: string; until: string }): RetroStats {
  for (const d of [window.since, window.until]) if (!DAY.test(d)) throw new Error(`dates are YYYY-MM-DD, not "${d}"`);
  const facts = loadFacts(root);
  const log = Bun.spawnSync(
    ["git", "log", "--no-merges", `--since=${window.since}T00:00:00`, `--until=${window.until}T23:59:59`, "--format=@@%H%x09%s", "--numstat"],
    { cwd: root, stderr: "pipe" },
  );
  if (log.exitCode !== 0) throw new Error(`git log failed: ${log.stderr.toString().trim()}`);

  const commits: Commit[] = [];
  const touches = new Map<string, number>();
  const lines = { test: 0, code: 0 };
  for (const line of log.stdout.toString().split("\n")) {
    if (line.startsWith("@@")) {
      const [sha, ...subject] = line.slice(2).split("\t");
      commits.push({ sha: sha!.slice(0, 7), subject: subject.join("\t") });
      continue;
    }
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) continue;
    const path = m[3]!;
    touches.set(path, (touches.get(path) ?? 0) + 1);
    const changed = (m[1] === "-" ? 0 : Number(m[1])) + (m[2] === "-" ? 0 : Number(m[2]));
    if (matches(facts.test_paths, path)) lines.test += changed;
    else if (!isDoc(path)) lines.code += changed;
  }

  const dir = join(root, facts.paths.incidents);
  const incidents = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => {
          const day = f.slice(0, 10);
          return DAY.test(day) && day >= window.since && day <= window.until;
        })
        .sort()
        .map((f) => `${facts.paths.incidents}/${f}`)
    : [];

  return {
    since: window.since,
    until: window.until,
    commits: commits.length,
    fixes: commits.filter((c) => /^(fix|hotfix|bugfix)\b/i.test(c.subject)),
    reverts: commits.filter((c) => /^revert\b/i.test(c.subject)),
    hotFiles: [...touches].map(([path, n]) => ({ path, commits: n })).sort((a, b) => b.commits - a.commits || a.path.localeCompare(b.path)).slice(0, 10),
    lines,
    incidents,
  };
}

export function render(s: RetroStats): string {
  const total = s.lines.test + s.lines.code;
  const share = total ? `${Math.round((100 * s.lines.test) / total)}%` : "n/a";
  const out = [
    `## Retro numbers: ${s.since} to ${s.until}`,
    "",
    "| Commits | Fixes | Reverts | Incidents | Test share of changed lines |",
    "|---|---|---|---|---|",
    `| ${s.commits} | ${s.fixes.length} | ${s.reverts.length} | ${s.incidents.length} | ${share} |`,
    "",
    "### Most changed files",
    "",
    "| File | Commits |",
    "|---|---|",
    ...s.hotFiles.map((f) => `| \`${f.path}\` | ${f.commits} |`),
    "",
    "### Fixes and reverts",
    "",
    "| Commit | Subject |",
    "|---|---|",
    ...[...s.fixes, ...s.reverts].map((c) => `| ${c.sha} | ${c.subject.replace(/\|/g, "\\|")} |`),
    "",
    "### Incidents",
    "",
    ...(s.incidents.length ? s.incidents.map((i) => `- ${i}`) : ["- none written up in this window"]),
    "",
  ];
  return out.join("\n");
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const opt = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  try {
    const stats = retroStats(opt("root") ?? process.cwd(), {
      since: opt("since") ?? iso(new Date(today.getTime() - 6 * 86_400_000)),
      until: opt("until") ?? iso(today),
    });
    process.stdout.write(render(stats));
  } catch (error) {
    console.error(`retro-stats: ${(error as Error).message}`);
    process.exit(2);
  }
}
