# HPA-706 — Compact Analysis Workbench at 800×600

- Linear: [HPA-706](https://linear.app/cwchanap/issue/HPA-706/analysis-boards-need-scrolling-between-picking-a-card-and-placing-it)
- Baseline: `main` at `cf200945d74a6a4399ec12117ebbe73d1be1c3bc`
- Status: proposed, not implemented or visually verified.
- Companion: [implementation plan](../plans/2026-12-04-hpa-706-compact-analysis-boards-implementation-plan.md)

## 1. Problem and outcome

At the default 800×600 gameplay viewport, the player must scroll between choosing a card and placing it, and a pool can clip cards. The original UAT did not record exactly which board was affected. Do not assume the Chapter 1 second board was the only failure. All boards already complete and reject wrong answers correctly. Fix the presentation, not the puzzles.

The desired interaction is **find a card → select or drag it → place it without scrolling the whole workspace**. Scrolling *within* a list to find a card before selection or inspect already-placed cards is acceptable; scrolling between a selected card and its destination is not. The pool need not show every card simultaneously, but every card must be reachable, readable and fully visible at a reachable scroll offset, with no horizontal cropping.

## 2. Main audit

- `apps/game/src/lib/components/analysis/AnalysisWorkbench.svelte`: workbench grid is 248px + remaining width (lines 755–767), board region is header / workspace / footer (1105–1110), content frame caps at 960px (1113–1118), and workspace is the shared `overflow: auto` container (1227–1232). Existing height rule reduces padding, not the column widths or shared scrolling (1376+).
- `ClassifyBoard.svelte`: 1:1.4 columns, unbounded stacked groups, assign buttons below each group's cards, pool/group overflow hidden and clipped corners (188–285, 315–330, 468+). As groups fill, the assignment control moves down. This is a code-supported candidate cause; actual clipping/geometry must be reproduced before implementation.
- `OrderBoard.svelte`: 1.3:1 columns, stacked timeline and pending cards with hidden overflow on panels (212–326, 360–376); the bottom insertion target moves as cards are added. The existing per-card add/move/remove and drag-to-gutter affordances already provide correct draft operations.
- `AnalysisCard.svelte`: variable-length body, badges and padding (284–408); current narrow breakpoint is <=720px. Pointer capture resolves actual hit-tested drop targets again on release. Do not replace drag handling.
- `ThresholdBoard.svelte`: no separate placement destination; retain existing selection behavior and verify it remains usable.
- `AnalysisWorkbench.svelte` retains token fencing, authoritative draft commits and focus restoration by `data-analysis-focus-key` (262–285); use those seams. Existing HPA-621 design and 1280×720 geometry tests are the wide-layout contract; HPA-852 compact gameplay work is already done and is not reopened.

### Real content coverage

Counted authored cards/groups in the four production Analysis scene files on the pinned baseline. Numbers are total authored cards, not necessarily currently available.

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

Prefer CSS sizing and bounded scroll panes to scale transforms, clipping, or a new board interaction model. Compact mode applies at desktop CSS viewport widths 721–1000px (initial chosen range; verify with measured 800×600 CSS viewport); preserve current <=720px stack and >=1001px desktop design. Use existing theme tokens, card content, board navigation, hint, submit, menu and feedback. No new art.

- Workbench: compact rail (~152–164px), denser header/footer/padding, keep all navigation and progress reachable. Board frame fills the available workspace with a finite block size; `min-height: 0` / `min-width: 0` at the correct grid boundaries, no parent scrolling between pool and destinations. Header, footer and rail may adapt to long copy without covering the cards; keep rejection/hint reachable and avoid nested competing scrolling. Threshold and narrow/large layouts keep existing sensible workspace scroll.
- Classify: two side-by-side panes. Left = unassigned pool with a pinned heading and independent vertical list. Right = fixed destination controls (2×2 grid for up to four authored groups; wrap the full labels), then independently scrollable assigned-group details, including group descriptions, cards, removal. The compact destination buttons are also drag targets using existing group IDs. Preserve a visible unassigned drop target and the existing select/assign/remove and group-to-group paths. No answer hint or additional evidence. Keep the compact dock visible even after a group fills. Existing desktop group presentation is unchanged. No duplicate active drop targets, focus keys or semantic controls; use the same action handlers and a single responsive layout decision if conditional markup is needed.
- Order: retain timeline-left/pool-right. Give both lists independent vertical scrolling; pin a visible end-of-timeline insertion affordance (reuse `order:end` and existing operation), keep the inline `加入時間線` action directly beside each pool card. To drag before a specific card, position the timeline list before picking up a pool card; the pool stays visible and stationary. No scrolling during a pick/place gesture. Keep the existing move/remove controls, fixed prefix, all legal before-gutters and pending-pool drop target. Do not invent a new ordering algorithm or expose correct order.
- Card sizing: compact padding/gaps and wrap long labels, descriptions and badges; reserve focus/hover clearance. Remove clipping from actual scroll/content boundaries (decorative corner treatment may stay if it does not clip meaningful content). No font shrink-to-fit, ellipsis hiding evidence, fixed card height, pagination, drag autoscroll, or virtualized list.
- Focus: keep native keyboard buttons, existing restoration keys, live regions, disabled/pending/read-only semantics and invalid-drop feedback. Focusing a moved card can scroll its own list, never the outer workspace; ensure focus is visible and does not move the opposite pane. If resizing changes compact markup, keep board/draft state and restore a valid focus target. Do not store transient scroll or selection in saves.

### Compact wireframe (design reference, 800×600)

Schematic drawn before layout implementation because the ticket requires a mockup for a non-sizing change. Dimensions indicative; actual screenshots must preserve full labels and card visibility. Use the existing Lyra colors/typography and visual identity, not new illustrations.

```text
┌────────────────┬─────────────────────────────────────────────────────┐
│ CASE / 本案分析 │ Board 3 / 3 · 分類 · 人物板                 [選單]  │
│ 分析工作台     │ 問題文字（可換行，不遮住卡片）                      │
│ ────────────── ├──────────────────────┬──────────────────────────────┤
│ [視線板]       │ 待分類 (9)           │ 放入分組 — 固定可見           │
│ [畫面板]       │ ┌──────────────────┐ │ ┌─────────────┬────────────┐ │
│ [人物板]       │ │ 卡片名稱          │ │ │ 入口與控制  │ 她要離開…  │ │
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

- At measured 800×600 CSS viewport, every production classify/order board listed above works; worst case people_board supports selection from first and last pool cards then placement into any of four visible groups without intervening workspace/pane scroll, even with populated groups; card text and keyboard focus are visible, no horizontal clipping.
- Route board and Chapter 1 order board: first/last pending card plus direct add, drag to visible before/end targets, moving/removing and returning cards; no intervening scroll for each demonstrated placement; fixed anchors remain protected. Threshold board still selects/submits normally.
- Keyboard-only Tab / Enter / Space placement, move/remove, submit and rejected/retry path work, with visible focus, no keyboard trap and no synthetic click counted as keyboard coverage. Completed/locked/read-only/unavailable and pending state remain safe. Existing draft save/continue and final solution progression pass.
- MCP-controlled single-platform packaged game walkthrough (Linux/Xvfb or another supported platform), screenshots at 800×600 before/after for largest classify, largest order, Chapter 1 board 2 and threshold. Compare against this compact wireframe (full labels, fixed destination controls, independent panes, no overlap) and existing repository wide mockup/1280×720 geometry contract. Include measured visibility and scroll invariants. No human sign-off required; no separate OS/platform gate.
- Regression checks at 1280×720 and <=720px: no visual clipping or lost controls, existing wide contract unchanged. Automated tests and normal repo smoke/CI contract pass.

Risks: exact 800×600 reproduction has not been run in this planning PR; user report did not identify the clipped board conclusively. The proposed compact breakpoint and rail width are implementation choices, not ticket requirements. Existing drag selectors and focus behavior may be affected by moving markup; preserve one canonical target per operation. If MCP UI access cannot be established, report the acceptance item blocked rather than claiming an E2E pass.
