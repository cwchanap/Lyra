// HPA-274 opening packaging guard (design F2).
//
// checkTauriConfig must fail loudly — at scenes:compile time, before any
// packaging — when the chapter-opening resource glob, the enabled asset
// protocol or its narrow $RESOURCE scope are missing or wrong. WebKitGTK
// never loads the opening's custom-scheme URL in a video element (the player
// ships the bytes via fetch + Blob URL instead), so a silently broken wiring
// would only surface at the packaged release gate. These fixtures pin the
// exact wiring instead.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkTauriConfig, REQUIRED_OPENING_RESOURCE } from "./config-check";

let repoRoot = "";

function writeConfig(config: unknown): void {
  const path = resolve(repoRoot, "apps/game/src-tauri/tauri.conf.json");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(config, null, 2));
}

// The full Task-1 wiring: the scene/asset globs from the pre-existing checks
// plus the opening resource glob and the narrowly scoped asset protocol.
function validConfig(): Record<string, unknown> {
  return {
    build: {
      beforeDevCommand: "bun run scenes:compile && bun run dev:frontend",
      beforeBuildCommand: "bun run scenes:compile && bun run build",
    },
    bundle: {
      resources: [
        "resources/scenes/**/*",
        "resources/assets/**/*",
        "resources/openings/**/*",
      ],
    },
    app: {
      security: {
        assetProtocol: {
          enable: true,
          scope: ["$RESOURCE/resources/openings/**"],
        },
      },
    },
  };
}

describe("checkTauriConfig — opening wiring", () => {
  beforeEach(() => {
    repoRoot = mkdtempSync(resolve(tmpdir(), "lyra-config-check-"));
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  it("accepts a config with the opening glob, enabled protocol and narrow scope", () => {
    writeConfig(validConfig());
    expect(checkTauriConfig(repoRoot)).toEqual({ ok: true });
  });

  it("fails when the opening resource glob is missing", () => {
    const config = validConfig();
    (config.bundle as { resources: string[] }).resources = [
      "resources/scenes/**/*",
      "resources/assets/**/*",
    ];
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join("\n")).toContain(REQUIRED_OPENING_RESOURCE);
    }
  });

  it("fails when assetProtocol is absent", () => {
    const config = validConfig();
    delete (config.app as { security: Record<string, unknown> }).security
      .assetProtocol;
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
  });

  it("fails when assetProtocol is disabled", () => {
    const config = validConfig();
    (
      config.app as { security: { assetProtocol: { enable: boolean } } }
    ).security.assetProtocol.enable = false;
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
  });

  it("fails when the assetProtocol scope is missing", () => {
    const config = validConfig();
    (
      config.app as {
        security: { assetProtocol: { scope?: string[] } };
      }
    ).security.assetProtocol.scope = [];
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
  });

  it("fails when the assetProtocol scope is a bare string instead of an array", () => {
    // Pinned Tauri (tauri-utils FsScope) accepts a string list or a scope
    // object — never a bare string. The exact narrow value as a scalar must
    // be rejected too, not silently accepted.
    const config = validConfig();
    (
      config.app as {
        security: { assetProtocol: { scope: unknown } };
      }
    ).security.assetProtocol.scope = "$RESOURCE/resources/openings/**";
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join("\n")).toContain(
        "$RESOURCE/resources/openings/**",
      );
    }
  });

  it("fails when the assetProtocol scope is broader than the openings directory", () => {
    const config = validConfig();
    (
      config.app as {
        security: { assetProtocol: { scope: string[] } };
      }
    ).security.assetProtocol.scope = ["$RESOURCE/**"];
    writeConfig(config);
    const result = checkTauriConfig(repoRoot);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join("\n")).toContain(
        "$RESOURCE/resources/openings/**",
      );
    }
  });

  it("passes for the real repository configuration", () => {
    // Guard the shipped wiring itself: this file lives three directories
    // below the repository root.
    const realRoot = resolve(import.meta.dirname, "../../..");
    expect(checkTauriConfig(realRoot)).toEqual({ ok: true });
  });

  it("keeps the opening resource path constant", () => {
    // The allowlist, bundler and asset-protocol scope must agree on the
    // canonical openings directory.
    expect(REQUIRED_OPENING_RESOURCE).toBe("resources/openings/**/*");
  });
});
