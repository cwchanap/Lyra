# HPA-274 — Chapter Opening Anime Player: Implementation Plan

> Draft / planning only; revised after [design review F1–F6](https://github.com/cwchanap/Lyra/pull/142#pullrequestreview-6104128917). No implementation or acceptance has been run. [Design](../specs/2026-11-28-hpa-274-chapter-opening-anime-design.md) · [Linear HPA-274](https://linear.app/cwchanap/issue/HPA-274/play-a-skippable-intro-anime-when-each-chapter-starts-chapter-1-first).
>
> All three tasks are commits on the **same draft PR #142**. HPA-268 owns the final music and MP4 replacement. Chapter 2+ organic rollover is deferred until there is a real later opening asset; see design §6. No gameplay overlay, engine or save changes.

## Task 1 — Real replay slice + packaged Mac feasibility gate

- [ ] Add tracked deterministic 6–8s ffmpeg test pattern/quiet tone at `apps/game/src-tauri/resources/openings/chapter_1.mp4`, H.264 High/AAC/yuv420p, 16:9, faststart. Record generation command and ffprobe results. No creative assets, extra stems or static duplication.
- [ ] Enable Cargo protocol-asset feature (lockfile as required), bundle glob and narrowly scoped enabled assetProtocol. Inspect pinned Tauri config schema. Resolve the fixed allowlisted path via resolveResource + convertFileSrc. Confirm ordinary Tauri dev and actual bundled Mac resource paths; no Vite fallback or target-e2e copy changes.
- [ ] Extend `packages/scripts/compile-scenes/config-check.ts` to require the resource glob, enabled protocol and narrow scope. Test valid configuration and missing/incorrect wiring with fixture tests. Create `apps/game/src/lib/opening/opening.ts` containing the single allowlist and resolver. Add game Vitest asserting exact MP4 file set matches the allowlist (including nonempty expected files); missing, misnamed or unlisted file fails. No second hardcoded chapter list in tests. This is config validation plus unit coverage, not a new compiler pipeline.
- [ ] Create `ChapterOpening.svelte` and the real footer replay entry in `MainMenu.svelte` / `+page.svelte`. Pre-mount video and resolve/assign source on mount. Call play synchronously from trusted click, before awaiting its promise. No queued playback if URL unavailable. Add elapsed/duration, progress and Skip/ESC, one request counter and idempotent finish for end, skip, error and rejected play. Keep this slice as production code. No timeout/watchdog; Skip works even during loading or silent stalls.
- [ ] Use titleLayerOpen + openingActive, existing handleTitleWindowKeydown first Esc branch, and trapDialogTabKey. Focus Skip, consume repeat/reentrant input, return focus to replay. Keep main menu card order; include replay as last keyboard-reachable action. Reuse the existing audio runtime gameComplete stop-voice/stop-loops path, suspend synchronously before play and gate GameplayAudio sync/unlock during playback. Use existing muted/BGM volume; restore menu BGM on exit.
- [ ] Implement the attached playback mockup (at 800×600, video 800×450 centered, 75px black bars, 2px crimson progress at lower video edge, elapsed lower-left, clipped-corner skip at lower-right). Replace only footer-center with the attached replay button. No native chrome or click-to-start card.
- [ ] **Blocking release gate:** MCP-accessible Mac terminal/computer driver runs `bun run build:tauri` with VITE_E2E unset and trusted click on the real replay button in the bundled WKWebView. Assert metadata/dimensions and advancing time, seek to a different currentTime and observe continued progress. Require positive delta of webkitAudioDecodedByteCount at muted=false, volume>0 and progressing playback when available, or automated audio-output capture with muted baseline otherwise. Record which evidence was used (decoded bytes are a proxy, not direct speaker output). For seek/audio diagnostics, temporarily instrument the same release-configured player if necessary, without throwaway UI, new runtime protocol or production debug bridge. Remove instrumentation before final acceptance. A video track alone, Vite playback or owner listening is not a pass. If neither audio check is available, actual Mac runner is unavailable or release playback/seek fails, document the blocker, keep Draft, and stop before Task 2. The ticket's custom Range fallback requires a scope decision, not speculative implementation.

## Task 2 — First New Game, seen state and regression tests

- [ ] Finish opening.ts with per-installation seen set following `state/story-clearance.ts` injected StorageLike/warn-once pattern and simple shouldAutoPlay predicate. Missing/unreadable storage uses in-memory state. New Game with no ready URL immediately proceeds without consuming seen; resolution failures log and are nonblocking. End, explicit skip or terminal media failure after an attempted playback consumes seen for automatic entry; manual replay never does. No timers, migrations, readiness locks, new store or request module.
- [ ] Integrate existing `handleStartGame` in +page.svelte: synchronous eligible play, await completion, then existing startPersistedGame once. Guard double click/reentrancy across the handoff; preserve newGameFailure, retry and startGameWithoutSaving semantics. Replay never creates/loads a save. Teardown cannot invoke a continuation on a destroyed route. Keep the existing gameplay branch untouched (no game-client rollover hook, GameShell, DialogueBox, acquisition or thumbnail work).
- [ ] Gate both automatic playback and explicit replay in VITE_E2E (skip resolver and seen writes; omit replay callback and retain ordinary footer fallback). No changes to build-e2e.mjs or E2E resource lookup; packaged smoke does not cover replay.
- [ ] Focused unit/component tests: allowlist↔file set and config guard from Task 1; seen persistence/relaunch, malformed or denied storage, ready/pending/failed resolver, manual replay independent of seen, E2E bypass without write; video ended, Esc, button/focused Enter, skip while loading, missing/corrupt media error and rejected play, duplicate events/late callbacks, teardown, duration zero/NaN, mute/volume, title focus and audio stop/resume. Test the actual route or its existing harness with non-E2E opening behavior enabled: New Game starts once after finish, seen path bypasses, recovery flow unchanged; Continue, manual load and scene jump do not call the player or write seen. No fake future chapter rollover or production test assets. jsdom mocks media events; do not describe them as playback proof.

## Task 3 — MCP E2E and closeout

Use MCP-accessible terminal/computer driver on the same Mac release platform as Task 1. Release lacks the debug-only Tauri MCP bridge and VITE_E2E skips the opening. Do not enable the bridge in production or treat a synthetic JS click as a trusted gesture. The existing packaged WDIO smoke via MCP terminal is a regression gate, not feature playback proof. No separate native platform matrix, new runner or human acceptance gate.

| Release scenario | Observable result |
| --- | --- |
| Clean first New Game, trusted click, natural end | Video advances, automated audio evidence from Task 1 on same media/player contract; unchanged KAGAMI opening follows once without extra click. |
| Second New Game / relaunch in same isolated profile | No automatic intro; chapter opens normally. |
| Esc and 跳過 (replay exercises both on the real player; exercise first-start continuation on one fresh profile) | Dismiss immediately, no leaked input to title or next scene, exactly one start when invoked from New Game. |
| Explicit replay after seen | Works, returns to title/footer focus, no game creation. |
| Continue | Resumes saved scene without intro. |

Use an isolated test profile, not existing player saves. Component/route tests cover missing/broken/unsupported media, mute/gain, readiness, late callbacks, load/jump and non-E2E exclusions; no disposable corrupt bundle matrix. If the final integration changes the proven media/audio path, repeat the automated audio/seek observation. Do not count Task 1 evidence from an incompatible slice.

**Visual parity:** through MCP capture the actual opening playback and main menu at 800×600 CSS content viewport. Compare the two screenshots against the Linear HTML attachments (Intro playback mockup and Main menu replay button mockup). Record actual match/differences: centered uncropped 16:9 with 75px letterbox, thin progress line, lower-left timer, lower-right readable Skip/ESC; footer button centered with Traditional Chinese label and OPENING subtitle, no other layout changes, no optional start card. Ignore differing placeholder frame/rain and mockup's incidental dev error. No pixel-diff harness or human/subjective approval step. Keep captures/logs outside git.

- [ ] `bun run scenes:compile`, `bun run check`, `bun run test`, `bun run lint:all`, `bun run --cwd apps/game test:e2e:smoke` (or existing build + smoke runner) pass. Record actual commands/exit codes, release commit, MCP scenario results and the two screenshots/comparison. Any unavailable gate remains explicitly unverified, not silently passed.
- [ ] Review tracked files: docs, title/player/audio implementation, config check, tests and deterministic placeholder only. No real video/music production, generated screenshots, story changes or new Rust gameplay logic. Keep the same PR Draft until evidence is recorded. HPA-268 replaces the placeholder in its separately scoped asset PR after merge.

## Review decisions

| Finding | Disposition |
| --- | --- |
| F1 | Accepted — Chapter 1 title-only; future rollover is deferred explicitly, with existing onApplied seam named in design §6. |
| F2 | Accepted — checkTauriConfig and exact allowlist/file-set Vitest fail loudly before shipping broken packaging. |
| F3 | Accepted — no resolve timer or stall watchdog; pending URL does not consume seen, Skip is always available. |
| F4 | Accepted — one resource path, no dev Vite fallback, no E2E copying/replay gate. |
| F5 | Accepted — opening.ts + ChapterOpening.svelte, existing title modal/focus/audio owners. |
| F6 | Accepted with constraints — real replay slice first, reduced release scenarios; automated audio evidence (no owner listening fallback), two MCP mockup screenshot comparisons retained (no pixel-diff framework). |

Release feasibility is still unverified. Later-chapter automatic playback is not delivered by this PR; enable it only with a real later opening in a future task.
