import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDvcHydration, DVC_EXPECTED_POINTERS } from "./dvc-hydration";

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

const AUDIO = DVC_EXPECTED_POINTERS.find(
  (t) => t.pointer === "static/assets/audio.dvc",
)!;
const MD5_DIR = "aabbccddeeff00112233445566778899" + ".dir";

function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "lyra-dvc-hydration-"));
  tempRoots.push(root);
  return root;
}

function write(root: string, rel: string, text: string): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

/** Writes .dvc/config with `cache.dir = <value>` (DVC stores it relative to .dvc/). */
function initDvc(root: string, cacheDirConfig = "../cache"): string {
  write(
    root,
    ".dvc/config",
    `[core]\n    autostage = true\n[cache]\n    dir = ${cacheDirConfig}\n`,
  );
  return join(root, "cache");
}

/** Writes a valid audio pointer + manifest + `files` on disk; returns the cache dir. */
function hydrateAudio(
  root: string,
  files: string[],
  cacheDir = join(root, "cache"),
): string {
  const manifest = files.map((relpath) => ({
    md5: "0".repeat(32),
    relpath,
  }));
  write(
    root,
    AUDIO.pointer,
    `outs:\n- md5: ${MD5_DIR}\n  size: 3\n  nfiles: ${files.length}\n  hash: md5\n  path: audio\n`,
  );
  const manifestPath = join(
    cacheDir,
    "files/md5",
    MD5_DIR.slice(0, 2),
    MD5_DIR.slice(2),
  );
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  for (const rel of files) write(root, join(AUDIO.out, rel), "bytes");
  return cacheDir;
}

function problemsOf(result: ReturnType<typeof checkDvcHydration>): string[] {
  if (result.ok) throw new Error("expected failure");
  return result.problems;
}

describe("checkDvcHydration", () => {
  it("skips a pre-DVC fixture tree (no .dvc/config, no pointers)", () => {
    const root = createRoot();
    expect(checkDvcHydration(root)).toEqual({ ok: true, skipped: true });
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: true,
    });
  });

  it("passes a fully hydrated audio scope", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg", "bgs/rain.ogg"]);
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("fails a fully unhydrated initialized tree with checkout/pull guidance", () => {
    const root = createRoot();
    initDvc(root);
    const problems = problemsOf(checkDvcHydration(root));
    const joined = problems.join("\n");
    expect(joined).toContain("Missing DVC pointer static/assets/audio.dvc");
    expect(joined).toContain(
      "Missing DVC pointer static/assets/backgrounds.dvc",
    );
    expect(joined).toContain("dvc pull");
    expect(joined).toContain("dvc checkout");
    // All seven pointers are required in an initialized tree.
    for (const t of DVC_EXPECTED_POINTERS) {
      expect(joined).toContain(`Missing DVC pointer ${t.pointer}`);
    }
  });

  it("fails when one tracked file is partially missing", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg", "bgm/b.ogg"]);
    rmSync(join(root, AUDIO.out, "bgm/b.ogg"));
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain("Missing tracked files");
    expect(problems.join("\n")).toContain("bgm/b.ogg");
    expect(problems.join("\n")).not.toContain("bgm/a.ogg (");
  });

  it("fails on equal-count missing+extra (no file-count fallback)", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg", "bgm/b.ogg"]);
    rmSync(join(root, AUDIO.out, "bgm/b.ogg"));
    write(root, join(AUDIO.out, "bgm/extra.ogg"), "new");
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain("bgm/b.ogg");
  });

  it("allows intentional additions and edits before dvc add", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    write(root, join(AUDIO.out, "bgm/a.ogg"), "edited bytes");
    write(root, join(AUDIO.out, "bgm/new.ogg"), "authored");
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("fails on a missing cache manifest", () => {
    const root = createRoot();
    const cacheDir = initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    rmSync(join(cacheDir, "files/md5/aa"), { recursive: true, force: true });
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain(
      "Missing DVC directory manifest for static/assets/audio",
    );
    expect(problems.join("\n")).toContain("dvc checkout");
  });

  it("fails on invalid manifest JSON and non-array manifests", () => {
    const root = createRoot();
    const cacheDir = initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    const manifestPath = join(
      cacheDir,
      "files/md5",
      MD5_DIR.slice(0, 2),
      MD5_DIR.slice(2),
    );
    writeFileSync(manifestPath, "not json");
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("Invalid DVC directory manifest");

    writeFileSync(manifestPath, JSON.stringify({ relpath: "bgm/a.ogg" }));
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("expected a JSON array");
  });

  it("fails on count mismatch, duplicates, and unsafe relpaths", () => {
    const root = createRoot();
    const cacheDir = initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg", "../escape.ogg", "bgm/a.ogg"]);
    const joined = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    ).join("\n");
    expect(joined).toContain("unsafe or missing relpath");
    expect(joined).toContain('duplicate relpath "bgm/a.ogg"');
    // nfiles in the pointer says 3, manifest (after hydration wrote 3) — shrink it.
    const manifestPath = join(
      cacheDir,
      "files/md5",
      MD5_DIR.slice(0, 2),
      MD5_DIR.slice(2),
    );
    writeFileSync(
      manifestPath,
      JSON.stringify([{ md5: "0".repeat(32), relpath: "bgm/a.ogg" }]),
    );
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("declares nfiles=3");
  });

  it("fails on invalid pointers (bad md5, wrong path, wrong outs count)", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);

    write(
      root,
      AUDIO.pointer,
      "outs:\n- md5: abc123\n  nfiles: 1\n  path: audio\n",
    );
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain('must be a 32-char hex hash ending in ".dir"');

    write(
      root,
      AUDIO.pointer,
      `outs:\n- md5: ${MD5_DIR}\n  nfiles: 1\n  path: elsewhere\n`,
    );
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain('outs[0].path must be "audio"');

    write(root, AUDIO.pointer, "outs: []\n");
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("expected exactly one outs entry");
  });

  it("fails when a tracked path is a symlink", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    const tracked = join(root, AUDIO.out, "bgm/a.ogg");
    rmSync(tracked);
    write(root, "elsewhere.ogg", "bytes");
    symlinkSync(join(root, "elsewhere.ogg"), tracked);
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain("not regular files");
    expect(problems.join("\n")).toContain("bgm/a.ogg (symlink)");
  });

  it("resolves an absolute config.local cache.dir over the project cache", () => {
    const root = createRoot();
    initDvc(root);
    const shared = join(root, "shared-cache");
    hydrateAudio(root, ["bgm/a.ogg"], shared);
    write(root, ".dvc/config.local", `[cache]\n    dir = ${shared}\n`);
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
    // Removing the local override points back at the empty project cache.
    rmSync(join(root, ".dvc/config.local"));
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("Missing DVC directory manifest");
  });

  it("decodes a quoted absolute config.local cache.dir (ConfigObj quoting)", () => {
    const root = createRoot();
    initDvc(root);
    // A comma forces ConfigObj to serialize the value quoted, as DVC would
    // write it via `dvc config cache.dir "/path/with,comma"`.
    const shared = join(root, "shared,cache");
    hydrateAudio(root, ["bgm/a.ogg"], shared);
    write(root, ".dvc/config.local", `[cache]\n    dir = "${shared}"\n`);
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("preserves literal backslashes in a quoted config.local cache.dir (ConfigObj quoting)", () => {
    const root = createRoot();
    initDvc(root);
    // ConfigObj serializes a backslash path quoted but preserves the
    // backslash literally (`\t` stays two characters); JSON-style
    // unescaping would look in a tab-named directory instead.
    const shared = join(root, "back\\test,cache");
    hydrateAudio(root, ["bgm/a.ogg"], shared);
    write(root, ".dvc/config.local", `[cache]\n    dir = "${shared}"\n`);
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("fails loudly on unknown or empty options.only scopes instead of passing", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    // A typo'd scope (".../audio" for ".../audio.dvc") must not silently
    // validate zero targets and pass on an unhydrated tree.
    const unknown = problemsOf(
      checkDvcHydration(root, {
        only: ["static/assets/audio"] as unknown as readonly [
          typeof AUDIO.pointer,
        ],
      }),
    ).join("\n");
    expect(unknown).toContain(
      "Unknown DVC pointer(s) in options.only: static/assets/audio",
    );
    expect(
      problemsOf(checkDvcHydration(root, { only: [] })).join("\n"),
    ).toContain("Unknown DVC pointer(s) in options.only: (empty scope)");
    // Loud even on a pre-DVC fixture tree (no silent skip).
    expect(
      checkDvcHydration(createRoot(), {
        only: ["bogus"] as unknown as readonly [typeof AUDIO.pointer],
      }).ok,
    ).toBe(false);
  });

  it("rejects a relative config.local cache.dir", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    write(root, ".dvc/config.local", "[cache]\n    dir = relative/cache\n");
    expect(
      problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join("\n"),
    ).toContain("local overrides must be absolute");
  });

  it("does not skip an audio-scoped check on a partial tree (other pointer present, no config/audio pointer)", () => {
    const root = createRoot();
    // Another expected pointer exists but `.dvc/config` and the audio
    // pointer are missing: scope narrows validation, not detection. The
    // audio-scoped check must fail (missing audio pointer), not skip.
    write(
      root,
      "static/assets/backgrounds.dvc",
      `outs:\n- md5: ${MD5_DIR}\n  nfiles: 0\n  path: backgrounds\n`,
    );
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain(
      "Missing DVC pointer static/assets/audio.dvc",
    );
    expect(problems.join("\n")).not.toContain(
      "Missing DVC pointer static/assets/backgrounds.dvc",
    );
  });

  it("resolves the committed stored cache form (dir = cache → .dvc/cache)", () => {
    const root = createRoot();
    // `dvc config cache.dir .dvc/cache` from the repo root stores
    // `dir = cache` in .dvc/config (relative to .dvc/), i.e. <repo>/.dvc/cache.
    initDvc(root, "cache");
    hydrateAudio(root, ["bgm/a.ogg"], join(root, ".dvc/cache"));
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("defaults to .dvc/cache when no cache.dir is configured", () => {
    const root = createRoot();
    write(root, ".dvc/config", "[core]\n    autostage = true\n");
    hydrateAudio(root, ["bgm/a.ogg"], join(root, ".dvc/cache"));
    expect(checkDvcHydration(root, { only: [AUDIO.pointer] })).toEqual({
      ok: true,
      skipped: false,
    });
  });

  it("fails instead of crashing on null and scalar outs entries", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);

    for (const entry of ["null", "42", "scalar", "[nested]"]) {
      write(root, AUDIO.pointer, `outs:\n- ${entry}\n`);
      expect(
        problemsOf(checkDvcHydration(root, { only: [AUDIO.pointer] })).join(
          "\n",
        ),
      ).toContain("outs[0] must be an object");
    }
  });

  it("fails when the output root itself is a symlink", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    const realAudio = join(root, "elsewhere-audio");
    cpSync(join(root, AUDIO.out), realAudio, { recursive: true });
    rmSync(join(root, AUDIO.out), { recursive: true, force: true });
    symlinkSync(realAudio, join(root, AUDIO.out), "dir");
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain(
      "Output path static/assets/audio for static/assets/audio is a symlink",
    );
  });

  it("fails when an ancestor of the output root is a symlink", () => {
    const root = createRoot();
    initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"]);
    const realStatic = join(root, "elsewhere-static");
    cpSync(join(root, "static"), realStatic, { recursive: true });
    rmSync(join(root, "static"), { recursive: true, force: true });
    symlinkSync(realStatic, join(root, "static"), "dir");
    const problems = problemsOf(
      checkDvcHydration(root, { only: [AUDIO.pointer] }),
    );
    expect(problems.join("\n")).toContain(
      "Output path static for static/assets/audio is a symlink",
    );
  });

  it("stores the fixture manifest under files/md5/<xx>/<rest>.dir", () => {
    const root = createRoot();
    const cacheDir = initDvc(root);
    hydrateAudio(root, ["bgm/a.ogg"], cacheDir);
    const manifest = JSON.parse(
      readFileSync(
        join(cacheDir, "files/md5", MD5_DIR.slice(0, 2), MD5_DIR.slice(2)),
        "utf-8",
      ),
    );
    expect(manifest).toEqual([{ md5: "0".repeat(32), relpath: "bgm/a.ogg" }]);
  });
});
