import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  advanceDialogueOnce,
  advanceDialogueUntil,
  advanceDialogueSelector,
  clickButton,
  closePersistenceBrowserToGameplay,
  dismissAllPendingAcquisitions,
  drainCurrentDialogue,
  elementExists,
  ensureMinimumWindowViewport,
  getPackagedGameState,
  jumpToProductionScene,
  openGameMenu,
  resetCaptureProofStorage,
  saveManualSlot,
  startCaptureProofAtScene,
  waitForPackagedGameState,
  waitForPersistenceIdle,
  waitTypewriterIdle,
} from "./helpers";
import {
  autosaveSlots,
  newestAutosaveSlot,
  readSaveE2eOwnershipSnapshot,
  waitForSaveE2eEnvelope,
  type SaveE2eOwnershipSlot,
} from "./save-fixtures";
import { anchors } from "./production-anchors";
import {
  captureProofCommandIsSettled,
  captureProofDialogueTextIsStable,
  captureProofNativeAutosaveIsReady,
  captureProofRecoveryTargetMatches,
} from "../src/lib/test-harnesses/capture-proof-settlement";

type CapturePixels = {
  width: number;
  height: number;
  alphaCoverage: number;
  colorBuckets: number;
  bottomEdgeChanges: number;
  cornerAlpha: number[];
  hash: number;
  newestPortraitSamples: number;
  newestPortraitMatchRatio: number;
  leavingPortraitMatchRatio: number;
  backgroundCorrelation: number;
  newestPortraitNaturalSize: string;
  newestPortraitRect: string;
  backgroundNaturalSize: string;
  backgroundRect: string;
};

type CaptureWrapperStatus = {
  calls: number;
  available: number;
  lastClosedReason: string;
  completedGeneration: number;
  embeddedFontCssBytes: number;
  embeddedFontChunkCount: number;
  embeddedZhHantCodePointCount: number;
  crossfadeEvidence: {
    ticket: string;
    portraits: Array<{ winner: string; leaving: string[] }>;
    sha256: string;
  } | null;
};

type NativeSave = {
  fixedSlotName: string;
  saveId: string;
  savedAt: string;
  thumbnailType: "available" | "unavailable";
  modifiedAtMs: number | null;
  sidecarSha256: string | null;
};

function autosaveSaveIds(): string[] {
  return autosaveSlots().flatMap((slot) =>
    slot.envelope === null ? [] : [slot.envelope.saveId],
  );
}

function nativeSave(slot: SaveE2eOwnershipSlot | undefined): NativeSave | null {
  const envelope = slot?.envelope;
  if (!slot || !envelope) return null;
  return {
    fixedSlotName: slot.fixedSlotName,
    saveId: envelope.saveId,
    savedAt: envelope.savedAt,
    thumbnailType: envelope.thumbnail.type,
    modifiedAtMs: slot.modifiedAtMs,
    sidecarSha256: slot.sidecarSha256,
  };
}

async function waitForFreshNativeAutosave(
  priorSaveIds: readonly string[],
  context: string,
): Promise<NativeSave> {
  const deadline = Date.now() + 30000;
  let observed: NativeSave | null = null;
  let readError: string | null = null;
  while (Date.now() < deadline) {
    try {
      const newest = nativeSave(newestAutosaveSlot());
      if (newest !== null) {
        observed = newest;
        if (!priorSaveIds.includes(newest.saveId)) return newest;
      }
    } catch (error) {
      readError = error instanceof Error ? error.message : String(error);
    }
    await browser.pause(100);
  }
  throw new Error(
    `${context} did not commit a fresh native autosave envelope; priorSaveIds=${JSON.stringify(priorSaveIds)} observed=${JSON.stringify(observed)} readError=${JSON.stringify(readError)}`,
  );
}

/**
 * Saves through the game menu, which captures even when the player has not left
 * the scene, and returns to gameplay.
 */
async function saveManualAndReturn(
  slot: 1 | 2,
  displayName: string,
  overwrite: boolean,
): Promise<{
  captureBefore: CaptureWrapperStatus;
  captureAfter: CaptureWrapperStatus;
  save: NativeSave;
}> {
  await waitForCaptureProofDialogueTextStable();
  await waitForPersistenceIdle();
  const captureBefore = await captureWrapperStatus();
  await saveManualSlot(slot, displayName, overwrite);
  await closePersistenceBrowserToGameplay();
  const captureAfter = await captureWrapperStatus();
  const save = nativeSave(
    readSaveE2eOwnershipSnapshot().slots.find(
      (candidate) => candidate.fixedSlotName === `manual-${slot}`,
    ),
  );
  if (!save) throw new Error(`manual slot ${slot} has no save envelope`);
  return { captureBefore, captureAfter, save };
}

async function captureWrapperStatus(): Promise<CaptureWrapperStatus> {
  return browser.execute((probe: string) => {
    const element = document.querySelector(probe);
    return {
      calls: Number(element?.getAttribute("data-capture-proof-calls") ?? "0"),
      available: Number(
        element?.getAttribute("data-capture-proof-available") ?? "0",
      ),
      lastClosedReason:
        element?.getAttribute("data-capture-proof-last-closed-reason") ?? "",
      completedGeneration: Number(
        element?.getAttribute("data-capture-proof-completed-generation") ?? "0",
      ),
      embeddedFontCssBytes: Number(
        element?.getAttribute("data-capture-proof-font-css-bytes") ?? "0",
      ),
      embeddedFontChunkCount: Number(
        element?.getAttribute("data-capture-proof-font-chunks") ?? "0",
      ),
      embeddedZhHantCodePointCount: Number(
        element?.getAttribute("data-capture-proof-font-zh-hant-code-points") ??
          "0",
      ),
      crossfadeEvidence: JSON.parse(
        element?.getAttribute("data-capture-proof-crossfade-evidence") ||
          "null",
      ),
    };
  }, anchors.captureProof.probe);
}
async function waitForCaptureProofDialogueTextStable(): Promise<string> {
  await waitTypewriterIdle();
  let before = await browser.execute(() => {
    const line = document.querySelector(
      ".text-line, .text-action, .text-scene",
    );
    return (line?.textContent ?? "").trim();
  });

  for (let attempt = 0; attempt < 12; attempt++) {
    await browser.pause(200);
    const snapshot = await browser.execute((advanceSelector: string) => {
      const line = document.querySelector(
        ".text-line, .text-action, .text-scene",
      );
      return {
        after: (line?.textContent ?? "").trim(),
        advanceAriaDisabled:
          document
            .querySelector(advanceSelector)
            ?.getAttribute("aria-disabled") ?? null,
      };
    }, advanceDialogueSelector);
    const state = await getPackagedGameState();
    const authoritativeText =
      state.mode.type === "dialogue" && "text" in state.mode.current
        ? state.mode.current.text
        : "";
    if (
      captureProofDialogueTextIsStable({
        before,
        after: snapshot.after,
        authoritativeText,
        advanceAriaDisabled: snapshot.advanceAriaDisabled,
      })
    ) {
      return snapshot.after;
    }
    before = snapshot.after;
  }

  throw new Error(
    `capture proof dialogue text did not stabilize; last observed ${JSON.stringify(before)}`,
  );
}

async function advanceCaptureProofDialogueOnce(): Promise<void> {
  await waitForCaptureProofDialogueTextStable();
  const beforeGeneration = await browser.execute(
    (probe: string) =>
      Number(
        document
          .querySelector(probe)
          ?.getAttribute("data-capture-proof-completed-generation") ?? "0",
      ),
    anchors.captureProof.probe,
  );
  const advanced = await browser.execute((selector: string) => {
    const control = document.querySelector(selector) as HTMLElement | null;
    if (!control) return false;
    control.click();
    control.click();
    return true;
  }, advanceDialogueSelector);
  if (!advanced) {
    throw new Error("Capture proof advance control disappeared");
  }

  await browser.waitUntil(
    async () => {
      const state = await browser.execute(
        (
          probe: string,
          advanceSelector: string,
          baselineGeneration: number,
        ) => ({
          beforeGeneration: baselineGeneration,
          completedGeneration: Number(
            document
              .querySelector(probe)
              ?.getAttribute("data-capture-proof-completed-generation") ?? "0",
          ),
          commandStatus:
            document
              .querySelector(probe)
              ?.getAttribute("data-capture-proof-command-status") ?? null,
          advanceAriaDisabled:
            document
              .querySelector(advanceSelector)
              ?.getAttribute("aria-disabled") ?? null,
        }),
        anchors.captureProof.probe,
        advanceDialogueSelector,
        beforeGeneration,
      );
      return captureProofCommandIsSettled(state);
    },
    {
      timeout: 30000,
      interval: 25,
      timeoutMsg:
        "capture proof owning command generation did not settle after thumbnail finalization",
    },
  );
}

async function waitForDialogueText(text: string): Promise<void> {
  const observed = new Set<string>();
  for (let attempt = 0; attempt < 24; attempt++) {
    const current = await waitForCaptureProofDialogueTextStable();
    observed.add(current);
    if (current.includes(text)) return;
    await advanceCaptureProofDialogueOnce();
  }
  throw new Error(
    `Capture proof did not reach dialogue text ${text}; observed ${JSON.stringify([...observed])}`,
  );
}

async function waitForDialoguePortraitAndText(
  expectedPrefix: string,
  expectedPortraitFragment: string,
): Promise<void> {
  const observed = new Set<string>();
  for (let attempt = 0; attempt < 24; attempt++) {
    const dialogueText = await waitForCaptureProofDialogueTextStable();
    const visiblePortraitSrc = await browser.execute(() => {
      const portrait = Array.from(
        document.querySelectorAll<HTMLImageElement>(
          'img.portrait[data-save-crossfade-state="visible"]',
        ),
      ).find(
        (candidate) =>
          candidate.getAttribute("data-save-crossfade-order") ===
          candidate.getAttribute("data-save-crossfade-request"),
      );
      return portrait?.src ?? "";
    });
    observed.add(`${dialogueText} (${visiblePortraitSrc})`);
    if (
      captureProofRecoveryTargetMatches({
        dialogueText,
        expectedPrefix,
        visiblePortraitSrc,
        expectedPortraitFragment,
      })
    ) {
      return;
    }
    await advanceCaptureProofDialogueOnce();
  }
  throw new Error(
    `Capture proof did not reach dialogue prefix ${expectedPrefix} with portrait ${expectedPortraitFragment}; observed ${JSON.stringify([...observed])}`,
  );
}

async function refreshProof(): Promise<void> {
  const selector = anchors.captureProof.refresh;
  await browser.execute((value: string) => {
    (document.querySelector(value) as HTMLButtonElement | null)?.click();
  }, selector);
  await browser.waitUntil(
    async () =>
      browser.execute(
        (probe: string) =>
          document
            .querySelector(probe)
            ?.getAttribute("data-capture-proof-status") !== "loading",
        anchors.captureProof.probe,
      ),
    { timeout: 30000, timeoutMsg: "capture proof refresh stayed loading" },
  );
}

async function proofPixels(
  newestPortraitFragment: string = anchors.captureProof.newestPortrait,
  leavingPortraitFragment: string = anchors.captureProof.leavingPortrait,
  thumbnailSelector: string = anchors.captureProof.thumbnail,
): Promise<CapturePixels> {
  const payload = await browser.executeAsync<
    CapturePixels | string,
    [string, string, string, string]
  >(
    (
      selector: string,
      rootSelector: string,
      newestPortraitFragment: string,
      leavingPortraitFragment: string,
      done: (result: CapturePixels | string) => void,
    ) => {
      const image = document.querySelector(selector) as HTMLImageElement | null;
      if (!image) throw new Error("capture proof image missing");
      const root = document.querySelector(rootSelector);
      if (!root) throw new Error("capture proof gameplay root missing");
      const newestPortrait = Array.from(
        root.querySelectorAll<HTMLImageElement>(
          'img.portrait[data-save-thumbnail-asset-role="portrait"][data-save-crossfade-state="visible"]',
        ),
      ).find((candidate) => candidate.src.includes(newestPortraitFragment));
      if (!newestPortrait) {
        throw new Error("capture proof newest portrait asset missing");
      }
      const background = Array.from(
        root.querySelectorAll<HTMLImageElement>(
          'img.background-image[data-save-crossfade-state="visible"]',
        ),
      )[0];
      if (!background) {
        throw new Error("capture proof background asset missing");
      }

      const leavingPortrait = new Image();
      leavingPortrait.src = newestPortrait.src.replace(
        newestPortraitFragment,
        leavingPortraitFragment,
      );
      const waitForImage = (candidate: HTMLImageElement) => {
        if (
          candidate.complete &&
          candidate.naturalWidth > 0 &&
          candidate.naturalHeight > 0
        ) {
          return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
          candidate.addEventListener("load", () => resolve(), { once: true });
          candidate.addEventListener(
            "error",
            () =>
              reject(new Error(`capture proof asset failed: ${candidate.src}`)),
            { once: true },
          );
        });
      };

      void Promise.all([
        image.decode(),
        waitForImage(newestPortrait),
        waitForImage(leavingPortrait),
        waitForImage(background),
      ])
        .then(() => {
          try {
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d", {
              willReadFrequently: true,
            });
            if (!context) throw new Error("capture proof canvas unavailable");
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(
              0,
              0,
              canvas.width,
              canvas.height,
            ).data;
            let alphaPixels = 0;
            let hash = 2_166_136_261;
            const buckets = new Set<number>();
            for (let offset = 0; offset < pixels.length; offset += 4) {
              const red = pixels[offset] ?? 0;
              const green = pixels[offset + 1] ?? 0;
              const blue = pixels[offset + 2] ?? 0;
              const alpha = pixels[offset + 3] ?? 0;
              if (alpha > 0) alphaPixels += 1;
              if (offset % 64 === 0) {
                buckets.add(
                  (Math.floor(red / 32) << 6) |
                    (Math.floor(green / 32) << 3) |
                    Math.floor(blue / 32),
                );
                hash ^= red | (green << 8) | (blue << 16) | (alpha << 24);
                hash = Math.imul(hash, 16_777_619) >>> 0;
              }
            }
            const sampleAlpha = (x: number, y: number) =>
              pixels[(y * canvas.width + x) * 4 + 3] ?? 0;
            const rootRect = root.getBoundingClientRect();
            const scaleX = canvas.width / rootRect.width;
            const scaleY = canvas.height / rootRect.height;
            const captureRect = (rect: DOMRect) => ({
              x: (rect.left - rootRect.left) * scaleX,
              y: (rect.top - rootRect.top) * scaleY,
              width: rect.width * scaleX,
              height: rect.height * scaleY,
            });
            const drawReference = (
              asset: HTMLImageElement,
              destination: ReturnType<typeof captureRect>,
              cover: boolean,
            ) => {
              const reference = document.createElement("canvas");
              reference.width = canvas.width;
              reference.height = canvas.height;
              const referenceContext = reference.getContext("2d", {
                willReadFrequently: true,
              });
              if (!referenceContext) {
                throw new Error("capture proof reference canvas unavailable");
              }
              if (cover) {
                const sourceAspect = asset.naturalWidth / asset.naturalHeight;
                const destinationAspect =
                  destination.width / destination.height;
                let sourceX = 0;
                let sourceY = 0;
                let sourceWidth = asset.naturalWidth;
                let sourceHeight = asset.naturalHeight;
                if (sourceAspect > destinationAspect) {
                  sourceWidth = asset.naturalHeight * destinationAspect;
                  sourceX = (asset.naturalWidth - sourceWidth) / 2;
                } else {
                  sourceHeight = asset.naturalWidth / destinationAspect;
                  sourceY = (asset.naturalHeight - sourceHeight) / 2;
                }
                referenceContext.drawImage(
                  asset,
                  sourceX,
                  sourceY,
                  sourceWidth,
                  sourceHeight,
                  destination.x,
                  destination.y,
                  destination.width,
                  destination.height,
                );
              } else {
                referenceContext.drawImage(
                  asset,
                  destination.x,
                  destination.y,
                  destination.width,
                  destination.height,
                );
              }
              return referenceContext.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
              ).data;
            };
            const portraitRect = captureRect(
              newestPortrait.getBoundingClientRect(),
            );
            const newestReference = drawReference(
              newestPortrait,
              portraitRect,
              false,
            );
            const leavingReference = drawReference(
              leavingPortrait,
              portraitRect,
              false,
            );
            const portraitMatchRatio = (reference: Uint8ClampedArray) => {
              let samples = 0;
              let matches = 0;
              const maxY = Math.min(
                canvas.height,
                Math.floor(canvas.height * 0.64),
              );
              const portraitLeft = Math.max(0, Math.floor(portraitRect.x));
              const portraitRight = Math.min(
                canvas.width,
                Math.ceil(portraitRect.x + portraitRect.width),
              );
              for (let y = 0; y < maxY; y += 1) {
                for (let x = portraitLeft; x < portraitRight; x += 1) {
                  const offset = (y * canvas.width + x) * 4;
                  if ((reference[offset + 3] ?? 0) < 230) continue;
                  const referenceLuminance =
                    (reference[offset] ?? 0) * 0.2126 +
                    (reference[offset + 1] ?? 0) * 0.7152 +
                    (reference[offset + 2] ?? 0) * 0.0722;
                  if (referenceLuminance < 72) continue;
                  samples += 1;
                  const redDelta =
                    (pixels[offset] ?? 0) - (reference[offset] ?? 0);
                  const greenDelta =
                    (pixels[offset + 1] ?? 0) - (reference[offset + 1] ?? 0);
                  const blueDelta =
                    (pixels[offset + 2] ?? 0) - (reference[offset + 2] ?? 0);
                  if (
                    Math.sqrt(
                      redDelta * redDelta +
                        greenDelta * greenDelta +
                        blueDelta * blueDelta,
                    ) <= 72
                  ) {
                    matches += 1;
                  }
                }
              }
              return { samples, ratio: samples === 0 ? 0 : matches / samples };
            };
            const newestPortraitMatch = portraitMatchRatio(newestReference);
            const leavingPortraitMatch = portraitMatchRatio(leavingReference);

            const backgroundRect = captureRect(
              background.getBoundingClientRect(),
            );
            const backgroundReference = drawReference(
              background,
              backgroundRect,
              true,
            );
            let backgroundSamples = 0;
            let backgroundSourceSum = 0;
            let backgroundCaptureSum = 0;
            let backgroundSourceSquared = 0;
            let backgroundCaptureSquared = 0;
            let backgroundProducts = 0;
            const regionLeft = Math.floor(canvas.width * 0.02);
            const regionRight = Math.floor(canvas.width * 0.48);
            const regionTop = Math.floor(canvas.height * 0.27);
            const regionBottom = Math.floor(canvas.height * 0.68);
            for (let y = regionTop; y < regionBottom; y += 2) {
              for (let x = regionLeft; x < regionRight; x += 2) {
                const offset = (y * canvas.width + x) * 4;
                const sourceLuminance =
                  (backgroundReference[offset] ?? 0) * 0.2126 +
                  (backgroundReference[offset + 1] ?? 0) * 0.7152 +
                  (backgroundReference[offset + 2] ?? 0) * 0.0722;
                const captureLuminance =
                  (pixels[offset] ?? 0) * 0.2126 +
                  (pixels[offset + 1] ?? 0) * 0.7152 +
                  (pixels[offset + 2] ?? 0) * 0.0722;
                backgroundSamples += 1;
                backgroundSourceSum += sourceLuminance;
                backgroundCaptureSum += captureLuminance;
                backgroundSourceSquared += sourceLuminance * sourceLuminance;
                backgroundCaptureSquared += captureLuminance * captureLuminance;
                backgroundProducts += sourceLuminance * captureLuminance;
              }
            }
            const backgroundNumerator =
              backgroundSamples * backgroundProducts -
              backgroundSourceSum * backgroundCaptureSum;
            const backgroundDenominator = Math.sqrt(
              (backgroundSamples * backgroundSourceSquared -
                backgroundSourceSum * backgroundSourceSum) *
                (backgroundSamples * backgroundCaptureSquared -
                  backgroundCaptureSum * backgroundCaptureSum),
            );
            const bottomY = Math.max(0, canvas.height - 42);
            let bottomEdgeChanges = 0;
            let previous = -1;
            for (let x = 0; x < canvas.width; x += 2) {
              const offset = (bottomY * canvas.width + x) * 4;
              const luminance =
                ((pixels[offset] ?? 0) +
                  (pixels[offset + 1] ?? 0) +
                  (pixels[offset + 2] ?? 0)) /
                3;
              const bucket = Math.floor(luminance / 24);
              if (previous !== -1 && bucket !== previous)
                bottomEdgeChanges += 1;
              previous = bucket;
            }
            done({
              width: canvas.width,
              height: canvas.height,
              alphaCoverage: alphaPixels / (canvas.width * canvas.height),
              colorBuckets: buckets.size,
              bottomEdgeChanges,
              cornerAlpha: [
                sampleAlpha(0, 0),
                sampleAlpha(canvas.width - 1, 0),
                sampleAlpha(0, canvas.height - 1),
                sampleAlpha(canvas.width - 1, canvas.height - 1),
              ],
              hash,
              newestPortraitSamples: newestPortraitMatch.samples,
              newestPortraitMatchRatio: newestPortraitMatch.ratio,
              leavingPortraitMatchRatio: leavingPortraitMatch.ratio,
              backgroundCorrelation:
                backgroundDenominator > 0
                  ? backgroundNumerator / backgroundDenominator
                  : 0,
              newestPortraitNaturalSize: `${newestPortrait.naturalWidth}x${newestPortrait.naturalHeight}`,
              newestPortraitRect: `${Math.round(portraitRect.x)},${Math.round(portraitRect.y)},${Math.round(portraitRect.width)},${Math.round(portraitRect.height)}`,
              backgroundNaturalSize: `${background.naturalWidth}x${background.naturalHeight}`,
              backgroundRect: `${Math.round(backgroundRect.x)},${Math.round(backgroundRect.y)},${Math.round(backgroundRect.width)},${Math.round(backgroundRect.height)}`,
            });
          } catch (error: unknown) {
            done(
              `ERROR:${error instanceof Error ? error.message : "capture proof pixel sampling failed"}`,
            );
          }
        })
        .catch((error: unknown) => {
          done(
            `ERROR:${error instanceof Error ? error.message : "capture proof pixel sampling failed"}`,
          );
        });
    },
    thumbnailSelector,
    anchors.captureProof.root,
    newestPortraitFragment,
    leavingPortraitFragment,
  );
  if (typeof payload === "string") {
    if (payload.startsWith("ERROR:")) {
      throw new Error(payload.slice("ERROR:".length));
    }
    throw new Error(
      `capture proof pixel sampling returned unexpected string: ${payload}`,
    );
  }
  return payload;
}

async function currentInterrogationPortrait(expectedFragment: string): Promise<{
  portraitCount: number;
  winner: boolean;
  winnerMatches: boolean;
  winnerSrc: string;
}> {
  return browser.execute((fragment: string) => {
    const portraits = Array.from(
      document.querySelectorAll<HTMLImageElement>(
        '[data-interrogation-subject-art] img.portrait[data-save-thumbnail-asset-role="portrait"]',
      ),
    );
    const winner = portraits.find(
      (candidate) =>
        candidate.getAttribute("data-save-crossfade-state") === "visible" &&
        candidate.getAttribute("data-save-crossfade-order") ===
          candidate.getAttribute("data-save-crossfade-request"),
    );
    return {
      portraitCount: portraits.length,
      winner: winner !== undefined,
      winnerMatches: winner?.src.includes(fragment) ?? false,
      winnerSrc: winner?.src ?? "",
    };
  }, expectedFragment);
}

async function exportProofThumbnailArtifact(): Promise<string> {
  const payload = await browser.executeAsync(
    (selector: string, done: (result: string) => void) => {
      const image = document.querySelector(selector) as HTMLImageElement | null;
      if (!image) {
        done("ERROR:capture proof image missing");
        return;
      }
      void fetch(image.src)
        .then((response) => response.blob())
        .then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.addEventListener(
                "load",
                () => resolve(String(reader.result ?? "")),
                { once: true },
              );
              reader.addEventListener(
                "error",
                () => reject(new Error("thumbnail FileReader failed")),
                { once: true },
              );
              reader.readAsDataURL(blob);
            }),
        )
        .then(
          (dataUrl) => done(dataUrl),
          (error: unknown) =>
            done(
              `ERROR:${error instanceof Error ? error.message : "thumbnail export failed"}`,
            ),
        );
    },
    anchors.captureProof.thumbnail,
  );
  if (payload.startsWith("ERROR:")) {
    throw new Error(payload.slice("ERROR:".length));
  }
  const prefix = "data:image/png;base64,";
  if (!payload.startsWith(prefix)) {
    throw new Error("capture proof thumbnail export was not PNG");
  }
  const artifact = path.join(
    process.cwd(),
    "e2e-artifacts",
    "save-e2e",
    "capture-proof.png",
  );
  mkdirSync(path.dirname(artifact), { recursive: true });
  writeFileSync(artifact, Buffer.from(payload.slice(prefix.length), "base64"));
  return artifact;
}

async function recordPortraitGeometry(name: string): Promise<void> {
  const output = process.env.LYRA_E2E_OUTPUT_DIR ?? process.cwd();
  await browser.waitUntil(
    async () =>
      browser.execute(() =>
        Array.from(
          document.querySelectorAll<HTMLImageElement>("img.portrait"),
        ).some((image) => image.complete && image.naturalWidth > 0),
      ),
    { timeout: 30000, timeoutMsg: `${name}: portrait did not load` },
  );
  const geometry = await browser.execute(() => {
    const rect = (selector: string) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        bottom: box.bottom,
        right: box.right,
        text: element.textContent?.trim() ?? "",
      };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      header: rect(".shell > header"),
      backdrop: rect(".backdrop"),
      stamp: rect(".stamp"),
      portrait: rect("img.portrait.visible"),
      portraitFrame: rect(".interrogation-subject-art"),
      toolbar: rect(".interrogation-menu-toolbar"),
      leftStack: rect(".stage-left-stack"),
      dialogue: rect(".wrapper .box"),
      questions: rect(".interrogation[data-interrogation-question-record]"),
    };
  });
  await browser.saveScreenshot(path.join(output, `${name}.png`));
  writeFileSync(
    path.join(output, `${name}.json`),
    JSON.stringify(geometry, null, 2),
  );
  if (name === "ordinary-dialogue-800x600") {
    if (!geometry.stamp || !geometry.portrait) {
      throw new Error("ordinary portrait or stamp is missing");
    }
    expect(geometry.portrait.y).toBeGreaterThanOrEqual(geometry.stamp.bottom);
  }
}

describe("packaged gameplay thumbnail proof", () => {
  it("captures the real gameplay root and keeps failure injection one-shot", async () => {
    let rootAspect: number | null = null;
    const unavailableCaptures: Array<{
      manualSave: NativeSave;
      captureBeforeSave: CaptureWrapperStatus;
      captureAfterSave: CaptureWrapperStatus;
    }> = [];
    let proofSaveId = "";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (attempt > 1) {
        await waitForPersistenceIdle();
      }
      // Replay from a fresh document rather than jumpToProductionScene: the
      // latter awaits an embedded-WebDriver async script which can starve the
      // same bridge needed to settle the scene-navigation command.
      await resetCaptureProofStorage();
      await startCaptureProofAtScene(
        anchors.captureProof.sceneId,
        anchors.captureProof.sceneEntryDialogue,
      );
      await browser.waitUntil(
        async () => elementExists(anchors.captureProof.probe),
        {
          timeout: 10000,
          timeoutMsg: "packaged capture proof probe did not mount",
        },
      );
      await waitForDialogueText(anchors.captureProof.preSwapDialogue);
      await ensureMinimumWindowViewport();
      await recordPortraitGeometry("ordinary-dialogue-800x600");

      const attemptRootAspect = await browser.execute((selector: string) => {
        const root = document.querySelector(selector);
        if (!root) return 0;
        const rect = root.getBoundingClientRect();
        return rect.width / rect.height;
      }, anchors.captureProof.root);

      // A same-scene advance autosaves without a new screenshot; the fresh
      // autosave keeps the scene's image.
      await waitForPersistenceIdle();
      const captureBeforeSwap = await captureWrapperStatus();
      const autosaveIdsBeforeSwap = autosaveSaveIds();
      await advanceCaptureProofDialogueOnce();
      const progressAutosave = await waitForFreshNativeAutosave(
        autosaveIdsBeforeSwap,
        `capture proof attempt ${attempt}`,
      );
      expect((await captureWrapperStatus()).calls).toBe(
        captureBeforeSwap.calls,
      );
      expect(
        captureProofNativeAutosaveIsReady({
          priorSaveIds: autosaveIdsBeforeSwap,
          currentSaveId: progressAutosave.saveId,
          currentThumbnailType: progressAutosave.thumbnailType,
        }),
      ).toBe(true);

      const {
        captureBefore: captureBeforeSave,
        captureAfter: captureAfterSave,
        save: manualSave,
      } = await saveManualAndReturn(1, "捕捉正向控制", attempt > 1);
      if (captureAfterSave.calls !== captureBeforeSave.calls + 1) {
        throw new Error(
          `capture proof expected exactly one capture request for the manual save; baseline=${JSON.stringify(captureBeforeSave)} current=${JSON.stringify(captureAfterSave)}`,
        );
      }
      if (captureAfterSave.available !== captureBeforeSave.available + 1) {
        throw new Error(
          `capture proof expected exactly one available capture for the manual save; baseline=${JSON.stringify(captureBeforeSave)} current=${JSON.stringify(captureAfterSave)}`,
        );
      }
      if (captureAfterSave.lastClosedReason !== "") {
        throw new Error(
          `capture proof wrapper closed unavailable during the manual save; baseline=${JSON.stringify(captureBeforeSave)} current=${JSON.stringify(captureAfterSave)}`,
        );
      }
      if (
        captureAfterSave.embeddedZhHantCodePointCount < 1 ||
        captureAfterSave.embeddedFontChunkCount < 1 ||
        captureAfterSave.embeddedFontCssBytes < 1 ||
        captureAfterSave.embeddedFontCssBytes > 2_000_000
      ) {
        throw new Error(
          `capture proof did not use a bounded embedded zh-Hant font subset: ${JSON.stringify(captureAfterSave)}`,
        );
      }

      if (manualSave.thumbnailType === "available") {
        const selection = captureAfterSave.crossfadeEvidence;
        if (
          !selection?.ticket ||
          !selection.portraits.some((portrait) =>
            portrait.winner.includes(anchors.captureProof.newestPortrait),
          )
        ) {
          throw new Error(
            `capture proof did not select the newest portrait: ${JSON.stringify(selection)}`,
          );
        }
        expect(manualSave.sidecarSha256).toBe(`sha256:${selection.sha256}`);
        proofSaveId = manualSave.saveId;
        const evidence = {
          selection,
          manualSave,
          captureBeforeSave,
          captureAfterSave,
        };
        console.log(
          "[capture proof winner selection]",
          JSON.stringify(evidence),
        );
        writeFileSync(
          path.join(
            process.env.LYRA_E2E_OUTPUT_DIR ?? process.cwd(),
            "capture-winner-selection.json",
          ),
          JSON.stringify(evidence, null, 2),
        );
        rootAspect = attemptRootAspect;
        break;
      }
      unavailableCaptures.push({
        manualSave,
        captureBeforeSave,
        captureAfterSave,
      });
      console.warn(
        `[capture proof] attempt ${attempt} committed an unavailable thumbnail; replaying the same capture once: ${JSON.stringify({ manualSave, captureBeforeSave, captureAfterSave })}`,
      );
    }
    if (rootAspect === null) {
      throw new Error(
        `capture proof exhausted its bounded fresh-capture retry; unavailable=${JSON.stringify(unavailableCaptures)}`,
      );
    }

    await refreshProof();
    const proofState = await browser.execute((probe: string) => {
      const element = document.querySelector(probe);
      return {
        status: element?.getAttribute("data-capture-proof-status"),
        saveId: element?.getAttribute("data-capture-proof-save-id"),
        errorCode: element?.getAttribute("data-capture-proof-error-code"),
        errorMessage: element?.getAttribute("data-capture-proof-error-message"),
        errorStage: element?.getAttribute("data-capture-proof-error-stage"),
        unavailableReason: element?.getAttribute(
          "data-capture-proof-unavailable-reason",
        ),
      };
    }, anchors.captureProof.probe);
    expect(proofState).toEqual({
      status: "ready",
      saveId: proofSaveId,
      errorCode: "",
      errorMessage: "",
      errorStage: "",
      unavailableReason: "",
    });
    const first = await proofPixels();
    const artifact = await exportProofThumbnailArtifact();
    console.log("[capture proof artifact]", artifact);
    expect(first.width).toBeGreaterThan(0);
    expect(first.height).toBeGreaterThan(0);
    expect(first.width).toBeLessThanOrEqual(480);
    expect(first.height).toBeLessThanOrEqual(360);
    expect(first.width / first.height).toBeCloseTo(rootAspect, 2);
    expect(first.alphaCoverage).toBeGreaterThan(0.9);
    expect(first.colorBuckets).toBeGreaterThan(24);
    expect(first.bottomEdgeChanges).toBeGreaterThan(8);
    expect(first.cornerAlpha.every((alpha) => alpha > 0)).toBe(true);
    console.log(
      "[capture proof asset signature]",
      JSON.stringify({
        newestPortraitNaturalSize: first.newestPortraitNaturalSize,
        newestPortraitRect: first.newestPortraitRect,
        newestPortraitSamples: first.newestPortraitSamples,
        newestPortraitMatchRatio: first.newestPortraitMatchRatio,
        leavingPortraitMatchRatio: first.leavingPortraitMatchRatio,
        backgroundNaturalSize: first.backgroundNaturalSize,
        backgroundRect: first.backgroundRect,
        backgroundCorrelation: first.backgroundCorrelation,
      }),
    );
    if (
      first.newestPortraitSamples < 1_000 ||
      first.newestPortraitMatchRatio <= 0.25 ||
      first.newestPortraitMatchRatio - first.leavingPortraitMatchRatio <= 0.08
    ) {
      throw new Error(
        `capture proof did not paint the newest portrait distinctly from the leaving portrait: ${JSON.stringify(first)}`,
      );
    }
    if (first.backgroundCorrelation <= 0.25) {
      throw new Error(
        `capture proof did not retain the authored background structure: ${JSON.stringify(first)}`,
      );
    }

    await browser.pause(1700);
    const second = await proofPixels();
    expect(second.hash).toBe(first.hash);

    await browser.execute((selector: string) => {
      (document.querySelector(selector) as HTMLButtonElement | null)?.click();
    }, anchors.captureProof.forceUnavailable);
    // Slot 3 stays empty for the interrogation test below.
    const forced = await saveManualAndReturn(2, "捕捉失敗注入", false);
    expect(forced.captureAfter.calls).toBe(forced.captureBefore.calls + 1);
    expect(forced.captureAfter.available).toBe(forced.captureBefore.available);
    await refreshProof();
    expect(
      await browser.execute(
        (probe: string) =>
          document
            .querySelector(probe)
            ?.getAttribute("data-capture-proof-status"),
        anchors.captureProof.probe,
      ),
    ).toBe("unavailable");

    await waitForDialoguePortraitAndText(
      anchors.captureProof.recoveryPortraitDialogue,
      anchors.captureProof.leavingPortrait,
    );
    const recovered = await saveManualAndReturn(2, "捕捉恢復", true);
    expect(recovered.captureAfter.available).toBe(
      recovered.captureBefore.available + 1,
    );
    await refreshProof();
    expect(
      await browser.execute(
        (probe: string) =>
          document
            .querySelector(probe)
            ?.getAttribute("data-capture-proof-status"),
        anchors.captureProof.probe,
      ),
    ).toBe("ready");
  });
  it("skips transient interrogation capture and keeps explicit saves captured", async () => {
    async function withStepContext<T>(
      step: string,
      fn: () => Promise<T>,
    ): Promise<T> {
      try {
        return await fn();
      } catch (error) {
        let stateSummary = "state unavailable";
        try {
          const state = await getPackagedGameState();
          stateSummary = `scene=${state.scene.id}, sceneKind=${state.scene.kind}, mode=${state.mode.type}`;
        } catch {
          // state retrieval also failed; keep "state unavailable"
        }
        throw new Error(
          `interrogation capture proof: step "${step}" failed. ` +
            `Game state: ${stateSummary}.`,
          { cause: error },
        );
      }
    }

    await waitForPersistenceIdle();
    await resetCaptureProofStorage();
    const startAtInterrogation = startCaptureProofAtScene(
      anchors.unicodeSave.interrogationSceneId,
      anchors.unicodeSave.interrogationEntryDialogue,
    );
    // Scene 4's production entry anchor is the second authored dialogue line,
    // so advance its intro while startCaptureProofAtScene waits for that exact
    // anchor to become visible. The scene itself is still selected directly by
    // the existing helper; no scene-jump command is involved.
    await waitForPackagedGameState(
      (state) => state.scene.id === anchors.unicodeSave.interrogationSceneId,
      30000,
      "interrogation scene did not become current after direct start",
    );
    for (let step = 0; step < 80; step += 1) {
      const current = await getPackagedGameState();
      if (
        current.mode.type === "dialogue" &&
        "text" in current.mode.current &&
        current.mode.current.text.includes(
          anchors.unicodeSave.interrogationEntryDialogue,
        )
      ) {
        break;
      }
      if (current.mode.type !== "dialogue") {
        throw new Error(
          "interrogation intro left dialogue before its entry anchor appeared",
        );
      }
      const cursorBefore = current.mode.queueToken.cursor;
      const advanced = await withStepContext(`intro advance step ${step}`, () =>
        advanceDialogueOnce(),
      );
      if (!advanced) {
        throw new Error("interrogation intro advance control disappeared");
      }
      await waitForPackagedGameState(
        (next) =>
          next.mode.type === "dialogue" &&
          (("text" in next.mode.current &&
            next.mode.current.text.includes(
              anchors.unicodeSave.interrogationEntryDialogue,
            )) ||
            next.mode.queueToken.cursor !== cursorBefore),
        30000,
        "interrogation intro did not settle after advancing",
      );
    }
    await startAtInterrogation;
    await browser.waitUntil(
      async () => elementExists(anchors.captureProof.probe),
      {
        timeout: 10000,
        timeoutMsg: "packaged capture proof probe did not mount",
      },
    );
    await withStepContext("drain interrogation intro dialogue", () =>
      drainCurrentDialogue("interrogation"),
    );
    await dismissAllPendingAcquisitions();
    await waitForPersistenceIdle();

    const captureBefore = await captureWrapperStatus();
    const autosaveIdsBefore = autosaveSaveIds();

    await withStepContext("click interrogation question", () =>
      clickButton(anchors.unicodeSave.interrogationQuestion),
    );
    await waitForPackagedGameState(
      (state) =>
        state.mode.type === "dialogue" && state.scene.kind === "interrogation",
      30000,
      "interrogation testimony did not enter Playing",
    );

    await withStepContext(
      "advance dialogue until challenge button appears",
      () =>
        advanceDialogueUntil(async () => {
          return browser.execute((label: string) => {
            return Array.from(document.querySelectorAll("button")).some(
              (button) => (button.textContent ?? "").includes(label),
            );
          }, anchors.unicodeSave.challenge);
        }, 80),
    );

    await withStepContext("click challenge button", () =>
      clickButton(anchors.unicodeSave.challenge),
    );
    await withStepContext(
      "advance dialogue until presenting phase appears",
      () =>
        advanceDialogueUntil(async () => {
          const state = await getPackagedGameState();
          return (
            state.mode.type === "interrogation" &&
            state.scene.kind === "interrogation" &&
            state.scene.visiblePhases.some(
              (phase) => phase.crossExam?.presenting === true,
            )
          );
        }, 80),
    );

    await waitForPersistenceIdle();
    const captureAfterInterrogation = await captureWrapperStatus();
    expect(captureAfterInterrogation.calls).toBe(captureBefore.calls);
    expect(captureAfterInterrogation.available).toBe(captureBefore.available);

    const fresh = await waitForFreshNativeAutosave(
      autosaveIdsBefore,
      "interrogation no-thumbnail progress",
    );
    // No new capture above: the slot keeps the image from entering the scene.
    expect(fresh.thumbnailType).toBe("available");

    const newest = newestAutosaveSlot();
    if (!newest?.envelope || newest.envelope.saveId !== fresh.saveId) {
      throw new Error(
        "fresh interrogation autosave is not the newest autosave",
      );
    }
    const envelope = newest.envelope;

    expect(envelope.summary.sceneId).toBe(
      anchors.unicodeSave.interrogationSceneId,
    );
    expect(envelope.snapshot.scene.type).toBe("interrogation");
    if (envelope.snapshot.scene.type !== "interrogation") {
      throw new Error(
        "interrogation autosave did not persist interrogation state",
      );
    }
    expect(envelope.snapshot.scene.crossExam.type).toBe("presenting");
    expect(envelope.snapshot.scene.enteredPhaseIds.length).toBeGreaterThan(0);

    await waitForPersistenceIdle();
    await withStepContext("manual save slot 3", () =>
      saveManualSlot(3, "訊問捕捉正向控制"),
    );

    const captureAfterManualSave = await captureWrapperStatus();
    expect(captureAfterManualSave.calls).toBe(
      captureAfterInterrogation.calls + 1,
    );

    await closePersistenceBrowserToGameplay();
  });
  it("captures the current Interrogation portrait after an expression transition", async function () {
    this.timeout(1_800_000);
    const interrogationSceneId = "interrogation_scene_4";
    const standardPortrait = "portraits/miyake_sota/standard.png";
    const standardPortraitAssetId = "portrait.miyake_sota.standard";
    const strainedPortrait = "portraits/miyake_sota/strained.png";

    await resetCaptureProofStorage();
    await startCaptureProofAtScene(
      anchors.captureProof.sceneId,
      anchors.captureProof.sceneEntryDialogue,
    );
    await jumpToProductionScene(interrogationSceneId);
    await advanceDialogueUntil(async () => {
      const state = await getPackagedGameState();
      return (
        state.scene.id === interrogationSceneId &&
        state.mode.type === "interrogation"
      );
    }, 160);
    await waitForPackagedGameState(
      (state) =>
        state.scene.kind === "interrogation" &&
        state.scene.currentPhaseId === "ask_miyake" &&
        state.mode.type === "interrogation",
      30000,
      "Interrogation capture proof did not reach the question menu",
    );

    await ensureMinimumWindowViewport();
    await recordPortraitGeometry("interrogation-question-800x600");
    await clickButton("二十二點五十六分左右在哪裡");
    await waitForPackagedGameState(
      (state) =>
        state.mode.type === "dialogue" &&
        state.mode.crossExamLineId !== null &&
        state.mode.current.kind === "line" &&
        state.mode.current.portrait?.assetId === standardPortraitAssetId,
      30000,
      "Interrogation capture proof did not reach the standard testimony portrait",
    );
    await recordPortraitGeometry("interrogation-testimony-800x600");
    await advanceDialogueUntil(
      async () =>
        browser.execute(
          () =>
            document.querySelector("button.xexam-challenge:not(:disabled)") !==
            null,
        ),
      80,
    );
    const initialPortrait =
      await currentInterrogationPortrait(standardPortrait);
    expect(initialPortrait.portraitCount).toBeGreaterThan(0);
    expect(initialPortrait.winner).toBe(true);
    expect(initialPortrait.winnerMatches).toBe(true);

    await clickButton("反駁");
    await advanceDialogueUntil(async () => {
      try {
        const state = await getPackagedGameState();
        return (
          state.scene.kind === "interrogation" &&
          state.mode.type === "interrogation" &&
          state.scene.visiblePhases.some(
            (phase) => phase.id === "ask_miyake" && phase.crossExam?.presenting,
          )
        );
      } catch {
        return false;
      }
    }, 80);
    const presenting = await waitForPackagedGameState(
      (state) =>
        state.scene.kind === "interrogation" &&
        state.mode.type === "interrogation" &&
        state.scene.visiblePhases.some(
          (phase) => phase.id === "ask_miyake" && phase.crossExam?.presenting,
        ),
      30000,
      "Interrogation capture proof did not open Present",
    );
    if (presenting.scene.kind !== "interrogation") {
      throw new Error(
        "Interrogation capture proof Present state was not interrogation",
      );
    }
    const evidence = presenting.inventory.evidence.find(
      (candidate) => candidate.id === "closing_routine",
    );
    if (!evidence) {
      throw new Error(
        "Interrogation capture proof closing routine evidence is missing",
      );
    }

    await waitForPersistenceIdle();
    const captureBeforeTransition = await captureWrapperStatus();
    await clickButton(evidence.name);
    const transitioned = await waitForPackagedGameState(
      (state) =>
        state.mode.type === "dialogue" &&
        state.mode.current.kind === "line" &&
        state.mode.current.portrait?.characterId === "miyake_sota" &&
        state.mode.current.portrait.expression === "strained",
      30000,
      "Interrogation capture proof did not reach the strained response",
    );
    if (transitioned.mode.type !== "dialogue") {
      throw new Error(
        "Interrogation capture proof transition was not dialogue",
      );
    }
    expect(transitioned.mode.current.kind).toBe("line");

    await browser.waitUntil(
      async () => {
        const portrait = await currentInterrogationPortrait(strainedPortrait);
        return portrait.winner && portrait.winnerMatches;
      },
      {
        timeout: 30000,
        interval: 50,
        timeoutMsg:
          "Interrogation capture proof did not expose the strained portrait as the current winner",
      },
    );
    const currentPortrait =
      await currentInterrogationPortrait(strainedPortrait);
    expect(currentPortrait.portraitCount).toBeGreaterThan(0);
    expect(currentPortrait.winner).toBe(true);
    expect(currentPortrait.winnerMatches).toBe(true);
    expect(currentPortrait.winnerSrc).not.toContain(standardPortrait);

    // Interrogation-scene dialogue mutations autosave WITHOUT thumbnail
    // capture by design (`dialogue_persistence_policy` keeps same-scene
    // interrogation progress transient), so the post-Present autosaves never
    // issue a capture request. Trigger the capture through the explicit
    // manual-save path instead (plan §5.5) while the strained portrait is the
    // current crossfade winner.
    await saveManualSlot(3, "訊問表情轉換捕捉", true);

    let lastPolledStatus: CaptureWrapperStatus | null = null;
    await browser.waitUntil(
      async () => {
        const status = await captureWrapperStatus();
        lastPolledStatus = status;
        return (
          status.calls > captureBeforeTransition.calls &&
          status.available > captureBeforeTransition.available &&
          status.lastClosedReason === ""
        );
      },
      {
        timeout: 90000,
        interval: 100,
        timeoutMsg: `Interrogation portrait capture did not complete as available (baseline=${JSON.stringify(captureBeforeTransition)} lastPolled=${JSON.stringify(lastPolledStatus)})`,
      },
    );
    const captureAfterTransition = await captureWrapperStatus();
    expect(captureAfterTransition.available).toBeGreaterThan(
      captureBeforeTransition.available,
    );
    expect(captureAfterTransition.lastClosedReason).toBe("");

    const manualEnvelope = await waitForSaveE2eEnvelope(
      "manual-3",
      (envelope) => envelope.thumbnail.type === "available",
      30000,
    );
    expect(manualEnvelope.summary.sceneId).toBe(interrogationSceneId);

    await closePersistenceBrowserToGameplay();

    const manualThumbnailSelector = "[data-capture-proof-manual-thumbnail]";
    const thumbnailLoaded = await browser.executeAsync(
      (saveId: string, done: (result: string) => void) => {
        const image = document.createElement("img");
        image.setAttribute("data-capture-proof-manual-thumbnail", "");
        image.style.display = "none";
        document.body.append(image);
        const internals = (
          window as unknown as {
            __TAURI_INTERNALS__?: {
              invoke: (command: string, args?: unknown) => Promise<unknown>;
            };
          }
        ).__TAURI_INTERNALS__;
        if (!internals) {
          done("ERROR:tauri internals unavailable");
          return;
        }
        void internals
          .invoke("list_saves", {})
          .then(async (opened) => {
            const slots = (
              opened as {
                browser: {
                  slots: Array<{
                    reference: { type: string; slot?: number };
                    status: { type: string };
                  }>;
                };
              }
            ).browser.slots;
            const slot = slots.find(
              (candidate) =>
                candidate.reference.type === "manual" &&
                candidate.reference.slot === 3,
            );
            if (!slot || slot.status.type !== "valid") {
              done("ERROR:manual slot 3 is missing or invalid");
              return;
            }
            const bytes = (await internals.invoke("read_save_thumbnail", {
              reference: slot.reference,
              observedSaveId: saveId,
            })) as ArrayBuffer | Uint8Array;
            const buffer = bytes instanceof Uint8Array ? bytes.buffer : bytes;
            const url = URL.createObjectURL(
              new Blob([buffer], { type: "image/png" }),
            );
            image.onload = () => done("ok");
            image.onerror = () => done("ERROR:thumbnail decode failed");
            image.src = url;
          })
          .catch((error: unknown) =>
            done(
              `ERROR:${error instanceof Error ? error.message : String(error)}`,
            ),
          );
      },
      manualEnvelope.saveId,
    );
    if (thumbnailLoaded !== "ok") {
      throw new Error(
        `Manual slot 3 thumbnail did not load for the pixel proof: ${thumbnailLoaded}`,
      );
    }
    const pixels = await proofPixels(
      strainedPortrait,
      standardPortrait,
      manualThumbnailSelector,
    );
    expect(pixels.newestPortraitSamples).toBeGreaterThan(1000);
    expect(pixels.newestPortraitMatchRatio).toBeGreaterThan(0.25);
    expect(
      pixels.newestPortraitMatchRatio - pixels.leavingPortraitMatchRatio,
    ).toBeGreaterThan(0.05);
  });

  it("preserves autosave thumbnail across rapid same-scene dialogue advances and immediate Load Game flush", async () => {
    await waitForPersistenceIdle();
    await resetCaptureProofStorage();

    const started = await browser.execute((label: string) => {
      document.getAnimations?.().forEach((animation) => {
        try {
          animation.finish();
        } catch {
          // The menu remains directly clickable even if one animation cannot finish.
        }
      });
      const button = Array.from(document.querySelectorAll("button")).find(
        (candidate) => (candidate.textContent ?? "").includes(label),
      );
      button?.click();
      return button !== undefined;
    }, anchors.startButton);
    if (!started) {
      throw new Error("rapid autosave proof start control missing");
    }

    await browser.waitUntil(
      async () => {
        if (await elementExists(advanceDialogueSelector)) return true;
        // With a save on disk, New Game asks for confirmation first.
        await browser.execute((label: string) => {
          Array.from(
            document.querySelectorAll<HTMLButtonElement>(
              "[role='dialog'] button",
            ),
          )
            .find((candidate) => candidate.textContent?.trim() === label)
            ?.click();
        }, anchors.confirmNewGame);
        return false;
      },
      {
        timeout: 30000,
        timeoutMsg: "rapid autosave proof dialogue did not appear after start",
      },
    );
    await browser.waitUntil(
      async () => elementExists(anchors.captureProof.probe),
      {
        timeout: 10000,
        timeoutMsg: "packaged capture proof probe did not mount",
      },
    );

    const initialState = await getPackagedGameState();
    expect(initialState.mode.type).toBe("dialogue");
    const initialSceneId = initialState.scene.id;
    const captureBefore = await captureWrapperStatus();
    const autosaveIdsBefore = autosaveSaveIds();

    for (let step = 0; step < 4; step += 1) {
      const before = await getPackagedGameState();
      if (before.mode.type !== "dialogue") {
        throw new Error(
          `rapid autosave proof left dialogue at step ${step}: mode=${before.mode.type}`,
        );
      }
      const cursorBefore = before.mode.queueToken.cursor;
      const clicked = await advanceDialogueOnce();
      if (!clicked) {
        throw new Error(
          `rapid autosave proof advance control disappeared at step ${step}`,
        );
      }
      await waitForPackagedGameState(
        (next) =>
          next.scene.id === initialSceneId &&
          next.mode.type === "dialogue" &&
          next.mode.queueToken.cursor !== cursorBefore,
        30000,
        `rapid autosave proof step ${step} did not advance dialogue cursor`,
      );
    }

    // Open Load Game (not Save Game, which hides the autosave section)
    // immediately so the frontend must settle the in-flight autosave capture
    // before list_saves runs its blocking flush.
    await openGameMenu();
    await clickButton(anchors.loadGame);
    await browser.waitUntil(
      async () => elementExists('[aria-label="存檔瀏覽器"]'),
      {
        timeout: 30000,
        timeoutMsg: "Load Game browser did not open after rapid advances",
      },
    );
    await waitForPersistenceIdle();

    const fresh = await waitForFreshNativeAutosave(
      autosaveIdsBefore,
      "rapid same-scene advances before Load Game",
    );
    expect(fresh.thumbnailType).toBe("available");
    const newest = newestAutosaveSlot();
    expect(newest?.envelope?.summary.sceneId).toBe(initialSceneId);
    const slotMatch = /^autosave-(\d+)$/.exec(fresh.fixedSlotName);
    if (!slotMatch) {
      throw new Error(`unexpected autosave slot name: ${fresh.fixedSlotName}`);
    }
    const slotNumber = slotMatch[1];

    const captureAfter = await captureWrapperStatus();
    expect(captureAfter.available).toBe(captureBefore.available + 1);
    expect(captureAfter.calls).toBeGreaterThanOrEqual(captureBefore.calls + 1);
    expect(captureAfter.calls).toBeLessThanOrEqual(captureBefore.calls + 2);
    expect(captureAfter.lastClosedReason).toBe("");

    const cardSelector = `article[data-slot-type="auto"][data-slot-number="${slotNumber}"]`;
    await browser.waitUntil(
      async () =>
        browser.execute((selector: string) => {
          const card = document.querySelector(selector);
          const img = card?.querySelector<HTMLImageElement>(
            ".thumbnail-frame img",
          );
          return Boolean(
            img &&
            img.complete &&
            img.naturalWidth > 0 &&
            img.naturalHeight > 0,
          );
        }, cardSelector),
      {
        timeout: 30000,
        timeoutMsg: `autosave card ${cardSelector} did not render a decoded thumbnail image`,
      },
    );
    const cardText = await browser.execute(
      (selector: string) => document.querySelector(selector)?.textContent ?? "",
      cardSelector,
    );
    expect(cardText).not.toContain(anchors.previewUnavailable);

    await closePersistenceBrowserToGameplay();
  });
});
