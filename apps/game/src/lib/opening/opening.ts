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
// the exact bundled file, so the resolver reads the file once per title
// mount and hands the <video> a Blob object URL instead, revoked when the
// title unmounts.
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

let resolutionFailureWarned = false;

/**
 * Resolves a playable Blob object URL for a chapter's opening MP4, or null
 * when the chapter is not allowlisted, the build is packaged E2E, or the
 * resource cannot be resolved or fetched (fail open, warn once). The MP4 is
 * read once per mount through the asset protocol and handed to the <video>
 * as a Blob URL (see the Linux finding in the file header); release the
 * returned URL with `releaseOpeningUrl`.
 */
export async function resolveOpeningUrl(
  chapterId: string,
): Promise<string | null> {
  const file = openingFileFor(chapterId);
  if (!file) return null;
  if (import.meta.env.VITE_E2E) return null;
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

/** Revokes a Blob URL produced by `resolveOpeningUrl`; ignores other values. */
export function releaseOpeningUrl(url: string | null): void {
  if (url !== null) URL.revokeObjectURL(url);
}
