# HPA-1177 Implementation Plan: Rewrite Chapter 1 P0–S10.5 to Story Plan V2.2

- **Linear Issue:** [HPA-1177](https://linear.app/cwchanap/issue/HPA-1177/story-rewrite-chapter-1-p0-s105-to-story-plan-v22)
- **Design Spec:** `docs/superpowers/specs/2026-12-15-hpa-1177-ch1-v22-rewrite-design.md`
- **Target Scope:** Single PR against `main` on branch `jack65786656/hpa-1177-story-rewrite-chapter-1-p0s105-to`.

---

## Single-PR Ordered Implementation Checklist

### Task 1: Baseline Inventory & Voiced-Line Lock
- [ ] Read Notion `"Story Plan V2.2｜五章多結局主線企劃（Active Canon）"` (§4 「沿用的寫作規則」 and §6 revised 2026-12-16) to lock exact beat intent for `P0`–`S10.5`.
- [ ] Extract the 15 voiced lines (IDs + exact `zh` and `ja` text + voice clip IDs) from `docs/stories_plan/chapter_1/investigation_scene_p1.md` and `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` as a read-only baseline for diff verification.
- [ ] Inspect `static/assets/config/characters.yaml` to decide whether `潮見冴子` (`shiomi_saeko`) is registered with `portraitMode: none` (temporary until `HPA-1175`) or quoted via `旁白` in `scene_p0.md`.
- [ ] Verify exact occurrences of `blue_umbrella`, `kitami_data_theft_record`, `北見資料盜賣紀錄`, `買家`, `盜賊`, `藍傘`, `藍色透明傘`, `金木犀`, `ZW_A16`, `如月真白`, `青葉`, `2016`, and `90秒` / `90 秒` across `docs/stories_plan/chapter_1/` (`P0`–`S10.5`), `apps/`, and `packages/`.

### Task 2: Update Authoring Docs & Story Skills (Do First)
- [ ] Update `docs/stories_plan/chapter_1/chapter1_actual_writing_agent_addendum.md` to remove the ~33 V7.1 lines (blue umbrella, osmanthus, `ZW_A16.lock`, Mashiro, A-90) and document V2.2 facts, renamed `kitami_abnormal_access_record`, and S10/S10.5 motive rules.
- [ ] Update `CLAUDE.md` to point story authoring and reviews to Story Plan V2.2 (including §4 「沿用的寫作規則」: inner voice, loud moments, four fixed beats per chapter) instead of archived V7.1 docs.
- [ ] Update the four story skills under `.claude/skills/`:
  - `.claude/skills/writing-detective-game-dialogue/SKILL.md`
  - `.claude/skills/reviewing-story-scenes/SKILL.md`
  - `.claude/skills/subagent-driven-story-writing/SKILL.md`
  - `.claude/skills/voicing-lyra-dialogue/SKILL.md`
- [ ] Check `CLAUDE.md` formatting with `bun run format:check`.

### Task 3: Remove `blue_umbrella` & Rename `kitami_data_theft_record` Cleanly
- [ ] Remove `### Hotspot: 傘架上的藍色透明傘 {#blue_umbrella}` from `docs/stories_plan/chapter_1/investigation_scene_3.md` and its `blue_umbrella` entry from `docs/stories_plan/chapter_1/investigation_scene_3.layout.json` (keep wet umbrella sleeve evidence untouched).
- [ ] Update the Rust test fixtures that name `blue_umbrella` / `blue_umbrella_stand` (`apps/game/src-tauri/src/game/schema.rs`, `apps/game/src-tauri/tests/full_playthrough.rs`, `apps/game/src-tauri/tests/fixtures/full_scenes/story_catalog.json`, `apps/game/src-tauri/tests/fixtures/full_scenes/chapter_1/investigation_scene_1.json`) to neutral non-V7.1 fixture IDs (and update `.claude/skills/writing-investigation-scene/SKILL.md` example ID if needed).
- [ ] Rename `kitami_data_theft_record` → `kitami_abnormal_access_record` and `北見資料盜賣紀錄` → `北見異常存取與匯出紀錄` across:
  - `docs/stories_plan/chapter_1/investigation_scene_9.md`
  - `docs/stories_plan/chapter_1/interrogation_scene_10.md`
  - `apps/game/src-tauri/src/game/e2e_checkpoints.rs`
  - `apps/game/e2e-tauri/production-journey.e2e.ts`
  - `static/assets/evidence/kitami_data_theft_record.png` → `static/assets/evidence/kitami_abnormal_access_record.png` and update `static/assets/evidence.dvc` (no backward-compatibility alias).

### Task 4: Rewrite Chapter 1 Chinese Scripts (`P0`–`S10.5`)
- [ ] **`scene_p0.md`:** Keep 20–30s black rain cold open and first two café preview lines; drop lines repeating S0; remove blue-umbrella reflection and osmanthus bush lines; add station-screen news beat (3-year-old corporate negligence death non-prosecution review rejected due to expired retention, no company/family names, crisis PR consultant 潮見冴子 first appearance, KAGAMI pilot expansion). Update `docs/audio_plans/chapter_1.sound-plan.yaml` if `scene_p0` cue tags shift.
- [ ] **`investigation_scene_p1.md` & `analysis_scene_p1_5.md`:** Keep the 15 voiced lines in `investigation_scene_p1.md` word for word; rewrite surrounding dialogue from Hayasaka's procedural rejection on an ordinary small case, showing Soma's pragmatist order-over-impatience, Hayasaka's "at least paper is something you can touch", and her wariness of Soma's quiet look (no Ch.3 backstory).
- [ ] **`scene_p2.md`:** Add Masuda's flat office-worker phone call ("that thing from three years ago passed its retention period, archived per procedure, no overtime today"); no door-lock jargon or villain reveal.
- [ ] **`scene_0.md`, `investigation_scene_1.md`, `scene_2.md`:** Update Soma's view of the summary/system; add Hayasaka's handwritten `「待修／勿按」` note on the S1 broken coffee machine (Soma presses anyway); write the S2 hearing-steps split ("the door is too narrow" vs. "cross the line and you lose your standing").
- [ ] **`investigation_scene_3.md`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md`:** Remove osmanthus trauma pause in `investigation_scene_3.md`; add the delivery-bike parking warning slip falling from Miyake's bag in `interrogation_scene_4.md` (Hayasaka silently turns it face down under the case file); rewrite `scene_5.md` forced loss as Soma's loud impatience breaking in front of Miyake's mother; audit `scene_6.md`.
- [ ] **`investigation_scene_7.md`, `investigation_scene_8.md`, `analysis_scene_8_5.md`:** Keep `investigation_scene_7.md` nearly intact (preserve Amamiya's anonymous thumbnail after police import); remove blue umbrella from `front_doorway` description and any osmanthus pause in `investigation_scene_8.md`; add the single unspoken inner-voice line after the boards in `analysis_scene_8_5.md`: `「（想讓這一晚消失，其實不難。少固定這一頁，審查會上不申請片段——檢方連門邊都摸不到。）」`.
- [ ] **`investigation_scene_9.md`, `interrogation_scene_10.md`, `scene_10_5.md`:**
  - Set Masuda as approver on `temp_maintenance_workorder`.
  - Remove all buyer-chain references (`masuda_whistleblower_draft` details, `L055`, closing line, and `scene_10_5.md` `L010`).
  - Keep memo `「22:50 雨鐘／校驗值確認／K」`; update draft note to checksum comparison of Kitami's exported fragments; change S9 closing line to `「他從頭到尾，沒說自己在找什麼。」`; keep Kurose bagging the USB for forensics; rewrite Hayasaka's `L067` without `盜賊`.
  - Update `interrogation_scene_10.md` Q7 (`L101`) to attribute theft framing to Masuda's draft; remove `「我只是想趕在被換掉之前，替自己先找好下一步。」` from Kitami's speech; add exit line `「那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？」` and silent bow passing Miyake's mother.

### Task 5: Synchronize Japanese Scripts (`docs/stories_plan/chapter_1/ja/`)
- [ ] Update every modified and newly added line across `P0`–`S10.5` `.ja.yaml` files to match the revised Chinese text and `voicing-lyra-dialogue` rules (including inner-voice formatting).
- [ ] Diff-check `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` to verify all 15 voiced lines remain untouched.
- [ ] Run `bun run voice:sync` (if new line clip IDs need assignment) and `bun run voice:validate chapter_1 --strict`.

### Task 6: Compile, Refresh Snapshots, and Run Automated Story Review
- [ ] Run `bun run scenes:compile` and confirm 0 asset warnings and valid manifests (all 30 exhibit slots intact).
- [ ] Update pinned dialogue/evidence assertions in Rust/TS tests and refresh `packages/scripts/__snapshots__/compile-scenes.test.ts.snap` plus the Chapter 1 content-revision golden snapshot.
- [ ] Run the `reviewing-story-scenes` review loop on `P0`–`S10.5` against the updated V2.2 rules and fix any Blocker/Important findings before final verification.

---

## Automated E2E Acceptance Criteria (MCP-Executed, Zero Human QA)

All verification below is executed by an agent via CLI / MCP tools on a **single platform (Linux)** because this ticket introduces no platform-specific changes.

### 1. Compiler, Content Integrity & Bilingual Validation (Automated CLI/MCP)
- [ ] `bun run scenes:compile` exits `0` with **0 asset warnings** and preserves all 30 Chapter 1 exhibit slots.
- [ ] `bun run voice:validate chapter_1 --strict` exits `0` with **0 missing, changed, or stale translations** across `P0`–`S10.5`.
- [ ] Automated diff check confirms the 15 already-voiced lines in `docs/stories_plan/chapter_1/investigation_scene_p1.md` and `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` are byte-identical to `main`.
- [ ] Automated grep across `docs/stories_plan/chapter_1/` (`P0`–`S10.5` `.md`, `.layout.json`, and `ja/*.ja.yaml`, excluding `scene_11*`) returns **0 matches** for `blue_umbrella`, `kitami_data_theft_record`, `北見資料盜賣紀錄`, `買家`, `盜賊`, `ZW_A16`, `如月真白`, `青葉`, `藍傘`, `藍色透明傘`, and `我只是想趕在被換掉之前，替自己先找好下一步`, while confirming the wet umbrella sleeve exhibit remains declared.
- [ ] `bun run check:scripts`, `bun run test:scripts`, `bun run evidence-sources:audit`, layout-editor `verify:*-real-content` checks, `bun run check`, `bun run lint`, and `bun run format:check` all pass.

### 2. Backend & Engine Tests (Automated CLI/MCP)
- [ ] `cargo test` and `cargo clippy --all-targets --all-features -- -D warnings` pass with updated fixtures (`blue_umbrella` removed) and renamed `kitami_abnormal_access_record` checkpoints, with no legacy save-compatibility alias code or tests.
- [ ] `bun run --cwd apps/game test`, `bun run --cwd apps/game check:e2e`, and `bun run test:e2e:ci-contracts` pass.
- [ ] Content-revision golden test passes against the refreshed Chapter 1 baseline.

### 3. Packaged Chapter 1 E2E & MCP Screenshot Checks (Single Platform: Linux)
- [ ] Run packaged Linux E2E smoke (`xvfb-run -a bun run --cwd apps/game test:e2e:smoke`) and Chapter 1 `production-journey` (`production-journey.e2e.ts`) — all assertions pass from `scene_p0` cold open through `investigation_scene_3` (without `blue_umbrella`), `analysis_scene_8_5` (all 3 boards + post-board inner voice), `interrogation_scene_10` Q7 (`kitami_abnormal_access_record`), and `scene_10_5` into the chapter end flow.
- [ ] Capture and inspect screenshots via the Tauri debug MCP / WebDriver screenshot harness at the default `800×600` viewport (no UI mock-ups exist on `HPA-1177`):
  1. **`scene_p0` station news beat:** Cold open advances cleanly into the station news dialogue introducing 潮見冴子 with no missing-image frame or clipped dialogue box.
  2. **`investigation_scene_3`:** No `blue_umbrella` hotspot dot/target renders and all remaining hotspots remain visible and clickable.
  3. **`analysis_scene_8_5` post-board beat:** New unspoken line renders with the `心聲 · THOUGHT` inner-voice UI treatment and zero compiler/runtime warnings.
  4. **`interrogation_scene_10` Q7:** Evidence tray displays `北見異常存取與匯出紀錄` without clipping regressions and advances through Kitami's revised exit beat into `scene_10_5`.
