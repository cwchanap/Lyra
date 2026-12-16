# CLAUDE.md

This file provides guidance to Claude Code and other coding agents working in
this repository.

## Commands

Package manager is **bun**, pinned to `bun@1.3.1` (see `packageManager` in the
root `package.json` and `bun.lock`). The repo is a Turborepo
workspace with apps under `apps/*` and shared libraries under `packages/*` (see
"Shared packages" below); use the root scripts for orchestration and
`bun run --cwd apps/<app>` when targeting one app directly. Lyra supports the
Tauri app dev loops, not browser-only dev as a primary workflow.

- `bun run dev` - run both Tauri desktop apps through Turbo: the game and the
  investigation layout editor. Turbo runs each app's `dev:frontend` and
  `dev:tauri` tasks as separate persistent processes.
- `bun run dev:game` - run only the game Tauri app. Turbo starts Vite on port
  1420 and separately runs `dev:tauri`, which compiles scenes before launching
  the Rust shell with HMR. Its `tauri.dev.conf.json` override uses
  `com.chanwaichan.lyra.dev`, so Tauri development saves use a separate
  application-data directory; see the
  [HPA-540 pre-release save compatibility policy](docs/superpowers/specs/2026-08-03-hpa-540-pre-release-save-compatibility-policy.md).
- `bun run dev:editor` - run only the layout editor Tauri app. Turbo starts the
  editor Vite dev server on port 1430 and separately launches its Rust shell
  with HMR.
- `bun run build:tauri` - produce game desktop bundles for all targets in
  `apps/game/src-tauri/tauri.conf.json`. Tauri's `beforeBuildCommand` compiles
  scenes then runs `vite build` before bundling.
- `bun run editor:build` - produce the editor desktop app bundle.
- `bun run scenes:compile` - one-shot compile. Compiles scenes from
  `docs/stories_plan/` plus `static/assets/config/` into Tauri resource JSON.
  It always generates the runtime-required `story_catalog.json`; repair a
  stale local resource tree with exactly `bun run scenes:compile`.
- `bun run scenes:watch` - watch authored scene Markdown and asset YAML while
  iterating on story content.
- Standalone frontend dev/build (bare Vite, `bun run build`, or a direct Tauri
  build that bypasses scene compilation) is **not** guarded by the DVC
  hydration check — hydrate the media and run `bun run scenes:compile` first,
  or prefer the supported Tauri entry points (`dev:game`, `dev:editor`,
  `build:tauri`, `editor:build`), which compile the real tree through the
  guard. See "Binary assets (DVC)" below.
- `bun run evidence-sources:audit` - audit investigation-scene evidence
  carriers (evidence ↔ hotspot/topic wiring) for drift; pairs with the
  `auditing-investigation-evidence-sources` skill.
- `bun run audio:validate <plan.yaml>` - validate a durable sound plan.
- `bun run audio:apply <plan.yaml> [--check]` - apply approved BGM/BGS cues and
  catalog entries without network access.
- `bun run audio:generate <plan.yaml> --dry-run [--only <id>] [--force]` - list
  approved audio that would be generated without network access or an API key.
- `bun run audio:generate <plan.yaml> [--only <id>] [--force]` - generate
  approved audio through ElevenLabs. Requires `ELEVENLABS_API_KEY`, read from
  `packages/scripts/.env` (see `packages/scripts/.env.example`) or from the
  environment:
  - `ELEVENLABS_API_KEY=... bun run audio:generate <plan.yaml>`, or
  - put `ELEVENLABS_API_KEY=...` in `packages/scripts/.env` (gitignored) and
    run the command directly.
  - BGM generation is credit-heavy; keep loopable BGM plans around 30-60
    seconds unless the user explicitly approves longer music.
  - If ElevenLabs returns `402 Payment Required` or a payment-method-required
    error, treat it as insufficient remaining credit or billing/API access for
    the current account. Do not retry with `--force`; ask the user to top up,
    enable API billing, or upgrade before generating that entry. (`audio:generate`
    detects this and exits with code 3 — distinct from the generic failure
    code 1 and the usage/diagnostic code 2 — printing the top-up guidance.)
  - `audio:generate` shells out to `ffmpeg` (with the `libvorbis` encoder) to
    transcode ElevenLabs MP3 to the `.ogg` files the runtime expects. A local
    `ffmpeg` build with `libvorbis` is therefore a runtime prerequisite;
    without it, generation fails at the transcoding step.
- `bun run voice:sync <chapter_N>` - rebuild the chapter's Japanese locale
  scripts (`docs/stories_plan/<chapter_N>/ja/<scene>.ja.yaml`) from the compiled
  dialogue. It first appends a line ID (` {#L012}`, unique within the scene
  file) to every spoken line of the chapter's scene Markdown that has none,
  then adds an untranslated entry per new ID, keeps existing entries, and
  moves translated entries whose line was deleted into the file's `stale`
  list. It also gives each translated line of a role marked
  `approved` in `static/assets/config/voice_cast.yaml` a clip ID
  (`ch<N>_<characterId>_<nnnn>`, never renumbered or reused). It compiles into
  a temporary directory and never touches the generated resource tree. Like
  `voice:generate` it is hydration-guarded (exit 2 on an unhydrated migrated
  tree): clip IDs are picked from the `.ogg` files on disk, so missing media
  would let a surviving clip's number be reused for a different line.
- `bun run voice:validate <chapter_N> [--strict] [--verbose]` - check those
  scripts and `docs/stories_plan/ja_glossary.yaml` against the compiled
  dialogue. Lines without an ID, missing, untranslated or stale entries,
  lines that changed since translation, speakers without a glossary entry
  and clips of roles with no approved voice are warnings; `--strict` fails
  on them.
- `bun run voice:audition <characterId>` (flags `--candidate <voiceId>`,
  `--dry-run`, `--force`) - record the role's `auditionLines` with each
  shortlisted voice in `voice_cast.yaml` into the gitignored
  `.voice-auditions/<characterId>/` folder, for the owner to listen to before
  picking a voice. Never commit audition files.
- `bun run voice:generate <chapter_N>` (flags `--scene <file.md>`,
  `--speaker <characterId>`, `--only <clip>`, `--dry-run`, `--force`) -
  generate Japanese voice clips through ElevenLabs text-to-speech into
  `static/assets/voice/ja/<clip>.ogg` (silence trimmed, -18 LUFS, mono Ogg
  Vorbis via `ffmpeg`). Refuses when `voice:sync` would change the scripts.
  Regenerates only clips whose recorded `ttsHash` no longer matches; writes
  `ttsHash` and `generatedAt` back into the script. `--dry-run` prints the clip
  count and character total and needs no key; get the owner's OK on that total
  before a paid run. Uses `ELEVENLABS_API_KEY` and exit code 3 exactly like
  `audio:generate`: on exit 3 do not retry with `--force`. The SOP is the
  `generating-lyra-voice-clips` skill; each role's picked voice and its cast
  record live in `static/assets/config/voice_cast.yaml`.
- `bun run check` / `bun run check:watch` - type-check Svelte + TS
  (`svelte-kit sync && svelte-check`). Run before declaring frontend work done.
- `bun run check:scripts` - type-check `packages/scripts` (compiler + audio
  tooling) under strict flags (`exactOptionalPropertyTypes`,
  `noUncheckedIndexedAccess`) via `tsconfig.scripts.json`. Enforced in CI.
  Run after changing compiler/audio logic.
- `bun run test` / `bun run test:watch` - Vitest unit tests for frontend logic
  and compile-script tests. Root `test` runs two runners in sequence:
  `test:scripts` (the `packages/scripts` compiler/audio suite via
  `vitest.scripts.config.ts`) and then `turbo run test` (each app's own test
  task); when a run fails, check which half. Run a single file with
  `bun run --cwd apps/game test src/lib/state/mode.test.ts` or a single case with
  `bun run --cwd apps/game test -t "test name"`.
- `bun run --cwd apps/game test:e2e:smoke` - packaged E2E **smoke** proof:
  build a **debug** Tauri binary with Cargo feature `e2e` (embedded WebDriver,
  identifier `com.chanwaichan.lyra.e2e`), then run the expanded smoke suite
  (including the Beat 8.5 semantic save/continue slice). Production scene
  resources and a production frontend bundle (`import.meta.env.DEV === false`)
  are used. This is the exact command non-draft PRs and the nightly schedule
  run in CI.
- `bun run --cwd apps/game test:e2e:all` - packaged E2E **full** proof: same
  build, then every suite in the canonical registry (`--attempts 2`). The
  manual `E2E Full` workflow runs the same registry split across three
  steps: unopted suites with `--attempts 2`, gameplay with `--attempts 2`
  and scoped XTEST opt-in, then production-journey with `--attempts 1`
  and scoped XTEST opt-in. The journey cannot burn a retry inside the
  360-minute job ceiling.
- Focused packaged E2E commands (`test:e2e:gameplay`, `test:e2e:capture-proof`,
  `test:e2e:save`, or a bare `test:e2e:<suite>:run` /
  `node apps/game/scripts/run-save-e2e.mjs --suite <id>`) are for **local
  debugging only**; CI runs only smoke or full. The runner takes just
  `--suite <id>` (repeatable), `--full`, and `--attempts 1|2`. A guard
  (`apps/game/scripts/require-e2e-binary.mjs`) fails fast with a clear message
  if the E2E binary is missing.
- CI packaged E2E contract: every non-draft pull request and the nightly
  schedule run the smoke job (`tauri-e2e-pr-smoke`); the nightly run keeps
  main's E2E build cache warm for PR smoke. The full job (`tauri-e2e-full`)
  lives in its own `E2E Full` workflow (`.github/workflows/e2e-full.yml`),
  whose only trigger is a manual `workflow_dispatch` (Actions tab, Run
  workflow). A push to main runs CI without packaged E2E. Tag pushes
  do not trigger CI. Both packaged E2E jobs use `xvfb-run -a` to run
  the same commands headlessly.

- Packaged E2E runs require both the Rust `e2e` feature and `VITE_E2E=true`
  (both set by `apps/game/scripts/build-e2e.mjs`). Checkpoint IPC and its
  frontend bridge are absent from ordinary builds; do not use `dev:game` as
  checkpoint evidence. The packaged checkpoint contract must travel through the
  frontend's normal game-state application path.
- Packaged E2E keyboard input modes (save-management delete journey): by
  default every platform uses the reduced fallback — JS click handlers plus a
  synthetic WebDriver Tab that the dialog's JS cycling handles — which sends
  no OS-global input and is CI-only coverage, not trusted proof. Real
  HID-level keys (`sendTrustedKey`, macOS System Events) are an explicit
  opt-in: set `LYRA_E2E_TRUSTED_KEYS=1` in the environment and run on macOS
  only; without it the helper refuses before touching any process. The
  opt-in requires macOS Accessibility permission for `osascript`/System
  Events, an idle desktop (no human actively using the machine), and still
  carries a residual unavoidable focus race: the app is activated and keys
  are posted system-wide, and while PID/binary/frontmost checks narrow the
  window, they cannot make wrong-app delivery impossible — process isolation
  is best-effort, never guaranteed. Suites print the selected input mode;
  trusted-input macOS UAT and final packaged coverage gaps stay explicitly
  disclosed, never claimed as trusted proof.
- Packaged E2E trusted input on Linux (production-journey commission →
  scene_2 focus segment, gameplay's first-map Tab/Enter proof, and the
  HPA-852 scene-nav pointer/keyboard and seven named investigation target proofs):
  the embedded WebDriver `browser.keys`
  reaches the app only as synthetic DOM KeyboardEvents (no native focus
  traversal). The user newly authorized extending the existing private-Xvfb
  opt-in to scene-nav pointer scrolling/clicking and Tab/Enter in Task 3 fix
  round 1. The user additionally authorized only `stacked_ledgers`,
  `workorder`, `access_permission_list`, `material_kit_list`, `to_confront`,
  `stream_wall_screen`, and `ob_van_monitor` in their fixed authored scenes.
  This is not blanket OS-input permission: only these scopes may use XTEST via
  `xdotool`. Run it only inside a private `xvfb-run` display:

  `LYRA_E2E_XVFB_TRUSTED_KEYS=1 xvfb-run -a bun run --cwd apps/game test:e2e:all`

  Prerequisites: `xvfb` (provides `xvfb-run`/`Xvfb`; pulls `xauth`),
  `xdotool`, `x11-utils` (`xprop`, `xdpyinfo`), Python 3 and `libX11.so.6`.
  When xdotool cannot identify a client window, a read-only XQueryPointer
  probe requires the pointer's direct root child to be the verified app window.
  Even with the opt-in,
  every input event still requires the full verifier chain — `xvfb-run` as a
  strict ancestor of the WDIO worker, exactly one `-auth`-bound Xvfb child
  serving `DISPLAY`, a securely permissioned `XAUTHORITY` with usable
  cookies plus live authorized/rejected `xdpyinfo` probes, the exact e2e
  binary as the app process, one visible window it owns, and X input
  focus on it before and after the event. Pointer events also require current
  hit-tested allowlisted target bounds, matching window/viewport geometry, and, for
  presses/releases, the verified window and coordinates under the pointer.
  Unproven delivery is inconclusive; input is never sent to a shared or
  unverified display. A press is tracked before its command is sent; cleanup
  releases use the full verifier. If a release cannot be verified, or press
  delivery remains ambiguous, or a test times out, the run fails and neither
  later tests nor retries may use that display. Each verified Xvfb instance
  is claimed by exactly one opted-in runner, even after a successful run;
  start a fresh `xvfb-run` with a fresh authority pathname for another
  invocation. Claims persist in the OS account's
  `~/.cache/lyra-e2e-x11-claims/` even if an Xauthority directory is removed;
  that directory and its parents must be securely owned and not writable by
  other users. With `--attempts 2`, an opted-in run retries only a safe,
  cleaned-up failure before any WDIO phase starts; once a phase starts,
  failures are not retried on that display.
  These checks cannot eliminate races between probes.
  The manual `E2E Full` workflow sets this opt-in separately on its
  gameplay and production-journey steps; the other suites and desktops never
  send this trusted input. Without the opt-in the map keyboard case is
  skipped and explicitly reported as inconclusive; it never falls back to a
  click or claims a keyboard pass. Scene-nav pointer and keyboard proof are
  likewise inconclusive without trusted delivery, while the scripted
  active-chip scroll check still runs. Once a trusted input is delivered,
  broken scrolling, focus, visibility or activation fails the assertion.
  Without the opt-in the journey's focus
  segment still runs its click-transition probes, records the
  keyboard-modality coverage gap (`focus-coverage-gap.json`), and drains
  the transition through the scripted DOM-click path so the organic
  route continues.

- Each run writes
  `apps/game/e2e-artifacts/save-e2e/runs/<run-id>/run-result.json` plus guarded
  per-attempt output directories; CI uploads a single `tauri-e2e-smoke` or
  `tauri-e2e-full` artifact. To reproduce a CI failure, run the same command
  locally (`test:e2e:smoke`, or `test:e2e:all` for a full-job failure —
  the workflow's gameplay and production-journey steps additionally need the
  `LYRA_E2E_XVFB_TRUSTED_KEYS=1 xvfb-run -a` prefix shown above for their
  keyboard and named-target pointer coverage) and inspect its `run-result.json` and failure
  artifacts under `e2e-artifacts/save-e2e/runs/`.
- `bun run --cwd apps/game check:e2e` - type-check the WDIO e2e specs and
  `wdio.conf.ts` via `tsconfig.e2e.json` (separate from svelte-check, which
  excludes `e2e-tauri/**`). Wired into CI after svelte-check.
- Production UI coupling lives in
  `apps/game/e2e-tauri/production-anchors.ts`.
- The root `package.json` `overrides` pins `@wdio/native-utils` to `2.5.0` so
  every transitive WDIO consumer resolves the same version (dedup across the
  `@wdio/tauri-service` / `webdriverio` tree). Bump only after verifying the
  WDIO suite still type-checks and runs.
- `bun run lint:all` - ESLint, Prettier check, Rust format check, and Rust
  clippy with warnings denied. `lint` / `lint:fix` run `svelte-kit sync`
  (`--cwd apps/game sync`) before ESLint, so linting regenerates `.svelte-kit/`
  and will fail if that sync fails.
- Rust-side checks can be run through package scripts
  (`bun run rust:fmt`, `bun run rust:lint`) or directly with
  `cargo check --manifest-path apps/game/src-tauri/Cargo.toml` /
  `cargo clippy --manifest-path apps/game/src-tauri/Cargo.toml` /
  `cargo test --manifest-path apps/game/src-tauri/Cargo.toml`. Rust unit tests
  live alongside the code, with integration coverage under
  `apps/game/src-tauri/tests/`.

## Architecture

Two-process game desktop app: a **SvelteKit SPA frontend** rendered inside a
**Tauri 2 (Rust) shell**. The production game lives in `apps/game`; the
developer-only investigation layout editor lives in `apps/layout-editor`.

- **SPA mode is mandatory.** `apps/game/src/routes/+layout.ts` sets `export const ssr = false;` and `apps/game/svelte.config.js` uses `@sveltejs/adapter-static` with `fallback: "index.html"`. Tauri serves the static build — there is no Node server. Do not introduce `+page.server.ts`, `+server.ts`, hooks that assume a server, or any feature that requires SSR/endpoints.
- **Frontend → Rust IPC** goes through `@tauri-apps/api`'s `invoke("command_name", { args })`. Rust commands are registered in `apps/game/src-tauri/src/lib.rs` via `tauri::generate_handler![...]` and annotated with `#[tauri::command]`. Adding a new command requires both: define the `#[tauri::command] fn`, then add it to `generate_handler!`.
  - **Arg naming:** Tauri converts JS arg keys to snake_case across the bridge, so the frontend passes `{ hotspotId }` and the Rust signature takes `hotspot_id: String`. Conversely, all serializable domain types in `apps/game/src-tauri/src/game/schema.rs` use `#[serde(rename_all = "camelCase")]`, so Rust `last_feedback` becomes TS `lastFeedback`. New types must follow the same attribute or the frontend will see snake_case keys.
  - **Shared state:** long-lived state lives in `AppState { engine: Mutex<Option<GameEngine>> }`, registered with `.manage(...)` in `lib.rs`. Commands that touch it take `state: tauri::State<'_, AppState>` and lock the mutex; map poison errors to a typed `GameError` (see `unavailable_error()`).
  - **Error contract:** commands return `Result<T, GameError>` where `GameError { code, message }` is serializable. The frontend's `normalizeError` (`apps/game/src/routes/+page.svelte`) reads `error.message`; new error paths should construct a typed error rather than `panic!` or stringly-typed errors.
- **Entry points:** `apps/game/src-tauri/src/main.rs` is a thin shim that calls `lyra_lib::run()` from `apps/game/src-tauri/src/lib.rs` (the `_lib` suffix is required to avoid a Windows name collision per the Cargo.toml comment). Window config (size, title, CSP) lives in `apps/game/src-tauri/tauri.conf.json`.
- **Permissions** for Tauri APIs are allow-listed in `apps/game/src-tauri/capabilities/default.json`. New plugins/APIs the frontend calls usually need a corresponding permission entry here or `invoke` will be rejected at runtime.
- **Vite dev server** is pinned to port 1420 with `strictPort: true` (`apps/game/vite.config.ts`) because Tauri expects that exact port. `src-tauri/**` is excluded from the watcher so Rust changes don't trigger frontend reloads.

## Shared packages (`packages/*`)

The workspace packages are the source of truth for their respective surfaces:
shared runtime/editor contracts live in `@lyra/asset-paths` and
`@lyra/scene-types`, while compiler and audio tooling lives in `@lyra/scripts`.
Keep this logic in packages rather than duplicating it in app-specific code —
that is what prevents silent drift in the emitted JSON/wire contract:

- `@lyra/asset-paths` - converts typed `assetId`s (e.g.
  `portrait.hayasaka_akane.concerned`) to public URL paths. Consumed by the
  build-time manifest (`packages/scripts/compile-scenes/assets/manifest.ts`),
  the runtime resolver (`apps/game/src/lib/assets/story-assets.ts`), and the
  editor preview (`apps/layout-editor/src/lib/editor-assets.ts`).
- `@lyra/scene-types` - the byte-identical compiler/editor subset of scene-graph
  wire types, not the full runtime scene JSON. Add a new shared `EvidenceSource`
  variant or layout shape here, not on one side. `DialogueItem` is deliberately
  NOT shared (the editor keeps a narrower rendering view).
- `@lyra/dialogue-locale` - the translated-dialogue contract shared by the
  compiler and the game: the line key that matches a spoken line to its
  translation (speaker, Chinese text, expression), the supported locales, the
  `dialogue_locale.<locale>.json` manifest types, and the inner-voice (心聲)
  rule: a spoken line whose whole text is one full-width `（…）` group. The
  game shows it as a thought; the compiler rejects a spoken line that opens
  with `（` but is not wholly wrapped.
- `@lyra/scripts` - the compile-scenes pipeline plus audio tooling (formerly the
  root `scripts/` directory). The root `scenes:*`, `audio:*`, and
  `evidence-sources:audit` scripts delegate here via
  `bun run --cwd packages/scripts <task>`.
- `@lyra/shared` - deliberately narrow alpha-crop helpers
  (`alphaBoundsFromImageData`, `cropVariablesForAlphaBounds`) that compute the
  visible bounds of an RGBA standee/portrait and emit the `--crop-*` CSS
  variables the runtime uses to crop sprites. Single source of truth shared by
  the game (`InvestigationSceneSurface.svelte`) and the editor
  (`layout-geometry.ts`); keep unrelated shared utilities out of this package.

## Scene Pipeline

Lyra's playable content is compiler-driven:

1. Authored Markdown lives under `docs/stories_plan/`.
2. Asset policy/catalog YAML lives under `static/assets/config/`.
3. `packages/scripts/compile-scenes.ts` validates and emits runtime JSON under
   `apps/game/src-tauri/resources/scenes/` and asset manifests/reports under
   `apps/game/src-tauri/resources/assets/`.
4. Rust loads scenes and asset manifests from `BaseDirectory::Resource`.
5. Svelte renders the typed game/view state returned by Rust commands.

Keep the ownership boundary intact:

- Do not hand-edit generated JSON in `apps/game/src-tauri/resources/scenes/` or
  `apps/game/src-tauri/resources/assets/`; regenerate it with `bun run scenes:compile`.
- Only `.gitkeep` files are tracked in those generated resource directories.
  Generated JSON may appear locally after compile/build and is intentionally
  ignored.
- `scenes:compile` also writes `resources/assets/dialogue_locale.ja.json`:
  each chapter's spoken lines with their Japanese text and, when the script
  names a `voice.clip` whose `.ogg` exists under `static/assets/voice/ja/`, a
  `voice.ja.<clip>` asset ID. The game reads it through the
  `get_dialogue_locale` command and `DialogueBox` plays the clip. Missing
  translations and clips are locale warnings, never errors.
- `story_catalog.json` is always compiler-generated and required at runtime,
  including when no authored `story_catalog.md` exists. Do not hand-edit or
  commit it; repair a stale local resource tree with exactly
  `bun run scenes:compile`.
- Writers author semantic intent only: dialogue, scene tags, prompts, speaker
  expression IDs, and audio IDs. Writers must not author filesystem paths.
- Durable sound plans live under `docs/audio_plans/`; apply them through the
  audio tooling rather than hand-editing generated resources.
- `static/assets/config/audio.yaml` is the source catalog for `bgm`, `bgs`, and
  `sfx` channels. Authored scenes and sound plans reference semantic audio IDs,
  not generated filesystem paths.
- Character IDs, expression IDs, and asset IDs become path or manifest keys, so
  keep slug validation in the compiler/config layer before generating paths.
- When asked to generate or edit raster image assets, invoke the repo-local
  `generating-lyra-image-assets` skill first. That SOP owns how Lyra agents use
  the system `imagegen` skill/tools, save project-bound outputs, normalize
  dimensions, and verify generated files. If the required `imagegen` tools are
  unavailable, tell the user to run the image request in the Codex app instead
  of substituting non-image placeholders or another generation path.

## Binary assets (DVC on Google Drive)

Runtime media bytes live in DVC backed by a dedicated Google Drive folder;
Git carries only small `.dvc` pointer files plus all text metadata. Asset IDs,
public paths, scene contracts, and save data are unchanged — only transport
moved. Design authority:
[2026-12-09-dvc-asset-migration-design.md](docs/superpowers/specs/2026-12-09-dvc-asset-migration-design.md);
implementation steps:
[2026-12-09-dvc-asset-migration-implementation-plan.md](docs/superpowers/plans/2026-12-09-dvc-asset-migration-implementation-plan.md).
For the upstream migration procedure (including the R2 migration section),
link the upstream runbook instead of duplicating it:
[Game Repo Slimming & DVC Migration Plan v2](https://docs.google.com/document/d/1MKEc9hkkty_HKuxxFdxRgTguSHZXxXJA0EsLyZBUUxI/edit?tab=t.0#heading=h.jqvxb0yc6ziv).
There is no separate Lyra runbook and no custom DVC wrapper scripts — use the
pinned `dvc` executable directly.

> **Status:** Task 1 has landed on this branch: `requirements-dvc.txt`,
> `.dvc/config`, the seven `.dvc` pointers, and the `.gitattributes` merge
> driver exist, and the runtime media is no longer in Git. A fresh checkout
> therefore has no media bytes until hydrated — install the pins and run
> `dvc checkout` / `dvc pull -j 4` (see below) before any Bun command that
> reads media. The local guard and hooks are active (the guard skips only
> pre-DVC fixture trees). The CI composite is operational; its only remaining
> prerequisite is the Viewer-only `GDRIVE_CREDENTIALS_DATA` secret, without
> which cold-cache CI pulls fail clearly rather than skip (warm-cache restores
> need no credentials). Live CI proof (Task 4) and the post-merge history
> rewrite (Tasks 5/6) are still pending — see the implementation plan.

The seven migrated directory pointers (sibling `.dvc` files, one per
directory — never `dvc add static/assets`, which would hide Git-owned
config):

| Pointer                                      | Tracked directory                         |
| -------------------------------------------- | ----------------------------------------- |
| `static/assets/backgrounds.dvc`              | `static/assets/backgrounds/`              |
| `static/assets/portraits.dvc`                | `static/assets/portraits/`                |
| `static/assets/evidence.dvc`                 | `static/assets/evidence/`                 |
| `static/assets/audio.dvc`                    | `static/assets/audio/`                    |
| `static/assets/standees.dvc`                 | `static/assets/standees/`                 |
| `static/assets/voice.dvc`                    | `static/assets/voice/`                    |
| `apps/game/src-tauri/resources/openings.dvc` | `apps/game/src-tauri/resources/openings/` |

Git-owned forever: `static/assets/config/` YAML (policy, characters, audio
catalog, voice cast), icons, test fixtures, and the `ui_mock/` review mocks
(kept in Git on purpose so reviews stay self-contained). Generated scene JSON
stays ignored and regenerated as before.

### Install and authentication

- Install the exact pins into the gitignored repo-local virtualenv. Create
  the venv with an already-installed Python 3.12 — POSIX:
  `python3.12 -m venv .venv-dvc`; Windows: `py -3.12 -m venv .venv-dvc` —
  then install with the venv's own Python, which does not exist until
  creation: `.venv-dvc/bin/python -m pip install -r requirements-dvc.txt`
  (Windows: `.venv-dvc/Scripts/python.exe -m pip install -r requirements-dvc.txt`).
  Installing
  does **not** put `dvc` on `PATH`: for interactive shells either activate
  the virtualenv (`source .venv-dvc/bin/activate`; Windows:
  `.venv-dvc\Scripts\activate`) so bare `dvc` resolves to the pinned build,
  or prefix every command with the pinned path (`.venv-dvc/bin/dvc ...` /
  `.venv-dvc/Scripts/dvc.exe ...`). Never rely on an ambient `dvc`. Hooks
  are the exception: they resolve the pinned executable from the Git root
  themselves, without shell activation, and fail with the install command
  above when it is missing. The merge driver instead uses the quoted
  repo-relative path below (drivers run from the worktree root).
- Auth is always `--local`: developer OAuth write credentials and CI's
  Viewer-only service account go in the ignored `.dvc/config.local` (or the
  `GDRIVE_CREDENTIALS_DATA` environment variable in CI's fallback step only).
  **Never** put secrets in `.dvc/config`, Git, logs, the cache, or build
  output. The committed `.dvc/config` holds only the remote name
  (`gdrive_storage`), `core.autostage true`, `jobs 4`,
  `gdrive_acknowledge_abuse true`, and the cache dir set from the repo root
  with `dvc config cache.dir .dvc/cache` (stored as `dir = cache` in
  `.dvc/config`, relative to `.dvc/`, resolving to `<repo>/.dvc/cache` — the
  CI composite asserts this resolution before restore; overridable
  per-worktree, see below).
- Fresh clone: install `.venv-dvc` and activate it (or use the pinned path
  prefix throughout, per above), then `dvc checkout` when the local cache
  already holds the objects, otherwise `dvc pull -j 4`; verify with
  `dvc status` (clean = exit 0 and `dvc status --json` prints exactly `{}`;
  plain `dvc status` prints "Data and pipelines are up to date." when clean —
  only `-q` is silent) before any Bun command that reads
  media. Existing workspace: run **both** `git status` and `dvc status`
  before restoring anything — preserve in-progress image/audio edits, and
  never force-checkout or auto-restore over them. There is no runtime or
  pre-build auto-pull.

### Editing or adding media

1. Hydrate the appropriate revision first (step above; scoped commands such
   as `dvc checkout static/assets/audio.dvc` / `dvc pull static/assets/voice.dvc`
   are fine to hydrate just the media being edited). Before
   `scenes:compile`, `voice:sync`, `audio:generate`, or `voice:generate`
   (all check all seven targets and fail otherwise), hydrate **all seven**
   targets with a
   full `dvc checkout` / `dvc pull -j 4` — a scoped checkout alone can
   leave the other six unhydrated. A missing **previously tracked** file
   means an unhydrated checkout, not a work queue — see the guard below.
2. Generate/edit the bytes exactly as the relevant skill SOP specifies
   (`generating-lyra-image-assets`, `designing-lyra-sound-assets` +
   `audio:generate`, `generating-lyra-voice-clips`). Paid-generation approval
   gates and genuine missing-asset authoring are unchanged.
3. `dvc add` only the affected directory (e.g. `dvc add static/assets/audio`),
   then commit the pointer together with the related YAML/scripts/locale
   metadata in Git.
4. `dvc push -j 4` **before** pushing the Git pointers. Every changed
   snapshot — including intermediate commits that are later reverted — must
   be uploaded at authoring time; do not rely on the pre-push hook (below)
   to cover other refs or revisions.

Source-only Git edits (YAML, scripts, scene Markdown) do not change any
`.dvc` pointer: they reuse the existing cache key and skip remote upload.

### Hydration guard (landed)

`packages/scripts/dvc-hydration.ts` is a read-only pure-TypeScript
presence/shape check: for each of the seven pointers it validates the
pointer YAML (single directory output, `md5` ending in `.dir`, `nfiles`),
resolves `cache.dir` from `.dvc/config.local` (must be absolute) then
`.dvc/config`, and verifies every path in the pinned DVC directory manifest
(`<cache>/files/md5/xx/<rest>.dir`) exists as a regular file (no symlinks).
It is wired into:

- `scenes:compile` `runOnce` (including watch recompiles — watch logs the
  failure and waits for the next edit instead of publishing degraded
  resources),
- `voice:sync` (before any scene/script write or clip-ID assignment),
  `audio:generate` and `voice:generate`, including `--dry-run`, before
  planning, provider calls, or output writes (exit code 2),
- `audio-boundary.test.ts` (audio scope, before loop enumeration), so a
  missing previously tracked OGG fails instead of being skipped as
  "genuinely unauthored".

The guard checks presence/shape only: intentional additions and edits before
`dvc add` pass; byte/version integrity (including stale same-path bytes) is
owned by `dvc status`. Genuinely unauthored missing assets keep their
existing warnings. A tree with no `.dvc/config` and no expected pointers is a
pre-DVC fixture tree and is skipped. **Bare Vite dev/build is not guarded**
(no Vite plugin): hydrate + `bun run scenes:compile` first, or use the
supported Tauri entry points above. Hydrated compile/watch and generation
must work in a shell with no activated Python and no `dvc` on `PATH`.

### Husky hooks (landed) and their limits

- `pre-commit`: `bunx lint-staged`, then — only when `.dvc/config` exists —
  the pinned `dvc status -q`. Modified/missing tracked media blocks the
  commit with `dvc add` / `dvc checkout` / `dvc pull` guidance. On a pre-DVC
  fixture tree (no `.dvc/config`) this step is skipped entirely; code-only
  commits never need Drive credentials because `dvc status` is local.
- `pre-push`: gated on `.dvc/config` existing (same gate as pre-commit — on
  this branch it always does);
  reads Git's stdin ref updates, skips deletions, and scans
  **every** outgoing commit's diff (including intermediate pointer
  changes/reverts and merges vs first parent). Proven code-only pushes skip
  DVC and Drive entirely. A pointer-changing push of the checked-out current
  branch at `HEAD` (with working-tree pointers matching `HEAD`) runs the
  pinned `dvc push -j 4 --remote gdrive_storage` and propagates failure.
  Pointer-changing pushes of any other ref fail closed: check out each
  referenced revision and upload explicitly first — an unrelated workspace
  push does not cover them, and uploading alone does not make the retry
  succeed (the hook rejects non-current refs regardless of prior uploads):
  afterwards check out the branch and push it as the current branch. For a
  tag, publish its commit through a branch first, then retry the tag once
  the destination history includes that commit. For a new ref whose
  tracking tips cannot be confirmed against the destination (stale local
  tracking refs, e.g. `origin/main` behind the remote), the hook first
  fetches the destination remote(s) and recomputes; if still
  unconfirmable it fails closed telling the user to `git fetch` and
  retry — it never falls back to a full-history scan, which would
  re-detect pointer commits the destination already has. If an outgoing
  range cannot be established (e.g. a new ref whose destination no
  configured remote fetches), the hook fails closed.
- Limits: GitHub MCP/web writes and `HUSKY=0` bypass these hooks completely,
  and the hook is a backstop, not an all-ref uploader. The explicit
  per-snapshot `dvc push -j 4` before Git publication (above) is therefore
  mandatory regardless of hooks. There is deliberately no post-checkout hook
  and no automatic pull.

### Worktrees, shared cache, and merge conflicts

- Each worktree bootstraps itself: its own `.venv-dvc` install, its own
  ignored `.dvc/config.local` auth (`--local`), and a Lyra-only shared cache
  via an absolute local override, e.g.
  `dvc config --local cache.dir "$HOME/.cache/dvc/lyra"`. The absolute local
  override wins over the project `cache.dir .dvc/cache` (stored `dir = cache`);
  never rely on a global
  cache setting, and never commit `config.local` or copy one worktree's
  secrets into Git (configure credentials `--local` per worktree, or copy
  only from a trusted local source outside Git).
- **Never run workspace GC (`dvc gc -w`) on the shared developer cache** — it
  can evict objects another worktree has not pushed yet. Pruning is only for
  isolated CI caches (below). Keep the default `reflink,copy` cache type.
- Directory merge driver (Task 1): `*.dvc merge=dvc` in `.gitattributes`
  (without resurrecting obsolete LFS rules), configured locally per checkout
  with the deterministic pinned executable as a **quoted repo-relative**
  path. Plain `git config` is shared by linked worktrees, so an absolute
  `<repo>/.venv-dvc` path would pin every worktree to one worktree's venv;
  the repo-relative path works because Git runs the driver from the
  worktree root, where each worktree has its own `.venv-dvc` (verify in two
  worktrees). The executable path needs its **own** quotes inside the
  configured value (the outer quotes only protect the shell assignment and
  are stripped before Git runs the driver; unquoted paths break in
  checkouts under directories containing spaces) — POSIX:
  `git config merge.dvc.driver "'.venv-dvc/bin/dvc' git-hook merge-driver --ancestor %O --our %A --their %B"`;
  Windows:
  `git config merge.dvc.driver '".venv-dvc\Scripts\dvc.exe" git-hook merge-driver --ancestor %O --our %A --their %B'`.
  On conflict: fetch both sides'
  manifests/objects, resolve locally (disjoint additions merge; same-path
  changes must be resolved and reviewed — never silently pick a winner and
  never hand-edit directory hashes), materialize the merged tree in a clean
  worktree, `dvc status`/`dvc add` as needed, and `dvc push -j 4` the merged
  objects before pushing Git. The same local recovery applies to rebase
  conflicts; GitHub web cannot resolve directory pointers.

### CI restore (landed)

`.github/actions/restore-dvc-assets` is the single composite used by
`ci.yml` and `e2e-full.yml`, with `scope: full | openings`. Callers run
`actions/checkout` first; there is no seed job — every asset consumer
restores independently, in parallel.

| Job                               | Scope      | Why                                                                                                       |
| --------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------- |
| `lint-frontend`                   | full       | `scenes:compile`, real-content verifiers, frontend builds                                                 |
| `unit-tests-frontend`             | full       | real-corpus tests (incl. the real openings MP4)                                                           |
| `audio-boundary-check`            | full       | real Vorbis decoding + audio hydration guard                                                              |
| `tauri-e2e-pr-smoke`              | full       | packaged build bundles real media                                                                         |
| `tauri-e2e-full` (`e2e-full.yml`) | full       | manual full E2E                                                                                           |
| `lint-rust`, `unit-tests-rust`    | openings   | game `build.rs` bundles `resources/openings/**/*` even for check/clippy/test; the editor has no such glob |
| `content-revision-golden`         | — (no DVC) | macOS fixture tests. Ubuntu runs them in `unit-tests-frontend` via `test:scripts`.                        |

Behavior: isolated `.dvc/cache` via `actions/cache/restore@v4`/`save@v4`.
Full key `dvc-cache-full-v1-${{ hashFiles('**/*.dvc', '.dvc/config') }}` with
prefix fallback `dvc-cache-full-v1-`; openings key
`dvc-cache-openings-v1-${{ hashFiles('apps/game/src-tauri/resources/openings.dvc', '.dvc/config') }}`
with **exact-key restore only** (no prefix fallback, no cross-scope fallback,
no Git-SHA key — an unrelated pointer edit leaves the openings key unchanged,
an openings edit cold-misses on purpose). The local checkout step runs with
no credentials in its environment and is attempted only on an exact cache
hit, under a timeout: scoped `dvc checkout`, then scoped
`dvc status --json` must succeed and print exactly `{}` (any failure or
non-`{}` output means not restored). The exact-hit gate matters because
`dvc checkout` fetches cache-missing objects from the Drive remote, and
without credentials that fetch blocks forever in an interactive OAuth
browser flow on a headless runner (observed in run 48691613250); a miss or
prefix-only hit goes straight to the fallback pull. Only the fallback step exposes
`GDRIVE_CREDENTIALS_DATA` (Viewer service account), sets
`gdrive_use_service_account true` with `--local`, runs scoped
`dvc pull -j 4`, re-verifies status, and removes `.dvc/config.local`; if the
secret is absent (e.g. a cold-cache fork PR) the job fails clearly instead
of skipping asset checks. Save discipline: saves reuse the restore step's
`cache-primary-key` verbatim (recomputing `hashFiles('**/*.dvc', ...)` after
hydration would also hash `.dvc/cache/**` and never match the restore key).
Full scope on a non-exact hit
runs `dvc gc -w -f` on the isolated cache and saves the complete cache
before tests; openings scope on an exact miss saves its independently
complete targeted cache with **no workspace GC** (workspace GC can fetch
unrelated `.dir` manifests). A failed/incomplete restore is never saved;
concurrent complete same-key saves may race harmlessly. Main pushes and the
nightly run seed both caches. Code-only changes keep the same key and never
trigger a Drive pull on a warm hit.

### Reading pointers without a checkout, and history recovery

- GitHub MCP / chat-only access can read pointers and catalogs, but exact
  media bytes require a hydrated authenticated checkout (or an authorized
  connector that resolves the exact content). Do not make Drive public or
  mirror media back into Git; the `ui_mock/` review mocks stay Git-owned so
  visual review remains self-contained.
- Historical (pre-DVC) revisions are recovered from immutable external
  Recovery Point backups — including any retained LFS payloads — not from
  the DVC remote. Those backups must be created and verified before the
  migration proceeds; as of this PR the off-box mirror is still
  outstanding, so do not rely on a backup already existing or being
  available. Historical revisions are also not guaranteed to build
  directly after the post-merge history rewrite (a separate, explicitly
  authorized operational step, not part of ordinary PRs). After that rewrite,
  use fresh clones; never pull rewritten history into an old clone. See the
  design spec's retention section.

## Svelte 5

Uses Svelte 5 runes (`$state`, `$props`, etc.) - see
`apps/game/src/routes/+page.svelte` and
`apps/game/src/lib/state/game-client.svelte.ts`. Use rune syntax and event
attributes like `onsubmit={...}` rather than legacy `on:submit` /
`export let` patterns.

## Project domain

This repo is a detective/mystery game (《東京雨證：第零證人》, Traditional
Chinese). Narrative content has two kinds — keep them straight:

- **Planning/design** is reference for writers, not playable input. The
  canonical planning docs live in Notion, not in this repo (moved there on
  2026-11-07; edit them there). Read a page with the Notion connector
  (`notion-fetch`), starting from the [Story Plans index](https://app.notion.com/p/411586265aa98123bdb7f0dbaa2e302d):
  - [Story Plan V2.2](https://app.notion.com/p/430586265aa981c0b7f5e5fa1ef5ac47) - Active Canon (five-chapter multi-ending main plot, reveal boundaries, and §4 「沿用的寫作規則」; supersedes the archived V7.1 Story Bible).
  - [Chapter 1 plan](https://app.notion.com/p/411586265aa9816283caf49cbc9693c9) and [Chapter 2 plan](https://app.notion.com/p/411586265aa98183843dc16559f093b7) - per-chapter
    construction plans (Beats, evidence order, timecodes; Story Plan V2.2 §6–§7 wins where they disagree). Chapters 3-5 have
    no construction plan page yet; Story Plan V2.2 outlines them.
  - [角色設定總表](https://app.notion.com/p/411586265aa981878f37d7fc87b564a8) - per-character 設定/性格/台詞風格/必須/禁止 (voice reference); Story Plan V2.2 wins where they disagree.

  Older docs refer to these pages by their former repo names
  (`final_story_bible.md`, `chapter_<N>_plan.md`, `characters.md`). The agent
  addenda (`docs/stories_plan/chapter_<N>/*addendum.md`) stay in the repo. The
  compiler only descends into `chapter_<N>/` directories and within each only
  reads the files its `chapter.md` manifest lists, so addenda are ignored.

- **Authored playable content** lives in `docs/stories_plan/chapter_<N>/`, containing:
  - `chapter.md` - the chapter manifest (title, summary, ordered scene list).
    Authored via the `writing-chapter-manifest` skill.
  - `scene_<K>.md` - linear-dialogue scenes (intros, transitions, endings).
    Authored via `writing-detective-game-dialogue`.
  - `investigation_scene_<K>.md` - interactive investigation scenes (hotspots,
    characters, evidence). Authored via `writing-investigation-scene`.
  - `interrogation_scene_<K>.md` - authored and compiler-validated suspect
    inquiry and testimony cross-examination scenes. Authored via
    `writing-interrogation-scene`.
  - `analysis_scene_<K>.md` - compiler-validated Analysis workbench scenes.
    Authored via `writing-analysis-scene`, which owns the supported board kinds
    and kind-specific authoring contract.
  - `ja/<scene>.ja.yaml` - the Japanese translation of each scene's spoken
    lines, one entry per line ID, kept in step with `bun run voice:sync`.
    Once a chapter is translated, each spoken line in its scene Markdown ends
    in an ID such as ` {#L012}` that links it to its entry: keep the ID when
    editing or moving a line, never copy it to another line, and let
    `voice:sync` add IDs to new lines. The ID is not part of the spoken text
    or the scene JSON. Edit only `ja`, `note`, and a voiced line's
    `voice.direction` / `voice.tts`; names and terms follow
    `docs/stories_plan/ja_glossary.yaml`. Scene JSON never reads these files;
    `scenes:compile` reads them only for `dialogue_locale.ja.json`.
    Translating and casting follow the `voicing-lyra-dialogue` skill;
    generating clips follows `generating-lyra-voice-clips`.

Compiler unit tests use fixtures under `packages/scripts/__fixtures__/` (e.g.
`valid/`, `valid_interrogation/`, `asset_enabled/`, and `invalid/<case>/` with
matching `expected-error.txt`), not the live `docs/stories_plan/` tree.

Active writer instructions live in `.claude/skills/*/SKILL.md` and are part of
the repo contract. When writing or modifying scene content, invoke the relevant
skill rather than free-forming the format. These skills own details such as
Traditional Chinese dialogue style, full-width `場景：` tags, investigation
hotspots, interrogation phases, and asset metadata.

Image-asset generation instructions also live in `.claude/skills/` and are part
of the repo contract. When generating or editing story backgrounds, portraits,
evidence icons, starter packs, or missing asset files, invoke
`generating-lyra-image-assets`.

Relevant design specs:

- `docs/superpowers/specs/2026-05-13-scene-pipeline-design.md`
- `docs/superpowers/specs/2026-05-19-interrogation-scene-design.md`
- `docs/superpowers/specs/2026-05-30-story-asset-pipeline-design.md`

## Verification Guidance

Choose the smallest verification set that covers the change, then run the
broader checks before claiming cross-stack work is done.

- Scene authoring or compiler changes: `bun run scenes:compile` and focused
  Vitest files under `packages/scripts/`, then `bun run check:scripts`.
- Asset pipeline changes: focused tests under `packages/scripts/compile-scenes/assets/`,
  `src/lib/assets/story-assets.test.ts`, then `bun run scenes:compile`,
  then `bun run check:scripts`.
- Frontend component/state changes: focused Vitest tests, then `bun run check`.
- Rust engine/runtime changes: focused `cargo test` filters where useful, then
  `cargo test --manifest-path apps/game/src-tauri/Cargo.toml`; use
  `bun run rust:lint` before finalizing Rust logic changes.
- Full game desktop smoke test: `bun run dev:game`. Use this when the change
  depends on real Tauri IPC or resource loading.

## Misc

- `AGENTS.md` is a symlink to `CLAUDE.md`; edit one, both update.
- Keep generated artifacts, local settings, build output, coverage, e2e
  reports, and `.worktrees/` out of commits unless the task explicitly changes
  ignore policy.
