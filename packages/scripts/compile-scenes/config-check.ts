// =============================================================================
// packages/scripts/compile-scenes/config-check.ts
//
// Asserts apps/game/src-tauri/tauri.conf.json has the wiring spec §3a.0 / §3a.1 require:
//   build.beforeDevCommand   === "bun run scenes:compile && bun run dev:frontend"
//   build.beforeBuildCommand === "bun run scenes:compile && bun run build"
//   bundle.resources         ⊇ ["resources/scenes/**/*"]
//
// Fails loud if any are missing or wrong.
// =============================================================================

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const EXPECTED_BEFORE_DEV = "bun run scenes:compile && bun run dev:frontend";
const EXPECTED_BEFORE_BUILD = "bun run scenes:compile && bun run build";
const REQUIRED_RESOURCE = "resources/scenes/**/*";

/**
 * Bundle glob that must ship every chapter-opening MP4 (HPA-274). The game
 * frontend hard-codes the same `openings` directory in its opening module;
 * this glob and the asset-protocol scope below must stay in sync with it.
 */
export const REQUIRED_OPENING_RESOURCE = "resources/openings/**/*";
const REQUIRED_ASSET_PROTOCOL_SCOPE = "$RESOURCE/resources/openings/**";

export type ConfigCheckResult =
  | { ok: true }
  | { ok: false; problems: string[] };

export function checkTauriConfig(
  repoRoot: string = process.cwd(),
): ConfigCheckResult {
  const configPath = resolve(repoRoot, "apps/game/src-tauri/tauri.conf.json");
  let raw: string;
  try {
    raw = readFileSync(configPath, "utf-8");
  } catch (e) {
    return {
      ok: false,
      problems: [`Cannot read ${configPath}: ${(e as Error).message}`],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return {
      ok: false,
      problems: [`Invalid JSON in ${configPath}: ${(e as Error).message}`],
    };
  }

  const problems: string[] = [];
  const cfg = parsed as {
    build?: { beforeDevCommand?: string; beforeBuildCommand?: string };
    bundle?: { resources?: unknown };
    app?: { security?: { assetProtocol?: unknown } };
  };

  const beforeDev = cfg.build?.beforeDevCommand;
  if (beforeDev !== EXPECTED_BEFORE_DEV) {
    problems.push(
      `build.beforeDevCommand should be "${EXPECTED_BEFORE_DEV}", got: ${JSON.stringify(beforeDev)}`,
    );
  }

  const beforeBuild = cfg.build?.beforeBuildCommand;
  if (beforeBuild !== EXPECTED_BEFORE_BUILD) {
    problems.push(
      `build.beforeBuildCommand should be "${EXPECTED_BEFORE_BUILD}", got: ${JSON.stringify(beforeBuild)}`,
    );
  }

  const resources = cfg.bundle?.resources;
  const ok = Array.isArray(resources) && resources.includes(REQUIRED_RESOURCE);
  if (!ok) {
    problems.push(
      `bundle.resources must include "${REQUIRED_RESOURCE}". Got: ${JSON.stringify(resources)}`,
    );
  }

  // HPA-274: the chapter-opening MP4s ship as bundled resources. The game
  // fetches each asset-protocol URL and copies the whole response into a
  // session-cached Blob object URL for playback. Require the bundle glob,
  // the enabled protocol and the exact narrow scope; anything broader would
  // expose filesystem paths to the webview.
  if (
    !Array.isArray(resources) ||
    !resources.includes(REQUIRED_OPENING_RESOURCE)
  ) {
    problems.push(
      `bundle.resources must include "${REQUIRED_OPENING_RESOURCE}". Got: ${JSON.stringify(resources)}`,
    );
  }

  const assetProtocol = cfg.app?.security?.assetProtocol;
  const protocol = assetProtocol as {
    enable?: unknown;
    scope?: unknown;
  } | null;
  if (!protocol || typeof protocol !== "object") {
    problems.push(
      `app.security.assetProtocol must be configured with { enable: true, scope: ["${REQUIRED_ASSET_PROTOCOL_SCOPE}"] } so the opening MP4 can be fetched. Got: ${JSON.stringify(assetProtocol)}`,
    );
  } else {
    if (protocol.enable !== true) {
      problems.push(
        `app.security.assetProtocol.enable must be true so the opening MP4 can be fetched. Got: ${JSON.stringify(protocol.enable)}`,
      );
    }
    const scope = protocol.scope;
    // Pinned Tauri (tauri-utils FsScope) accepts a string list or a scope
    // object — never a bare string — so only the exact one-element array is
    // valid here.
    const narrow =
      Array.isArray(scope) &&
      scope.length === 1 &&
      scope[0] === REQUIRED_ASSET_PROTOCOL_SCOPE;
    if (!narrow) {
      problems.push(
        `app.security.assetProtocol.scope must be exactly ["${REQUIRED_ASSET_PROTOCOL_SCOPE}"] (a one-element array; Tauri rejects a bare string, and a broader scope would expose filesystem paths to the webview). Got: ${JSON.stringify(protocol.scope)}`,
      );
    }
  }

  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
