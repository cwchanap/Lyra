import { spawnSync } from "node:child_process";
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

/** Fake pinned dvc: logs argv to .dvc-calls, exits with $FAKE_DVC_EXIT. */
function installFakeDvc(root: string): void {
  const bin = join(root, ".venv-dvc/bin/dvc");
  mkdirSync(join(bin, ".."), { recursive: true });
  writeFileSync(
    bin,
    '#!/bin/sh\necho "$@" >> .dvc-calls\nexit "${FAKE_DVC_EXIT:-0}"\n',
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
  return root;
}

function runHook(
  root: string,
  hook: string,
  stdin: string,
  env: Record<string, string> = {},
) {
  const hookPath = join(root, ".husky", hook);
  mkdirSync(join(root, ".husky"), { recursive: true });
  writeFileSync(hookPath, readFileSync(join(REPO_ROOT, ".husky", hook)));
  return spawnSync("sh", [hookPath], {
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

describe("pre-push hook", () => {
  it("skips DVC entirely for a code-only push with no Drive auth", () => {
    const root = makeRepo();
    const base = commitFile(root, "code.ts", "v1", "base");
    git(root, "update-ref", "refs/remotes/origin/main", base);
    const head = commitFile(root, "code.ts", "v2", "code only");
    // No .dvc, no .venv-dvc: must succeed without touching DVC.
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
    const r = runHook(
      root,
      "pre-push",
      pushLine("refs/heads/feature", head, ZERO),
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
    const stubDir = stubBunx(root);
    const r = runHook(root, "pre-commit", "", {
      PATH: `${stubDir}:${process.env["PATH"] ?? ""}`,
    });
    expect(r.status).toBe(0);
  });
});
