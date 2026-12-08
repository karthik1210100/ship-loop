#!/usr/bin/env bun
// A Claude Code PreToolUse hook. It reads the tool call on stdin and prints a decision only when the call is one a
// human must see first; otherwise it prints nothing and the normal permission flow decides.
//
//   deny  a write (or anything not shown to be read-only) against a production database
//   ask   pushes that deploy or rewrite history, changes on a production server, writes to a shared database,
//         reading or editing secret and env files, printing the environment, local wipes, edits to the guardrails
//
// Facts (environments, hosts, secret files) come from docs/ship-loop/facts.md in the session's repository.
// Bun only, no dependencies, no network.
import { relative, isAbsolute } from "node:path";
import { isExampleFile, loadFacts, matches, type Environment, type Facts } from "./facts.ts";

export interface HookInput {
  tool_name: string;
  tool_input: Record<string, unknown>;
  cwd?: string;
  hook_event_name?: string;
}
export interface Decision {
  decision: "deny" | "ask";
  reason: string;
}
export interface Context {
  currentBranch: string | null;
  cwd: string;
}

const escape = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
const hostPattern = (host: string) => new RegExp(`(?<![A-Za-z0-9.-])${host.split("*").map(escape).join("[A-Za-z0-9-]*")}(?![A-Za-z0-9-])`);
const hostIn = (command: string, host: string) => hostPattern(host).test(command);

const PROD_MARKER =
  /\b(RAILS_ENV|RACK_ENV|NODE_ENV|APP_ENV|MIX_ENV)=["']?(production|prod)\b|(?:^|\s)(-e|--environment|--env)[=\s]+["']?(production|prod)\b|\$\{?(?:[A-Z0-9]+_)*PROD(?:UCTION)?(?![A-Z0-9])(?:_[A-Z0-9]+)*\}?/;

const DB_CLIENT =
  /\b(psql|pg_dump|pg_restore|mysql|mariadb|mongosh|mongo|redis-cli|sqlcmd)\b|\b(rails|rake)\s+(runner|r|console|c|dbconsole|db:[\w:]+)\b|\bprisma\s+(db|migrate)\b|\bdrizzle-kit\s+(push|migrate|drop)\b|\b(knex|sequelize)\b[^|;&]*\bmigrat/;
const READ_ONLY_MARKER = /\b(BEGIN|START\s+TRANSACTION)\s+READ\s+ONLY\b|\bSET\s+(SESSION\s+CHARACTERISTICS\s+AS\s+)?TRANSACTION\s+READ\s+ONLY\b|default_transaction_read_only\s*=\s*on/i;
const SQL_WRITE =
  /\b(insert|update|delete|merge|upsert|replace\s+into|drop|truncate|alter|create|grant|revoke|copy|call|do|vacuum|reindex|cluster|refresh|lock|comment\s+on|reassign|rename|load\s+data)\b/i;
const REDIS_WRITE =
  /\b(set|setex|setnx|mset|getset|del|unlink|flushall|flushdb|expire|pexpire|persist|rename|hset|hmset|hdel|lpush|rpush|lpop|rpop|lrem|ltrim|sadd|srem|spop|zadd|zrem|incr|incrby|decr|decrby|append|eval|evalsha|script|shutdown|config\s+set|save|bgsave|migrate|restore|move|swapdb|xadd|xdel|publish)\b/i;
const MONGO_WRITE = /\.(insert\w*|update\w*|delete\w*|remove|drop\w*|replace\w*|bulkWrite|createIndex\w*|rename\w*)\s*\(/;
const INLINE_SQL = /\s(-c|--command|-e|--execute|--eval)(\s|=)|<<|\|\s*(psql|mysql|mariadb)\b/;

const segments = (command: string) => command.split(/&&|\|\||;|\||\n/).map((s) => s.trim()).filter(Boolean);
const tokens = (command: string) => command.split(/[\s'"`;|&()<>=]+/).filter(Boolean);

function targetedEnvironments(command: string, facts: Facts): { prod?: Environment; shared?: Environment } {
  const hit = facts.environments.filter((e) => e.hosts.some((h) => hostIn(command, h)));
  let prod = hit.find((e) => e.production);
  if (!prod && PROD_MARKER.test(command)) {
    prod = facts.environments.find((e) => e.production) ?? { name: "production", branch: null, hosts: [], money: "none", deploys_on_push: false, production: true };
  }
  return { prod, shared: hit.find((e) => !e.production) };
}

function databaseRule(command: string, facts: Facts): Decision | null {
  const client = command.match(DB_CLIENT);
  if (!client) return null;
  const { prod, shared } = targetedEnvironments(command, facts);
  if (!prod && !shared) return null;

  const which = client[0];
  let readOnly: boolean;
  if (READ_ONLY_MARKER.test(command)) readOnly = true;
  else if (/^pg_dump$/.test(which)) readOnly = true;
  else if (/^redis-cli$/.test(which)) readOnly = !REDIS_WRITE.test(command.slice(command.indexOf("redis-cli") + 9).replace(/-h\s+\S+|-p\s+\S+|-a\s+\S+|-n\s+\S+/g, ""));
  else if (/^(mongosh|mongo)$/.test(which)) readOnly = INLINE_SQL.test(command) && !MONGO_WRITE.test(command);
  else if (/^(psql|mysql|mariadb|sqlcmd)$/.test(which)) readOnly = INLINE_SQL.test(command) && !SQL_WRITE.test(command.replace(/\b(updated|created|deleted|dropped)_\w+/gi, ""));
  else readOnly = /\bdb:(version|migrate:status)\b/.test(which);
  if (readOnly) return null;

  if (prod) {
    const where = prod.hosts.find((h) => hostIn(command, h));
    return {
      decision: "deny",
      reason:
        `Production is read-only for agents: \`${which}\` here writes to ${prod.name}${where ? ` (${where})` : ""}, or cannot be shown to be read-only. ` +
        `Read inside a READ ONLY transaction (BEGIN READ ONLY; ... ROLLBACK;). A change to production data goes in a migration or a reviewed script that ships through the normal deploy, run by a human.`,
    };
  }
  return {
    decision: "ask",
    reason: `This writes to the shared ${shared!.name} database (${shared!.hosts.find((h) => hostIn(command, h))}). Other people's test data lives there: confirm it is meant.`,
  };
}

const REMOTE_READ_ONLY = [
  /^(cd|ls|pwd|tail|head|grep|rg|find|wc|cut|sort|uniq|df|du|free|uptime|whoami|id|hostname|date|ps|stat|file|echo|printf|test|true|which|cat|less)\b/,
  /^docker(\s+compose|-compose)?\s+(ps|logs|images|top|version|stats\s+--no-stream)\b/,
  /^docker\s+compose\s+(-f\s+\S+\s+)*(ps|logs|images|top)\b/,
  /^git\s+(rev-parse|log|status|diff|show|branch|describe|remote\s+-v)\b/,
  /^systemctl\s+(status|is-active|list-units)\b/,
  /^journalctl\b/,
];

function productionServerRule(command: string, facts: Facts): Decision | null {
  const prodHosts = facts.environments.filter((e) => e.production).flatMap((e) => e.hosts.map((h) => ({ e, h })));
  const hit = prodHosts.find(({ h }) => hostIn(command, h));
  if (!hit) return null;
  if (/\b(scp|rsync)\b/.test(command)) {
    return { decision: "ask", reason: `This moves files to or from a production server (${hit.e.name}, ${hit.h}). Confirm it is meant.` };
  }
  const ssh = command.match(/\bssh\b/);
  if (!ssh) return null;
  const at = command.slice(ssh.index!).search(hostPattern(hit.h));
  const rest = command.slice(ssh.index! + at).replace(/^\S+/, "").trim();
  if (/<\s*\S/.test(rest.replace(/^(['"]).*?\1/s, ""))) {
    return { decision: "ask", reason: `This feeds a local script to a production server (${hit.e.name}, ${hit.h}). Confirm what it runs.` };
  }
  const remote = rest.replace(/^(['"])([\s\S]*)\1$/, "$2");
  if (!remote) return { decision: "ask", reason: `This opens an interactive shell on a production server (${hit.e.name}, ${hit.h}).` };
  const unsafe = segments(remote)
    .map((s) => s.replace(/^sudo\s+(-u\s+\S+\s+)?/, ""))
    .filter((s) => !REMOTE_READ_ONLY.some((r) => r.test(s)));
  if (!unsafe.length) return null;
  return {
    decision: "ask",
    reason: `This changes a production server (${hit.e.name}, ${hit.h}): \`${unsafe[0]}\`. Production is read-only for agents unless a human says yes.`,
  };
}

const PRINT_VERBS = new Set(["cat", "less", "more", "head", "tail", "grep", "egrep", "fgrep", "rg", "awk", "bat", "nl", "strings", "xxd", "od", "hexdump", "sed", "diff", "vim", "vi", "nano", "base64", "tac", "jq", "yq", "type"]);
const WRITE_VERBS = new Set(["tee", "cp", "mv", "install", "rsync", "scp", "truncate", "rm", "shred", "ln", "dd"]);

function secretsRule(command: string, facts: Facts): Decision | null {
  for (const s of segments(command)) {
    if (
      /^env\s*$/.test(s) || /^printenv\s*$/.test(s) || /^export\s+-p\b/.test(s) || /^(declare|typeset)\s+-\w*[px]/.test(s) || /^set\s*$/.test(s) ||
      /\bdocker[\s-]compose\b.*\sconfig\b/.test(s) || /\bdocker\s+(container\s+)?inspect\b/.test(s) || /\bkubectl\s+get\s+secrets?\b/.test(s) || /\/proc\/\S*environ\b/.test(s)
    ) {
      return { decision: "ask", reason: "This prints environment or secret values into the transcript. Read key names only (cut -d= -f1 .env), or confirm." };
    }
  }
  const all = tokens(command);
  const secrets = all.filter((t) => matches(facts.secret_files, t) && !isExampleFile(t));
  if (!secrets.length) return null;
  const file = secrets[0];
  const redirected = [...command.matchAll(/(?:>>?|>\|)\s*['"]?([^\s'";|&)]+)/g)].some((m) => matches(facts.secret_files, m[1]!) && !isExampleFile(m[1]!));
  const inPlace = /\b(sed|perl)\b[^|;&]*\s(-i\S*|--in-place|-pi\S*)/.test(command);
  if (redirected || inPlace || all.some((t) => WRITE_VERBS.has(t))) {
    return { decision: "ask", reason: `This edits or copies a secret or env file (${file}). Every environment that reads it changes: confirm, and say which server needs a recreate.` };
  }
  const namesOnly = /\bcut\b[^|;&]*-d\s*['"]?=['"]?[^|;&]*-f\s*1\b/.test(command);
  if (!namesOnly && all.some((t) => PRINT_VERBS.has(t))) {
    return { decision: "ask", reason: `This prints a secret or env file (${file}) into the transcript. Read key names only (cut -d= -f1 ${file}), or confirm.` };
  }
  return null;
}

function pushRule(command: string, facts: Facts, ctx: Context): Decision | null {
  for (const s of segments(command)) {
    const m = s.match(/^(?:\S+=\S+\s+)*git\s+(?:-C\s+\S+\s+|-c\s+\S+\s+)*push\b(.*)$/);
    if (!m) continue;
    const words = m[1]!.trim().split(/\s+/).filter(Boolean);
    const flags: string[] = [];
    const args: string[] = [];
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (/^(-o|--push-option|--repo|--receive-pack|--exec)$/.test(w)) i++;
      else if (w.startsWith("-")) flags.push(w);
      else args.push(w);
    }
    const refspecs = args.slice(1);
    if (flags.some((f) => /^(--force|-f|--force-with-lease|--force-if-includes)(=|$)/.test(f) || /^-\w*f/.test(f)) || refspecs.some((r) => r.startsWith("+"))) {
      return { decision: "ask", reason: "This force-pushes: it rewrites history on the remote, and other people's copies break. Confirm." };
    }
    if (flags.some((f) => /^(--delete|-d|--mirror|--prune)$/.test(f)) || refspecs.some((r) => r.startsWith(":"))) {
      return { decision: "ask", reason: "This deletes branches on the remote. Confirm which." };
    }
    const targets = flags.includes("--all")
      ? facts.environments.map((e) => e.branch).filter((b): b is string => !!b)
      : refspecs.length
        ? refspecs.map((r) => {
            const dst = r.includes(":") ? r.slice(r.indexOf(":") + 1) : r;
            const name = dst.replace(/^refs\/heads\//, "");
            return name === "HEAD" ? ctx.currentBranch : name;
          })
        : [ctx.currentBranch];
    for (const branch of targets) {
      const env = facts.environments.find((e) => e.branch && e.branch === branch && (e.deploys_on_push || e.production));
      if (!env) continue;
      const money = env.money === "live" ? " and moves live money" : env.money === "sandbox" ? " (sandbox money)" : "";
      return {
        decision: "ask",
        reason: `Pushing to ${branch} deploys ${env.name}${money}${env.deploys_on_push ? ": the push builds, deploys and runs migrations" : ""}. Confirm the deploy gates passed and that it should go now.`,
      };
    }
  }
  return null;
}

const WIPES: Array<[RegExp, string]> = [
  [/\b(rails|rake)\s+db:(drop|reset|purge|schema:load|structure:load|truncate_all)\b/, "wipes a database"],
  [/\bprisma\s+migrate\s+reset\b|\bdrizzle-kit\s+drop\b|\bdrop\s+(database|schema)\b/i, "wipes a database"],
  [/\bdocker[\s-]compose\b.*\sdown\b.*(\s-v\b|--volumes)|\bdocker\s+volume\s+(rm|prune)\b|\bdocker\s+system\s+prune\b.*--volumes/, "deletes Docker volumes, and the data in them"],
  [/\bgit\s+reset\s+--hard\b|\bgit\s+clean\s+-\w*f|\bgit\s+checkout\s+--\s+\.(\s|$)|\bgit\s+restore\s+(--\S+\s+)*\.(\s|$)|\bgit\s+stash\s+(drop|clear)\b|\bgit\s+branch\s+-D\b/, "throws away uncommitted or unmerged work"],
  [/\brm\s+(-\w*r\w*f\w*|-\w*f\w*r\w*|-r\s+-f|-f\s+-r|--recursive\s+--force|--force\s+--recursive)\s+(\S+\s+)*(\/|~|\.|\.\.|\*|\$HOME|\/\*)(\s|$)/, "deletes a whole folder tree"],
];

function wipeRule(command: string): Decision | null {
  for (const [pattern, what] of WIPES) {
    if (pattern.test(command)) return { decision: "ask", reason: `This ${what}; it cannot be brought back. Confirm.` };
  }
  return null;
}

const GUARDRAIL_FILES = [".claude/settings.json", ".claude/settings.local.json", "**/agent-guardrails/scripts/*.ts"];

function editRule(input: HookInput, facts: Facts, ctx: Context): Decision | null {
  const raw = (input.tool_input.file_path ?? input.tool_input.notebook_path) as string | undefined;
  if (!raw) return null;
  const rel = isAbsolute(raw) && !relative(ctx.cwd, raw).startsWith("..") ? relative(ctx.cwd, raw) : raw;
  if (matches(GUARDRAIL_FILES, rel)) {
    return { decision: "ask", reason: `This changes the guardrails themselves (${rel}). Confirm: an agent loosening its own checks needs a human.` };
  }
  if (matches(facts.secret_files, rel) && !isExampleFile(rel)) {
    return { decision: "ask", reason: `This edits a secret or env file (${rel}). Every environment that reads it changes: confirm, and say which server needs a recreate.` };
  }
  return null;
}

export function decide(input: HookInput, facts: Facts, ctx: Context): Decision | null {
  if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(input.tool_name)) return editRule(input, facts, ctx);
  if (input.tool_name !== "Bash") return null;
  const command = String(input.tool_input.command ?? "");
  return databaseRule(command, facts) ?? secretsRule(command, facts) ?? productionServerRule(command, facts) ?? pushRule(command, facts, ctx) ?? wipeRule(command);
}

function emit(d: Decision): void {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: d.decision, permissionDecisionReason: d.reason } }));
}

function gitLine(cwd: string, args: string[]): string | null {
  const r = Bun.spawnSync(["git", ...args], { cwd, stderr: "ignore" });
  return r.exitCode === 0 ? r.stdout.toString().trim() || null : null;
}

if (import.meta.main) {
  let input: HookInput;
  try {
    input = JSON.parse(await Bun.stdin.text());
  } catch {
    console.error("guard: could not read the hook input as JSON; letting the call through");
    process.exit(0);
  }
  const cwd = input.cwd ?? process.cwd();
  const root = gitLine(cwd, ["rev-parse", "--show-toplevel"]) ?? cwd;
  let facts: Facts;
  try {
    facts = loadFacts(root);
  } catch (error) {
    emit({ decision: "ask", reason: `guard: ${(error as Error).message}. Until docs/ship-loop/facts.md is fixed, every tool call asks.` });
    process.exit(0);
  }
  const decision = decide(input, facts, { currentBranch: gitLine(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]), cwd: root });
  if (decision) emit(decision);
}
