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

Align Chapter 1 from the cold open (`P0`) through Miyake's release (`S10.5`), together with Lyra's story-authoring docs/skills and Japanese translations, to **Story Plan V2.2** in a single PR without altering the proven physical mystery, analysis boards, or gameplay systems.

### In Scope (Single PR)

1. **Authoring docs and skills alignment (do first):**
   - Rewrite `docs/stories_plan/chapter_1/chapter1_actual_writing_agent_addendum.md` to strip the ~33 V7.1 lines (blue umbrella, osmanthus trauma, `ZW_A16.lock`, Mashiro, A-90) and lock V2.2 canon facts.
   - Update `CLAUDE.md` and four skills under `.claude/skills/` (`.agents/skills` symlinks to it):
     - `.claude/skills/writing-detective-game-dialogue/SKILL.md`
     - `.claude/skills/reviewing-story-scenes/SKILL.md`
     - `.claude/skills/subagent-driven-story-writing/SKILL.md`
     - `.claude/skills/voicing-lyra-dialogue/SKILL.md`
     Point all of them at Story Plan V2.2 and its §4 subsection 「沿用的寫作規則」 instead of the archived V7.1 Bible and character sheet.
2. **Chapter 1 scripts (`P0`–`S10.5`, Traditional Chinese + Japanese):**
   - Rewrite/adjust: `scene_p0.md`, `investigation_scene_p1.md`, `analysis_scene_p1_5.md`, `scene_p2.md`, `scene_0.md`, `investigation_scene_1.md`, `scene_2.md`, `investigation_scene_3.md`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md`, `investigation_scene_7.md`, `investigation_scene_8.md`, `analysis_scene_8_5.md`, `investigation_scene_9.md`, `interrogation_scene_10.md`, `scene_10_5.md`.
   - Synchronize matching `.ja.yaml` files under `docs/stories_plan/chapter_1/ja/`, preserving the 15 already-voiced lines in `investigation_scene_p1` verbatim.
   - Remove the `blue_umbrella` hotspot from `docs/stories_plan/chapter_1/investigation_scene_3.md`, `docs/stories_plan/chapter_1/investigation_scene_3.layout.json`, and the Rust test fixtures that name it (`apps/game/src-tauri/src/game/schema.rs`, `apps/game/src-tauri/tests/full_playthrough.rs`, `apps/game/src-tauri/tests/fixtures/full_scenes/story_catalog.json`, `apps/game/src-tauri/tests/fixtures/full_scenes/chapter_1/investigation_scene_1.json`).
   - Rename exhibit `北見資料盜賣紀錄` (`kitami_data_theft_record`) to `北見異常存取與匯出紀錄` (`kitami_abnormal_access_record`) everywhere — scene Markdown, `.ja.yaml`, `apps/game/src-tauri/src/game/e2e_checkpoints.rs`, `apps/game/e2e-tauri/production-journey.e2e.ts`, and the DVC-tracked evidence asset under `static/assets/evidence/` (`static/assets/evidence.dvc`) — with **zero backward-compatibility aliases**.
   - Register `潮見冴子` (`shiomi_saeko`) in `static/assets/config/characters.yaml` with `portraitMode: none` if she has direct spoken lines in `scene_p0.md` (or quote her via `旁白` so `scenes:compile` passes with zero unknown-speaker errors and zero missing-portrait warnings until `HPA-1175` lands her portrait).
   - Update `docs/audio_plans/chapter_1.sound-plan.yaml` if `scene_p0` cue tag indices shift.
   - Recompile scene outputs and refresh `packages/scripts/__snapshots__/compile-scenes.test.ts.snap` and any content-revision golden baseline.

### Explicit Non-Goals (Deferred / Separate Tickets)

- **S11–S11.3 ending rewrite:** Handled in `HPA-1176` (blocked by `HPA-1177`). Do not rewrite `scene_11.md` or `scene_11_2.md` beyond keeping any renamed exhibit reference compiling cleanly.
- **New or revised art assets:** Handled in `HPA-1175` (潮見冴子 portrait, P0 station news screen, umbrella background removal, Takase/Kurose fixes). Use existing valid placeholder backgrounds/portraits so `scenes:compile` stays at 0 warnings.
- **Japanese voice audio synthesis:** Handled in `HPA-369`. Missing voice clips for changed/new lines are expected after this PR.
- **Scene 8.5 staging / WebKit SIGABRT check:** Tracked in `HPA-826`.
- **Save backward compatibility:** No save-migration shims, exhibit ID aliases, or legacy fallbacks for old saves.
- **Engine / UI mechanics changes:** No new screens, components, choice state (`help_count` stays in `HPA-1173`), or extra hardening work.

---

## 3. Hard Invariants (Must Stay Unchanged)

- **Physical case & gameplay structure:** All 30 exhibit slots, the 89.7s door-lock merge delay trick, Miyake's rice-ball thread, `investigation_scene_p1` / `analysis_scene_p1_5` reprinted-receipt tutorial, `analysis_scene_8_5` three boards (`classify`, `order`, `threshold`), first six `interrogation_scene_10` questions, `scene_10_5` release with Miyake's mother, and Miyake 三宅蒼太's characterization.
- **S7 structure:** Keep `investigation_scene_7.md` nearly as is, including Amamiya's anonymous thumbnail sent after police import the photos.
- **Recorded voice lines:** Keep the 15 already-voiced lines in `investigation_scene_p1.md` and `docs/stories_plan/chapter_1/ja/investigation_scene_p1.ja.yaml` **word for word**.
- **Wet umbrella sleeve:** Keep as physical evidence; only the V7.1 *blue transparent umbrella* motif/hotspot is removed.
- **Inner-voice contract (`HPA-711`):** Inner voice belongs to 相馬律 only, wraps the entire line in a single full-width `（…）` group (passing `innerVoiceUnclosed`), never appears in testimony `Line` / `Challenge` / `Default Challenge`, and is never reacted to by another character.

---

## 4. Architecture & Content Pipeline Design (YAGNI / KISS)

### Module Boundaries

Keep all changes strictly inside Lyra's existing content pipeline — no Rust runtime logic changes outside fixture/checkpoint ID updates:

```text
Authoring rules (CLAUDE.md, .claude/skills/*, chapter1_actual_writing_agent_addendum.md)
  -> Source scripts & layout (docs/stories_plan/chapter_1/*.md, *.layout.json, ja/*.ja.yaml)
  -> Asset config & evidence file rename (static/assets/config/characters.yaml, static/assets/evidence.dvc)
  -> Audio cue map (docs/audio_plans/chapter_1.sound-plan.yaml, P0 cues only if shifted)
  -> Compiler & manifests (bun run scenes:compile)
  -> Automated verification (scripts/voice/Rust/frontend/single-platform Linux packaged E2E)
```

### Canonical V2.2 Story Facts Across P0–S10.5

- **Masuda 增田圭:** KAGAMI outsourced reviewer and cleaner for the 白幕 network. Three years ago he used a sync-merge delay so corporate-negligence fatal-accident records passed their retention period before fixation and were lawfully overwritten; the company then sued Kitami's family into bankruptcy for defamation. He kept a copy of the original records on a USB as insurance. He approved that night's temporary maintenance work order himself to keep the meeting out of the summary; the merge delay ended up hiding his killer.
- **Kitami 北見修一:** Outsourced maintainer. His abnormal access and exports were years of digging for the original accident files (already overwritten); he exported only Masuda's access trails and broken fragments. Masuda summoned him to a 22:50 meeting with the work order, carrying the USB to checksum-compare Kitami's exports, and threatened him with the whistleblowing draft. Kitami killed him in despair without knowing the USB was in Masuda's pocket. Miyake landing in the summary timeline is an accident of summary aggregation, not Kitami's design. Kitami stays silent at the hearing because he has no proof and a public accusation would trigger another defamation suit against his family.
- **Masuda's USB:** Kurose still bags it for forensics in `investigation_scene_9.md`. Forensics indexes only files inside the case time window, leaving the three-year-old files "out of scope, unindexed" until `HPA-1176` (S11.2).
- **Open detail policy (3-year-old accident):** Keep the P0 news report unnamed (no company or family name) and consistent with a corporate-negligence fatal accident whose key digital records were lawfully overwritten after passing retention before fixation.

### Scene-by-Scene Design Spec

| Scene File(s) | Scope | Required Changes |
|---|---|---|
| `scene_p0.md` | Rewrite | Keep 20–30s black rain cold open. Keep only the first two café preview lines (`「吉祥寺的一間咖啡館，後場有人死了。」`, `「摘要系統只用了一夜，就替這件事找好了兇手。」`) and drop the rest (repeats S0). Remove the blue-sign reflection on transparent umbrellas and the wet osmanthus bush lines. Add station-screen news report: bereaved family's review request for a 3-year-old corporate negligence death rejected, non-prosecution stands because key records were not fixed in time and passed retention (no company or family named). First appearance of crisis PR consultant **潮見冴子** speaking for the company (existing valid background/speaker config until `HPA-1175`), followed by KAGAMI pilot expansion news. |
| `investigation_scene_p1.md`, `analysis_scene_p1_5.md` | Dialogue rewrite | Keep all 15 voiced lines in `investigation_scene_p1` verbatim and write around them. Open from Hayasaka receiving a procedural rejection on an ordinary small case. Establish Soma as a pragmatist holding impatience down with order, Hayasaka's "at least paper is something you can touch", and her wariness about Soma's quiet look. Do not reveal her Chapter 3 backstory. |
| `scene_p2.md` | Light edit | Add one flat office-worker phone call for Masuda mentioning only that "that thing from three years ago passed its retention period, archived per procedure, no overtime today". No door-lock jargon, no villain reveal. |
| `scene_0.md`, `investigation_scene_1.md`, `scene_2.md` | Dialogue pass | Shift Soma from trusting the summary to seeing that the system is nearly impossible to beat without connections. In `investigation_scene_1.md`, keep the broken coffee machine on the desk and add Hayasaka's handwritten `「待修／勿按」` note, which Soma presses anyway. In `scene_2.md` on the hearing steps, frame the first split: "the door is too narrow" vs. "cross the line and you lose your standing". |
| `investigation_scene_3.md`, `investigation_scene_3.layout.json`, `interrogation_scene_4.md`, `scene_5.md`, `scene_6.md` | Light edit + hotspot removal | Remove `blue_umbrella` hotspot from `investigation_scene_3.md` and `investigation_scene_3.layout.json` (wet umbrella sleeve evidence stays). Remove Soma's osmanthus hand-pause in `investigation_scene_3.md` (bar scent and `osmanthus_sign` pause). In `interrogation_scene_4.md` (police waiting area), add the delivery-bike parking warning slip falling from Miyake's bag; Hayasaka picks it up, turns it face down under the case file, and says nothing. Rewrite `scene_5.md` forced loss as Soma's held-down impatience breaking loudly (prosecution imminent, pushing unfixed leads in front of Miyake's mother and hitting a wall) — loud impatience, not rookie naivety or quiet "cold fire". Audit `scene_6.md` for V7.1 symbols. |
| `investigation_scene_7.md`, `investigation_scene_8.md` | Light edit | Keep `investigation_scene_7.md` almost unchanged (retain Amamiya's anonymous thumbnail after police import photos). In `investigation_scene_8.md`, remove the blue umbrella from `front_doorway`'s description and strip any osmanthus trauma pause; preserve S8 as Soma's impulsive wrong accusation and argument before the approved fragment is deduced. |
| `analysis_scene_8_5.md` | Targeted addition | Keep all three boards unchanged. Add one unspoken inner-voice line after the boards (Hayasaka does not react): `「（想讓這一晚消失，其實不難。少固定這一頁，審查會上不申請片段——檢方連門邊都摸不到。）」`. |
| `investigation_scene_9.md` | Partial rewrite | Temporary maintenance work order names Masuda himself as approver. Rename `evidence:kitami_data_theft_record` (`北見資料盜賣紀錄`) → `evidence:kitami_abnormal_access_record` (`北見異常存取與匯出紀錄`) and update `Description`/`Details` so Masuda's draft frames the abnormal access as theft rather than asserting a buyer chain. Keep memo `「22:50 雨鐘／校驗值確認／K」`; update draft note (`masuda_whistleblower_draft`) so Masuda brought the USB to checksum-compare the fragments Kitami exported (remove buyer-chain wording in `L055` and evidence `Details`). Change S9 closing line `「他從頭到尾，沒答買家是誰。」` → `「他從頭到尾，沒說自己在找什麼。」`. Keep Kurose bagging Masuda's USB for forensics. Make Kitami's confrontation double-edged and restrained; rewrite Hayasaka's `L067` to drop `盜賊` and press through procedure. |
| `interrogation_scene_10.md` | Final Q + Outro | Keep Q1–Q6 unchanged. Update Q7 (`q_p6`) `Contradiction:` to `evidence:kitami_abnormal_access_record`. Rewrite `On Correct` (`L101`) to attribute the theft framing to Masuda's draft (e.g., `「增田的草稿把北見寫成盜賣嫌疑人。草稿一送出，他就完了。」`); keep "contract review is the next day" only as Kitami's own claim. In Kitami's speech, remove `「我只是想趕在被換掉之前，替自己先找好下一步。」`. As Kitami is led out, add his line that names and accuses no one: `「那一晚的每一秒，你們都排好了。……三年前那一晚，誰來排？」`. Passing Miyake's mother, he stops, lowers his head, and says nothing. |
| `scene_10_5.md` | Targeted audit | Keep Miyake's release with his mother intact. Update `L010` to remove `「買家是誰，證據還沒有說。」` and align exhibit wording with `北見異常存取與匯出紀錄`. Verify zero V7.1 symbols. |

### Evidence ID & Asset Contract Change

- **Renamed exhibit:** `kitami_data_theft_record` → `kitami_abnormal_access_record` (`北見異常存取與匯出紀錄`).
- **Compiler asset mapping:** `packages/scripts/compile-scenes/assets/` resolves `evidence.<id>` directly to `/assets/evidence/<id>.png`, which is stored in the DVC-tracked directory `static/assets/evidence/` (`static/assets/evidence.dvc`).
- **Clean break (no alias):** Rename `static/assets/evidence/kitami_data_theft_record.png` → `static/assets/evidence/kitami_abnormal_access_record.png` and update `static/assets/evidence.dvc` (or confirm exact file path in the hydrated workspace), update `apps/game/src-tauri/src/game/e2e_checkpoints.rs` and `apps/game/e2e-tauri/production-journey.e2e.ts`, and do not add legacy save aliases.

### Key Trade-offs

- **No compatibility alias for renamed ID:** Follows the project's pre-release save policy and keeps compiler schemas, Rust state, and E2E checkpoints clean.
- **Placeholder visual/speaker handling in `P0`:** Keeps `HPA-1177` unblocked from `HPA-1175` while preserving `scenes:compile` at 0 asset warnings.
- **Single-PR delivery:** Updating authoring docs/skills, zh+ja scripts (`P0`–`S10.5`), fixtures, and compiled outputs together avoids leaving the repo split across V7.1 and V2.2 rules.
