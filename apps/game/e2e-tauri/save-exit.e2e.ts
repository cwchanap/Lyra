import {
  acknowledgeAcquisitionDomFirst,
  advanceDialogueUntil,
  advanceDialogueOnce,
  assertSaveE2ePhase,
  clickButton,
  clickDialogButton,
  clickSaveCardButton,
  closePersistenceBrowserToGameplay,
  continueFromTitle,
  currentPackagedDocumentIdentity,
  dialogueFingerprint,
  drainCurrentDialogue,
  elementExists,
  getPackagedGameState,
  isPackagedDisconnectError,
  invokePackagedCommand,
  jsClick,
  jumpToProductionScene,
  openGameMenu,
  requestApplicationQuit,
  requestWindowClose,
  resetE2eStorageWithStoryClearance,
  saveManualSlot,
  settlePackagedCommand,
  startFromMenu,
  waitForAcquisitionOrdinal,
  waitForDialog,
  waitForNoDialog,
  waitForPackagedDisconnect,
  waitForPackagedGameState,
  waitForPersistenceIdle,
  waitForPersistenceLayersClosed,
  waitForShell,
} from "./helpers";
import {
  SAVE_E2E_PHASE_NAMES,
  newestAutosaveSlot,
  readSaveE2eOwnershipSnapshot,
  readSaveE2eExpectation,
  setNextPersistenceFault,
  writeSaveE2eExpectation,
} from "./save-fixtures";
import { anchors, investigationDomSelectors } from "./production-anchors";
import type { ExitStatusView } from "$lib/persistence/types";
import path from "node:path";
import { copyFileSync, writeFileSync } from "node:fs";

const EXIT_PHASES = [
  SAVE_E2E_PHASE_NAMES.exitCloseSeed,
  SAVE_E2E_PHASE_NAMES.exitCloseResume,
  SAVE_E2E_PHASE_NAMES.exitQuitResume,
  SAVE_E2E_PHASE_NAMES.exitFailureBypass,
  SAVE_E2E_PHASE_NAMES.exitFinalVerification,
] as const;

const KAGAMI_SUMMARY_RECORD_ID = "kagami_summary";

type ExitCheckpoint = {
  documentIdentity: string;
  sceneId: string;
  queueGen: number;
  cursor: number;
  currentDialogueFingerprint: string;
};

type ExitControl = {
  close?: ExitCheckpoint;
  quit?: ExitCheckpoint;
  acknowledgedExit?: {
    sceneId: string;
    recordKind: "evidence" | "statement";
    recordId: string;
  };
  authoritativeBeforeBypass?: ExitCheckpoint & { saveId: string };
  unsavedBypassed?: ExitCheckpoint;
  staleFailureToken?: string;
};

function checkpoint(
  documentIdentity: string,
  state: Awaited<ReturnType<typeof getPackagedGameState>>,
): ExitCheckpoint {
  if (state.mode.type !== "dialogue") {
    throw new Error("exit checkpoint must be active dialogue");
  }
  return {
    documentIdentity,
    sceneId: state.scene.id,
    queueGen: state.mode.queueToken.queueGen,
    cursor: state.mode.queueToken.cursor,
    currentDialogueFingerprint: dialogueFingerprint(state),
  };
}

async function mutateBeforeDebounce(): Promise<ExitCheckpoint> {
  const documentIdentity = await currentPackagedDocumentIdentity();
  const before = await getPackagedGameState();
  if (before.mode.type !== "dialogue") {
    throw new Error("exit mutation requires dialogue");
  }
  const previousCursor = before.mode.queueToken.cursor;
  await advanceDialogueOnce();
  const mutated = await waitForPackagedGameState(
    (state) =>
      state.mode.type === "dialogue" &&
      state.mode.queueToken.cursor > previousCursor,
    15000,
    "exit mutation did not commit before the native request",
  );
  return checkpoint(documentIdentity, mutated);
}

async function requestAndFinish(source: "close" | "quit"): Promise<void> {
  try {
    if (source === "close") await requestWindowClose();
    else await requestApplicationQuit();
  } catch (error) {
    // A successful close/quit can terminate the embedded WebDriver before its
    // request returns. The following fresh-process phase proves the mutation
    // persisted; preserve non-disconnect failures as real test failures.
    if (!isPackagedDisconnectError(error)) throw error;
  }
  await waitForPackagedDisconnect();
}

async function seedSuccessfulExit(source: "close" | "quit"): Promise<void> {
  const inherited = (() => {
    try {
      return readSaveE2eExpectation<ExitControl>("exit-state");
    } catch {
      return {};
    }
  })();
  await waitForShell();
  if (source === "close") await startFromMenu();
  else await continueFromTitle();
  const saved = await mutateBeforeDebounce();
  writeSaveE2eExpectation("exit-state", {
    ...inherited,
    [source]: saved,
  });
  await requestAndFinish(source);
}

async function seedQuitFromResumedGameplay(): Promise<void> {
  const inherited = readSaveE2eExpectation<ExitControl>("exit-state");
  const saved = await mutateBeforeDebounce();
  writeSaveE2eExpectation("exit-state", {
    ...inherited,
    quit: saved,
  });
  await requestAndFinish("quit");
}

async function resumeSuccessfulExit(source: "close" | "quit"): Promise<void> {
  const control = readSaveE2eExpectation<ExitControl>("exit-state");
  const expected = control[source];
  if (!expected) throw new Error(`${source} checkpoint expectation is missing`);
  await waitForShell();
  const documentIdentity = await currentPackagedDocumentIdentity();
  expect(documentIdentity).not.toBe(expected.documentIdentity);
  await continueFromTitle();
  const state = await getPackagedGameState();
  expect(state.scene.id).toBe(expected.sceneId);
  expect(state.mode.type).toBe("dialogue");
  if (state.mode.type !== "dialogue") {
    throw new Error(`${source} checkpoint did not resume in dialogue`);
  }
  expect(state.mode.queueToken.queueGen).toBe(expected.queueGen);
  expect(state.mode.queueToken.cursor).toBe(expected.cursor);
  expect(dialogueFingerprint(state)).toBe(expected.currentDialogueFingerprint);
}

async function proveExploreMenuSaveLoad(): Promise<void> {
  const beforeSave = await getPackagedGameState();
  expect(beforeSave.scene.id).toBe(anchors.firstGateSuccessor);
  expect(beforeSave.mode.type).toBe("explore");
  expect(
    beforeSave.inventory.evidence.filter(
      (record) => record.id === KAGAMI_SUMMARY_RECORD_ID,
    ),
  ).toHaveLength(1);
  console.log(
    `[ExploreSaveLoad] before save: ${beforeSave.scene.id}/${beforeSave.mode.type}, evidence=${beforeSave.inventory.evidence.map((record) => record.id).join(",")}`,
  );
  const outputDir = process.env.LYRA_E2E_OUTPUT_DIR ?? process.cwd();
  await browser.waitUntil(
    () =>
      browser.execute((dom: typeof investigationDomSelectors) => {
        const image = document.querySelector<HTMLImageElement>(
          dom.surface.visibleBackgroundImage,
        );
        return (
          !!image &&
          image.complete &&
          image.naturalWidth > 0 &&
          document.querySelector(dom.surface.activePendingCue) !== null
        );
      }, investigationDomSelectors),
    {
      timeout: 30000,
      timeoutMsg: "Explore artwork or pending cue did not settle",
    },
  );
  const captureGeometry = await browser.execute(
    (dom: typeof investigationDomSelectors, thumbnailRoot: string) => {
      const rect = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing ${selector}`);
        const bounds = element.getBoundingClientRect();
        return {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        };
      };
      const image = document.querySelector<HTMLImageElement>(
        dom.surface.visibleBackgroundImage,
      )!;
      return {
        viewport: { width: innerWidth, height: innerHeight },
        root: rect(thumbnailRoot),
        stage: rect(dom.surface.stage),
        plane: rect(dom.surface.plane),
        background: rect(dom.surface.visibleBackgroundImage),
        natural: { width: image.naturalWidth, height: image.naturalHeight },
        source: image.src,
        objectFit: getComputedStyle(image).objectFit,
        cue: rect(dom.surface.activePendingCue),
      };
    },
    investigationDomSelectors,
    anchors.captureProof.root,
  );
  expect(captureGeometry.viewport).toEqual({ width: 800, height: 600 });
  expect(captureGeometry.objectFit).toBe("contain");
  writeFileSync(
    path.join(outputDir, "explore-save-geometry.json"),
    JSON.stringify(captureGeometry, null, 2),
  );
  await browser.saveScreenshot(path.join(outputDir, "explore-save-live.png"));
  const menuTrigger = await $(anchors.gameMenuTriggerSelector);
  await menuTrigger.waitForClickable({ timeout: 30000 });
  await menuTrigger.click();
  await waitForDialog(anchors.gameMenu);
  await browser.saveScreenshot(
    path.join(
      process.env.LYRA_E2E_OUTPUT_DIR ?? process.cwd(),
      "explore-game-menu.png",
    ),
  );
  await saveManualSlot(1, "探索選單保存");
  const saved = readSaveE2eOwnershipSnapshot().slots.find(
    (slot) => slot.fixedSlotName === "manual-1",
  );
  expect(saved?.envelope?.thumbnail.type).toBe("available");
  if (!saved?.sidecarPath)
    throw new Error("Explore save thumbnail sidecar missing");
  copyFileSync(
    saved.sidecarPath,
    path.join(outputDir, "explore-save-thumbnail.png"),
  );
  await browser.waitUntil(
    () =>
      browser.execute((selector: string) => {
        const img = document.querySelector<HTMLImageElement>(selector);
        return !!img && img.complete && img.naturalWidth > 0;
      }, anchors.manualSlotThumbnailImageSelector(1)),
    {
      timeout: 30000,
      timeoutMsg: "Saved Explore thumbnail card did not decode",
    },
  );
  await browser.saveScreenshot(path.join(outputDir, "explore-save-card.png"));
  await closePersistenceBrowserToGameplay();

  await jumpToProductionScene("scene_0");
  const displaced = await getPackagedGameState();
  expect(displaced.scene.id).toBe("scene_0");
  expect(
    displaced.inventory.evidence.filter(
      (record) => record.id === KAGAMI_SUMMARY_RECORD_ID,
    ),
  ).toHaveLength(0);
  console.log(
    `[ExploreSaveLoad] displaced: ${displaced.scene.id}/${displaced.mode.type}, evidence=${displaced.inventory.evidence.map((record) => record.id).join(",")}`,
  );
  await openGameMenu();
  await clickButton(anchors.loadGame);
  await browser.waitUntil(
    async () => elementExists('[aria-label="存檔瀏覽器"]'),
    {
      timeout: 30000,
      timeoutMsg: "gameplay load browser did not open",
    },
  );
  await clickSaveCardButton("manual", 1, "載入");
  await waitForDialog("載入手動存檔 1");
  await clickDialogButton("載入手動存檔 1", "確認載入");
  await waitForPersistenceLayersClosed();
  const loaded = await waitForPackagedGameState(
    (state) =>
      state.scene.id === beforeSave.scene.id && state.mode.type === "explore",
    30000,
    "Explore menu save did not load the original scene and mode",
  );
  expect(loaded.scene).toEqual(beforeSave.scene);
  expect(loaded.inventory).toEqual(beforeSave.inventory);
  expect(loaded.mode).toEqual(beforeSave.mode);
  expect(
    loaded.inventory.evidence.filter(
      (record) => record.id === KAGAMI_SUMMARY_RECORD_ID,
    ),
  ).toHaveLength(1);
  console.log(
    `[ExploreSaveLoad] after load: ${loaded.scene.id}/${loaded.mode.type}, evidence=${loaded.inventory.evidence.map((record) => record.id).join(",")}`,
  );
}

async function exitAfterOrdinaryAcknowledgement(): Promise<void> {
  const inherited = readSaveE2eExpectation<ExitControl>("exit-state");
  await jumpToProductionScene(anchors.firstGateSuccessor);
  await drainCurrentDialogue("explore");
  await waitForPersistenceIdle();
  await proveExploreMenuSaveLoad();
  await jumpToProductionScene(anchors.investigationSceneId);
  const reacquisitionState = await drainCurrentDialogue("explore");
  expect(
    reacquisitionState.inventory.evidence.filter(
      (record) => record.id === KAGAMI_SUMMARY_RECORD_ID,
    ),
  ).toHaveLength(0);
  await waitForPersistenceIdle();
  const hotspot = `button[aria-label="${anchors.hotspotEvidence.label}"]`;
  await browser.waitUntil(async () => elementExists(hotspot), {
    timeout: 30000,
    timeoutMsg: "acknowledged-exit hotspot did not appear",
  });
  await jsClick(hotspot);
  await advanceDialogueUntil(async () => {
    try {
      return (await getPackagedGameState()).pendingAcquisition !== null;
    } catch {
      return false;
    }
  }, 80);
  const acquisition = await waitForAcquisitionOrdinal(0);
  const current = acquisition.pendingAcquisition;
  if (!current) {
    throw new Error("acknowledged-exit event is missing");
  }
  expect(current.recordKind).toBe("evidence");
  expect(current.recordId).toBe(KAGAMI_SUMMARY_RECORD_ID);
  writeSaveE2eExpectation("exit-state", {
    ...inherited,
    acknowledgedExit: {
      sceneId: acquisition.scene.id,
      recordKind: current.recordKind,
      recordId: current.recordId,
    },
  } satisfies ExitControl);

  // The acknowledgement is the last mutation before the ordinary quit.
  await acknowledgeAcquisitionDomFirst(current);
  await waitForPackagedGameState(
    (state) => state.pendingAcquisition === null,
    30000,
    "acknowledged event did not clear in memory before quit",
  );
  await requestAndFinish("quit");
}

async function proveFailureCancelAndBypass(): Promise<void> {
  const inherited = readSaveE2eExpectation<ExitControl>("exit-state");
  await waitForShell();
  await continueFromTitle();
  const acknowledgedExit = inherited.acknowledgedExit;
  if (!acknowledgedExit) {
    throw new Error("acknowledged-exit expectation is missing");
  }
  const acknowledged = await getPackagedGameState();
  expect(acknowledged.scene.id).toBe(acknowledgedExit.sceneId);
  expect(acknowledged.pendingAcquisition).toBeNull();
  const acknowledgedInventory =
    acknowledgedExit.recordKind === "evidence"
      ? acknowledged.inventory.evidence
      : acknowledged.inventory.statements;
  expect(
    acknowledgedInventory.filter(
      (record) => record.id === acknowledgedExit.recordId,
    ),
  ).toHaveLength(1);

  await jumpToProductionScene("scene_2");
  await waitForPersistenceIdle();
  const documentIdentity = await currentPackagedDocumentIdentity();
  const authoritativeState = await getPackagedGameState();
  const authoritativeCheckpoint = checkpoint(
    documentIdentity,
    authoritativeState,
  );
  // Healthy status alone does not mean the jump's debounced autosave is written.
  await browser.waitUntil(
    async () => {
      const snapshot = newestAutosaveSlot()?.envelope?.snapshot;
      if (!snapshot) return false;
      const records =
        acknowledgedExit.recordKind === "evidence"
          ? snapshot.inventory.evidence
          : snapshot.inventory.statements;
      return (
        snapshot.sceneId === authoritativeCheckpoint.sceneId &&
        snapshot.activeDialogue?.queueGen ===
          authoritativeCheckpoint.queueGen &&
        records.filter(
          (record) => record.recordId === acknowledgedExit.recordId,
        ).length === 1
      );
    },
    {
      timeout: 90000,
      interval: 100,
      timeoutMsg: "scene jump did not reach the authoritative autosave",
    },
  );
  const authoritativeSlot = newestAutosaveSlot();
  if (!authoritativeSlot?.envelope) {
    throw new Error("authoritative pre-bypass autosave is missing");
  }
  const authoritative = {
    ...authoritativeCheckpoint,
    saveId: authoritativeSlot.envelope.saveId,
  };
  await setNextPersistenceFault("exitFlush");
  const unsaved = await mutateBeforeDebounce();
  await requestWindowClose();
  await waitForDialog("無法結束遊戲", 30000);
  const failed = await invokePackagedCommand<ExitStatusView>("get_exit_status");
  expect(failed.type).toBe("failed");
  if (failed.type !== "failed") throw new Error("exit fault did not fire");
  const staleToken = failed.failureToken;
  await clickButton("取消");
  await waitForNoDialog("無法結束遊戲");
  expect(dialogueFingerprint(await getPackagedGameState())).toBe(
    unsaved.currentDialogueFingerprint,
  );

  const staleRejection = await settlePackagedCommand<void>(
    "exit_without_saving",
    { failureToken: staleToken },
  );
  expect(staleRejection.ok).toBe(false);
  if (staleRejection.ok) {
    throw new Error("stale-token exit_without_saving unexpectedly succeeded");
  }
  expect(staleRejection.error.code).toBe("stalePersistenceFailureToken");

  expect(newestAutosaveSlot()?.envelope?.saveId).toBe(authoritative.saveId);
  await setNextPersistenceFault("exitFlush");
  await requestWindowClose();
  await waitForDialog("無法結束遊戲", 30000);
  await clickButton("不儲存並結束遊戲");
  await waitForDialog("確認不儲存並結束遊戲");
  writeSaveE2eExpectation("exit-state", {
    ...inherited,
    authoritativeBeforeBypass: authoritative,
    unsavedBypassed: unsaved,
    staleFailureToken: staleToken,
  });
  try {
    await clickButton("不儲存並結束遊戲");
  } catch (error) {
    if (!isPackagedDisconnectError(error)) throw error;
  }
  await waitForPackagedDisconnect();
}

async function verifyBypassDidNotPersist(): Promise<void> {
  const control = readSaveE2eExpectation<ExitControl>("exit-state");
  const expected = control.authoritativeBeforeBypass;
  const bypassed = control.unsavedBypassed;
  if (!expected || !bypassed) {
    throw new Error("exit bypass verification expectations are missing");
  }
  await waitForShell();
  await continueFromTitle();
  const state = await getPackagedGameState();
  expect(state.scene.id).toBe(expected.sceneId);
  expect(state.mode.type).toBe("dialogue");
  if (state.mode.type !== "dialogue") {
    throw new Error("final exit verification did not resume dialogue");
  }
  expect(state.mode.queueToken.queueGen).toBe(expected.queueGen);
  expect(state.mode.queueToken.cursor).toBe(expected.cursor);
  expect(dialogueFingerprint(state)).toBe(expected.currentDialogueFingerprint);
  expect(dialogueFingerprint(state)).not.toBe(
    bypassed.currentDialogueFingerprint,
  );
}

describe("save exit lifecycle", () => {
  it("proves the closed exit phase", async () => {
    const phase = assertSaveE2ePhase(EXIT_PHASES);
    if (phase === SAVE_E2E_PHASE_NAMES.exitCloseSeed) {
      await resetE2eStorageWithStoryClearance();
      await seedSuccessfulExit("close");
    } else if (phase === SAVE_E2E_PHASE_NAMES.exitCloseResume) {
      await resumeSuccessfulExit("close");
      await seedQuitFromResumedGameplay();
    } else if (phase === SAVE_E2E_PHASE_NAMES.exitQuitResume) {
      await resumeSuccessfulExit("quit");
      await exitAfterOrdinaryAcknowledgement();
    } else if (phase === SAVE_E2E_PHASE_NAMES.exitFailureBypass) {
      await proveFailureCancelAndBypass();
    } else if (phase === SAVE_E2E_PHASE_NAMES.exitFinalVerification) {
      await verifyBypassDidNotPersist();
    } else {
      throw new Error(`unexpected exit phase ${String(phase)}`);
    }
  });
});
