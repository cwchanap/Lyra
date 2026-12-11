// =============================================================================
// packages/scripts/dvc-hydration.ts
//
// Read-only presence guard for a DVC-migrated working tree. For each of the
// seven expected directory pointers, validate the pointer YAML (single
// directory output, md5 ending in `.dir`, nfiles), resolve `cache.dir` from
// `.dvc/config.local` then `.dvc/config`, and check that every path in the
// pinned DVC directory manifest (<cache>/files/md5/xx/<rest>.dir, a JSON
// array of { md5, relpath } — verified against DVC 3.67.1 output) exists as
// a regular file under the output directory.
//
// This is a presence/shape guard only: extra files and edited contents are
// allowed (intentional additions/edits before `dvc add`); byte/version
// integrity belongs to `dvc status`. No DVC subprocess, remote access, or
// hashing. A tree with no `.dvc/config` and no expected pointers is a
// pre-DVC fixture tree and is skipped; once either exists, missing pointers
// fail. Standalone frontend dev/build is NOT guarded here — hydration plus
// `bun run scenes:compile` remains a prerequisite of the supported Tauri
// entry points, which compile the real tree through this guard.
// =============================================================================

import { existsSync, lstatSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

/** The seven migrated directories and their sibling `.dvc` pointer files. */
export const DVC_EXPECTED_POINTERS = [
  {
    pointer: "static/assets/backgrounds.dvc",
    out: "static/assets/backgrounds",
  },
  { pointer: "static/assets/portraits.dvc", out: "static/assets/portraits" },
  { pointer: "static/assets/evidence.dvc", out: "static/assets/evidence" },
  { pointer: "static/assets/audio.dvc", out: "static/assets/audio" },
  { pointer: "static/assets/standees.dvc", out: "static/assets/standees" },
  { pointer: "static/assets/voice.dvc", out: "static/assets/voice" },
  {
    pointer: "apps/game/src-tauri/resources/openings.dvc",
    out: "apps/game/src-tauri/resources/openings",
  },
] as const;

const GUIDANCE =
  "Run `dvc pull` (or `dvc checkout` from the local cache), then `dvc status`; " +
  "use `dvc add <dir>` only for reviewed intentional deletions/additions.";

export type DvcHydrationResult =
  | { ok: true; skipped: boolean }
  | { ok: false; problems: string[] };

export type DvcPointer = (typeof DVC_EXPECTED_POINTERS)[number]["pointer"];

export function checkDvcHydration(
  repoRoot: string,
  options?: { only?: readonly DvcPointer[] },
): DvcHydrationResult {
  if (options?.only) {
    const known = new Set<string>(DVC_EXPECTED_POINTERS.map((t) => t.pointer));
    const unknown = options.only.filter((p) => !known.has(p));
    if (unknown.length > 0 || options.only.length === 0) {
      return {
        ok: false,
        problems: [
          `Unknown DVC pointer(s) in options.only: ${unknown.length > 0 ? unknown.join(", ") : "(empty scope)"}. Valid pointers: ${[...known].join(", ")}.`,
          GUIDANCE,
        ],
      };
    }
  }
  const targets = options?.only
    ? DVC_EXPECTED_POINTERS.filter((t) => options.only!.includes(t.pointer))
    : [...DVC_EXPECTED_POINTERS];

  const dvcDir = join(repoRoot, ".dvc");
  // Migration detection uses ALL seven expected pointers, not just the
  // in-scope targets: a partial tree (config + audio pointer missing but
  // another pointer present) must fail the audio-scoped check, not skip.
  const initialized =
    existsSync(join(dvcDir, "config")) ||
    DVC_EXPECTED_POINTERS.some((t) => existsSync(join(repoRoot, t.pointer)));
  if (!initialized) return { ok: true, skipped: true };

  const problems: string[] = [];
  const cache = resolveCacheDir(repoRoot, dvcDir, problems);

  for (const target of targets) {
    const meta = readPointer(repoRoot, target, problems);
    if (!meta) continue;
    if (!cache) continue;
    checkManifest(repoRoot, target, meta, cache, problems);
  }

  if (problems.length > 0) {
    problems.push(GUIDANCE);
    return { ok: false, problems };
  }
  return { ok: true, skipped: false };
}

type PointerMeta = { md5: string; nfiles: number };

function readPointer(
  repoRoot: string,
  target: (typeof DVC_EXPECTED_POINTERS)[number],
  problems: string[],
): PointerMeta | null {
  const pointerPath = join(repoRoot, target.pointer);
  let text: string;
  try {
    text = readFileSync(pointerPath, "utf-8");
  } catch (e) {
    problems.push(
      `Missing DVC pointer ${target.pointer}: ${(e as Error).message}. Restore it with \`git checkout -- ${target.pointer}\` or re-run \`dvc add ${target.out}\`.`,
    );
    return null;
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (e) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: YAML parse failed: ${(e as Error).message}.`,
    );
    return null;
  }

  const outs = (parsed as { outs?: unknown } | null)?.outs;
  if (!Array.isArray(outs) || outs.length !== 1) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: expected exactly one outs entry for directory ${target.out}.`,
    );
    return null;
  }
  const rawOut: unknown = outs[0];
  if (rawOut === null || typeof rawOut !== "object" || Array.isArray(rawOut)) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: outs[0] must be an object for directory ${target.out}, got ${JSON.stringify(rawOut)}.`,
    );
    return null;
  }
  const out = rawOut as { path?: unknown; md5?: unknown; nfiles?: unknown };
  const expectedPath = target.out.split("/").at(-1);
  if (out.path !== expectedPath) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: outs[0].path must be "${expectedPath}", got ${JSON.stringify(out.path)}.`,
    );
    return null;
  }
  if (typeof out.md5 !== "string" || !/^[0-9a-f]{32}\.dir$/.test(out.md5)) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: outs[0].md5 must be a 32-char hex hash ending in ".dir", got ${JSON.stringify(out.md5)}.`,
    );
    return null;
  }
  if (
    typeof out.nfiles !== "number" ||
    !Number.isInteger(out.nfiles) ||
    out.nfiles < 0
  ) {
    problems.push(
      `Invalid DVC pointer ${target.pointer}: outs[0].nfiles must be a non-negative integer, got ${JSON.stringify(out.nfiles)}.`,
    );
    return null;
  }
  return { md5: out.md5, nfiles: out.nfiles };
}

/**
 * Resolve `cache.dir`: `.dvc/config.local` wins and must be absolute (the
 * declared shared-worktree override); `.dvc/config` may be relative, resolved
 * against the `.dvc/` directory as DVC does (the committed form is stored as
 * `dir = cache` — from `dvc config cache.dir .dvc/cache` at the repo root —
 * resolving to `<repo>/.dvc/cache`). Defaults to `.dvc/cache`.
 */
function resolveCacheDir(
  repoRoot: string,
  dvcDir: string,
  problems: string[],
): string | null {
  const localPath = join(dvcDir, "config.local");
  const localDir = readCacheDirConfig(localPath, problems);
  if (localDir !== undefined) {
    const expanded = expandHome(localDir);
    if (!isAbsolute(expanded)) {
      problems.push(
        `Invalid cache.dir in .dvc/config.local: local overrides must be absolute paths, got "${localDir}".`,
      );
      return null;
    }
    return expanded;
  }

  const projectPath = join(dvcDir, "config");
  const projectDir = readCacheDirConfig(projectPath, problems);
  if (projectDir !== undefined) {
    const expanded = expandHome(projectDir);
    if (expanded === "") {
      problems.push(
        `Invalid cache.dir in .dvc/config: value must not be empty.`,
      );
      return null;
    }
    return isAbsolute(expanded) ? expanded : resolve(dvcDir, expanded);
  }

  return join(repoRoot, ".dvc", "cache");
}

/** Returns the `[cache] dir` value, or undefined when absent/unreadable (recorded). */
function readCacheDirConfig(
  path: string,
  problems: string[],
): string | undefined {
  if (!existsSync(path)) return undefined;
  let text: string;
  try {
    text = readFileSync(path, "utf-8");
  } catch (e) {
    problems.push(`Cannot read ${path}: ${(e as Error).message}.`);
    return undefined;
  }
  let inCache = false;
  let value: string | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      inCache = section[1]!.trim().toLowerCase() === "cache";
      continue;
    }
    if (!inCache) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    if (line.slice(0, eq).trim().toLowerCase() === "dir") {
      value = decodeConfigValue(line.slice(eq + 1).trim());
    }
  }
  return value;
}

/** DVC reads config via ConfigObj, which may store values quoted (e.g. a
 * path containing a comma serializes as `dir = "/tmp/lyra,cache"`). ConfigObj
 * quoting is literal — there is no escape processing inside the quotes
 * (verified against ConfigObj 5.0.9: backslashes survive 1:1, so
 * `JSON.parse` would corrupt `\t`/`\n` in Windows-style paths) — so decode
 * by stripping the delimiters only. Values containing both quote kinds may
 * use triple-quote delimiters. Unquoted values pass through unchanged. */
function decodeConfigValue(raw: string): string {
  for (const q of ['"""', "'''", '"', "'"]) {
    if (raw.length >= q.length * 2 && raw.startsWith(q) && raw.endsWith(q)) {
      return raw.slice(q.length, -q.length);
    }
  }
  return raw;
}

function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/") || path.startsWith("~\\")) {
    return join(homedir(), path.slice(2));
  }
  return path;
}

function checkManifest(
  repoRoot: string,
  target: (typeof DVC_EXPECTED_POINTERS)[number],
  meta: PointerMeta,
  cacheDir: string,
  problems: string[],
): void {
  const manifestRel = join(
    "files",
    "md5",
    meta.md5.slice(0, 2),
    meta.md5.slice(2),
  );
  const manifestPath = join(cacheDir, manifestRel);
  let text: string;
  try {
    text = readFileSync(manifestPath, "utf-8");
  } catch (e) {
    problems.push(
      `Missing DVC directory manifest for ${target.out} at ${manifestPath}: ${(e as Error).message}. Run \`dvc checkout ${target.pointer}\` or \`dvc pull ${target.pointer}\` to hydrate.`,
    );
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    problems.push(
      `Invalid DVC directory manifest for ${target.out} at ${manifestPath}: JSON parse failed: ${(e as Error).message}.`,
    );
    return;
  }
  if (!Array.isArray(parsed)) {
    problems.push(
      `Invalid DVC directory manifest for ${target.out} at ${manifestPath}: expected a JSON array.`,
    );
    return;
  }

  const seen = new Set<string>();
  const relpaths: string[] = [];
  for (const [index, entry] of parsed.entries()) {
    const relpath = (entry as { relpath?: unknown } | null)?.relpath;
    if (typeof relpath !== "string" || !isSafeRelpath(relpath)) {
      problems.push(
        `Invalid DVC directory manifest for ${target.out} at ${manifestPath}: entry ${index} has an unsafe or missing relpath ${JSON.stringify(relpath)}.`,
      );
      continue;
    }
    if (seen.has(relpath)) {
      problems.push(
        `Invalid DVC directory manifest for ${target.out} at ${manifestPath}: duplicate relpath "${relpath}".`,
      );
      continue;
    }
    seen.add(relpath);
    relpaths.push(relpath);
  }

  if (parsed.length !== meta.nfiles) {
    problems.push(
      `Invalid DVC directory manifest for ${target.out} at ${manifestPath}: manifest has ${parsed.length} entries but pointer ${target.pointer} declares nfiles=${meta.nfiles}.`,
    );
  }

  // The output root itself (and each ancestor below the repo root) must be
  // a real directory: if `static/assets/audio` or `static/assets` is a
  // symlink, files beneath it would pass the per-segment walk while living
  // outside the expected tree.
  const symlinkPrefix = symlinkedOutputPrefix(repoRoot, target.out);
  if (symlinkPrefix !== null) {
    problems.push(
      `Output path ${symlinkPrefix} for ${target.out} is a symlink. Replace it with the real directory (via \`dvc checkout ${target.pointer}\`) so tracked files live under ${target.out}.`,
    );
    return;
  }

  const missing: string[] = [];
  const bad: string[] = [];
  for (const relpath of relpaths) {
    const status = trackedFileStatus(join(repoRoot, target.out), relpath);
    if (status === "missing") missing.push(relpath);
    else if (status !== "ok") bad.push(`${relpath} (${status})`);
  }
  if (missing.length > 0) {
    problems.push(
      `Missing tracked files under ${target.out} (${missing.length}): ${summarize(missing)}. Run \`dvc checkout ${target.pointer}\` or \`dvc pull ${target.pointer}\` to hydrate; \`dvc add ${target.out}\` only for reviewed intentional deletions.`,
    );
  }
  if (bad.length > 0) {
    problems.push(
      `Tracked paths under ${target.out} are not regular files (${bad.length}): ${summarize(bad)}. Replace symlinks/non-files with the tracked content via \`dvc checkout ${target.pointer}\`.`,
    );
  }
}

function summarize(paths: string[]): string {
  const shown = paths.slice(0, 5).join(", ");
  return paths.length > 5 ? `${shown}, and ${paths.length - 5} more` : shown;
}

function isSafeRelpath(path: string): boolean {
  if (path.length === 0) return false;
  if (isAbsolute(path)) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;
  if (path.includes("\\")) return false;
  return path
    .split("/")
    .every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

/**
 * Returns the repo-relative prefix (below repoRoot, down to and including
 * the output root) that is a symlink, or null when the chain is real
 * directories (or breaks off missing, which the per-file walk reports).
 * Ancestors above repoRoot are deliberately unchecked: legitimate repo
 * locations (e.g. macOS temp dirs) may sit under symlinked parents.
 */
function symlinkedOutputPrefix(
  repoRoot: string,
  outRel: string,
): string | null {
  let current = repoRoot;
  const walked: string[] = [];
  for (const segment of outRel.split("/")) {
    current = join(current, segment);
    walked.push(segment);
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) return walked.join("/");
  }
  return null;
}

/** Walk each segment so a symlinked intermediate directory cannot smuggle a path in. */
function trackedFileStatus(
  outRoot: string,
  relpath: string,
): "ok" | "missing" | "symlink" | "not a regular file" {
  const segments = relpath.split("/");
  let current = outRoot;
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment);
    let stat;
    try {
      stat = lstatSync(current);
    } catch {
      return "missing";
    }
    if (stat.isSymbolicLink()) return "symlink";
    const last = index === segments.length - 1;
    if (last ? !stat.isFile() : !stat.isDirectory()) {
      return "not a regular file";
    }
  }
  return "ok";
}
