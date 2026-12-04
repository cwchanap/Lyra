<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import {
    disposeGameplayAudio,
    preloadKnownGameplaySfx,
    retryLockedGameplayAudio,
    syncMainMenuAudio,
    syncGameplayAudioMode,
  } from "$lib/audio/gameplay-audio-runtime.svelte";
  import type { Mode } from "$lib/state/types";

  // While the chapter-opening player owns the mix (HPA-274), the owner keeps
  // `suspended` true so this effect neither restarts the menu BGM between
  // video finish and the next sync, nor races the video's audio.
  let {
    mode,
    suspended = false,
  }: { mode: Mode | "mainMenu"; suspended?: boolean } = $props();

  $effect(() => {
    if (suspended) return;
    if (mode === "mainMenu") {
      syncMainMenuAudio();
    } else {
      syncGameplayAudioMode(mode);
    }
  });

  // Browser autoplay policy can reject BGM/BGS startup before the first user
  // gesture. Listen once for the first gesture and re-sync the desired loops.
  // (Design spec: autoplay rejection records a locked state and retries after
  // the next player gesture.) Browsers unlock media for the session after the
  // first gesture, so a single retry arm per mount is sufficient.
  const unlockEvents = ["pointerdown", "keydown"] as const;

  let unlockPreloadAttempted = false;

  function handleUnlockGesture(): void {
    // Warm the low-latency WebAudio decode cache for every mapped SFX on the
    // first gesture. The gesture clears the autoplay lock and is the earliest
    // gesture-adjacent moment to construct the AudioContext; preloading here
    // starts fetch+decode so the first real SFX play hits the buffer cache
    // instead of falling back to HTMLAudioElement while the decode races.
    if (!unlockPreloadAttempted) {
      unlockPreloadAttempted = true;
      preloadKnownGameplaySfx();
    }
    // Only the unlock retry is gated while suspended (the opening player
    // owns the mix). Keep the one-shot listeners armed through suspension:
    // if the normal sync after it is still autoplay-blocked, the next gesture
    // remains able to retry the locked loop instead of having been consumed.
    if (suspended) return;
    for (const event of unlockEvents) {
      window.removeEventListener(event, handleUnlockGesture);
    }
    retryLockedGameplayAudio();
  }

  onMount(() => {
    for (const event of unlockEvents) {
      window.addEventListener(event, handleUnlockGesture);
    }
  });

  onDestroy(() => {
    for (const event of unlockEvents) {
      window.removeEventListener(event, handleUnlockGesture);
    }
    disposeGameplayAudio();
  });
</script>
