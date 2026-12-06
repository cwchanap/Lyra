// HPA-274 Task 1: the title-owned chapter-opening player.
//
// jsdom does not implement media playback, so these tests mock
// HTMLMediaElement methods and drive the real component with dispatched
// media events. They prove the player's *contract* — synchronous play inside
// the caller's stack, one request counter, idempotent finish, aborted
// teardown, fail-open errors, focus management and the letterbox Tab trap —
// not actual decoding, which the packaged release gate covered on Linux
// (WebKitGTK, per the owner's any-platform ruling).
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import { tick } from "svelte";

const mocks = vi.hoisted(() => ({
  resolveOpeningUrl: vi.fn(),
  markOpeningSeen: vi.fn(),
  audioPreferences: {
    muted: false,
    bgmVolume: 0.55,
    bgsVolume: 0.45,
    sfxVolume: 0.7,
    voiceVolume: 0.9,
    voiceEnabled: true,
  },
}));

vi.mock("$lib/opening/opening", () => ({
  resolveOpeningUrl: mocks.resolveOpeningUrl,
  markOpeningSeen: mocks.markOpeningSeen,
  isOpeningChapter: (chapterId: string) => chapterId === "chapter_1",
}));

vi.mock("$lib/audio/gameplay-audio-runtime.svelte", () => ({
  audioPreferences: mocks.audioPreferences,
}));

import ChapterOpening from "./ChapterOpening.svelte";

type PlayerExports = {
  play: (
    chapterId: string,
    options?: { markSeen?: boolean },
  ) => Promise<"completed" | "aborted">;
  finish: () => void;
  isReady: () => boolean;
  handleTab: (event: KeyboardEvent) => void;
};

const READY_URL = "blob:mocked/chapter_1.mp4";

function renderPlayer(): {
  player: PlayerExports;
  container: HTMLElement;
  video: HTMLVideoElement;
} {
  const { container, component } = render(ChapterOpening, {
    chapterId: "chapter_1",
  });
  const player = component as unknown as PlayerExports;
  const video = container.querySelector("video") as HTMLVideoElement;
  expect(video).not.toBeNull();
  return { player, container, video };
}

function setDuration(video: HTMLVideoElement, seconds: number): void {
  Object.defineProperty(video, "duration", {
    value: seconds,
    configurable: true,
  });
}

function markEnded(video: HTMLVideoElement, ended: boolean): void {
  Object.defineProperty(video, "ended", { value: ended, configurable: true });
}

/** Metadata finished loading before the click (preloading, later replays). */
function markMetadataLoaded(
  video: HTMLVideoElement,
  durationSeconds: number,
): void {
  Object.defineProperty(video, "readyState", {
    value: HTMLMediaElement.HAVE_METADATA,
    configurable: true,
  });
  setDuration(video, durationSeconds);
}

let playSpy: MockInstance<typeof HTMLMediaElement.prototype.play>;
let pauseSpy: MockInstance<typeof HTMLMediaElement.prototype.pause>;
let loadSpy: MockInstance<typeof HTMLMediaElement.prototype.load>;

beforeAll(() => {
  playSpy = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockResolvedValue(undefined);
  pauseSpy = vi
    .spyOn(HTMLMediaElement.prototype, "pause")
    .mockImplementation(() => {});
  loadSpy = vi
    .spyOn(HTMLMediaElement.prototype, "load")
    .mockImplementation(function (this: HTMLMediaElement) {
      // Native load() resets the media pipeline synchronously, including the
      // previous MediaError, the ended flag and the loaded metadata; keep the
      // no-op mock faithful to that contract.
      Object.defineProperty(this, "error", {
        value: null,
        configurable: true,
      });
      Object.defineProperty(this, "ended", {
        value: false,
        configurable: true,
      });
      Object.defineProperty(this, "readyState", {
        value: HTMLMediaElement.HAVE_NOTHING,
        configurable: true,
      });
    });
});

afterAll(() => {
  playSpy.mockRestore();
  pauseSpy.mockRestore();
  loadSpy.mockRestore();
});

describe("ChapterOpening", () => {
  beforeEach(() => {
    mocks.resolveOpeningUrl.mockReset();
    mocks.markOpeningSeen.mockReset();
    playSpy.mockReset();
    playSpy.mockResolvedValue(undefined);
    pauseSpy.mockReset();
    pauseSpy.mockImplementation(() => {});
    loadSpy.mockClear();
    mocks.audioPreferences.muted = false;
    mocks.audioPreferences.bgmVolume = 0.55;
  });

  afterEach(() => {
    cleanup();
  });

  it("pre-mounts the video without native controls and assigns the resolved source", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { container, video } = renderPlayer();

    // The overlay starts hidden: no active request, skip not rendered yet.
    expect(container.querySelector(".opening-overlay.active")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "開場動畫" })).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();

    await vi.waitFor(() => {
      expect(video.getAttribute("src")).toBe(READY_URL);
    });
    expect(mocks.resolveOpeningUrl).toHaveBeenCalledWith("chapter_1");
    expect(video.hasAttribute("controls")).toBe(false);
  });

  it("exposes the active overlay as a modal dialog without a live time region", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    await tick();

    const dialog = screen.getByRole("dialog", { name: "開場動畫" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(container.querySelector(".opening-status")).not.toHaveAttribute(
      "role",
    );

    player.finish();
    await expect(promise).resolves.toBe("completed");
  });

  it("reports readiness only once the source resolved", async () => {
    let resolveUrl!: (url: string) => void;
    mocks.resolveOpeningUrl.mockReturnValue(
      new Promise((resolve) => {
        resolveUrl = resolve;
      }),
    );
    const { player } = renderPlayer();
    expect(player.isReady()).toBe(false);

    resolveUrl(READY_URL);
    await vi.waitFor(() => expect(player.isReady()).toBe(true));
  });

  it("starts video.play() synchronously inside the play() call, before its promise settles", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    // No await/tick between play() and this assertion: the trusted-gesture
    // autoplay contract requires video.play() in the caller's stack.
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(promise).toBeInstanceOf(Promise);
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("focuses skip after the tick even while video.play() is still pending", async () => {
    // Loading stall: the play promise has not settled, but the title is
    // already inert — skip must be focused without any playback progress.
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    playSpy.mockReturnValue(new Promise<void>(() => {}));
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() => {
      const button = screen.getByRole("button", { name: /跳過/ });
      expect(document.activeElement).toBe(button);
      return button;
    });

    fireEvent.click(skip);
    await expect(promise).resolves.toBe("completed");
  });

  it("keeps an already-loaded metadata duration instead of resetting the total to 00:00", async () => {
    // Preloading (and later replays) can finish loading metadata before the
    // click: the status line must show the known total immediately.
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));
    markMetadataLoaded(video, 7);

    const promise = player.play("chapter_1");
    await tick();
    await tick();

    expect(screen.getByText(/OPENING · 00:00 \/ 00:07/)).not.toBeNull();

    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("finishes with completed when the video ends", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));

    await expect(promise).resolves.toBe("completed");
    expect(pauseSpy).toHaveBeenCalledWith();
    expect(container.querySelector(".opening-overlay.active")).toBeNull();
  });

  it("finishes with completed from the skip button", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    await tick();
    fireEvent.click(screen.getByRole("button", { name: /跳過/ }));

    await expect(promise).resolves.toBe("completed");
  });

  it("finishes with completed on a media error and consumes seen (fail open)", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1", { markSeen: true });
    // Real browsers set the media error state before firing `error`.
    Object.defineProperty(video, "error", {
      value: { code: 4, message: "decode failure" },
      configurable: true,
    });
    video.dispatchEvent(new Event("error"));

    await expect(promise).resolves.toBe("completed");
    // A terminal media failure after a source was available is a completed
    // automatic attempt: seen eligibility must be consumed.
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
  });

  it("keeps the active request when an error event describes no media error state", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const first = player.play("chapter_1");
    player.finish(); // skipped
    await expect(first).resolves.toBe("completed");

    // Successor request active; a stale `error` dispatch from the skipped
    // replay carries no media error state and must not finish it.
    const second = player.play("chapter_1");
    video.dispatchEvent(new Event("error"));
    await tick();
    expect(container.querySelector(".opening-overlay.active")).not.toBeNull();

    // A genuine media error (error state set before the event) still ends it.
    Object.defineProperty(video, "error", {
      value: { code: 4, message: "decode failure" },
      configurable: true,
    });
    video.dispatchEvent(new Event("error"));
    await expect(second).resolves.toBe("completed");
  });

  it("keeps replay B active when a late error event from replay A arrives after the load reset", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    // Replay A hits a media error whose `error` event is queued but not yet
    // delivered: the MediaError is already set on the element.
    const first = player.play("chapter_1");
    const retainedError = { code: 4, message: "A decode failure" };
    Object.defineProperty(video, "error", {
      value: retainedError,
      configurable: true,
    });

    // Before delivery, A is skipped and replay B starts on the same element;
    // the explicit replay's load() clears the retained MediaError.
    player.finish();
    await expect(first).resolves.toBe("completed");
    const second = player.play("chapter_1");
    await tick();

    // A's queued event now describes no current media error and must not
    // finish B.
    video.dispatchEvent(new Event("error"));
    await tick();
    expect(container.querySelector(".opening-overlay.active")).not.toBeNull();

    // A genuine new MediaError from B's own playback still finishes it.
    Object.defineProperty(video, "error", {
      value: { code: 3, message: "B decode failure" },
      configurable: true,
    });
    video.dispatchEvent(new Event("error"));
    await expect(second).resolves.toBe("completed");
  });

  it("resets an already-failed element on explicit replay so B gets a fresh load, not the consumed error", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    // Replay A hits a fatal decode error; its `error` event delivers and the
    // fail-open finish consumes the element's only error event.
    const first = player.play("chapter_1");
    Object.defineProperty(video, "error", {
      value: { code: 3, message: "A decode failure" },
      configurable: true,
    });
    video.dispatchEvent(new Event("error"));
    await expect(first).resolves.toBe("completed");
    expect(container.querySelector(".opening-overlay.active")).toBeNull();

    // Replay B starts on the same element. A decode/network failure ends the
    // media pipeline: the new play() neither rejects (only unsupported-source
    // selection failures reject) nor ever fires another error event, so B
    // would sit open on the dead load until Skip. The explicit replay must
    // reset the errored element (load()) synchronously, before the play()
    // call, in the same click stack.
    playSpy.mockClear();
    loadSpy.mockClear();
    const second = player.play("chapter_1");
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(
      loadSpy.mock.invocationCallOrder[0]! <
        playSpy.mock.invocationCallOrder[0]!,
    ).toBe(true);
    await tick();
    expect(container.querySelector(".opening-overlay.active")).not.toBeNull();

    // B now owns a fresh session: its own end finishes it normally.
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(second).resolves.toBe("completed");
  });

  it("resets an ended element before the next request and keeps the known duration", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));
    markMetadataLoaded(video, 30);

    // A manual replay plays to its natural end and leaves the element ended.
    const first = player.play("chapter_1");
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(first).resolves.toBe("completed");

    // The next request (here New Game) must start from a fresh load: on
    // WebKitGTK a play() on the ended element froze on the last frame
    // without any error event. load() runs before play() in the same stack.
    playSpy.mockClear();
    loadSpy.mockClear();
    const second = player.play("chapter_1", { markSeen: true });
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(
      loadSpy.mock.invocationCallOrder[0]! <
        playSpy.mock.invocationCallOrder[0]!,
    ).toBe(true);
    await tick();
    // load() dropped the metadata; the total still shows the known length.
    expect(container.querySelector(".opening-status")?.textContent).toContain(
      "00:00 / 00:30",
    );

    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(second).resolves.toBe("completed");
  });

  it("keeps replay B active when a stale ended event from replay A arrives", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));
    markMetadataLoaded(video, 7);

    const first = player.play("chapter_1");
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(first).resolves.toBe("completed");

    // Replay B rewinds and restarts; a queued `ended` from session A — the
    // media is no longer in its ended state — must not finish it.
    const second = player.play("chapter_1");
    markEnded(video, false);
    video.dispatchEvent(new Event("ended"));
    await tick();
    expect(container.querySelector(".opening-overlay.active")).not.toBeNull();

    // The genuine end of replay B finishes it normally.
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(second).resolves.toBe("completed");
  });

  it("finishes with completed when video.play() rejects and consumes seen (autoplay refusal)", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    playSpy.mockRejectedValueOnce(
      new DOMException("blocked", "NotAllowedError"),
    );
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    await expect(player.play("chapter_1", { markSeen: true })).resolves.toBe(
      "completed",
    );
    // A refused play is still a completed automatic attempt: seen must be
    // consumed so the next New Game cannot loop the failing intro.
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
  });

  it("never queues playback when the source is unavailable", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(null);
    const { player, container } = renderPlayer();
    await vi.waitFor(() => expect(mocks.resolveOpeningUrl).toHaveBeenCalled());

    await expect(player.play("chapter_1")).resolves.toBe("aborted");
    expect(playSpy).not.toHaveBeenCalled();
    expect(container.querySelector(".opening-overlay.active")).toBeNull();
  });

  it("resolves aborted and cleans up when unmounted mid-playback", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const rendered = render(ChapterOpening, { chapterId: "chapter_1" });
    const player = rendered.component as unknown as PlayerExports;
    const video = rendered.container.querySelector("video") as HTMLVideoElement;
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    rendered.unmount();

    await expect(promise).resolves.toBe("aborted");
    expect(pauseSpy).toHaveBeenCalledWith();
    // Stale media events must not resurrect the finished request.
    expect(() => video.dispatchEvent(new Event("ended"))).not.toThrow();
    await expect(
      (async () => {
        video.dispatchEvent(new Event("ended"));
        return "settled";
      })(),
    ).resolves.toBe("settled");
  });

  it("does not assign a Blob URL that resolves after unmount", async () => {
    let resolveUrl!: (url: string | null) => void;
    mocks.resolveOpeningUrl.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveUrl = resolve;
        }),
    );
    const rendered = render(ChapterOpening, { chapterId: "chapter_1" });
    const player = rendered.component as unknown as PlayerExports;
    const video = rendered.container.querySelector("video") as HTMLVideoElement;

    rendered.unmount();

    resolveUrl(READY_URL);
    await tick();
    expect(video.getAttribute("src")).toBeNull();
    expect(player.isReady()).toBe(false);
  });

  it("resolves every play() caller from the single active request and stays idempotent", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const first = player.play("chapter_1");
    const second = player.play("chapter_1");
    expect(playSpy).toHaveBeenCalledTimes(1);

    player.finish();
    player.finish();

    await expect(first).resolves.toBe("completed");
    await expect(second).resolves.toBe("completed");

    // A media end after the request finished must not restart or crash.
    expect(() => video.dispatchEvent(new Event("ended"))).not.toThrow();
  });

  it("renders elapsed/duration and the crimson progress width from timeupdate", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    setDuration(video, 100);
    video.dispatchEvent(new Event("loadedmetadata"));
    video.currentTime = 50;
    video.dispatchEvent(new Event("timeupdate"));
    await tick();
    await tick();

    expect(screen.getByText(/OPENING · 00:50 \/ 01:40/)).not.toBeNull();
    const fill = container.querySelector(
      ".opening-progress-fill",
    ) as HTMLElement | null;
    expect(fill).not.toBeNull();
    expect(fill?.style.width).toBe("50%");

    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("formats durations below one minute as mm:ss", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    setDuration(video, 7);
    video.dispatchEvent(new Event("loadedmetadata"));
    video.currentTime = 2;
    video.dispatchEvent(new Event("timeupdate"));
    await tick();
    await tick();

    expect(screen.getByText(/OPENING · 00:02 \/ 00:07/)).not.toBeNull();
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("applies the shared muted/BGM-volume preferences to the video", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { video } = renderPlayer();
    await vi.waitFor(() => expect(video.getAttribute("src")).toBe(READY_URL));

    expect(video.muted).toBe(false);
    expect(video.volume).toBeCloseTo(0.55);
  });

  it("focuses the skip button after a tick while the same request is active", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() => {
      const button = screen.getByRole("button", { name: /跳過/ });
      expect(document.activeElement).toBe(button);
      return button;
    });

    fireEvent.click(skip);
    await expect(promise).resolves.toBe("completed");
  });

  it("keeps focus on the overlay root on letterbox clicks", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const overlayRoot = await vi.waitFor(() => {
      const root = container.querySelector(
        ".opening-overlay.active",
      ) as HTMLElement;
      expect(root).not.toBeNull();
      return root;
    });
    expect(overlayRoot.getAttribute("tabindex")).toBe("-1");

    fireEvent.click(overlayRoot);
    expect(document.activeElement).toBe(overlayRoot);

    fireEvent.click(screen.getByRole("button", { name: /跳過/ }));
    await expect(promise).resolves.toBe("completed");
  });

  it("suppresses repeated Enter/Space activation on skip without stealing fresh activation", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() =>
      screen.getByRole("button", { name: /跳過/ }),
    );

    // Held Enter auto-repeat must not skip: swallow it entirely. (Bubbling
    // is required because Svelte 5 handles keydown via delegated listeners.)
    const repeat = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      cancelable: true,
      bubbles: true,
    });
    skip.dispatchEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
    // Flush, then require Skip still mounted after each repeat: a repeat
    // handler that also finished would resolve the promise and tear the
    // overlay down before this check. (The old race-based still-open probe
    // could not lose: its .then() added a microtask, so an already-settled
    // promise still reported "open".)
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("button", { name: /跳過/ })).toBeDefined();

    const repeatSpace = new KeyboardEvent("keydown", {
      key: " ",
      repeat: true,
      cancelable: true,
      bubbles: true,
    });
    skip.dispatchEvent(repeatSpace);
    expect(repeatSpace.defaultPrevented).toBe(true);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(screen.getByRole("button", { name: /跳過/ })).toBeDefined();

    // A fresh keyboard activation finishes the request while Skip is still
    // mounted: the non-repeated key keeps native button behavior (no
    // preventDefault, so its native click fires) — no separate synthetic
    // click needed.
    skip.focus();
    await userEvent.keyboard("{Enter}");
    await expect(promise).resolves.toBe("completed");
  });

  it("cycles Tab through the exported title-routing handler while active and ignores it when idle", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() =>
      screen.getByRole("button", { name: /跳過/ }),
    );
    skip.focus();

    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
    });
    player.handleTab(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(skip);

    fireEvent.click(skip);
    await expect(promise).resolves.toBe("completed");

    // Inactive again: the routed handler must not trap.
    const tabAfter = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
    });
    player.handleTab(tabAfter);
    expect(tabAfter.defaultPrevented).toBe(false);
  });

  it("starts a later replay from the beginning", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));
    Object.defineProperty(video, "readyState", {
      value: HTMLMediaElement.HAVE_METADATA,
      configurable: true,
    });

    const first = player.play("chapter_1");
    video.currentTime = 5;
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(first).resolves.toBe("completed");
    expect(video.currentTime).toBe(5);

    // The successor replay rewinds; the media leaves its ended state.
    markEnded(video, false);
    const second = player.play("chapter_1");
    expect(video.currentTime).toBe(0);
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(second).resolves.toBe("completed");
  });

  it("writes seen exactly once when a markSeen request completes", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1", { markSeen: true });
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));

    await expect(promise).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
  });

  it("never writes seen for a manual replay (default play)", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    // First automatic-style watch consumes eligibility...
    const first = player.play("chapter_1", { markSeen: true });
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(first).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);

    // ...the manual replay must not add another write.
    const second = player.play("chapter_1");
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(second).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
  });

  it("writes seen on ended, skip and a refused play, but never on aborted teardown", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const rendered = render(ChapterOpening, { chapterId: "chapter_1" });
    const player = rendered.component as unknown as PlayerExports;
    const video = rendered.container.querySelector("video") as HTMLVideoElement;
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    // A completed end still counts...
    const first = player.play("chapter_1", { markSeen: true });
    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(first).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);

    // ...so does skip...
    const second = player.play("chapter_1", { markSeen: true });
    player.finish();
    await expect(second).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(2);

    // ...and so does a refused play: the automatic error path must consume
    // seen even though video.play() rejected instead of finishing cleanly.
    playSpy.mockRejectedValueOnce(
      new DOMException("blocked", "NotAllowedError"),
    );
    const third = player.play("chapter_1", { markSeen: true });
    await expect(third).resolves.toBe("completed");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(3);
    expect(mocks.markOpeningSeen).toHaveBeenLastCalledWith("chapter_1");

    // ...but an unmount abort does not.
    const fourth = player.play("chapter_1", { markSeen: true });
    rendered.unmount();
    await expect(fourth).resolves.toBe("aborted");
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(3);
  });

  it("warns when a still-active request's play promise rejects, silently for a stale one", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { player } = renderPlayer();
      await vi.waitFor(() => expect(player.isReady()).toBe(true));

      // Refusal of a live request: fail open with a concise warning.
      playSpy.mockRejectedValueOnce(
        new DOMException("blocked", "NotAllowedError"),
      );
      await expect(player.play("chapter_1")).resolves.toBe("completed");
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toContain("refused");

      // The request was already finished (skip) when the rejection lands:
      // stale, no warning, no double finish.
      playSpy.mockRejectedValueOnce(
        new DOMException("blocked", "NotAllowedError"),
      );
      const stale = player.play("chapter_1");
      player.finish();
      await expect(stale).resolves.toBe("completed");
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("treats a NaN duration as unknown (00:00 total, no progress)", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    setDuration(video, Number.NaN);
    video.dispatchEvent(new Event("loadedmetadata"));
    video.dispatchEvent(new Event("timeupdate"));
    await tick();
    await tick();

    expect(screen.getByText(/OPENING · 00:00 \/ 00:00/)).not.toBeNull();
    const fill = container.querySelector(
      ".opening-progress-fill",
    ) as HTMLElement | null;
    expect(fill?.style.width).toBe("0%");

    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("treats an explicit zero duration like unknown (00:00 total, no progress)", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video, container } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    setDuration(video, 0);
    video.dispatchEvent(new Event("loadedmetadata"));
    video.currentTime = 0.5;
    video.dispatchEvent(new Event("timeupdate"));
    await tick();
    await tick();

    // duration > 0 is false for 0: elapsed shows, total stays 00:00 and the
    // 0.5s elapsed must not divide by zero into a full or NaN progress bar.
    expect(screen.getByText(/OPENING · 00:00 \/ 00:00/)).not.toBeNull();
    const fill = container.querySelector(
      ".opening-progress-fill",
    ) as HTMLElement | null;
    expect(fill?.style.width).toBe("0%");

    markEnded(video, true);
    video.dispatchEvent(new Event("ended"));
    await expect(promise).resolves.toBe("completed");
  });

  it("mutes the video and keeps the volume preference when audio is muted", async () => {
    mocks.audioPreferences.muted = true;
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { video } = renderPlayer();
    await vi.waitFor(() => expect(video.getAttribute("src")).toBe(READY_URL));

    expect(video.muted).toBe(true);
    expect(video.volume).toBeCloseTo(0.55);
  });

  it("traps Shift+Tab on the focused skip through the exported handler", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() =>
      screen.getByRole("button", { name: /跳過/ }),
    );
    skip.focus();

    const shiftTab = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      cancelable: true,
    });
    player.handleTab(shiftTab);
    expect(shiftTab.defaultPrevented).toBe(true);
    // Only one focusable element inside the overlay: the trap wraps back.
    expect(document.activeElement).toBe(skip);

    fireEvent.click(skip);
    await expect(promise).resolves.toBe("completed");
  });

  it("finishes via keyboard activation (focused Enter) of the skip button", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() =>
      screen.getByRole("button", { name: /跳過/ }),
    );
    skip.focus();
    await userEvent.keyboard("{Enter}");

    await expect(promise).resolves.toBe("completed");
  });

  it("keeps skip available while the media is still loading", async () => {
    mocks.resolveOpeningUrl.mockResolvedValue(READY_URL);
    const { player, video } = renderPlayer();
    await vi.waitFor(() => expect(player.isReady()).toBe(true));

    // Metadata not loaded, no timeupdate: skip must still finish.
    const promise = player.play("chapter_1");
    const skip = await vi.waitFor(() =>
      screen.getByRole("button", { name: /跳過/ }),
    );
    await userEvent.click(skip);
    await expect(promise).resolves.toBe("completed");
    expect(video.hasAttribute("controls")).toBe(false);
  });
});
