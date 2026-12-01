// =============================================================================
// apps/game/src/lib/opening/opening.ts
//
// HPA-274: single source of truth for which chapters have a title-screen
// opening and how their MP4 is resolved. The opening videos ship as tracked
// Tauri resources at `resources/openings/<chapter>.mp4` (outside static/ and
// the scene compiler) and stream through the asset protocol, which — unlike
// the embedded tauri:// protocol — answers Range requests so WebKit can
// seek. `packages/scripts/compile-scenes/config-check.ts` guards the
// matching bundle glob and asset-protocol scope; the game Vitest suite pins
// the on-disk file set to OPENING_FILENAMES.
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
 * Resolves the asset-protocol URL for a chapter's opening MP4, or null when
 * the chapter is not allowlisted, the build is packaged E2E, or the resource
 * cannot be resolved (fail open, warn once).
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
    return convertFileSrc(path);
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
