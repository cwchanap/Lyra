// =============================================================================
// packages/scripts/compile-scenes.ts
//
// Entry point. Invoked by:
//   bun run scenes:compile  — one-shot
//   bun run scenes:watch    — long-lived (passes --watch)
// Resolves the repo root from this package so package scripts can run with
// cwd=packages/scripts.
// =============================================================================

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, formatErrors } from "./compile-scenes/orchestrator";
import { checkTauriConfig } from "./compile-scenes/config-check";
import { checkDvcHydration } from "./dvc-hydration";
import { withCompileLock } from "./compile-scenes/compile-lock";
import {
  compileScenesWatchInputs,
  isCompileScenesWatchPath,
  resolveWatchRoots,
} from "./compile-scenes/watch-inputs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Canonical authored source tree compiled into the runtime.
const SOURCE_ROOTS = [resolve(REPO_ROOT, "docs/stories_plan")];
const OUTPUT_ROOT = resolve(REPO_ROOT, "apps/game/src-tauri/resources/scenes");
const ASSET_CONFIG_ROOT = resolve(REPO_ROOT, "static/assets/config");
const ASSET_OUTPUT_ROOT = resolve(
  REPO_ROOT,
  "apps/game/src-tauri/resources/assets",
);

const args = process.argv.slice(2);
const isWatch = args.includes("--watch");

await main();

async function main() {
  try {
    const cfg = checkTauriConfig(REPO_ROOT);
    if (!cfg.ok) {
      console.error("[compile-scenes] Tauri config check FAILED:");
      for (const p of cfg.problems) console.error("  - " + p);
      process.exit(1);
    }

    await runOnce();

    if (isWatch) {
      const chokidar = await import("chokidar");
      console.log(
        `[compile-scenes] Watching ${SOURCE_ROOTS.join(", ")} and ${ASSET_CONFIG_ROOT} for changes...`,
      );
      chokidar
        .watch(
          resolveWatchRoots(
            compileScenesWatchInputs(SOURCE_ROOTS, ASSET_CONFIG_ROOT),
          ),
          {
            ignoreInitial: true,
          },
        )
        .on("all", async (event, path) => {
          if (
            !isCompileScenesWatchPath(path, SOURCE_ROOTS, ASSET_CONFIG_ROOT)
          ) {
            return;
          }
          console.log(`[compile-scenes] ${event} ${path} - recompiling.`);
          try {
            await runOnce();
          } catch (err) {
            console.error(
              `[compile-scenes] Unexpected error during recompilation (${event} ${path}):`,
              err,
            );
          }
        });
    }
  } catch (err) {
    console.error("[compile-scenes] Fatal error in main:", err);
    process.exit(1);
  }
}

async function runOnce() {
  // Hydration guard: a migrated tree that was never pulled must fail here
  // rather than publish degraded resources (or silently warn them away).
  // Pre-DVC fixture trees skip. In watch mode, log and wait for the next edit.
  const hydration = checkDvcHydration(REPO_ROOT);
  if (!hydration.ok) {
    console.error("[compile-scenes] DVC hydration check FAILED:");
    for (const p of hydration.problems) console.error("  - " + p);
    if (!isWatch) process.exit(2);
    return;
  }

  const result = await withCompileLock(OUTPUT_ROOT, () =>
    compile({
      sourceRoot: SOURCE_ROOTS,
      outputRoot: OUTPUT_ROOT,
      assetConfigRoot: ASSET_CONFIG_ROOT,
      assetOutputRoot: ASSET_OUTPUT_ROOT,
      repoRoot: REPO_ROOT,
    }),
  );
  if (!result.ok) {
    console.error(
      "[compile-scenes] FAILED with " + result.errors.length + " error(s):",
    );
    console.error(formatErrors(result.errors));
    if (!isWatch) process.exit(2);
    return;
  }
  console.log(
    `[compile-scenes] OK — ${result.chaptersCompiled} chapter(s), ${result.scenesCompiled} scene(s).`,
  );
  if (result.assetReport.enabled) {
    const r = result.assetReport.requested;
    console.log(
      `[compile-scenes] Assets - backgrounds ${r.background}, portraits ${r.portrait}, standees ${r.standee}, evidence ${r.evidence}, audio ${r.audio}; warnings ${result.assetReport.warnings.length}.`,
    );
  }
  if (result.assetReport.warnings.length > 0) {
    console.warn(
      `[compile-scenes] Asset warnings (${result.assetReport.warnings.length}):`,
    );
    for (const w of result.assetReport.warnings) {
      console.warn(`  - [${w.code}] ${w.message}`);
    }
  }
  if (result.warnings.length > 0) {
    console.warn(
      `[compile-scenes] Layout warnings (${result.warnings.length}):`,
    );
    for (const w of result.warnings) {
      console.warn(`  - [${w.code}] ${w.message}`);
    }
  }
  if (result.localeWarnings.length > 0) {
    console.warn(
      `[compile-scenes] Locale warnings (${result.localeWarnings.length}):`,
    );
    for (const w of result.localeWarnings) {
      console.warn(`  - [${w.code}] ${w.message}`);
    }
  }
}
