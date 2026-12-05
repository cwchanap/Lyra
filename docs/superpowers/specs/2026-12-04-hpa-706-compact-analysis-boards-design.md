# HPA-706 — Compact Analysis Workbench at 800×600

- Linear: [HPA-706](https://linear.app/cwchanap/issue/HPA-706/analysis-boards-need-scrolling-between-picking-a-card-and-placing-it)
- Baseline: `main` at `cf200945d74a6a4399ec12117ebbe73d1be1c3bc`
- Status: proposed, not implemented or visually verified.
- Companion: [implementation plan](../plans/2026-12-04-hpa-706-compact-analysis-boards-implementation-plan.md)

## 1. Problem and outcome

At the default 800×600 gameplay viewport, the player must scroll between choosing a card and placing it, and a pool can clip cards. The original UAT did not record exactly which board was affected. Do not assume the Chapter 1 second board was the only failure. All boards already complete and reject wrong answers correctly. Fix the presentation, not the puzzles.

The desired interaction is **find a card → select or drag it → place it without scrolling between selection and placement**. Scrolling *within* a list to find a card before selection or inspect already-placed cards is acceptable; scrolling between a selected card and its destination is not. The pool need not show every card simultaneously, but every card must be reachable, readable and fully visible at a reachable scroll offset, with no horizontal cropping.

## 2. Main audit

- `apps/game/src/lib/components/analysis/AnalysisWorkbench.svelte`: workbench grid is 248px + remaining width (lines 755–767), board region is header / workspace / footer (1105–1110), content frame caps at 960px (1113–1118), and workspace is the shared `overflow: auto` container (1227–1232). Existing height rule reduces padding, not the column widths or shared scrolling (1376+).
- `ClassifyBoard.svelte`: 1:1.4 columns, unbounded stacked groups, assign buttons below each group's cards, pool/group overflow hidden and clipped corners (188–285, 315–330, 468+). As groups fill, the assignment control moves down. This is a code-supported candidate cause; actual clipping/geometry must be reproduced before implementation.
- `OrderBoard.svelte`: 1.3:1 columns, stacked timeline and pending cards with hidden overflow on panels (212–326, 360–376); the bottom insertion target moves as cards are added. The existing per-card add/move/remove and drag-to-gutter affordances already provide correct draft operations.
- `AnalysisCard.svelte`: variable-length body, badges and padding (284–408); current narrow breakpoint is <=720px. Pointer capture resolves actual hit-tested drop targets again on release. Do not replace drag handling.
- `ThresholdBoard.svelte`: no separate placement destination; retain existing selection behavior and verify it remains usable.
- `AnalysisWorkbench.svelte` retains token fencing, authoritative draft commits and focus restoration by `data-analysis-focus-key` (262–285); use those seams. Existing HPA-621 wide geometry tests remain the contract except the intentionally revised placement-control position; HPA-852 compact gameplay work is already done and is not reopened.

### Existing verification seams

- `production-journey.e2e.ts:4184–4187` explicitly starts at ≥1280×720 via `ensureCaseFileViewport()`, not at the packaged default for the entire journey. Its `analysisStep` already solves all eight case boards. Put the minimum viewport check at those existing steps and restore the normal viewport on exit; do not replay the whole story once per board.
- `production-journey.e2e.ts:2403` and `helpers.ts:1328` both scroll the target into view before dispatching the synthetic pointer gesture. This can displace the source and masks the reported problem: programmatic dispatch can hit a card even when it is not visible. Consolidate the helpers and assert both ends are visible/hit-testable simultaneously before dispatch.
- `smoke.e2e.ts:87–132` already places two cards around save/Continue at the larger viewport, but is not a complete layout gate. The suite registry also contains `analysis-beat85` and `production-journey`. Existing keyboard user-event tests are the supported keyboard behavior regression; AGENTS.md does not authorize XTEST for Analysis boards.
- `tauri.conf.json:16–19` sets the supported minimum window to 800×600. Retain the existing <=720px fallback without a new acceptance target.

### Real content coverage

Counted authored cards/groups in the four case Analysis scene files on the pinned baseline. Numbers are total authored cards, not necessarily currently available. The separate prologue threshold tutorial (`analysis_scene_p1_5`, four cards) is already covered by `completeP1PracticeTutorial`; preserve that flow without creating another suite.

| Scene | Board | Kind | Cards | Groups |
|---|---|---|---:|---:|
| Ch1 analysis_scene_8_5 | evidence_packages | classify | 3 | 2 |
| Ch1 analysis_scene_8_5 | local_event_sequence | order | 4 | — |
| Ch1 analysis_scene_8_5 | narrow_request_basis | threshold | 3 | — |
| Ch2 analysis_scene_13 | sightline_board | classify | 6 | 3 |
| Ch2 analysis_scene_13 | footage_board | classify | 7 | 3 |
| Ch2 analysis_scene_15 | route_board | order | 6 | — |
| Ch2 analysis_scene_15 | return_board | classify | 5 | 2 |
| Ch2 analysis_scene_18 | people_board | classify | 9 | 4 |

The worst classify case is `people_board`, with four destination groups and long Traditional Chinese labels. The worst order case is `route_board`, with six cards. Verify chapter 1 board 2 as reported too.

## 3. Design decision

Use **one height-bounded layout for every supported desktop size**. The root issue is vertical growth, not a width-band issue. Width only controls the available space for wrapping. Keep the existing theme, board navigation, hints, submit, menu and feedback. No JavaScript viewport switch, second markup, media-query listeners or resize-specific focus recovery.

- Workbench: change rail sizing to `clamp(152px, 20vw, 248px)` (160px at 800, 248px at 1280). Retain the 960px centered frame and existing classify 1:1.4 / order 1.3:1 column proportions. Apply bounded placement-board workspace geometry at every supported size, using the actual available height after header and footer. Extend the existing max-height 760px density rules for spacing as needed, not a new width band. Propagate `min-height: 0` / `min-width: 0` through the grid and content frame. Classify/order workspace must not scroll; only the board-local lists scroll. Keep header, footer, hint, rejection, rail and menu usable. Threshold keeps its existing workspace scrolling.
- Classify: move the existing `放入「…」` button loop out of the individual group panels into a fixed dock above the assigned-group list. One button per group, two columns wrapping full labels (up to four groups in current content), with the same accessible names, disabled semantics and `assignCard` callback. The dock is also a visible drop surface; preserve group-panel drop surfaces with the same semantic IDs and the existing unassigned return target. The pointer resolver returns IDs, so multiple surfaces for the same ID are valid; tests must explicitly select the dock target, not the first arbitrary selector match. Keep the dock hit-testable for drag before click-selection (including when the assign button is disabled); a non-disabled wrapper carrying the existing target ID may be used if needed. Highlight all appropriate surfaces for the current drag ID. Left pool and right placed-card/group-description list scroll independently. Preserve removal, group-to-group movement and accessible descriptions. No duplicate action buttons or focus keys.
- Order: retain timeline-left/pool-right, each with its own scrolling list. Move the single `order:end` insertion gutter outside the timeline list into a pinned footer that cannot scroll out of view (normal grid row preferred; no overlapping sticky overlay). Keep the per-card `加入時間線` action adjacent to the card, existing legal before-gutters, move/remove, pending-pool return and fixed prefix. For a specific before-gutter, position the timeline pane before picking up the source card, then scroll only the source pane if necessary. For a distant reorder within one list, existing move controls remain available; do not add autoscroll or a new ordering operation.
- Cards: reproduce the actual clipping ancestor first; adjust wrapping, padding and gaps only as needed. Every authored card can be fully visible at a reachable offset; no horizontal cropping, hidden evidence, font shrink-to-fit, fixed card heights, virtualization or pagination. Decorative clipped corners remain if harmless. `AnalysisCard` and classify assign/remove already clip their own offset outlines with `clip-path`; use their existing visible focus border/background or an inset focus treatment if contrast is insufficient. Do not reserve layout space for an impossible external ring.
- Focus/state: retain native buttons, existing focus restoration and action-token/whole-draft callback, live announcements, invalid-drop feedback, locked/read-only/unavailable/pending guards, and production pointer capture/re-hit-test. A moved card may scroll its own destination list into view *after* the commit; the outer workspace must not move. The single DOM layout preserves board/draft/selection across sizing changes; no new persistence or focus reconciliation logic.

The revised dock and pinned end gutter intentionally supersede the old per-group-button / bottom-of-list placement arrangement **at all supported sizes**, including 1280×720. The wireframes in this spec are the updated placement reference, while HPA-621's existing 1280×720 rail, centered frame, column ratios, visual identity and footer remain the regression contract. Do not require the obsolete button location or create parallel UI mockups.

### Updated placement wireframes (shown at 800×600; same layout at larger sizes)

Schematic drawn before layout implementation because the ticket requires a mockup for a non-sizing change. Dimensions indicative; actual screenshots must preserve full labels and card visibility. Use the existing Lyra colors/typography and visual identity, not new illustrations.

```text
┌────────────────┬─────────────────────────────────────────────────────┐
│ CASE / 本案分析 │ Board 1 / 1 · 分類 · 人物板                 [選單]  │
│ 分析工作台     │ 問題文字（可換行，不遮住卡片）                      │
│ ────────────── ├──────────────────────┬──────────────────────────────┤
│ [人物板]       │ 待分類 (9)           │ 放入分組 — 固定可見           │
│                │ ┌──────────────────┐ │ ┌─────────────┬────────────┐ │
│                │ │ 卡片名稱          │ │ │ 入口與控制  │ 她要離開…  │ │
│                │ │ 完整說明／標籤    │ │ ├─────────────┼────────────┤ │
│                │ └──────────────────┘ │ │ 她自己安排… │ 三枝：可疑…│ │
│                │ ┌──────────────────┐ │ └─────────────┴────────────┘ │
│                │ │ 下一張卡片        │ │ 已分類：分組名稱及說明       │
│                │ │ 完整內容          │ │ ┌────────────────────────┐ │
│                │ └──────────────────┘ │ │ 已放入卡片 / 移除         │ │
│                │ [獨立捲動]       ▐   │ └────────────────────────┘ │
│ 進度           │                   ▐   │ [獨立捲動]                ▐  │
├────────────────┴──────────────────────┴──────────────────────────────┤
│ (回饋 / 提示可見)  [上一板] [下一板]                [比對推論]     │
└──────────────────────────────────────────────────────────────────────┘
```

The ellipses are wireframe abbreviations only, not UI truncation; the real labels wrap. Example navigation labels are schematic, not a proposed change to the authored board rail. Footer actually remains in the board region.

```text
┌────────────────┬─────────────────────────────────────────────────────┐
│ 本案分析 / 導覽 │ Board 1 / 2 · 排序 · 路線板                 [選單]  │
│                ├──────────────────────────┬──────────────────────────┤
│                │ 目前時間線               │ 未加入時間線             │
│                │ 固定位置 / 第一張        │ ┌──────────────────────┐ │
│                │ ── 放置在此 ──          │ │ 卡片名稱、完整說明     │ │
│                │ 已排列事件 / 上移 下移   │ │ [加入時間線]           │ │
│                │ ── 放置在此 ──          │ └──────────────────────┘ │
│                │ [獨立捲動]           ▐   │ [獨立捲動]           ▐   │
│                │ [放入時間線末端] 固定    │                          │
├────────────────┴──────────────────────────┴──────────────────────────┤
│ 回饋 / 提示                                      [比對推論]         │
└──────────────────────────────────────────────────────────────────────┘
```

If measurements show even the densest real card cannot fit the compact pane, adjust shell spacing/pane sizing rather than clipping its text. Do not silently reduce the acceptance target.

## 4. Out of scope

No story/canon edits, card counts or solutions, Rust / IPC / compiler / persistence schema changes, save migration, new art/SFX, fonts or other investigation/interrogation UX fixes (HPA-851/HPA-832). No broad shell redesign. No second PR. Reuse current Svelte components and tests; no new dependencies.

## 5. Acceptance

- At **measured 800×600 CSS viewport**, the existing production journey solves all eight case boards, with its shared drag helper proving the source card and requested destination are both fully visible and hit-testable (intersect the viewport and clipping ancestors). Before pickup, only the source list may scroll to find the card; an order before-gutter may be explicitly positioned first. No hidden target auto-scroll or synthetic dispatch to an off-screen source. Check outer workspace scroll dimensions and actual scroll offsets of both panes during each gesture; post-commit focus scrolling in the destination pane is allowed.
- The largest classify board (`people_board`, nine cards/four groups) has every dock destination visible in empty and populated drafts; the last pool card is reachable without clipping. Largest order board (`route_board`) and Chapter 1 board 2 have a permanently visible end target; before/end, add/move/remove, returning cards and fixed prefix remain correct. Reuse existing Beat 8.5 draft/invalid-drop coverage and component tests for interactions not exercised organically. Threshold and the existing prologue flow remain functional.
- Keyboard behavior: existing/extended Testing Library user-event tests exercise native keyboard select/assign/add/move/remove and submit/retry; verify a visible focus cue and actual destination focus/scroll geometry on the packaged surface using existing DOM focus probes. Do not claim OS-trusted keyboard traversal from synthetic events. No new XTEST authorization, native input hook or per-platform acceptance.
- Visual parity: use the existing capture helper with measured 800×600 screenshots/JSON for the case boards during the existing journey and 1280×720 representative screenshots/geometry from the existing Beat 8.5 suite. Compare against the revised wireframes (full labels, fixed dock/end, distinct panes, reachable controls and no overlaps) and retained HPA-621 visual/geometry contract; old placement positions are intentionally superseded. Require exact dimensions for 800×600 evidence, not merely >=800×600. Keep screenshots in run artifacts. Baseline investigation also measures a wide/short viewport to confirm the diagnosis.
- MCP-based acceptance on one supported platform: an MCP-enabled agent executes/orchestrates the existing packaged E2E and inspects their real screenshot/geometry artifacts against the spec, rather than requiring a separate Tauri MCP server or duplicating the journey with another GUI harness. If an app-scoped MCP can directly inspect the live surface, it can supplement the same run; no new OS-input permissions or human approval. Do not claim MCP acceptance unless the agent has actually verified the run and visual evidence. Normal smoke/CI, focused `analysis-beat85`, and one existing manual E2E Full run (including `production-journey`) pass.

Risks: exact clipping and 1280×720 severity are not reproduced by this planning PR; the original report did not record the clipped board. The proposed sizing and revised placement reference are intentional design decisions. Verify actual source/target visibility and disabled-dock hit-testing rather than assuming duplicate semantic IDs or synthetic dispatch are sufficient. No new MCP-specific runtime dependency or native keyboard proof gate.
