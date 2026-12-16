# HPA-1177 Implementation Plan: Rewrite Chapter 1 P0–S10.5 to Story Plan V2.2

- **Linear Issue:** [HPA-1177](https://linear.app/cwchanap/issue/HPA-1177/story-rewrite-chapter-1-p0-s105-to-story-plan-v22)
- **Design Spec:** `docs/superpowers/specs/2026-12-15-hpa-1177-ch1-v22-rewrite-design.md`
- **Target Scope:** Single PR against `main` on branch `jack65786656/hpa-1177-story-rewrite-chapter-1-p0s105-to`.

---

## Single-PR Ordered Implementation Checklist

### Task 1: Baseline Inventory, DVC Hydration, & Locks
- [ ] Hydrate all seven DVC asset targets per `CLAUDE.md:438–457` (`dvc checkout` / `dvc pull -j 4` and verify clean `dvc status` / `dvc status --json` prints `{}`).
- [ ] Read Notion `"Story Plan V2.2｜五章多結局主線企劃（Active Canon）"` (§4 「沿用的寫作規則」 and §6 revised 2026-12-16) to lock exact beat intent for `P0`–`S10.5`.
- [ ] Extract the **15 already-generated voiced lines** from `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` by filtering entries that have **both `ttsHash` and `generatedAt`** (do not lock all 30 clip-ID-assigned entries) and snapshot their exact `zh` and `ja` text as a read-only diff baseline.
- [ ] Lock the 30 Chapter 1 exhibit IDs, permitting **only** the single 1-for-1 substitution `kitami_data_theft_record` → `kitami_abnormal_access_record`.
- [ ] Decide `潮見冴子` speaker handling in `scene_p0.md` before writing `P0`:
  - `static/assets/config/characters.yaml:294–306` already maps `["公關", "潮見冴子"]` to `pr_officer` (do **not** add `shiomi_saeko`, which triggers `assetCharacterAmbiguousDisplayName` at `packages/scripts/compile-scenes/assets/config.ts:504–513`).
  - If using direct spoken lines (`**潮見冴子**：…`), reuse `pr_officer` and add `潮見冴子` to `docs/stories_plan/ja_glossary.yaml` so strict voice validation (`packages/scripts/voice/validate.ts:217–228`, `packages/scripts/voice/cli.ts:424–426`) passes; otherwise quote her through `旁白` without touching `characters.yaml` or `ja_glossary.yaml`.

### Task 2: Update Authoring Docs & Story Skills (Do First)
- [ ] Update `docs/stories_plan/chapter_1/chapter1_actual_writing_agent_addendum.md` to remove the ~33 V7.1 lines (blue umbrella, osmanthus trauma, `ZW_A16.lock`, Mashiro, A-90) and document V2.2 facts, `kitami_abnormal_access_record`, and S9/S10/S10.5 motive rules.
- [ ] Update `CLAUDE.md` to point story authoring and reviews to Story Plan V2.2 (including §4 「沿用的寫作規則」: inner voice, loud moments, four fixed beats per chapter) instead of archived V7.1 docs.
- [ ] Update the four story skills under `.claude/skills/`:
  - `.claude/skills/writing-detective-game-dialogue/SKILL.md`
  - `.claude/skills/reviewing-story-scenes/SKILL.md`
  - `.claude/skills/subagent-driven-story-writing/SKILL.md`
  - `.claude/skills/voicing-lyra-dialogue/SKILL.md`
- [ ] Verify `CLAUDE.md` passes `bun run format:check`.

### Task 3: Rename Exhibit + DVC Asset & Remove `blue_umbrella` (Before Sync/Compile)
- [ ] Rename `static/assets/evidence/kitami_data_theft_record.png` → `static/assets/evidence/kitami_abnormal_access_record.png` and immediately run the pinned `dvc add static/assets/evidence` (per `CLAUDE.md:438–457`) **before** running `voice:sync` or `scenes:compile`. Remember to run `dvc push -j 4` before publishing the updated Git `.dvc` pointer.
- [ ] Rename `kitami_data_theft_record` → `kitami_abnormal_access_record` and `北見資料盜賣紀錄` → `北見異常存取與匯出紀錄` across:
  - `docs/stories_plan/chapter_1/investigation_scene_9.md`
  - `docs/stories_plan/chapter_1/interrogation_scene_10.md`
  - `apps/game/src-tauri/src/game/e2e_checkpoints.rs`
  - `apps/game/e2e-tauri/production-journey.e2e.ts`
  (Zero backward-compatibility aliases.)
- [ ] Remove `### Hotspot: 傘架上的藍色透明傘 {#blue_umbrella}` from `docs/stories_plan/chapter_1/investigation_scene_3.md`, its `blue_umbrella` entry from `docs/stories_plan/chapter_1/investigation_scene_3.layout.json`, and `blue transparent umbrella` from the English `Background Prompt` at `investigation_scene_3.md:63` (keep wet umbrella sleeve evidence untouched).
- [ ] Update the Rust test fixtures that name `blue_umbrella` / `blue_umbrella_stand` (`apps/game/src-tauri/src/game/schema.rs`, `apps/game/src-tauri/tests/full_playthrough.rs`, `apps/game/src-tauri/tests/fixtures/full_scenes/story_catalog.json`, `apps/game/src-tauri/tests/fixtures/full_scenes/chapter_1/investigation_scene_1.json`) to neutral non-V7.1 fixture IDs.

### Task 4: Rewrite Chapter 1 Chinese Scripts (`P0`–`S10.5`)
- [ ] **`scene_p0.md`:** Keep 20–30s black rain cold open and first two café preview lines; drop lines repeating S0; explicitly remove `scene_p0.md:52–61` reflection/motif lines (blue sign on `透明傘` / `淡藍` and wet osmanthus bush) plus any matching English art prompts; add station-screen news beat (3-year-old corporate negligence death non-prosecution review rejected due to expired retention, no company/family names, crisis PR consultant 潮見冴子 first appearance per Task 1 decision, KAGAMI pilot expansion). Update `docs/audio_plans/chapter_1.sound-plan.yaml` if `scene_p0` cue tags shift.
- [ ] **`investigation_scene_p1.md` & `analysis_scene_p1_5.md`:** Keep the 15 generated voiced lines (`ttsHash` + `generatedAt`) word for word; rewrite surrounding dialogue from Hayasaka's procedural rejection on an ordinary small case, showing Soma's pragmatist order-over-impatience, Hayasaka's "at least paper is something you can touch", and her wariness of Soma's quiet look (no Ch.3 backstory).
- [ ] **`scene_p2.md`:** Add Masuda's flat office-worker phone call ("that thing from three years ago passed its retention period, archived per procedure, no overtime today"); no door-lock jargon or villain reveal; keep ordinary latte references.
- [ ] **`scene_0.md`, `investigation_scene_1.md`, `scene_2.md`:** Update Soma's view of the summary/system; add Hayasaka's handwritten `「待修／勿按」` note on the S1 broken coffee machine (Soma presses anyway); write the S2 hearing-steps split ("the door is too narrow" vs. "cross the line and you lose your standing").
- [ ] **`investigation_scene_3.md`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md`:** Remove Soma's osmanthus trauma pauses in `investigation_scene_3.md` while keeping ordinary café latte references; add the delivery-bike parking warning slip falling from Miyake's bag in `interrogation_scene_4.md` (Hayasaka silently turns it face down under the case file); rewrite `scene_5.md` forced loss as Soma's loud impatience breaking in front of Miyake's mother; audit `scene_6.md`.
- [ ] **`investigation_scene_7.md`, `investigation_scene_8.md`, `analysis_scene_8_5.md`:** Keep `investigation_scene_7.md` nearly intact (preserve Amamiya's anonymous thumbnail after police import); remove blue umbrella from `front_doorway` description (and any English prompt text) plus any osmanthus trauma pause in `investigation_scene_8.md`; add the single unspoken inner-voice line in the post-board outro of `analysis_scene_8_5.md`: `「（想讓這一晚消失，其實不難。少固定這一頁，審查會上不申請片段——檢方連門邊都摸不到。）」`.
- [ ] **`investigation_scene_9.md`, `interrogation_scene_10.md`, `scene_10_5.md`:**
  - Set Masuda as approver on `temp_maintenance_workorder`.
  - Remove all buyer-chain references (`masuda_whistleblower_draft` details, `L055`, closing line, and `scene_10_5.md` `L010`).
  - Attribute theft suspicion at `investigation_scene_9.md` `L056` to Masuda's draft.
  - Rewrite `investigation_scene_9.md` `L066` (`investigation_scene_9.md:267` — currently `我只是想在被換掉之前，留一點退路。`) so it no longer gives Kitami the "fallback before replacement" motive removed at S10 `L110`.
  - Keep memo `「22:50 雨鐘／校驗值確認／K」`; update draft note to checksum comparison of Kitami's exported fragments; change S9 closing line to `「他從頭到尾，沒說自己在找什麼。」`; keep Kurose bagging the USB for forensics; rewrite Hayasaka's `L067` without `盜賊`.
  - Update `interrogation_scene_10.md` Q7 (`L101`) to attribute theft framing to Masuda's draft; remove `「我只是想趕在被換掉之前，替自己先找好下一步。」` from Kitami's speech (`L110`); add exit line `「那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？」` and silent bow passing Miyake's mother.

### Task 5: Synchronize Japanese Scripts (`docs/stories_plan/chapter_1/ja/`) in Runnable Order
- [ ] **Pass 1 — assign IDs & mark stale:** Run `bun run voice:sync chapter_1` right after Chinese edits so new lines receive line IDs and removed entries move to `stale` (`packages/scripts/voice/cli.ts:317–357`, `packages/scripts/voice/sync.ts:61–70`).
- [ ] **Translate & reconcile:** Translate all new and changed lines across `P0`–`S10.5` `.ja.yaml` files (including `investigation_scene_9.ja.yaml:416–419` for `L066` and `L056`), reconcile/remove stale entries, and apply `voicing-lyra-dialogue` inner-voice rules. If `潮見冴子` speaks directly in `scene_p0.md`, ensure `docs/stories_plan/ja_glossary.yaml` contains `潮見冴子`.
- [ ] **Pass 2 — assign clips & validate strictly:** Run `bun run voice:sync chapter_1` again for clip ID assignment, then run `bun run voice:validate chapter_1 --strict`.
- [ ] Diff-check the 15 generated entries (`ttsHash` + `generatedAt`) in `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` and their matching Chinese lines to confirm they are byte-identical to `main`.

### Task 6: Compile, Refresh Live Baseline Only, and Run Story Review Gate
- [ ] Run `bun run scenes:compile` and confirm 0 asset warnings and valid manifests (30 exhibit slots intact with the single ID substitution).
- [ ] Update pinned dialogue/evidence assertions in Rust/TS tests and refresh **only** the live production snapshot (`packages/scripts/__snapshots__/compile-scenes.test.ts.snap`, which already covers the content revision at `packages/scripts/compile-scenes.test.ts:2935–2953`). Confirm the independent fixture golden in `packages/scripts/compile-scenes/save-content-manifest.test.ts:442–463` remains **untouched**.
- [ ] Run the `reviewing-story-scenes` review loop on `P0`–`S10.5` against the updated V2.2 rules and fix any Blocker/Important findings before final verification.
- [ ] Before pushing the Git branch with the updated `static/assets/evidence.dvc`, run `dvc push -j 4` and verify `dvc status` is clean.

---

## Automated E2E Acceptance Criteria (MCP-Executed, Zero Human QA)

All verification below is executed by an agent via CLI / MCP tools on a **single platform (Linux)** because this ticket introduces no platform-specific changes.

### 1. Compiler, Content Integrity & Bilingual Validation (Automated CLI/MCP)
- [ ] `bun run scenes:compile` exits `0` with **0 asset warnings** and preserves 30 Chapter 1 exhibit slots (with only `kitami_data_theft_record` → `kitami_abnormal_access_record` substituted).
- [ ] `bun run voice:validate chapter_1 --strict` exits `0` with **0 missing, changed, or stale translations** across `P0`–`S10.5`.
- [ ] Automated diff check confirms the **15 already-generated entries** (selected by `ttsHash` and `generatedAt`) in `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` and matching lines in `investigation_scene_p1.md` are byte-identical to `main`.
- [ ] Automated corpus audit across `docs/stories_plan/chapter_1/` (`P0`–`S10.5` `.md`, `.layout.json`, and `ja/*.ja.yaml`, excluding `scene_11*`):
  - Returns **0 matches** for `blue_umbrella`, `kitami_data_theft_record`, `北見資料盜賣紀錄`, `買家`, `盜賊`, `ZW_A16`, `如月真白`, `青葉`, `藍傘`, `藍色透明傘`, `blue transparent umbrella`, `留一點退路`, and `我只是想趕在被換掉之前，替自己先找好下一步`.
  - Explicitly reviews `scene_p0.md:52–61` (blue-sign / `透明傘` / `淡藍` reflection wording) and English `Background Prompt` / `Scene Source Prompt` fields (including `investigation_scene_3.md:63`) to confirm zero V7.1 umbrella/osmanthus-trauma prompt leakage while preserving ordinary `金木犀拿鐵` / café references and the wet umbrella sleeve evidence.
- [ ] `bun run check:scripts`, `bun run test:scripts`, `bun run evidence-sources:audit`, layout-editor `verify:*-real-content` checks, `bun run check`, `bun run lint`, and `bun run format:check` all pass.

### 2. Backend & Engine Tests (Automated CLI/MCP, Exact Root Invocations)
- [ ] `cargo test --manifest-path apps/game/src-tauri/Cargo.toml` and `cargo clippy --manifest-path apps/game/src-tauri/Cargo.toml --all-targets --all-features -- -D warnings` pass with updated fixtures (`blue_umbrella` removed) and renamed `kitami_abnormal_access_record` checkpoints, with no legacy save-compatibility alias code or tests.
- [ ] `bun run --cwd apps/game test`, `bun run --cwd apps/game check:e2e`, and `bun run --cwd apps/game test:e2e:ci-contracts` pass.
- [ ] Live production content-revision snapshot (`packages/scripts/compile-scenes.test.ts`) passes; independent fixture golden (`packages/scripts/compile-scenes/save-content-manifest.test.ts:442–463`) passes unchanged.

### 3. Packaged Chapter 1 Route Completion vs. Targeted 800×600 Visual Checks (Single Platform: Linux)
Separate route completion from visual/state verification because `production-journey.e2e.ts:1837–1861` only captures once per listed scene (omitting P0, S3, and S8.5), Q7 clicks whatever label the inventory returns (`L2301–2319`), and fast dialogue advancement skips intermediate lines (`L3363–3381`):

- [ ] **Route completion (Linux):**
  1. Run packaged smoke: `xvfb-run -a bun run --cwd apps/game test:e2e:smoke`.
  2. Run the existing Linux `production-journey` invocation matching `.github/workflows/e2e-full.yml:120–125` (confirming full Chapter 1 progression with `kitami_abnormal_access_record` at `q_p6`).
- [ ] **Four targeted visual & state stops at measured `800×600`** (reusing `apps/game/e2e-tauri/helpers.ts:626` via WebDriver/Tauri MCP screenshot capture; no UI mock-ups exist on `HPA-1177`):
  1. **`scene_p0` station news stop:** Step dialogue without fast-skip to the station news beat introducing 潮見冴子; capture and verify clean rendering with no missing-image frame or clipped dialogue box.
  2. **`investigation_scene_3` (`front`) target audit & capture:** Stop at `front`, assert the rendered hotspot target IDs match the exact retained S3 ID set (specifically `blue_umbrella` absent), and capture screenshot confirming remaining hotspots are visible and unclipped.
  3. **`analysis_scene_8_5` post-board `THOUGHT` stop:** Step line-by-line after board completion to the exact new unspoken line; capture and verify `心聲 · THOUGHT` rendering (`DialogueBox.svelte:708–713`) with zero compiler/runtime warnings.
  4. **`interrogation_scene_10` Q7 (`q_p6`) presenting tray stop:** Open the `q_p6` presenting tray, assert the visible item label equals `北見異常存取與匯出紀錄` **before** clicking it, capture the tray screenshot verifying no clipping regression, and confirm progression through Kitami's revised exit beat into `scene_10_5`.
