// The PreToolUse guard: production is read-only, secrets and deploy pushes need a yes, local wipes need a yes.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { decide, type HookInput } from "../skills/agent-guardrails/scripts/guard.ts";
import { parseFacts } from "../skills/agent-guardrails/scripts/facts.ts";
import { cleanup, factsFile, repo, run, scripts, writeFiles } from "./helpers.ts";

const facts = parseFacts(
  factsFile(`
environments:
  - name: production
    branch: main
    hosts: [app.example.com, db.prod.internal, 203.0.113.10]
    money: live
    deploys_on_push: true
  - name: staging
    branch: staging
    hosts: [staging.example.com, db.staging.internal]
    money: sandbox
    deploys_on_push: true
`),
);

const guard = (input: HookInput, branch = "feature/refunds") => decide(input, facts, { currentBranch: branch, cwd: "/repo" });
const bash = (command: string, branch?: string) => guard({ tool_name: "Bash", tool_input: { command } }, branch);
const edit = (file_path: string, tool_name = "Edit") => guard({ tool_name, tool_input: { file_path } });

describe("production databases are read-only", () => {
  const denied = [
    `psql -h db.prod.internal -U app -c "UPDATE orders SET status='paid' WHERE id = 4"`,
    `psql "postgres://app:pw@db.prod.internal:5432/app" -c "delete from users where id = 9"`,
    `PGHOST=203.0.113.10 psql -c "insert into flags values ('x')"`,
    `psql $PROD_DATABASE_URL -c "truncate audit_log"`,
    `RAILS_ENV=production bundle exec rails runner 'User.find(3).update!(admin: true)'`,
    `ssh deploy@app.example.com "cd /opt/app && docker compose exec web bin/rails db:migrate"`,
    `ssh deploy@app.example.com 'docker compose exec web bin/rails console'`,
    `redis-cli -h db.prod.internal FLUSHALL`,
    `mysql -h db.prod.internal -e "drop table sessions"`,
  ];
  for (const command of denied) {
    test(`denies: ${command}`, () => {
      const d = bash(command);
      expect(d?.decision).toBe("deny");
      expect(d?.reason).toMatch(/production/i);
      expect(d?.reason).toMatch(/read-only/i);
    });
  }

  const allowed = [
    `psql -h db.prod.internal -U app -c "select count(*) from orders where status = 'paid'"`,
    `psql -h db.prod.internal <<'SQL'\nBEGIN READ ONLY;\nSELECT id FROM orders LIMIT 5;\nROLLBACK;\nSQL`,
    `psql $PROD_DATABASE_URL -c "explain select * from orders"`,
    `redis-cli -h db.prod.internal GET session:42`,
    `psql -h localhost -c "update orders set status = 'paid'"`,
    `bin/rails db:migrate`,
  ];
  for (const command of allowed) {
    test(`lets through: ${command.split("\n")[0]}`, () => {
      expect(bash(command)).toBeNull();
    });
  }

  for (const command of [`ssh deploy@app.example.com "docker compose logs --tail 100 web"`, `ssh -i ~/.ssh/deploy deploy@app.example.com 'cd /opt/app && git rev-parse HEAD && git status --porcelain'`]) {
    test(`read-only commands on a production server go through: ${command}`, () => expect(bash(command)).toBeNull());
  }

  for (const command of [`ssh deploy@app.example.com "docker compose restart web"`, "scp build.tar deploy@app.example.com:/opt/app/", `ssh deploy@app.example.com 'bash -s' < collect.sh`]) {
    test(`changing a production server asks: ${command}`, () => {
      const d = bash(command);
      expect(d?.decision).toBe("ask");
      expect(d?.reason).toMatch(/production server/);
    });
  }

  test("an agent editing its own guardrails asks", () => {
    expect(edit("/repo/.claude/settings.json")?.decision).toBe("ask");
    expect(edit("/repo/.claude/settings.json")?.reason).toMatch(/guardrails/);
  });

  test("a write to a shared non-production database asks first", () => {
    const d = bash(`psql -h db.staging.internal -c "update payouts set state = 'failed'"`);
    expect(d?.decision).toBe("ask");
    expect(d?.reason).toMatch(/staging/);
  });
});

describe("pushes that deploy need a yes", () => {
  test("a push to the production branch says it deploys and moves live money", () => {
    const d = bash("git push origin main");
    expect(d?.decision).toBe("ask");
    expect(d?.reason).toMatch(/production/);
    expect(d?.reason).toMatch(/live money/i);
  });

  for (const command of ["git push origin HEAD:staging", "git push -u origin refs/heads/staging", "git push origin feature/refunds:main"]) {
    test(`asks: ${command}`, () => expect(bash(command)?.decision).toBe("ask"));
  }

  test("a bare push asks when the current branch deploys", () => {
    expect(bash("git push", "main")?.decision).toBe("ask");
    expect(bash("git push")).toBeNull();
  });

  test("a feature branch push goes through", () => {
    expect(bash("git push -u origin feature/refunds")).toBeNull();
  });

  for (const command of ["git push --force origin feature/refunds", "git push origin +feature/refunds", "git push origin --delete old-branch", "git push origin :old-branch", "git push --force-with-lease"]) {
    test(`history rewrites and deletes ask: ${command}`, () => {
      const d = bash(command);
      expect(d?.decision).toBe("ask");
      expect(d?.reason).toMatch(/rewrite|delete/i);
    });
  }
});

describe("secrets and environment files need a yes", () => {
  const asks = [
    "cat .env",
    "grep STRIPE .env.production",
    `echo "FEATURE_X=1" >> .env`,
    "sed -i 's/RETRIES=1/RETRIES=5/' .env",
    "cp /tmp/new.env .env.production",
    "sed -i s/a/b/ config/master.key",
    `ssh deploy@app.example.com "sed -i s/A=1/A=2/ /opt/app/.env"`,
    "printenv",
    "env",
    "docker compose config",
  ];
  for (const command of asks) {
    test(`asks: ${command}`, () => {
      const d = bash(command);
      expect(d?.decision).toBe("ask");
      expect(d?.reason).toMatch(/secret|env/i);
    });
  }

  for (const command of ["cut -d= -f1 .env", "cat .env.example", "env FOO=1 bun test", "printenv NODE_ENV", "ls -la"]) {
    test(`lets through: ${command}`, () => expect(bash(command)).toBeNull());
  }

  for (const [path, tool] of [["/repo/.env", "Edit"], ["/repo/.env.production", "Write"], ["/repo/config/credentials/production.yml.enc", "Write"], ["/repo/deploy/.env", "MultiEdit"]] as const) {
    test(`${tool} of ${path} asks`, () => expect(edit(path, tool)?.decision).toBe("ask"));
  }

  for (const path of ["/repo/.env.example", "/repo/src/config.ts", "/repo/docs/env.md"]) {
    test(`Edit of ${path} goes through`, () => expect(edit(path)).toBeNull());
  }
});

describe("local wipes need a yes", () => {
  for (const command of ["bin/rails db:drop", "bundle exec rake db:reset", "docker compose down -v", "docker volume prune -f", "git reset --hard HEAD~3", "git clean -fdx", "rm -rf .", "rm -rf ~", "bunx prisma migrate reset --force"]) {
    test(`asks: ${command}`, () => expect(bash(command)?.decision).toBe("ask"));
  }
  for (const command of ["rm -rf node_modules dist", "git reset --soft HEAD~1", "docker compose down", "bun test"]) {
    test(`lets through: ${command}`, () => expect(bash(command)).toBeNull());
  }
});

describe("with no facts file", () => {
  const none = parseFacts("");
  test("main, master and production still count as deploy branches", () => {
    for (const branch of ["main", "master", "production"]) {
      expect(decide({ tool_name: "Bash", tool_input: { command: `git push origin ${branch}` } }, none, { currentBranch: "x", cwd: "/r" })?.decision).toBe("ask");
    }
  });
});

describe("as a Claude Code hook", () => {
  const hook = join(scripts, "agent-guardrails", "scripts", "guard.ts");

  test("prints a deny decision in the hook format, reading facts from the session's cwd", () => {
    const root = repo({ "docs/ship-loop/facts.md": factsFile("environments:\n  - name: production\n    branch: main\n    hosts: [db.prod.internal]\n    money: live\n") });
    try {
      const input = { hook_event_name: "PreToolUse", cwd: root, tool_name: "Bash", tool_input: { command: `psql -h db.prod.internal -c "delete from orders"` } };
      const r = run(["bun", hook], { stdin: JSON.stringify(input) });
      expect(r.code).toBe(0);
      const out = JSON.parse(r.out);
      expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
      expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
      expect(out.hookSpecificOutput.permissionDecisionReason).toMatch(/read-only/i);
    } finally {
      cleanup(root);
    }
  });

  test("prints nothing for a harmless command, so the normal permission flow decides", () => {
    const root = repo();
    try {
      const r = run(["bun", hook], { stdin: JSON.stringify({ cwd: root, tool_name: "Bash", tool_input: { command: "bun test" } }) });
      expect(r.code).toBe(0);
      expect(r.out).toBe("");
    } finally {
      cleanup(root);
    }
  });

  test("a broken facts file asks for every tool call rather than guessing", () => {
    const root = repo();
    try {
      writeFiles(root, { "docs/ship-loop/facts.md": "```yaml\nenvironments: [\n```\n" });
      const r = run(["bun", hook], { stdin: JSON.stringify({ cwd: root, tool_name: "Bash", tool_input: { command: "ls" } }) });
      expect(JSON.parse(r.out).hookSpecificOutput.permissionDecision).toBe("ask");
    } finally {
      cleanup(root);
    }
  });

  test("unreadable input is reported on stderr and blocks nothing", () => {
    const r = run(["bun", hook], { stdin: "not json" });
    expect(r.code).toBe(0);
    expect(r.out).toBe("");
    expect(r.err).toMatch(/guard/);
  });
});
