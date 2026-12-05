# HPA-706 — Height-bounded Analysis Workbench implementation plan

- Ticket: [HPA-706](https://linear.app/cwchanap/issue/HPA-706/analysis-boards-need-scrolling-between-picking-a-card-and-placing-it)
- Design: [updated board design and wireframes](../specs/2026-12-04-hpa-706-compact-analysis-boards-design.md)
- Baseline: main `cf200945d74a6a4399ec12117ebbe73d1be1c3bc`.
- Delivery: **one PR for this ticket** (continue this draft). No production changes in this planning revision; no new assets.

## Task 1 — Reproduce and pin the regression using existing E2E

Files: `apps/game/e2e-tauri/helpers.ts`, `production-journey.e2e.ts`; existing `analysis-beat85.e2e.ts` and smoke callers.

- [ ] Read AGENTS.md and HPA-621 geometry contracts. The existing journey starts at >=1280×720 (`production-journey.e2e.ts:4184–4187`) and restores that viewport after compact-only segments; it is NOT an 800×600 journey today. Use existing `analysisStep` for the eight case boards; no new checkpoint, per-board replay, runner or suite.
- [ ] Scope the existing analysis steps to measured 800×600 using `ensureMinimumWindowViewport()` + `observedCssViewport()`; assert both dimensions exactly, and restore the ordinary journey viewport after the board/scene in a finally path. Do not resize during a gesture or per card. Keep other journey segments and the separate prologue tutorial unchanged.
- [ ] Consolidate the duplicated pointer transport into existing `dragAnalysisCardSynthetic` in helpers.ts and reuse it in the journey, smoke and Beat 8.5. Preserve the journey's source/target diagnostics, actual hit-testing and authoritative draft assertions; no W3C or OS-global fallback. Capture the baseline geometry at 800×600 and once at representative wide/short 1280×720 (people_board before the compact step if practical). The original report didn't identify the clipped board; measure clipping ancestors, card height, horizontal overflow and destination visibility in empty/partial/populated drafts before changing styles.
- [ ] Replace implicit target `scrollIntoView` with explicit pre-gesture setup and assertions. For normal pool placement, scroll only the source list to make the complete card visible; do not scroll the destination or workspace. For an explicit order before-gutter test, position the timeline list first, then make the source visible before picking it up; if both are not simultaneously visible, fail the geometry check, not the transport. Use the dock surface as the canonical classify test destination (prefer its explicit selector when both group panel and dock share an ID); the old markup can be measured as a baseline with its group target. Verify both bounding rects fit inside viewport and all clipping ancestors, source center hits the intended card and destination center resolves the intended semantic target. Fail if source is disabled or not actually hit-testable. Record outer workspace overflow (`scrollHeight <= clientHeight` and no horizontal overflow, allowing only pixel-rounding tolerance), scroll offsets of both panes/outer workspace and hit points at pickup/move/release; no hidden scroll before placement. Normal destination-list focus scrolling after the committed mutation is allowed. Keep meaningful diagnostic output rather than silently skipping failed gestures.
- [ ] Demonstrate the regression against the current UI using the existing focused Beat 8.5 run and the existing journey as needed to reach `people_board` / `route_board`. Preserve baseline screenshots/geometry in artifacts, including failures. Do not invent reproduction results if a runtime blocker prevents a measurement. The fixes below must address the observed clipping, not just a guessed cause.

## Task 2 — Bound the shell and keep one responsive DOM

Files: `apps/game/src/lib/components/analysis/AnalysisWorkbench.svelte`, `AnalysisCard.svelte` and existing component tests; `ThresholdBoard.svelte` only if needed.

- [ ] Change the rail grid track to `clamp(152px, 20vw, 248px)`. Keep 960px centered frame, current pane ratios and visual identity; at 1280px the rail is still 248px. Extend the existing max-height 760px density rules as needed. No separate width-band layout, matchMedia listener or duplicate markup.
- [ ] Classify/order get finite-height board content and a non-scrolling workspace, at all supported desktop sizes. Propagate min-height/min-width zero through the actual grid/flex boundaries. Threshold keeps its existing workspace scrolling. Header/footer, hints, rejection, progress, menu and navigation remain reachable, without covering content; don't change the <=720 fallback or make it a packaged acceptance gate.
- [ ] Fix card clipping based on measured cause; wrap labels/descriptions/badges, reduce spacing rather than text size, keep every real card reachable and fully visible. No fixed heights hiding evidence. Use existing focus-visible border/background cues or an inset focus treatment if necessary (`clip-path` clips offset outlines on cards and classify controls); don't reserve pane padding for an invisible external outline.

## Task 3 — Move existing placement controls, not puzzle logic

Files: `ClassifyBoard.svelte`, `OrderBoard.svelte`, their existing tests; shared CSS only if it removes real duplication.

- [ ] Classify: move the one existing assign-button loop to a fixed two-column dock above an independently scrolling group/detail list. Preserve button names, action handlers, group descriptions, disabled/pending/read-only guards and return-to-unassigned. Dock targets and group panels may share the same semantic target ID; preserve explicit hit-testable dock surfaces before selection (wrap disabled buttons in the target surface if needed). One button per group, no duplicate focus keys. Independent pool scroll. Verify all four longest real labels wrap and stay visible even with populated groups.
- [ ] Order: independent pending/timeline list scrolling, one `order:end` gutter moved outside the timeline list to a pinned row (no overlap), existing per-card add, move, remove and before-gutters unchanged. Keep fixed anchors, return-to-pool and invalid drop behavior. A distant within-list reorder can use existing move controls; no new operation or autoscroll.
- [ ] Preserve `AnalysisCard` pointer capture/re-hit-test/cancel, Workbench token fencing and whole-draft callback, existing focus-key restoration, native buttons and announcements. No resize-specific state, new save data, Rust, compiler or draft-module changes.
- [ ] Extend existing component tests for moved dock structure, select/assign including keyboard Enter/Space, group-to-group and return, pending/read-only/invalid behavior, order add/move/remove and fixed anchors. Retain the existing keyboard user-event tests and focus-owner assertions, adding coverage only where missing. Actual pane geometry belongs in packaged E2E, not jsdom.

## Task 4 — Verify via the existing packaged suites and MCP

- [ ] Run the same journey from Task 1 after the fix. Its existing `analysisStep` solves all eight case boards and checks authoritative draft progression. The shared helper must pass its no-scroll/visible-source-and-destination assertion for each placement. For `people_board`, check all four dock targets at first and populated state, first/last pool card reachability and no clipping; for `route_board` and `local_event_sequence`, check the pinned end gutter before/after placements. Reuse existing Beat 8.5 before-gutter, reorder, return-to-pool, wrong-answer/retry and save/Continue coverage; component tests cover keyboard actions not exercised organically. Avoid new per-board end-to-end tests.
- [ ] Capture actual PNG + measured JSON via `captureMockupViewport({ name, requested: { width: 800, height: 600 }, outputDirectory })` at the existing board steps before interactions (and populated worst cases before submit), using the existing run artifact directory and unique scene/board names. The helper requests at least the target by default and may resize; assert observed width AND height exactly 800×600 and keep captures outside gestures. Preserve Beat 8.5 1280×720 screenshots/geometry and existing rail/frame/ratio assertions. Compare screenshot layout against the updated spec wireframes and retained HPA-621 visual identity; the old per-group button and end-gutter position are intentionally superseded at all sizes. Confirm readable full labels, visible focus cue, reachable footer/dock, distinct panes and no clipping. Don't require 720px-or-narrower packaged layout: configured minimum is 800×600.
- [ ] Keyboard: existing/extended component user-event coverage for select/assign/add/move/remove/submit; use actual packaged DOM focus and scroll geometry to confirm focus is visible and does not move the outer workspace. Do not pretend synthetic events establish trusted native keyboard traversal. AGENTS.md XTEST permission is limited to named unrelated scenarios: no Analysis XTEST or new OS permission. Existing manual full run may use its existing opt-in for already authorized checks only.
- [ ] MCP-enabled agent performs end-to-end acceptance on a single supported platform by orchestrating the packaged test runs and inspecting actual screenshot/geometry artifacts via available MCP tools. A live app-scoped MCP surface may supplement the same evidence, but no dependency on a specific Tauri MCP server and no duplicate walkthrough/test harness. If the agent cannot inspect evidence, disclose acceptance as unverified. No human acceptance, separate native platform test or new mandatory trusted-input proof.

### Commands

Use repository-pinned Bun and run the existing focused checks and packaged build:

```sh
bun run --cwd apps/game test src/lib/components/analysis/AnalysisWorkbench.test.ts src/lib/components/analysis/AnalysisCard.test.ts src/lib/components/analysis/ClassifyBoard.test.ts src/lib/components/analysis/OrderBoard.test.ts src/lib/components/analysis/ThresholdBoard.test.ts
bun run --cwd apps/game check
bun run --cwd apps/game check:e2e
bun run lint:all
bun run --cwd apps/game test:e2e:smoke
node apps/game/scripts/run-save-e2e.mjs --suite analysis-beat85
```

Smoke builds the packaged e2e binary and tests partial Analysis draft save/Continue at the wide viewport; it is not sufficient for HPA-706. Run the focused `analysis-beat85` command on that fresh binary in the repository's supported display environment. Before merge, run the existing manual **E2E Full** workflow once on this branch (includes `production-journey`, the all-eight-board 800×600 regression). Normal PR CI stays unchanged; no new job or expanded smoke replay. Attach the actual run-result, screenshot/geometry evidence and concise acceptance matrix to this PR; do not commit generated binary artifacts.

## Done when

- [ ] All eight case boards pass the shared visibility/no-scroll placement check at measured 800×600, including 9-card/4-group people_board and 6-card route_board; largest cards are fully reachable.
- [ ] Existing keyboard behavior, focus/scroll geometry, correctness, save/Continue and wide geometry regressions pass; no unverified native input claimed as proof.
- [ ] MCP agent has checked packaged E2E results and visual parity at 800×600 and representative 1280×720, against the revised design; one platform is sufficient.
- [ ] One PR contains the design, implementation, tests and verification summary; no unrelated art/audio/story/engine work.

## Planning limitations

The clipping scene and actual measured geometry are still unverified; Task 1 is the reproduction gate. The single layout, clamped rail, height-density rules and moved controls are proposed design decisions. Reviewer estimates of the wide/short failure must be measured, not reported as observed. No code or runtime changes have been made in the planning revision.
