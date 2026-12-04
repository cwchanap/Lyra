<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { audioPreferences } from "$lib/audio/gameplay-audio-runtime.svelte";
  import {
    isOpeningChapter,
    markOpeningSeen,
    resolveOpeningUrl,
  } from "$lib/opening/opening";
  import { trapDialogTabKey } from "$lib/state/tab-focus-trap";

  // HPA-274: the title-owned opening player. The component stays mounted
  // with the title branch so the <video> element and its resolved source
  // exist *before* the trusted click: play() must call video.play()
  // synchronously inside the click's task for WKWebView autoplay policy.
  // One request counter (voiceRequest style) rejects stale callbacks; one
  // idempotent finish covers end / skip / error / rejected play; unmount
  // aborts without any side effect on the game flow.
  let {
    chapterId,
    onSealed,
  }: {
    chapterId: string;
    /** Fires synchronously when the active request seals (end/skip/error),
     * before the awaited play() result resumes the caller — the owner uses
     * it to turn the handoff cover on in the same flush that retires the
     * overlay while the title branch is still mounted. */
    onSealed?: () => void;
  } = $props();

  export type OpeningResult = "completed" | "aborted";

  let video: HTMLVideoElement | undefined = $state();
  let overlayRoot: HTMLDivElement | undefined = $state();
  let skipButton: HTMLButtonElement | undefined = $state();

  let sourceUrl = $state<string | null>(null);
  let activeRequest: number | null = $state(null);
  let elapsed = $state(0);
  let duration = $state(0);

  type PendingRequest = {
    request: number;
    promise: Promise<OpeningResult>;
    resolve: (result: OpeningResult) => void;
    finished: boolean;
    // MediaError present on the element when this request started (after
    // the failed-element reset below; a skipped replay retains it); a stale
    // error dispatch must not finish this request with it.
    errorAtPlay: MediaError | null;
    // Automatic first entry (New Game) consumes the chapter's seen
    // eligibility on a completed attempt; manual replay never does. An
    // aborted teardown never reaches the write either.
    markSeen: boolean;
  };
  let pending: PendingRequest | null = null;
  let requestCounter = 0;

  const progress = $derived(duration > 0 ? Math.min(elapsed / duration, 1) : 0);

  // Resolve the cached source and assign it in advance so the click that
  // starts playback never waits on path resolution.
  $effect(() => {
    let cancelled = false;
    void resolveOpeningUrl(chapterId).then((url) => {
      if (!cancelled && url && video) {
        sourceUrl = url;
        video.src = url;
      }
    });
    return () => {
      cancelled = true;
    };
  });

  // The video gain follows the existing muted/BGM-volume preferences; no
  // second mixer and no per-opening persistence.
  $effect(() => {
    const media = video;
    if (!media) return;
    media.muted = audioPreferences.muted;
    media.volume = audioPreferences.bgmVolume;
  });

  function formatTime(totalSeconds: number): string {
    const safe = Number.isFinite(totalSeconds)
      ? Math.max(0, Math.floor(totalSeconds))
      : 0;
    const minutes = Math.floor(safe / 60);
    const seconds = safe % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function finishRequest(request: number): void {
    if (!pending || pending.request !== request || pending.finished) return;
    pending.finished = true;
    const { resolve, markSeen } = pending;
    pending = null;
    activeRequest = null;
    video?.pause();
    // End, skip, media error and refused play all count as a completed
    // attempt after a real source was available; only this path consumes
    // seen eligibility.
    if (markSeen && isOpeningChapter(chapterId)) markOpeningSeen(chapterId);
    // Notify at the seal, not at the awaited result: the overlay leaves in
    // this flush while the title branch may still be mounted, and the
    // owner's handoff state must be live in that same flush.
    onSealed?.();
    resolve("completed");
  }

  /** Skips (or seals) the active request; idempotent, safe when idle. */
  export function finish(): void {
    if (pending) finishRequest(pending.request);
  }

  /** True once resolution has assigned a URL to this mounted element. */
  export function isReady(): boolean {
    return sourceUrl !== null;
  }

  /**
   * Starts playback for an allowlisted chapter. Must be called synchronously
   * from a trusted user gesture (video.play() runs in the caller's stack).
   * Resolves `"aborted"` when no source is ready (no queued playback) and
   * when the component unmounts mid-request; every terminal playback state
   * (end, skip, media error, rejected play) resolves `"completed"`. Only a
   * caller passing `markSeen` (the automatic first New Game entry) consumes
   * the chapter's seen eligibility, and only on `"completed"`.
   */
  export function play(
    nextChapterId: string,
    options?: { markSeen?: boolean },
  ): Promise<OpeningResult> {
    if (pending) return pending.promise;
    if (nextChapterId !== chapterId || !sourceUrl || !video) {
      // Another chapter's request, or this chapter's URL pending/unavailable:
      // stay on the title, nothing queued.
      return Promise.resolve("aborted");
    }
    const request = ++requestCounter;
    const media = video;
    // An explicit replay of an already-failed element must reset it first:
    // after a fatal decode/network error the element's only `error` event
    // has been consumed, and play() neither rejects for that state (only
    // unsupported-source selection failures reject the promise) nor fires
    // again — the replay would hang open until Skip. load() restarts
    // resource selection from the assigned src and clears the error state,
    // synchronously in the same click stack as the play() below.
    if (media.error != null) {
      media.load();
    }
    let resolveFn: ((result: OpeningResult) => void) | undefined;
    const promise = new Promise<OpeningResult>((resolve) => {
      resolveFn = resolve;
    });
    pending = {
      request,
      promise,
      resolve: resolveFn!,
      finished: false,
      errorAtPlay: media.error,
      markSeen: options?.markSeen === true,
    };
    activeRequest = request;
    elapsed = 0;
    // A replay of already-preloaded media (or any later watch) may have its
    // metadata loaded: keep the known duration instead of flashing 00:00 as
    // the total for the whole playback.
    duration =
      media.readyState >= HTMLMediaElement.HAVE_METADATA &&
      Number.isFinite(media.duration)
        ? media.duration
        : 0;
    // Replays after a previous watch restart from the beginning; before
    // metadata there is nothing to rewind.
    if (media.readyState >= HTMLMediaElement.HAVE_METADATA) {
      media.currentTime = 0;
    }
    // Focus skip after the render tick regardless of the play promise: a
    // loading stall must still leave the overlay keyboard-reachable.
    focusSkipAfterTick(request);
    media.play().catch((error: unknown) => {
      // Fail open: autoplay refusal is a terminal state for this request.
      // A rejection landing after the request already finished (skip, newer
      // request, teardown) is stale — settle it silently.
      if (pending && pending.request === request && !pending.finished) {
        console.warn(
          `[Opening] ${chapterId}.mp4 playback was refused (${error instanceof Error ? error.name : String(error)}); continuing without it`,
        );
      }
      finishRequest(request);
    });
    return promise;
  }

  function focusSkipAfterTick(request: number): void {
    void tick().then(() => {
      if (pending && pending.request === request && !pending.finished) {
        skipButton?.focus();
      }
    });
  }

  function handleLetterboxClick(event: MouseEvent): void {
    if (event.target instanceof HTMLElement && event.target.closest("button")) {
      return;
    }
    overlayRoot?.focus();
  }

  // Held Enter/Space on a focused skip button auto-repeats once the key
  // initially activated on New Game / the replay entry; swallow repeats so
  // playback cannot be instantly skipped, and leave fresh activation to the
  // browser's native button behavior.
  function handleSkipKeydown(event: KeyboardEvent): void {
    if (event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
  }

  /**
   * Tab cycle inside the overlay, called from the title window's existing
   * capture keydown (+page.svelte) while a request is active — the design
   * keeps a single title key routing; no extra listener of this component.
   */
  export function handleTab(event: KeyboardEvent): void {
    if (activeRequest === null) return;
    trapDialogTabKey(event, overlayRoot, { stopPropagation: true });
  }

  function handleLoadedMetadata(): void {
    const media = video;
    if (!media) return;
    duration = Number.isFinite(media.duration) ? media.duration : 0;
  }

  function handleTimeUpdate(): void {
    const media = video;
    if (!media) return;
    elapsed = media.currentTime;
  }

  function handleEnded(): void {
    const media = video;
    // Only an `ended` that still describes the current media state may
    // finish the request: a queued event from a skipped replay (media
    // replayed from 0, ended flag cleared) arrives with ended === false.
    if (!media || !media.ended) return;
    if (pending) finishRequest(pending.request);
  }

  function handleError(): void {
    const media = video;
    // Real browsers set media.error before firing `error`; a stale dispatch
    // without that state (e.g. from a skipped replay) is not a failure of
    // the current request. (`== null` also covers jsdom, which leaves the
    // property undefined instead of null.)
    if (!media || media.error == null) return;
    // The error must also be newer than the pending request: a replayed
    // element keeps the previous session's MediaError, so an error event
    // queued from that session carries the object this request started with.
    // Browsers create a fresh MediaError per failure, so identity is the
    // discriminator between a stale dispatch and a genuine failure.
    if (pending && media.error !== pending.errorAtPlay) {
      // Fail open: a missing/corrupt/unsupported file ends the request
      // exactly like a skip, and the owner stays on its current flow.
      finishRequest(pending.request);
      console.warn(
        `[Opening] ${chapterId}.mp4 failed to play; continuing without it`,
      );
    }
  }

  onDestroy(() => {
    // Invalidate the active request and settle its promise as aborted
    // without writing any seen state or continuing a start flow (the owner
    // decides what an aborted request means).
    if (pending && !pending.finished) {
      pending.finished = true;
      pending.resolve("aborted");
      pending = null;
    }
    activeRequest = null;
    const media = video;
    if (media) {
      media.pause();
      media.removeAttribute("src");
      media.load();
    }
    sourceUrl = null;
  });
</script>

<!-- Letterbox clicks only move mouse focus; keyboard focus is already owned
     by the explicit Tab trap and Skip/Esc controls. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div
  class="opening-overlay"
  class:active={activeRequest !== null}
  hidden={activeRequest === null}
  bind:this={overlayRoot}
  tabindex="-1"
  role="dialog"
  aria-modal="true"
  aria-label="開場動畫"
  onclick={handleLetterboxClick}
>
  <div class="opening-stage">
    <!-- Pre-mounted outside the active block: the source must exist and be
         playable before the trusted click arrives. -->
    <video
      class="opening-video"
      bind:this={video}
      preload="auto"
      playsinline
      onloadedmetadata={handleLoadedMetadata}
      ontimeupdate={handleTimeUpdate}
      onended={handleEnded}
      onerror={handleError}
    ></video>

    {#if activeRequest !== null}
      <div class="opening-progress">
        <div
          class="opening-progress-fill"
          style:width={`${progress * 100}%`}
        ></div>
      </div>
    {/if}
  </div>

  {#if activeRequest !== null}
    <p class="opening-status">
      OPENING · {formatTime(elapsed)} / {formatTime(duration)}
    </p>
    <button
      class="opening-skip"
      type="button"
      bind:this={skipButton}
      onclick={() => finish()}
      onkeydown={handleSkipKeydown}
    >
      <span class="opening-skip-zh">跳過</span>
      <span class="opening-skip-en">SKIP ▸▸</span>
      <span class="opening-skip-key">ESC</span>
    </button>
  {/if}
</div>

<style>
  .opening-overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: none;
    background: #000;
    color: var(--bone);
    font-family: var(--mono);
    /* Focusable root (letterbox clicks) without joining Tab order. */
    outline: none;
  }
  .opening-overlay.active {
    display: block;
  }

  /* Centered uncropped 16:9: the stage uses the full viewport on 16:9
     screens and letterboxes only narrower windows. */
  .opening-stage {
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(100vw, calc(100vh * 16 / 9));
    aspect-ratio: 16 / 9;
    transform: translate(-50%, -50%);
  }
  .opening-video {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #000;
  }

  /* 2px line along the video's lower edge, constrained to the video width:
     crimson fill over a faint neutral track. */
  .opening-progress {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 2px;
    background: rgba(236, 228, 207, 0.12);
  }
  .opening-progress-fill {
    height: 100%;
    background: var(--crimson);
  }

  .opening-status {
    position: absolute;
    left: 24px;
    bottom: 26px;
    margin: 0;
    font-size: 10px;
    letter-spacing: 0.14em;
    color: var(--bone-dim);
    text-transform: uppercase;
  }

  .opening-skip {
    position: absolute;
    right: 24px;
    bottom: 22px;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 9px 12px 8px 14px;
    background: rgba(7, 7, 13, 0.72);
    color: var(--bone);
    border: 1px solid var(--rule-strong);
    font-family: var(--mono);
    cursor: pointer;
    outline: none;
    /* Reference footprint 160×36 with top-right and bottom-left cuts. */
    clip-path: polygon(
      0 0,
      calc(100% - 10px) 0,
      100% 10px,
      100% 100%,
      10px 100%,
      0 calc(100% - 10px)
    );
  }
  .opening-skip:focus-visible {
    border-color: var(--crimson);
  }
  .opening-skip-zh {
    font-family: var(--body-jp);
    font-weight: 700;
    font-size: 14px;
    line-height: 1;
    letter-spacing: 0.07em;
  }
  .opening-skip-en {
    font-size: 10px;
    line-height: 1;
    letter-spacing: 0.12em;
  }
  .opening-skip-key {
    font-size: 10px;
    line-height: 1;
    letter-spacing: 0.14em;
    padding: 3px 4px 2px;
    border: 1px solid var(--rule-strong);
    color: var(--bone-dim);
  }
</style>
