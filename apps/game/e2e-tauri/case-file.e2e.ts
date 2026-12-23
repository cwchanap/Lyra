import path from "node:path";
import { publicPathForAssetId } from "@lyra/asset-paths";
import {
  assertInspectedImage,
  assertScreenshotRegionPainted,
  captureScreenshotNegativeControlFrame,
  dismissAllPendingAcquisitions,
  ensureCaseFileViewport,
  getPackagedGameState,
  inspectImageElement,
  jsClickButtonContaining,
  loadPackagedCheckpoint,
  openGameMenu,
  releaseImageElementPin,
  resetE2eStorage,
} from "./helpers";
import { anchors } from "./production-anchors";
import { CASE_FILE_PREFERRED_VIEWPORT } from "../src/lib/e2e/case-file-viewport";

describe("Case File packaged flow", () => {
  beforeEach(async () => {
    await resetE2eStorage();
  });

  it("re-examines acquired production evidence through the focused menu", async () => {
    await ensureCaseFileViewport();
    await loadPackagedCheckpoint("chapter-1-investigation-with-kagami-summary");
    await dismissAllPendingAcquisitions({ cap: 1 });

    await openGameMenu();
    await jsClickButtonContaining(anchors.caseFileMenuEntry);
    await jsClickButtonContaining(anchors.caseFileEvidenceTab);
    await browser.waitUntil(
      async () =>
        browser.execute(
          (heading: string, name: string) => {
            const dialog = Array.from(
              document.querySelectorAll('[role="dialog"]'),
            ).find((candidate) =>
              Array.from(candidate.querySelectorAll("h2")).some((title) =>
                (title.textContent ?? "").includes(heading),
              ),
            );
            return !!dialog && (dialog.textContent ?? "").includes(name);
          },
          anchors.caseFile,
          anchors.evidenceName,
        ),
      { timeout: 10000, timeoutMsg: "evidence file panel missing evidence" },
    );

    const actionFocused = await browser.execute(() => {
      const detail = document.querySelector<HTMLElement>(".case-file-detail");
      const action = detail?.querySelector<HTMLButtonElement>(
        "button:not(:disabled)",
      );
      if (!action) return false;
      action.focus();
      return document.activeElement === action;
    });
    expect(actionFocused).toBe(true);

    const layout = await browser.execute(() => {
      const menu = document.querySelector<HTMLElement>(
        ".game-menu-panel.case-file",
      );
      const panel = document.querySelector<HTMLElement>(".case-file-panel");
      const scrollOwner = document.querySelector<HTMLElement>(
        ".game-menu-panel.case-file .game-menu-extra",
      );
      const rail = panel?.children.item(0) as HTMLElement | null;
      const list = panel?.children.item(1) as HTMLElement | null;
      const detail = panel?.children.item(2) as HTMLElement | null;
      if (!menu || !panel || !scrollOwner || !rail || !list || !detail) {
        return null;
      }
      const menuBounds = menu.getBoundingClientRect();
      const action = detail.querySelector<HTMLElement>("button:not(:disabled)");
      const actionBounds = action?.getBoundingClientRect() ?? null;
      return {
        viewport: { width: window.innerWidth, height: window.innerHeight },
        menu: {
          left: menuBounds.left,
          top: menuBounds.top,
          right: menuBounds.right,
          bottom: menuBounds.bottom,
        },
        columns: getComputedStyle(panel)
          .gridTemplateColumns.split(/ (?![^()]*\))/)
          .filter(Boolean).length,
        directColumns: panel.children.length,
        railLeft: rail.getBoundingClientRect().left,
        listLeft: list.getBoundingClientRect().left,
        detailLeft: detail.getBoundingClientRect().left,
        scrollOwnerOverflowY: getComputedStyle(scrollOwner).overflowY,
        nestedScrollOwners: Array.from(
          panel.querySelectorAll<HTMLElement>("*"),
        ).filter((element) => {
          const overflowY = getComputedStyle(element).overflowY;
          return overflowY === "auto" || overflowY === "scroll";
        }).length,
        actionReachable:
          actionBounds !== null &&
          actionBounds.top >= menuBounds.top &&
          actionBounds.bottom <= menuBounds.bottom,
      };
    });
    expect(layout).not.toBeNull();
    expect(layout!.viewport.width).toBeGreaterThanOrEqual(
      CASE_FILE_PREFERRED_VIEWPORT.width,
    );
    expect(layout!.viewport.height).toBeGreaterThanOrEqual(
      CASE_FILE_PREFERRED_VIEWPORT.height,
    );
    expect(layout!.menu.left).toBeGreaterThanOrEqual(-0.5);
    expect(layout!.menu.top).toBeGreaterThanOrEqual(-0.5);
    expect(layout!.menu.right).toBeLessThanOrEqual(
      layout!.viewport.width + 0.5,
    );
    expect(layout!.menu.bottom).toBeLessThanOrEqual(
      layout!.viewport.height + 0.5,
    );
    expect(layout!.columns).toBe(3);
    expect(layout!.directColumns).toBe(3);
    expect(layout!.railLeft).toBeLessThan(layout!.listLeft);
    expect(layout!.listLeft).toBeLessThan(layout!.detailLeft);
    expect(layout!.scrollOwnerOverflowY).toBe("auto");
    // The list and the detail column each scroll on their own.
    expect(layout!.nestedScrollOwners).toBe(2);
    expect(layout!.actionReachable).toBe(true);

    await browser.keys("Escape");
    await browser.waitUntil(
      async () =>
        browser.execute(
          (heading: string, entry: string) => {
            const dialog = Array.from(
              document.querySelectorAll<HTMLElement>('[role="dialog"]'),
            ).find((candidate) =>
              Array.from(candidate.querySelectorAll("h2")).some((title) =>
                (title.textContent ?? "").includes(heading),
              ),
            );
            const active = document.activeElement;
            return (
              dialog !== undefined &&
              active instanceof HTMLButtonElement &&
              dialog.contains(active) &&
              (active.textContent ?? "").includes(entry)
            );
          },
          anchors.gameMenu,
          anchors.caseFileMenuEntry,
        ),
      {
        timeout: 10000,
        timeoutMsg:
          "Escape did not return one layer to the focused Case File menu entry",
      },
    );

    await jsClickButtonContaining(anchors.caseFileMenuEntry);
    await jsClickButtonContaining(anchors.caseFileEvidenceTab);
    await jsClickButtonContaining(anchors.evidenceName);
    await browser.waitUntil(
      async () =>
        browser.execute((label: string) => {
          return Array.from(document.querySelectorAll("button")).some(
            (button) =>
              (button.textContent ?? "").includes(label) && !button.disabled,
          );
        }, anchors.caseFileReexamine),
      {
        timeout: 10000,
        timeoutMsg: "production evidence did not expose enabled re-examination",
      },
    );
    await jsClickButtonContaining(anchors.caseFileReexamine);
    await browser.waitUntil(
      async () =>
        browser.execute(
          (caseFileHeading: string, advance: string) => {
            const caseFileOpen = Array.from(
              document.querySelectorAll('[role="dialog"]'),
            ).some((dialog) =>
              Array.from(dialog.querySelectorAll("h2")).some((heading) =>
                (heading.textContent ?? "").includes(caseFileHeading),
              ),
            );
            const dialogueVisible = Array.from(
              document.querySelectorAll("button"),
            ).some((button) => (button.textContent ?? "").includes(advance));
            return !caseFileOpen && dialogueVisible;
          },
          anchors.caseFile,
          anchors.advanceDialogue,
        ),
      {
        timeout: 10000,
        timeoutMsg:
          "Case File re-examination did not close the menu and enter dialogue",
      },
    );
  });

  it("rejects hidden or occluded evidence images even over colorful content in the compositor", async () => {
    await ensureCaseFileViewport();
    await loadPackagedCheckpoint("chapter-1-investigation-with-kagami-summary");
    await dismissAllPendingAcquisitions({ cap: 1 });

    const state = await getPackagedGameState();
    const record = state.inventory.evidence.find(
      (item) => item.name === anchors.evidenceName,
    );
    expect(record?.imageAssetId).toBeTruthy();
    const expectedPath = publicPathForAssetId(
      record!.imageAssetId!,
      "evidence",
    );

    await openGameMenu();
    await jsClickButtonContaining(anchors.caseFileMenuEntry);
    await jsClickButtonContaining(anchors.caseFileEvidenceTab);
    await jsClickButtonContaining(anchors.evidenceName);

    const inspection = await inspectImageElement({
      selector: anchors.caseFileRecordImageSelector,
      expectedPath,
      label: "Case File compositor negative control",
    });
    assertInspectedImage(
      inspection.inspection,
      "Case File compositor negative control",
    );

    const outputDir = process.env.LYRA_E2E_OUTPUT_DIR ?? process.cwd();
    const runCrop = (suffix: string, scrollIntoView = false) =>
      assertScreenshotRegionPainted({
        selector: anchors.caseFileRecordImageSelector,
        imageSelector: anchors.caseFileRecordImageSelector,
        expectedImageSrc: inspection.sourceUrl,
        pin: inspection.pin,
        label: `Case File negative control (${suffix})`,
        screenshotPath: path.join(
          outputDir,
          `case-file-negative-control-${suffix}.png`,
        ),
        insetCssPx: 1,
        scrollIntoView,
      });
    const captureNegativeFrame = (
      suffix: string,
      expectedVisibilityReason: string,
      scrollIntoView = false,
    ) =>
      captureScreenshotNegativeControlFrame({
        selector: anchors.caseFileRecordImageSelector,
        imageSelector: anchors.caseFileRecordImageSelector,
        expectedImageSrc: inspection.sourceUrl,
        pin: inspection.pin,
        label: `Case File negative compositor frame (${suffix})`,
        screenshotPath: path.join(
          outputDir,
          `case-file-negative-compositor-${suffix}.png`,
        ),
        insetCssPx: 1,
        scrollIntoView,
        expectedVisibilityReason,
      });

    try {
      await browser.execute((selector: string) => {
        const img = document.querySelector<HTMLImageElement>(selector);
        const parent = img?.parentElement;
        if (!img || !parent) throw new Error("missing case file image");
        parent.style.background =
          "linear-gradient(45deg, #ff1144, #11ddff, #ffee00)";
        img.style.opacity = "0";
      }, anchors.caseFileRecordImageSelector);

      const hiddenFrame = await captureNegativeFrame(
        "opacity-zero",
        "opacity:0",
        true,
      );
      expect(hiddenFrame.metrics.distinctBuckets).toBeGreaterThanOrEqual(4);

      let hiddenError = "";
      try {
        await runCrop("opacity-zero");
      } catch (error) {
        hiddenError = String(error);
      }
      expect(hiddenError).toContain("not visibly painted");

      await browser.execute((selector: string) => {
        const img = document.querySelector<HTMLImageElement>(selector);
        if (!img) throw new Error("missing case file image");
        img.style.removeProperty("opacity");
        // Drop the colorful control backdrop so the positive crops can only
        // pass on the evidence image's own painted pixels.
        img.parentElement?.style.removeProperty("background");
        const rect = img.getBoundingClientRect();
        const cover = document.createElement("div");
        cover.dataset.testCover = "opaque";
        cover.style.position = "fixed";
        cover.style.left = `${rect.left}px`;
        cover.style.top = `${rect.top}px`;
        cover.style.width = `${rect.width}px`;
        cover.style.height = `${rect.height}px`;
        cover.style.zIndex = "9999";
        cover.style.background =
          "linear-gradient(135deg, #22cc66, #cc22aa, #2266ff)";
        document.body.appendChild(cover);
      }, anchors.caseFileRecordImageSelector);

      const occludedFrame = await captureNegativeFrame(
        "occluded",
        "occluded-by:div",
      );
      expect(occludedFrame.metrics.distinctBuckets).toBeGreaterThanOrEqual(4);

      let occludedError = "";
      try {
        await runCrop("occluded");
      } catch (error) {
        occludedError = String(error);
      }
      expect(occludedError).toContain("occluded-by:div");

      await browser.execute((selector: string) => {
        document
          .querySelectorAll("[data-test-cover]")
          .forEach((node) => node.remove());
        const img = document.querySelector<HTMLImageElement>(selector);
        if (!img) throw new Error("missing case file image");
        const rect = img.getBoundingClientRect();
        const cover = document.createElement("div");
        cover.dataset.testCover = "pointer-events-none";
        cover.style.position = "fixed";
        cover.style.left = `${rect.left}px`;
        cover.style.top = `${rect.top}px`;
        cover.style.width = `${rect.width}px`;
        cover.style.height = `${rect.height}px`;
        cover.style.zIndex = "9999";
        cover.style.pointerEvents = "none";
        cover.style.background =
          "linear-gradient(135deg, #22cc66, #cc22aa, #2266ff)";
        document.body.appendChild(cover);
      }, anchors.caseFileRecordImageSelector);

      const pointerEventsNoneFrame = await captureNegativeFrame(
        "occluded-pointer-events-none",
        "occluded-by:div",
      );
      expect(
        pointerEventsNoneFrame.metrics.distinctBuckets,
      ).toBeGreaterThanOrEqual(4);

      let pointerEventsNoneError = "";
      try {
        await runCrop("occluded-pointer-events-none");
      } catch (error) {
        pointerEventsNoneError = String(error);
      }
      expect(pointerEventsNoneError).toContain("occluded-by:div");

      await browser.execute((selector: string) => {
        document
          .querySelectorAll("[data-test-cover]")
          .forEach((node) => node.remove());
        const img = document.querySelector<HTMLImageElement>(selector);
        if (!img) throw new Error("missing case file image");
        const rect = img.getBoundingClientRect();
        const cover = document.createElement("div");
        cover.dataset.testCover = "transparent";
        cover.style.position = "fixed";
        cover.style.left = `${rect.left}px`;
        cover.style.top = `${rect.top}px`;
        cover.style.width = `${rect.width}px`;
        cover.style.height = `${rect.height}px`;
        cover.style.zIndex = "9999";
        document.body.appendChild(cover);
      }, anchors.caseFileRecordImageSelector);

      const transparentResult = await runCrop("transparent-cover");
      expect(transparentResult.metrics.distinctBuckets).toBeGreaterThanOrEqual(
        4,
      );

      await browser.execute(() => {
        document
          .querySelectorAll("[data-test-cover]")
          .forEach((node) => node.remove());
      });

      const visibleResult = await runCrop("visible");
      expect(visibleResult.metrics.distinctBuckets).toBeGreaterThanOrEqual(4);
    } finally {
      await browser
        .execute((selector: string) => {
          document
            .querySelectorAll("[data-test-cover]")
            .forEach((node) => node.remove());
          const img = document.querySelector<HTMLImageElement>(selector);
          img?.style.removeProperty("opacity");
          img?.parentElement?.style.removeProperty("background");
        }, anchors.caseFileRecordImageSelector)
        .catch(() => {});
      await releaseImageElementPin(inspection.pin).catch(() => {});
    }
  });
});
