// HPA-274: the chapter-opening allowlist is the single source of truth for
// which opening MP4s exist. These tests pin two contracts:
//
// 1. The resolver — allowlisted chapters resolve through the Tauri asset
//    protocol (`resolveResource` + `convertFileSrc`); non-allowlisted
//    chapters, packaged E2E builds and resolution failures all fail open
//    with `null` (design §3: no Vite fallback, no broad filesystem scope).
// 2. The on-disk file set — the tracked `resources/openings/*.mp4` files
//    must match the allowlist exactly (missing, misnamed or unlisted files
//    fail CI before any packaging happens, design F2).
import { readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveResource: vi.fn(),
  convertFileSrc: vi.fn(),
}));

vi.mock("@tauri-apps/api/path", () => ({
  resolveResource: mocks.resolveResource,
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: mocks.convertFileSrc,
}));

import {
  OPENING_FILENAMES,
  OPENING_RESOURCE_DIRECTORY,
  isOpeningChapter,
  openingFileFor,
  resolveOpeningUrl,
} from "./opening";

// The tracked resources directory lives at apps/game/src-tauri/resources/
// openings; this test file lives at apps/game/src/lib/opening/.
const openingsDir = resolve(
  import.meta.dirname,
  "../../../src-tauri/resources",
  OPENING_RESOURCE_DIRECTORY,
);

describe("opening allowlist ↔ tracked file set", () => {
  it("tracks exactly the allowlisted MP4 files, all nonempty", () => {
    const actual = readdirSync(openingsDir)
      .filter((name) => name.toLowerCase().endsWith(".mp4"))
      .sort();
    expect(actual).toEqual([...OPENING_FILENAMES].sort());
    for (const file of OPENING_FILENAMES) {
      expect(statSync(resolve(openingsDir, file)).size).toBeGreaterThan(0);
    }
  });
});

describe("openingFileFor", () => {
  it("maps allowlisted chapters to their MP4 file name", () => {
    expect(openingFileFor("chapter_1")).toBe("chapter_1.mp4");
  });

  it("rejects chapters without an opening", () => {
    expect(openingFileFor("chapter_2")).toBeNull();
    expect(openingFileFor("chapter_1_extra")).toBeNull();
  });
});

describe("isOpeningChapter", () => {
  it("narrows exactly the allowlisted chapter ids", () => {
    expect(isOpeningChapter("chapter_1")).toBe(true);
    expect(isOpeningChapter("chapter_2")).toBe(false);
  });
});

describe("resolveOpeningUrl", () => {
  beforeEach(() => {
    mocks.resolveResource.mockReset();
    mocks.convertFileSrc.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves an allowlisted chapter through the asset protocol", async () => {
    mocks.resolveResource.mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );

    await expect(resolveOpeningUrl("chapter_1")).resolves.toBe(
      "asset://localhost/openings/chapter_1.mp4",
    );
    expect(mocks.resolveResource).toHaveBeenCalledWith(
      "resources/openings/chapter_1.mp4",
    );
    expect(mocks.convertFileSrc).toHaveBeenCalledWith(
      "/res/openings/chapter_1.mp4",
    );
  });

  it("returns null without touching Tauri for non-allowlisted chapters", async () => {
    await expect(resolveOpeningUrl("chapter_2")).resolves.toBeNull();
    expect(mocks.resolveResource).not.toHaveBeenCalled();
  });

  it("fails open with null when resource resolution rejects", async () => {
    mocks.resolveResource.mockRejectedValue(new Error("no IPC"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("skips resolution entirely in packaged E2E builds", async () => {
    vi.stubEnv("VITE_E2E", "true");
    await expect(resolveOpeningUrl("chapter_1")).resolves.toBeNull();
    expect(mocks.resolveResource).not.toHaveBeenCalled();
  });
});
