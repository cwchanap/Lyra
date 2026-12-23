import path from "node:path";
import {
  advanceDialogueUntil,
  analysisBoard,
  captureAnalysisBoardBaseline,
  captureMockupViewport,
  clickButton,
  closePersistenceBrowserToGameplay,
  continueFromTitle,
  dragAnalysisCardSynthetic,
  ensureCaseFileViewport,
  ensureMinimumWindowViewport,
  getPackagedGameState,
  jumpToProductionScene,
  loadPackagedCheckpoint,
  MINIMUM_WINDOW,
  observedCssViewport,
  positionAnalysisDropTarget,
  resetE2eStorage,
  returnToTitle,
  saveManualSlot,
  waitForAnalysisBoard,
  waitForAnalysisBoardGeometry,
  waitForClassifyDraft,
  waitForPackagedGameState,
} from "./helpers";
import { anchors } from "./production-anchors";
import type { GameStateView } from "$lib/state/types";
import type { AnalysisBoardGeometry } from "$lib/e2e/analysis-placement";

const ANALYSIS_SCENE_ID = "analysis_scene_8_5";
const HEARING_SCENE_ID = "interrogation_scene_10";
const APPROVED_CLIP_ID = "approved_clip";
const MOCKUP_CAPTURE_OUTPUT_DIRECTORY =
  process.env.LYRA_E2E_OUTPUT_DIR || path.join(process.cwd(), "logs");
const MOCKUP_VIEWPORT = { width: 1280, height: 720 } as const;
const INTERROGATION_STAGE_CONTROLS =
  "[data-interrogation-stage-log], [data-interrogation-case-file-objective], [data-interrogation-evidence-locker]";
const BEAT85_CLASSIFY_CARD_GROUPS: Record<string, string> = {
  miyake_call: "miyake_small_lies",
  miyake_pov_replay: "earlier_third_party",
  external_credential_event: "earlier_third_party",
};

type Rect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

type AnalysisShellGeometry = {
  workbench: Rect;
  rail: Rect;
  workspace: Rect;
  workspaceContentCenter: number;
  frame: Rect;
  footer: Rect;
};

type AnalysisClassifyGeometry = AnalysisShellGeometry & {
  pool: Rect;
  groups: Rect;
};

type AnalysisOrderGeometry = AnalysisShellGeometry & {
  timeline: Rect;
  pending: Rect;
};

const geometry: {
  menu?: { stage: Rect; main: Rect; art: Rect; record: Rect };
  testimony?: {
    stage: Rect;
    main: Rect;
    art: Rect;
    frame: Rect;
    box: Rect;
    challenge: Rect;
    log: Rect;
    withdraw: Rect;
    advance: Rect;
  };
  present?: { stage: Rect; tray: Rect };
  analysisClassify?: AnalysisClassifyGeometry;
  analysisOrder?: AnalysisOrderGeometry;
} = {};

async function elementRect(selector: string): Promise<Rect | null> {
  return browser.execute((targetSelector: string) => {
    const element = document.querySelector<HTMLElement>(targetSelector);
    if (!element) return null;
    const { left, top, right, bottom, width, height } =
      element.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  }, selector);
}

async function snapshotMenuGeometry(): Promise<void> {
  const [stage, main, art, record] = await Promise.all([
    elementRect(".interrogation-stage.active"),
    elementRect('main[data-save-thumbnail-layout="main"]'),
    elementRect("[data-interrogation-subject-art]"),
    elementRect("[data-interrogation-question-record]"),
  ]);
  if (stage && main && art && record) {
    geometry.menu = { stage, main, art, record };
  }
}

async function snapshotTestimonyGeometry(): Promise<void> {
  const [stage, main, art, frame, box, challenge, log, withdraw, advance] =
    await Promise.all([
      elementRect(".interrogation-stage.active"),
      elementRect('main[data-save-thumbnail-layout="main"]'),
      elementRect("[data-interrogation-subject-art]"),
      elementRect(".wrapper.interrogation-stage-dialogue"),
      elementRect("[data-interrogation-dialogue-frame]"),
      elementRect("button.xexam-challenge"),
      elementRect("button.testimony-log"),
      elementRect("button.xexam-withdraw"),
      elementRect(`button${anchors.advanceButtonSelector}`),
    ]);
  if (
    stage &&
    main &&
    art &&
    frame &&
    box &&
    challenge &&
    log &&
    withdraw &&
    advance
  ) {
    geometry.testimony = {
      stage,
      main,
      art,
      frame,
      box,
      challenge,
      log,
      withdraw,
      advance,
    };
  }
}

async function refreshTestimonyArtGeometry(): Promise<void> {
  const art = await elementRect("[data-interrogation-subject-art]");
  if (art && geometry.testimony) geometry.testimony.art = art;
}

async function snapshotPresentGeometry(): Promise<void> {
  const [stage, tray] = await Promise.all([
    elementRect(".interrogation-stage.active"),
    elementRect(anchors.evidenceTray.root),
  ]);
  if (stage && tray) geometry.present = { stage, tray };
}

async function elementContentCenter(selector: string): Promise<number | null> {
  return browser.execute((targetSelector: string) => {
    const element = document.querySelector<HTMLElement>(targetSelector);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return rect.left + element.clientLeft + element.clientWidth / 2;
  }, selector);
}

async function snapshotAnalysisClassifyGeometry(): Promise<void> {
  const [
    workbench,
    rail,
    workspace,
    workspaceContentCenter,
    frame,
    pool,
    groups,
    footer,
  ] = await Promise.all([
    elementRect(".analysis-workbench"),
    elementRect("[data-analysis-rail]"),
    elementRect("[data-analysis-workspace]"),
    elementContentCenter("[data-analysis-workspace]"),
    elementRect("[data-analysis-content-frame]"),
    elementRect(".classify-board .card-pool"),
    elementRect(".classify-board .groups"),
    elementRect(".workbench-footer"),
  ]);
  if (
    workbench &&
    rail &&
    workspace &&
    workspaceContentCenter !== null &&
    frame &&
    pool &&
    groups &&
    footer
  ) {
    geometry.analysisClassify = {
      workbench,
      rail,
      workspace,
      workspaceContentCenter,
      frame,
      pool,
      groups,
      footer,
    };
  }
}

async function snapshotAnalysisOrderGeometry(): Promise<void> {
  const [
    workbench,
    rail,
    workspace,
    workspaceContentCenter,
    frame,
    timeline,
    pending,
    footer,
  ] = await Promise.all([
    elementRect(".analysis-workbench"),
    elementRect("[data-analysis-rail]"),
    elementRect("[data-analysis-workspace]"),
    elementContentCenter("[data-analysis-workspace]"),
    elementRect("[data-analysis-content-frame]"),
    elementRect(".order-board .timeline-panel"),
    elementRect(".order-board .card-pool"),
    elementRect(".workbench-footer"),
  ]);
  if (
    workbench &&
    rail &&
    workspace &&
    workspaceContentCenter !== null &&
    frame &&
    timeline &&
    pending &&
    footer
  ) {
    geometry.analysisOrder = {
      workbench,
      rail,
      workspace,
      workspaceContentCenter,
      frame,
      timeline,
      pending,
      footer,
    };
  }
}

function expectCompactBaselineGeometry(
  geometry: AnalysisBoardGeometry,
  label: string,
): void {
  expect(geometry.viewport.width).toBe(MINIMUM_WINDOW.width);
  expect(geometry.viewport.height).toBe(MINIMUM_WINDOW.height);
  if (geometry.workspace === null) {
    throw new Error(`${label}: workspace is missing`);
  }
  expect(geometry.workspace.scrollHeight).toBeLessThanOrEqual(
    geometry.workspace.clientHeight + 1,
  );
  expect(geometry.workspace.scrollWidth).toBeLessThanOrEqual(
    geometry.workspace.clientWidth + 1,
  );

  expect(geometry.cards.length).toBeGreaterThan(0);
  for (const card of geometry.cards) {
    expect(card.boxSizing).toBe("border-box");
    expect(card.leftOverflow).toBeLessThanOrEqual(1);
    expect(card.rightOverflow).toBeLessThanOrEqual(1);
  }

  if (geometry.board.kind === "classify") {
    const docks = geometry.targets.filter((target) => target.dock);
    expect(docks.length).toBeGreaterThan(0);
    for (const dock of docks) {
      expect(dock.contained).toBe(true);
      expect(dock.rect.width).toBeGreaterThan(0);
      expect(dock.rect.height).toBeGreaterThan(0);
    }
    return;
  }

  if (geometry.board.kind === "order") {
    const endGutter = geometry.targets.find(
      (target) => target.id === "order:end",
    );
    if (endGutter === undefined) {
      throw new Error(`${label}: pinned order:end gutter is missing`);
    }
    expect(endGutter.contained).toBe(true);
    expect(endGutter.rect.width).toBeGreaterThan(0);
    expect(endGutter.rect.height).toBeGreaterThan(0);
    return;
  }

  throw new Error(
    `${label}: expected a placement board, measured ${geometry.board.kind}`,
  );
}

/**
 * HPA-706 reproduction probe: settle the packaged 800x600 minimum, capture
 * this board's measured geometry + screenshot, then restore the wide viewport.
 * Runs outside the existing wide-geometry snapshots; interactions stay wide.
 */
async function captureCompactAnalysisBaseline(name: string): Promise<void> {
  let restoreError: unknown;
  // Restore unconditionally: even a partially completed resize must not strand
  // the rest of the suite at the compact viewport.
  try {
    await ensureMinimumWindowViewport();
    const viewport = await observedCssViewport();
    expect(viewport.width).toBe(800);
    expect(viewport.height).toBe(600);
    const measured = await captureAnalysisBoardBaseline(
      name,
      MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
      MINIMUM_WINDOW,
    );
    expectCompactBaselineGeometry(measured, name);
  } finally {
    try {
      await ensureCaseFileViewport();
    } catch (error) {
      restoreError = error;
      console.error(
        "[AnalysisBeat85] case-file viewport restore after the compact probe failed:",
        error,
      );
    }
  }
  if (restoreError !== undefined) throw restoreError;
}

function expectReadOnlyOrderCardsContained(
  geometry: AnalysisBoardGeometry,
  label: string,
): void {
  expect(geometry.board.kind).toBe("order");
  expect(geometry.board.id).toBe("local_event_sequence");
  expect(geometry.cards.length).toBeGreaterThan(0);
  for (const card of geometry.cards) {
    expect(card.tag).toBe("article");
    expect(card.boxSizing).toBe("border-box");
    expect(card.leftOverflow).toBeLessThanOrEqual(1);
    expect(card.rightOverflow).toBeLessThanOrEqual(1);
  }
  console.log(
    `[AnalysisBeat85] ${label}: measured ${geometry.cards.length} read-only Order cards at ${geometry.viewport.width}x${geometry.viewport.height}`,
  );
}

async function assertInterrogationBrokenProgress(): Promise<void> {
  const meter = await $("[data-interrogation-broken-progress]");
  expect(await meter.getAttribute("role")).toBe("progressbar");
  const [minimum, current, maximum] = await Promise.all([
    meter.getAttribute("aria-valuemin"),
    meter.getAttribute("aria-valuenow"),
    meter.getAttribute("aria-valuemax"),
  ]);
  expect(minimum).not.toBeNull();
  expect(minimum?.trim()).not.toBe("");
  expect(current).not.toBeNull();
  expect(current?.trim()).not.toBe("");
  expect(maximum).not.toBeNull();
  expect(maximum?.trim()).not.toBe("");
  if (
    minimum === null ||
    minimum.trim() === "" ||
    current === null ||
    current.trim() === "" ||
    maximum === null ||
    maximum.trim() === ""
  ) {
    throw new Error("Interrogation progress ARIA values are missing.");
  }
  const minValue = Number(minimum);
  const currentValue = Number(current);
  const maxValue = Number(maximum);
  expect(Number.isFinite(minValue)).toBe(true);
  expect(Number.isFinite(currentValue)).toBe(true);
  expect(Number.isFinite(maxValue)).toBe(true);
  expect(minValue).toBe(0);
  expect(maxValue).toBeGreaterThan(0);
  expect(currentValue).toBeGreaterThanOrEqual(minValue);
  expect(currentValue).toBeLessThanOrEqual(maxValue);
  expect(currentValue / maxValue).toBeGreaterThanOrEqual(0);
  expect(currentValue / maxValue).toBeLessThanOrEqual(1);
}

async function assertInterrogationMenuSemantics(): Promise<void> {
  const controls = await $$(INTERROGATION_STAGE_CONTROLS);
  expect(controls).toHaveLength(3);
  const labels = (await controls.map((control) => control.getText())).map(
    (label) => label.trim(),
  );
  expect(new Set(labels).size).toBe(3);
  expect(labels).toContain("LOG");
  expect(labels).toContain("案件檔案");
  expect(labels.some((label) => /^證物櫃 \d{2}$/.test(label))).toBe(true);
  await assertInterrogationBrokenProgress();
}

async function assertInterrogationTestimonySemantics(): Promise<void> {
  expect(await $$(INTERROGATION_STAGE_CONTROLS)).toHaveLength(0);
  const dialogueLogs = await $$('button[aria-label="開啟對話紀錄"]');
  expect(dialogueLogs).toHaveLength(1);
  const dialogueLog = dialogueLogs[0];
  if (!dialogueLog) throw new Error("DialogueBox LOG button is missing");
  expect(await dialogueLog.isDisplayed()).toBe(true);
  await assertInterrogationBrokenProgress();
}

async function assertInterrogationPresentSemantics(): Promise<void> {
  expect(await $$(INTERROGATION_STAGE_CONTROLS)).toHaveLength(0);
  const gridColumns = await browser.execute((gridSelector: string) => {
    const grid = document.querySelector<HTMLElement>(gridSelector);
    if (!grid) return 0;
    return getComputedStyle(grid)
      .gridTemplateColumns.split(/ (?![^()]*\))/)
      .filter(Boolean).length;
  }, anchors.evidenceTray.grid);
  expect(gridColumns).toBe(5);

  const escapeButtons = await $$(anchors.evidenceTray.escape);
  expect(escapeButtons).toHaveLength(1);
  const escapeButton = escapeButtons[0];
  if (!escapeButton) throw new Error("Present ESC button is missing");
  expect(await escapeButton.isDisplayed()).toBe(true);

  const detailPanels = await $$(anchors.evidenceTray.detail);
  expect(detailPanels).toHaveLength(1);
  expect(
    await browser.execute((sel: typeof anchors.evidenceTray) => {
      const grid = document.querySelector(sel.grid);
      const detail = document.querySelector(sel.detail);
      return grid !== null && detail !== null && !grid.contains(detail);
    }, anchors.evidenceTray),
  ).toBe(true);

  const warningLayer = await browser.execute((scrimSelector: string) => {
    const modal = document.querySelector<HTMLElement>(scrimSelector);
    const warning = document.querySelector<HTMLElement>(".thumbnail-warning");
    if (!modal) {
      return {
        modalPresent: false,
        warningPresent: warning !== null,
        pointerEvents: "none",
        warningAboveModal: false,
        receivesPointerInput: false,
      };
    }
    if (!warning) {
      return {
        modalPresent: true,
        warningPresent: false,
        pointerEvents: "none",
        warningAboveModal: false,
        receivesPointerInput: false,
      };
    }

    const modalStyle = getComputedStyle(modal);
    const warningStyle = getComputedStyle(warning);
    const warningBounds = warning.getBoundingClientRect();
    const topmost = document.elementFromPoint(
      warningBounds.left + warningBounds.width / 2,
      warningBounds.top + warningBounds.height / 2,
    );

    return {
      modalPresent: true,
      warningPresent: true,
      pointerEvents: warningStyle.pointerEvents,
      warningAboveModal:
        Number.parseInt(warningStyle.zIndex, 10) >=
        Number.parseInt(modalStyle.zIndex, 10),
      receivesPointerInput: topmost === warning || warning.contains(topmost),
    };
  }, anchors.evidenceTray.scrim);
  expect(warningLayer).toMatchObject({
    modalPresent: true,
    pointerEvents: "none",
    warningAboveModal: false,
    receivesPointerInput: false,
  });
}

async function clickPresentRecordWithPointer(
  recordName: string,
): Promise<void> {
  const enabledTileSelector = `${anchors.evidenceTray.grid} ${anchors.evidenceTray.tile}:not(:disabled)`;
  const tiles = await $$(enabledTileSelector);
  const tileTexts = await tiles.map((candidate) => candidate.getText());
  const tile = tiles[tileTexts.findIndex((text) => text.includes(recordName))];
  if (!tile) {
    throw new Error(`Present record ${recordName} was not available`);
  }

  const hitTest = await browser.execute(
    (name: string, tileSelector: string) => {
      const target = Array.from(
        document.querySelectorAll<HTMLButtonElement>(tileSelector),
      ).find((candidate) => (candidate.textContent ?? "").includes(name));
      if (!target) return null;
      // A Scene Select jump carries earlier evidence forward, so the grid can
      // overflow. Scroll the grid itself: WDIO's scrollIntoView only moves the
      // page viewport, which leaves a tile clipped below the grid.
      target.scrollIntoView({ block: "center", inline: "nearest" });
      const rect = target.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return {
        sameTile: hit?.closest("button") === target,
        interceptedBy:
          hit?.closest("button")?.className ?? hit?.className ?? null,
      };
    },
    recordName,
    enabledTileSelector,
  );
  if (!hitTest?.sameTile) {
    throw new Error(
      `Present record ${recordName} is blocked from pointer input: ${JSON.stringify(hitTest)}`,
    );
  }

  const trayAnchors = anchors.evidenceTray;
  const tabStopSelector = `:is(input, button, ${trayAnchors.lineRecord}, ${trayAnchors.detail}):not(:disabled)`;
  const tabStopCount = await browser.execute(
    (traySelector: string, focusableSelector: string) => {
      const tray = document.querySelector(traySelector);
      if (!tray) return 0;
      return tray.querySelectorAll(focusableSelector).length;
    },
    trayAnchors.root,
    tabStopSelector,
  );
  for (let attempt = 0; attempt <= tabStopCount; attempt += 1) {
    const focused = await browser.execute(
      (name: string, tileSelector: string) => {
        const target = Array.from(
          document.querySelectorAll<HTMLButtonElement>(tileSelector),
        ).find((candidate) => (candidate.textContent ?? "").includes(name));
        return document.activeElement === target;
      },
      recordName,
      enabledTileSelector,
    );
    if (focused) break;
    await browser.keys("Tab");
  }
  expect(
    await browser.execute(
      (name: string, tileSelector: string) => {
        const target = Array.from(
          document.querySelectorAll<HTMLButtonElement>(tileSelector),
        ).find((candidate) => (candidate.textContent ?? "").includes(name));
        return document.activeElement === target;
      },
      recordName,
      enabledTileSelector,
    ),
  ).toBe(true);
  await browser.waitUntil(
    async () =>
      browser.execute(
        (name: string, detailSelector: string) =>
          (document.querySelector(detailSelector)?.textContent ?? "").includes(
            name,
          ),
        recordName,
        anchors.evidenceTray.detail,
      ),
    {
      timeout: 5000,
      interval: 100,
      timeoutMsg: `Present record ${recordName} did not show its detail after Tab selection`,
    },
  );

  await tile.click();
}

async function assertAnalysisClassifySemantics(): Promise<void> {
  const ordinalChips = await $$("[data-analysis-board-position]");
  expect(ordinalChips).toHaveLength(1);
  const ordinalChip = ordinalChips[0];
  if (!ordinalChip) throw new Error("Analysis board ordinal chip is missing");
  expect(await ordinalChip.getText()).toMatch(/^Board \d+ \/ \d+$/);

  const heading = await $('[data-analysis-focus-key^="board:"]');
  expect(
    await browser.execute(() => {
      const candidate = document.querySelector<HTMLElement>(
        '[data-analysis-focus-key^="board:"]',
      );
      return candidate === null ? null : getComputedStyle(candidate).fontSize;
    }),
  ).toBe("22px");
  expect(await heading.getTagName()).toBe("h2");

  expect(
    await browser.execute(() => {
      const hint = document.querySelector('[data-analysis-focus-key="hint"]');
      return hint?.closest(".workbench-footer") !== null;
    }),
  ).toBe(true);
  expect(
    await $$(
      "[data-analysis-rail] .board-entry-kind, [data-analysis-rail] .board-entry-progress, [data-analysis-rail] .progress-row",
    ),
  ).toHaveLength(0);
  expect(
    (await $$("[data-analysis-rail] [data-analysis-board-id]")).length,
  ).toBeGreaterThan(0);
}

function edgeCenter(rect: Rect): number {
  return (rect.left + rect.right) / 2;
}

function verticalCenter(rect: Rect): number {
  return (rect.top + rect.bottom) / 2;
}

function expectEdgesAligned(left: Rect, right: Rect): void {
  for (const edge of ["left", "top", "right", "bottom"] as const) {
    expect(Math.abs(left[edge] - right[edge])).toBeLessThanOrEqual(2);
  }
}

function expectInside(inner: Rect, outer: Rect): void {
  expect(inner.left).toBeGreaterThanOrEqual(outer.left - 1);
  expect(inner.top).toBeGreaterThanOrEqual(outer.top - 1);
  expect(inner.right).toBeLessThanOrEqual(outer.right + 1);
  expect(inner.bottom).toBeLessThanOrEqual(outer.bottom + 1);
}

async function clickAnalysisCard(
  label: string,
  boardClass: string,
): Promise<void> {
  await browser.waitUntil(
    async () =>
      browser.execute(
        (expectedLabel: string, expectedClass: string) => {
          const board = document.querySelector(expectedClass);
          return Array.from(
            board?.querySelectorAll<HTMLButtonElement>(
              "button.analysis-card:not(:disabled)",
            ) ?? [],
          ).some(
            (button) =>
              (button.querySelector("strong")?.textContent ?? "").trim() ===
              expectedLabel,
          );
        },
        label,
        boardClass,
      ),
    {
      timeout: 30000,
      interval: 100,
      timeoutMsg: `analysis card ${label} did not become clickable`,
    },
  );
  const clicked = await browser.execute(
    (expectedLabel: string, expectedClass: string) => {
      const board = document.querySelector(expectedClass);
      const button = Array.from(
        board?.querySelectorAll<HTMLButtonElement>(
          "button.analysis-card:not(:disabled)",
        ) ?? [],
      ).find(
        (candidate) =>
          (candidate.querySelector("strong")?.textContent ?? "").trim() ===
          expectedLabel,
      );
      button?.click();
      return button !== undefined;
    },
    label,
    boardClass,
  );
  if (!clicked) throw new Error(`analysis card ${label} was not clickable`);
}

async function waitForOrderDraft(
  expectedCardIds: string[],
): Promise<GameStateView> {
  try {
    return await waitForPackagedGameState((state) => {
      const board = analysisBoard(state, "local_event_sequence");
      return (
        board.kind === "order" &&
        board.draft.kind === "order" &&
        JSON.stringify(board.draft.cardIds) === JSON.stringify(expectedCardIds)
      );
    });
  } catch (error) {
    throw new Error(
      `order draft never matched [${expectedCardIds.join(", ")}]`,
      { cause: error },
    );
  }
}

async function submitCurrentAnalysisBoard(
  boardId: string,
): Promise<GameStateView> {
  try {
    await clickButton("比對推論");
  } catch (error) {
    throw new Error(`analysis board ${boardId} submit click failed`, {
      cause: error,
    });
  }
  // Wait for a genuinely post-submit state. Accepting the pre-submit analysis
  // mode (board still open, not completed) would resolve immediately while
  // the submit IPC is still in flight. Resolve only once the submitted board
  // is marked completed or the engine has moved on to dialogue.
  return waitForPackagedGameState(
    (state) => {
      if (state.mode.type === "dialogue") return true;
      if (
        state.mode.type === "analysis" &&
        state.scene.kind === "analysis" &&
        state.scene.id === ANALYSIS_SCENE_ID &&
        state.mode.boardId === boardId
      ) {
        return analysisBoard(state, boardId).completed;
      }
      return false;
    },
    30000,
    `analysis board ${boardId} submission did not settle`,
  );
}

function expectDialogueLine(
  state: GameStateView,
  speaker: string,
  text: string,
): void {
  if (state.mode.type !== "dialogue") {
    throw new Error(`expected dialogue line from ${speaker}`);
  }
  expect(state.mode.current.kind).toBe("line");
  if (state.mode.current.kind !== "line") return;
  expect(state.mode.current.speaker).toBe(speaker);
  expect(state.mode.current.text).toBe(text);
}

async function drainToAnalysisBoard(boardId: string): Promise<GameStateView> {
  await advanceDialogueUntil(async () => {
    try {
      const state = await getPackagedGameState();
      return state.mode.type === "analysis" && state.mode.boardId === boardId;
    } catch {
      return false;
    }
  }, 120);
  return waitForAnalysisBoard(ANALYSIS_SCENE_ID, boardId);
}

async function runChallengeIteration(
  phaseId: string,
  index: number,
  challenge: { questionId: string; evidenceId: string },
  isLast: boolean,
): Promise<void> {
  const before = await waitForPackagedGameState(
    (state) =>
      state.scene.kind === "interrogation" &&
      state.scene.currentPhaseId === phaseId &&
      state.mode.type === "interrogation",
    30000,
    `${phaseId} did not become the active interrogation phase`,
  );
  if (before.scene.kind !== "interrogation") {
    throw new Error(`${phaseId} state was not interrogation`);
  }
  const phase = before.scene.visiblePhases.find(
    (candidate) => candidate.id === phaseId,
  );
  if (!phase) throw new Error(`phase ${phaseId} is not visible`);
  const question = phase.questions.find(
    (candidate) => candidate.id === challenge.questionId,
  );
  if (!question) {
    throw new Error(
      `${phaseId} question ${challenge.questionId} is not visible`,
    );
  }

  await clickButton(question.label);
  await waitForPackagedGameState(
    (state) =>
      state.mode.type === "dialogue" && state.mode.crossExamLineId !== null,
    30000,
    `${phaseId} ${challenge.questionId} testimony did not start`,
  );
  await advanceDialogueUntil(
    async () =>
      browser.execute(
        () =>
          document.querySelector("button.xexam-challenge:not(:disabled)") !==
          null,
      ),
    80,
  );
  if (phaseId === "p1" && index === 0) {
    await snapshotTestimonyGeometry();
    await assertInterrogationTestimonySemantics();
    await captureMockupViewport({
      name: "interrogation-testimony-rebut",
      requested: MOCKUP_VIEWPORT,
      outputDirectory: MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
    });
  } else if (phaseId === "p1" && index === 1) {
    await assertInterrogationTestimonySemantics();
    await captureMockupViewport({
      name: "interrogation-testimony-tall",
      requested: { width: 1280, height: 800 },
      outputDirectory: MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
    });
  }
  await clickButton("反駁");
  await advanceDialogueUntil(async () => {
    try {
      const state = await getPackagedGameState();
      return (
        state.mode.type === "interrogation" &&
        state.scene.kind === "interrogation" &&
        state.scene.visiblePhases.some(
          (candidate) =>
            candidate.id === phaseId && candidate.crossExam?.presenting,
        )
      );
    } catch {
      return false;
    }
  }, 80);
  const presenting = await waitForPackagedGameState(
    (state) =>
      state.mode.type === "interrogation" &&
      state.scene.kind === "interrogation" &&
      state.scene.visiblePhases.some(
        (candidate) =>
          candidate.id === phaseId && candidate.crossExam?.presenting,
      ),
    30000,
    `${phaseId} ${challenge.questionId} did not open the evidence tray`,
  );
  if (phaseId === "p1" && index === 0) {
    await snapshotPresentGeometry();
    await assertInterrogationPresentSemantics();
    await captureMockupViewport({
      name: "interrogation-present",
      requested: MOCKUP_VIEWPORT,
      outputDirectory: MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
    });
  }
  const evidence = presenting.inventory.evidence.find(
    (candidate) => candidate.id === challenge.evidenceId,
  );
  if (!evidence) {
    throw new Error(
      `${phaseId} evidence ${challenge.evidenceId} was not seeded`,
    );
  }
  await clickPresentRecordWithPointer(evidence.name);
  if (phaseId === "p1" && index === 0) {
    // The correct response changes the current speaker/expression. This is a
    // nullable observation only; the functional journey must continue even if
    // the art hook is temporarily absent during the crossfade.
    await browser.pause(100);
    await refreshTestimonyArtGeometry();
  }

  if (!isLast) {
    await advanceDialogueUntil(async () => {
      try {
        const state = await getPackagedGameState();
        return (
          state.mode.type === "interrogation" &&
          state.scene.kind === "interrogation" &&
          state.scene.currentPhaseId === phaseId &&
          state.scene.visiblePhases.some(
            (candidate) =>
              candidate.id === phaseId && candidate.crossExam === null,
          )
        );
      } catch {
        return false;
      }
    }, 160);
  }
}

async function challengePhase(
  phaseId: string,
  challenges: Array<{ questionId: string; evidenceId: string }>,
  nextPhaseId: string,
): Promise<GameStateView> {
  for (const [index, challenge] of challenges.entries()) {
    try {
      await runChallengeIteration(
        phaseId,
        index,
        challenge,
        index === challenges.length - 1,
      );
    } catch (error) {
      throw new Error(
        `challengePhase ${phaseId} failed at question ${challenge.questionId} (evidence ${challenge.evidenceId}, index ${index})`,
        { cause: error },
      );
    }
  }

  await advanceDialogueUntil(async () => {
    try {
      const state = await getPackagedGameState();
      return (
        state.mode.type === "interrogation" &&
        state.scene.kind === "interrogation" &&
        state.scene.visiblePhases.some(
          (candidate) => candidate.id === phaseId && candidate.canComplete,
        )
      );
    } catch {
      return false;
    }
  }, 160);
  await clickButton("完成訊問");

  await advanceDialogueUntil(async () => {
    try {
      const state = await getPackagedGameState();
      return (
        state.scene.kind === "interrogation" &&
        state.scene.currentPhaseId === nextPhaseId &&
        state.mode.type === "interrogation"
      );
    } catch {
      return false;
    }
  }, 160);
  return waitForPackagedGameState(
    (state) =>
      state.scene.kind === "interrogation" &&
      state.scene.currentPhaseId === nextPhaseId &&
      state.mode.type === "interrogation",
    30000,
    `${phaseId} did not advance to ${nextPhaseId}`,
  );
}

describe("packaged Analysis Beat 8.5 journey", () => {
  before(async () => {
    // This helper guarantees a CSS viewport of at least 1280×720, not exact
    // innerWidth/innerHeight values; geometry assertions stay relative.
    await ensureCaseFileViewport();
  });

  it("persists partial Analysis drafts, proves pointer ordering, and reaches p4", async function () {
    this.timeout(1_800_000);
    await resetE2eStorage();
    await loadPackagedCheckpoint("chapter-1-analysis-beat-85-ready");

    let state = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "evidence_packages",
    );
    await snapshotAnalysisClassifyGeometry();
    await assertAnalysisClassifySemantics();
    await captureMockupViewport({
      name: "analysis-classify",
      requested: MOCKUP_VIEWPORT,
      outputDirectory: MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
    });
    // HPA-706 baseline: the same editable classify board at the real 800x600
    // minimum captures `<button>` cards (border-box) next to the Order board's
    // `<article>` cards below.
    await captureCompactAnalysisBaseline("analysis-beat85-board1-empty");
    expect(
      state.inventory.evidence.some(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toBe(false);
    const classify = analysisBoard(state, "evidence_packages");
    if (classify.kind !== "classify")
      throw new Error("evidence_packages is not classify");
    const groups = new Map(
      classify.groups.map((group) => [group.id, group.label]),
    );
    const cardGroupIds: Record<string, string> = {
      ...BEAT85_CLASSIFY_CARD_GROUPS,
    };
    const expectedClassify: Record<string, string> = {};
    const placeClassifyCard = async (cardId: string, groupId: string) => {
      if (!groups.has(groupId))
        throw new Error(`missing classify group ${groupId}`);
      await dragAnalysisCardSynthetic(cardId, `classify:group:${groupId}`);
      expectedClassify[cardId] = groupId;
      await waitForClassifyDraft(expectedClassify);
    };

    const classifyCard = (cardId: string) => {
      const card = classify.cards.find((candidate) => candidate.id === cardId);
      if (!card) throw new Error(`missing classify card ${cardId}`);
      return card;
    };

    // Exercise assign, group-to-group, drag-back to unassigned, and reassign
    // before saving only this partial authoritative draft.
    classifyCard("miyake_call");
    await placeClassifyCard("miyake_call", "miyake_small_lies");
    classifyCard("miyake_pov_replay");
    await placeClassifyCard("miyake_pov_replay", "earlier_third_party");
    await dragAnalysisCardSynthetic(
      "miyake_pov_replay",
      "classify:group:miyake_small_lies",
    );
    expectedClassify.miyake_pov_replay = "miyake_small_lies";
    await waitForClassifyDraft(expectedClassify);
    await dragAnalysisCardSynthetic("miyake_pov_replay", "classify:unassigned");
    delete expectedClassify.miyake_pov_replay;
    await waitForClassifyDraft(expectedClassify);
    await placeClassifyCard("miyake_pov_replay", "earlier_third_party");

    await saveManualSlot(1, "Beat 8.5 分類部分草稿");
    await closePersistenceBrowserToGameplay();
    await returnToTitle();
    await continueFromTitle();
    state = await waitForAnalysisBoard(ANALYSIS_SCENE_ID, "evidence_packages");
    const restoredClassify = analysisBoard(state, "evidence_packages");
    if (
      restoredClassify.kind !== "classify" ||
      restoredClassify.draft.kind !== "classify"
    ) {
      throw new Error("Continue did not restore the Classify draft");
    }
    expect(restoredClassify.draft.groupByCard).toEqual(expectedClassify);

    const restoredClassifyCards = restoredClassify.cards;
    for (const card of restoredClassifyCards) {
      const groupId = cardGroupIds[card.id];
      if (!groupId) throw new Error(`missing classify mapping for ${card.id}`);
      if (expectedClassify[card.id] === groupId) continue;
      await placeClassifyCard(card.id, groupId);
    }
    expect(expectedClassify).toEqual(cardGroupIds);
    await waitForClassifyDraft(cardGroupIds);
    const classifyResult =
      await submitCurrentAnalysisBoard("evidence_packages");
    expectDialogueLine(
      classifyResult,
      "相馬律",
      "我急著找兇手時，也差點把三宅的小謊塞進同一欄。",
    );
    const completedClassify = analysisBoard(
      classifyResult,
      "evidence_packages",
    );
    expect(completedClassify.completed).toBe(true);
    if (completedClassify.draft.kind !== "classify") {
      throw new Error("completed Classify draft is not classify");
    }
    expect(completedClassify.draft.groupByCard).toEqual(cardGroupIds);
    await drainToAnalysisBoard("local_event_sequence");

    state = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "local_event_sequence",
    );
    await snapshotAnalysisOrderGeometry();
    // Chapter 1 board 2 is the reported clipping candidate: measure its empty
    // draft at 800x600, outside the wide snapshots above, then restore wide.
    await captureCompactAnalysisBaseline("analysis-beat85-board2-empty");
    const order = analysisBoard(state, "local_event_sequence");
    if (order.kind !== "order")
      throw new Error("local_event_sequence is not order");
    expect(order.fixedAnchors).toEqual([{ cardId: "event_1841", position: 1 }]);
    if (order.draft.kind !== "order")
      throw new Error("local_event_sequence draft is not order");
    expect(order.draft.cardIds).toEqual([]);

    // The fixed event_1841 prefix is materialized by the board and normalized
    // into the persisted draft exactly once when the first movable card is
    // placed, so the raw draft proves the pointer insertion and prefix rules.
    let expectedOrder: string[];
    await dragAnalysisCardSynthetic("event_1843", "order:end");
    expectedOrder = ["event_1841", "event_1843"];
    await waitForOrderDraft(expectedOrder);
    await captureCompactAnalysisBaseline("analysis-beat85-board2-partial");
    await positionAnalysisDropTarget("order:before:event_1843", "event_1842");
    await dragAnalysisCardSynthetic("event_1842", "order:before:event_1843");
    expectedOrder = ["event_1841", "event_1842", "event_1843"];
    await waitForOrderDraft(expectedOrder);

    await saveManualSlot(2, "Beat 8.5 順序部分草稿");
    await closePersistenceBrowserToGameplay();
    await returnToTitle();
    await continueFromTitle();
    state = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "local_event_sequence",
    );
    const restoredOrder = analysisBoard(state, "local_event_sequence");
    if (
      restoredOrder.kind !== "order" ||
      restoredOrder.draft.kind !== "order"
    ) {
      throw new Error("Continue did not restore the Order draft");
    }
    expect(restoredOrder.fixedAnchors).toEqual([
      { cardId: "event_1841", position: 1 },
    ]);
    expect(restoredOrder.draft.cardIds).toEqual(expectedOrder);

    await dragAnalysisCardSynthetic("event_1844", "order:end");
    expectedOrder = ["event_1841", "event_1842", "event_1843", "event_1844"];
    await waitForOrderDraft(expectedOrder);
    await captureCompactAnalysisBaseline("analysis-beat85-board2-populated");
    await positionAnalysisDropTarget("order:before:event_1843", "event_1844");
    await dragAnalysisCardSynthetic("event_1844", "order:before:event_1843");
    expectedOrder = ["event_1841", "event_1842", "event_1844", "event_1843"];
    await waitForOrderDraft(expectedOrder);
    await dragAnalysisCardSynthetic("event_1844", "order:pending");
    expectedOrder = ["event_1841", "event_1842", "event_1843"];
    await waitForOrderDraft(expectedOrder);
    await dragAnalysisCardSynthetic("event_1844", "order:end");
    expectedOrder = ["event_1841", "event_1842", "event_1843", "event_1844"];
    state = await waitForOrderDraft(expectedOrder);
    const finalOrder = analysisBoard(state, "local_event_sequence");
    if (finalOrder.kind !== "order" || finalOrder.draft.kind !== "order") {
      throw new Error("final Order draft is not order");
    }
    expect(finalOrder.fixedAnchors).toEqual([
      { cardId: "event_1841", position: 1 },
    ]);
    expect(finalOrder.draft.cardIds).toEqual(expectedOrder);

    const orderResult = await submitCurrentAnalysisBoard(
      "local_event_sequence",
    );
    expectDialogueLine(
      orderResult,
      "相馬律",
      "本機順序和摘要對不上；二十三點零七分五十秒是合併完成的時間，不是某一個人的事件時間。",
    );
    const completedOrder = analysisBoard(orderResult, "local_event_sequence");
    expect(completedOrder.completed).toBe(true);
    if (completedOrder.draft.kind !== "order") {
      throw new Error("completed Order draft is not order");
    }
    expect(completedOrder.draft.cardIds).toEqual(expectedOrder);
    await drainToAnalysisBoard("narrow_request_basis");

    await waitForAnalysisBoard(ANALYSIS_SCENE_ID, "narrow_request_basis");

    // Completed read-only Order board: select it from the rail and prove the
    // read-only <article> cards stay horizontally contained. The editable
    // drags only exercise editable article state.
    await browser.execute((selector: string) => {
      document.querySelector<HTMLButtonElement>(selector)?.click();
    }, anchors.analysisBoardButtonSelector("local_event_sequence"));
    const readOnlyState = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "local_event_sequence",
    );
    const readOnlyOrder = analysisBoard(readOnlyState, "local_event_sequence");
    expect(readOnlyOrder.completed).toBe(true);
    expect(readOnlyOrder.readOnly).toBe(true);
    const waitForReadOnlyOrderGeometry = () =>
      waitForAnalysisBoardGeometry(
        (geometry) =>
          geometry.board.kind === "order" &&
          geometry.board.id === "local_event_sequence" &&
          geometry.cards.length > 0,
        "read-only Order board was never measured",
      );
    const readOnlyGeometry = await waitForReadOnlyOrderGeometry();
    expectReadOnlyOrderCardsContained(readOnlyGeometry, "read-only Order wide");

    // The wide check does not prove the measured minimum. Repeat the same
    // read-only containment gate at 800x600, then restore the wide viewport
    // even when an assertion fails.
    let compactRestoreError: unknown;
    try {
      await ensureMinimumWindowViewport();
      const viewport = await observedCssViewport();
      expect(viewport.width).toBe(MINIMUM_WINDOW.width);
      expect(viewport.height).toBe(MINIMUM_WINDOW.height);
      const compactGeometry = await waitForReadOnlyOrderGeometry();
      expect(compactGeometry.viewport.width).toBe(MINIMUM_WINDOW.width);
      expect(compactGeometry.viewport.height).toBe(MINIMUM_WINDOW.height);
      expectReadOnlyOrderCardsContained(
        compactGeometry,
        "read-only Order compact",
      );
    } finally {
      try {
        await ensureCaseFileViewport();
      } catch (error) {
        compactRestoreError = error;
        console.error(
          "[AnalysisBeat85] case-file viewport restore after the read-only compact probe failed:",
          error,
        );
      }
    }
    if (compactRestoreError !== undefined) throw compactRestoreError;

    // Restore the threshold board for the rest of the step.
    await browser.execute((selector: string) => {
      document.querySelector<HTMLButtonElement>(selector)?.click();
    }, anchors.analysisBoardButtonSelector("narrow_request_basis"));
    state = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "narrow_request_basis",
    );

    expect(
      state.inventory.evidence.some(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toBe(false);
    const threshold = analysisBoard(state, "narrow_request_basis");
    if (threshold.kind !== "threshold")
      throw new Error("narrow_request_basis is not threshold");
    const firstCard = threshold.cards.find(
      (card) => card.id === "lock_sequence",
    );
    if (!firstCard) throw new Error("lock_sequence threshold card is missing");
    await clickAnalysisCard(firstCard.label, ".threshold-board");
    await waitForPackagedGameState((next) => {
      const board = analysisBoard(next, "narrow_request_basis");
      return (
        board.draft.kind === "threshold" &&
        JSON.stringify(board.draft.selectedCardIds) ===
          JSON.stringify(["lock_sequence"])
      );
    });
    const thresholdButton = await browser.execute((cardId: string) => {
      const card = document.querySelector<HTMLElement>(
        `[data-analysis-card-id="${cardId}"]`,
      );
      return {
        tagName: card?.tagName ?? null,
        ariaPressed: card?.getAttribute("aria-pressed") ?? null,
      };
    }, firstCard.id);
    expect(thresholdButton).toEqual({ tagName: "BUTTON", ariaPressed: "true" });

    await saveManualSlot(3, "Beat 8.5 門鎖申請草稿");
    await closePersistenceBrowserToGameplay();
    await returnToTitle();
    await continueFromTitle();
    state = await waitForAnalysisBoard(
      ANALYSIS_SCENE_ID,
      "narrow_request_basis",
    );
    expect(
      state.inventory.evidence.some(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toBe(false);
    const restoredThreshold = analysisBoard(state, "narrow_request_basis");
    if (
      restoredThreshold.kind !== "threshold" ||
      restoredThreshold.draft.kind !== "threshold"
    ) {
      throw new Error(
        "Continue did not restore the exact one-card Threshold draft",
      );
    }
    if (
      JSON.stringify(restoredThreshold.draft.selectedCardIds) !==
      JSON.stringify(["lock_sequence"])
    ) {
      throw new Error(
        "Continue did not restore the exact one-card Threshold draft",
      );
    }

    const secondCard = restoredThreshold.cards.find(
      (card) => card.id === "phone_notification",
    );
    if (!secondCard)
      throw new Error("phone_notification threshold card is missing");
    await clickAnalysisCard(secondCard.label, ".threshold-board");
    await waitForPackagedGameState((next) => {
      const board = analysisBoard(next, "narrow_request_basis");
      return (
        board.draft.kind === "threshold" &&
        JSON.stringify(board.draft.selectedCardIds) ===
          JSON.stringify(["lock_sequence", "phone_notification"])
      );
    });
    const thresholdResult = await submitCurrentAnalysisBoard(
      "narrow_request_basis",
    );
    expectDialogueLine(
      thresholdResult,
      "相馬律",
      "申請寫好了。我的字開始飄了。",
    );
    const completedThreshold = analysisBoard(
      thresholdResult,
      "narrow_request_basis",
    );
    expect(completedThreshold.completed).toBe(true);
    if (completedThreshold.draft.kind !== "threshold") {
      throw new Error("completed Threshold draft is not threshold");
    }
    expect(completedThreshold.draft.selectedCardIds).toEqual([
      "lock_sequence",
      "phone_notification",
    ]);
    state = await waitForPackagedGameState((next) => {
      const board = analysisBoard(next, "narrow_request_basis");
      return board.completed;
    });
    expect(
      state.inventory.evidence.some(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toBe(false);
    expect(
      state.story.objectives.some(
        (objective) =>
          objective.id === "prepare_narrow_lock_request" && objective.completed,
      ),
    ).toBe(true);

    await advanceDialogueUntil(async () => {
      const next = await getPackagedGameState();
      return (
        next.scene.kind === "analysis" &&
        next.mode.type === "dialogue" &&
        next.mode.current.kind === "line" &&
        next.mode.current.text ===
          "外包要進場，得有維護工單。黑瀨刑警在幫我們向承包商要。"
      );
    }, 160);
    state = await getPackagedGameState();
    expectDialogueLine(
      state,
      "早坂茜",
      "外包要進場，得有維護工單。黑瀨刑警在幫我們向承包商要。",
    );
    await advanceDialogueUntil(
      async () => (await getPackagedGameState()).scene.id !== ANALYSIS_SCENE_ID,
      160,
    );

    await jumpToProductionScene(HEARING_SCENE_ID);
    state = await waitForPackagedGameState(
      (next) =>
        next.scene.kind === "interrogation" &&
        next.scene.id === HEARING_SCENE_ID,
      30000,
      "debug jump did not reach the hearing",
    );
    expect(
      state.story.facts.some(
        (fact) => fact.id === "two_independent_lock_contradictions_identified",
      ),
    ).toBe(true);
    expect(
      state.story.objectives.some(
        (objective) =>
          objective.id === "prepare_narrow_lock_request" && objective.completed,
      ),
    ).toBe(true);
    expect(
      state.inventory.evidence.some(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toBe(false);

    await advanceDialogueUntil(
      async () => (await getPackagedGameState()).mode.type === "interrogation",
      160,
    );
    await snapshotMenuGeometry();
    await assertInterrogationMenuSemantics();
    await captureMockupViewport({
      name: "interrogation-menu",
      requested: MOCKUP_VIEWPORT,
      outputDirectory: MOCKUP_CAPTURE_OUTPUT_DIRECTORY,
    });
    const gateReady = await challengePhase(
      "p1",
      [
        {
          questionId: "q_p1",
          evidenceId: "miyake_mother_call_confirmation",
        },
        { questionId: "q_p2", evidenceId: "victim_phone_notification" },
        { questionId: "q_p3", evidenceId: "floor_water_drying_map" },
      ],
      "gate",
    );
    expect(
      gateReady.inventory.evidence.filter(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toHaveLength(0);
    expect(
      gateReady.story.authorizations.filter(
        (authorization) => authorization.id === "narrow_lock_export",
      ),
    ).toHaveLength(0);
    const gate = await challengePhase(
      "gate",
      [
        {
          questionId: "q_request_clip",
          evidenceId: "doorlock_summary_timetable",
        },
      ],
      "p4",
    );
    expect(gate.scene.kind).toBe("interrogation");
    expect(
      gate.story.authorizations.filter(
        (authorization) => authorization.id === "narrow_lock_export",
      ),
    ).toHaveLength(1);
    expect(
      gate.inventory.evidence.filter(
        (evidence) => evidence.id === APPROVED_CLIP_ID,
      ),
    ).toHaveLength(1);
    const p4 =
      gate.scene.kind === "interrogation"
        ? gate.scene.visiblePhases.find((phase) => phase.id === "p4")
        : null;
    expect(p4).toBeDefined();
  });

  it("matches the Interrogation two-column geometry contract", async () => {
    expect(geometry.menu).toBeDefined();
    expect(geometry.testimony).toBeDefined();
    expect(geometry.present).toBeDefined();
    expect(geometry.analysisClassify).toBeDefined();
    expect(geometry.analysisOrder).toBeDefined();
    if (
      !geometry.menu ||
      !geometry.testimony ||
      !geometry.present ||
      !geometry.analysisClassify ||
      !geometry.analysisOrder
    )
      return;

    const viewport = await browser.execute(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    const viewportBounds: Rect = {
      left: 0,
      top: 0,
      right: viewport.width,
      bottom: viewport.height,
      width: viewport.width,
      height: viewport.height,
    };
    const { menu, testimony, present, analysisClassify, analysisOrder } =
      geometry;

    expectEdgesAligned(menu.stage, menu.main);
    expectInside(menu.art, menu.stage);
    // HPA-852 §2.4: the interrogation stage is a two-column grid — a left
    // stack of at most min(360px, 46vw) and a right subject-art frame inset
    // 26px from the stage edges with a 12px column gap. The old single-column
    // mockup put the art at a viewport-scaled left inset; only that art
    // placement is superseded. The question-record panel remains the
    // bottom-centred panel measured below.
    const leftColumnWidth = Math.min(360, viewport.width * 0.46);
    const intendedArtLeft = 26 + leftColumnWidth + 12;
    const observedArtLeft = menu.art.left - menu.stage.left;
    expect(observedArtLeft).toBeGreaterThanOrEqual(intendedArtLeft - 2);
    expect(observedArtLeft).toBeLessThanOrEqual(intendedArtLeft + 2);
    expect(
      Math.abs(menu.art.right - (menu.stage.right - 26)),
    ).toBeLessThanOrEqual(2);
    expect(menu.art.height / menu.stage.height).toBeGreaterThanOrEqual(0.88);
    expect(menu.art.height / menu.stage.height).toBeLessThanOrEqual(1.01);
    expect(menu.record.width).toBeLessThanOrEqual(1004);
    expect(
      Math.abs(edgeCenter(menu.record) - edgeCenter(menu.stage)),
    ).toBeLessThanOrEqual(2);
    expect(menu.stage.bottom - menu.record.bottom).toBeCloseTo(28, 0);

    expectEdgesAligned(testimony.stage, testimony.main);
    expectInside(testimony.art, testimony.stage);
    expect(testimony.frame.width).toBeLessThanOrEqual(1004);
    expect(
      Math.abs(edgeCenter(testimony.frame) - edgeCenter(testimony.stage)),
    ).toBeLessThanOrEqual(2);
    expect(testimony.box.height).toBeGreaterThanOrEqual(194);
    expect(testimony.challenge.width).toBeGreaterThanOrEqual(124);
    expect(testimony.challenge.height).toBeGreaterThanOrEqual(124);
    expect(
      Math.abs(edgeCenter(testimony.challenge) - testimony.box.right),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(verticalCenter(testimony.challenge) - testimony.box.top),
    ).toBeLessThanOrEqual(2);
    expect(
      testimony.challenge.left - testimony.log.right,
    ).toBeGreaterThanOrEqual(10);
    expect(testimony.challenge.left - testimony.log.right).toBeLessThanOrEqual(
      14,
    );
    expect(testimony.log.bottom).toBeLessThanOrEqual(testimony.box.top - 8);
    expectInside(testimony.log, testimony.stage);
    expectInside(testimony.withdraw, testimony.box);
    expectInside(testimony.advance, testimony.box);
    expect(testimony.withdraw.right).toBeLessThan(testimony.advance.left);
    expect(testimony.challenge.left).toBeLessThan(testimony.box.right);
    expect(testimony.challenge.right).toBeGreaterThan(testimony.box.right);
    expect(
      Math.abs(
        testimony.stage.bottom -
          testimony.frame.bottom -
          (menu.stage.bottom - menu.record.bottom),
      ),
    ).toBeLessThanOrEqual(4);

    expect(present.tray.width).toBeLessThanOrEqual(904);
    expect(present.tray.left).toBeGreaterThanOrEqual(0);
    expect(present.tray.top).toBeGreaterThanOrEqual(0);
    expect(present.tray.right).toBeLessThanOrEqual(viewport.width);
    expect(present.tray.bottom).toBeLessThanOrEqual(viewport.height);

    for (const analysis of [analysisClassify, analysisOrder]) {
      expect(Math.abs(analysis.rail.width - 248)).toBeLessThanOrEqual(2);
      expect(analysis.frame.width).toBeLessThanOrEqual(962);
      expect(analysis.frame.left).toBeGreaterThanOrEqual(
        analysis.workspace.left - 1,
      );
      expect(analysis.frame.right).toBeLessThanOrEqual(
        analysis.workspace.right + 1,
      );
      expect(
        Math.abs(edgeCenter(analysis.frame) - analysis.workspaceContentCenter),
      ).toBeLessThanOrEqual(2);
      expectInside(analysis.workbench, viewportBounds);
      expectInside(analysis.footer, viewportBounds);
    }

    const classifyRatio =
      analysisClassify.groups.width / analysisClassify.pool.width;
    expect(classifyRatio).toBeGreaterThanOrEqual(1.35);
    expect(classifyRatio).toBeLessThanOrEqual(1.45);

    const orderRatio =
      analysisOrder.timeline.width / analysisOrder.pending.width;
    expect(orderRatio).toBeGreaterThanOrEqual(1.25);
    expect(orderRatio).toBeLessThanOrEqual(1.35);
  });
});
