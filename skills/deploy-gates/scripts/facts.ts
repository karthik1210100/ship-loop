// The project facts every ship-loop skill reads: docs/ship-loop/facts.md, prose around one fenced yaml block.
// Each skill that runs a script carries an identical copy of this file, so it installs on its own.
// Bun only, no dependencies.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export const FACTS_FILE = "docs/ship-loop/facts.md";

export type Money = "live" | "sandbox" | "none";

export interface Environment {
  name: string;
  branch: string | null;
  hosts: string[];
  money: Money;
  deploys_on_push: boolean;
  production: boolean;
}

export interface Facts {
  environments: Environment[];
  money_paths: string[];
  test_paths: string[];
  secret_files: string[];
  env_sources: { example: string[]; compose: string[]; ci: string[]; code: string[] };
  migrations: string[];
  roles: { user: string[]; admin: string[] };
  paths: { changes: string; incidents: string; retros: string };
  source: string | null;
}

export const DEFAULTS: Omit<Facts, "environments" | "source"> = {
  money_paths: [],
  test_paths: ["spec/**", "test/**", "tests/**", "e2e/**", "**/__tests__/**", "**/*.test.*", "**/*.spec.*", "**/*_test.*", "**/*_spec.*"],
  secret_files: [".env", ".env.*", "config/master.key", "config/credentials/**", "config/credentials.yml.enc", "*.pem", "*.key", "secrets.yml", "secrets.json", "id_rsa", "id_ed25519"],
  env_sources: {
    example: [".env.example", ".env.sample", ".env.template"],
    compose: ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml", "docker-compose.*.yml"],
    ci: [".github/workflows/*.yml", ".github/workflows/*.yaml", "Jenkinsfile", ".gitlab-ci.yml"],
    code: ["."],
  },
  migrations: ["db/migrate/*.rb", "migrations/*.sql", "db/migrations/*.sql", "prisma/migrations/*/migration.sql"],
  roles: { user: ["user"], admin: ["admin"] },
  paths: { changes: "docs/ship-loop/changes", incidents: "docs/ship-loop/incidents", retros: "docs/ship-loop/retros" },
};

// With no environments written down, the usual deploy branch names are treated as production.
const DEFAULT_ENVIRONMENTS: Environment[] = ["main", "master", "production"].map((branch) => ({
  name: `production (assumed for ${branch})`,
  branch,
  hosts: [],
  money: "none",
  deploys_on_push: true,
  production: true,
}));

const strings = (value: unknown, field: string): string[] => {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => {
    if (typeof v !== "string" && typeof v !== "number") throw new Error(`facts: ${field} must be a list of strings`);
    return String(v);
  });
};

const orDefault = (value: unknown, field: string, fallback: string[]): string[] =>
  value === undefined || value === null ? fallback : strings(value, field);

export function parseFacts(markdown: string, source: string | null = null): Facts {
  const block = markdown.match(/^```ya?ml\s*\n([\s\S]*?)^```/m);
  let data: Record<string, unknown> = {};
  if (block) {
    try {
      data = (Bun.YAML.parse(block[1]!) ?? {}) as Record<string, unknown>;
    } catch (error) {
      throw new Error(`facts: the yaml block in ${source ?? "the facts file"} does not parse: ${(error as Error).message}`);
    }
    if (typeof data !== "object" || Array.isArray(data)) throw new Error("facts: the yaml block must be a mapping");
  }

  const envs = (data.environments ?? []) as Array<Record<string, unknown>>;
  if (!Array.isArray(envs)) throw new Error("facts: environments must be a list");
  const environments: Environment[] = envs.map((e, i) => {
    const name = String(e.name ?? `environment ${i + 1}`);
    const money = String(e.money ?? "none");
    if (!["live", "sandbox", "none"].includes(money)) throw new Error(`facts: ${name}: money must be live, sandbox or none, not "${money}"`);
    return {
      name,
      branch: e.branch === undefined || e.branch === null ? null : String(e.branch),
      hosts: strings(e.hosts, `${name}.hosts`),
      money: money as Money,
      deploys_on_push: e.deploys_on_push === true,
      production: /^(prod|production|live)$/i.test(name) || money === "live",
    };
  });

  const sources = (data.env_sources ?? {}) as Record<string, unknown>;
  const roles = (data.roles ?? {}) as Record<string, unknown>;
  const paths = (data.paths ?? {}) as Record<string, unknown>;
  return {
    environments: environments.length ? environments : DEFAULT_ENVIRONMENTS,
    money_paths: orDefault(data.money_paths, "money_paths", DEFAULTS.money_paths),
    test_paths: orDefault(data.test_paths, "test_paths", DEFAULTS.test_paths),
    secret_files: orDefault(data.secret_files, "secret_files", DEFAULTS.secret_files),
    env_sources: {
      example: orDefault(sources.example, "env_sources.example", DEFAULTS.env_sources.example),
      compose: orDefault(sources.compose, "env_sources.compose", DEFAULTS.env_sources.compose),
      ci: orDefault(sources.ci, "env_sources.ci", DEFAULTS.env_sources.ci),
      code: orDefault(sources.code, "env_sources.code", DEFAULTS.env_sources.code),
    },
    migrations: orDefault(data.migrations, "migrations", DEFAULTS.migrations),
    roles: {
      user: orDefault(roles.user, "roles.user", DEFAULTS.roles.user),
      admin: orDefault(roles.admin, "roles.admin", DEFAULTS.roles.admin),
    },
    paths: {
      changes: String(paths.changes ?? DEFAULTS.paths.changes),
      incidents: String(paths.incidents ?? DEFAULTS.paths.incidents),
      retros: String(paths.retros ?? DEFAULTS.paths.retros),
    },
    source,
  };
}

export function loadFacts(root: string): Facts {
  const file = join(root, FACTS_FILE);
  return existsSync(file) ? parseFacts(readFileSync(file, "utf8"), file) : parseFacts("", null);
}

const normalise = (path: string) => path.replace(/\\/g, "/").replace(/^\.\//, "");

// A pattern with no slash also matches the file name in any folder (".env" matches "deploy/.env").
export function matches(globs: string[], path: string): boolean {
  const p = normalise(path);
  const name = basename(p);
  return globs.some((g) => new Bun.Glob(g).match(p) || (!g.includes("/") && new Bun.Glob(g).match(name)));
}

export function isExampleFile(path: string): boolean {
  return /\.(example|sample|template|dist)(\.|$)/i.test(basename(path));
}
