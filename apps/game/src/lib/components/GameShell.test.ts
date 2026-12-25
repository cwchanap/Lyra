import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { createRawSnippet } from "svelte";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameStateView, ObjectiveView } from "$lib/state/types";
import { reportAsyncTestFailure } from "$lib/test-utils";
import {
  claimEscape,
  resetEscapeCoordinator,
} from "$lib/state/escape-coordinator";

const mocks = vi.hoisted(() => ({
  audioPreferences: {
    muted: false,
    bgmVolume: 0.5,
    bgsVolume: 0.5,
    sfxVolume: 0.5,
    voiceVolume: 0.9,
    voiceEnabled: true,
  },
  updateAudioPreferences: vi.fn(),
  currentWindow: {
    isFullscreen: vi.fn(),
    setFullscreen: vi.fn(),
  },
}));

vi.mock("$lib/audio/gameplay-audio-runtime.svelte", () => ({
  audioPreferences: mocks.audioPreferences,
  updateAudioPreferences: mocks.updateAudioPreferences,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => mocks.currentWindow,
}));

import GameShellHarness from "$lib/test-harnesses/GameShellHarness.svelte";
import DialogueBox from "./DialogueBox.svelte";
import GameShell from "./GameShell.svelte";

function state(
  mode: GameStateView["mode"] = {
    type: "dialogue",
    promptFeedback: null,
    crossExamLineId: null,
    current: { kind: "action", text: "幕開" },
    queueRemaining: 0,
    sceneTag: null,
    queueToken: { sceneId: "scene_1", queueGen: 1, cursor: 0 },
    backgroundAssetId: null,
    bgm: null,
    bgs: null,
  },
): GameStateView {
  return {
    chapter: {
      id: "chapter_1",
      title: "雨夜的第一份證詞",
      summary: "案件摘要",
      index: 0,
      total: 3,
    },
    scene: {
      kind: "linear",
      id: "scene_1",
      title: "",
      summary: "",
      index: 0,
      total: 1,
    },
    mode,
    inventory: { evidence: [], statements: [] },
    story: { facts: [], questions: [], objectives: [], authorizations: [] },
    dialogueHistory: [],
    pendingAcquisition: null,
  };
}

function analysisState(): GameStateView {
  const baseState = state({
    type: "analysis",
    boardId: "board_1",
    activeBoardId: "board_1",
    actionToken: {
      sceneId: "analysis_scene_1",
      activeBoardId: "board_1",
      durableRevision: 0,
    },
    availableBoardIds: ["board_1"],
    feedback: null,
    lastFeedback: null,
    backgroundAssetId: null,
    bgm: null,
    bgs: null,
  });

  return {
    ...baseState,
    chapter: {
      ...baseState.chapter,
      title: "分析工作台",
      summary: "整理現有線索。",
    },
    scene: {
      kind: "analysis",
      id: "analysis_scene_1",
      title: "分析工作台",
      summary: "整理現有線索。",
      index: 0,
      total: 1,
      activeBoardId: "board_1",
      actionToken: {
        sceneId: "analysis_scene_1",
        activeBoardId: "board_1",
        durableRevision: 0,
      },
      availableBoardIds: ["board_1"],
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
      visibleBoards: [],
    },
  };
}

function gameShellSnippets() {
  return {
    children: createRawSnippet(() => ({
      render: () => '<p data-testid="shell-child">scoped child</p>',
    })),
    menu: createRawSnippet(() => ({
      render: () => '<p data-testid="menu-child">menu content</p>',
    })),
  };
}

function escapeKeydown(): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
}

function forceScrollable(element: HTMLElement) {
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    get: () => 100,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    get: () => 40,
  });
  window.dispatchEvent(new Event("resize"));
}

const activePrimaryObjective: ObjectiveView = {
  id: "objective_follow_witness",
  label: "追查雨夜目擊者",
  summary: "找出目擊者隱瞞的證詞。",
  kind: "primary",
  sortOrder: 10,
  completed: false,
  activePrimary: true,
};

describe("GameShell", () => {
  afterEach(() => {
    cleanup();
    mocks.updateAudioPreferences.mockClear();
    mocks.currentWindow.isFullscreen.mockReset();
    mocks.currentWindow.setFullscreen.mockReset();
    resetEscapeCoordinator();
  });

  // Default the fullscreen probe to "not fullscreen" so the fire-and-forget
  // reassert in `reassertFullscreenIfActive` no-ops silently for tests that
  // don't care about fullscreen. Tests that DO (the success/rejection pins)
  // override this with their own `mockResolvedValue(true)`.
  beforeEach(() => {
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
  });

  it("preserves Analysis chapter chrome when analysis presentation is inactive", () => {
    render(GameShell, {
      gameState: analysisState(),
      onCloseCase: vi.fn(),
      activePrimaryObjective,
      ...gameShellSnippets(),
    });

    expect(screen.getByText("分析工作台")).toBeInTheDocument();
    expect(screen.getByText("整理現有線索。")).toBeInTheDocument();
    expect(screen.getByText("FILE", { exact: false })).toBeInTheDocument();
    expect(
      screen.getByRole("status", { name: "主要目標" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("shell-child")).toBeInTheDocument();
    expect(
      document.querySelector(".shell.analysis-presentation"),
    ).not.toBeInTheDocument();
  });

  it("fits Analysis presentation around children while hiding chapter chrome", () => {
    render(GameShell, {
      gameState: analysisState(),
      onCloseCase: vi.fn(),
      activePrimaryObjective,
      analysisPresentation: true,
      ...gameShellSnippets(),
    });

    expect(screen.queryByText("分析工作台")).not.toBeInTheDocument();
    expect(screen.queryByText("整理現有線索。")).not.toBeInTheDocument();
    expect(
      screen.queryByText("FILE", { exact: false }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "主要目標" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("main")).toContainElement(
      screen.getByTestId("shell-child"),
    );
    expect(
      document.querySelector(".shell.analysis-presentation"),
    ).toBeInTheDocument();
  });

  it("normalizes Analysis wrapper selectors to the shell presentation context", () => {
    const source = readFileSync(
      import.meta.filename.replace(/\.test\.ts$/, ".svelte"),
      "utf8",
    ).replace(/\s+/g, " ");

    expect(source).toContain(
      ".shell.analysis-presentation > main > :global(.interrogation-stage) {",
    );
    expect(source).toContain(
      ".shell.analysis-presentation > main > :global(.interrogation-stage) > :global(.analysis-workbench) {",
    );
    expect(source).not.toContain(
      '.interrogation-stage[data-interrogation-mode="analysis"]',
    );
    expect(source).not.toContain(
      ".shell.analysis-presentation > main > :global(.interrogation-stage.active)",
    );
  });

  it("keeps the existing menu snippet available in Analysis presentation", async () => {
    const user = userEvent.setup();

    render(GameShell, {
      gameState: analysisState(),
      onCloseCase: vi.fn(),
      analysisPresentation: true,
      open: true,
      ...gameShellSnippets(),
    });

    expect(
      screen.getByRole("dialog", { name: "遊戲選單" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("shell-child")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /案件檔案/ }));
    expect(screen.getByTestId("menu-child")).toBeInTheDocument();
  });

  it("renders the chapter header and scoped children", () => {
    render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

    expect(screen.getByText("雨夜的第一份證詞")).toBeInTheDocument();
    expect(screen.getByText("案件摘要")).toBeInTheDocument();
    expect(screen.getByText("FILE", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("scoped child")).toBeInTheDocument();
  });

  it("only makes the chapter summary a scroll region while it overflows", async () => {
    render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });
    const summary = screen.getByText("案件摘要");

    expect(summary).not.toHaveAttribute("tabindex");
    expect(summary).not.toHaveAttribute("data-dialogue-scroll-region");

    forceScrollable(summary);

    await vi.waitFor(() => {
      expect(summary).toHaveAttribute("tabindex", "0");
      expect(summary).toHaveAttribute("data-dialogue-scroll-region", "");
    });
  });

  it("disables menu triggers while an overlay claims Escape", async () => {
    render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });
    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    expect(trigger).toBeEnabled();

    const release = claimEscape(vi.fn());
    await vi.waitFor(() => expect(trigger).toBeDisabled());

    release();
    await vi.waitFor(() => expect(trigger).toBeEnabled());
  });

  it.each([
    {
      name: "dialogue",
      mode: state().mode,
    },
    {
      name: "interrogation",
      mode: {
        type: "interrogation" as const,
        phaseId: "cross_examination",
        backgroundAssetId: null,
        bgm: null,
        bgs: null,
      },
    },
  ])(
    "places the primary objective below chapter copy during $name",
    ({ mode }) => {
      render(GameShellHarness, {
        gameState: state(mode),
        onCloseCase: vi.fn(),
        activePrimaryObjective,
      });

      const header = screen.getByRole("banner");
      const chapterSummary = within(header).getByText("案件摘要");
      const objectiveHud = within(header).getByRole("status", {
        name: "主要目標",
      });

      expect(objectiveHud).toHaveTextContent("追查雨夜目擊者");
      expect(
        chapterSummary.compareDocumentPosition(objectiveHud) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0);
    },
  );

  it.each([
    ["chapter summary", " ", () => screen.getByText("案件摘要")],
    ["chapter summary", "Enter", () => screen.getByText("案件摘要")],
    [
      "compact objective",
      " ",
      () => screen.getByRole("region", { name: "主要目標內容" }),
    ],
    [
      "compact objective",
      "Enter",
      () => screen.getByRole("region", { name: "主要目標內容" }),
    ],
  ])(
    "does not advance or prevent %s focus with key %s",
    async (_name, key, getRegion) => {
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        activePrimaryObjective,
      });
      const onAdvance = vi.fn();
      render(DialogueBox, {
        current: { kind: "action", text: "幕開" },
        queueToken: { sceneId: "scene_1", queueGen: 1, cursor: 0 },
        onAdvance,
        history: [],
        textRevealDurationMs: 0,
      });

      const region = getRegion();
      forceScrollable(region);
      await vi.waitFor(() => expect(region).toHaveAttribute("tabindex", "0"));
      region.focus();
      expect(document.activeElement).toBe(region);
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      });
      region.dispatchEvent(event);
      expect(onAdvance).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it.each([
    ["chapter summary", () => screen.getByText("案件摘要")],
    [
      "compact objective",
      () => screen.getByRole("region", { name: "主要目標內容" }),
    ],
  ])(
    "keeps the L history shortcut on the focused %s",
    async (_name, getRegion) => {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        activePrimaryObjective,
      });
      render(DialogueBox, {
        current: { kind: "action", text: "幕開" },
        queueToken: { sceneId: "scene_1", queueGen: 1, cursor: 0 },
        onAdvance: vi.fn(),
        history: [],
        textRevealDurationMs: 0,
      });
      const region = getRegion();
      forceScrollable(region);
      await vi.waitFor(() => expect(region).toHaveAttribute("tabindex", "0"));
      region.focus();
      expect(document.activeElement).toBe(region);
      await user.keyboard("l");
      expect(
        screen.getByRole("dialog", { name: "對話紀錄" }),
      ).toBeInTheDocument();
    },
  );

  it.each([" ", "Enter"])(
    "does not advance from a focused descendant of the compact objective on %s",
    (key) => {
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        activePrimaryObjective,
      });
      const onAdvance = vi.fn();
      render(DialogueBox, {
        current: { kind: "action", text: "幕開" },
        queueToken: { sceneId: "scene_1", queueGen: 1, cursor: 0 },
        onAdvance,
        history: [],
        textRevealDurationMs: 0,
      });
      const region = screen.getByRole("region", { name: "主要目標內容" });
      const descendant = document.createElement("span");
      descendant.tabIndex = -1;
      region.appendChild(descendant);
      descendant.focus();
      expect(document.activeElement).toBe(descendant);

      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
      });
      descendant.dispatchEvent(event);
      expect(onAdvance).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    },
  );

  it.each([" ", "Enter"])(
    "advances from an unrelated tabindex=0 element on %s",
    (key) => {
      const onAdvance = vi.fn();
      render(DialogueBox, {
        current: { kind: "action", text: "幕開" },
        queueToken: { sceneId: "scene_1", queueGen: 1, cursor: 0 },
        onAdvance,
        history: [],
        textRevealDurationMs: 0,
      });
      const unrelated = document.createElement("div");
      unrelated.tabIndex = 0;
      document.body.appendChild(unrelated);
      try {
        unrelated.focus();
        expect(document.activeElement).toBe(unrelated);
        const event = new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        });
        unrelated.dispatchEvent(event);
        expect(onAdvance).toHaveBeenCalledOnce();
        expect(event.defaultPrevented).toBe(true);
      } finally {
        unrelated.remove();
      }
    },
  );

  it("does not render the primary objective HUD after game completion", () => {
    render(GameShellHarness, {
      gameState: state({ type: "gameComplete", storyCleared: true }),
      onCloseCase: vi.fn(),
      activePrimaryObjective,
    });

    expect(
      screen.queryByRole("status", { name: "主要目標" }),
    ).not.toBeInTheDocument();
  });

  it("suppresses chapter chrome and objective while interrogation presentation is active", () => {
    render(GameShellHarness, {
      gameState: state({
        type: "interrogation",
        phaseId: "cross_examination",
        backgroundAssetId: null,
        bgm: null,
        bgs: null,
      }),
      onCloseCase: vi.fn(),
      activePrimaryObjective,
      interrogationPresentation: true,
    });

    expect(
      screen.queryByText("FILE", { exact: false }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "主要目標" }),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector(".shell.interrogation-presentation"),
    ).toBeInTheDocument();
  });

  it("opens the existing Case File submenu for a direct request and restores its supplied focus origin", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "開啟案件檔案";
    document.body.append(trigger);
    trigger.focus();

    try {
      const user = userEvent.setup();
      const onCaseFileRequestHandled = vi.fn();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
        caseFileRequest: { id: 1, returnFocusTo: trigger },
        onCaseFileRequestHandled,
      });

      const dialog = await screen.findByRole("dialog", { name: "案件檔案" });
      expect(
        within(dialog).getByText("menu inventory slot"),
      ).toBeInTheDocument();
      expect(onCaseFileRequestHandled).toHaveBeenCalledExactlyOnceWith(1);

      await user.click(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      );
      await user.click(screen.getByRole("button", { name: /繼續調查/ }));

      await vi.waitFor(() => {
        expect(trigger).toHaveFocus();
      });
    } finally {
      trigger.remove();
    }
  });

  it("opens the root menu for a direct request and restores its supplied focus origin", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "開啟遊戲選單";
    document.body.append(trigger);
    trigger.focus();

    try {
      const user = userEvent.setup();
      const onGameMenuRequestHandled = vi.fn();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: { id: 1, returnFocusTo: trigger },
        onGameMenuRequestHandled,
      });

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await vi.waitFor(() => {
        expect(onGameMenuRequestHandled).toHaveBeenCalledExactlyOnceWith(1);
      });

      await user.click(
        within(dialog).getByRole("button", { name: /繼續調查/ }),
      );

      await vi.waitFor(() => {
        expect(trigger).toHaveFocus();
      });
    } finally {
      trigger.remove();
    }
  });

  it("acknowledges a Case File request without opening the submenu when caseFileMenuEnabled is false", async () => {
    const onCaseFileRequestHandled = vi.fn();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      menuContent: "menu inventory slot",
      caseFileMenuEnabled: false,
      caseFileRequest: { id: 1, returnFocusTo: null },
      onCaseFileRequestHandled,
    });

    await vi.waitFor(() => {
      expect(onCaseFileRequestHandled).toHaveBeenCalledExactlyOnceWith(1);
    });
    // The Case File submenu must NOT open when the feature is disabled.
    expect(
      screen.queryByRole("dialog", { name: "案件檔案" }),
    ).not.toBeInTheDocument();
    // The root game menu must NOT open either.
    expect(
      screen.queryByRole("dialog", { name: "遊戲選單" }),
    ).not.toBeInTheDocument();
  });

  it("acknowledges an already-open request without stealing the original return focus", async () => {
    const firstTrigger = document.createElement("button");
    firstTrigger.textContent = "first trigger";
    document.body.append(firstTrigger);
    firstTrigger.focus();

    const secondTrigger = document.createElement("button");
    secondTrigger.textContent = "second trigger";
    document.body.append(secondTrigger);

    try {
      const onGameMenuRequestHandled = vi.fn();
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });

      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });
      await rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: { id: 1, returnFocusTo: secondTrigger },
        onGameMenuRequestHandled,
      });
      await vi.waitFor(() =>
        expect(onGameMenuRequestHandled).toHaveBeenCalledExactlyOnceWith(1),
      );

      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /繼續調查/ }));

      await vi.waitFor(() => {
        expect(firstTrigger).toHaveFocus();
      });
    } finally {
      firstTrigger.remove();
      secondTrigger.remove();
    }
  });

  it("keeps duplicated utility controls out of the chapter HUD", () => {
    render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

    expect(screen.getByText("雨夜的第一份證詞")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "音訊設定" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /結束/ }),
    ).not.toBeInTheDocument();
  });

  it("hides chapter chrome during investigation exploration", () => {
    render(GameShellHarness, {
      gameState: state({
        type: "explore",
        presentFeedback: null,
        sublocationId: "main",
        backgroundAssetId: null,
        bgm: null,
        bgs: null,
      }),
      onCloseCase: vi.fn(),
    });

    expect(screen.queryByText("雨夜的第一份證詞")).not.toBeInTheDocument();
    expect(screen.queryByText("案件摘要")).not.toBeInTheDocument();
    expect(
      screen.queryByText("FILE", { exact: false }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "音訊設定" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("scoped child")).toBeInTheDocument();
  });

  it("opens Case File and sound as separate submenu screens", async () => {
    const testName = "opens Case File and sound as separate submenu screens";

    try {
      const user = userEvent.setup();
      const onCloseCase = vi.fn();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase,
        menuContent: "menu inventory slot",
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

      expect(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /音訊設定/ }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "音訊設定" })).toBeNull();
      expect(screen.queryByText("menu inventory slot")).toBeNull();

      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      expect(
        within(dialog).getByText("menu inventory slot"),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole("button", { name: /繼續調查/ }),
      ).toBeNull();
      expect(
        within(dialog).queryByRole("button", { name: /音訊設定/ }),
      ).toBeNull();
      expect(screen.queryByRole("region", { name: "音訊設定" })).toBeNull();

      await user.click(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      );
      expect(
        within(dialog).getByRole("button", { name: /繼續調查/ }),
      ).toBeInTheDocument();

      await user.click(
        within(dialog).getByRole("button", { name: /音訊設定/ }),
      );
      expect(
        within(dialog).getByRole("region", { name: "音訊設定" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole("button", { name: /案件檔案/ }),
      ).toBeNull();
      expect(screen.queryByText("menu inventory slot")).toBeNull();

      await user.click(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "返回標題畫面" }),
      );

      expect(onCloseCase).toHaveBeenCalledTimes(1);
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("exposes canonical Save, Load, and Return actions from the root Escape menu", async () => {
    const user = userEvent.setup();
    const onSaveGame = vi.fn();
    const onLoadGame = vi.fn();
    const onReturnToTitle = vi.fn();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      onSaveGame,
      onLoadGame,
      onReturnToTitle,
    });

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(dialog).getByRole("button", { name: "儲存遊戲" }));
    await user.click(within(dialog).getByRole("button", { name: "載入遊戲" }));
    await user.click(
      within(dialog).getByRole("button", { name: "返回標題畫面" }),
    );

    expect(onSaveGame).toHaveBeenCalledOnce();
    expect(onLoadGame).toHaveBeenCalledOnce();
    expect(onReturnToTitle).toHaveBeenCalledOnce();
  });

  it("routes Escape to the top persistence layer without closing the root menu", async () => {
    const user = userEvent.setup();
    const onTopLayerEscape = vi.fn();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      topLayerOpen: true,
      onTopLayerEscape,
      open: true,
    });

    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.keyboard("{Escape}");

    expect(onTopLayerEscape).toHaveBeenCalledOnce();
    expect(dialog).toBeInTheDocument();
  });

  it("renders scene select only when scene menu content is provided", async () => {
    const testName =
      "renders scene select only when scene menu content is provided";

    try {
      const user = userEvent.setup();
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });

      await user.keyboard("{Escape}");
      expect(screen.queryByRole("button", { name: /場景跳轉/ })).toBeNull();

      await user.keyboard("{Escape}");
      await rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        sceneMenuEnabled: true,
        sceneMenuContent: "scene selector slot",
      });
      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /場景跳轉/ }),
      );

      expect(
        within(dialog).getByText("scene selector slot"),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).queryByRole("button", { name: /繼續調查/ }),
      ).toBeNull();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("returns from a submenu to the main game menu on Escape", async () => {
    const testName = "returns from a submenu to the main game menu on Escape";

    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );

      expect(
        await screen.findByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();

      await user.keyboard("{Escape}");

      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("menu inventory slot")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /繼續調查/ })).toBeVisible();
      // Step-back must return focus to the control that opened the submenu
      // (案件檔案), not Resume — so keyboard/SR users land back on their
      // originating action.
      const caseFileEntry = screen.getByRole("button", { name: /案件檔案/ });
      expect(caseFileEntry).toHaveFocus();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("routes Escape to a submenu's internal layer before closing the submenu", async () => {
    const testName =
      "routes Escape to a submenu's internal layer before closing the submenu";

    // A submenu (production: Case File relation navigation) may host its own
    // internal layer that claims Escape via the coordinator. While the
    // submenu is open, Escape must step back within that layer — not close
    // the submenu. Only once the internal layer is gone does Escape close
    // the submenu. This pins the "close one layer per Escape" contract for
    // the submenu branch.
    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      expect(
        await screen.findByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();

      const submenuLayerCloser = vi.fn();
      const releaseSubmenuLayer = claimEscape(submenuLayerCloser);

      await user.keyboard("{Escape}");
      // The submenu's internal layer consumed the Escape...
      expect(submenuLayerCloser).toHaveBeenCalledTimes(1);
      // ...so the submenu stayed open (it did not step back to the root menu).
      expect(
        screen.getByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();
      expect(screen.getByText("menu inventory slot")).toBeInTheDocument();

      releaseSubmenuLayer();

      // With the internal layer gone, the next Escape closes the submenu.
      await user.keyboard("{Escape}");
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("menu inventory slot")).not.toBeInTheDocument();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("keeps pre-open Escape claims behind a submenu while honoring claims registered inside it", async () => {
    const trigger = document.createElement("button");
    trigger.setAttribute("data-interrogation-game-menu", "");
    document.body.append(trigger);
    const behindCloser = vi.fn();
    const releaseBehind = claimEscape(behindCloser);
    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
        gameMenuRequest: {
          id: 25,
          returnFocusTo: trigger,
          allowWhileEscapeClaimed: true,
        },
        onGameMenuRequestHandled: vi.fn(),
      });

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      expect(
        await screen.findByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();

      const insideCloser = vi.fn();
      const releaseInside = claimEscape(insideCloser);
      window.dispatchEvent(escapeKeydown());
      expect(insideCloser).toHaveBeenCalledOnce();
      expect(behindCloser).not.toHaveBeenCalled();
      expect(
        screen.getByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();

      releaseInside();
      window.dispatchEvent(escapeKeydown());
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(behindCloser).not.toHaveBeenCalled();
    } finally {
      releaseBehind();
      trigger.remove();
    }
  });

  it("returns focus to the originating submenu button on BACK click", async () => {
    const testName =
      "returns focus to the originating submenu button on BACK click";

    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );

      // Submenu open: BACK button is the first focusable.
      const backButton = await screen.findByRole("button", {
        name: /返回選單/,
      });
      expect(backButton).toHaveFocus();

      // Clicking BACK steps back to the root menu and must focus the
      // originating 案件檔案 button, not Resume.
      await user.click(backButton);

      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /案件檔案/ })).toHaveFocus();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("opens the game menu and consumes Escape during investigation exploration", async () => {
    const testName =
      "opens the game menu and consumes Escape during investigation exploration";

    try {
      const onCloseCase = vi.fn();
      render(GameShellHarness, {
        gameState: state({
          type: "explore",
          presentFeedback: null,
          sublocationId: "main",
          backgroundAssetId: null,
          bgm: null,
          bgs: null,
        }),
        onCloseCase,
      });

      const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });

      const propagated = window.dispatchEvent(escape);

      expect(propagated).toBe(false);
      expect(escape.defaultPrevented).toBe(true);
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /繼續調查/ })).toBeVisible();
      expect(onCloseCase).not.toHaveBeenCalled();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("leaves a composing Escape to the IME, then resumes normal handling after composition", async () => {
    const testName =
      "leaves a composing Escape to the IME, then resumes normal handling after composition";

    try {
      // A composing Escape cancels the IME's candidate window (e.g. a CJK
      // term in the evidence tray search). The capture handler must leave
      // it untouched — claiming it would close the tray and drop the query.
      const claimCloser = vi.fn();
      const releaseClaim = claimEscape(claimCloser);
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });

      const composing = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      });

      const propagated = window.dispatchEvent(composing);

      expect(propagated).toBe(true);
      expect(composing.defaultPrevented).toBe(false);
      expect(claimCloser).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      releaseClaim();

      // Once composition ends, a plain Escape behaves exactly as before.
      window.dispatchEvent(escapeKeydown());
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("leaves a WebKit keyCode-229 Escape to the IME even when isComposing is false", async () => {
    const testName =
      "leaves a WebKit keyCode-229 Escape to the IME even when isComposing is false";

    try {
      const claimCloser = vi.fn();
      const releaseClaim = claimEscape(claimCloser);
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });

      const webkitImeCancel = new KeyboardEvent("keydown", {
        key: "Escape",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
        isComposing: false,
      });

      const propagated = window.dispatchEvent(webkitImeCancel);

      expect(propagated).toBe(true);
      expect(webkitImeCancel.defaultPrevented).toBe(false);
      expect(claimCloser).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      releaseClaim();

      window.dispatchEvent(escapeKeydown());
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("traps focus inside the game menu, including menu-slot focusables, and restores focus on close", async () => {
    const testName =
      "traps focus inside the game menu, including menu-slot focusables, and restores focus on close";

    try {
      document.body.tabIndex = -1;
      document.body.focus();

      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        // Mirror production's CaseFilePanel: a focusable control rendered
        // via the menu slot. The default harness slot is a non-focusable <p>,
        // so without this knob the trap never exercises a slot-provided
        // focusable and a regression that dropped it from the Tab cycle would
        // pass silently.
        menuExtraButtonLabel: "extra slot focusable",
        sceneMenuEnabled: true,
        sceneMenuContent: "scene slot focusable",
      });

      window.dispatchEvent(escapeKeydown());

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      const resume = within(dialog).getByRole("button", {
        name: /繼續調查/,
      });
      expect(resume).toHaveFocus();

      const user = userEvent.setup();
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      const backFromEvidence = within(dialog).getByRole("button", {
        name: /返回選單/,
      });
      expect(backFromEvidence).toHaveFocus();
      const extra = within(dialog).getByRole("button", {
        name: "extra slot focusable",
      });

      // The trap handler only intercepts Tab at the first/last boundary; for
      // middle focusables it relies on the browser's native Tab focus move.
      // userEvent.tab() performs that real traversal, so this exercises the
      // full integration: every focusable in the panel — including the
      // menu-slot control (production: CaseFilePanel) — must be reachable
      // by Tab, and focus must never escape the dialog.
      let sawSlotFocusable = false;
      let wrappedToFirst = false;
      for (let i = 0; i < 12 && !wrappedToFirst; i++) {
        await user.tab();
        if (document.activeElement === extra) sawSlotFocusable = true;
        if (document.activeElement === backFromEvidence && i > 0) {
          wrappedToFirst = true;
        }
      }
      expect(sawSlotFocusable).toBe(true);
      expect(wrappedToFirst).toBe(true);

      // Reverse boundary: shift+Tab from the first focusable wraps to last.
      await fireEvent.click(backFromEvidence);
      await user.click(
        within(dialog).getByRole("button", { name: /音訊設定/ }),
      );
      const backFromSound = within(dialog).getByRole("button", {
        name: /返回選單/,
      });
      backFromSound.focus();
      const voice = within(dialog).getByLabelText("VOICE");
      await user.tab({ shift: true });
      expect(voice).toHaveFocus();

      await fireEvent.click(backFromSound);
      const currentResume = within(dialog).getByRole("button", {
        name: /繼續調查/,
      });
      await fireEvent.click(currentResume);
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });
      expect(document.body).toHaveFocus();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    } finally {
      document.body.removeAttribute("tabindex");
    }
  });

  it("skips focus restoration when the source element was removed while the menu was open", async () => {
    const testName =
      "skips focus restoration when the source element was removed while the menu was open";

    // Exercises the `isConnected` guard in closeGameMenu(): if the element that
    // was focused when the menu opened is detached before close, the guard must
    // skip calling focus() on a detached node rather than leaving focus in an
    // inconsistent state.
    let trigger: HTMLButtonElement | null = null;
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

      trigger = document.createElement("button");
      trigger.textContent = "outside trigger";
      document.body.appendChild(trigger);
      trigger.focus();
      expect(document.activeElement).toBe(trigger);

      // Spy on focus() so we can assert the guard does NOT invoke it once the
      // node is detached. (jsdom exposes `focus` as a getter-only property, so
      // direct assignment throws; vi.spyOn redefines it as configurable.)
      const focusSpy = vi.spyOn(trigger, "focus");

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await screen.findByRole("dialog", { name: "遊戲選單" });

      // Detach the source element while the menu is open.
      document.body.removeChild(trigger);
      expect(trigger.isConnected).toBe(false);

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      // The guard skipped focus(); restoring it would call the spy and fail
      // this assertion.
      expect(focusSpy).not.toHaveBeenCalled();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    } finally {
      if (trigger?.isConnected) {
        document.body.removeChild(trigger);
      }
    }
  });

  it("renders menu slot content only inside the Case File submenu", async () => {
    const testName =
      "renders menu slot content only inside the Case File submenu";

    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "menu inventory slot",
      });

      expect(screen.queryByText("menu inventory slot")).not.toBeInTheDocument();

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      expect(screen.queryByText("menu inventory slot")).not.toBeInTheDocument();

      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      expect(
        within(dialog).getByText("menu inventory slot"),
      ).toBeInTheDocument();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("applies the wider menu treatment only to the Case File submenu", async () => {
    const user = userEvent.setup();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      menuContent: "menu inventory slot",
    });

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    const menuPanel = dialog.querySelector(".game-menu-panel");
    expect(menuPanel).not.toHaveClass("case-file");

    await user.click(within(dialog).getByRole("button", { name: /案件檔案/ }));
    expect(menuPanel).toHaveClass("case-file");

    await user.click(within(dialog).getByRole("button", { name: /返回選單/ }));
    expect(menuPanel).not.toHaveClass("case-file");
  });

  it("delegates initial Case File focus to its menu marker", async () => {
    const user = userEvent.setup();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      menuContent: "Case File menu slot",
      menuInitialFocusLabel: "Case File objective",
      sceneMenuEnabled: true,
      sceneMenuContent: "scene selector slot",
    });

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(dialog).getByRole("button", { name: /案件檔案/ }));

    expect(
      within(dialog).getByRole("button", { name: "Case File objective" }),
    ).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: /返回選單/ }));
    await user.click(within(dialog).getByRole("button", { name: /音訊設定/ }));
    expect(
      within(dialog).getByRole("button", { name: /返回選單/ }),
    ).toHaveFocus();

    await user.click(within(dialog).getByRole("button", { name: /返回選單/ }));
    await user.click(within(dialog).getByRole("button", { name: /場景跳轉/ }));
    expect(
      within(dialog).getByRole("button", { name: /返回選單/ }),
    ).toHaveFocus();
  });

  it("closes the menu when the bound open prop is driven false externally (dossier reexamine path)", async () => {
    const testName =
      "closes the menu when the bound open prop is driven false externally (dossier reexamine path)";

    // +page.svelte binds open to a local $state and sets it false after
    // dossier reexamine resolves, closing the menu so the installed dialogue
    // (z-index 30, in <main>) isn't hidden behind the scrim (z-index 40).
    // This test pins the parent→child half of that contract.
    try {
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        open: true,
      });

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      const main = screen.getByText("scoped child").closest("main")!;
      expect(main.inert).toBe(true);
      expect(dialog).toBeInTheDocument();

      // Simulate +page.svelte setting gameMenuOpen=false after reexamine
      // resolves. The `inert` attribute on <main> must revert and the
      // scrim must unmount — otherwise the reexamine dialogue is invisible.
      rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        open: false,
      });

      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });
      expect(main.inert).toBe(false);
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("marks the chapter header and main content inert while the game menu is open", async () => {
    const testName =
      "marks the chapter header and main content inert while the game menu is open";

    // The focus-trap test exercises the JS Tab interceptor
    // (`handleGameMenuKeydown`), not the `inert` attribute. `inert` is what
    // actually blocks mouse clicks and non-Tab focus moves into background
    // content in real browsers, so a regression that dropped `inert` from
    // <header>/<main> would pass the trap test silently. Pin the state
    // directly: Svelte 5 sets the `inert` IDL property (which real browsers
    // reflect to the attribute and act on), so assert on the property —
    // jsdom does not reflect `inert` property→attribute, hence
    // `hasAttribute` would false-negative here.
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

      const header = screen.getByText("雨夜的第一份證詞").closest("header");
      const main = screen.getByText("scoped child").closest("main");
      if (!header || !main) {
        throw new Error("harness header/main not found");
      }

      expect(header.inert).toBe(false);
      expect(main.inert).toBe(false);

      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });

      expect(header.inert).toBe(true);
      expect(main.inert).toBe(true);

      window.dispatchEvent(escapeKeydown());
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      expect(header.inert).toBe(false);
      expect(main.inert).toBe(false);
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("reasserts Tauri fullscreen when Escape opens the game menu from fullscreen", async () => {
    const testName =
      "reasserts Tauri fullscreen when Escape opens the game menu from fullscreen";

    try {
      mocks.currentWindow.isFullscreen.mockResolvedValue(true);
      mocks.currentWindow.setFullscreen.mockResolvedValue(undefined);
      render(GameShellHarness, {
        gameState: state({
          type: "explore",
          presentFeedback: null,
          sublocationId: "main",
          backgroundAssetId: null,
          bgm: null,
          bgs: null,
        }),
        onCloseCase: vi.fn(),
      });

      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );

      await vi.waitFor(() => {
        expect(mocks.currentWindow.setFullscreen).toHaveBeenCalledWith(true);
      });
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("still opens the game menu and logs a diagnostic when Tauri fullscreen reassertion rejects", async () => {
    const testName =
      "still opens the game menu and logs a diagnostic when Tauri fullscreen reassertion rejects";

    // The reassert is fire-and-forget (`void reassertFullscreenIfActive()`
    // followed by `void openGameMenu()`), so a real IPC failure (permission
    // revoked, window race) must not block the menu from opening. This pins
    // both halves of the contract: the menu opens despite the rejection, and
    // the failure is surfaced via console.warn so the silent no-op is
    // visible in production Tauri. A refactor that awaited the reassert, or
    // swallowed the error without logging, would fail this test.
    let warnSpy: ReturnType<typeof vi.spyOn> | undefined;
    try {
      mocks.currentWindow.isFullscreen.mockResolvedValue(true);
      mocks.currentWindow.setFullscreen.mockRejectedValue(
        new Error("permission revoked"),
      );
      warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      render(GameShellHarness, {
        gameState: state({
          type: "explore",
          presentFeedback: null,
          sublocationId: "main",
          backgroundAssetId: null,
          bgm: null,
          bgs: null,
        }),
        onCloseCase: vi.fn(),
      });

      window.dispatchEvent(escapeKeydown());

      // The reassert was attempted and rejected...
      await vi.waitFor(() => {
        expect(mocks.currentWindow.setFullscreen).toHaveBeenCalledWith(true);
      });

      // ...yet the menu still opened.
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();

      // ...and the rejection was logged with the prefixed diagnostic.
      await vi.waitFor(() => {
        expect(warnSpy).toHaveBeenCalledWith(
          "[GameShell] fullscreen reassert failed:",
          expect.any(Error),
        );
      });
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    } finally {
      warnSpy?.mockRestore();
    }
  });

  it("recovers from a rapid Escape\u2192Escape during the open microtask", async () => {
    const testName =
      "recovers from a rapid Escape\u2192Escape during the open microtask";

    // The first Escape opens the menu (sets gameMenuOpen=true, then awaits
    // tick() before focusing the resume button). The second Escape is
    // dispatched synchronously before that tick() resolves, taking the close
    // path while the open is still pending. The menu must settle closed and
    // remain consistent \u2014 not half-open, and the open's deferred focus()
    // must not target a node that has just been unmounted.
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

      window.dispatchEvent(escapeKeydown());
      window.dispatchEvent(escapeKeydown());

      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      // State stays usable: a fresh Escape reopens the menu.
      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("opens the game menu with Escape during interrogation", async () => {
    const testName = "opens the game menu with Escape during interrogation";

    // The global Escape handler is mode-agnostic, but interrogation coexists
    // with its own keyboard surface (InterrogationView). This pins the
    // contract so a future mode-specific Escape branch can't silently drop
    // the menu from interrogation.
    try {
      const onCloseCase = vi.fn();
      render(GameShellHarness, {
        gameState: state({
          type: "interrogation",
          phaseId: "cross_examination",
          backgroundAssetId: null,
          bgm: null,
          bgs: null,
        }),
        onCloseCase,
      });

      const escape = escapeKeydown();
      const propagated = window.dispatchEvent(escape);

      expect(propagated).toBe(false);
      expect(escape.defaultPrevented).toBe(true);
      expect(
        await screen.findByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /繼續調查/ })).toBeVisible();
      expect(onCloseCase).not.toHaveBeenCalled();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("dismisses on a scrim click but stays open when a click lands inside the panel", async () => {
    const testName =
      "dismisses on a scrim click but stays open when a click lands inside the panel";

    // Backdrop-dismiss is gated on event.target === event.currentTarget on
    // the scrim, replacing the panel's old stopPropagation. Assert both
    // directions so a regression that re-introduced a bubbling close (or one
    // that stopped dismissing entirely) is caught.
    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        menuContent: "click target paragraph",
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );

      // A click inside the panel (non-interactive slot content) must NOT
      // bubble-close via the scrim handler.
      await user.click(screen.getByText("click target paragraph"));
      expect(dialog).toBeInTheDocument();

      // A click on the scrim itself (target === currentTarget) dismisses.
      await user.click(dialog);
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("closes a nested overlay's Escape claim instead of opening the menu", async () => {
    const testName =
      "closes a nested overlay's Escape claim instead of opening the menu";

    // GameShell's Escape handler must defer to the escape-coordinator: when a
    // nested overlay (production: the investigation topic popover) has
    // claimed Escape, the first Escape closes that overlay and must NOT open
    // the game menu. The next Escape opens the menu once the claim is gone.
    // This pins the "close one layer per Escape" contract.
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

      const nestedCloser = vi.fn();
      const releaseNested = claimEscape(nestedCloser);

      window.dispatchEvent(escapeKeydown());

      expect(nestedCloser).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      releaseNested();

      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("still closes the menu first when an overlay claim lingers behind it", async () => {
    const testName =
      "still closes the menu first when an overlay claim lingers behind it";

    // The menu is the topmost layer: Escape while the menu is open must
    // close the menu, not route to an overlay claim sitting behind it. This
    // pins that the `gameMenuOpen` branch is evaluated before the
    // escape-coordinator, so a stale claim can never trap the player out of
    // closing the menu.
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });

      // Open the menu first, while no claim is active.
      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });

      // Simulate a popover whose claim lingers behind the now-open menu.
      const behindCloser = vi.fn();
      claimEscape(behindCloser);

      window.dispatchEvent(escapeKeydown());
      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      // The menu closed; the lingering claim was NOT invoked on this Escape.
      expect(behindCloser).not.toHaveBeenCalled();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("resets the active submenu when the bound open prop is driven false externally", async () => {
    const testName =
      "resets the active submenu when the bound open prop is driven false externally";

    // The $effect that clears `activeMenuPanel` when `open` becomes false
    // is only reachable when a submenu is active at the moment the parent
    // closes the menu externally (production: +page.svelte sets gameMenuOpen
    // false after a dossier reexamine). Without a submenu active, the
    // effect's `activeMenuPanel !== null` guard short-circuits. Pin the
    // submenu-active path so a regression that left the submenu state
    // dangling after an external close is caught.
    try {
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        open: true,
        menuContent: "menu inventory slot",
      });

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      const user = userEvent.setup();
      await user.click(
        within(dialog).getByRole("button", { name: /案件檔案/ }),
      );
      expect(
        await screen.findByRole("dialog", { name: "案件檔案" }),
      ).toBeInTheDocument();

      // Parent drives open=false while the evidence submenu is active.
      rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        open: false,
        menuContent: "menu inventory slot",
      });

      await vi.waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      });

      // Reopen via Escape — the menu must land on the root actions, not the
      // stale evidence submenu. If the $effect failed to clear
      // activeMenuPanel, reopening would show the submenu back button and
      // hide the root actions.
      window.dispatchEvent(escapeKeydown());
      const reopened = await screen.findByRole("dialog", { name: "遊戲選單" });
      expect(
        within(reopened).getByRole("button", { name: /繼續調查/ }),
      ).toBeInTheDocument();
      expect(
        within(reopened).queryByRole("button", { name: /返回選單/ }),
      ).toBeNull();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("disables the close-case button when the disabled prop is set", async () => {
    const testName =
      "disables the close-case button when the disabled prop is set";

    // The close-case button binds `{disabled}`. The default harness passes
    // disabled=false, so the disabled branch is never exercised. Pin it so a
    // regression that dropped the binding (or inverted it) is caught.
    try {
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        onSaveGame: vi.fn(),
        onLoadGame: vi.fn(),
        disabled: true,
        open: true,
      });

      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      const closeCase = within(dialog).getByRole("button", {
        name: "返回標題畫面",
      });
      const saveGame = within(dialog).getByRole("button", {
        name: "儲存遊戲",
      });
      const loadGame = within(dialog).getByRole("button", {
        name: "載入遊戲",
      });
      expect(closeCase).toBeDisabled();
      expect(saveGame).toBeDisabled();
      expect(loadGame).toBeDisabled();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("renders an empty scene submenu when sceneMenuEnabled is set without sceneMenuContent", async () => {
    const testName =
      "renders an empty scene submenu when sceneMenuEnabled is set without sceneMenuContent";

    // The harness sceneMenu snippet guards its content on `{#if
    // sceneMenuContent}`. The truthy branch is covered by the scene-select
    // test; pin the falsy branch so the snippet renders an empty submenu
    // rather than throwing or leaking the back button's slot target.
    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        sceneMenuEnabled: true,
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(dialog).getByRole("button", { name: /場景跳轉/ }),
      );

      expect(
        await screen.findByRole("dialog", { name: "場景跳轉" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /返回選單/ }),
      ).toBeInTheDocument();
      // No harness scene-menu button rendered (sceneMenuContent is null).
      expect(
        within(dialog).queryByRole("button", { name: /scene/ }),
      ).toBeNull();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("hides the Case File entry when caseFileMenuEnabled is false even if the menu snippet is provided", async () => {
    const testName =
      "hides the Case File entry when caseFileMenuEnabled is false even if the menu snippet is provided";

    // The `menu` snippet is always defined in production's +page.svelte, but
    // its body guards CaseFilePanel on shouldShowCaseFile(mode)
    // (false for gameComplete). Without the caseFileMenuEnabled gate the
    // 案件檔案 button would render in every mode and open an empty submenu
    // after completion. Pin that the flag — not snippet presence — controls
    // button visibility, so a regression that dropped the gate is caught.
    try {
      const user = userEvent.setup();
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        // Snippet content IS provided, mirroring production where the snippet
        // is always passed; the gate must still hide the button.
        menuContent: "menu inventory slot",
        caseFileMenuEnabled: false,
      });

      await user.keyboard("{Escape}");
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

      expect(
        within(dialog).queryByRole("button", { name: /案件檔案/ }),
      ).toBeNull();
      // Sibling entries remain available.
      expect(
        within(dialog).getByRole("button", { name: /繼續調查/ }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: /音訊設定/ }),
      ).toBeInTheDocument();
      // The menu slot content must not render either, since the evidence
      // submenu cannot be reached.
      expect(screen.queryByText("menu inventory slot")).toBeNull();
    } catch (error) {
      reportAsyncTestFailure(testName, error);
    }
  });

  it("rejects and acknowledges a disconnected focus origin", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "disconnected trigger";
    document.body.append(trigger);
    trigger.focus();

    // Detach before rendering so the focus origin is disconnected when
    // the request effect runs.
    trigger.remove();

    const onGameMenuRequestHandled = vi.fn();
    render(GameShellHarness, {
      gameState: state(),
      onCloseCase: vi.fn(),
      gameMenuRequest: { id: 1, returnFocusTo: trigger },
      onGameMenuRequestHandled,
    });

    await vi.waitFor(() => {
      expect(onGameMenuRequestHandled).toHaveBeenCalledExactlyOnceWith(1);
    });
    expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
  });

  it("opens the header trigger and restores focus after Resume", async () => {
    const user = userEvent.setup();
    render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });
    const trigger = within(screen.getByRole("banner")).getByRole("button", {
      name: "遊戲選單",
    });
    expect(trigger).toHaveAttribute("data-game-menu-trigger");
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(dialog).getByRole("button", { name: /繼續調查/ }));
    await vi.waitFor(() => expect(trigger).toHaveFocus());
  });

  it("focuses the advance button after Resume while a command is in flight", async () => {
    const user = userEvent.setup();
    render(GameShell, {
      gameState: state(),
      onCloseCase: vi.fn(),
      children: createRawSnippet(() => ({
        render: () =>
          '<button class="advance-button" aria-disabled="true">推進對話</button>',
      })),
    });
    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(dialog).getByRole("button", { name: /繼續調查/ }));
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "推進對話" })).toHaveFocus(),
    );
  });

  it("offers the same header trigger after game completion", () => {
    render(GameShellHarness, {
      gameState: state({ type: "gameComplete", storyCleared: true }),
      onCloseCase: vi.fn(),
    });
    expect(
      within(screen.getByRole("banner")).getByRole("button", {
        name: "遊戲選單",
      }),
    ).toHaveAttribute("data-game-menu-trigger");
  });

  it("does not consume an overlay's Escape claim when the header trigger is clicked", async () => {
    const closer = vi.fn();
    const release = claimEscape(closer);
    try {
      render(GameShellHarness, { gameState: state(), onCloseCase: vi.fn() });
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "遊戲選單" }));
      expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      expect(closer).not.toHaveBeenCalled();
      window.dispatchEvent(escapeKeydown());
      expect(closer).toHaveBeenCalledOnce();
    } finally {
      release();
    }
  });

  it.each(["disabled", "topLayerOpen", "gameplayInert"] as const)(
    "rejects and acknowledges a request while %s, without opening later",
    async (guard) => {
      const trigger = document.createElement("button");
      document.body.append(trigger);
      const onGameMenuRequestHandled = vi.fn();
      try {
        const base = {
          gameState: state(),
          onCloseCase: vi.fn(),
          gameMenuRequest: { id: 17, returnFocusTo: trigger },
          onGameMenuRequestHandled,
        };
        const { rerender } = render(GameShellHarness, {
          ...base,
          [guard]: true,
        });
        await vi.waitFor(() =>
          expect(onGameMenuRequestHandled).toHaveBeenCalledExactlyOnceWith(17),
        );
        await rerender({ ...base, [guard]: false });
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      } finally {
        trigger.remove();
      }
    },
  );

  it.each(["inert", "disabled"] as const)(
    "rejects a %s origin and acknowledges it",
    async (kind) => {
      const parent = document.createElement("div");
      const trigger = document.createElement("button");
      if (kind === "inert") parent.setAttribute("inert", "");
      else trigger.disabled = true;
      parent.append(trigger);
      document.body.append(parent);
      const handled = vi.fn();
      try {
        render(GameShellHarness, {
          gameState: state(),
          onCloseCase: vi.fn(),
          gameMenuRequest: { id: 18, returnFocusTo: trigger },
          onGameMenuRequestHandled: handled,
        });
        await vi.waitFor(() =>
          expect(handled).toHaveBeenCalledExactlyOnceWith(18),
        );
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      } finally {
        parent.remove();
      }
    },
  );

  it.each([false, true])(
    "does not consume an Escape claim for an ordinary or forged request (bypass=%s)",
    async (allowWhileEscapeClaimed) => {
      const trigger = document.createElement("button");
      document.body.append(trigger);
      const closer = vi.fn();
      const release = claimEscape(closer);
      const handled = vi.fn();
      try {
        render(GameShellHarness, {
          gameState: state(),
          onCloseCase: vi.fn(),
          gameMenuRequest: {
            id: 19,
            returnFocusTo: trigger,
            allowWhileEscapeClaimed,
          },
          onGameMenuRequestHandled: handled,
        });
        await vi.waitFor(() =>
          expect(handled).toHaveBeenCalledExactlyOnceWith(19),
        );
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
        expect(closer).not.toHaveBeenCalled();
        window.dispatchEvent(escapeKeydown());
        expect(closer).toHaveBeenCalledOnce();
      } finally {
        release();
        trigger.remove();
      }
    },
  );

  it("does not replay a rejected request after the Escape claim is released", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    const release = claimEscape(vi.fn());
    const handled = vi.fn();
    try {
      const base = {
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: { id: 22, returnFocusTo: trigger },
        onGameMenuRequestHandled: handled,
      };
      const { rerender } = render(GameShellHarness, base);
      await vi.waitFor(() =>
        expect(handled).toHaveBeenCalledExactlyOnceWith(22),
      );
      release();
      await rerender({ ...base, disabled: true });
      await rerender({ ...base, disabled: false });
      expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
    } finally {
      release();
      trigger.remove();
    }
  });

  it("allows the valid Present tray origin through its Escape claim and restores focus", async () => {
    const trigger = document.createElement("button");
    trigger.setAttribute("data-interrogation-game-menu", "");
    document.body.append(trigger);
    const release = claimEscape(vi.fn());
    const handled = vi.fn();
    try {
      render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: {
          id: 20,
          returnFocusTo: trigger,
          allowWhileEscapeClaimed: true,
        },
        onGameMenuRequestHandled: handled,
      });
      const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
      await userEvent
        .setup()
        .click(within(dialog).getByRole("button", { name: /繼續調查/ }));
      await vi.waitFor(() => expect(trigger).toHaveFocus());
      expect(handled).toHaveBeenCalledExactlyOnceWith(20);
    } finally {
      release();
      trigger.remove();
    }
  });

  it.each(["disabled", "topLayerOpen", "gameplayInert"] as const)(
    "does not let Present bypass the %s guard",
    async (guard) => {
      const trigger = document.createElement("button");
      trigger.setAttribute("data-interrogation-game-menu", "");
      document.body.append(trigger);
      const release = claimEscape(vi.fn());
      const handled = vi.fn();
      try {
        render(GameShellHarness, {
          gameState: state(),
          onCloseCase: vi.fn(),
          [guard]: true,
          gameMenuRequest: {
            id: 21,
            returnFocusTo: trigger,
            allowWhileEscapeClaimed: true,
          },
          onGameMenuRequestHandled: handled,
        });
        await vi.waitFor(() =>
          expect(handled).toHaveBeenCalledExactlyOnceWith(21),
        );
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      } finally {
        release();
        trigger.remove();
      }
    },
  );

  it.each(["inert", "disconnected"] as const)(
    "does not allow a %s Present origin to bypass an Escape claim",
    async (kind) => {
      const parent = document.createElement("div");
      const trigger = document.createElement("button");
      trigger.setAttribute("data-interrogation-game-menu", "");
      parent.append(trigger);
      if (kind === "inert") {
        parent.setAttribute("inert", "");
        document.body.append(parent);
      }
      const release = claimEscape(vi.fn());
      const handled = vi.fn();
      try {
        render(GameShellHarness, {
          gameState: state(),
          onCloseCase: vi.fn(),
          gameMenuRequest: {
            id: 23,
            returnFocusTo: trigger,
            allowWhileEscapeClaimed: true,
          },
          onGameMenuRequestHandled: handled,
        });
        await vi.waitFor(() =>
          expect(handled).toHaveBeenCalledExactlyOnceWith(23),
        );
        expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
      } finally {
        release();
        parent.remove();
      }
    },
  );

  it("acknowledges a Present bypass while already open without replacing its focus origin", async () => {
    const origin = document.createElement("button");
    const present = document.createElement("button");
    present.setAttribute("data-interrogation-game-menu", "");
    document.body.append(origin, present);
    origin.focus();
    let release = () => {};
    try {
      const handled = vi.fn();
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });
      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });
      release = claimEscape(vi.fn());
      await rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: {
          id: 24,
          returnFocusTo: present,
          allowWhileEscapeClaimed: true,
        },
        onGameMenuRequestHandled: handled,
      });
      await vi.waitFor(() =>
        expect(handled).toHaveBeenCalledExactlyOnceWith(24),
      );
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: /繼續調查/ }));
      await vi.waitFor(() => expect(origin).toHaveFocus());
    } finally {
      release();
      origin.remove();
      present.remove();
    }
  });

  it("does not update the focus origin when a game menu request arrives while the menu is already open with a null focus origin", async () => {
    // When the menu is already open and a new request supplies a null
    // focus origin, openGameMenu's `else if (suppliedFocusOrigin)` guard
    // is false, so previouslyFocusedElement is not updated. Closing the
    // menu must restore focus to the original trigger, not null.
    const firstTrigger = document.createElement("button");
    firstTrigger.textContent = "first trigger";
    document.body.append(firstTrigger);
    firstTrigger.focus();

    try {
      const { rerender } = render(GameShellHarness, {
        gameState: state(),
        onCloseCase: vi.fn(),
      });

      // Open the menu via Escape — openGameMenu() captures firstTrigger
      // as previouslyFocusedElement (document.activeElement at the time).
      window.dispatchEvent(escapeKeydown());
      await screen.findByRole("dialog", { name: "遊戲選單" });

      // Send a game menu request with null returnFocusTo while menu is
      // open. The `else if (suppliedFocusOrigin)` guard is false
      // (suppliedFocusOrigin is null), so previouslyFocusedElement stays
      // firstTrigger.
      rerender({
        gameState: state(),
        onCloseCase: vi.fn(),
        gameMenuRequest: { id: 1, returnFocusTo: null },
        onGameMenuRequestHandled: vi.fn(),
      });

      // Close the menu — focus must go to the original trigger.
      const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: /繼續調查/ }));

      await vi.waitFor(() => {
        expect(firstTrigger).toHaveFocus();
      });
    } finally {
      firstTrigger.remove();
    }
  });
});
