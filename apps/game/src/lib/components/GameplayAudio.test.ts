import { cleanup, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Mode } from "$lib/state/types";

const mocks = vi.hoisted(() => ({
  syncGameplayAudioMode: vi.fn(),
  syncMainMenuAudio: vi.fn(),
  disposeGameplayAudio: vi.fn(),
  retryLockedGameplayAudio: vi.fn(),
  preloadKnownGameplaySfx: vi.fn(),
}));

vi.mock("$lib/audio/gameplay-audio-runtime.svelte", () => ({
  syncGameplayAudioMode: mocks.syncGameplayAudioMode,
  syncMainMenuAudio: mocks.syncMainMenuAudio,
  disposeGameplayAudio: mocks.disposeGameplayAudio,
  retryLockedGameplayAudio: mocks.retryLockedGameplayAudio,
  preloadKnownGameplaySfx: mocks.preloadKnownGameplaySfx,
}));

import GameplayAudio from "./GameplayAudio.svelte";

const exploreMode: Mode = {
  type: "explore",
  presentFeedback: null,
  sublocationId: "main",
  backgroundAssetId: null,
  bgm: { channel: "bgm", assetId: "audio.bgm.review" },
  bgs: { channel: "bgs", assetId: "audio.bgs.rain" },
};

describe("GameplayAudio", () => {
  afterEach(() => {
    cleanup();
    mocks.syncGameplayAudioMode.mockClear();
    mocks.syncMainMenuAudio.mockClear();
    mocks.disposeGameplayAudio.mockClear();
    mocks.retryLockedGameplayAudio.mockClear();
    mocks.preloadKnownGameplaySfx.mockClear();
  });

  it("syncs the initial mode to the audio runtime on mount", () => {
    render(GameplayAudio, { mode: exploreMode });
    expect(mocks.syncGameplayAudioMode).toHaveBeenCalledWith(exploreMode);
  });

  it("syncs the explicitly owned title loop while the main menu is mounted", () => {
    render(GameplayAudio, { mode: "mainMenu" });

    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);
    expect(mocks.syncGameplayAudioMode).not.toHaveBeenCalled();
  });

  it("disposes the audio runtime when unmounted", () => {
    render(GameplayAudio, { mode: exploreMode });
    cleanup();
    expect(mocks.disposeGameplayAudio).toHaveBeenCalledTimes(1);
  });

  it("re-syncs when the mode prop changes", async () => {
    const { rerender } = render(GameplayAudio, { mode: exploreMode });

    const gameComplete: Mode = { type: "gameComplete", storyCleared: true };
    await rerender({ mode: gameComplete });

    expect(mocks.syncGameplayAudioMode).toHaveBeenCalledWith(gameComplete);
  });

  it("keeps syncing when not suspended even after a suspended render", async () => {
    render(GameplayAudio, { mode: exploreMode, suspended: false });
    expect(mocks.syncGameplayAudioMode).toHaveBeenCalledWith(exploreMode);
  });

  it("gates loop syncing while suspended and resumes the sync when cleared", async () => {
    const { rerender } = render(GameplayAudio, {
      mode: "mainMenu",
      suspended: true,
    });
    expect(mocks.syncMainMenuAudio).not.toHaveBeenCalled();
    expect(mocks.syncGameplayAudioMode).not.toHaveBeenCalled();

    await rerender({ mode: "mainMenu", suspended: false });
    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);
  });

  it("still preloads SFX but skips the retry on the first gesture while suspended", () => {
    render(GameplayAudio, { mode: exploreMode, suspended: true });
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.preloadKnownGameplaySfx).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("pointerdown"));

    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
  });

  it("still preloads SFX once on a first suspended keydown and skips the retry", () => {
    render(GameplayAudio, { mode: exploreMode, suspended: true });

    window.dispatchEvent(new Event("keydown"));

    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();

    // The listener stays armed through suspension without repeating the
    // one-shot preload; it still cannot retry while the opening owns the mix.
    window.dispatchEvent(new Event("pointerdown"));
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
  });

  it("keeps the unlock retry armed through suspension for the next unsuspended gesture", async () => {
    // Opening flow: the first gesture lands while the opening/handoff owns
    // the mix. SFX still warms; the unlock retry is skipped, and suspension
    // clearing resumes the BGM through the normal mode sync. If that sync is
    // autoplay-blocked, the next gesture must still be able to unlock it.
    const { rerender } = render(GameplayAudio, {
      mode: "mainMenu",
      suspended: true,
    });
    window.dispatchEvent(new Event("pointerdown"));
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();

    await rerender({ mode: "mainMenu", suspended: false });
    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);

    // The suspended gesture did not consume the listeners: the next
    // unsuspended gesture retries once and disarms them.
    window.dispatchEvent(new Event("keydown"));
    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("pointerdown"));
    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
  });

  it("preloads and retries on the first gesture once suspension has cleared", () => {
    render(GameplayAudio, { mode: exploreMode, suspended: false });

    window.dispatchEvent(new Event("keydown"));

    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
  });

  it("retries locked audio and preloads SFX on the first player gesture", async () => {
    render(GameplayAudio, { mode: exploreMode });
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.preloadKnownGameplaySfx).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("pointerdown"));

    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);

    // The listener arms once per mount: a second gesture does not retry again.
    window.dispatchEvent(new Event("pointerdown"));
    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
  });

  it("retries locked audio and preloads SFX on the first keydown gesture", () => {
    render(GameplayAudio, { mode: exploreMode });
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.preloadKnownGameplaySfx).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("keydown"));

    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);

    // The listener arms once per mount: a second gesture does not retry again.
    window.dispatchEvent(new Event("keydown"));
    expect(mocks.retryLockedGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
  });
});
