// Throwaway git repositories for the script tests. Nothing here touches the real repository or the network.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const scripts = join(import.meta.dir, "..", "skills");

export function tempDir(prefix = "ship-loop-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
}

export function git(root: string, args: string[], env: Record<string, string> = {}): string {
  const result = Bun.spawnSync(["git", ...args], {
    cwd: root,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      ...env,
    },
  });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

// A repository with one commit holding `files`, on branch main.
export function repo(files: Record<string, string> = {}): string {
  const root = tempDir();
  git(root, ["init", "-q", "-b", "main"]);
  writeFiles(root, { "README.md": "fixture\n", ...files });
  commit(root, "initial");
  return root;
}

export function commit(root: string, message: string, files: Record<string, string> = {}, date?: string): string {
  writeFiles(root, files);
  git(root, ["add", "-A"]);
  const env: Record<string, string> = date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {};
  git(root, ["commit", "-q", "--allow-empty", "-m", message], env);
  return git(root, ["rev-parse", "HEAD"]);
}

export function cleanup(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

export function run(cmd: string[], opts: { cwd?: string; stdin?: string; env?: Record<string, string> } = {}): { code: number; out: string; err: string } {
  const result = Bun.spawnSync(cmd, {
    cwd: opts.cwd,
    env: opts.env ? { ...process.env, ...opts.env } : undefined,
    stdin: opts.stdin === undefined ? "ignore" : new TextEncoder().encode(opts.stdin),
  });
  return { code: result.exitCode ?? -1, out: result.stdout.toString(), err: result.stderr.toString() };
}

// A facts file as the project-facts skill writes it: prose around one fenced yaml block.
export function factsFile(yaml: string): string {
  return `# Project facts\n\nRead by every ship-loop skill.\n\n\`\`\`yaml\n${yaml.trim()}\n\`\`\`\n\n## Traps\n\n- none yet\n`;
}
