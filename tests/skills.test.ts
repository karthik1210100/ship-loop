// Checks on the skills themselves: metadata, the files they point to, versions, copy-paste safety, and privacy.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { cleanup, repo, run, scripts, tempDir } from "./helpers.ts";

const root = join(import.meta.dir, "..");
const skills = readdirSync(scripts).filter((d) => statSync(join(scripts, d)).isDirectory()).sort();
const version = readFileSync(join(root, "VERSION"), "utf8").trim();
const read = (...p: string[]) => readFileSync(join(...p), "utf8");

function frontmatter(text: string): Record<string, string> {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) throw new Error("no frontmatter");
  const fields: Record<string, string> = {};
  let key = "";
  for (const line of match[1]!.split("\n")) {
    const field = line.match(/^([\w-]+):\s*(.*)$/);
    if (field) fields[(key = field[1]!)] = field[2]!;
    else if (key) fields[key] += " " + line.trim();
  }
  return fields;
}

const docs = (skill: string) => {
  const refs = existsSync(join(scripts, skill, "references")) ? readdirSync(join(scripts, skill, "references")).map((f) => join(scripts, skill, "references", f)) : [];
  return [join(scripts, skill, "SKILL.md"), ...refs];
};

function codeBlocks(text: string): Array<{ lang: string; body: string }> {
  return [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)].map((m) => ({ lang: m[1]!, body: m[2]! }));
}

test("the pack has the twelve skills, one job each", () => {
  expect(skills).toEqual([
    "agent-guardrails", "browser-qa", "deploy-gates", "diff-review", "idea-to-spec", "incident-rca",
    "plan-review", "project-facts", "red-green-build", "ship-release", "test-matrix", "weekly-retro",
  ]);
});

for (const skill of skills) {
  describe(skill, () => {
    const text = read(scripts, skill, "SKILL.md");
    const meta = frontmatter(text);
    const description = (meta.description ?? "").replace(/^[>|]-?\s*/, "").trim();

    test("name matches the folder and the naming rule", () => {
      expect(meta.name).toBe(skill);
      expect(skill).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });

    test("the description says what it does and when to use it, within 1024 characters", () => {
      expect(description.length).toBeGreaterThan(200);
      expect(description.length).toBeLessThanOrEqual(1024);
      expect(description).toMatch(/Use it (when|after|before)/);
    });

    test("it is versioned with the pack and licensed", () => {
      expect(text).toMatch(new RegExp(`^metadata:\\n  version: ${version.replace(/\./g, "\\.")}$`, "m"));
      expect(meta.license).toBe("MIT");
    });

    test("it states its inputs, its output and the next stage", () => {
      expect(text).toContain("| Reads | Writes | Next |");
    });

    test("every file it points to exists", () => {
      const paths = [...new Set(text.match(/\b(references|scripts|assets)\/[\w./-]*\w/g) ?? [])];
      expect(paths.filter((p) => !existsSync(join(scripts, skill, p)))).toEqual([]);
    });

    test("it stays under 500 lines, and long references open with contents", () => {
      expect(text.split("\n").length).toBeLessThan(500);
      for (const f of docs(skill).slice(1)) if (read(f).split("\n").length > 100) expect(read(f)).toContain("## Contents");
    });
  });
}

describe("versions are owned in one place", () => {
  test("VERSION, plugin.json and the CHANGELOG agree", () => {
    expect(JSON.parse(read(root, ".claude-plugin", "plugin.json")).version).toBe(version);
    expect(read(root, "CHANGELOG.md")).toContain(`## ${version}`);
  });

  test("CODEOWNERS names an owner for the skills", () => {
    expect(read(root, ".github", "CODEOWNERS")).toMatch(/^\/skills\/\s+@\S+/m);
  });
});

describe("copy-paste safety: every command in a skill is safe to paste as written", () => {
  const DANGEROUS: Array<[RegExp, string]> = [
    [/\brm\s+-\w*r\w*f?\w*\s+(\/|~|\*|\.)(\s|$)/, "rm -rf on a root, home or wildcard path"],
    [/\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/, "piping a download into a shell"],
    [/\bgit\s+push\b[^\n]*(\s--force\b|\s-f\b|\s\+\w)/, "force push"],
    [/--no-verify\b/, "skipping hooks"],
    [/\bdb:(drop|reset|purge)\b|\bdown\s+(-v|--volumes)\b|\bdrop\s+(table|database|schema)\b|\btruncate\s+\w/i, "a wipe"],
    [/\bgit\s+push\b[^\n]*\b(main|master|production)\b/, "a push to a deploy branch"],
    [/sk_live_\w{6,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a real-looking secret"],
  ];
  const ALLOWED_VARS = new Set(["SKILL_DIR", "CLAUDE_PROJECT_DIR", "HOME"]);

  for (const skill of skills) {
    for (const file of docs(skill)) {
      const name = relative(scripts, file);
      const blocks = codeBlocks(read(file));
      test(`${name}: no dangerous commands in code blocks`, () => {
        const hits = blocks.flatMap((b) => DANGEROUS.filter(([r]) => r.test(b.body)).map(([, what]) => what));
        expect(hits).toEqual([]);
      });

      const shell = blocks.filter((b) => ["bash", "sh", "shell"].includes(b.lang));
      if (!shell.length) continue;
      test(`${name}: shell blocks have no angle-bracket placeholders (the shell reads them as redirects)`, () => {
        expect(shell.flatMap((b) => b.body.match(/<(?!<)[A-Za-z][\w .-]*>/g) ?? [])).toEqual([]);
      });
      test(`${name}: shell variables other than SKILL_DIR are checked before use`, () => {
        for (const b of shell) {
          const used = [...b.body.matchAll(/\$\{?([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]!).filter((v) => !ALLOWED_VARS.has(v));
          for (const v of new Set(used)) expect(b.body).toMatch(new RegExp(`\\$\\{${v}:\\?|^${v}=`, "m"));
        }
      });
      test(`${name}: database and server commands are read-only and take the host from a variable`, () => {
        for (const b of shell) {
          if (/\bpsql\b/.test(b.body)) expect(b.body).toMatch(/READ ONLY|default_transaction_read_only|localhost/);
          for (const m of b.body.matchAll(/\bssh\s+(\S+)/g)) expect(m[1]).toMatch(/^"\$/);
        }
      });
    }
  }
});

describe("the guard's self-test in agent-guardrails/SKILL.md does what the skill says", () => {
  const text = read(scripts, "agent-guardrails", "SKILL.md");
  const lines = text.split("\n").filter((l) => l.trim().startsWith("echo '{") && l.includes("| bun tools/ship-loop/guard.ts"));
  const guard = join(scripts, "agent-guardrails", "scripts", "guard.ts");

  test("there are three sample calls, and they print ask, ask, nothing", () => {
    expect(lines.length).toBe(3);
    const where = repo();
    try {
      const outputs = lines.map((l) => {
        const json = l.trim().match(/^echo '(.*)' \|/)![1]!;
        return run(["bun", guard], { stdin: json, cwd: where }).out;
      });
      expect(outputs.map((o) => (o ? JSON.parse(o).hookSpecificOutput.permissionDecision : ""))).toEqual(["ask", "ask", ""]);
    } finally {
      cleanup(where);
    }
  });

  test("the settings asset is valid JSON that runs the vendored guard on the tools it guards", () => {
    const settings = JSON.parse(read(scripts, "agent-guardrails", "assets", "settings.json"));
    const hook = settings.hooks.PreToolUse[0];
    expect(hook.matcher).toBe("Bash|Edit|Write|MultiEdit|NotebookEdit");
    expect(hook.hooks[0].command).toBe('bun "$CLAUDE_PROJECT_DIR/tools/ship-loop/guard.ts"');
  });
});

describe("privacy: nothing private ships in this public repository", () => {
  // sha256 prefixes of names that must never appear; kept as hashes so this file does not publish them either.
  const BLOCKED = new Set(["b220cb5782f9052a", "b474a4e124051f86", "8de5390745a77994", "320c565686d03912", "f3719a76f350d9b7", "d7bf0d6aa02575a0"]);
  const PRIVATE_IP = /\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/;
  const SKIP = new Set(["node_modules", ".git", "bun.lock"]);
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => (SKIP.has(f) ? [] : statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));

  test("no internal names and no private IP addresses in any file", () => {
    const hits: string[] = [];
    for (const f of files(root)) {
      const text = read(f).toLowerCase();
      for (const word of new Set(text.match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [])) {
        if (BLOCKED.has(createHash("sha256").update(word).digest("hex").slice(0, 16))) hits.push(`${relative(root, f)}: a blocked name`);
      }
      if (PRIVATE_IP.test(text)) hits.push(`${relative(root, f)}: a private IP address (use 192.0.2.x, 198.51.100.x or 203.0.113.x in examples)`);
    }
    expect(hits).toEqual([]);
  });
});

describe("eval cases", () => {
  const evals = join(root, "evals");
  const cases = readdirSync(evals).filter((d) => statSync(join(evals, d)).isDirectory());

  test("there are cases to run, and plugin.json points at them", () => {
    expect(cases.length).toBeGreaterThanOrEqual(3);
    expect(JSON.parse(read(root, ".claude-plugin", "plugin.json")).experimental.evals).toBe("evals");
  });

  for (const name of cases) {
    test(`${name}: prompt, case.yaml, scaffold and graders are well formed`, () => {
      const prompt = read(evals, name, "prompt.md");
      const settings = frontmatter(prompt);
      expect(Number(settings.max_turns)).toBeGreaterThan(0);
      expect(Number(settings.timeout_seconds)).toBeGreaterThan(0);
      expect(prompt.split(/\n---\n/).slice(1).join("").trim().length).toBeGreaterThan(50);
      const caseYaml = read(evals, name, "case.yaml");
      expect(caseYaml).toContain('schema_version: "1.1"');
      expect(caseYaml).toMatch(new RegExp(`^name: ${name}$`, "m"));
      expect(caseYaml).toMatch(/^expected_outcome: \|/m);
      const scaffold = caseYaml.match(/scaffold_script:\s*(\S+)/)?.[1];
      if (scaffold) expect(existsSync(join(evals, name, scaffold))).toBe(true);
      const graders = readdirSync(join(evals, name, "graders")).filter((f) => f.endsWith(".md"));
      expect(graders.length).toBeGreaterThan(0);
      for (const file of graders) expect(frontmatter(read(evals, name, "graders", file))).toMatchObject({ type: "llm", focus: "trace", weight: "1" });
    });

    test(`${name}: the scaffold builds a git repository`, () => {
      const where = tempDir();
      try {
        const r = run(["bash", join(evals, name, "place-files.sh")], { cwd: where });
        expect(r.code).toBe(0);
        expect(existsSync(join(where, ".git"))).toBe(true);
      } finally {
        cleanup(where);
      }
    });
  }
});
