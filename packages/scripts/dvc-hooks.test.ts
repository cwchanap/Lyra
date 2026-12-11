import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const ZERO = "0".repeat(40);
const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function git(root: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf-8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function commitFile(
  root: string,
  rel: string,
  text: string,
  msg: string,
): string {
  const full = join(root, rel);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, text);
  git(root, "add", rel);
  git(root, "commit", "-qm", msg);
  return git(root, "rev-parse", "HEAD");
}

/**
 * Fake pinned dvc: logs argv to <root>/.dvc-calls (absolute path — the
 * upload preflight/push run from a snapshot worktree, not <root>),
 * answers `cache dir` / `config` preflight calls with success (so
 * $FAKE_DVC_EXIT only simulates the push itself), otherwise exits with
 * $FAKE_DVC_EXIT.
 */
function installFakeDvc(root: string): void {
  const bin = join(root, ".venv-dvc/bin/dvc");
  mkdirSync(join(bin, ".."), { recursive: true });
  writeFileSync(
    bin,
    `#!/bin/sh\necho "$@" >> "${root}/.dvc-calls"\nif [ "$1" = "cache" ] && [ "$2" = "dir" ]; then\nprintf '%s\\n' "${root}/.dvc/cache"\nexit 0\nfi\nif [ "$1" = "config" ]; then\nexit 0\nfi\nexit "\${FAKE_DVC_EXIT:-0}"\n`,
  );
  chmodSync(bin, 0o755);
}

function dvcCalls(root: string): string {
  const log = join(root, ".dvc-calls");
  return existsSync(log) ? readFileSync(log, "utf-8") : "";
}

function makeRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "lyra-dvc-hooks-"));
  tempRoots.push(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test");
  git(root, "config", "commit.gpgsign", "false");
  // Disable inherited (e.g. global core.hooksPath) hooks so fixture
  // commits cannot be blocked by the user's hooks; runHook invokes the
  // hook under test directly, so coverage is unaffected.
  const emptyHooks = join(root, ".empty-hooks");
  mkdirSync(emptyHooks, { recursive: true });
  git(root, "config", "core.hooksPath", emptyHooks);
  git(root, "remote", "add", "origin", "https://example.invalid/repo.git");
  // Migrated tree: `.dvc/config` present so the pre-push gate is active.
  // (The pre-Task-1 inert test below removes it.)
  mkdirSync(join(root, ".dvc"), { recursive: true });
  writeFileSync(join(root, ".dvc/config"), "[core]\n    autostage = true\n");
  return root;
}

function runHook(
  root: string,
  hook: string,
  stdin: string,
  env: Record<string, string> = {},
  remoteName = "origin",
  remoteUrl: string | null = "https://example.invalid/repo.git",
) {
  const hookPath = join(root, ".husky", hook);
  mkdirSync(join(root, ".husky"), { recursive: true });
  writeFileSync(hookPath, readFileSync(join(REPO_ROOT, ".husky", hook)));
  // Git invokes pre-push with the destination remote name and URL as $1/$2.
  // Passing remoteUrl=null invokes the hook with $1 only (no $2).
  const args =
    remoteUrl === null
      ? [hookPath, remoteName]
      : [hookPath, remoteName, remoteUrl];
  // Husky 9 invokes hooks via `sh -e`; mirror that here.
  return spawnSync("sh", ["-e", ...args], {
    cwd: root,
    input: stdin,
    encoding: "utf-8",
    env: { ...process.env, ...env },
  });
}

function pushLine(
  localRef: string,
  localSha: string,
  remoteSha: string,
): string {
  return `${localRef} ${localSha} ${localRef} ${remoteSha}\n`;
}

/** PATH shim: delegate all git calls except `ls-remote`, which prints the
 * given lines, and `fetch`, which is a no-op success — emulating a
 * destination that cannot be reached over the (example.invalid) network
 * in tests. Returns the stub bin dir. */
function stubLsRemote(root: string, lines: string[]): string {
  const realGit = spawnSync("which", ["git"], {
    encoding: "utf-8",
  }).stdout.trim();
  const stubDir = join(root, "stub-bin");
  mkdirSync(stubDir, { recursive: true });
  const shim = join(stubDir, "git");
  const printed = lines.map((l) => `printf '%s\\n' '${l}'`).join("\n");
  writeFileSync(
    shim,
    `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\n${printed}\nexit 0\nfi\nif [ "$1" = "fetch" ]; then\nprintf '%s\\n' 'stub fetch (no-op)' >&2\nexit 0\nfi\nexec "${realGit}" "$@"\n`,
  );
  chmodSync(shim, 0o755);
  return stubDir;
}

function stubPathEnv(stubDir: string): Record<string, string> {
  return { PATH: `${stubDir}:${process.env["PATH"] ?? ""}` };
}

describe("pre-push hook", () => {
  it("skips DVC entirely for a code-only push with no Drive auth", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    git(root, "update-ref", "refs/remotes/origin/main", base);
    const head = commitFile(root, "code.ts", "v2", "code only");
    // No .venv-dvc: the scan must prove code-only and skip DVC entirely.
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toBe("");
  });

  it("skips DVC for a new code-only branch (range from remote-tracking history)", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    git(root, "update-ref", "refs/remotes/origin/main", base);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v2", "feature code");
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toBe("");
  });

  it("runs pinned dvc push -j 4 for a pointer-changing current-branch push", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(
      root,
      "static/assets/audio.dvc",
      "outs: []",
      "pointer",
    );
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("blocks the push when the pinned dvc push fails", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(
      root,
      "static/assets/audio.dvc",
      "outs: []",
      "pointer",
    );
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
      { FAKE_DVC_EXIT: "1" },
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("dvc push -j 4");
    expect(r.stderr).toContain("blocked");
  });

  it("detects intermediate pointer changes that are later reverted", () => {
    const root = makeRepo();
    const base = commitFile(root, "x.dvc", "v1", "base pointer");
    installFakeDvc(root);
    commitFile(root, "x.dvc", "v2", "intermediate pointer change");
    const head = commitFile(root, "x.dvc", "v1", "revert pointer");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fails closed on a pointer-changing push of a non-current ref", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "other");
    const head = commitFile(root, "x.dvc", "v1", "other pointer");
    git(root, "checkout", "-q", "main");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/other", head, base),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("explicitly");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed when no outgoing range can be established", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    git(root, "checkout", "-q", "--orphan", "orphan");
    const head = commitFile(root, "code.ts", "v2", "orphan head");
    // No refs/remotes/* exist, so no merge-base is available.
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/orphan", head, ZERO),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("cannot establish an outgoing range");
  });

  it("skips deleted refs", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", ZERO, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toBe("");
  });

  it("detects merge-resolution pointer changes (and a later merge reverting them)", () => {
    const root = makeRepo();
    commitFile(root, "x.dvc", "v1", "base pointer");
    const base = commitFile(root, "code.ts", "v1", "published base");
    installFakeDvc(root);

    // Two code-only branches off the published base. Neither changes the
    // pointer; the merges themselves introduce v3, then restore v1, so the
    // net diff is empty and only merge first-parent diffs can detect it.
    git(root, "checkout", "-qb", "feature1");
    commitFile(root, "feature1.ts", "1", "feature1 code");
    git(root, "checkout", "-q", "main");
    // --no-ff: without it the FF-able merge never becomes a merge commit
    // and the following commit is single-parent (not what this tests).
    git(root, "merge", "--no-ff", "--no-commit", "-q", "feature1");
    commitFile(root, "x.dvc", "v3-merged", "merge resolution edits pointer");
    const afterFirstMerge = git(root, "rev-parse", "HEAD");

    git(root, "checkout", "-qb", "feature2", base);
    commitFile(root, "feature2.ts", "2", "feature2 code");
    git(root, "checkout", "-q", "main");
    git(root, "merge", "--no-ff", "--no-commit", "-q", "feature2");
    const head = commitFile(
      root,
      "x.dvc",
      "v1",
      "merge revert restores pointer",
    );
    expect(afterFirstMerge).not.toBe(head);
    // Both pointer edits must sit in real two-parent merge commits
    // (commit + two parents), not single-parent commits that merely
    // landed on top of a fast-forwardable --no-commit merge.
    expect(
      git(root, "rev-list", "--parents", "-n", "1", afterFirstMerge).split(
        /\s+/,
      ),
    ).toHaveLength(3);
    expect(
      git(root, "rev-list", "--parents", "-n", "1", head).split(/\s+/),
    ).toHaveLength(3);

    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("uses only the destination remote's history for a new ref", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // Another remote already knows the tip; the destination (origin) does
    // not. The unpublished pointer commit must still be detected.
    git(root, "update-ref", "refs/remotes/other/main", head);
    git(root, "update-ref", "refs/remotes/origin/main", base);
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fails closed for a new ref when the destination remote has no known history", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v2", "feature code");
    // Only a foreign remote knows this history; origin has none.
    git(root, "update-ref", "refs/remotes/other/main", head);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("cannot establish an outgoing range");
    expect(r.stderr).toContain("origin");
  });

  it("refuses the workspace push when working-tree pointers differ from HEAD", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // An uncommitted `dvc add` after the last commit would make the
    // workspace snapshot differ from the committed one being pushed.
    writeFileSync(join(root, "x.dvc"), "uncommitted-pointer");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("differ from HEAD");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed when the push destination is fetched by no remote (pushurl-only origin)", () => {
    const FETCH_URL = "https://example.invalid/fetch-a.git";
    const PUSH_URL = "https://example.invalid/push-b.git";
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // origin fetches from A (its tracking ref already knows the tip) but
    // pushes to B, and NO remote fetches B. A's history describes a
    // different repository and must never stand in for B's: fail closed
    // instead of silently treating the push as code-only.
    git(root, "config", "remote.origin.url", FETCH_URL);
    git(root, "config", "remote.origin.pushurl", PUSH_URL);
    git(root, "update-ref", "refs/remotes/origin/main", head);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      {},
      "origin",
      PUSH_URL,
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      "no configured remote fetches the push destination",
    );
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("uses merge-base from a remote that genuinely fetches the pushed URL", () => {
    const FETCH_A = "https://example.invalid/fetch-a.git";
    const PUSH_B = "https://example.invalid/push-b.git";
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // Decoy "aaa" sorts before the genuine destination remote "zzz" and
    // its tracking ref already knows the tip, but "aaa" only PUSHES to B
    // (fetching A). "zzz" fetches B and its history stops at base, so the
    // range must come from zzz and the pointer commit must be detected.
    // (Name order cannot rescue a hook that trusts the wrong remote.)
    git(root, "remote", "add", "aaa", FETCH_A);
    git(root, "config", "remote.aaa.pushurl", PUSH_B);
    git(root, "remote", "add", "zzz", PUSH_B);
    git(root, "update-ref", "refs/remotes/aaa/main", head);
    git(root, "update-ref", "refs/remotes/zzz/main", base);
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
      "aaa",
      PUSH_B,
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fails closed with $1 only when the named remote fetches elsewhere than it pushes", () => {
    const FETCH_URL = "https://example.invalid/fetch-a.git";
    const PUSH_URL = "https://example.invalid/push-b.git";
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // origin fetches A (its tracking ref already knows the tip, hiding the
    // unpublished pointer commit) but pushes to B, and no remote fetches B.
    // Invoked with $1 only, A's history must not be trusted for B.
    git(root, "config", "remote.origin.url", FETCH_URL);
    git(root, "config", "remote.origin.pushurl", PUSH_URL);
    git(root, "update-ref", "refs/remotes/origin/main", head);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      {},
      "origin",
      null,
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      "no configured remote fetches the push destination",
    );
    expect(r.stderr).toContain(PUSH_URL);
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("resolves history normally with $1 only when fetch and push URLs match", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // origin has no pushurl, so its fetch URL is its effective push URL;
    // its tracking history (stopping at base) resolves the range and the
    // pointer commit is detected.
    git(root, "update-ref", "refs/remotes/origin/main", base);
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
      "origin",
      null,
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fails closed with $1 only when remote get-url lookups fail", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // origin's tracking ref already knows the tip, hiding the unpublished
    // pointer commit. If both get-url lookups fail, their outputs must not
    // match (two empty/failed values are not an identity): the hook must
    // fail closed instead of trusting origin and passing as code-only.
    // The shim prints a URL yet exits nonzero, so only exit-status-aware
    // lookups reject it.
    git(root, "update-ref", "refs/remotes/origin/main", head);
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    const shim = join(stubDir, "git");
    writeFileSync(
      shim,
      `#!/bin/sh\nif [ "$1" = "remote" ] && [ "$2" = "get-url" ]; then echo "https://example.invalid/repo.git"; echo "fatal: stubbed get-url failure" >&2; exit 128; fi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(shim, 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      {
        PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
      },
      "origin",
      null,
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      "no configured remote fetches the push destination",
    );
    expect(r.stderr).toContain(
      "Push through a remote that fetches the destination",
    );
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("detects a pointer introduced by a root commit (unrelated-history force push)", () => {
    const root = makeRepo();
    // Published base already contains the same pointer content, so the net
    // tree diff is empty; the root commit is the only outgoing commit and
    // the only place the pointer introduction is visible.
    commitFile(root, "x.dvc", "v1", "base pointer");
    const base = commitFile(root, "code.ts", "v1", "published base");
    installFakeDvc(root);
    git(root, "checkout", "-q", "--orphan", "orphan");
    git(root, "rm", "-q", "-rf", ".");
    const head = commitFile(root, "x.dvc", "v1", "root adds pointer");
    commitFile(root, "code.ts", "orphan", "root code");
    git(root, "branch", "-M", "main");
    const tip = git(root, "rev-parse", "HEAD");
    expect(tip).not.toBe(head);
    const r = runHook(root, "pre-push", pushLine("refs/heads/main", tip, base));
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fails closed when git status cannot verify pointers against HEAD", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // Shim git on PATH: delegate everything except `status`, which fails.
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    const shim = join(stubDir, "git");
    writeFileSync(
      shim,
      `#!/bin/sh\nif [ "$1" = "status" ]; then echo "fatal: stubbed status failure" >&2; exit 128; fi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(shim, 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
      {
        PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
      },
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("git status failed");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("is inert before DVC initialization (no .dvc/config)", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // Pre-Task-1: without `.dvc/config` the hook must exit 0 without
    // scanning or calling DVC, even for a pointer-changing push.
    rmSync(join(root, ".dvc/config"));
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toBe("");
  });

  it("allows a new ref to an already-published commit (branch sorting after origin/HEAD)", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    git(root, "checkout", "-q", "main");
    // Destination already has the tip via origin/feature; origin/HEAD
    // (sorting first) still points at base. Excluding commits reachable
    // from ALL destination tracking refs leaves nothing outgoing, so
    // tagging/copying the published commit is not re-scanned/rejected.
    git(root, "update-ref", "refs/remotes/origin/HEAD", base);
    git(root, "update-ref", "refs/remotes/origin/feature", head);
    git(root, "update-ref", "refs/remotes/origin/main", base);
    // The destination still advertises the tip (`ls-remote` confirms it);
    // only then may that tracking tip exclude the commit from the scan.
    const stubDir = stubLsRemote(root, [`${head}\trefs/heads/feature`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/published-copy", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("accepts HEAD:<ref> as the current branch when its SHA is HEAD", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // `git push origin HEAD:foo` reports local_ref as plain HEAD.
    const r = runHook(root, "pre-push", pushLine("HEAD", head, base));
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("publishes explicitly to gdrive_storage, not a local core.remote override", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4 --remote gdrive_storage");
  });

  it("fails closed asking for a fetch when a stale tracking ref cannot be confirmed", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // The cached origin/main still points at the tip, but the destination
    // no longer advertises it (its ref was deleted server-side), so the
    // tip must not be excluded from the outgoing scan. The stubbed fetch
    // is a no-op, so no tip can be confirmed: fail closed with fetch
    // guidance instead of hiding the pointer commit or demanding a
    // spurious upload.
    git(root, "update-ref", "refs/remotes/origin/main", head);
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("git fetch origin");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fetches stale destination history for a new code-only branch instead of re-scanning published pointers", () => {
    const root = makeRepo();
    // Published pointer commit, then the last locally tracked main tip.
    commitFile(root, "x.dvc", "v1", "pointer base");
    const tracked = commitFile(root, "code.ts", "v1", "published base");
    git(root, "update-ref", "refs/remotes/origin/main", tracked);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v2", "feature code only");
    // The remote main has since advanced past `tracked` (teammate merge);
    // local origin/main is behind and no tracking tip is confirmable.
    git(root, "checkout", "-q", "main");
    const remoteTip = commitFile(root, "code.ts", "v3", "remote advanced");
    git(root, "checkout", "-q", "feature");
    installFakeDvc(root);
    // Shim: ls-remote advertises only the advanced tip; fetch updates
    // origin/main to it, as a real fetch would.
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "git"),
      `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\nprintf '%s\\t%s\\n' '${remoteTip}' 'refs/heads/main'\nexit 0\nfi\nif [ "$1" = "fetch" ]; then\nexec "${realGit}" update-ref refs/remotes/origin/main ${remoteTip}\nfi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(stubDir, "git"), 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed with fetch guidance when stale tracking refs stay unconfirmable", () => {
    const root = makeRepo();
    commitFile(root, "x.dvc", "v1", "pointer base");
    const tracked = commitFile(root, "code.ts", "v1", "published base");
    git(root, "update-ref", "refs/remotes/origin/main", tracked);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v2", "feature code only");
    git(root, "checkout", "-q", "main");
    const remoteTip = commitFile(root, "code.ts", "v3", "remote advanced");
    git(root, "checkout", "-q", "feature");
    installFakeDvc(root);
    // The stubbed fetch is a no-op: tracking stays at `tracked`, which
    // the destination no longer advertises. A full-history scan would
    // re-detect the already-published pointer commit and demand `dvc
    // push` for this code-only branch; instead fail asking for a fetch.
    const stubDir = stubLsRemote(root, [`${remoteTip}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no destination ref can be confirmed");
    expect(r.stderr).toContain("Run `git fetch origin`");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("detects a pointer renamed out of .dvc (rename detection disabled)", () => {
    const root = makeRepo();
    const base = commitFile(root, "x.dvc", "v1", "base pointer");
    installFakeDvc(root);
    git(root, "mv", "x.dvc", "x.txt");
    git(root, "commit", "-qm", "rename pointer out");
    const head = git(root, "rev-parse", "HEAD");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("detects a non-ASCII .dvc pointer name (pathspec, not quoted output)", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "é.dvc", "v1", "non-ascii pointer");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("recognizes the current branch when a tag shares its name", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "release");
    git(root, "tag", "release", base);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // `git symbolic-ref --short HEAD` would return `heads/release` here;
    // the full-ref comparison must still match refs/heads/release.
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/release", head, base),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("refuses the workspace push when a pointer has assume-unchanged set", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // assume-unchanged hides the workspace edit from `git status`, but
    // `dvc push` reads the workspace file: the contents must be compared.
    git(root, "update-index", "--assume-unchanged", "x.dvc");
    writeFileSync(join(root, "x.dvc"), "uncommitted-pointer");
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("assume-unchanged");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("uploads the pushed snapshot even when the workspace is mutated via an alternate-index checkout mid-upload", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    git(root, "checkout", "-qb", "other", base);
    commitFile(root, "x.dvc", "vB-other", "other pointer");
    git(root, "checkout", "-q", "main");
    const head = commitFile(root, "x.dvc", "v1-main", "pointer");
    installFakeDvc(root);
    // Fake dvc performs an A->B->A checkout of the MAIN workspace during
    // the upload using an alternate index file (which bypasses any
    // index.lock the hook could hold, and whose round-trip a HEAD poll
    // could miss). The upload must read the pushed commit's pointers
    // from the snapshot worktree regardless, so the push still passes.
    const bin = join(root, ".venv-dvc/bin/dvc");
    writeFileSync(
      bin,
      `#!/bin/sh\necho "$@" >> "${root}/.dvc-calls"\nif [ "$1" = "cache" ] && [ "$2" = "dir" ]; then\nprintf '%s\\n' "${root}/.dvc/cache"\nexit 0\nfi\nif [ "$1" = "config" ]; then\nexit 0\nfi\nGIT_INDEX_FILE="${root}/alt-index" git -C "${root}" checkout -q other\necho "checkout-other:$?" >> "${root}/.dvc-calls"\nGIT_INDEX_FILE="${root}/alt-index" git -C "${root}" checkout -q main\nexit 0\n`,
    );
    chmodSync(bin, 0o755);
    spawnSync("cp", [join(root, ".git/index"), join(root, "alt-index")]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(0);
    // The mid-upload mutation really happened (checkout succeeded)...
    expect(dvcCalls(root)).toContain("checkout-other:0");
    expect(dvcCalls(root)).toContain("push -j 4 --remote gdrive_storage");
    // ...and the workspace ends restored at the pushed commit.
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(readFileSync(join(root, "x.dvc"), "utf-8")).toBe("v1-main");
    // The snapshot worktree is removed when the hook exits.
    expect(git(root, "worktree", "list").split("\n")).toHaveLength(1);
  });

  it("kills the background dvc push and removes the snapshot on SIGINT", async () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    const head = commitFile(root, "x.dvc", "v1", "pointer");
    // Fake dvc records its pid and lingers; the hook must terminate it.
    const bin = join(root, ".venv-dvc/bin/dvc");
    writeFileSync(
      bin,
      `#!/bin/sh\necho "$@" >> "${root}/.dvc-calls"\nif [ "$1" = "cache" ] && [ "$2" = "dir" ]; then\nprintf '%s\\n' "${root}/.dvc/cache"\nexit 0\nfi\nif [ "$1" = "config" ]; then\nexit 0\nfi\necho $$ > "${root}/dvc.pid"\nsleep 30\n`,
    );
    chmodSync(bin, 0o755);
    const hookPath = join(root, ".husky", "pre-push");
    mkdirSync(join(root, ".husky"), { recursive: true });
    writeFileSync(hookPath, readFileSync(join(REPO_ROOT, ".husky/pre-push")));
    const child = spawn(
      "sh",
      ["-e", hookPath, "origin", "https://example.invalid/repo.git"],
      {
        cwd: root,
        env: { ...process.env },
      },
    );
    child.stdin.write(pushLine("refs/heads/main", head, base));
    child.stdin.end();
    const pidFile = join(root, "dvc.pid");
    for (let i = 0; i < 100 && !existsSync(pidFile); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(existsSync(pidFile)).toBe(true);
    const dvcPid = Number(readFileSync(pidFile, "utf-8").trim());
    child.kill("SIGINT");
    const exit = await new Promise<{
      code: number | null;
      signal: string | null;
    }>((resolve) =>
      child.once("exit", (code, signal) => resolve({ code, signal })),
    );
    expect(exit.code).toBe(130);
    // The background upload is terminated (not orphaned)...
    let alive = true;
    for (let i = 0; i < 40 && alive; i++) {
      try {
        process.kill(dvcPid, 0);
      } catch {
        alive = false;
      }
      if (alive) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(alive).toBe(false);
    // ...and the snapshot worktree registration is gone.
    expect(git(root, "worktree", "list").split("\n")).toHaveLength(1);
  });

  it("full-scans and uploads for a proven-empty destination (initial push to a new remote)", () => {
    const root = makeRepo();
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // No refs/remotes/* exist (fresh empty remote), but ls-remote
    // succeeds with empty output: that proves the destination empty, so
    // the hook must full-scan instead of rejecting the missing history.
    const stubDir = stubLsRemote(root, []);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("push -j 4");
  });

  it("fetches when only origin/main is stale beside unchanged remote branches", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    // The last locally tracked main tip; the remote main has since
    // advanced past it (published pointer commit below), so this sha is
    // no longer advertised for main.
    const staleMain = commitFile(root, "code.ts", "v2", "tracked main tip");
    commitFile(root, "x.dvc", "v1", "published pointer");
    const remoteTip = commitFile(root, "code.ts", "v3", "remote advanced");
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v4", "feature code only");
    installFakeDvc(root);
    // Local tracking: origin/main stale (unadvertised), origin/old-branch
    // unchanged at base (still advertised). Confirming only old-branch
    // must not skip the fetch fallback.
    git(root, "update-ref", "refs/remotes/origin/main", staleMain);
    git(root, "update-ref", "refs/remotes/origin/old-branch", base);
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "git"),
      `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\nprintf '%s\\t%s\\n' '${base}' 'refs/heads/old-branch'\nprintf '%s\\t%s\\n' '${remoteTip}' 'refs/heads/main'\nexit 0\nfi\nif [ "$1" = "fetch" ]; then\nexec "${realGit}" update-ref refs/remotes/origin/main ${remoteTip}\nfi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(stubDir, "git"), 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed when git fetch fails beside a confirmed branch instead of using partial confirmed refs", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    // Local tracking: origin/main stale (unadvertised), origin/old-branch
    // unchanged at base (still advertised, so pre-fetch confirmed_shas is
    // already non-empty). A published pointer commit sits between base and
    // the remote main tip; excluding only base would re-scan it.
    const staleMain = commitFile(root, "code.ts", "v2", "tracked main tip");
    commitFile(root, "x.dvc", "v1", "published pointer");
    const remoteTip = commitFile(root, "code.ts", "v3", "remote advanced");
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v4", "feature code only");
    installFakeDvc(root);
    git(root, "update-ref", "refs/remotes/origin/main", staleMain);
    git(root, "update-ref", "refs/remotes/origin/old-branch", base);
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "git"),
      `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\nprintf '%s\\t%s\\n' '${base}' 'refs/heads/old-branch'\nprintf '%s\\t%s\\n' '${remoteTip}' 'refs/heads/main'\nexit 0\nfi\nif [ "$1" = "fetch" ]; then\nexit 1\nfi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(stubDir, "git"), 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no destination ref can be confirmed");
    expect(r.stderr).toContain("git fetch origin");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed when the post-fetch ls-remote refresh fails instead of trusting unpruned tracking refs", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "unpublished pointer");
    installFakeDvc(root);
    // origin/main advertises base; origin/deleted still points at the
    // unpublished pointer tip locally (branch deleted server-side, and
    // fetch runs without --prune so the stale ref remains). Confirming
    // only main triggers a fetch; the post-fetch ls-remote refresh then
    // fails, so trusting all post-fetch tracking refs would exclude the
    // pointer tip and hide the unpublished pointer commit.
    git(root, "update-ref", "refs/remotes/origin/main", base);
    git(root, "update-ref", "refs/remotes/origin/deleted", head);
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "git"),
      `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\nn=$(cat "${join(stubDir, "count")}" 2>/dev/null || echo 0)\nn=$((n + 1))\nprintf %s "$n" > "${join(stubDir, "count")}"\nif [ "$n" = "1" ]; then\nprintf '%s\\t%s\\n' '${base}' 'refs/heads/main'\nexit 0\nfi\nexit 1\nfi\nif [ "$1" = "fetch" ]; then\nexit 0\nfi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(stubDir, "git"), 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no destination ref can be confirmed");
    expect(r.stderr).toContain("git fetch origin");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("re-checks ls-remote after fetch when the first advertisement failed", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    commitFile(root, "x.dvc", "v1", "published pointer");
    const remoteTip = commitFile(root, "code.ts", "v3", "remote advanced");
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "code.ts", "v4", "feature code only");
    installFakeDvc(root);
    git(root, "update-ref", "refs/remotes/origin/main", base);
    // First ls-remote fails; fetch updates origin/main; the refreshed
    // ls-remote then confirms the freshly fetched tip.
    const realGit = spawnSync("which", ["git"], {
      encoding: "utf-8",
    }).stdout.trim();
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      join(stubDir, "git"),
      `#!/bin/sh\nif [ "$1" = "ls-remote" ]; then\nn=$(cat "${join(stubDir, "count")}" 2>/dev/null || echo 0)\nn=$((n + 1))\nprintf %s "$n" > "${join(stubDir, "count")}"\nif [ "$n" = "1" ]; then exit 1; fi\nprintf '%s\\t%s\\n' '${remoteTip}' 'refs/heads/main'\nexit 0\nfi\nif [ "$1" = "fetch" ]; then\nexec "${realGit}" update-ref refs/remotes/origin/main ${remoteTip}\nfi\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(stubDir, "git"), 0o755);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("names a fetch per destination remote in the stale-ref guidance", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    installFakeDvc(root);
    git(root, "checkout", "-qb", "feature");
    const head = commitFile(root, "x.dvc", "v1", "pointer change");
    // Two remotes fetch the destination; both tracking tips are stale
    // and the stubbed fetch is a no-op. Guidance must not suggest
    // `git fetch origin upstream` (second name reads as a refspec).
    git(root, "remote", "add", "upstream", "https://example.invalid/repo.git");
    git(root, "update-ref", "refs/remotes/origin/main", head);
    git(root, "update-ref", "refs/remotes/upstream/main", head);
    const stubDir = stubLsRemote(root, [`${base}\trefs/heads/main`]);
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
      stubPathEnv(stubDir),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("no destination ref can be confirmed");
    expect(r.stderr).toContain("git fetch origin");
    expect(r.stderr).toContain("git fetch upstream");
    expect(dvcCalls(root)).not.toContain("push");
  });

  it("fails closed in a shallow clone instead of trusting truncated walks", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    commitFile(root, "x.dvc", "v1", "pointer");
    const shallow = join(root, "..", `lyra-shallow-${Date.now()}`);
    tempRoots.push(shallow.replace(/\/$/, ""));
    const clone = spawnSync(
      "git",
      [
        "clone",
        "-q",
        "--depth",
        "1",
        "--branch",
        "main",
        `file://${root}`,
        shallow,
      ],
      { encoding: "utf-8" },
    );
    expect(clone.status).toBe(0);
    mkdirSync(join(shallow, ".dvc"), { recursive: true });
    writeFileSync(
      join(shallow, ".dvc/config"),
      "[core]\n    autostage = true\n",
    );
    installFakeDvc(shallow);
    const head = git(shallow, "rev-parse", "HEAD");
    const r = runHook(
      shallow,
      "pre-push",
      pushLine("refs/heads/main", head, base),
    );
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("shallow");
    expect(r.stderr).toContain("unshallow");
    expect(dvcCalls(shallow)).not.toContain("push");
  });
});

describe("pre-commit hook", () => {
  function stubBunx(root: string): string {
    const stubDir = join(root, "stub-bin");
    mkdirSync(stubDir, { recursive: true });
    const bunx = join(stubDir, "bunx");
    writeFileSync(bunx, "#!/bin/sh\nexit 0\n");
    chmodSync(bunx, 0o755);
    return stubDir;
  }

  function initDvc(root: string): void {
    mkdirSync(join(root, ".dvc"), { recursive: true });
    writeFileSync(join(root, ".dvc/config"), "[cache]\n    dir = ../cache\n");
  }

  it("blocks the commit while dvc status fails (dirty/missing media until dvc add)", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    initDvc(root);
    installFakeDvc(root);
    const stubDir = stubBunx(root);
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
      FAKE_DVC_EXIT: "1",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("dvc status");
    expect(r.stderr).toContain("dvc add");
    expect(dvcCalls(root)).toContain("status -q");
  });

  it("passes when dvc status is clean", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    initDvc(root);
    installFakeDvc(root);
    const stubDir = stubBunx(root);
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("status -q");
  });

  it("blocks unstaged pointer differences against the index even when dvc status passes", () => {
    const root = makeRepo();
    commitFile(root, "x.dvc", "v1", "base pointer");
    initDvc(root);
    installFakeDvc(root);
    const stubDir = stubBunx(root);
    // The workspace pointer is removed without staging: `dvc status`
    // discovers stages from the workspace and would pass, but the index
    // still holds the pointer being committed.
    rmSync(join(root, "x.dvc"));
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("unstaged");
    expect(dvcCalls(root)).not.toContain("status");
  });

  it("passes when a staged dvc add pointer matches the workspace", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    initDvc(root);
    installFakeDvc(root);
    const stubDir = stubBunx(root);
    writeFileSync(join(root, "x.dvc"), "v1");
    git(root, "add", "x.dvc");
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(0);
    expect(dvcCalls(root)).toContain("status -q");
  });

  it("fails with install guidance when the pinned executable is missing", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    initDvc(root);
    const stubDir = stubBunx(root);
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(".venv-dvc");
    expect(r.stderr).toContain("pip install");
  });

  it("skips DVC entirely before initialization", () => {
    const root = makeRepo();
    commitFile(root, "code.ts", "v1", "base");
    rmSync(join(root, ".dvc/config"));
    const stubDir = stubBunx(root);
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(0);
  });
});
