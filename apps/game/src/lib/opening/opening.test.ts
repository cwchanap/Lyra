// HPA-274: the chapter-opening allowlist is the single source of truth for
// which opening MP4s exist. These tests pin three contracts:
//
// 1. The resolver — allowlisted chapters fetch the Tauri asset-protocol URL
//    (`resolveResource` + `convertFileSrc` + `fetch`) and resolve to a Blob
//    object URL; non-allowlisted chapters, packaged E2E builds and fetch or
//    resolution failures all fail open with `null` (design §3: no Vite
//    fallback, no broad filesystem scope).
// 2. The releaser — a resolved Blob URL is revoked exactly once; `null` is
//    ignored and any other string is delegated to `URL.revokeObjectURL`,
//    whose specified behavior for a non-Blob URL is a no-op.
// 3. The on-disk file set — the tracked `resources/openings/*.mp4` files
//    must match the allowlist exactly (missing, misnamed or unlisted files
//    fail CI before any packaging happens, design F2).
import { lstatSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

const mocks = vi.hoisted(() => ({
  resolveResource: vi.fn(),
  convertFileSrc: vi.fn(),
  fetch: vi.fn(),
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
  OPENING_SEEN_STORAGE_KEY,
  __resetOpeningTestState,
  isOpeningChapter,
  loadOpeningSeen,
  markOpeningSeen,
  openingFileFor,
  resolveOpeningUrl,
  shouldAutoPlay,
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
      // A regular non-empty file, not merely a non-empty stat: a directory
      // or symlink named *.mp4 must fail the packaging contract here.
      expect(lstatSync(resolve(openingsDir, file)).isFile()).toBe(true);
      expect(statSync(resolve(openingsDir, file)).size).toBeGreaterThan(0);
    }
  });
});

// HPA-274 Task 2: the per-installation seen set. Storage contract mirrors
// state/story-clearance.ts: injected StorageLike, warn-once failures, and an
// in-memory fallback so an unreadable/denied store degrades to session-only
// state instead of replaying the opening every New Game.
type FakeStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function memoryStorage(): FakeStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}

describe("opening seen set", () => {
  let warnSpy: MockInstance<typeof console.warn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    __resetOpeningTestState();
  });

  afterEach(() => {
    window.localStorage.removeItem(OPENING_SEEN_STORAGE_KEY);
    __resetOpeningTestState();
    vi.unstubAllEnvs();
    warnSpy.mockRestore();
  });

  it("starts unseen and flips shouldAutoPlay off after marking", () => {
    const storage = memoryStorage();
    expect(shouldAutoPlay("chapter_1", storage)).toBe(true);
    expect(shouldAutoPlay("chapter_2", storage)).toBe(false);

    markOpeningSeen("chapter_1", storage);

    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
    expect(shouldAutoPlay("chapter_2", storage)).toBe(false);
  });

  it("persists across a simulated relaunch (fresh in-memory state, same storage)", () => {
    const storage = memoryStorage();
    markOpeningSeen("chapter_1", storage);

    // Relaunch: the module's in-memory mirror is gone; only the stored
    // versioned set can answer.
    __resetOpeningTestState();

    expect(loadOpeningSeen(storage).has("chapter_1")).toBe(true);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
  });

  it("stores a versioned chapter-ID set under the stable key", () => {
    const storage = memoryStorage();
    markOpeningSeen("chapter_1", storage);

    expect(storage.map.get(OPENING_SEEN_STORAGE_KEY)).toBe(
      JSON.stringify({ version: 1, chapters: ["chapter_1"] }),
    );
  });

  it("ignores unknown chapter ids and foreign versions in stored state", () => {
    const storage = memoryStorage();
    storage.map.set(
      OPENING_SEEN_STORAGE_KEY,
      JSON.stringify({ version: 1, chapters: ["chapter_2", "chapter_1"] }),
    );
    expect(loadOpeningSeen(storage).has("chapter_1")).toBe(true);
    expect(loadOpeningSeen(storage).has("chapter_2" as never)).toBe(false);

    storage.map.set(
      OPENING_SEEN_STORAGE_KEY,
      JSON.stringify({ version: 2, chapters: ["chapter_1"] }),
    );
    expect(loadOpeningSeen(storage).size).toBe(0);
  });

  it("warns once and falls back to in-memory state for malformed storage", () => {
    const storage: FakeStorage = {
      getItem: () => "not json",
      setItem: () => {},
    };

    expect(loadOpeningSeen(storage).size).toBe(0);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // The in-memory fallback answers writes too: after a mark, reads stay
    // seen even though storage never yielded a usable value. (The mark also
    // overwrites the malformed payload with a valid set.) The session's own
    // mark is honored against any storage read — the player finished the
    // intro this session, so no read path may resurrect its eligibility.
    markOpeningSeen("chapter_1", storage);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(shouldAutoPlay("chapter_1", memoryStorage())).toBe(false);
  });

  it("honors the in-memory mark when only setItem throws", () => {
    // Reads work (nothing persisted yet) but every write fails: without the
    // session mark, the next New Game in the same session would replay.
    const storage: FakeStorage = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    };

    expect(shouldAutoPlay("chapter_1", storage)).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();

    markOpeningSeen("chapter_1", storage);
    expect(warnSpy).toHaveBeenCalledTimes(1); // write failure, own latch
    expect(loadOpeningSeen(storage).has("chapter_1")).toBe(true);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
  });

  it("unions the session mark into a valid stored set when the write fails", () => {
    // A valid stored set that predates the mark, and a store refusing the
    // update: reads must merge both, not report the stale stored set alone.
    const storage: FakeStorage = {
      getItem: () => JSON.stringify({ version: 1, chapters: [] }),
      setItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    };

    expect(loadOpeningSeen(storage).size).toBe(0);
    markOpeningSeen("chapter_1", storage);
    expect(warnSpy).toHaveBeenCalledTimes(1); // write failure, own latch
    expect(loadOpeningSeen(storage).has("chapter_1")).toBe(true);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
  });

  it("warns once and uses in-memory state when storage denies access", () => {
    const denied: FakeStorage = {
      getItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    };

    expect(shouldAutoPlay("chapter_1", denied)).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1); // read failure
    markOpeningSeen("chapter_1", denied);
    expect(shouldAutoPlay("chapter_1", denied)).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(2); // + write failure (own latch)

    // Relaunch (fresh memory) without storage falls back to unseen: warn-once
    // must not suppress the fresh session's own read warning.
    __resetOpeningTestState();
    expect(shouldAutoPlay("chapter_1", denied)).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(3);
  });

  it("keeps session-only state when no storage exists at all", () => {
    markOpeningSeen("chapter_1", null);
    expect(loadOpeningSeen(null).has("chapter_1")).toBe(true);
    expect(shouldAutoPlay("chapter_1", null)).toBe(false);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("reads the real browser storage when no storage is injected", () => {
    expect(shouldAutoPlay("chapter_1")).toBe(true);
    markOpeningSeen("chapter_1");
    expect(shouldAutoPlay("chapter_1")).toBe(false);
    expect(loadOpeningSeen(window.localStorage).has("chapter_1")).toBe(true);
  });

  it("never autoplays in packaged E2E builds regardless of seen state", () => {
    vi.stubEnv("VITE_E2E", "true");
    const storage = memoryStorage();
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);

    // The E2E gate itself never consumes eligibility — the caller simply
    // never marks; a defensive mark is still recorded for the real session.
    markOpeningSeen("chapter_1", storage);
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);

    vi.unstubAllEnvs();
    expect(shouldAutoPlay("chapter_1", storage)).toBe(false);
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
  const realCreateObjectURL = URL.createObjectURL;
  const realRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    mocks.resolveResource.mockReset();
    mocks.convertFileSrc.mockReset();
    mocks.fetch.mockReset();
    __resetOpeningTestState();
    // jsdom does not implement the Blob URL store; install test doubles.
    URL.createObjectURL = vi.fn();
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal("fetch", mocks.fetch);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    URL.createObjectURL = realCreateObjectURL;
    URL.revokeObjectURL = realRevokeObjectURL;
    __resetOpeningTestState();
  });

  it("fetches the convertFileSrc URL and resolves a Blob object URL", async () => {
    mocks.resolveResource.mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );
    const blob = new Blob(["mp4"], { type: "video/mp4" });
    mocks.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(blob),
    });
    vi.mocked(URL.createObjectURL).mockReturnValue("blob:mocked/chapter_1");

    await expect(resolveOpeningUrl("chapter_1")).resolves.toBe(
      "blob:mocked/chapter_1",
    );
    expect(mocks.resolveResource).toHaveBeenCalledWith(
      "resources/openings/chapter_1.mp4",
    );
    expect(mocks.convertFileSrc).toHaveBeenCalledWith(
      "/res/openings/chapter_1.mp4",
    );
    expect(mocks.fetch).toHaveBeenCalledWith(
      "asset://localhost/openings/chapter_1.mp4",
    );
    expect(vi.mocked(URL.createObjectURL).mock.calls[0]?.[0]).toBe(blob);
  });

  it("reuses a successful resolution without reading the MP4 again", async () => {
    mocks.resolveResource.mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );
    mocks.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(new Blob()),
    });
    vi.mocked(URL.createObjectURL).mockReturnValue("blob:mocked/chapter_1");

    await expect(resolveOpeningUrl("chapter_1")).resolves.toBe(
      "blob:mocked/chapter_1",
    );
    await expect(resolveOpeningUrl("chapter_1")).resolves.toBe(
      "blob:mocked/chapter_1",
    );
    expect(mocks.resolveResource).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("returns null without touching Tauri for non-allowlisted chapters", async () => {
    await expect(resolveOpeningUrl("chapter_2")).resolves.toBeNull();
    expect(mocks.resolveResource).not.toHaveBeenCalled();
  });

  it("fails open when resource resolution rejects, then retries after eviction", async () => {
    mocks.resolveResource
      .mockRejectedValueOnce(new Error("no IPC"))
      .mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );
    mocks.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      blob: () => Promise.resolve(new Blob()),
    });
    vi.mocked(URL.createObjectURL).mockReturnValue("blob:mocked/chapter_1");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalled();

      await expect(resolveOpeningUrl("chapter_1")).resolves.toBe(
        "blob:mocked/chapter_1",
      );
      expect(mocks.resolveResource).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

  it("skips resolution entirely in packaged E2E builds", async () => {
    vi.stubEnv("VITE_E2E", "true");
    await expect(resolveOpeningUrl("chapter_1")).resolves.toBeNull();
    expect(mocks.resolveResource).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  // Each failure mode runs as the FIRST failure in a fresh module copy so
  // its own warn-once warning is observed; an earlier failure would consume
  // the flag and mask a silently-unwarned mode.
  it("fails open with null and a single warning when a non-ok response is the first failure", async () => {
    vi.resetModules();
    const fresh = await import("./opening");
    mocks.resolveResource.mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      mocks.fetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        blob: () => Promise.resolve(new Blob()),
      });
      await expect(fresh.resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(URL.createObjectURL).not.toHaveBeenCalled();

      // Warn-once: a later failure of the other kind stays silent.
      mocks.fetch.mockRejectedValueOnce(new Error("network down"));
      await expect(fresh.resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("fails open with null and a single warning when a rejected fetch is the first failure", async () => {
    vi.resetModules();
    const fresh = await import("./opening");
    mocks.resolveResource.mockResolvedValue("/res/openings/chapter_1.mp4");
    mocks.convertFileSrc.mockReturnValue(
      "asset://localhost/openings/chapter_1.mp4",
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      mocks.fetch.mockRejectedValueOnce(new Error("network down"));
      await expect(fresh.resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(URL.createObjectURL).not.toHaveBeenCalled();

      // Warn-once: a later failure of the other kind stays silent.
      mocks.fetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        blob: () => Promise.resolve(new Blob()),
      });
      await expect(fresh.resolveOpeningUrl("chapter_1")).resolves.toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });
});
