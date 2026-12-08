// weekly-retro: the numbers for one window of history, from git and the incidents folder.
import { afterAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { retroStats } from "../skills/weekly-retro/scripts/retro-stats.ts";
import { cleanup, commit, repo, run, scripts } from "./helpers.ts";

describe("retro stats for 2025-03-01 to 2025-03-08", () => {
  const root = repo();
  commit(root, "feat: early work", { "app/old.rb": "x\n" }, "2025-02-20T10:00:00Z");
  commit(root, "feat: add refunds", { "app/refund.rb": "a\nb\nc\nd\n", "spec/refund_spec.rb": "it\nit\n" }, "2025-03-02T10:00:00Z");
  commit(root, "fix: double refund on retry", { "app/refund.rb": "a\nb\nc\nd\ne\n" }, "2025-03-04T10:00:00Z");
  commit(root, 'Revert "feat: early work"', { "app/old.rb": "" }, "2025-03-05T10:00:00Z");
  commit(root, "docs: incident note", { "docs/ship-loop/incidents/2025-03-05-double-refund.md": "# Double refund\n", "docs/ship-loop/incidents/2025-01-10-old.md": "# Old\n" }, "2025-03-06T10:00:00Z");
  afterAll(() => cleanup(root));

  const stats = retroStats(root, { since: "2025-03-01", until: "2025-03-08" });

  test("counts commits, fixes and reverts inside the window only", () => {
    expect(stats.commits).toBe(4);
    expect(stats.fixes.map((c) => c.subject)).toEqual(["fix: double refund on retry"]);
    expect(stats.reverts.map((c) => c.subject)).toEqual(['Revert "feat: early work"']);
  });

  test("ranks the files that changed most", () => {
    expect(stats.hotFiles[0]).toEqual({ path: "app/refund.rb", commits: 2 });
  });

  test("splits changed lines into test and code", () => {
    expect(stats.lines.test).toBe(2);
    expect(stats.lines.code).toBeGreaterThan(stats.lines.test);
  });

  test("lists incidents dated inside the window", () => {
    expect(stats.incidents).toEqual(["docs/ship-loop/incidents/2025-03-05-double-refund.md"]);
  });

  test("the CLI prints markdown tables", () => {
    const r = run(["bun", join(scripts, "weekly-retro", "scripts", "retro-stats.ts"), "--root", root, "--since", "2025-03-01", "--until", "2025-03-08"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("| Commits | Fixes | Reverts | Incidents | Test share of changed lines |");
    expect(r.out).toContain("app/refund.rb");
  });

  test("a date that is not YYYY-MM-DD is refused (exit 2)", () => {
    expect(run(["bun", join(scripts, "weekly-retro", "scripts", "retro-stats.ts"), "--root", root, "--since", "last week"]).code).toBe(2);
  });
});
