---
name: designing-lyra-sound-assets
description: Use when designing Lyra chapter BGM, BGS, or SFX plans before audio catalog updates, scene cue application, or ElevenLabs generation.
---

# Designing Lyra Sound Assets

## Overview

Design chapter audio as YAML: reusable catalog sounds, proposed BGM/BGS/SFX,
and approved BGM/BGS cue targets. Never generate, call ElevenLabs, edit
markdown, or return only chat.

## When to Use

Use for planning, revision, approval triage, validation prep, or reuse decisions
before `audio:apply` / `audio:generate`. Do not use for generation, catalog
writes, prose edits, or applying approved plans.

## Quick Reference

| Pressure | Required response |
| --- | --- |
| "Quick list" | Durable YAML shape, not dotted-ID bullets. |
| "Good sounds approved" | `proposed` unless exact entry IDs were approved. |
| "Generate/apply now" | No `audio:generate`; apply only after explicit approval. |
| "Add SFX cues" | Keep SFX in `entries` / `rejected`; never in `cues`. |
| "Reuse existing" | Read catalog/files and record `catalogSnapshot`. |
| "Long BGM track" | Default to 45s; keep BGM 30-60s unless explicitly approved. |

## DVC Hydration (mandatory, before planning)

Audio bytes are DVC-tracked media (see "Binary assets (DVC)" in `CLAUDE.md`;
`requirements-dvc.txt`, `.dvc/config`, and the pointers land with Task 1 of
the migration). **Until Task 1 lands, skip this entire section**: do not run
any `dvc` commands (there is no pinned installation or DVC repository yet, so
they can fail) — plan from the tree as-is, exactly as before. Once Task 1
lands: this skill reads `static/assets/audio/**` to build `catalogSnapshot`
and reuse decisions, so an unhydrated tree would silently mis-plan: tracked
files look missing and get proposed again as new paid generation. Before
planning:

1. Run `git status` **and** `dvc status`. Install puts nothing on `PATH`:
   activate `.venv-dvc` first (`source .venv-dvc/bin/activate`) or prefix
   commands with the pinned path (`.venv-dvc/bin/dvc ...`) — see `CLAUDE.md`.
   Preserve any in-progress media edits — never force-checkout or
   auto-restore over them.
2. If `static/assets/audio/` is not hydrated (missing previously tracked
   OGGs), hydrate first: `dvc checkout static/assets/audio.dvc` from the
   local cache, or `dvc pull -j 4` when the cache is incomplete. Only then
   does a missing catalog file mean a genuinely unauthored sound.

Planning itself changes no media bytes, so no `dvc add` is needed for the
plan. The publication handoff after approved generation applies **once
Task 1 of the migration has landed** (pointers/config exist) and lives
outside this skill: whoever runs `audio:generate` (or edits audio by hand)
must `dvc add` the affected directory (`static/assets/audio`), commit the
pointer with the catalog/plan YAML, and `dvc push -j 4` **before** pushing
Git. **Until Task 1 lands, retain the existing pre-DVC Git workflow**:
generated audio bytes are committed to Git with the catalog/plan YAML, as
before, and there is no DVC publication step yet. `audio:generate` (including `--dry-run`) is hydration-guarded
and fails before planning/provider calls on an unhydrated tree, but that is
a backstop — hydrate before relying on any missing-audio list, and never
rely on Husky hooks (GitHub MCP/web and `HUSKY=0` bypass them). Approval
boundaries are unchanged: vague approval stays `proposed`, and nothing in
this hydration step authorizes generation or charges credits.

## Inputs

Read `docs/stories_plan/chapter_<N>/`, plus its `chapter.md`, manifest scenes,
`static/assets/config/audio.yaml`, `static/assets/audio/**`, and any existing
plan. (Once Task 1 lands: hydrate `static/assets/audio/` first — see "DVC
Hydration" above.)

Evidence must be actual file contents and line numbers. Do not infer unlisted
scenes.

## Output

Write `docs/audio_plans/chapter_<N>.sound-plan.yaml` with:
`schemaVersion: 1`, `chapterId`, `sources`, `catalogSnapshot`, `entries`,
`cues`, and `rejected`.

`catalogSnapshot` records existing `bgm`, `bgs`, and `sfx` IDs, including empty
arrays. Entries need snake_case `id` with no dots/prefix, `channel`, `status`,
`loop`, `intendedDurationSeconds`, English `prompt`, `reuseRationale`, and
evidence `{ file, line, note }`. Use `approved` only for exact user-approved
IDs; otherwise use `proposed`.

## Minimal YAML Example

```yaml
schemaVersion: 1
chapterId: chapter_1
sources:
  - docs/stories_plan/chapter_1/chapter.md
catalogSnapshot: { bgm: [], bgs: [], sfx: [] }
entries:
  - id: street_rain_awning
    channel: bgs
    status: proposed
    loop: true
    intendedDurationSeconds: 60
    prompt: Seamless awning rain, no voices.
    reuseRationale: No catalog match; reusable rain BGS.
    evidence:
      - { file: docs/stories_plan/chapter_1/scene_6.md, line: 3, note: rain under awning }
  - id: phone_alert_vibration
    channel: sfx
    status: proposed
    loop: false
    intendedDurationSeconds: 1
    prompt: Muted phone vibration.
    reuseRationale: Emphasized feedback accent.
    evidence:
      - { file: docs/stories_plan/chapter_1/scene_6.md, line: 24, note: phone alert }
cues:
  - { file: docs/stories_plan/chapter_1/scene_6.md, visualUnit: tag_001, bgs: street_rain_awning }
rejected:
  - { file: docs/stories_plan/chapter_1/scene_6.md, line: 18, sound: ordinary footsteps, reason: incidental movement }
```

## Rules

- `cues` may contain only approved/generated `bgm` and `bgs`; never `sfx`.
- `visualUnit` must identify an existing scene tag or visual unit.
- BGM is sparse major-beat music; BGS is acoustic environment; SFX is only for
  emphasized, repeated, or player-feedback actions.
- BGM should be a short loopable track: default 45 seconds, normally 30-60
  seconds. Do not plan multi-minute BGM unless the user explicitly approves the
  credit cost.
- Stage directions are evidence, not automatic sound requests.
- Prefer reuse; reject incidental footsteps, prop handling, clothing rustle,
  rain already covered by BGS, and similar texture.
- Hand-derived SFX (e.g. a short UI tick sliced from a longer generated SFX via
  `ffmpeg`) may use `provider: local-ffmpeg` with `outputPath` and
  `normalizationNotes` describing the derivation. These entries are outside the
  `audio:generate` ElevenLabs tooling by design: the source asset is generated
  through the normal pipeline, then the derived clip is produced locally. Keep
  such derivations one-off and documented in the plan; if the pattern recurs for
  more than one SFX family, escalate to a shared tooling step rather than
  hand-deriving each clip.

## Red Flags

Stop if you would return chat-only bullets, use dotted IDs, omit required keys,
mark vague approval as `approved`, add SFX under `cues`, invent evidence, call
ElevenLabs, run `audio:generate`, or set BGM above 60 seconds without explicit
approval. Also stop if the plan is built from an unhydrated `static/assets/audio/`
tree (tracked files missing): hydrate (`dvc checkout`/`dvc pull`) and re-check
`dvc status` before recording `catalogSnapshot` — never plan paid replacements
for sounds that already exist in DVC.

## Verification

After writing a plan, run:

```bash
bun run audio:validate docs/audio_plans/chapter_<N>.sound-plan.yaml
```

Report validation and entries still needing approval. If it fails, fix the
plan, not scenes, catalog, or generated resources.

## Common Mistakes

- Writing a free-form draft instead of the YAML plan file.
- Encoding channel in the ID, such as `bgm.rain`, instead of `channel: bgm`.
- Omitting `catalogSnapshot`, `rejected`, or real evidence lines.
- Treating SFX as cueable scene metadata in v1.
- Planning from an unhydrated audio tree (once Task 1 has landed): a missing
  previously tracked OGG is an unpulled checkout, not a gap to fill with new
  paid generation.
- Publishing generated audio (post-Task-1) by committing bytes to Git, or
  pushing Git pointers before `dvc add static/assets/audio` +
  `dvc push -j 4`. (The generation run owns this handoff; this planning
  skill never does the upload itself. Pre-Task-1, bytes are committed to Git
  as before.)
