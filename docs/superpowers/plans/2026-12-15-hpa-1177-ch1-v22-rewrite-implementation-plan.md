# HPA-1177 Implementation Plan: Rewrite Chapter 1 P0–S10.5 to Story Plan V2.2

- **Linear Issue:** [HPA-1177](https://linear.app/cwchanap/issue/HPA-1177/story-rewrite-chapter-1-p0-s105-to-story-plan-v22)
- **Design Spec:** `docs/superpowers/specs/2026-12-15-hpa-1177-ch1-v22-rewrite-design.md`
- **Target Scope:** Single PR against `main` on branch `jack65786656/hpa-1177-story-rewrite-chapter-1-p0s105-to`, organized into reviewable commits with early verification gates.

---

## Single-PR Ordered Implementation Checklist

### Task 1: Baseline Inventory, DVC Hydration, & Locks
- [ ] Hydrate all seven DVC asset targets per `CLAUDE.md:438–457` (`dvc checkout` / `dvc pull -j 4` and verify clean `dvc status` / `dvc status --json` prints `{}`).
- [ ] Read Notion `"Story Plan V2.2｜五章多結局主線企劃（Active Canon）"` (§4 「沿用的寫作規則」 and §6 revised 2026-12-16) to lock exact beat intent for `P0`–`S10.5`.
- [ ] Extract the **15 already-generated voiced lines** from `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` by filtering entries that have **both `ttsHash` and `generatedAt`** (all 15 are Soma's tutorial deductions L009–L029; do not lock all 30 clip-ID-assigned entries) and snapshot their exact `zh` and `ja` text as a read-only diff baseline.
- [ ] Lock the 30 Chapter 1 exhibit IDs, permitting **only** the single 1-for-1 substitution `kitami_data_theft_record` → `kitami_abnormal_access_record`.
- [ ] Confirm `潮見冴子` speaker handling (Option A — direct speech): reuse existing `pr_officer` mapping in `static/assets/config/characters.yaml:294–306` (`displayNames: ["公關", "潮見冴子"]`; do **not** add `shiomi_saeko`) and add `潮見冴子` to `docs/stories_plan/ja_glossary.yaml`.

### Task 2: Update Authoring Docs, Skills, Agents, & Glossary (Do First)
- [ ] Update `CLAUDE.md:646–650` links to point story authoring and reviews to **Story Plan V2.2** (referencing §4 「沿用的寫作規則」) and set `角色設定總表`'s precedence rule to **Story Plan V2.2 wins** (retiring only the V7.1 Story Bible; do **not** duplicate §4 prose across multiple files).
- [ ] Update canon page references (pointing to the link in `CLAUDE.md`) in:
  - `.claude/skills/writing-detective-game-dialogue/SKILL.md`
  - `.claude/skills/reviewing-story-scenes/SKILL.md`
  - `.claude/skills/subagent-driven-story-writing/SKILL.md`
  - `.claude/skills/voicing-lyra-dialogue/SKILL.md`
  - `.claude/agents/story-reviewer.md:13`
  - `.claude/agents/story-writer.md:13`
  - `docs/stories_plan/ja_glossary.yaml:17` (update chapter seals reference from V7.1 to Story Plan V2.2, and add `潮見冴子` character entry)
  - `.claude/skills/writing-investigation-scene/SKILL.md:598` (swap the `evidence:blue_umbrella` example ID)
- [ ] Rewrite `docs/stories_plan/chapter_1/chapter1_actual_writing_agent_addendum.md`: strip the ~33 V7.1 lines (blue umbrella, osmanthus trauma, `ZW_A16.lock`, Mashiro, A-90), record V2.2 chapter-specific facts, `kitami_abnormal_access_record`, S9/S10/S10.5 motive rules, and the **canonical retired-term list** (`blue_umbrella`, `kitami_data_theft_record`, `北見資料盜賣紀錄`, `買家`, `盜賊`, `ZW_A16`, `如月真白`, `青葉`, `藍傘`, `藍色透明傘`, `blue transparent umbrella`, `留一點退路`, `我只是想趕在被換掉之前，替自己先找好下一步`) for reuse in `HPA-1176`.
- [ ] Delete or add a top `[ARCHIVED — V7.1]` banner to `docs/stories_plan/chapter_1/semantic-content-reaudit.md` so writer/reviewer agents reading the chapter directory do not pull V7.1 rules.
- [ ] Verify `CLAUDE.md` passes `bun run format:check`.

### Task 3: Mechanical Rename & Umbrella Removal (Own Commit, Gated Before Prose)
Keep this commit purely mechanical (zero frozen Rust fixture edits under `schema.rs`, `tests/full_playthrough.rs`, or `tests/fixtures/full_scenes/**`):

- [ ] Rename `static/assets/evidence/kitami_data_theft_record.png` → `static/assets/evidence/kitami_abnormal_access_record.png` (PNG bytes unchanged per `investigation_scene_9.md:394`) and immediately run the pinned `dvc add static/assets/evidence` (per `CLAUDE.md:438–457`) **before** compiling.
- [ ] Rename `kitami_data_theft_record` → `kitami_abnormal_access_record` and `北見資料盜賣紀錄` → `北見異常存取與匯出紀錄` across:
  - `docs/stories_plan/chapter_1/investigation_scene_9.md`
  - `docs/stories_plan/chapter_1/interrogation_scene_10.md`
  - `apps/game/src-tauri/src/game/e2e_checkpoints.rs`
  - `apps/game/e2e-tauri/production-journey.e2e.ts`
  (Zero backward-compatibility aliases.)
- [ ] Remove `### Hotspot: 傘架上的藍色透明傘 {#blue_umbrella}` from `docs/stories_plan/chapter_1/investigation_scene_3.md`, its `blue_umbrella` entry from `docs/stories_plan/chapter_1/investigation_scene_3.layout.json`, `blue transparent umbrella` from the English `Background Prompt` at `investigation_scene_3.md:63`, and the blue umbrella wording from `front_doorway` in `investigation_scene_8.md` (keep wet umbrella sleeve evidence untouched).
- [ ] **Task 3 verification gate (commit once green):**
  - `bun run scenes:compile` (warning list unchanged from live baseline)
  - `bun run test:scripts -- -u packages/scripts/compile-scenes.test.ts` (refresh **only** `packages/scripts/__snapshots__/compile-scenes.test.ts.snap`; leave `save-content-manifest.test.ts:442–463` untouched), followed by full `bun run test:scripts`
  - `cargo test --manifest-path apps/game/src-tauri/Cargo.toml`
  - `bun run --cwd apps/game check:e2e`

### Task 4: Rewrite Chapter 1 Chinese Scripts (`P0`–`S10.5`) in Scene Groups
After **each** scene group below, run `bun run voice:sync chapter_1` and `bun run scenes:compile` immediately so line-ID or compiler errors surface next to the file that caused them:

- [ ] **Group A — Prologue (`scene_p0.md`, `investigation_scene_p1.md`, `analysis_scene_p1_5.md`, `scene_p2.md`):**
  - `scene_p0.md`: Keep 20–30s black rain cold open and first two café preview lines; drop lines repeating S0; explicitly remove `scene_p0.md:52–61` reflection/motif lines (blue sign on `透明傘` / `淡藍` and wet osmanthus bush) plus any matching English art prompts; add station-screen news beat (3-year-old corporate negligence death non-prosecution review rejected due to expired retention, no company/family names, crisis PR consultant `**潮見冴子**：` direct speech via `pr_officer`, KAGAMI pilot expansion).
  - `investigation_scene_p1.md` & `analysis_scene_p1_5.md`: Keep the 15 generated voiced lines (`ttsHash` + `generatedAt`, L009–L029) word for word; rewrite surrounding dialogue from Hayasaka's procedural rejection on an ordinary small case, showing Soma's pragmatist order-over-impatience, Hayasaka's "at least paper is something you can touch", and her wariness of Soma's quiet look (no Ch.3 backstory).
  - `scene_p2.md`: Add Masuda's flat office-worker phone call ("that thing from three years ago passed its retention period, archived per procedure, no overtime today"); no door-lock jargon or villain reveal; keep ordinary latte references.
  - Gate: `bun run voice:sync chapter_1 && bun run scenes:compile`.
- [ ] **Group B — Early Acts (`scene_0.md`, `investigation_scene_1.md`, `scene_2.md`):**
  - Update Soma's view of the summary/system; add Hayasaka's handwritten `「待修／勿按」` note on the S1 broken coffee machine (Soma presses anyway); write the S2 hearing-steps split ("the door is too narrow" vs. "cross the line and you lose your standing").
  - Gate: `bun run voice:sync chapter_1 && bun run scenes:compile`.
- [ ] **Group C — Investigation 3 & First Hearing (`investigation_scene_3.md`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md`):**
  - Remove Soma's osmanthus trauma pauses in `investigation_scene_3.md` while keeping ordinary café latte references; add the delivery-bike parking warning slip falling from Miyake's bag in `interrogation_scene_4.md` (Hayasaka silently turns it face down under the case file); rewrite `scene_5.md` forced loss as Soma's loud impatience breaking in front of Miyake's mother; audit `scene_6.md`.
  - Gate: `bun run voice:sync chapter_1 && bun run scenes:compile`.
- [ ] **Group D — Second Investigation & Analysis (`investigation_scene_7.md`, `investigation_scene_8.md`, `analysis_scene_8_5.md`):**
  - Keep `investigation_scene_7.md` nearly intact (preserve Amamiya's anonymous thumbnail after police import); strip any remaining umbrella prompt text or osmanthus trauma pause in `investigation_scene_8.md`; add the single unspoken inner-voice line in the post-board outro of `analysis_scene_8_5.md`: `「（想讓這一晚消失，其實不難。少固定這一頁，審查會上不申請片段——檢方連門邊都摸不到。）」`.
  - Gate: `bun run voice:sync chapter_1 && bun run scenes:compile`.
- [ ] **Group E — Confrontation, Final Hearing & Release (`investigation_scene_9.md`, `interrogation_scene_10.md`, `scene_10_5.md`):**
  - `investigation_scene_9.md`: Set Masuda as approver on `temp_maintenance_workorder`; remove all buyer-chain references (`masuda_whistleblower_draft` details, `L055`, closing line); attribute theft suspicion at `L056` to Masuda's draft; rewrite `L066` (`investigation_scene_9.md:267` — currently `我只是想在被換掉之前，留一點退路。`) to remove Kitami's old fallback motive; keep memo `「22:50 雨鐘／校驗值確認／K」` and update draft note to checksum comparison; change closing line to `「他從頭到尾，沒說自己在找什麼。」`; keep Kurose bagging USB for forensics; rewrite Hayasaka's `L067` without `盜賊`.
  - `interrogation_scene_10.md`: Update Q7 (`L101`) to attribute theft framing to Masuda's draft; remove `「我只是想趕在被換掉之前，替自己先找好下一步。」` from Kitami's speech (`L110`); add exit line `「那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？」` and silent bow passing Miyake's mother.
  - `scene_10_5.md`: Keep Miyake's release with his mother intact; remove `「買家是誰，證據還沒有說。」` at `L010` and align exhibit wording with `北見異常存取與匯出紀錄`.
  - Gate: `bun run voice:sync chapter_1 && bun run scenes:compile`.

### Task 5: Synchronize Japanese Scripts & Audio Sound Plan
- [ ] Translate all new and changed lines across `P0`–`S10.5` `.ja.yaml` files (including `investigation_scene_9.ja.yaml:416–419` for `L066` and `L056`), reconcile/remove `stale` entries created by Task 4's `voice:sync` passes, and apply `voicing-lyra-dialogue` inner-voice rules.
- [ ] Run second `bun run voice:sync chapter_1` (clip ID assignment), then `bun run voice:validate chapter_1 --strict`.
- [ ] Diff-check the **15 generated entries** (`ttsHash` + `generatedAt`, L009–L029) in `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` and their matching Chinese lines in `investigation_scene_p1.md` to confirm they are byte-identical to `main`.
- [ ] Run `bun run audio:apply docs/audio_plans/chapter_1.sound-plan.yaml --check` (`packages/scripts/audio/cli.ts:122–130`), fix any `[場景：…]` tag-index drift across all 17 rewritten `P0`–`S10.5` scenes, and refresh all `evidence:` `file`/`line` pairs in `docs/audio_plans/chapter_1.sound-plan.yaml` for touched scenes.

### Task 6: Story Review Gate, Final Snapshot Refresh, & DVC Push
- [ ] Run the `reviewing-story-scenes` review loop on `P0`–`S10.5` (now pointed at V2.2 via updated `.claude/agents/story-reviewer.md` and `story-writer.md`) and fix any Blocker/Important findings (re-running `voice:sync`, `voice:validate --strict`, `audio:apply --check`, and `scenes:compile` after any text edit).
- [ ] Run `bun run scenes:compile` and refresh **only** the live production snapshot via `bun run test:scripts -- -u packages/scripts/compile-scenes.test.ts` (`packages/scripts/__snapshots__/compile-scenes.test.ts.snap`, which already includes the content revision at `compile-scenes.test.ts:2935–2953`), then run full `bun run test:scripts`. Confirm `packages/scripts/compile-scenes/save-content-manifest.test.ts:442–463` remains **untouched**.
- [ ] Run full local checks (`bun run test:scripts`, `cargo test`, `cargo clippy`, `bun run check`, `bun run lint`, `bun run format:check`, `bun run --cwd apps/game test`, `bun run --cwd apps/game check:e2e`, `bun run --cwd apps/game test:e2e:ci-contracts`).
- [ ] Run `dvc push -j 4` and verify `dvc status` is clean **before** pushing the branch with the updated `static/assets/evidence.dvc` pointer.

---

## Automated E2E Acceptance Criteria (MCP / CI-Executed, Zero Human QA)

All verification below is automated via CLI, CI workflows, and MCP tools on a **single platform (Linux)** because this ticket introduces no platform-specific code or UI layout changes. No bespoke WDIO/screenshot harness is added.

### 1. Compiler, Audio Plan, Bilingual & Corpus Validation (Automated CLI/MCP)
- [ ] `bun run scenes:compile` exits `0` with the **warning list unchanged** from the live baseline (exact single `singletonSourceGroup` warning on `story_catalog.md`, pinned at `packages/scripts/compile-scenes.test.ts:2938–2942`) and preserves all 30 Chapter 1 exhibit slots (with only `kitami_data_theft_record` → `kitami_abnormal_access_record` substituted).
- [ ] `bun run voice:validate chapter_1 --strict` exits `0` with **0 missing, changed, or stale translations** across `P0`–`S10.5`.
- [ ] Automated diff check confirms the **15 already-generated entries** (selected by `ttsHash` and `generatedAt`, L009–L029) in `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` and matching lines in `investigation_scene_p1.md` are byte-identical to `main`.
- [ ] `bun run audio:apply docs/audio_plans/chapter_1.sound-plan.yaml --check` confirms zero cue tag-index drift across all 17 rewritten `P0`–`S10.5` scenes (and all `evidence:` `file`/`line` pairs in touched scenes match current source lines).
- [ ] Automated corpus audit across `docs/stories_plan/chapter_1/` (`P0`–`S10.5` `.md`, `.layout.json`, and `ja/*.ja.yaml`, excluding `scene_11*`) returns **0 matches** against the retired-term list in `chapter1_actual_writing_agent_addendum.md`, explicitly verifies `scene_p0.md:52–61` reflection wording and English `Background Prompt` / `Scene Source Prompt` fields (including `investigation_scene_3.md:63`) are free of V7.1 umbrella/osmanthus-trauma motifs, and confirms ordinary `金木犀拿鐵` references and the wet umbrella sleeve evidence remain intact. Because the canonical retired-term list covers Chinese, English, and ID terms only (no Japanese equivalents), `ja/*.ja.yaml` coverage pairs this grep with `bun run voice:validate chapter_1 --strict` (`0` `stale` entries) and explicit spot-checking of `ja:` lines on rewritten `S9`/`S10`/`S10.5` beats.
- [ ] `bun run check:scripts`, `bun run test:scripts`, `bun run evidence-sources:audit`, `bun run --cwd apps/layout-editor verify:reader-real-content`, `bun run --cwd apps/layout-editor verify:asset-real-content`, `bun run --cwd apps/layout-editor verify:ai-review-real-content`, `bun run check`, `bun run lint`, and `bun run format:check` all pass.

### 2. Backend, Compiler & Frontend Tests (Automated CLI/MCP, Exact Root Invocations)
- [ ] `cargo test --manifest-path apps/game/src-tauri/Cargo.toml` and `cargo clippy --manifest-path apps/game/src-tauri/Cargo.toml --all-targets --all-features -- -D warnings` pass with updated `e2e_checkpoints.rs` (`kitami_abnormal_access_record`) and no legacy save-compatibility aliases.
- [ ] `bun run --cwd apps/game test` (including `DialogueBox.test.ts` `THOUGHT` coverage), `bun run --cwd apps/game check:e2e`, and `bun run --cwd apps/game test:e2e:ci-contracts` pass.
- [ ] Live production snapshot (`packages/scripts/compile-scenes.test.ts`) passes; independent fixture golden (`packages/scripts/compile-scenes/save-content-manifest.test.ts:442–463`) passes unchanged.

### 3. Packaged Chapter 1 E2E via Linux CI Workflows (Single Platform: Linux)
- [ ] **PR Smoke (`tauri-e2e-pr-smoke`):** Marking the PR ready-for-review triggers the existing CI smoke workflow automatically on Linux; verify green status via GitHub MCP / CLI.
- [ ] **Full Chapter 1 Route (`e2e-full.yml`):** Dispatch the existing full Linux E2E workflow once via:
  ```bash
  gh workflow run e2e-full.yml --ref jack65786656/hpa-1177-story-rewrite-chapter-1-p0s105-to
  ```
  Verify the run passes end-to-end via GitHub MCP / CLI, proving `scene_p0` cold open entry, `investigation_scene_3` layout completion (without `blue_umbrella`), `analysis_scene_8_5` three-board progression into `interrogation_scene_10` (`analysis-beat85.e2e.ts`), and `interrogation_scene_10` Q7 (`q_p6`) exact title match and submission of `北見異常存取與匯出紀錄` via `clickRecordTile` (`production-journey.e2e.ts:378–382,1589–1615`).
