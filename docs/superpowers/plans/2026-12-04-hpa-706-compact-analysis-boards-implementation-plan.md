# HPA-706 — Compact Analysis Workbench implementation plan

- Ticket: [HPA-706](https://linear.app/cwchanap/issue/HPA-706/analysis-boards-need-scrolling-between-picking-a-card-and-placing-it)
- Design: [compact board design and wireframes](../specs/2026-12-04-hpa-706-compact-analysis-boards-design.md)
- Baseline: main `cf200945d74a6a4399ec12117ebbe73d1be1c3bc`.
- Delivery: **one PR for this ticket** (continue this draft, do not open implementation sub-PRs). No production changes in the planning commit. No new assets.

## Task 1 — Reproduce and pin the real geometry

- [ ] Use the current packaged test app and existing production scene-entry helpers. Read `AGENTS.md`, HPA-621 geometry contracts, `apps/game/e2e-tauri/analysis-beat85.e2e.ts` and `production-journey.e2e.ts`; follow the repository's actual viewport measurement and trusted input rules. Do not assume window outer dimensions equal CSS viewport.
- [ ] Use `jumpToProductionChapterScene` / `jumpToProductionScene` as appropriate and existing authored-state preparation/board progression to reach Chapter 1 `analysis_scene_8_5`, Ch2 `analysis_scene_13`, `analysis_scene_15`, `analysis_scene_18`. Use the real runtime and legitimate board unlocking, not mock game state or dev-only frontend.
- [ ] At measured 800×600, capture pool/target/scroll-container bounds, client and scroll widths/heights, first/last card and populated group geometry, and actual screenshots. Try classify and order in empty, partial and crowded drafts; identify the clipped card/ancestor and whether text, focus outline, or the entire card is lost. Ticket does not identify board 2 conclusively.
- [ ] Pin a failing geometry/interaction regression on the actual largest classify board (`people_board`: nine cards/four groups), largest order board (`route_board`: six cards), and Ch1 board 2 (`local_event_sequence`). Reuse existing E2E helpers rather than a new suite runner. Avoid a full replay per board; use deterministic production checkpoints where existing harness permits.

## Task 2 — Fit the shell and card content

Files: `apps/game/src/lib/components/analysis/AnalysisWorkbench.svelte`, `AnalysisCard.svelte`, relevant component tests; `ThresholdBoard.svelte` only if needed.

- [ ] Introduce bounded compact workspace geometry in the existing Analysis host; compact width range 721–1000px, keep <=720px stacked and wider layout as-is. Preserve the existing header, footer, rail, hint/feedback and menu controls. If a responsive JS condition is necessary, use one shared media-query decision for markup/styles and dispose its listener; don't create a viewport store.
- [ ] Give placement-board content a finite available height, remove unintended overflow from the outer shared workspace in compact mode only, and propagate min-size constraints through the content frame. Keep threshold and wide/narrow fallback scrolling intact.
- [ ] Reduce compact rail and card padding/gaps; ensure wrapped labels/descriptions/badges, no horizontal overflow or clipping; no font scaling, truncation or evidence changes. Make the scroller actually fit the tallest real card. Keep focus ring and hover behavior visible.
- [ ] Add focused tests for layout mode/markup and preserved board navigation, error, hint, locked and read-only behavior. Actual layout assertions belong in packaged E2E, not jsdom.

## Task 3 — Keep destinations visible on classify and order

Files: `ClassifyBoard.svelte`, `OrderBoard.svelte`, their existing tests, and shared styles only if a small repeated layout rule is useful.

- [ ] Classify: independent scrollable card pool and assigned-group list; fixed compact destination dock with up to four fully labeled destinations. Reuse `assignCard`, `placeCard`, `dropCard`, `removeCard`, existing group IDs and selection; only one active assign/drop target per group. Keep unassigned target reachable. Preserve original desktop group layout and accessible descriptions.
- [ ] Order: independent pending-card and timeline scrolling, pinned end target in compact mode, existing inline add and visible before-gutters. No duplicate `order:end`, no fixed-prefix bypass, no changing `order-draft.ts`. Player can choose the desired timeline position before picking a card, then drag without scrolling; add-to-end remains available from every pool card. Keep move/remove and return-to-pool.
- [ ] Preserve `AnalysisCard` pointer capture/re-hit-test/cancel, Workbench action token and whole-draft callback, focus restoration, live announcements, pending and read-only rules. Do not duplicate authoritative state. Test compact select/assign, wrong group, cross-group/reassign, drag back, invalid drops, add/move/remove and fixed prefix. Verify no duplicate commits or accidental select after drag. On resize, board/draft stays intact and focus is restored to a valid target; no stored scroll state.
- [ ] Retain keyboard controls and focus order; no keyboard trap from independently scrolling lists. Verify focus after moving a card is visible in the destination pane without scrolling the entire workspace.

## Task 4 — Production E2E and visual verification

Extend existing `apps/game/e2e-tauri/analysis-beat85.e2e.ts` and targeted production-journey coverage/helpers as appropriate. Keep existing test suite registry and 1280×720 geometry assertions, use existing production anchors and runtime state checks. Do not introduce a CI job or a second test harness.

- [ ] For each of the eight production boards in the design table, visit at 800×600, prove reachable first/last cards and visible actions. Specifically test `people_board` with empty and populated groups: all four destinations fit without scroll; select a fully visible card after scrolling the pool to its end, verify outer workspace and both panes do not scroll between selection and placement (measure immediately before selection and before placement activation; normal post-commit focus scroll within destination list is allowed). Exercise each destination and a real drag to a visible target. Verify all cards reachable, full text and focus ring visible, no horizontal overflow or clipped meaningful content.
- [ ] For `route_board` and `local_event_sequence`, test add at beginning/end of pending list, drag into an already visible legal before-gutter and pinned end target, move/remove, return to pending; measure no intervening scroll during each pick/place. Preserve fixed prefix and submit a wrong then correct draft. `narrow_request_basis` still selects and submits.
- [ ] Keyboard-only Tab/Enter/Space through pool, destinations, move/remove and submit; verify actual trusted delivery and visible focus. Follow AGENTS.md safe Xvfb trusted-input opt-in and existing helpers where required. Synthetic drag regression remains useful but is not proof of trusted keyboard/real pointer interaction. An inconclusive input path is not a pass.
- [ ] Use MCP to drive the running packaged game on **one supported platform** (prefer existing Linux/Xvfb setup, or supported desktop MCP). Perform actual mouse pick/place and keyboard flow; record actual screenshots at measured 800×600 for largest classify, largest order, Chapter 1 board 2 and threshold before/after; confirm geometry and visual parity with the compact design wireframes, full labels, pinned destinations, distinct panes, visible controls and no overlaps. For 1280×720 compare existing repo Analysis mockup and geometry contract; at <=720 verify stack fallback. Record measured geometry/scroll results and screenshots via the existing artifact path, not committed binary artifacts. If no MCP control or trusted delivery, explicitly report the gate blocked, not passed. No separate native/other-platform acceptance or human approval required.
- [ ] Preserve existing Beat 8.5 partial-draft save/Continue and completion progression, and Chapter 2 board advancement. No changes to story resources or Rust tests expected; existing packaged integration proves runtime behavior.

### Commands

Use repository-pinned Bun; run focused tests before packaged build.

```sh
bun run --cwd apps/game test src/lib/components/analysis/AnalysisWorkbench.test.ts src/lib/components/analysis/AnalysisCard.test.ts src/lib/components/analysis/ClassifyBoard.test.ts src/lib/components/analysis/OrderBoard.test.ts src/lib/components/analysis/ThresholdBoard.test.ts
bun run --cwd apps/game check
bun run --cwd apps/game check:e2e
bun run lint:all
bun run --cwd apps/game test:e2e:smoke
```

For focused local packaged coverage, use existing runner suite IDs (inspect registry); normal CI stays smoke/full only. Run existing relevant production-journey coverage with the repo-documented safe trusted input invocation if required; retain existing CI gate. Do not add an expensive full replay to every PR. Attach run-result, MCP screenshots and concise pass/fail matrix to this PR; no generated screenshots committed.

## Done when

- [ ] All ticket expectations and design acceptance criteria have reproducible evidence, including the 800×600 largest board and keyboard placement.
- [ ] Visual comparison and MCP E2E completed on one platform, with no human acceptance criterion; no unverified input marked passed.
- [ ] Focus, correctness, save/Continue, and wide-layout regression checks pass.
- [ ] One PR contains the spec, implementation, tests and verification summary; no unrelated art/audio/story/engine work.

## Planning limitations

No runtime has been launched in this planning step, so the exact reproduction and compact dimensions remain hypotheses until Task 1. The original report has no attached mockup and the board-2 scene was not recorded; the design includes a proposed wireframe before implementation. No art/SFX work or backend change is needed. No backward compatibility or migration work is in scope.
