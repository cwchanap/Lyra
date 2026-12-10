# Lyra — DVC asset migration design

Status: draft for review; no assets, CI, credentials, or history changed by this design PR.

Source: [Game Repo Slimming & DVC Migration Plan v2 (Agent Handoff)](https://docs.google.com/document/d/1MKEc9hkkty_HKuxxFdxRgTguSHZXxXJA0EsLyZBUUxI/edit?tab=t.0#heading=h.jqvxb0yc6ziv). Repository audit baseline: [main @ 3d9a751](https://github.com/cwchanap/Lyra/tree/3d9a7512832c95dbdca87db4c38fbb839a8639b6). Companion [implementation plan](../plans/2026-12-09-dvc-asset-migration-implementation-plan.md).

## 1. Goal and boundaries

Move Lyra's current game/workbench binary media into DVC backed by a dedicated Google Drive folder while retaining existing asset IDs, paths, generated scene contracts, developer workflows and packaged behavior. The implementation is one PR (this draft is the plan for that PR, not a second implementation PR). Do not introduce a runtime downloader, remote asset service, atlas, compression, DVC pipeline, new art/audio, or platform-specific behavior. No remote GC. Keep all post-migration DVC revisions recoverable; historical pre-DVC revisions are recoverable from the immutable external backup, not guaranteed to build directly after history rewrite. The destructive rewrite is a separately authorized post-merge operational step, not a commit or second PR.

Use existing Personal Drive with local developer OAuth write access and CI Viewer-only service-account download, unless the owner already has an appropriate Shared Drive. Future R2 migration is documentation only. Confirm that the designated pilot has completed or the owner explicitly designates Lyra as pilot before execution; record Lyra's metrics regardless.

## 2. Current repo audit and provisional path classification

GitHub reports repository size 698,697 KiB (metadata estimate, not measured clone/pack size). The complete current main Git tree identifies **329 proposed runtime binaries / 508,159,178 bytes (~485 MiB)**; counts are logical file sizes, not Git compressed size, and exclude design mocks. Backgrounds account for ~80% of proposed bytes.

| Current path | Files / logical bytes | Proposed disposition |
| --- | ---: | --- |
| `static/assets/backgrounds/` | 142 PNG / 406,290,887 | DVC directory |
| `static/assets/portraits/` | 54 PNG / 46,059,226 | DVC directory |
| `static/assets/evidence/` | 74 PNG / 19,331,502 | DVC directory |
| `static/assets/audio/` | 37 OGG / 14,780,316 | DVC directory |
| `static/assets/standees/` | 6 PNG / 3,979,515 | DVC directory |
| `static/assets/voice/` | 15 OGG / 724,703 | DVC directory (future JP clips too) |
| `apps/game/src-tauri/resources/openings/` | 1 MP4 / 16,993,029 | DVC directory; preserves opening path and future chapter openings |
| `static/assets/config/` | 4 YAML / 36,653 | Git, always; policy, characters, audio, voice cast |
| `static/` outside media dirs | 4 small files / 7,617 | Git |
| `apps/*/src-tauri/icons/`, small icons, test fixtures | small build/test inputs | Git; do not blanket-remove image extensions |
| `ui_mock/` | 19 files / 8,122,574, incl. 9 PNG / 7,795,069 | Git by default; intentional small self-contained visual references, not game assets |
| `docs/stories_plan/`, `docs/superpowers/`, source, manifests, locale YAML, layouts, skills, lockfiles | text/authoring inputs | Git |
| Generated `apps/game/src-tauri/resources/{scenes,assets}/` | ignored except .gitkeep | regenerate via compiler; preserve tracked .gitkeep |
| Build targets, node_modules, .turbo, coverage, logs, e2e artifacts, .audio-cache, .voice-cache, .voice-auditions | generated | exclude from both; check ignored target-e2e and other historical outputs |
| Historical renamed/deleted binary paths, obsolete artifacts and LFS | unknown until full local audit | classify exact paths/OIDs before rewrite; never assume current paths cover history |

The four media directories audio/backgrounds/evidence/portraits have a .gitkeep each (excluded from counts). Remove only these redundant placeholders as part of approved migration; DVC materializes the directories. Do not use `dvc add static/assets`: it would hide Git-owned config. Seven sibling directory pointers (six under static/assets, one under Tauri resources) keep change review compact and avoid per-image metadata; this still creates per-file remote objects plus directory manifests. Re-audit target contents at implementation HEAD, including nested sidecars; if text appears, use narrower binary-only targets or explicit file pointers. Retain paths; no reshuffling. Mock PNGs are intentionally Git-owned; if identical OIDs are intentionally retained in any path/ref, exclude those from the unwanted OID set and document why. An exact current duplicate check is not a history audit.

No root .gitattributes or .dvc entries are visible at the inspected main tree; that is not proof of no historical LFS. GitHub branch collection returned many surviving agent/art/plan branches and no open PRs at audit time; tag inventory could not be conclusively retrieved. Full clone, git-filter-repo analysis, all refs, actual LFS fetch and backup verification are execution gates. No invented historical paths, timings or savings.

## 3. Why the existing architecture should remain unchanged

- Shared `packages/asset-paths/src/index.ts` owns stable public path resolution for compiler, game and editor. `packages/scripts/compile-scenes/assets/manifest.ts` builds expectedPath/publicPath; YAML is still Git-owned. Generated JSON under Tauri resources remains ignored and regenerated. Voice compile availability depends on actual OGG existence; restore before any production compile.
- Game SvelteKit `apps/game/svelte.config.js` uses `../../static` as assets; editor `apps/layout-editor/vite.config.ts` uses the same publicDir. Both apps must see hydrated files on disk before builds or development previews. Do not modify resolvers, story authoring, asset IDs, save data or gameplay logic.
- `apps/game/src-tauri/tauri.conf.json` bundles resources/scenes, resources/assets and resources/openings; opening replay resolves the bundled MP4 via the existing Tauri asset protocol (not Vite). Its directory pointer lives beside openings/, outside the resource glob. Vite may copy harmless public .dvc pointer metadata from static/assets; verify packages contain no .dvc cache, config.local, credentials or missing media. No extra filtering pipeline solely for harmless pointers unless packaging evidence shows a problem.
- `audio:generate` / `voice:generate` already write OGGs at canonical paths and maintain Git YAML metadata. After generation/edit, run dvc status, dvc add for the corresponding approved directory, dvc push before publishing Git metadata. Preserve existing paid generation safeguards. No re-generation, transcode or new art/SFX is part of migration.
- Content golden tests must not change because transport changes. Never regenerate or weaken expected semantic golden snapshots merely because media was missing.

## 4. CI integration design

Existing workflows are `.github/workflows/ci.yml` and `e2e-full.yml`. Retain job names, conditions, Codecov, Bun 1.3.1, Rust cache sharing, private Xvfb, scoped trusted-input restrictions and existing suite timeouts unless measured changes require an adjustment. Main already executes asset-dependent frontend/build checks; preserve smoke on non-draft PRs and nightly plus allow explicit workflow_dispatch smoke for deterministic main verification. Do not run expensive packaged E2E on every push/tag. Full stays manually dispatched.

| Existing job | Asset requirement / treatment |
| --- | --- |
| content-revision-golden (Linux/macOS) | Fixture/semantic tests; verify with missing DVC files, keep credential/cache-free if passing |
| lint-frontend | **Required**: scenes:compile, verify:asset-real-content enumerates real static media and asserts a required raster, builds both frontends |
| unit-tests-frontend | **Required**: opening.test.ts asserts real MP4 file set and nonempty expected video; keep test intact |
| audio-boundary-check | **Required**: real Vorbis decoding; currently skips missing catalog media, so require clean DVC status and verify executed case count matches baseline; do not mistake skipped tests for success |
| lint-rust / unit-tests-rust | Audit real-resource / Tauri build.rs glob and workspace fixture dependencies; restore before Cargo where needed (safe default both until demonstrated no-media pass). Do not weaken globs or replace real fixtures just to avoid restore |
| tauri-e2e-pr-smoke | **Required**: before packaged build and scene compile, Linux/Xvfb |
| e2e-full.yml / tauri-e2e-full | **Required**: before build-e2e.mjs; preserve registry split and input restrictions |

Use one small local composite Actions action (declarative steps, no DVC wrapper script) referenced by each asset-consuming job and the standalone full workflow. Use a single Linux asset-cache seed job in CI for runs that need assets: restore/check/pull/prune/save first, so parallel consumers do not each cold-download ~0.5 GB; keep pure code jobs independent, mirror existing draft skip conditions, and let consumers restore/check with fallback if cache eviction occurs. Full workflow has one consumer, no separate seed job. No inter-job transfer artifacts. Measure overhead vs duplicate pull savings before adding other optimizations.

Contract: pinned Python 3.12 and tested exact dvc/dvc-gdrive in root requirements-dvc.txt; `actions/cache/restore@v4` for .dvc/cache; key `dvc-cache-v1-` + hash of all committed .dvc pointers and .dvc/config (include lock/pipeline only if ever introduced, currently none); same key on Linux across jobs, workflows, branches (GitHub ref scope still applies). Prefix fallback, no Git SHA key. On clean CI, dvc checkout then verify local `dvc status --json` equals {}; no credentials for this path. On failure only, configure service account --local and supply GDRIVE_CREDENTIALS_DATA in that step, run dvc pull -j 4, verify status again. Fail closed with an actionable error if credentials are unavailable and checkout incomplete, never use pull_request_target or skip asset-dependent tests on public fork PRs. On any non-exact cache hit, local `dvc gc -w -f`, verify and save immediately before build/tests. Exact cache keys are immutable: record corrupt exact-hit failure/recovery and explicitly evict or bump prefix if necessary. No automated cache cleanup, remote GC or parallel custom downloader. Main push/nightly provides reusable baseline; PR-specific keys are scoped to their ref. Non-main concurrency cancellation; do not cancel main cache-seeding/verification. Monitor free disk before/after restoration and builds, especially Rust targets; .dvc/cache and materialized media coexist, with additional Vite/Tauri copies. Keep existing Rust cache namespace.

## 5. Developer and agent workflow

Install pins via pip in a venv, use DVC remote gdrive_storage at the dedicated Drive folder ID, core.autostage true, jobs 4 and acknowledge_abuse as source specifies. Auth options always --local; no secrets in .dvc/config, Git, logs, cache or build output. Developer OAuth write, CI Viewer read only. Real small upload/download smoke in clean cache, cleanup .gitignore residue. Use existing AGENTS.md/CLAUDE.md shared guidance (AGENTS.md is a small link in current tree; confirm symlink and update canonical CLAUDE.md, not duplicate docs).

Fresh clone: dvc checkout (if local cache available) or dvc pull -j 4, verify dvc status, then Bun commands. Existing workspace: git status **and dvc status** before restore; preserve local asset changes, never force checkout or auto-restore before every build. DVC add updated target, review pointer plus related catalog/script changes, push DVC objects first then Git; new voice/audio metadata remains in Git. Local GC only. No automatic pull at runtime.

Chat-only agents with GitHub MCP can read pointers/catalog/manifest but cannot assume they can read DVC binary bytes from GitHub. If visual/audio content is needed, use an authenticated workspace to hydrate the exact revision and expose the requested file, or an authorized Drive connector able to locate/read the hash object (directory .dir manifest first); no claim that pointer text or opaque hash is a picture. Do not make Drive public or mirror media back into Git for chat agents. Preserve mock references in Git.

## 6. Retention, verification, and operational gates

Follow source plan phases 0–3 within the single migration PR: approved path classification and immutable external pre-migration mirror (including LFS objects if ever used); restore test; checksum all actual binaries, refuse pointer stubs; DVC setup, real auth smoke, untrack/add/push, CI, agent docs; automated parity, two-revision scratch test, cold/warm/incremental cache evidence and MCP game/editor proof. Main merge only after passing. No destructive action in PR.

After merge, separately authorized Phase 4: freeze writes, reconcile every branch/tag/PR, archive post-merge pre-rewrite mirror (default rollback point); preserve all Git text/metadata and exact blob contents, approve strip path and unwanted OID sets; isolated bare heads/tags-only rewrite; verify exact files and OIDs, explicit per-ref leases for surviving/dropped refs, no unrestricted mirror push or fetch old history into rewrite repo. Freeze continues through Phase 5 fresh-clone and exact-main cold/warm CI validation; if failure, scoped lease-based rollback from Recovery Point 2, verify ref parity. Recovery Point 1 retains pre-DVC history. GitHub managed PR refs/server GC may delay remote storage reclaim; report fresh clone separately.

Definition of Done is automated, not human acceptance: see implementation plan for precise evidence. Folder provisioning, path classification approval, pilot decision and destructive authorization are prerequisites, not acceptance criteria. No UI change; compare pre/post screenshots, packaged opening playback, BGM/SFX/voice and editor asset previews on one supported platform via MCP. If MCP not available, report blocked rather than replacing it with a human sign-off.
