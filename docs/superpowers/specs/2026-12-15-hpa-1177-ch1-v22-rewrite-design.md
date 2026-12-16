# HPA-1177 Design Spec: Rewrite Chapter 1 P0–S10.5 to Story Plan V2.2

## 1. Ticket Reference

- **Linear Issue:** [HPA-1177](https://linear.app/cwchanap/issue/HPA-1177/story-rewrite-chapter-1-p0-s105-to-story-plan-v22) — `[Story] Rewrite Chapter 1 P0–S10.5 to Story Plan V2.2`
- **Milestone:** `P2.5 — Chapter 1 V2.2 Rewrite`
- **Repository:** `cwchanap/Lyra`
- **Branch:** `jack65786656/hpa-1177-story-rewrite-chapter-1-p0s105-to`
- **Canonical Sources:** Notion `"Story Plan V2.2｜五章多結局主線企劃（Active Canon）"` (§4 「沿用的寫作規則」, §6 revised 2026-12-16) and `"第 1 章 Final Result Plan V3.9"` (physical baseline; V2.2 wins on any conflict).

---

## 2. Goal, Scope, and Non-Goals

### Goal

Align Chapter 1 from the cold open (`P0`) through Miyake's release (`S10.5`), together with Lyra's story-authoring docs, skills, agents, and Japanese translations, to **Story Plan V2.2** in a single PR without altering the proven physical mystery, analysis boards, or runtime systems.

### Reuse Boundaries (Zero New Runtime Subsystems)

- **REUSE:** evidence path mapping (`packages/asset-paths/src/index.ts:147–149`), inner-voice `心聲 · THOUGHT` rendering (`apps/game/src/lib/components/DialogueBox.svelte:708–713`, unit-tested in `DialogueBox.test.ts:1821,1879,1924`), compiler inner-voice/layout/warning checks (`compile-scenes/inner-voice.test.ts`, `compile-scenes/layout.ts:213`, `compile-scenes.test.ts:2938–2942`), `voice:sync` / `voice:validate`, `audio:apply --check` (`packages/scripts/audio/cli.ts:122–130`), and the existing packaged E2E suites (`tauri-e2e-pr-smoke` + `e2e-full.yml` `production-journey` with `clickRecordTile` at `production-journey.e2e.ts:1589–1615`).
- **EXTEND:** existing character glossary (`docs/stories_plan/ja_glossary.yaml`), live corpus checks, and the existing `interrogationChallenges` ID in `production-journey.e2e.ts:378–382`.
- **DO NOT ADD:** any new parser, character registry, save-compatibility layer, or custom WDIO/test harness.

### In Scope (Single PR)

1. **Authoring docs, skills, and agents alignment (do first):**
   - **Single source of truth for Notion links (`CLAUDE.md:646–650`):** Swap the retired V7.1 Story Bible link in `CLAUDE.md` to Story Plan V2.2 (including a reference to §4 「沿用的寫作規則」). Do **not** copy §4 prose into six files.
   - **Character sheet (`角色設定總表`) policy:** Keep `角色設定總表` as the per-speaker voice reference (台詞風格 / 必須 / 禁止) and update its precedence rule so **Story Plan V2.2 wins** on any conflict. Retire only the V7.1 Story Bible.
   - **Skills, agents, and glossary:** Update the canon page references (pointing to the link in `CLAUDE.md`) in:
     - `.claude/skills/writing-detective-game-dialogue/SKILL.md`
     - `.claude/skills/reviewing-story-scenes/SKILL.md`
     - `.claude/skills/subagent-driven-story-writing/SKILL.md`
     - `.claude/skills/voicing-lyra-dialogue/SKILL.md`
     - `.claude/agents/story-reviewer.md:13`
     - `.claude/agents/story-writer.md:13`
     - `docs/stories_plan/ja_glossary.yaml:17` (chapter seals rule)
     - `.claude/skills/writing-investigation-scene/SKILL.md:598` (swap the `evidence:blue_umbrella` example ID so writers stop seeing the retired motif)
   - **Chapter 1 addendum & archived re-audit:**
     - Rewrite `docs/stories_plan/chapter_1/chapter1_actual_writing_agent_addendum.md` to strip the ~33 V7.1 lines (blue umbrella, osmanthus trauma, `ZW_A16.lock`, Mashiro, A-90), record V2.2 chapter-specific facts, and host the **canonical retired-term list** so `HPA-1176` reuses it directly.
     - Delete or prepend an explicit `[ARCHIVED — V7.1]` banner to `docs/stories_plan/chapter_1/semantic-content-reaudit.md` so writer/reviewer agents reading the chapter directory are not misled by V7.1 canon.
2. **Mechanical rename & hotspot removal (separate gated commit inside the same PR):**
   - Perform the exact 1-for-1 exhibit ID substitution `kitami_data_theft_record` (`北見資料盜賣紀錄`) → `kitami_abnormal_access_record` (`北見異常存取與匯出紀錄`) across `investigation_scene_9.md`, `interrogation_scene_10.md`, `apps/game/src-tauri/src/game/e2e_checkpoints.rs`, `apps/game/e2e-tauri/production-journey.e2e.ts`, and `static/assets/evidence/` (`static/assets/evidence.dvc`) with **zero backward-compatibility aliases**. (The image prompt at `investigation_scene_9.md:394` already depicts an abnormal-access spreadsheet, so the PNG bytes carry over unchanged; only the filename and DVC `.dir` manifest update.)
   - Remove the `blue_umbrella` hotspot from `docs/stories_plan/chapter_1/investigation_scene_3.md`, its entry from `docs/stories_plan/chapter_1/investigation_scene_3.layout.json`, and `blue transparent umbrella` from the English `Background Prompt` at `investigation_scene_3.md:63` (plus `front_doorway` in `investigation_scene_8.md`).
   - **No frozen Rust fixture churn:** Do **not** rename `blue_umbrella` / `blue_umbrella_stand` in frozen synthetic Rust test data (`apps/game/src-tauri/src/game/schema.rs:1551–1554`, `apps/game/src-tauri/tests/full_playthrough.rs:130`, `apps/game/src-tauri/tests/fixtures/full_scenes/**`) or compiler fixtures (`packages/scripts/__fixtures__/**`). Those fixtures are never shipped and are outside the live Chapter 1 corpus; removing `investigation_scene_3`'s `blue_umbrella` does not affect them.
3. **Chapter 1 scripts (`P0`–`S10.5`, Traditional Chinese + Japanese) & audio cue alignment:**
   - Rewrite/adjust all 17 `P0`–`S10.5` scenes: `scene_p0.md`, `investigation_scene_p1.md`, `analysis_scene_p1_5.md`, `scene_p2.md`, `scene_0.md`, `investigation_scene_1.md`, `scene_2.md`, `investigation_scene_3.md`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md`, `investigation_scene_7.md`, `investigation_scene_8.md`, `analysis_scene_8_5.md`, `investigation_scene_9.md`, `interrogation_scene_10.md`, `scene_10_5.md`.
   - **Shiomi (`潮見冴子`) speaker decision — Option A (direct speech):** Reuse the existing `pr_officer` mapping in `static/assets/config/characters.yaml:294–306` (`displayNames: ["公關", "潮見冴子"]`, already used as direct speech in `docs/stories_plan/chapter_2/scene_21.md:34–44`). Do **not** add `shiomi_saeko` (triggers `assetCharacterAmbiguousDisplayName` at `packages/scripts/compile-scenes/assets/config.ts:504–513`). Add `潮見冴子` to `docs/stories_plan/ja_glossary.yaml` so strict voice validation passes (`packages/scripts/voice/validate.ts:217–228`, `packages/scripts/voice/cli.ts:424–426`) and `scene_p0.md` needs no rewrite when `HPA-1175` lands her portrait.
   - Synchronize matching `.ja.yaml` files under `docs/stories_plan/chapter_1/ja/`, keeping the **15 already-generated voiced lines** in `investigation_scene_p1` (selected by `ttsHash` and `generatedAt`, not all 30 clip-assigned entries) verbatim.
   - Reconcile `docs/audio_plans/chapter_1.sound-plan.yaml` across **all 17 rewritten scenes** via `bun run audio:apply docs/audio_plans/chapter_1.sound-plan.yaml --check` and refresh stale `evidence:` `file`/`line` pairs in the same pass.
   - Recompile scene outputs and refresh **only** the live production snapshot (`packages/scripts/__snapshots__/compile-scenes.test.ts.snap`, which already includes the content revision at `packages/scripts/compile-scenes.test.ts:2935–2953`). Leave the independent fixture golden in `packages/scripts/compile-scenes/save-content-manifest.test.ts:442–463` unchanged.

### Explicit Non-Goals (Deferred / Separate Tickets)

- **S11–S11.3 ending rewrite:** Handled in `HPA-1176` (blocked by `HPA-1177`). Do not rewrite `scene_11.md` or `scene_11_2.md` in this PR.
- **New or revised art assets:** Handled in `HPA-1175` (潮見冴子 portrait, P0 station news screen, umbrella background removal, Takase/Kurose fixes).
- **Japanese voice audio synthesis:** Handled in `HPA-369`. Missing `.ogg` clips for changed/new lines are expected (`validate.ts:34–40` does not require `.ogg` files for `--strict`).
- **Scene 8.5 staging / WebKit SIGABRT check:** Tracked in `HPA-826`.
- **Save backward compatibility:** No save-migration shims, exhibit ID aliases, or legacy fallbacks for old saves.
- **Engine / UI mechanics changes:** No new screens, components, choice state (`help_count` stays in `HPA-1173`), or extra hardening work.

### Accepted Interim Risk (Between HPA-1177 Merge and HPA-1176)

After this PR merges and before `HPA-1176` lands, `scene_11.md:3` and `scene_11_2.md:3,59,67,95` will temporarily still reference the blue umbrella and `ZW_A16.lock` even though their `P0`–`S10.5` setups have been removed. This interim discontinuity is expected and intentionally left for `HPA-1176` so this PR stays tightly scoped to `P0`–`S10.5`.

---

## 3. Hard Invariants (Must Stay Unchanged)

- **Physical case & gameplay structure:** All 30 exhibit slots (with exactly the one ID substitution `kitami_data_theft_record` → `kitami_abnormal_access_record`), the 89.7s door-lock merge delay trick, Miyake's rice-ball thread, `investigation_scene_p1` / `analysis_scene_p1_5` reprinted-receipt tutorial, `analysis_scene_8_5` three boards (`classify`, `order`, `threshold`), first six `interrogation_scene_10` questions, `scene_10_5` release with Miyake's mother, and Miyake 三宅蒼太's characterization.
- **S7 structure:** Keep `investigation_scene_7.md` nearly as is, including Amamiya's anonymous thumbnail sent after police import the photos.
- **Recorded voice lines:** Lock the **15 already-generated entries** in `investigation_scene_p1.md` and `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` — selected specifically by the presence of `ttsHash` and `generatedAt` (distinct from the 30 clip-ID-assigned entries; all 15 are Soma's tutorial deductions L009–L029 with no V7.1 content) — **word for word**.
- **Ordinary café props & wet umbrella sleeve:** Keep the wet umbrella sleeve physical evidence and ordinary `金木犀拿鐵` / café menu references (`scene_p2.md`, ordinary setting flavor); remove only the V7.1 *blue transparent umbrella* motif/hotspot/art prompts and Soma's V7.1 osmanthus *trauma pause* beats.
- **Inner-voice contract (`HPA-711`):** Inner voice belongs to 相馬律 only, wraps the entire line in a single full-width `（…）` group (enforced by `innerVoiceUnclosed`), never appears in testimony `Line` / `Challenge` / `Default Challenge`, and is never reacted to by another character.

---

## 4. Architecture & Content Pipeline Design (YAGNI / KISS)

### Module Boundaries

Keep all changes strictly inside Lyra's existing content pipeline — no Rust runtime logic changes outside the `e2e_checkpoints.rs` exhibit ID update:

```text
Authoring rules (CLAUDE.md links, .claude/skills/*, .claude/agents/*, ja_glossary.yaml, chapter1 addendum)
  -> Mechanical rename & hotspot removal (DVC evidence rename + ID substitution + S3/S8 cleanup; gated commit)
  -> Source scripts in scene groups (docs/stories_plan/chapter_1/*.md + incremental voice:sync & scenes:compile)
  -> Bilingual sync & audio check (ja/*.ja.yaml -> voice:sync -> voice:validate --strict -> audio:apply --check)
  -> Automated story review & live snapshot refresh (reviewing-story-scenes -> compile-scenes.test.ts.snap)
  -> Automated verification (test:scripts, cargo test, check/lint, CI smoke + e2e-full.yml dispatch)
```

### Canonical V2.2 Story Facts Across P0–S10.5

- **Masuda 增田圭:** KAGAMI outsourced reviewer and cleaner for the 白幕 network. Three years ago he used a sync-merge delay so corporate-negligence fatal-accident records passed their retention period before fixation and were lawfully overwritten; the company then sued Kitami's family into bankruptcy for defamation. He kept a copy of the original records on a USB as insurance. He approved that night's temporary maintenance work order himself to keep the meeting out of the summary; the merge delay ended up hiding his killer.
- **Kitami 北見修一:** Outsourced maintainer. His abnormal access and exports were years of digging for the original accident files (already overwritten); he exported only Masuda's access trails and broken fragments. Masuda summoned him to a 22:50 meeting with the work order, carrying the USB to checksum-compare Kitami's exports, and threatened him with the whistleblowing draft. Kitami killed him in despair without knowing the USB was in Masuda's pocket. Miyake landing in the summary timeline is an accident of summary aggregation, not Kitami's design. Kitami stays silent at the hearing because he has no proof and a public accusation would trigger another defamation suit against his family.
- **Masuda's USB:** Kurose still bags it for forensics in `investigation_scene_9.md`. Forensics indexes only files inside the case time window, leaving the three-year-old files "out of scope, unindexed" until `HPA-1176` (S11.2).
- **Open detail policy (3-year-old accident):** Keep the P0 news report unnamed (no company or family name) and consistent with a corporate-negligence fatal accident whose key digital records were lawfully overwritten after passing retention before fixation.

### Scene-by-Scene Design Spec

| Scene File(s) | Scope | Required Changes |
|---|---|---|
| `scene_p0.md` | Rewrite | Keep 20–30s black rain cold open. Keep only the first two café preview lines (`「吉祥寺的一間咖啡館，後場有人死了。」`, `「摘要系統只用了一夜，就替這件事找好了兇手。」`) and drop the rest (repeats S0). Explicitly review and remove `scene_p0.md:52–61` reflection/motif lines (blue sign on `透明傘` / `淡藍` and wet osmanthus bush) and any matching English art prompts. Add station-screen news report: bereaved family's review request for a 3-year-old corporate negligence death rejected, non-prosecution stands because key records were not fixed in time and passed retention (no company or family named). First appearance of crisis PR consultant **潮見冴子** speaking directly as `**潮見冴子**：` (reusing existing `pr_officer` mapping + `ja_glossary.yaml` entry), followed by KAGAMI pilot expansion news. |
| `investigation_scene_p1.md`, `analysis_scene_p1_5.md` | Dialogue rewrite | Keep the 15 generated voiced lines in `investigation_scene_p1` (`ttsHash` + `generatedAt`, L009–L029) verbatim and write around them. Open from Hayasaka receiving a procedural rejection on an ordinary small case. Establish Soma as a pragmatist holding impatience down with order, Hayasaka's "at least paper is something you can touch", and her wariness about Soma's quiet look. Do not reveal her Chapter 3 backstory. |
| `scene_p2.md` | Light edit | Add one flat office-worker phone call for Masuda mentioning only that "that thing from three years ago passed its retention period, archived per procedure, no overtime today". No door-lock jargon, no villain reveal. Keep ordinary café latte references. |
| `scene_0.md`, `investigation_scene_1.md`, `scene_2.md` | Dialogue pass | Shift Soma from trusting the summary to seeing that the system is nearly impossible to beat without connections. In `investigation_scene_1.md`, keep the broken coffee machine on the desk and add Hayasaka's handwritten `「待修／勿按」` note, which Soma presses anyway. In `scene_2.md` on the hearing steps, frame the first split: "the door is too narrow" vs. "cross the line and you lose your standing". |
| `investigation_scene_3.md`, `investigation_scene_3.layout.json`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md` | Light edit + hotspot removal | Remove `blue_umbrella` hotspot from `investigation_scene_3.md` and `investigation_scene_3.layout.json`, and remove `blue transparent umbrella` from the English `Background Prompt` at `investigation_scene_3.md:63` so future art passes in `HPA-1175` do not restore the motif (wet umbrella sleeve evidence stays). Remove Soma's osmanthus hand-pause in `investigation_scene_3.md` (bar scent and `osmanthus_sign` pause) while keeping ordinary latte references. In `interrogation_scene_4.md` (police waiting area), add the delivery-bike parking warning slip falling from Miyake's bag; Hayasaka picks it up, turns it face down under the case file, and says nothing. Rewrite `scene_5.md` forced loss as Soma's held-down impatience breaking loudly (prosecution imminent, pushing unfixed leads in front of Miyake's mother and hitting a wall) — loud impatience, not rookie naivety or quiet "cold fire". Audit `scene_6.md` for V7.1 symbols. |
| `investigation_scene_7.md`, `investigation_scene_8.md` | Light edit | Keep `investigation_scene_7.md` almost unchanged (retain Amamiya's anonymous thumbnail after police import photos). In `investigation_scene_8.md`, remove the blue umbrella from `front_doorway`'s description (and any English prompt references) and strip any osmanthus trauma pause; preserve S8 as Soma's impulsive wrong accusation and argument before the approved fragment is deduced. |
| `analysis_scene_8_5.md` | Targeted addition | Keep all three boards unchanged. Add one unspoken inner-voice line in the post-board outro (Hayasaka does not react): `「（想讓這一晚消失，其實不難。少固定這一頁，審查會上不申請片段——檢方連門邊都摸不到。）」`. |
| `investigation_scene_9.md` | Partial rewrite | Temporary maintenance work order names Masuda himself as approver. Rename `evidence:kitami_data_theft_record` (`北見資料盜賣紀錄`) → `evidence:kitami_abnormal_access_record` (`北見異常存取與匯出紀錄`) and update `Description`/`Details` so Masuda's draft frames the abnormal access as theft rather than asserting a buyer chain. Keep memo `「22:50 雨鐘／校驗值確認／K」`; update `masuda_whistleblower_draft` details so Masuda brought the USB to checksum-compare Kitami's exported fragments (remove buyer-chain wording in `L055` and evidence `Details`). Attribute theft suspicion at `L056` to Masuda's draft. Rewrite `L066` (`investigation_scene_9.md:267` and `investigation_scene_9.ja.yaml:416–419`) to remove Kitami's old "留一點退路 / fallback before replacement" motive (matching the S10 `L110` removal). Change S9 closing line `「他從頭到尾，沒答買家是誰。」` → `「他從頭到尾，沒說自己在找什麼。」`. Keep Kurose bagging Masuda's USB for forensics. Make Kitami's confrontation double-edged and restrained; rewrite Hayasaka's `L067` to drop `盜賊` and press through procedure. |
| `interrogation_scene_10.md` | Final Q + Outro | Keep Q1–Q6 unchanged. Update Q7 (`q_p6`) `Contradiction:` to `evidence:kitami_abnormal_access_record`. Rewrite `On Correct` (`L101`) to attribute the theft framing to Masuda's draft (e.g., `「增田的草稿把北見寫成盜賣嫌疑人。草稿一送出，他就完了。」`); keep "contract review is the next day" only as Kitami's own claim. In Kitami's speech (`L110`), remove `「我只是想趕在被換掉之前，替自己先找好下一步。」`. As Kitami is led out, add his line that names and accuses no one: `「那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？」`. Passing Miyake's mother, he stops, lowers his head, and says nothing. |
| `scene_10_5.md` | Targeted audit | Keep Miyake's release with his mother intact. Update `L010` to remove `「買家是誰，證據還沒有說。」` and align exhibit wording with `北見異常存取與匯出紀錄`. Verify zero V7.1 symbols. |

### Evidence ID & DVC Asset Contract Change

- **Renamed exhibit (1-for-1 substitution):** `kitami_data_theft_record` → `kitami_abnormal_access_record` (`北見異常存取與匯出紀錄`).
- **Asset mapping:** Reuses `packages/asset-paths/src/index.ts:147–149` (`evidence.<id>` → `/assets/evidence/<id>.png`), stored under DVC-tracked `static/assets/evidence/` (`static/assets/evidence.dvc`).
- **Required DVC ordering (`CLAUDE.md:438–457`):** Hydrate all seven DVC targets first, rename `static/assets/evidence/kitami_data_theft_record.png` → `static/assets/evidence/kitami_abnormal_access_record.png`, run the pinned `dvc add static/assets/evidence` **before** running `voice:sync` or `scenes:compile`, and run `dvc push -j 4` **before** publishing the updated `.dvc` Git pointer. Update `apps/game/src-tauri/src/game/e2e_checkpoints.rs` and `apps/game/e2e-tauri/production-journey.e2e.ts` with no backward-compatibility alias.

### Verification Strategy (No Bespoke E2E Harness)

HPA-1177 introduces **no UI, CSS, layout, or runtime component changes** — only story content, authoring docs, and a 1-for-1 exhibit ID rename. Every visual/structural invariant is already enforced by existing automated gates without writing new WDIO harness code:
- **Q7 tray label (`北見異常存取與匯出紀錄`, 11 chars vs. existing 12-char Ch1 names):** `clickRecordTile` (`production-journey.e2e.ts:1589–1615`) searches by compiled evidence name and clicks only a tile whose title text `=== name`; HPA-705's 800×600 tray geometry gate already runs on the larger `interrogation_scene_19` tray (`:510`).
- **S8.5 `THOUGHT` rendering:** `DialogueBox.test.ts:1821,1879,1924` unit-tests the label, `compile-scenes/inner-voice.test.ts` enforces full-width `（…）` wrapping, and `analysis-beat85.e2e.ts` drives S8.5 into `interrogation_scene_10`.
- **S3 target IDs (`blue_umbrella` removed):** `layoutUnknownHotspot` (`compile-scenes/layout.ts:213`) fails compilation if any stale hotspot remains in `.layout.json`, and the live layout gate in `compile-scenes.test.ts` verifies every compiled target has a placement.
- **P0 asset integrity:** The live test pins the exact warning list (`compile-scenes.test.ts:2938–2942`, single `singletonSourceGroup` warning on `story_catalog.md`), catching any missing asset or speaker warning at compile time.
