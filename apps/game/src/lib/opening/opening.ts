// =============================================================================
// apps/game/src/lib/opening/opening.ts
//
// HPA-274: single source of truth for which chapters have a title-screen
// opening and how their MP4 is resolved. The opening videos ship as tracked
// Tauri resources at `resources/openings/<chapter>.mp4` (outside static/ and
// the scene compiler). The asset protocol serves those bytes to `fetch()`,
// but the tested Linux release build on WebKitGTK 2.52.6 did not load the
// opening's `asset://` URL in a <video> element (readyState 0, networkState
// 3, no media error) even though fetch() of that same URL returned 200 with
// the exact bundled file, so the resolver reads the file into a Blob object
// URL. Successful URLs are cached for the app session: manual replay must be
// able to call video.play() synchronously in its click, and rereading a real
// 1080p MP4 on every title mount costs memory and time.
// `packages/scripts/compile-scenes/config-check.ts` guards the matching
// bundle glob and asset-protocol scope; the game Vitest suite pins the
// on-disk file set to OPENING_FILENAMES.
//
// Fail open: any resolution problem resolves `null` and callers continue
// without an opening. Packaged E2E builds never resolve (the replay entry is
// omitted there and packaged smoke stays regression-only).
// =============================================================================

import { convertFileSrc } from "@tauri-apps/api/core";
import { resolveResource } from "@tauri-apps/api/path";

/**
 * Chapters that have a title-screen opening, in replay-priority order. The
 * file for `chapter_1` is `resources/openings/chapter_1.mp4`; HPA-268
 * replaces that placeholder file without touching this module. A later
 * chapter adds its file here together with the organic-rollover integration
 * from design §6 — adding a file alone does not enable automatic playback.
 */
export const OPENING_CHAPTERS = ["chapter_1"] as const;

export type OpeningChapterId = (typeof OPENING_CHAPTERS)[number];

/** Resource-relative directory the opening MP4s are bundled from. */
export const OPENING_RESOURCE_DIRECTORY = "openings";

/** MP4 file names for the allowlisted chapters, in allowlist order. */
export const OPENING_FILENAMES: readonly string[] = OPENING_CHAPTERS.map(
  (chapter) => `${chapter}.mp4`,
);

export function isOpeningChapter(
  chapterId: string,
): chapterId is OpeningChapterId {
  return (OPENING_CHAPTERS as readonly string[]).includes(chapterId);
}

/** The bundled MP4 file for an allowlisted chapter, or null when it has none. */
export function openingFileFor(chapterId: string): string | null {
  return isOpeningChapter(chapterId) ? `${chapterId}.mp4` : null;
}

// --- Per-installation seen set (HPA-274 Task 2) ----------------------------
//
// Same contract as state/story-clearance.ts: injected StorageLike with
// warn-once failures and an in-memory fallback. One automatic entry (first
// New Game with a ready URL) marks the chapter seen; manual replay and
// aborted/never-attempted entries never do. No migration and no store
// framework — a single versioned chapter-ID set.

export const OPENING_SEEN_STORAGE_KEY = "lyra.openingSeen.v1";

const OPENING_SEEN_STORAGE_VERSION = 1;

type StorageLike = Pick<Storage, "getItem" | "setItem">;

let storageUnavailableWarned = false;
let readFailureWarned = false;
let writeFailureWarned = false;

// Session fallback for missing/denied/malformed storage: a mark is still
// honored for the lifetime of the installation even when nothing persists.
const memorySeen = new Set<OpeningChapterId>();

function describeError(error: unknown): string {
  if (error instanceof Error) return error.name || error.message;
  return String(error);
}

/**
 * The browser storage for the seen set, or null when unavailable (SSR,
 * blocked localStorage). Tests inject their own StorageLike instead.
 */
export function browserOpeningSeenStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch (error) {
    if (!storageUnavailableWarned) {
      storageUnavailableWarned = true;
      console.warn(
        `[Opening] localStorage unavailable (${describeError(error)}); seen openings only persist for this session`,
      );
    }
    return null;
  }
}

function isVersionedChapterSet(
  value: unknown,
): value is { version: number; chapters: unknown[] } {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { version?: unknown; chapters?: unknown };
  return (
    record.version === OPENING_SEEN_STORAGE_VERSION &&
    Array.isArray(record.chapters)
  );
}

/**
 * The set of chapters whose openings were already watched. Unreadable or
 * malformed storage warns once and falls back to the in-memory session set.
 */
export function loadOpeningSeen(
  storage: StorageLike | null = browserOpeningSeenStorage(),
): ReadonlySet<OpeningChapterId> {
  if (!storage) return new Set(memorySeen);
  let stored: ReadonlySet<OpeningChapterId>;
  try {
    const raw = storage.getItem(OPENING_SEEN_STORAGE_KEY);
    if (raw === null) {
      stored = new Set();
    } else {
      const parsed: unknown = JSON.parse(raw);
      if (!isVersionedChapterSet(parsed)) {
        throw new Error("unexpected stored shape");
      }
      stored = new Set(
        parsed.chapters.filter(
          (id): id is OpeningChapterId =>
            typeof id === "string" && isOpeningChapter(id),
        ),
      );
    }
  } catch (error) {
    if (!readFailureWarned) {
      readFailureWarned = true;
      console.warn(
        `[Opening] stored opening seen set could not be read (${describeError(error)}); automatic replay eligibility falls back to in-memory state`,
      );
    }
    return new Set(memorySeen);
  }
  // A usable read does not override the session's own marks: a mark can be
  // memory-only because its write failed (quota/denied) or storage was
  // unavailable earlier in the session, and honoring it is what keeps a
  // finished intro from replaying on the next New Game.
  return memorySeen.size === 0 ? stored : new Set([...stored, ...memorySeen]);
}

/**
 * Records that a chapter's opening was watched, consuming its automatic
 * eligibility. The in-memory set always updates so eligibility is honored
 * within the session even when storage denies the write.
 */
export function markOpeningSeen(
  chapterId: OpeningChapterId,
  storage: StorageLike | null = browserOpeningSeenStorage(),
): void {
  memorySeen.add(chapterId);
  if (!storage) return;
  try {
    const merged = new Set(loadOpeningSeen(storage));
    merged.add(chapterId);
    storage.setItem(
      OPENING_SEEN_STORAGE_KEY,
      JSON.stringify({
        version: OPENING_SEEN_STORAGE_VERSION,
        chapters: [...merged],
      }),
    );
  } catch (error) {
    if (!writeFailureWarned) {
      writeFailureWarned = true;
      console.warn(
        `[Opening] opening seen set could not be saved (${describeError(error)}); automatic replay eligibility only persists for this session`,
      );
    }
  }
}

/**
 * True when a first New Game for this chapter should play the opening
 * automatically: allowlisted, not already seen, and not a packaged E2E build.
 */
export function shouldAutoPlay(
  chapterId: string,
  storage: StorageLike | null = browserOpeningSeenStorage(),
): boolean {
  return (
    !import.meta.env.VITE_E2E &&
    isOpeningChapter(chapterId) &&
    !loadOpeningSeen(storage).has(chapterId)
  );
}

let resolutionFailureWarned = false;
// shortcut: successful opening Blobs stay memory-resident for the app
// session; upgrade if WebKit can stream the asset URL directly in <video>.
const openingUrlCache = new Map<string, Promise<string | null>>();

/**
 * Reset the module-scoped in-memory seen set, resolution cache and warn-once
 * latches. Intended only for tests (same rationale as
 * __resetStoryClearanceWarningLatches); never called in production.
 */
export function __resetOpeningTestState(): void {
  memorySeen.clear();
  storageUnavailableWarned = false;
  readFailureWarned = false;
  writeFailureWarned = false;
  resolutionFailureWarned = false;
  openingUrlCache.clear();
}

async function fetchOpeningUrl(file: string): Promise<string | null> {
  try {
    const path = await resolveResource(
      `resources/${OPENING_RESOURCE_DIRECTORY}/${file}`,
    );
    const response = await fetch(convertFileSrc(path));
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return URL.createObjectURL(await response.blob());
  } catch (error) {
    if (!resolutionFailureWarned) {
      resolutionFailureWarned = true;
      console.warn(
        `[Opening] could not resolve resources/${OPENING_RESOURCE_DIRECTORY}/${file} (${error instanceof Error ? error.message : String(error)}); opening playback stays unavailable`,
      );
    }
    return null;
  }
}

/**
 * Resolves a playable Blob object URL for a chapter's opening MP4, or null
 * when the chapter is not allowlisted, the build is packaged E2E, or the
 * resource cannot be resolved or fetched (fail open, warn once). Successful
 * resolutions are cached for the app session; failures are not, so a later
 * title mount can retry them.
 */
export async function resolveOpeningUrl(
  chapterId: string,
): Promise<string | null> {
  const file = openingFileFor(chapterId);
  if (!file) return null;
  if (import.meta.env.VITE_E2E) return null;
  const cached = openingUrlCache.get(file);
  if (cached) return cached;
  const resolving = fetchOpeningUrl(file);
  openingUrlCache.set(file, resolving);
  const url = await resolving;
  if (url === null && openingUrlCache.get(file) === resolving) {
    openingUrlCache.delete(file);
  }
  return url;
}
