import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import type {
  GameStateView,
  PendingAcquisitionView,
  SceneNavigationIndex,
} from "$lib/state/types";
import type {
  SaveBrowserOpenResultView,
  SaveSlotStatusView,
} from "$lib/persistence/types";
import { neutralEvidenceRecordView } from "$lib/state/test-fixtures";
import {
  advanceDialogue,
  gameState,
  presentationState,
} from "$lib/state/game-client.svelte";
import { acquisitionController } from "$lib/state/acquisition-controller.svelte";
import { persistenceStore } from "$lib/persistence/persistence-store.svelte";
import {
  STORY_CLEARED_STORAGE_KEY,
  __resetStoryClearanceWarningLatches,
} from "$lib/state/story-clearance";
import { gameplayThumbnailCapture } from "$lib/persistence/thumbnail-capture";
import Page from "./+page.svelte";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  saveNameSummary: vi.fn(),
  saveConfirmationSummary: vi.fn(),
  audioPreferences: {
    muted: false,
    bgmVolume: 0.5,
    bgsVolume: 0.5,
    sfxVolume: 0.5,
    voiceVolume: 0.9,
    voiceEnabled: true,
  },
  updateAudioPreferences: vi.fn(),
  playGameplaySfxEvent: vi.fn(),
  syncGameplayAudioMode: vi.fn(),
  syncMainMenuAudio: vi.fn(),
  suspendGameplayAudio: vi.fn(),
  preloadKnownGameplaySfx: vi.fn(),
  retryLockedGameplayAudio: vi.fn(),
  disposeGameplayAudio: vi.fn(),
  playDialogueVoice: vi.fn(() => 0),
  stopDialogueVoice: vi.fn(),
  // Benign default: no opening source resolved unless a test overrides it.
  resolveOpeningUrl: vi.fn(
    async (_chapterId: string): Promise<string | null> => null,
  ),
  openingSeen: false,
  shouldAutoPlay: vi.fn(),
  markOpeningSeen: vi.fn(),
  // Observed through the ChapterOpening module wrapper below: whether the
  // page ever calls the player's finish() export (an idle call is a no-op,
  // invisible in media events).
  playerFinish: vi.fn(),
  currentWindow: {
    close: vi.fn(),
    isFullscreen: vi.fn(),
    setFullscreen: vi.fn(),
  },
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => mocks.currentWindow,
}));

vi.mock("$lib/audio/gameplay-audio-runtime.svelte", () => ({
  audioPreferences: mocks.audioPreferences,
  updateAudioPreferences: mocks.updateAudioPreferences,
  playGameplaySfxEvent: mocks.playGameplaySfxEvent,
  syncGameplayAudioMode: mocks.syncGameplayAudioMode,
  syncMainMenuAudio: mocks.syncMainMenuAudio,
  suspendGameplayAudio: mocks.suspendGameplayAudio,
  preloadKnownGameplaySfx: mocks.preloadKnownGameplaySfx,
  retryLockedGameplayAudio: mocks.retryLockedGameplayAudio,
  disposeGameplayAudio: mocks.disposeGameplayAudio,
  playDialogueVoice: mocks.playDialogueVoice,
  stopDialogueVoice: mocks.stopDialogueVoice,
}));

vi.mock("$lib/opening/opening", () => ({
  OPENING_CHAPTERS: ["chapter_1"],
  resolveOpeningUrl: mocks.resolveOpeningUrl,
  isOpeningChapter: (chapterId: string) => chapterId === "chapter_1",
  markOpeningSeen: mocks.markOpeningSeen,
  shouldAutoPlay: mocks.shouldAutoPlay,
}));

vi.mock("$lib/components/SaveNameDialog.svelte", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("$lib/components/SaveNameDialog.svelte")
    >();
  const Actual = actual.default as unknown as (
    anchor: Node,
    props: Record<string, unknown>,
  ) => unknown;
  return {
    ...actual,
    default: (anchor: Node, props: Record<string, unknown>) => {
      mocks.saveNameSummary(props.currentSummary);
      return Actual(anchor, props);
    },
  };
});

vi.mock(
  "$lib/components/SaveConfirmationDialog.svelte",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("$lib/components/SaveConfirmationDialog.svelte")
      >();
    const Actual = actual.default as unknown as (
      anchor: Node,
      props: Record<string, unknown>,
    ) => unknown;
    return {
      ...actual,
      default: (anchor: Node, props: Record<string, unknown>) => {
        if (props.kind === "overwrite") {
          mocks.saveConfirmationSummary(props.currentSummary);
        }
        return Actual(anchor, props);
      },
    };
  },
);

// Wraps the mounted player's finish() export so tests can observe whether
// the page calls it at all — an idle finish() is a no-op, so neither media
// events nor seen writes would reveal the call.
vi.mock("$lib/components/ChapterOpening.svelte", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("$lib/components/ChapterOpening.svelte")
    >();
  const Actual = actual.default as unknown as (
    anchor: Node,
    props: Record<string, unknown>,
  ) => Record<string, unknown>;
  return {
    ...actual,
    default: (anchor: Node, props: Record<string, unknown>) => {
      const instance = Actual(anchor, props);
      const originalFinish = instance.finish as (...args: unknown[]) => unknown;
      // Dev-mode Svelte exposes exports as getters; a configurable
      // redefinition covers both that and the plain prod property.
      Object.defineProperty(instance, "finish", {
        configurable: true,
        get:
          () =>
          (...args: unknown[]) => {
            mocks.playerFinish();
            return originalFinish.apply(instance, args);
          },
      });
      return instance;
    },
  };
});

beforeEach(() => {
  acquisitionController.clear();
});

afterEach(() => {
  acquisitionController.clear();
});

function currentState(): GameStateView {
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
      title: "序章",
      summary: "",
      index: 0,
      total: 1,
    },
    mode: {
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
    inventory: { evidence: [], statements: [] },
    story: { facts: [], questions: [], objectives: [], authorizations: [] },
    dialogueHistory: [],
    pendingAcquisition: null,
  };
}

function seedGameState() {
  gameState.value = currentState();
  gameState.error = null;
  gameState.loading = false;
  gameState.inFlight = false;
}

function interrogationPresentationState(): GameStateView {
  const state = currentState();
  state.scene = {
    kind: "interrogation",
    id: "interrogation_1",
    title: "訊問",
    summary: "",
    index: 0,
    total: 1,
    currentPhaseId: "phase_1",
    visiblePhases: [
      {
        id: "phase_1",
        label: "第一階段",
        subject: {
          id: "subject_1",
          name: "證人",
          role: "證人",
          bio: "",
          portrait: null,
        },
        questions: [{ id: "q_1", label: "問題一", broken: false }],
        crossExam: null,
        canComplete: false,
      },
    ],
  };
  state.mode = {
    type: "interrogation",
    phaseId: "phase_1",
    backgroundAssetId: "background.interrogation_room",
    bgm: null,
    bgs: null,
  };
  return state;
}

function interrogationDialogueState(): GameStateView {
  const state = interrogationPresentationState();
  if (state.scene.kind !== "interrogation") {
    throw new Error("interrogation scene fixture expected");
  }

  const speakerPortrait = {
    characterId: "soma_ritsu",
    expression: "focused",
    assetId: "portrait.soma_ritsu.focused",
  };
  state.scene = {
    ...state.scene,
    visiblePhases: state.scene.visiblePhases.map((phase) => ({
      ...phase,
      subject: {
        ...phase.subject,
        portrait: {
          characterId: "miyake_sota",
          expression: "standard",
          assetId: "portrait.miyake_sota.standard",
        },
      },
      crossExam: {
        questionId: "q_1",
        lineId: "line_1",
        lineLabel: "證言一",
        lineContent: [{ kind: "line", speaker: "相馬律", text: "請回答。" }],
        lineIndex: 0,
        lineTotal: 2,
        presenting: false,
      },
    })),
  };
  state.mode = {
    type: "dialogue",
    promptFeedback: null,
    current: {
      kind: "line",
      speaker: "相馬律",
      text: "請回答。",
      portrait: speakerPortrait,
    },
    queueRemaining: 0,
    sceneTag: "訊問室",
    queueToken: { sceneId: "interrogation_1", queueGen: 1, cursor: 0 },
    crossExamLineId: "line_1",
    backgroundAssetId: "background.interrogation_room",
    bgm: null,
    bgs: null,
  };
  return state;
}

function interrogationMenuState(): GameStateView {
  const state = interrogationPresentationState();
  state.inventory = {
    evidence: [
      neutralEvidenceRecordView({
        id: "evidence_1",
        name: "咖啡收據",
        description: "收據上的時間被圈起。",
        details: "",
        imageAssetId: null,
        onReexamine: null,
        collectedInChapterId: "chapter_1",
        collectedInSceneId: "interrogation_1",
      }),
      neutralEvidenceRecordView({
        id: "evidence_2",
        name: "錄音筆",
        description: "錄音筆裡有一段未公開的錄音。",
        details: "",
        imageAssetId: null,
        onReexamine: null,
        collectedInChapterId: "chapter_1",
        collectedInSceneId: "interrogation_1",
      }),
    ],
    statements: [],
  };
  return state;
}

function gameCompleteState(storyCleared = true): GameStateView {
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
      title: "序章",
      summary: "",
      index: 0,
      total: 1,
    },
    mode: { type: "gameComplete", storyCleared },
    inventory: { evidence: [], statements: [] },
    story: { facts: [], questions: [], objectives: [], authorizations: [] },
    dialogueHistory: [],
    pendingAcquisition: null,
  };
}

function jumpedState(): GameStateView {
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
      id: "scene_2",
      title: "第二場景",
      summary: "",
      index: 1,
      total: 2,
    },
    mode: {
      type: "dialogue",
      promptFeedback: null,
      crossExamLineId: null,
      current: { kind: "action", text: "幕開" },
      queueRemaining: 0,
      sceneTag: null,
      queueToken: { sceneId: "scene_2", queueGen: 1, cursor: 0 },
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
    },
    inventory: { evidence: [], statements: [] },
    story: { facts: [], questions: [], objectives: [], authorizations: [] },
    dialogueHistory: [],
    pendingAcquisition: null,
  };
}

const sceneNavigationIndex: SceneNavigationIndex = {
  chapters: [
    {
      id: "chapter_1",
      title: "第一章",
      index: 0,
      scenes: [{ id: "scene_2", title: "第二場景", type: "linear", index: 1 }],
    },
  ],
};

const acquiredEvidence: PendingAcquisitionView = {
  id: "event-evidence",
  recordKind: "evidence",
  recordId: "receipt",
  title: "咖啡收據",
  description: "收據上的時間被圈起。",
  details: "",
  imageAssetId: null,
  createdByCommandId: 7,
  ordinal: 0,
};

function titleDiscovery(
  firstStatus: SaveSlotStatusView = { type: "empty" },
): SaveBrowserOpenResultView {
  return {
    browser: {
      discovery: { type: "available" },
      slots: Array.from({ length: 8 }, (_, index) => ({
        reference:
          index < 5
            ? ({ type: "auto", slot: index + 1 } as const)
            : ({ type: "manual", slot: index - 4 } as const),
        modifiedAt: index === 0 ? "2026-07-27T12:00:00Z" : null,
        status: index === 0 ? firstStatus : ({ type: "empty" } as const),
      })),
    },
    continueCandidate:
      firstStatus.type === "empty" ? null : { type: "auto", slot: 1 },
    preflight: { type: "ready" },
  };
}

function validSlotStatus(saveId: string): SaveSlotStatusView {
  return {
    type: "valid",
    metadata: {
      saveId,
      saveType: "manual",
      schemaVersion: 2,
      contentRevision: "revision",
      savedAt: "2026-07-27T12:00:00Z",
      displayName: "新的存檔",
      thumbnail: { type: "unavailable", reason: "missing" },
      summary: {
        chapterId: "chapter_1",
        chapterTitle: "雨夜的第一份證詞",
        chapterSummary: null,
        sceneId: "scene_1",
        sceneTitle: "序章",
        sceneSummary: null,
        activePrimaryObjectiveId: null,
        activePrimaryObjectiveLabel: null,
        activePrimaryObjectiveSummary: null,
      },
    },
  };
}

function stubInvokeForSceneNavigation() {
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "list_scenes") return sceneNavigationIndex;
    if (command === "jump_to_scene") {
      return {
        state: jumpedState(),
        thumbnailCapture: null,
      };
    }
    return {};
  });
}

function stubAcquisitionAcknowledgement() {
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === "acknowledge_acquisition_event") {
      return {
        state: currentState(),
        thumbnailCapture: null,
      };
    }
    return {};
  });
}

// MainMenu installs its window keydown listeners and 1.5 s auto-focus timer
// only when its weather canvas provides a 2D context; jsdom returns null.
// Used with the title describe's canvasGetContextSpy to exercise that code.
function minimalWeatherCanvasContext(): object {
  return {
    createLinearGradient: () => ({ addColorStop: () => {} }),
    setTransform: () => {},
    scale: () => {},
    clearRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
  };
}

describe("+page title persistence flows", () => {
  let canvasGetContextSpy: MockInstance<
    typeof HTMLCanvasElement.prototype.getContext
  >;

  beforeEach(() => {
    canvasGetContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
    mocks.invoke.mockReset();
    mocks.syncGameplayAudioMode.mockReset();
    mocks.syncMainMenuAudio.mockReset();
    mocks.disposeGameplayAudio.mockReset();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  afterEach(() => {
    cleanup();
    canvasGetContextSpy.mockRestore();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("owns the title BGM only until gameplay starts", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "start_game") {
        return { state: currentState(), thumbnailCapture: null };
      }
      return {};
    });

    render(Page);

    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    expect(mocks.syncGameplayAudioMode).not.toHaveBeenCalled();

    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));

    await waitFor(() =>
      expect(mocks.syncGameplayAudioMode).toHaveBeenCalledTimes(1),
    );
    expect(mocks.disposeGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.disposeGameplayAudio.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.syncGameplayAudioMode.mock.invocationCallOrder[0]!,
    );
  });

  it("asks before New Game when a save exists and starts only on confirm", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        return titleDiscovery(validSlotStatus("save-1"));
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "start_game") {
        return { state: currentState(), thumbnailCapture: null };
      }
      return {};
    });
    const startCalls = () =>
      mocks.invoke.mock.calls.filter(([command]) => command === "start_game")
        .length;

    render(Page);
    const newGame = await screen.findByRole("button", { name: "開始新遊戲" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "繼續遊戲" })).toBeEnabled(),
    );

    await user.click(newGame);
    let dialog = screen.getByRole("dialog", { name: "開始新遊戲" });
    expect(dialog).toHaveTextContent("手動存檔會保留");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(newGame).toHaveFocus());
    expect(screen.queryByRole("dialog", { name: "開始新遊戲" })).toBeNull();
    expect(startCalls()).toBe(0);

    await user.click(newGame);
    dialog = screen.getByRole("dialog", { name: "開始新遊戲" });
    await user.click(within(dialog).getByRole("button", { name: "確認開始" }));
    await waitFor(() => expect(startCalls()).toBe(1));
  });

  it("asks before New Game while the save list is still loading", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return new Promise(() => {});
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(screen.getByRole("button", { name: "開始新遊戲" }));

    expect(
      screen.getByRole("dialog", { name: "開始新遊戲" }),
    ).toBeInTheDocument();
    expect(
      mocks.invoke.mock.calls.some(([command]) => command === "start_game"),
    ).toBe(false);
  });

  it("asks before New Game when the save list could not be loaded", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        throw { code: "saveDiscoveryUnavailable", message: "無法讀取存檔" };
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await screen.findByText("無法讀取存檔");
    await user.click(screen.getByRole("button", { name: "開始新遊戲" }));

    expect(
      screen.getByRole("dialog", { name: "開始新遊戲" }),
    ).toBeInTheDocument();
    expect(
      mocks.invoke.mock.calls.some(([command]) => command === "start_game"),
    ).toBe(false);
  });

  it("discovers saves on title and disables Continue and Load for eight empty slots", async () => {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);

    expect(screen.getByRole("status")).toHaveTextContent("讀取存檔中…");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "繼續遊戲" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "載入遊戲" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "開始新遊戲" })).toBeEnabled();
    });
    expect(
      mocks.invoke.mock.calls.some(([command]) => command === "list_saves"),
    ).toBe(true);
  });

  it("requires a second confirmation and preserves the exact token before starting without persistence", async () => {
    const user = userEvent.setup();
    const unavailable: SaveBrowserOpenResultView = {
      browser: {
        discovery: {
          type: "unavailable",
          diagnostic: {
            code: "saveDiscoveryUnavailable",
            message: "無法建立存檔目錄",
          },
        },
        slots: [],
      },
      continueCandidate: null,
      preflight: { type: "ready" },
    };
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return unavailable;
        if (command === "get_persistence_status") {
          return {
            type: "degraded",
            diagnostic:
              unavailable.browser.discovery.type === "unavailable"
                ? unavailable.browser.discovery.diagnostic
                : null,
          };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        if (command === "start_game") {
          throw {
            code: "persistenceUnavailable",
            message: "無法儲存新遊戲",
            failureToken: "new-game-token",
          };
        }
        if (command === "start_game_without_saving") {
          expect(args as Record<string, unknown>).toEqual({
            failureToken: "new-game-token",
          });
          return {
            state: currentState(),
            thumbnailCapture: null,
          };
        }
        return {};
      },
    );

    render(Page);
    await screen.findByText("無法建立存檔目錄");
    await user.click(screen.getByRole("button", { name: "開始新遊戲" }));
    await user.click(screen.getByRole("button", { name: "確認開始" }));

    const firstWarning = await screen.findByRole("dialog", {
      name: "無法儲存新遊戲",
    });
    expect(
      within(firstWarning).getByRole("button", { name: "不儲存並開始遊戲" }),
    ).toBeInTheDocument();
    expect(gameState.value).toBeNull();

    await user.click(
      within(firstWarning).getByRole("button", {
        name: "不儲存並開始遊戲",
      }),
    );
    const confirmation = await screen.findByRole("dialog", {
      name: "確認不儲存並開始遊戲",
    });
    await user.click(
      within(confirmation).getByRole("button", {
        name: "不儲存並開始遊戲",
      }),
    );

    await waitFor(() => expect(gameState.value).not.toBeNull());
  });

  it("cancels a new-game challenge before dismissing it and remains blocking when cancellation fails", async () => {
    const user = userEvent.setup();
    const cancelBodies: Record<string, unknown>[] = [];
    let cancelAttempts = 0;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return titleDiscovery();
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        if (command === "start_game") {
          throw {
            code: "saveWriteFailed",
            message: "無法儲存新遊戲",
            failureToken: "new-game-cancel-token",
          };
        }
        if (command === "cancel_persistence_failure") {
          cancelBodies.push(args as Record<string, unknown>);
          cancelAttempts += 1;
          if (cancelAttempts === 1) {
            throw {
              code: "persistenceUnavailable",
              message: "暫時無法取消",
            };
          }
          return null;
        }
        return {};
      },
    );

    render(Page);
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));
    let failure = await screen.findByRole("dialog", {
      name: "無法儲存新遊戲",
    });
    await user.click(within(failure).getByRole("button", { name: "取消" }));

    await waitFor(() => expect(cancelBodies).toHaveLength(1));
    failure = screen.getByRole("dialog", { name: "無法儲存新遊戲" });
    expect(within(failure).getByRole("alert")).toHaveTextContent(
      "暫時無法取消",
    );

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(cancelBodies).toHaveLength(2);
      expect(
        screen.queryByRole("dialog", { name: "無法儲存新遊戲" }),
      ).not.toBeInTheDocument();
    });
    expect(cancelBodies).toEqual([
      { failureToken: "new-game-cancel-token" },
      { failureToken: "new-game-cancel-token" },
    ]);
  });

  it("does not start a retry while the new-game cancellation is still running", async () => {
    const user = userEvent.setup();
    let startCalls = 0;
    let cancelStarted = false;
    let resolveCancel!: () => void;
    const cancelInFlight = new Promise<void>((resolve) => {
      resolveCancel = resolve;
    });
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "start_game") {
        startCalls += 1;
        throw {
          code: "saveWriteFailed",
          message: "無法儲存新遊戲",
          failureToken: "new-game-cancel-race-token",
        };
      }
      if (command === "cancel_persistence_failure") {
        cancelStarted = true;
        await cancelInFlight;
        return null;
      }
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));
    const failure = await screen.findByRole("dialog", {
      name: "無法儲存新遊戲",
    });

    // Click both buttons in the same task as the race: even before the
    // disabled state reaches the DOM, the persistence helper must refuse the
    // overlapping start. fireEvent (not userEvent) keeps that ordering.
    fireEvent.click(within(failure).getByRole("button", { name: "取消" }));
    fireEvent.click(within(failure).getByRole("button", { name: "重試" }));
    expect(startCalls).toBe(1);

    await waitFor(() => expect(cancelStarted).toBe(true));
    await waitFor(() =>
      expect(
        within(failure).getByRole("button", { name: "重試" }),
      ).toBeDisabled(),
    );

    resolveCancel();
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "無法儲存新遊戲" }),
      ).not.toBeInTheDocument(),
    );
    expect(startCalls).toBe(1);
  });

  it("does not carry a failed New Game cancellation alert into a later Return recovery", async () => {
    const user = userEvent.setup();
    let startAttempts = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "list_scenes") {
        return sceneNavigationIndex;
      }
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "start_game") {
        startAttempts += 1;
        if (startAttempts === 1) {
          throw {
            code: "saveWriteFailed",
            message: "無法儲存新遊戲",
            failureToken: "new-alert-token",
          };
        }
        return {
          state: currentState(),
          thumbnailCapture: null,
        };
      }
      if (command === "cancel_persistence_failure") {
        throw {
          code: "persistenceUnavailable",
          message: "這是上一個取消錯誤",
        };
      }
      if (command === "return_to_title") {
        throw {
          code: "saveWriteFailed",
          message: "返回標題前無法儲存",
          failureToken: "return-alert-token",
        };
      }
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));
    let failure = await screen.findByRole("dialog", {
      name: "無法儲存新遊戲",
    });
    await user.click(within(failure).getByRole("button", { name: "取消" }));
    expect(await within(failure).findByRole("alert")).toHaveTextContent(
      "這是上一個取消錯誤",
    );
    await user.click(within(failure).getByRole("button", { name: "重試" }));
    await waitFor(() => expect(gameState.value).not.toBeNull());

    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(menu).getByRole("button", { name: "返回標題畫面" }),
    );
    failure = await screen.findByRole("dialog", {
      name: "無法返回標題畫面",
    });

    expect(within(failure).queryByRole("alert")).not.toBeInTheDocument();
    expect(failure).toHaveTextContent("返回標題前無法儲存");
  });

  it("refreshes after a failed Continue and opens Load at Rust's new candidate", async () => {
    const user = userEvent.setup();
    const invalid = titleDiscovery({
      type: "invalid",
      metadata: null,
      diagnostic: { code: "saveCorrupt", message: "最新存檔已損毀" },
    });
    const refreshed = titleDiscovery();
    refreshed.browser.slots[6] = {
      reference: { type: "manual", slot: 2 },
      modifiedAt: "2026-07-27T13:00:00Z",
      status: validSlotStatus("new-save"),
    };
    refreshed.continueCandidate = { type: "manual", slot: 2 };
    let listCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        listCalls += 1;
        return listCalls === 1 ? invalid : refreshed;
      }
      if (command === "continue_game") {
        throw {
          code: "saveCorrupt",
          message: "最新存檔已損毀",
        };
      }
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    const continueButton = await screen.findByRole("button", {
      name: "繼續遊戲",
    });
    await waitFor(() => expect(continueButton).toBeEnabled());
    await user.click(continueButton);

    const diagnostic = await screen.findByRole("dialog", {
      name: "無法繼續遊戲",
    });
    expect(diagnostic).toHaveTextContent("最新存檔已損毀");
    await user.click(
      within(diagnostic).getByRole("button", { name: "載入遊戲" }),
    );

    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    expect(listCalls).toBe(2);
    const current = browser.querySelector(
      '[data-slot-type="manual"][data-slot-number="2"]',
    );
    expect(current).toHaveTextContent("最新");
    expect(current).toHaveClass("selected");
  });

  it("loads a valid title slot directly with its observed save ID", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("title-load-id"));
    let loadArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return discovery;
        if (command === "load_save") {
          loadArgs = args as Record<string, unknown>;
          return {
            state: jumpedState(),
            thumbnailCapture: null,
          };
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        return {};
      },
    );

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const autoOne = browser.querySelector(
      '[data-slot-type="auto"][data-slot-number="1"]',
    )!;
    await user.click(
      within(autoOne as HTMLElement).getByRole("button", {
        name: "載入自動存檔 1",
      }),
    );

    await waitFor(() => expect(loadArgs).not.toBeNull());
    expect(loadArgs).toEqual({
      reference: { type: "auto", slot: 1 },
      observedSaveId: "title-load-id",
    });
    expect(gameState.value?.scene.id).toBe("scene_2");
    expect(screen.queryByRole("region", { name: "存檔瀏覽器" })).toBeNull();
  });

  it("single-flights a double title Load before the first IPC settles", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("title-load-id"));
    let resolveLoad!: (response: unknown) => void;
    const delayedLoad = new Promise<unknown>((resolve) => {
      resolveLoad = resolve;
    });
    let loadCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "load_save") {
        loadCalls += 1;
        return delayedLoad;
      }
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") {
        return { type: "idle" };
      }
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const load = within(
      browser.querySelector(
        '[data-slot-type="auto"][data-slot-number="1"]',
      ) as HTMLElement,
    ).getByRole("button", { name: "載入自動存檔 1" });

    await fireEvent.click(load);
    await fireEvent.click(load);

    expect(loadCalls).toBe(1);
    expect(screen.queryByRole("dialog", { name: "載入失敗" })).toBeNull();
    resolveLoad({ state: jumpedState(), thumbnailCapture: null });
    await waitFor(() => expect(gameState.value?.scene.id).toBe("scene_2"));
    expect(screen.queryByRole("dialog", { name: "載入失敗" })).toBeNull();
  });

  it("closes the title browser from the real window Escape handler and restores Load focus", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("title-load-id"));
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    const load = await screen.findByRole("button", { name: "載入遊戲" });
    await user.click(load);
    expect(
      await screen.findByRole("region", { name: "存檔瀏覽器" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "存檔瀏覽器" }),
      ).not.toBeInTheDocument();
      expect(load).toHaveFocus();
    });
  });

  // HPA-830 red regression: the confirmation dialog must autofocus 取消 so a
  // double Return cancels instead of deleting, and cancelling must restore
  // focus to the remounted delete button of the same slot (the captured
  // opener element is stale once the dialog unmounts the browser list).
  it("keeps a double Return on a title delete confirmation cancelling instead of deleting", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery();
    discovery.browser.slots[5] = {
      reference: { type: "manual", slot: 1 },
      modifiedAt: "2026-07-27T12:00:01Z",
      status: validSlotStatus("title-delete-target"),
    };
    let deleteSaveCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "delete_save") {
        deleteSaveCalls += 1;
        return titleDiscovery();
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const deleteButton = within(browser).getByRole("button", {
      name: "刪除手動存檔 1",
    });
    deleteButton.focus();

    await user.keyboard("{Enter}{Enter}");

    // Either branch (cancel or accidental confirm) closes the confirmation
    // layer; wait so the delete pipeline has fully settled before asserting
    // it never started.
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "刪除手動存檔 1" }),
      ).not.toBeInTheDocument();
    });
    expect(deleteSaveCalls).toBe(0);
    expect(
      screen.getByRole("region", { name: "存檔瀏覽器" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      const restored = screen.getByRole("region", { name: "存檔瀏覽器" });
      const restoredDelete = restored.querySelector<HTMLElement>(
        '[data-slot-type="manual"][data-slot-number="1"] .delete',
      );
      expect(restoredDelete).toBe(document.activeElement);
      // The restored button must be the remounted one, not the stale captured
      // opener from before the dialog unmounted the browser list.
      expect(restoredDelete).not.toBe(deleteButton);
    });
  });

  // HPA-830: a freshly opened browser must have one predictable focus owner
  // — the SaveBrowser's own 返回 button, resolved through the scoped
  // browserBackLocator (never a same-named button behind the overlay).
  it("focuses the archive browser's own 返回 button when the browser opens", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("initial-focus-id"));
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const back = within(browser).getByRole("button", { name: "返回" });

    await waitFor(() => expect(back).toHaveFocus());
    expect(document.activeElement).toBe(back);
  });

  // HPA-830: after a successful deletion the browser is re-created with a
  // fresh controller stack, so the stale opener locators of the closed
  // confirmation are gone; the new controller's initialFocus owns focus.
  it("focuses the reopened browser's 返回 button after a successful title delete", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery();
    discovery.browser.slots[5] = {
      reference: { type: "manual", slot: 1 },
      modifiedAt: "2026-07-27T12:00:01Z",
      status: validSlotStatus("title-delete-success"),
    };
    let deleteSaveCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "delete_save") {
        deleteSaveCalls += 1;
        return titleDiscovery();
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "刪除手動存檔 1" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "刪除手動存檔 1",
    });
    await user.click(within(dialog).getByRole("button", { name: "確認刪除" }));

    await waitFor(() => expect(deleteSaveCalls).toBe(1));
    const reopened = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const back = within(reopened).getByRole("button", { name: "返回" });
    await waitFor(() => expect(back).toHaveFocus());
  });

  // HPA-830: the covered menu must expose inert and its own early-return
  // guard so ArrowDown is not hijacked from the archive overlay — the guard
  // is MainMenu's own inert prop, never event.target.closest('[inert]')
  // (null here: the overlay is the menu's sibling).
  it("keeps the main menu inert and its ArrowDown idle while the archive overlay is open", async () => {
    canvasGetContextSpy.mockReturnValue(
      minimalWeatherCanvasContext() as unknown as CanvasRenderingContext2D,
    );
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("inert-menu-id"));
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const back = within(browser).getByRole("button", { name: "返回" });

    // jsdom does not reflect the inert property to the attribute; assert the
    // IDL property like GameShell.test.ts does.
    expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(true);
    await waitFor(() => expect(back).toHaveFocus());
    const down = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      cancelable: true,
    });
    window.dispatchEvent(down);

    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(back);
  });

  // Companion guard: with no overlay open, MainMenu keeps its ArrowDown
  // card navigation (the inert early-return must not be permanently on).
  it("still drives main-menu card navigation with ArrowDown when no overlay is open", async () => {
    canvasGetContextSpy.mockReturnValue(
      minimalWeatherCanvasContext() as unknown as CanvasRenderingContext2D,
    );
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await screen.findByRole("button", { name: "開始新遊戲" });

    const down = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      cancelable: true,
    });
    window.dispatchEvent(down);

    expect(down.defaultPrevented).toBe(true);
    expect(screen.getByRole("button", { name: /結束偵查/ })).toHaveFocus();
  });

  it("retries the title slot the player selected instead of the initial Continue candidate", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery(validSlotStatus("candidate-save-id"));
    discovery.browser.slots[6] = {
      reference: { type: "manual", slot: 2 },
      modifiedAt: "2026-07-27T13:00:00Z",
      status: validSlotStatus("selected-save-id"),
    };
    const loadArgs: Record<string, unknown>[] = [];
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return discovery;
        if (command === "load_save") {
          loadArgs.push(args as Record<string, unknown>);
          throw {
            code: "saveReadFailed",
            message: "選取的存檔暫時無法載入",
          };
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        return {};
      },
    );

    render(Page);
    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 2" }),
    );
    const failure = await screen.findByRole("dialog", { name: "載入失敗" });
    await user.click(within(failure).getByRole("button", { name: "重試" }));

    await waitFor(() => expect(loadArgs).toHaveLength(2));
    expect(loadArgs).toEqual([
      {
        reference: { type: "manual", slot: 2 },
        observedSaveId: "selected-save-id",
      },
      {
        reference: { type: "manual", slot: 2 },
        observedSaveId: "selected-save-id",
      },
    ]);
  });

  it("keeps the title menu inert and idle behind continue failure dialogs", async () => {
    canvasGetContextSpy.mockReturnValue(
      minimalWeatherCanvasContext() as unknown as CanvasRenderingContext2D,
    );
    const user = userEvent.setup();
    const discovery = titleDiscovery({
      type: "invalid",
      metadata: null,
      diagnostic: { code: "saveCorrupt", message: "存檔損毀" },
    });
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "continue_game") {
        throw { code: "saveCorrupt", message: "無法讀取最新存檔" };
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "繼續遊戲" }));
    const dialog = await screen.findByRole("dialog", { name: "無法繼續遊戲" });
    const retry = within(dialog).getByRole("button", { name: "重試" });
    await waitFor(() => expect(retry).toHaveFocus());

    expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(true);
    const down = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      cancelable: true,
    });
    window.dispatchEvent(down);

    expect(down.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(retry);
  });

  it("keeps the title save archive visible while retrying and returns focus to 返回", async () => {
    const user = userEvent.setup();
    const initial = titleDiscovery({
      type: "invalid",
      metadata: null,
      diagnostic: { code: "saveCorrupt", message: "存檔損毀" },
    });
    const recovered = titleDiscovery(validSlotStatus("recovered-save-id"));
    let listCalls = 0;
    let resolveRetry!: (value: SaveBrowserOpenResultView) => void;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        listCalls += 1;
        if (listCalls === 1) return initial;
        if (listCalls === 2) {
          throw {
            code: "saveDiscoveryUnavailable",
            message: "存檔目錄暫時無法存取",
          };
        }
        return await new Promise<SaveBrowserOpenResultView>((resolve) => {
          resolveRetry = resolve;
        });
      }
      if (command === "continue_game") {
        throw { code: "saveCorrupt", message: "無法讀取最新存檔" };
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.click(await screen.findByRole("button", { name: "繼續遊戲" }));
    const failure = await screen.findByRole("dialog", { name: "無法繼續遊戲" });
    await user.click(within(failure).getByRole("button", { name: "載入遊戲" }));

    const browser = await screen.findByRole("region", { name: "存檔瀏覽器" });
    const retry = within(browser).getByRole("button", { name: "重試" });
    await user.click(retry);

    // During loading, the archive remains mounted with 返回 focusable.
    const loadingBrowser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const back = within(loadingBrowser).getByRole("button", { name: "返回" });
    expect(within(loadingBrowser).getByRole("status")).toHaveTextContent(
      "讀取存檔中…",
    );
    await waitFor(() => expect(back).toHaveFocus());

    resolveRetry(recovered);
    await waitFor(() =>
      expect(
        within(loadingBrowser).queryByRole("status"),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        within(loadingBrowser).getByRole("button", { name: "返回" }),
      ).toHaveFocus(),
    );
  });
});

describe("+page acquisition popup integration", () => {
  let canvasGetContextSpy: MockInstance<
    typeof HTMLCanvasElement.prototype.getContext
  >;

  beforeEach(() => {
    canvasGetContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
    mocks.invoke.mockReset();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    canvasGetContextSpy.mockRestore();
    acquisitionController.clear();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("inerts gameplay and restores focus after the final acknowledgement", async () => {
    const user = userEvent.setup();
    stubAcquisitionAcknowledgement();
    const { container } = render(Page);
    const advanceButton = screen.getByRole("button", { name: "推進對話" });
    advanceButton.focus();

    gameState.value = {
      ...currentState(),
      pendingAcquisition: acquiredEvidence,
    };

    const popup = await screen.findByRole("dialog", { name: "物證取得" });
    const gameplayRoot = container.querySelector("[data-gameplay-root]")!;
    const gameplayMain = gameplayRoot.querySelector("main")!;
    expect(gameplayRoot).not.toHaveAttribute("inert");
    expect(gameplayMain.inert).toBe(true);
    expect(
      within(popup).getByRole("button", { name: "CONTINUE / 繼續" }),
    ).toHaveFocus();

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "物證取得" })).toBeNull();
      expect(gameplayMain.inert).toBe(false);
      expect(advanceButton).toHaveFocus();
    });
    expect(
      mocks.invoke.mock.calls.some(
        ([command]) => command === "advance_dialogue",
      ),
    ).toBe(false);
  });

  it("surfaces an acknowledgement failure inside the dialog and retries Continue", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "acknowledge_acquisition_event") {
        throw {
          code: "unknownAcquisitionEvent",
          message: "尚未呈現的取得事件無法確認。",
        };
      }
      return {};
    });
    render(Page);

    gameState.value = {
      ...currentState(),
      pendingAcquisition: acquiredEvidence,
    };

    const popup = await screen.findByRole("dialog", { name: "物證取得" });
    const continueButton = within(popup).getByRole("button", {
      name: "CONTINUE / 繼續",
    });
    expect(continueButton).toBeEnabled();

    // The first Continue fails; the typed error surfaces through the shared
    // dispatch path inside the dialog.
    await user.click(continueButton);
    const alert = await within(popup).findByRole("alert");
    expect(alert).toHaveTextContent("尚未呈現的取得事件無法確認。");
    expect(gameState.error).toBe("尚未呈現的取得事件無法確認。");
    expect(continueButton).toBeEnabled();

    // The second Continue retries the same acknowledgement and succeeds.
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "acknowledge_acquisition_event") {
        return {
          state: currentState(),
          thumbnailCapture: null,
        };
      }
      return {};
    });
    await user.click(continueButton);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "物證取得" })).toBeNull();
    });
    expect(gameState.error).toBeNull();
  });

  it("does not open the game menu while a command is in flight", async () => {
    const user = userEvent.setup();
    let resolveAdvance!: (response: unknown) => void;
    const delayedAdvance = new Promise<unknown>((resolve) => {
      resolveAdvance = resolve;
    });
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "advance_dialogue") return delayedAdvance;
      if (command === "list_scenes") {
        return sceneNavigationIndex;
      }
      return {};
    });
    render(Page);

    const command = advanceDialogue({
      sceneId: "scene_1",
      queueGen: 1,
      cursor: 0,
    });
    await waitFor(() => expect(gameState.inFlight).toBe(true));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
    resolveAdvance({ state: currentState(), thumbnailCapture: null });
    await command;
  });

  it("clears inFlight after a command error so the UI does not lock up", async () => {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "advance_dialogue") {
        throw { code: "gameCommandFailed", message: "bad token" };
      }
      return {};
    });
    render(Page);

    expect(gameState.inFlight).toBe(false);
    const command = advanceDialogue({
      sceneId: "scene_1",
      queueGen: 1,
      cursor: 0,
    });
    await waitFor(() => expect(gameState.inFlight).toBe(true));
    await command;

    expect(gameState.inFlight).toBe(false);
    expect(gameState.error).not.toBeNull();
  });
});

describe("+page in-game persistence browser", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    persistenceStore.replacePersistenceStatus({ type: "healthy" });
    persistenceStore.replaceThumbnailActivity({ type: "idle" });
    persistenceStore.replaceExitStatus({ type: "idle" });
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
    persistenceStore.replacePersistenceStatus({ type: "healthy" });
    persistenceStore.replaceThumbnailActivity({ type: "idle" });
    persistenceStore.replaceExitStatus({ type: "idle" });
  });

  it("keeps active Interrogation backdrop and objective inside one continuous stage", async () => {
    const state = interrogationPresentationState();
    state.story.objectives = [
      {
        id: "objective_follow_witness",
        label: "追查雨夜目擊者",
        summary: "找出目擊者隱瞞的證詞。",
        kind: "primary",
        sortOrder: 10,
        completed: false,
        activePrimary: true,
      },
    ];
    gameState.value = state;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    const { container } = render(Page);
    const stage = await waitFor(() => {
      const element = container.querySelector(".interrogation-stage.active");
      if (!element) throw new Error("active interrogation stage not mounted");
      return element;
    });
    const backdrop = container.querySelector(
      '[data-save-thumbnail-layout="backdrop"]',
    );

    expect(stage).toBeInTheDocument();
    expect(
      container.querySelector(".shell.interrogation-presentation"),
    ).toBeInTheDocument();
    expect(backdrop).toBeInTheDocument();
    expect(screen.getAllByRole("status", { name: "主要目標" })).toHaveLength(1);
    expect(container.querySelector("header")).not.toBeInTheDocument();

    gameState.value = {
      ...state,
      mode: {
        type: "dialogue",
        promptFeedback: null,
        current: { kind: "action", text: "訊問開始。" },
        queueRemaining: 0,
        sceneTag: "訊問室",
        queueToken: { sceneId: "interrogation_1", queueGen: 1, cursor: 0 },
        crossExamLineId: null,
        backgroundAssetId: "background.interrogation_room_evening",
        bgm: null,
        bgs: null,
      },
    };

    await waitFor(() => {
      expect(
        container.querySelector('[data-save-thumbnail-layout="backdrop"]'),
      ).toBe(backdrop);
    });
    expect(
      container.querySelectorAll('[data-save-thumbnail-layout="backdrop"]'),
    ).toHaveLength(1);
  });

  it("stage-anchors same-scene testimony and leaves the current portrait to stage art", async () => {
    gameState.value = interrogationDialogueState();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    const { container } = render(Page);

    await waitFor(() => {
      expect(
        container.querySelector(
          'img.interrogation-subject-portrait[src*="soma_ritsu/focused"]',
        ),
      ).toBeInTheDocument();
    });
    const wrapper = container.querySelector(
      ".wrapper.interrogation-stage-dialogue",
    );
    expect(wrapper).toBeInTheDocument();
    expect(
      wrapper?.querySelector("[data-interrogation-dialogue-frame]"),
    ).toBeInTheDocument();
    expect(container.querySelector(".portrait-shell")).toBeNull();
    expect(screen.getByText("01 / 02 ↻")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /反駁/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /退下/ })).toBeInTheDocument();
  });

  it("keeps gameplay isolated behind visible loading until Manual Save preflight succeeds", async () => {
    let resolveList!: (response: unknown) => void;
    const delayedList = new Promise<unknown>((resolve) => {
      resolveList = resolve;
    });
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return delayedList;
      if (command === "list_scenes") {
        return sceneNavigationIndex;
      }
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    const user = userEvent.setup();
    const { container } = render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
    );

    expect(screen.getByRole("status")).toHaveTextContent("讀取存檔中…");
    const gameplayRoot = container.querySelector("[data-gameplay-root]");
    const gameplayMain = gameplayRoot?.querySelector("main");
    expect(gameplayRoot).not.toHaveAttribute("inert");
    expect(gameplayMain?.inert).toBe(true);
    expect(rootMenu.inert).toBe(true);
    expect(screen.getByRole("status").closest("[inert]")).toBeNull();

    resolveList(titleDiscovery());
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    expect(
      within(browser).getByRole("heading", { name: "儲存遊戲" }),
    ).toBeInTheDocument();
    expect(
      within(browser).queryByRole("group", { name: "自動存檔" }),
    ).toBeNull();
    expect(rootMenu).toBeInTheDocument();
  });

  it("waits for an in-flight autosave thumbnail capture before calling list_saves", async () => {
    let finishCapture!: (result: {
      type: "available";
      bytes: Uint8Array;
    }) => void;
    let finishSubmit!: (result: { type: "idle" }) => void;
    const captureSpy = vi
      .spyOn(gameplayThumbnailCapture, "capture")
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishCapture = resolve;
        }),
      );
    const next = currentState();
    const calls: string[] = [];
    mocks.invoke.mockImplementation(async (command: string) => {
      calls.push(command);
      if (command === "advance_dialogue") {
        return {
          state: next,
          thumbnailCapture: { ticket: "ticket-in-flight", timeoutMs: 5000 },
        };
      }
      if (command === "submit_save_thumbnail") {
        return new Promise<{ type: "idle" }>((resolve) => {
          finishSubmit = resolve;
        });
      }
      if (command === "list_saves") return titleDiscovery();
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    try {
      const user = userEvent.setup();
      render(Page);
      await advanceDialogue({ sceneId: "scene_1", queueGen: 1, cursor: 0 });
      await waitFor(() => expect(captureSpy).toHaveBeenCalledTimes(1));

      await user.keyboard("{Escape}");
      const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
      );

      expect(screen.getByRole("status")).toHaveTextContent("讀取存檔中…");
      expect(calls).not.toContain("list_saves");

      finishCapture({ type: "available", bytes: new Uint8Array([1, 2, 3]) });
      await waitFor(() => expect(calls).toContain("submit_save_thumbnail"));
      await Promise.resolve();
      expect(calls).not.toContain("list_saves");

      finishSubmit({ type: "idle" });
      await screen.findByRole("region", { name: "存檔瀏覽器" });

      const submitIndex = calls.indexOf("submit_save_thumbnail");
      const listIndex = calls.indexOf("list_saves");
      expect(submitIndex).toBeGreaterThanOrEqual(0);
      expect(listIndex).toBeGreaterThan(submitIndex);
    } finally {
      captureSpy.mockRestore();
    }
  });

  it("offers only Retry and Cancel when Manual Save preflight flush fails", async () => {
    const failed = titleDiscovery();
    failed.preflight = {
      type: "flushFailed",
      diagnostic: {
        code: "saveWriteFailed",
        message: "無法先儲存目前進度",
      },
      failureToken: "manual-flush-token",
    };
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return failed;
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    const user = userEvent.setup();
    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
    );

    const failure = await screen.findByRole("dialog", {
      name: "無法開啟存檔",
    });
    expect(
      within(failure).getByRole("button", { name: "重試" }),
    ).toBeInTheDocument();
    expect(
      within(failure).getByRole("button", { name: "取消" }),
    ).toBeInTheDocument();
    expect(
      within(failure).queryByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    ).toBeNull();
  });

  it("requires a second confirmation before opening Load with the exact discard token", async () => {
    const user = userEvent.setup();
    const failed = titleDiscovery();
    failed.preflight = {
      type: "flushFailed",
      diagnostic: {
        code: "saveWriteFailed",
        message: "無法先儲存目前進度",
      },
      failureToken: "load-flush-token",
    };
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return failed;
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "載入遊戲" }),
    );
    const failure = await screen.findByRole("dialog", {
      name: "無法開啟存檔",
    });
    await user.click(
      within(failure).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );

    const confirmation = await screen.findByRole("dialog", {
      name: "確認捨棄未儲存進度並載入",
    });
    expect(screen.queryByRole("region", { name: "存檔瀏覽器" })).toBeNull();
    await user.click(
      within(confirmation).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );

    expect(
      await screen.findByRole("region", { name: "存檔瀏覽器" }),
    ).toBeInTheDocument();
  });

  it("cancels a discarded-progress browser token before closing so a normal reopen uses load_save", async () => {
    const user = userEvent.setup();
    const failed = titleDiscovery(validSlotStatus("discard-candidate"));
    failed.preflight = {
      type: "flushFailed",
      diagnostic: {
        code: "saveWriteFailed",
        message: "無法先儲存目前進度",
      },
      failureToken: "discard-browser-token",
    };
    const ready = titleDiscovery(validSlotStatus("normal-load-id"));
    const commands: Array<{
      command: string;
      args: Record<string, unknown>;
    }> = [];
    let listCalls = 0;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") {
          listCalls += 1;
          return listCalls === 1 ? failed : ready;
        }
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        if (
          command === "cancel_persistence_failure" ||
          command === "load_save" ||
          command === "load_save_discarding_current"
        ) {
          commands.push({
            command,
            args: args as Record<string, unknown>,
          });
          return command === "cancel_persistence_failure"
            ? null
            : {
                state: jumpedState(),
                thumbnailCapture: null,
              };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "載入遊戲" }));
    const failure = await screen.findByRole("dialog", {
      name: "無法開啟存檔",
    });
    await user.click(
      within(failure).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );
    const confirmation = await screen.findByRole("dialog", {
      name: "確認捨棄未儲存進度並載入",
    });
    await user.click(
      within(confirmation).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );
    let browser = await screen.findByRole("region", { name: "存檔瀏覽器" });
    await user.click(within(browser).getByRole("button", { name: "返回" }));

    await waitFor(() =>
      expect(commands).toEqual([
        {
          command: "cancel_persistence_failure",
          args: { failureToken: "discard-browser-token" },
        },
      ]),
    );
    expect(
      screen.queryByRole("region", { name: "存檔瀏覽器" }),
    ).not.toBeInTheDocument();

    await user.click(within(menu).getByRole("button", { name: "載入遊戲" }));
    browser = await screen.findByRole("region", { name: "存檔瀏覽器" });
    const autoOne = browser.querySelector(
      '[data-slot-type="auto"][data-slot-number="1"]',
    )!;
    await user.click(
      within(autoOne as HTMLElement).getByRole("button", {
        name: "載入自動存檔 1",
      }),
    );
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "載入自動存檔 1" }),
      ).getByRole("button", { name: "確認載入" }),
    );

    await waitFor(() => expect(gameState.value?.scene.id).toBe("scene_2"));
    expect(commands.at(-1)).toEqual({
      command: "load_save",
      args: {
        reference: { type: "auto", slot: 1 },
        observedSaveId: "normal-load-id",
      },
    });
    expect(
      commands.some(
        ({ command }) => command === "load_save_discarding_current",
      ),
    ).toBe(false);
  });

  it("single-flights an empty manual save before thumbnail preparation settles", async () => {
    const user = userEvent.setup();
    let manualArgs: Record<string, unknown> | null = null;
    let resolvePreparation!: (response: unknown) => void;
    const delayedPreparation = new Promise<unknown>((resolve) => {
      resolvePreparation = resolve;
    });
    let prepareCalls = 0;
    let manualCalls = 0;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return titleDiscovery();
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (command === "prepare_save_thumbnail") {
          prepareCalls += 1;
          return delayedPreparation;
        }
        if (command === "report_save_thumbnail_failure") {
          return {
            type: "unavailable",
            diagnostic: {
              reason: "captureUnavailable",
              message: "無法顯示預覽",
              retryable: false,
            },
          };
        }
        if (command === "save_manual") {
          manualCalls += 1;
          manualArgs = args as Record<string, unknown>;
          const browser = titleDiscovery().browser;
          return {
            savedSlot: browser.slots[5],
            browser,
            thumbnailActivity: {
              type: "unavailable",
              diagnostic: {
                reason: "captureUnavailable",
                message: "無法顯示預覽",
                retryable: false,
              },
            },
          };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
    );
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
    );

    const nameDialog = await screen.findByRole("dialog", { name: "命名存檔" });
    const input = within(nameDialog).getByRole("textbox", {
      name: "存檔名稱",
    });
    await user.clear(input);
    await user.type(input, "雨夜調查");
    const submit = within(nameDialog).getByRole("button", { name: "繼續" });
    await fireEvent.click(submit);
    await fireEvent.click(submit);

    expect(prepareCalls).toBe(1);
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.getByRole("dialog", { name: "命名存檔" }),
    ).toBeInTheDocument();
    resolvePreparation({ ticket: "manual-ticket", timeoutMs: 0 });
    await waitFor(() => expect(manualArgs).not.toBeNull());
    expect(manualCalls).toBe(1);
    expect(manualArgs).toEqual({
      reference: { type: "manual", slot: 1 },
      displayName: "雨夜調查",
      expectation: { type: "empty" },
      preparedThumbnailTicket: "manual-ticket",
    });
    expect(
      await screen.findByRole("status", { name: "預覽狀態" }),
    ).toHaveTextContent("無法顯示預覽");
    expect(persistenceStore.thumbnailActivity).toEqual({
      type: "unavailable",
      diagnostic: {
        reason: "captureUnavailable",
        message: "無法顯示預覽",
        retryable: false,
      },
    });
    expect(screen.getAllByRole("status", { name: "預覽狀態" })).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "儲存失敗" })).toBeNull();
  });

  // HPA-830 red regression: same double-Return safety as the title browser,
  // inside the game, with GameShell staying inert behind the archive.
  // HPA-830: installGameBrowser must hand the freshly created controller an
  // initialFocus so both the first open and the post-delete reopen have one
  // predictable focus owner — the SaveBrowser's own 返回 button.
  it("focuses the archive browser's 返回 button on open and after a successful in-game delete", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery();
    discovery.browser.slots[5] = {
      reference: { type: "manual", slot: 1 },
      modifiedAt: "2026-07-27T12:00:01Z",
      status: validSlotStatus("game-delete-success"),
    };
    let deleteSaveCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "delete_save") {
        deleteSaveCalls += 1;
        return titleDiscovery();
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const initialBack = within(browser).getByRole("button", { name: "返回" });
    await waitFor(() => expect(initialBack).toHaveFocus());

    await user.click(
      within(browser).getByRole("button", { name: "刪除手動存檔 1" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "刪除手動存檔 1",
    });
    await user.click(within(dialog).getByRole("button", { name: "確認刪除" }));

    await waitFor(() => expect(deleteSaveCalls).toBe(1));
    const reopened = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const back = within(reopened).getByRole("button", { name: "返回" });
    await waitFor(() => expect(back).toHaveFocus());
  });

  it("keeps a double Return on an in-game delete confirmation cancelling instead of deleting", async () => {
    const user = userEvent.setup();
    const discovery = titleDiscovery();
    discovery.browser.slots[5] = {
      reference: { type: "manual", slot: 1 },
      modifiedAt: "2026-07-27T12:00:01Z",
      status: validSlotStatus("game-delete-target"),
    };
    let deleteSaveCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return discovery;
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "delete_save") {
        deleteSaveCalls += 1;
        return titleDiscovery();
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });

    const { container } = render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const gameplayRoot = container.querySelector("[data-gameplay-root]");
    const gameplayMain = gameplayRoot?.querySelector("main");
    expect(gameplayMain?.inert).toBe(true);

    const deleteButton = within(browser).getByRole("button", {
      name: "刪除手動存檔 1",
    });
    deleteButton.focus();

    await user.keyboard("{Enter}{Enter}");

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "刪除手動存檔 1" }),
      ).not.toBeInTheDocument();
    });
    expect(deleteSaveCalls).toBe(0);
    expect(
      screen.getByRole("region", { name: "存檔瀏覽器" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      const restored = screen.getByRole("region", { name: "存檔瀏覽器" });
      expect(
        restored.querySelector<HTMLElement>(
          '[data-slot-type="manual"][data-slot-number="1"] .delete',
        ),
      ).toBe(document.activeElement);
    });
    expect(gameplayMain?.inert).toBe(true);
  });

  // HPA-830 red regression: submitting a prefilled name onto an occupied
  // slot opens the overwrite confirmation; the next Return must cancel it
  // (autofocus on 取消) instead of confirming, and no thumbnail/save pipeline
  // may start. Explicitly focusing the confirm afterwards must still save.
  it("keeps a Return on an overwrite confirmation cancelling instead of saving", async () => {
    const user = userEvent.setup();
    const saves = titleDiscovery();
    saves.browser.slots[5] = {
      reference: { type: "manual", slot: 1 },
      modifiedAt: "2026-07-27T12:00:01Z",
      status: validSlotStatus("occupied-manual-id"),
    };
    let prepareCalls = 0;
    let saveCalls = 0;
    const saveArgs: Record<string, unknown>[] = [];
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return saves;
        if (command === "list_scenes") return sceneNavigationIndex;
        if (command === "get_persistence_status") return { type: "healthy" };
        if (command === "get_thumbnail_activity") return { type: "idle" };
        if (command === "get_exit_status") return { type: "idle" };
        if (command === "prepare_save_thumbnail") {
          prepareCalls += 1;
          return { ticket: "overwrite-ticket", timeoutMs: 0 };
        }
        if (command === "report_save_thumbnail_failure") {
          return {
            type: "unavailable",
            diagnostic: {
              reason: "captureUnavailable",
              message: "無法顯示預覽",
              retryable: false,
            },
          };
        }
        if (command === "save_manual") {
          saveCalls += 1;
          saveArgs.push(args as Record<string, unknown>);
          return {
            savedSlot: saves.browser.slots[5],
            browser: saves.browser,
            thumbnailActivity: {
              type: "unavailable",
              diagnostic: {
                reason: "captureUnavailable",
                message: "無法顯示預覽",
                retryable: false,
              },
            },
          };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "儲存遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
    );

    const nameDialog = await screen.findByRole("dialog", { name: "命名存檔" });
    const input = within(nameDialog).getByRole("textbox", {
      name: "存檔名稱",
    });
    expect(input).toHaveValue("新的存檔");

    await user.keyboard("{Enter}");
    const overwriteDialog = await screen.findByRole("dialog", {
      name: "覆寫手動存檔 1",
    });
    expect(overwriteDialog).toBeInTheDocument();

    await user.keyboard("{Enter}");

    // Both branches close the overwrite confirmation; on the accidental
    // confirm path the browser only closes after save_manual resolved, so
    // waiting here guarantees the save pipeline has fully settled.
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "覆寫手動存檔 1" }),
      ).not.toBeInTheDocument();
    });
    expect(saveCalls).toBe(0);
    expect(prepareCalls).toBe(0);
    // Cancel returns to the name layer; the browser list is not rendered
    // while the name dialog owns the layer.
    expect(
      screen.queryByRole("region", { name: "存檔瀏覽器" }),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      const restoredNameDialog = screen.getByRole("dialog", {
        name: "命名存檔",
      });
      expect(
        within(restoredNameDialog).getByRole("button", { name: "繼續" }),
      ).toBe(document.activeElement);
    });

    // The explicit path must still work: resubmit, focus the dangerous
    // confirm directly, and Return performs the overwrite.
    await user.keyboard("{Enter}");
    const overwriteAgain = await screen.findByRole("dialog", {
      name: "覆寫手動存檔 1",
    });
    within(overwriteAgain).getByRole("button", { name: "確認覆寫" }).focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(saveCalls).toBe(1));
    expect(saveArgs).toHaveLength(1);
    expect(saveArgs[0]).toEqual({
      reference: { type: "manual", slot: 1 },
      displayName: "新的存檔",
      expectation: {
        type: "occupied",
        observation: {
          saveId: "occupied-manual-id",
          modifiedAt: "2026-07-27T12:00:01Z",
        },
      },
      preparedThumbnailTicket: "overwrite-ticket",
    });
    await waitFor(() => {
      expect(
        screen.queryByRole("region", { name: "存檔瀏覽器" }),
      ).not.toBeInTheDocument();
    });
  });

  it.each([
    {
      caseName: "active primary objective",
      objectives: [
        {
          id: "objective_follow_witness",
          label: "追查雨夜目擊者",
          summary: "找出目擊者隱瞞的證詞。",
          kind: "primary" as const,
          sortOrder: 10,
          completed: false,
          activePrimary: true,
        },
      ],
      expectedLabel: "追查雨夜目擊者",
      unexpectedLabel: "沒有進行中的主要目標",
    },
    {
      caseName: "no active primary objective",
      objectives: [],
      expectedLabel: "序章",
      unexpectedLabel: "沒有進行中的主要目標",
    },
  ])(
    "shows the $caseName in an occupied manual overwrite summary",
    async ({ objectives, expectedLabel, unexpectedLabel }) => {
      const user = userEvent.setup();
      const state = currentState();
      state.chapter.summary = "目前章節摘要";
      state.scene.summary = "目前場景摘要";
      state.story.objectives = objectives;
      gameState.value = state;
      const saves = titleDiscovery();
      saves.browser.slots[5] = {
        reference: { type: "manual", slot: 1 },
        modifiedAt: "2026-07-27T12:00:01Z",
        status: validSlotStatus("occupied-manual-id"),
      };
      mocks.invoke.mockImplementation(async (command: string) => {
        if (command === "list_saves") return saves;
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        return {};
      });

      render(Page);
      await user.keyboard("{Escape}");
      const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(within(menu).getByRole("button", { name: "儲存遊戲" }));
      const browser = await screen.findByRole("region", {
        name: "存檔瀏覽器",
      });
      await user.click(
        within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
      );
      const nameDialog = await screen.findByRole("dialog", {
        name: "命名存檔",
      });
      const expectedCurrentSummary = {
        chapterId: "chapter_1",
        chapterTitle: "雨夜的第一份證詞",
        chapterSummary: "目前章節摘要",
        sceneId: "scene_1",
        sceneTitle: "序章",
        sceneSummary: "目前場景摘要",
        activePrimaryObjectiveId: objectives[0]?.id ?? null,
        activePrimaryObjectiveLabel: objectives[0]?.label ?? null,
        activePrimaryObjectiveSummary: objectives[0]?.summary ?? null,
      };
      expect(mocks.saveNameSummary).toHaveBeenLastCalledWith(
        expectedCurrentSummary,
      );
      await user.click(
        within(nameDialog).getByRole("button", { name: "繼續" }),
      );

      const current = await screen.findByRole("region", {
        name: "目前遊戲",
      });
      expect(mocks.saveConfirmationSummary).toHaveBeenLastCalledWith(
        expectedCurrentSummary,
      );
      expect(current).toHaveTextContent(expectedLabel);
      expect(current).not.toHaveTextContent(unexpectedLabel);
    },
  );

  it("dismisses only the top manual-save failure on Escape and leaves its name layer intact", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "list_scenes") {
        return sceneNavigationIndex;
      }
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "prepare_save_thumbnail") {
        return { ticket: "manual-ticket", timeoutMs: 0 };
      }
      if (command === "report_save_thumbnail_failure") {
        return { type: "idle" };
      }
      if (command === "save_manual") {
        throw {
          code: "saveWriteFailed",
          message: "手動存檔失敗",
        };
      }
      return {};
    });

    const { container } = render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "儲存遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
    );
    const nameDialog = await screen.findByRole("dialog", { name: "命名存檔" });
    await user.click(within(nameDialog).getByRole("button", { name: "繼續" }));
    const failure = await screen.findByRole("dialog", { name: "儲存失敗" });
    expect(failure).toBeInTheDocument();
    // The recovery-focus $effect owns focus while the failure modal is open:
    // the Retry (重試) action must hold focus, not gameplayRoot or the Present
    // surface. The post-save focus restore must not run after save_manual fails.
    await waitFor(() => {
      expect(
        within(failure).getByRole("button", { name: "重試" }),
      ).toHaveFocus();
    });

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("dialog", { name: "儲存失敗" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "命名存檔" }),
    ).toBeInTheDocument();
    expect(menu).toBeInTheDocument();
    expect(
      container.querySelector<HTMLElement>("[data-gameplay-root] main")?.inert,
    ).toBe(true);
  });

  it("always confirms in-game Load, installs the full state, and closes transient layers", async () => {
    const user = userEvent.setup();
    const saves = titleDiscovery(validSlotStatus("load-save-id"));
    let loadArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return saves;
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (command === "load_save") {
          loadArgs = args as Record<string, unknown>;
          return {
            state: jumpedState(),
            thumbnailCapture: null,
          };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "載入遊戲" }),
    );
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const autoOne = browser.querySelector(
      '[data-slot-type="auto"][data-slot-number="1"]',
    )!;
    await user.click(
      within(autoOne as HTMLElement).getByRole("button", {
        name: "載入自動存檔 1",
      }),
    );

    const confirmation = await screen.findByRole("dialog", {
      name: "載入自動存檔 1",
    });
    expect(gameState.value?.scene.id).toBe("scene_1");
    await user.click(
      within(confirmation).getByRole("button", { name: "確認載入" }),
    );

    await waitFor(() => expect(gameState.value?.scene.id).toBe("scene_2"));
    expect(loadArgs).toEqual({
      reference: { type: "auto", slot: 1 },
      observedSaveId: "load-save-id",
    });
    expect(screen.queryByRole("region", { name: "存檔瀏覽器" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "載入自動存檔 1" })).toBeNull();
    expect(screen.getByRole("button", { name: "推進對話" })).toHaveFocus();
  });

  it("retains the exact Load failure token through the second discard confirmation", async () => {
    const user = userEvent.setup();
    const saves = titleDiscovery(validSlotStatus("observed-load-id"));
    let discardArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return saves;
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (command === "load_save") {
          throw {
            code: "saveWriteFailed",
            message: "無法先儲存目前進度",
            failureToken: "opaque-load-token",
          };
        }
        if (command === "load_save_discarding_current") {
          discardArgs = args as Record<string, unknown>;
          return {
            state: jumpedState(),
            thumbnailCapture: null,
          };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "載入遊戲" }),
    );
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const autoOne = browser.querySelector(
      '[data-slot-type="auto"][data-slot-number="1"]',
    )!;
    await user.click(
      within(autoOne as HTMLElement).getByRole("button", {
        name: "載入自動存檔 1",
      }),
    );
    const initialConfirmation = await screen.findByRole("dialog", {
      name: "載入自動存檔 1",
    });
    await user.click(
      within(initialConfirmation).getByRole("button", { name: "確認載入" }),
    );

    const failure = await screen.findByRole("dialog", { name: "載入失敗" });
    expect(
      within(failure).getByRole("button", { name: "重試" }),
    ).toBeInTheDocument();
    expect(
      within(failure).getByRole("button", { name: "取消" }),
    ).toBeInTheDocument();
    await user.click(
      within(failure).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );

    const discardConfirmation = await screen.findByRole("dialog", {
      name: "確認捨棄未儲存進度並載入",
    });
    await user.click(
      within(discardConfirmation).getByRole("button", {
        name: "捨棄未儲存進度並載入",
      }),
    );

    await waitFor(() => expect(discardArgs).not.toBeNull());
    expect(discardArgs).toEqual({
      reference: { type: "auto", slot: 1 },
      observedSaveId: "observed-load-id",
      failureToken: "opaque-load-token",
    });
    expect(gameState.value?.scene.id).toBe("scene_2");
  });

  it("cancels an in-game Load challenge before returning to the browser", async () => {
    const user = userEvent.setup();
    const saves = titleDiscovery(validSlotStatus("observed-load-id"));
    let cancelArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_saves") return saves;
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        if (command === "load_save") {
          throw {
            code: "saveWriteFailed",
            message: "無法先儲存目前進度",
            failureToken: "load-cancel-token",
          };
        }
        if (command === "cancel_persistence_failure") {
          cancelArgs = args as Record<string, unknown>;
          return null;
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: "載入遊戲" }));
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    const autoOne = browser.querySelector(
      '[data-slot-type="auto"][data-slot-number="1"]',
    )!;
    await user.click(
      within(autoOne as HTMLElement).getByRole("button", {
        name: "載入自動存檔 1",
      }),
    );
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "載入自動存檔 1" }),
      ).getByRole("button", { name: "確認載入" }),
    );
    const failure = await screen.findByRole("dialog", { name: "載入失敗" });
    await user.click(within(failure).getByRole("button", { name: "取消" }));

    await waitFor(() =>
      expect(cancelArgs).toEqual({ failureToken: "load-cancel-token" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "載入失敗" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "存檔瀏覽器" }),
    ).toBeInTheDocument();
  });

  it("uses the exact exit failure token for Cancel, Retry, and exit without saving", async () => {
    const user = userEvent.setup();
    const commandArgs: Array<{
      command: string;
      args: Record<string, unknown>;
    }> = [];
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (
          command === "cancel_exit" ||
          command === "retry_exit" ||
          command === "exit_without_saving"
        ) {
          commandArgs.push({
            command,
            args: args as Record<string, unknown>,
          });
          return command === "retry_exit"
            ? { type: "saving" }
            : { type: "idle" };
        }
        return {};
      },
    );

    const { container } = render(Page);
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.some(
          ([command]) => command === "get_exit_status",
        ),
      ).toBe(true),
    );

    persistenceStore.replaceExitStatus({ type: "saving" });
    expect(
      await screen.findByRole("status", { name: "儲存中…" }),
    ).toHaveTextContent("仍在儲存，請稍候…");
    const gameplayRoot = container.querySelector("[data-gameplay-root]")!;
    expect(gameplayRoot).not.toHaveAttribute("inert");
    expect(gameplayRoot.querySelector("main")?.inert).toBe(true);

    const failed = {
      type: "failed",
      diagnostic: { code: "saveWriteFailed", message: "無法結束前儲存" },
      failureToken: "opaque-exit-token",
    } as const;
    persistenceStore.replaceExitStatus(failed);
    let dialog = await screen.findByRole("dialog", { name: "無法結束遊戲" });
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(commandArgs).toHaveLength(1));

    persistenceStore.replaceExitStatus(failed);
    dialog = await screen.findByRole("dialog", { name: "無法結束遊戲" });
    await user.click(within(dialog).getByRole("button", { name: "重試" }));
    await waitFor(() => expect(commandArgs).toHaveLength(2));

    persistenceStore.replaceExitStatus(failed);
    dialog = await screen.findByRole("dialog", { name: "無法結束遊戲" });
    await user.click(
      within(dialog).getByRole("button", {
        name: "不儲存並結束遊戲",
      }),
    );
    const confirmation = await screen.findByRole("dialog", {
      name: "確認不儲存並結束遊戲",
    });
    await user.click(
      within(confirmation).getByRole("button", {
        name: "不儲存並結束遊戲",
      }),
    );
    await waitFor(() => expect(commandArgs).toHaveLength(3));

    expect(commandArgs).toEqual([
      {
        command: "cancel_exit",
        args: { failureToken: "opaque-exit-token" },
      },
      {
        command: "retry_exit",
        args: { failureToken: "opaque-exit-token" },
      },
      {
        command: "exit_without_saving",
        args: { failureToken: "opaque-exit-token" },
      },
    ]);
  });

  it("swallows Escape while exit is saving and uses exact cancel_exit from the failed layer", async () => {
    const user = userEvent.setup();
    const cancelBodies: Record<string, unknown>[] = [];
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        if (command === "cancel_exit") {
          cancelBodies.push(args as Record<string, unknown>);
          return { type: "idle" };
        }
        return {};
      },
    );

    render(Page);
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.some(
          ([command]) => command === "get_exit_status",
        ),
      ).toBe(true),
    );
    persistenceStore.replaceExitStatus({ type: "saving" });
    expect(
      await screen.findByRole("status", { name: "儲存中…" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(cancelBodies).toEqual([]);
    expect(
      screen.queryByRole("dialog", { name: "遊戲選單" }),
    ).not.toBeInTheDocument();
    expect(persistenceStore.exitStatus.type).toBe("saving");

    persistenceStore.replaceExitStatus({
      type: "failed",
      diagnostic: { code: "saveWriteFailed", message: "無法結束前儲存" },
      failureToken: "escape-exit-token",
    });
    expect(
      await screen.findByRole("dialog", { name: "無法結束遊戲" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(cancelBodies).toEqual([{ failureToken: "escape-exit-token" }]),
    );
    expect(persistenceStore.exitStatus.type).toBe("idle");
    expect(
      screen.queryByRole("dialog", { name: "遊戲選單" }),
    ).not.toBeInTheDocument();
  });

  it("keeps degraded persistence health visible separately from preview failure", async () => {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });
    render(Page);
    await waitFor(() =>
      expect(
        mocks.invoke.mock.calls.some(
          ([command]) => command === "get_exit_status",
        ),
      ).toBe(true),
    );

    persistenceStore.replacePersistenceStatus({
      type: "degraded",
      diagnostic: { code: "saveWriteFailed", message: "自動存檔失敗" },
    });
    persistenceStore.replaceThumbnailActivity({
      type: "unavailable",
      diagnostic: {
        reason: "captureUnavailable",
        message: "無法顯示預覽",
        retryable: false,
      },
    });

    expect(
      await screen.findByRole("status", { name: "儲存狀態" }),
    ).toHaveTextContent("自動存檔失敗");
    expect(screen.getByRole("status", { name: "預覽狀態" })).toHaveTextContent(
      "無法顯示預覽",
    );

    persistenceStore.replacePersistenceStatus({ type: "healthy" });
    persistenceStore.replaceThumbnailActivity({ type: "idle" });
    await waitFor(() =>
      expect(
        screen.queryByRole("status", { name: "儲存狀態" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("status", { name: "預覽狀態" }),
    ).not.toBeInTheDocument();
  });

  it("restores focus to the Present tray's 遊戲選單 button after a successful manual save from Present", async () => {
    const user = userEvent.setup();
    const state = currentState();
    state.scene = {
      kind: "interrogation",
      id: "interrogation_1",
      title: "訊問",
      summary: "",
      index: 0,
      total: 1,
      currentPhaseId: "phase_1",
      visiblePhases: [
        {
          id: "phase_1",
          label: "第一階段",
          subject: {
            id: "subject_1",
            name: "證人",
            role: "證人",
            bio: "",
            portrait: null,
          },
          questions: [{ id: "q_1", label: "問題一", broken: false }],
          crossExam: {
            questionId: "q_1",
            lineId: "line_1",
            lineLabel: "證言一",
            lineContent: [{ kind: "line", speaker: "證人", text: "我沒去。" }],
            lineIndex: 0,
            lineTotal: 1,
            presenting: true,
          },
          canComplete: false,
        },
      ],
    };
    state.mode = {
      type: "interrogation",
      phaseId: "phase_1",
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
    };
    gameState.value = state;

    let resolvePreparation!: (response: unknown) => void;
    const delayedPreparation = new Promise<unknown>((resolve) => {
      resolvePreparation = resolve;
    });
    let manualCalls = 0;
    mocks.invoke.mockImplementation(
      async (command: string, _args?: Record<string, unknown>) => {
        if (command === "list_saves") return titleDiscovery();
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (command === "prepare_save_thumbnail") {
          return delayedPreparation;
        }
        if (command === "report_save_thumbnail_failure") {
          return {
            type: "unavailable",
            diagnostic: {
              reason: "captureUnavailable",
              message: "無法顯示預覽",
              retryable: false,
            },
          };
        }
        if (command === "save_manual") {
          manualCalls += 1;
          const browser = titleDiscovery().browser;
          return {
            savedSlot: browser.slots[5],
            browser,
            thumbnailActivity: {
              type: "unavailable",
              diagnostic: {
                reason: "captureUnavailable",
                message: "無法顯示預覽",
                retryable: false,
              },
            },
          };
        }
        return {};
      },
    );

    render(Page);

    // The Present tray is mounted because crossExam.presenting is true.
    // Click its 遊戲選單 button to open the game menu from inside the modal.
    const trayMenuButton = await screen.findByRole("button", {
      name: "遊戲選單",
    });
    expect(trayMenuButton).toHaveAttribute("data-interrogation-game-menu");
    await user.click(trayMenuButton);

    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
    );
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
    );

    const nameDialog = await screen.findByRole("dialog", { name: "命名存檔" });
    const input = within(nameDialog).getByRole("textbox", {
      name: "存檔名稱",
    });
    await user.clear(input);
    await user.type(input, "訊問中存檔");
    await user.click(within(nameDialog).getByRole("button", { name: "繼續" }));

    resolvePreparation({ ticket: "manual-ticket", timeoutMs: 0 });

    await waitFor(() => expect(manualCalls).toBe(1));

    // The game menu and save browser must be closed.
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "遊戲選單" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("region", { name: "存檔瀏覽器" }),
    ).not.toBeInTheDocument();

    // Focus must return inside the still-active Present modal — to the
    // tray's 遊戲選單 button — not to <body> or gameplayRoot outside the
    // dialog. This is the regression: previously .focus() ran while
    // gameState.inFlight was still true, so the disabled button could not
    // receive focus.
    await waitFor(() => {
      const active = document.activeElement;
      expect(active).toBeInstanceOf(HTMLElement);
      expect(active).toHaveAttribute("data-interrogation-game-menu");
      expect(active).not.toHaveAttribute("disabled");
    });
  });

  it("restores focus to gameplayRoot after a manual save from the interrogation question screen (no Present tray)", async () => {
    const user = userEvent.setup();
    const state = currentState();
    // Interrogation question screen: mode.type === "interrogation" makes
    // interrogationPresentationActive true, but crossExam.presenting is
    // false so the Present tray ([data-interrogation-game-menu]) is NOT
    // mounted. Saving from here must fall back to gameplayRoot, not target
    // a nonexistent tray button and leave focus on <body>.
    state.scene = {
      kind: "interrogation",
      id: "interrogation_1",
      title: "訊問",
      summary: "",
      index: 0,
      total: 1,
      currentPhaseId: "phase_1",
      visiblePhases: [
        {
          id: "phase_1",
          label: "第一階段",
          subject: {
            id: "subject_1",
            name: "證人",
            role: "證人",
            bio: "",
            portrait: null,
          },
          questions: [{ id: "q_1", label: "問題一", broken: false }],
          crossExam: {
            questionId: "q_1",
            lineId: "line_1",
            lineLabel: "證言一",
            lineContent: [{ kind: "line", speaker: "證人", text: "我沒去。" }],
            lineIndex: 0,
            lineTotal: 1,
            presenting: false,
          },
          canComplete: false,
        },
      ],
    };
    state.mode = {
      type: "interrogation",
      phaseId: "phase_1",
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
    };
    gameState.value = state;

    let resolvePreparation!: (response: unknown) => void;
    const delayedPreparation = new Promise<unknown>((resolve) => {
      resolvePreparation = resolve;
    });
    let manualCalls = 0;
    mocks.invoke.mockImplementation(
      async (command: string, _args?: Record<string, unknown>) => {
        if (command === "list_saves") return titleDiscovery();
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        if (command === "prepare_save_thumbnail") {
          return delayedPreparation;
        }
        if (command === "report_save_thumbnail_failure") {
          return {
            type: "unavailable",
            diagnostic: {
              reason: "captureUnavailable",
              message: "無法顯示預覽",
              retryable: false,
            },
          };
        }
        if (command === "save_manual") {
          manualCalls += 1;
          const browser = titleDiscovery().browser;
          return {
            savedSlot: browser.slots[5],
            browser,
            thumbnailActivity: {
              type: "unavailable",
              diagnostic: {
                reason: "captureUnavailable",
                message: "無法顯示預覽",
                retryable: false,
              },
            },
          };
        }
        return {};
      },
    );

    const { container } = render(Page);

    // No Present tray is mounted because crossExam.presenting is false.
    expect(
      container.querySelector("[data-interrogation-game-menu]"),
    ).toBeNull();

    // Open the game menu via Escape (the question-screen path, not the
    // tray's 遊戲選單 button which does not exist here).
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "儲存遊戲" }),
    );
    const browser = await screen.findByRole("region", {
      name: "存檔瀏覽器",
    });
    await user.click(
      within(browser).getByRole("button", { name: "選擇手動存檔 1" }),
    );

    const nameDialog = await screen.findByRole("dialog", { name: "命名存檔" });
    const input = within(nameDialog).getByRole("textbox", {
      name: "存檔名稱",
    });
    await user.clear(input);
    await user.type(input, "訊問問題畫面存檔");
    await user.click(within(nameDialog).getByRole("button", { name: "繼續" }));

    resolvePreparation({ ticket: "manual-ticket", timeoutMs: 0 });

    await waitFor(() => expect(manualCalls).toBe(1));

    // The game menu and save browser must be closed.
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "遊戲選單" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("region", { name: "存檔瀏覽器" }),
    ).not.toBeInTheDocument();

    // Focus must return to gameplayRoot — not dangle on <body> after
    // targeting a nonexistent [data-interrogation-game-menu] element.
    await waitFor(() => {
      const active = document.activeElement;
      expect(active).toBeInstanceOf(HTMLElement);
      expect(active).toHaveAttribute("data-gameplay-root");
    });
    expect(screen.getByRole("status", { name: "儲存結果" })).toHaveTextContent(
      "已儲存",
    );
  });
});

describe("+page close case flow", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.updateAudioPreferences.mockReset();
    mocks.playGameplaySfxEvent.mockReset();
    mocks.syncGameplayAudioMode.mockReset();
    mocks.preloadKnownGameplaySfx.mockReset();
    mocks.retryLockedGameplayAudio.mockReset();
    mocks.disposeGameplayAudio.mockReset();
    mocks.currentWindow.close.mockReset();
    mocks.currentWindow.isFullscreen.mockReset();
    mocks.currentWindow.setFullscreen.mockReset();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it.each([true, false])(
    "returns from the end-card via persistence and blocks duplicate actions (storyCleared=%s)",
    async (storyCleared) => {
      const user = userEvent.setup();
      gameState.value = gameCompleteState(storyCleared);
      const returned = titleDiscovery();
      returned.browser.slots[5] = {
        reference: { type: "manual", slot: 1 },
        modifiedAt: "2026-07-27T12:00:00Z",
        status: validSlotStatus("manual-save"),
      };
      returned.continueCandidate = { type: "manual", slot: 1 };
      let finishReturn!: (snapshot: SaveBrowserOpenResultView) => void;
      mocks.invoke.mockImplementation(async (command: string) => {
        if (command === "return_to_title") {
          return await new Promise<SaveBrowserOpenResultView>((resolve) => {
            finishReturn = resolve;
          });
        }
        if (command === "reset_game") {
          return {
            state: gameCompleteState(storyCleared),
            thumbnailCapture: null,
          };
        }
        if (command === "list_scenes") return sceneNavigationIndex;
        if (command === "get_persistence_status") return { type: "healthy" };
        if (command === "get_thumbnail_activity") return { type: "idle" };
        if (command === "get_exit_status") return { type: "idle" };
        return {};
      });
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      render(Page);

      const cta = screen.getByRole("button", { name: /返回標題畫面/ });
      await user.click(cta);
      expect(mocks.invoke.mock.calls.map(([command]) => command)).toContain(
        "return_to_title",
      );
      await waitFor(() => expect(cta).toBeDisabled());
      await user.click(cta);
      expect(
        mocks.invoke.mock.calls.filter(
          ([command]) => command === "return_to_title",
        ),
      ).toHaveLength(1);

      finishReturn(returned);
      const continueButton = await screen.findByRole("button", {
        name: "繼續遊戲",
      });
      await waitFor(() => expect(continueButton).toHaveFocus());
      const focusIndex = focus.mock.contexts.lastIndexOf(continueButton);
      expect(focus.mock.calls[focusIndex]).toEqual([{ preventScroll: true }]);
      expect(
        screen.getByRole("region", { name: "繼續遊戲摘要" }),
      ).toHaveTextContent("手動存檔");
      const commands = mocks.invoke.mock.calls.map(([command]) => command);
      expect(commands).not.toContain("reset_game");
      expect(commands).not.toContain("start_game");
      expect(commands).not.toContain("delete_save");
    },
  );

  it("keeps the end-card on return failure and supports cancel and retry", async () => {
    const user = userEvent.setup();
    gameState.value = gameCompleteState(false);
    let attempts = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "return_to_title") {
        attempts += 1;
        if (attempts < 3) {
          throw {
            code: "saveWriteFailed",
            message: "返回標題前無法儲存",
            failureToken: "end-card-return-token",
          };
        }
        return titleDiscovery();
      }
      if (command === "reset_game") {
        return { state: gameCompleteState(false), thumbnailCapture: null };
      }
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });
    render(Page);

    const cta = screen.getByRole("button", { name: /返回標題畫面/ });
    await user.click(cta);
    expect(attempts).toBe(1);
    let failure = await screen.findByRole("dialog", {
      name: "無法返回標題畫面",
    });
    expect(screen.getByText("未完待續")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(failure).getByRole("button", { name: "重試" }),
      ).toHaveFocus(),
    );
    await user.click(within(failure).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(failure).not.toBeInTheDocument());
    await waitFor(() => expect(cta).toHaveFocus());
    expect(mocks.invoke).toHaveBeenCalledWith("cancel_persistence_failure", {
      failureToken: "end-card-return-token",
    });

    await user.click(screen.getByRole("button", { name: /返回標題畫面/ }));
    failure = await screen.findByRole("dialog", { name: "無法返回標題畫面" });
    await user.click(within(failure).getByRole("button", { name: "重試" }));
    expect(
      await screen.findByRole("main", { name: "主選單" }),
    ).toBeInTheDocument();
    expect(attempts).toBe(3);
  });

  it("restores focus to the open game menu, not the covered end-card, on return cancellation", async () => {
    const user = userEvent.setup();
    gameState.value = gameCompleteState();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "return_to_title") {
        throw {
          code: "saveWriteFailed",
          message: "返回標題前無法儲存",
          failureToken: "menu-return-token",
        };
      }
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });
    render(Page);

    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    const returnButton = within(menu).getByRole("button", {
      name: "返回標題畫面",
    });
    await user.click(returnButton);
    const failure = await screen.findByRole("dialog", {
      name: "無法返回標題畫面",
    });
    await user.click(within(failure).getByRole("button", { name: "取消" }));

    await waitFor(() => expect(returnButton).toHaveFocus());
  });

  it("returns the Rust discovery snapshot to title without rediscovering and focuses Continue", async () => {
    const user = userEvent.setup();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const returned = titleDiscovery(validSlotStatus("return-save"));
    let listCalls = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "return_to_title") return returned;
      if (command === "list_saves") {
        listCalls += 1;
        return titleDiscovery();
      }
      if (command === "list_scenes") return sceneNavigationIndex;
      if (command === "get_persistence_status") {
        return { type: "healthy" };
      }
      if (command === "get_thumbnail_activity") {
        return { type: "idle" };
      }
      if (command === "get_exit_status") return { type: "idle" };
      return {};
    });
    render(Page);

    expect(
      screen.queryByRole("main", { name: "主選單" }),
    ).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(dialog).getByRole("button", { name: "返回標題畫面" }),
    );

    expect(
      await screen.findByRole("main", { name: "主選單" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "遊戲選單" }),
    ).not.toBeInTheDocument();
    expect(listCalls).toBe(0);
    const continueButton = screen.getByRole("button", { name: "繼續遊戲" });
    expect(continueButton).toHaveFocus();
    expect(
      focus.mock.calls[focus.mock.contexts.lastIndexOf(continueButton)],
    ).toEqual([{ preventScroll: true }]);
  });

  it("keeps gameplay on Return failure and retains the exact token through the second confirmation", async () => {
    const user = userEvent.setup();
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    let discardArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "return_to_title") {
          throw {
            code: "saveWriteFailed",
            message: "返回標題前無法儲存",
            failureToken: "opaque-return-token",
          };
        }
        if (command === "return_to_title_without_saving") {
          discardArgs = args as Record<string, unknown>;
          return titleDiscovery();
        }
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") {
          return { type: "idle" };
        }
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const rootMenu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(rootMenu).getByRole("button", { name: "返回標題畫面" }),
    );

    const failure = await screen.findByRole("dialog", {
      name: "無法返回標題畫面",
    });
    expect(gameState.value).not.toBeNull();
    expect(
      within(failure).getByRole("button", { name: "重試" }),
    ).toBeInTheDocument();
    expect(
      within(failure).getByRole("button", { name: "取消" }),
    ).toBeInTheDocument();
    await user.click(
      within(failure).getByRole("button", {
        name: "不儲存並返回標題畫面",
      }),
    );

    const confirmation = await screen.findByRole("dialog", {
      name: "確認不儲存並返回標題畫面",
    });
    expect(gameState.value).not.toBeNull();
    await user.click(
      within(confirmation).getByRole("button", {
        name: "不儲存並返回標題畫面",
      }),
    );

    await waitFor(() => expect(discardArgs).not.toBeNull());
    expect(discardArgs).toEqual({ failureToken: "opaque-return-token" });
    expect(gameState.value).toBeNull();
    const newGameButton = screen.getByRole("button", { name: "開始新遊戲" });
    expect(newGameButton).toHaveFocus();
    expect(
      focus.mock.calls[focus.mock.contexts.lastIndexOf(newGameButton)],
    ).toEqual([{ preventScroll: true }]);
  });

  it("cancels a Return challenge with its exact token before Escape restores the game menu", async () => {
    const user = userEvent.setup();
    let cancelArgs: Record<string, unknown> | null = null;
    mocks.invoke.mockImplementation(
      async (command: string, args?: Record<string, unknown>) => {
        if (command === "return_to_title") {
          throw {
            code: "saveWriteFailed",
            message: "返回標題前無法儲存",
            failureToken: "return-cancel-token",
          };
        }
        if (command === "cancel_persistence_failure") {
          cancelArgs = args as Record<string, unknown>;
          return null;
        }
        if (command === "list_scenes") {
          return sceneNavigationIndex;
        }
        if (command === "get_persistence_status") {
          return { type: "healthy" };
        }
        if (command === "get_thumbnail_activity") {
          return { type: "idle" };
        }
        if (command === "get_exit_status") return { type: "idle" };
        return {};
      },
    );

    render(Page);
    await user.keyboard("{Escape}");
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(menu).getByRole("button", { name: "返回標題畫面" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "無法返回標題畫面" }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(cancelArgs).toEqual({ failureToken: "return-cancel-token" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "無法返回標題畫面" }),
    ).not.toBeInTheDocument();
    expect(menu).toBeInTheDocument();
  });
});

describe("+page story clearance on game complete", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    __resetStoryClearanceWarningLatches();
    window.localStorage.clear();
    gameState.value = gameCompleteState();
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
    window.localStorage.clear();
    __resetStoryClearanceWarningLatches();
  });

  it("persists the cleared-once flag to localStorage when gameComplete is observed", async () => {
    // The page's $effect watches gameState.value.mode.type === "gameComplete"
    // and calls saveStoryClearedOnce() the first time it observes that mode.
    // This is a behavioral test (not a source-string pin): it renders the real
    // page, lets the effect run, and asserts the flag is actually persisted.
    expect(window.localStorage.getItem(STORY_CLEARED_STORAGE_KEY)).toBeNull();

    render(Page);

    await waitFor(() => {
      expect(window.localStorage.getItem(STORY_CLEARED_STORAGE_KEY)).toBe(
        "true",
      );
    });
  });

  it("does not persist the cleared-once flag at an in-progress (to be continued) boundary", async () => {
    // Exhausting an in-progress final chapter is terminal but not a story
    // clear: the end card says 未完待續 and production replay stays locked.
    gameState.value = gameCompleteState(false);

    render(Page);

    expect(await screen.findByText("未完待續")).toBeInTheDocument();
    expect(screen.queryByText("案件結案")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORY_CLEARED_STORAGE_KEY)).toBeNull();
  });
});

describe("+page scene jump closes the escape menu", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("closes the escape menu after a successful scene selection", async () => {
    // Behavioral test (not a source-string pin): opens the real Escape menu,
    // enters the Scene Select submenu, clicks a scene, and asserts the menu
    // dialog disappears once jumpToScene resolves. The scene index is served
    // through the direct Tauri command mock.
    const user = userEvent.setup();
    render(Page);

    // Open the Escape menu.
    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

    // Enter the Scene Select submenu.
    await user.click(within(dialog).getByRole("button", { name: /場景跳轉/ }));

    // The panel auto-expands the current chapter (chapter_1) and lists
    // scene_2. Wait for the index to load and the scene button to appear.
    const sceneButton = await screen.findByRole("button", {
      name: /第二場景/,
    });
    await user.click(sceneButton);

    // The menu must close once the jump resolves (success path), revealing
    // the jumped scene instead of trapping it behind the modal scrim.
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "遊戲選單" }),
      ).not.toBeInTheDocument();
    });
    expect(gameState.value?.scene.id).toBe("scene_2");
  });
});

describe("+page scene navigation retries after return to title", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("re-attempts the index load on a fresh game after a prior failure", async () => {
    // Regression guard: a failed scene-index load sets latches
    // (sceneNavigationError / sceneNavigationRequested) that suppress the
    // auto-load $effect. Closing the case (the real return-to-title path)
    // must clear those latches so a subsequent game session re-attempts the
    // load instead of inheriting the stale failure. Asserted by counting
    // list_scenes command calls across the session boundary.
    let listScenesCallCount = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_scenes") {
        listScenesCallCount += 1;
        if (listScenesCallCount === 1) {
          throw { code: "sceneNavigationFailed", message: "index unavailable" };
        }
        return sceneNavigationIndex;
      }
      if (command === "return_to_title") {
        return titleDiscovery();
      }
      return {};
    });

    const user = userEvent.setup();
    render(Page);

    // First load fires and fails.
    await waitFor(() => {
      expect(listScenesCallCount).toBe(1);
    });

    // Close the case through the real UI path — handleCloseCase resets the
    // scene-nav latches synchronously before returning to the title.
    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(dialog).getByRole("button", { name: "返回標題畫面" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("main", { name: "主選單" })).toBeInTheDocument();
    });

    // Start a fresh game. Without the latch reset, the stale
    // error/requested latches would keep the load $effect from re-firing.
    seedGameState();

    await waitFor(() => {
      expect(listScenesCallCount).toBe(2);
    });
  });

  it("ignores stale scene-index failures that resolve after closing the case", async () => {
    // Race regression: if the user closes the case while the initial
    // list_scenes request is still pending, a later failure resolves and
    // re-sets sceneNavigationError AFTER the close-case / title-reset path
    // already cleared the latches. The title-screen reset effect only
    // reruns on gameState.value changes, so the stale error outlives the
    // reset and suppresses the next session's auto-load. The load must
    // detect it was superseded and drop the stale result.
    let rejectFirstLoad!: (error: unknown) => void;
    const firstLoad = new Promise<never>((_, reject) => {
      rejectFirstLoad = reject;
    });
    let listScenesCallCount = 0;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_scenes") {
        listScenesCallCount += 1;
        if (listScenesCallCount === 1) return firstLoad;
        return sceneNavigationIndex;
      }
      if (command === "return_to_title") {
        return titleDiscovery();
      }
      return {};
    });

    const user = userEvent.setup();
    render(Page);

    // First load fires and is pending.
    await waitFor(() => {
      expect(listScenesCallCount).toBe(1);
    });

    // Close the case while the first load is still in flight.
    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(
      within(dialog).getByRole("button", { name: "返回標題畫面" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("main", { name: "主選單" })).toBeInTheDocument();
    });

    // The stale first load now resolves with failure AFTER the close-case
    // path cleared the latches. Without the generation guard, this would
    // re-set sceneNavigationError = true and suppress the next session's
    // auto-load.
    let firstLoadRejected = false;
    rejectFirstLoad({
      code: "sceneNavigationFailed",
      message: "index unavailable",
    });
    firstLoadRejected = true;
    // Wait for the stale rejection to fully settle before starting the next
    // session. Flush the remaining microtasks (rejection/catch/gen check) via
    // a macrotask so the stale load has fully returned.
    await waitFor(() => {
      expect(firstLoadRejected).toBe(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Start a fresh game. The auto-load $effect must re-fire despite the
    // stale failure having resolved after the reset.
    seedGameState();

    await waitFor(() => {
      expect(listScenesCallCount).toBe(2);
    });
  });
});

describe("+page scene navigation eligibility gate (production)", () => {
  // sceneNavigationEnabled = `import.meta.env.DEV || storyClearedOnce`.
  // Vitest defaults import.meta.env.DEV to true, so the production branch
  // (DEV=false, gated on cleared-once) is never exercised by the rest of the
  // suite. These tests flip DEV=false so a regression that dropped or
  // inverted the cleared-once gate fails here instead of slipping through.
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    __resetStoryClearanceWarningLatches();
    window.localStorage.clear();
    seedGameState();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
    window.localStorage.clear();
    __resetStoryClearanceWarningLatches();
  });

  it("hides the scene-select entry when DEV=false and the story is not cleared", async () => {
    vi.stubEnv("DEV", false);
    const user = userEvent.setup();
    render(Page);

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

    expect(
      within(dialog).queryByRole("button", { name: /場景跳轉/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the scene-select entry when DEV=false but the story has been cleared", async () => {
    vi.stubEnv("DEV", false);
    window.localStorage.setItem(STORY_CLEARED_STORAGE_KEY, "true");

    const user = userEvent.setup();
    render(Page);

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });

    expect(
      await within(dialog).findByRole("button", { name: /場景跳轉/ }),
    ).toBeInTheDocument();
  });
});

describe("+page active primary objective HUD", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("shows only the active uncompleted primary objective in the exploration HUD", async () => {
    const user = userEvent.setup();
    const state = currentState();
    state.scene = {
      kind: "investigation",
      id: "inv_scene",
      title: "調査開始",
      summary: "",
      index: 0,
      total: 1,
      currentSublocationId: "coffee_shop",
      map: null,
      visibleSublocations: [
        {
          id: "coffee_shop",
          label: "KAGAMI 證據摘要審查室",
          sceneTag: "雨夜喫茶店",
          hotspots: [],
          characters: [],
        },
      ],
    };
    state.mode = {
      type: "explore",
      presentFeedback: null,
      sublocationId: "coffee_shop",
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
    };
    state.story.objectives = [
      {
        id: "objective_follow_witness",
        label: "追查雨夜目擊者並確認每份證詞與現場紀錄之間的矛盾",
        summary: "找出目擊者隱瞞的證詞。",
        kind: "primary",
        sortOrder: 10,
        completed: false,
        activePrimary: true,
      },
      {
        id: "objective_archived",
        label: "已完成的舊目標",
        summary: "這不應再顯示。",
        kind: "primary",
        sortOrder: 1,
        completed: true,
        activePrimary: true,
      },
    ];
    gameState.value = state;

    render(Page);

    const objectiveHud = await screen.findByRole("status", {
      name: "主要目標",
    });
    expect(
      within(objectiveHud).getByRole("region", { name: "主要目標內容" }),
    ).toHaveAttribute("tabindex", "0");
    expect(objectiveHud).toHaveTextContent(
      "追查雨夜目擊者並確認每份證詞與現場紀錄之間的矛盾",
    );
    expect(screen.getAllByText("KAGAMI 證據摘要審查室")).toHaveLength(2);
    expect(objectiveHud).not.toHaveTextContent("已完成的舊目標");
    expect(screen.getAllByRole("status", { name: "主要目標" })).toHaveLength(1);
    expect(
      screen.getByRole("navigation", { name: "地點導航" }),
    ).toBeInTheDocument();

    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    await user.click(trigger);
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: /繼續調查/ }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("+page Analysis dialogue menu", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("hands focus to the advance button when Escape closes the menu during dialogue", async () => {
    const user = userEvent.setup();
    render(Page);

    await user.click(screen.getByRole("button", { name: "遊戲選單" }));
    await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "推進對話" })).toHaveFocus(),
    );
  });

  it("hands focus to the advance button when RESUME is pressed by keyboard during dialogue", async () => {
    const user = userEvent.setup();
    render(Page);

    await user.click(screen.getByRole("button", { name: "遊戲選單" }));
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await waitFor(() =>
      expect(
        within(menu).getByRole("button", { name: /繼續調查/ }),
      ).toHaveFocus(),
    );
    await user.keyboard(" ");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "推進對話" })).toHaveFocus(),
    );
  });

  it("opens from a same-scene Analysis intro dialogue and hands focus to the advance button", async () => {
    const state = currentState();
    state.scene = {
      kind: "analysis",
      id: "analysis_scene_8_5",
      title: "分析工作台",
      summary: "",
      index: 0,
      total: 1,
      activeBoardId: "board_1",
      actionToken: {
        sceneId: "analysis_scene_8_5",
        activeBoardId: "board_1",
        durableRevision: 0,
      },
      availableBoardIds: ["board_1"],
      backgroundAssetId: null,
      bgm: null,
      bgs: null,
      visibleBoards: [],
    };
    if (state.mode.type !== "dialogue") throw new Error("expected dialogue");
    state.mode.queueToken.sceneId = state.scene.id;
    gameState.value = state;

    const user = userEvent.setup();
    render(Page);
    expect(
      document.querySelector(".shell.analysis-presentation"),
    ).not.toBeNull();
    expect(document.querySelector(".shell > header")).toBeNull();
    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    await user.click(trigger);
    const menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: /繼續調查/ }));
    const advance = screen.getByRole("button", { name: "推進對話" });
    await waitFor(() => expect(advance).toHaveFocus());
    for (const key of ["{Enter}", " "]) {
      trigger.focus();
      await user.keyboard(key);
      const reopened = await screen.findByRole("dialog", { name: "遊戲選單" });
      await user.click(
        within(reopened).getByRole("button", { name: /繼續調查/ }),
      );
      await waitFor(() => expect(advance).toHaveFocus());
    }
    expect(
      mocks.invoke.mock.calls.some(
        ([command]) => command === "advance_dialogue",
      ),
    ).toBe(false);
  });
});

describe("+page Case File menu integration", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    presentationState.sessionEpoch = 0;
    seedGameState();
  });

  afterEach(() => {
    cleanup();
    presentationState.sessionEpoch = 0;
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  it("preserves the chosen Case File section across menu reopen and resets it for a replacement session", async () => {
    const user = userEvent.setup();
    render(Page);

    await user.keyboard("{Escape}");
    let menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: /案件檔案/ }));
    const evidenceTab = await screen.findByRole("tab", { name: /證物/ });
    await user.click(evidenceTab);
    expect(evidenceTab).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    menu = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(menu).getByRole("button", { name: /案件檔案/ }));
    expect(
      await screen.findByRole("tab", { name: /證物/, selected: true }),
    ).toBeInTheDocument();

    presentationState.sessionEpoch += 1;

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: "遊戲選單" }),
      ).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /案件檔案/ }));
    expect(
      await screen.findByRole("tab", { name: /目標/, selected: true }),
    ).toBeInTheDocument();
  });

  it("opens the requested Case File section from each interrogation menu launcher", async () => {
    const user = userEvent.setup();
    gameState.value = interrogationMenuState();

    render(Page);

    await user.click(screen.getByRole("button", { name: "案件檔案" }));
    expect(
      await screen.findByRole("tab", { name: /目標/, selected: true }),
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "遊戲選單" })).toBeNull();
    });

    await user.click(screen.getByRole("button", { name: "證物櫃 02" }));
    expect(
      await screen.findByRole("tab", { name: /證物/, selected: true }),
    ).toBeInTheDocument();
  });
});

// HPA-274 Task 1: the title-screen replay slice. jsdom cannot decode media,
// so these tests mock HTMLMediaElement and prove the page-level contract:
// trusted-click playback, audio suspension ordering, Escape consumption,
// menu inert, focus restore and the E2E footer fallback — not playback.
describe("+page chapter-opening replay slice", () => {
  let canvasGetContextSpy: MockInstance<
    typeof HTMLCanvasElement.prototype.getContext
  >;
  let playMock: ReturnType<typeof vi.fn>;
  let pauseMock: ReturnType<typeof vi.fn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    canvasGetContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
    playMock = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(
        vi.fn(async () => undefined),
      ) as unknown as ReturnType<typeof vi.fn>;
    pauseMock = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(vi.fn()) as unknown as ReturnType<typeof vi.fn>;
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(vi.fn());
    mocks.invoke.mockReset();
    mocks.syncGameplayAudioMode.mockReset();
    mocks.syncMainMenuAudio.mockReset();
    mocks.suspendGameplayAudio.mockReset();
    mocks.disposeGameplayAudio.mockReset();
    // userEvent-based tests fire pointerdown, which reaches GameplayAudio's
    // unlock listener; the SFX-preload tests assert exact call counts.
    mocks.preloadKnownGameplaySfx.mockReset();
    mocks.resolveOpeningUrl.mockReset();
    mocks.resolveOpeningUrl.mockResolvedValue(
      "asset://localhost/resources/openings/chapter_1.mp4",
    );
    mocks.markOpeningSeen.mockReset();
    mocks.openingSeen = false;
    mocks.shouldAutoPlay.mockReset();
    mocks.shouldAutoPlay.mockImplementation(
      () => !mocks.openingSeen && !import.meta.env.VITE_E2E,
    );
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    canvasGetContextSpy.mockRestore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  // The persistence store's start() always settles with a warning in this
  // harness (jsdom has no Tauri event internals, so the listen subscription
  // fails after the status reads). Awaiting it pins the async tail: without
  // this, a start() left pending across afterEach would resolve against the
  // next test's freshly reset invoke mock and clobber exitStatus.
  async function waitForStoreSettled(): Promise<void> {
    await waitFor(() =>
      expect(warnSpy).toHaveBeenCalledWith(
        "[Persistence] Status store unavailable",
        expect.any(TypeError),
      ),
    );
  }

  function mockTitleCommands(): void {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      throw new Error("[TITLE-HARNESS] unexpected command: " + command);
    });
  }

  function activeOverlay(): Element | null {
    return document.querySelector(".opening-overlay.active");
  }

  async function startReplay(): Promise<ReturnType<typeof screen.findByRole>> {
    mockTitleCommands();
    const user = userEvent.setup();
    render(Page);
    const replay = await screen.findByRole("button", {
      name: "重看開場動畫",
    });
    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    await waitForStoreSettled();
    await waitFor(() => expect(replay).toBeEnabled());
    await user.click(replay);
    await waitFor(() => expect(activeOverlay()).not.toBeNull());
    return replay;
  }

  function titleVideo(): HTMLVideoElement {
    const video = document.querySelector("video");
    expect(video).not.toBeNull();
    return video as HTMLVideoElement;
  }

  // Real engines set `ended` before firing the ended event; jsdom keeps the
  // flag false forever, so mark the state before dispatching.
  function endPlayback(): void {
    const video = titleVideo();
    Object.defineProperty(video, "ended", { value: true, configurable: true });
    video.dispatchEvent(new Event("ended"));
  }

  it("keeps replay disabled until the opening source resolves, then enables it reactively", async () => {
    let resolveUrl!: (url: string) => void;
    mocks.resolveOpeningUrl.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveUrl = resolve;
        }),
    );
    mockTitleCommands();
    render(Page);
    const replay = await screen.findByRole("button", {
      name: "重看開場動畫",
    });
    await waitForStoreSettled();

    expect(replay).toBeDisabled();
    resolveUrl("asset://localhost/resources/openings/chapter_1.mp4");
    await waitFor(() => expect(replay).toBeEnabled());
  });

  it("suspends menu audio before the video starts, plays inert, then resumes on completion", async () => {
    const replay = await startReplay();

    // The trusted click suspended the title mix before starting playback.
    expect(mocks.suspendGameplayAudio).toHaveBeenCalledTimes(1);
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(mocks.suspendGameplayAudio.mock.invocationCallOrder[0]).toBeLessThan(
      playMock.mock.invocationCallOrder[0],
    );

    // While playback is active the menu is inert and the menu BGM sync is
    // gated: no restart between the suspend and the video's finish. (jsdom
    // does not reflect the inert attribute; assert the IDL property, same
    // convention as MainMenu.test.ts.)
    expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(true);
    // The scroll surface (and its scrollbar) hides behind the suppression
    // class only while the opening plays.
    expect(document.querySelector<HTMLElement>(".lyra-menu")).toHaveClass(
      "scroll-suppressed",
    );
    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);

    endPlayback();

    await waitFor(() => {
      expect(activeOverlay()).toBeNull();
      // Replay exit resumes the menu BGM through the normal sync.
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(2);
      expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(
        false,
      );
      expect(document.querySelector<HTMLElement>(".lyra-menu")).not.toHaveClass(
        "scroll-suppressed",
      );
      expect(replay).toHaveFocus();
    });
    expect(pauseMock).toHaveBeenCalledTimes(1);
  });

  it("does not restart replay from a repeated Enter after focus returns from Skip", async () => {
    const replay = await startReplay();
    fireEvent.click(screen.getByRole("button", { name: /跳過/ }));
    await waitFor(() => {
      expect(activeOverlay()).toBeNull();
      expect(replay).toHaveFocus();
    });
    expect(playMock).toHaveBeenCalledTimes(1);

    const repeat = new KeyboardEvent("keydown", {
      key: "Enter",
      repeat: true,
      cancelable: true,
      bubbles: true,
    });
    replay.dispatchEvent(repeat);
    expect(repeat.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(activeOverlay()).toBeNull();

    // A later pointer activation remains a fresh, intentional replay.
    fireEvent.click(replay);
    await waitFor(() => expect(activeOverlay()).not.toBeNull());
    expect(playMock).toHaveBeenCalledTimes(2);
  });

  it("consumes repeated Escape keydowns and finishes on the first non-repeated one", async () => {
    await startReplay();

    // A bubble-phase window listener behind the capture handler proves the
    // Escape is consumed (propagation blocked), not merely defaulted.
    const propagated = vi.fn();
    window.addEventListener("keydown", propagated);
    try {
      const repeat = new KeyboardEvent("keydown", {
        key: "Escape",
        repeat: true,
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(repeat);
      expect(repeat.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
      expect(activeOverlay()).not.toBeNull();
      expect(mocks.suspendGameplayAudio).toHaveBeenCalledTimes(1);

      const first = new KeyboardEvent("keydown", {
        key: "Escape",
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(first);
      expect(first.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", propagated);
    }

    await waitFor(() => {
      expect(activeOverlay()).toBeNull();
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(2);
    });
    // Exactly one finish: the repeat did not double-fire.
    expect(pauseMock).toHaveBeenCalledTimes(1);
  });

  it("keeps Tab and Shift+Tab trapped through the route after a letterbox click", async () => {
    await startReplay();

    // Letterbox click: focus lands on the overlay root, which is not in the
    // trap's control list — the root-focus path of trapDialogTabKey.
    const overlayRoot = document.querySelector(
      ".opening-overlay.active",
    ) as HTMLElement;
    fireEvent.click(overlayRoot);
    expect(document.activeElement).toBe(overlayRoot);

    const propagated = vi.fn();
    window.addEventListener("keydown", propagated);
    try {
      // Tab moves from the root to the first (only) control: Skip.
      const tab = new KeyboardEvent("keydown", {
        key: "Tab",
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(tab);
      expect(tab.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
      const skip = screen.getByRole("button", { name: /跳過/ });
      expect(document.activeElement).toBe(skip);

      // Shift+Tab wraps back: still inside the overlay, never escaping.
      const shiftTab = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(shiftTab);
      expect(shiftTab.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(skip);

      fireEvent.click(skip);
      await waitFor(() => expect(activeOverlay()).toBeNull());
    } finally {
      window.removeEventListener("keydown", propagated);
    }
  });

  // HPA-274 final fix: a click-only replay start (assistive technology,
  // element.click()) fires no pointerdown and no keydown, so GameplayAudio's
  // bubble-phase unlock listener is still armed when the opening consumes the
  // first key gesture in the route's capture handler. The consume branches
  // must note the gesture for audio before stopping propagation, or the SFX
  // preload is deferred to a later gesture.
  async function startReplayGestureless(): Promise<HTMLElement> {
    mockTitleCommands();
    render(Page);
    const replay = await screen.findByRole("button", {
      name: "重看開場動畫",
    });
    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    await waitForStoreSettled();
    await waitFor(() => expect(replay).toBeEnabled());
    // element.click() dispatches only a `click` event — no pointerdown.
    replay.click();
    await waitFor(() => expect(activeOverlay()).not.toBeNull());
    return replay;
  }

  it("still preloads gameplay SFX when the opening consumes a keydown after a click-only replay start", async () => {
    await startReplayGestureless();
    // The gestureless start fired no pointerdown/keydown: no preload yet.
    expect(mocks.preloadKnownGameplaySfx).not.toHaveBeenCalled();
    mocks.retryLockedGameplayAudio.mockReset();

    // Dispatched from body so it crosses window capture + bubble: the capture
    // handler consumes it (preventDefault + stopImmediatePropagation) before
    // GameplayAudio's bubble-phase unlock listener can observe the gesture,
    // yet preloadKnownGameplaySfx must already have run — exactly once.
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
      bubbles: true,
    });
    document.body.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    // The noted gesture warms the SFX cache only: no loop-mix retry.
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();

    await waitFor(() => expect(activeOverlay()).toBeNull());
  });

  it("still preloads gameplay SFX when the opening consumes a Tab after a click-only replay start", async () => {
    await startReplayGestureless();
    // The gestureless start fired no pointerdown/keydown: no preload yet.
    expect(mocks.preloadKnownGameplaySfx).not.toHaveBeenCalled();
    mocks.retryLockedGameplayAudio.mockReset();

    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
      bubbles: true,
    });
    document.body.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    // The noted gesture warms the SFX cache only: no loop-mix retry.
    expect(mocks.retryLockedGameplayAudio).not.toHaveBeenCalled();
  });

  it("plays explicit replay even when the chapter was already seen, without writing seen", async () => {
    mocks.openingSeen = true;
    const replay = await startReplay();

    // Seen state must not block the manual entry (and must not be written).
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
    endPlayback();

    await waitFor(() => {
      expect(activeOverlay()).toBeNull();
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(2);
      expect(replay).toHaveFocus();
    });
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
  });

  it("restores replay focus only after the DOM update removed the menu inert", async () => {
    const replay = await startReplay();

    // Real browsers reject .focus() on an inert descendant; record the
    // menu's inert state at the exact moment the restore focuses.
    let inertAtFocus: boolean | null = null;
    const focusSpy = vi.spyOn(replay, "focus");
    focusSpy.mockImplementation(function (
      this: HTMLElement,
      ...args: Parameters<typeof replay.focus>
    ) {
      inertAtFocus =
        document.querySelector<HTMLElement>(".lyra-menu")?.inert ?? null;
      HTMLElement.prototype.focus.apply(this, args);
    });

    endPlayback();

    // Synchronous tail of the ended dispatch: the state flip has not been
    // flushed yet — inert still on, focus not yet restored.
    expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    await waitFor(() => expect(replay).toHaveFocus());
    expect(inertAtFocus).toBe(false);
  });

  it("routes overlay Tab through the title capture handler without a second global listener", async () => {
    mockTitleCommands();
    const user = userEvent.setup();
    render(Page);
    const replay = await screen.findByRole("button", {
      name: "重看開場動畫",
    });
    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    await waitForStoreSettled();

    const added = vi.spyOn(window, "addEventListener");
    await user.click(replay);
    await waitFor(() => expect(activeOverlay()).not.toBeNull());

    // Activation must not add a second global keydown listener: the Tab
    // trap reuses the title window's existing capture keydown.
    expect(added.mock.calls.filter(([type]) => type === "keydown")).toEqual([]);

    // ...and Tab is still trapped through that routing.
    const skip = screen.getByRole("button", { name: /跳過/ });
    skip.focus();
    const tab = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
      bubbles: true,
    });
    window.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(skip);

    fireEvent.click(skip);
    await waitFor(() => expect(activeOverlay()).toBeNull());

    // Inactive again: the routed handler must not trap — the title's own
    // key routing stays untouched and the menu is reachable again.
    const tabAfter = new KeyboardEvent("keydown", {
      key: "Tab",
      cancelable: true,
      bubbles: true,
    });
    window.dispatchEvent(tabAfter);
    expect(tabAfter.defaultPrevented).toBe(false);
    const menuRoot = document.querySelector<HTMLElement>(".lyra-menu");
    expect(menuRoot?.inert).toBe(false);
  });

  it("aborts the pending request without side effects when the page unmounts", async () => {
    mockTitleCommands();
    const { unmount } = render(Page);
    const user = userEvent.setup();
    const replay = await screen.findByRole("button", {
      name: "重看開場動畫",
    });
    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    await user.click(replay);
    await waitFor(() => expect(activeOverlay()).not.toBeNull());

    await waitForStoreSettled();
    const beforeSync = mocks.syncMainMenuAudio.mock.calls.length;
    unmount();

    expect(activeOverlay()).toBeNull();
    // The aborted request settles without resuming the title BGM: the
    // whole page is going away, so there is no sync at all after unmount.
    expect(mocks.syncMainMenuAudio.mock.calls.length).toBe(beforeSync);
  });

  it("keeps the ordinary footer fallback in packaged E2E builds", async () => {
    mockTitleCommands();
    vi.stubEnv("VITE_E2E", "true");
    render(Page);
    await waitForStoreSettled();

    expect(await screen.findByText("— Continue? —")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重看開場動畫" })).toBeNull();
  });
});

// HPA-274 Task 2: the first-New-Game slice. jsdom cannot decode media, so
// these tests mock HTMLMediaElement and prove the page-level contract: an
// unseen eligible New Game plays the opening inside the trusted click and
// consumes seen on completion; seen/pending/unavailable/E2E entries bypass
// straight to persistence; the persistence helper owns the 重試 path; and
// Continue/manual load/scene jump never touch the player or the seen set —
// not actual decoding, which stays with the release gate.
describe("+page first New Game slice", () => {
  let canvasGetContextSpy: MockInstance<
    typeof HTMLCanvasElement.prototype.getContext
  >;
  let playMock: ReturnType<typeof vi.fn>;
  let pauseMock: ReturnType<typeof vi.fn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let startCalls = 0;

  function mockTitleCommands(
    start: (attempt: number) => Promise<unknown> = async () => ({
      state: currentState(),
      thumbnailCapture: null,
    }),
  ): void {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") return titleDiscovery();
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "start_game") {
        startCalls += 1;
        return await start(startCalls);
      }
      return {};
    });
  }

  beforeEach(() => {
    startCalls = 0;
    canvasGetContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);
    playMock = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(
        vi.fn(async () => undefined),
      ) as unknown as ReturnType<typeof vi.fn>;
    pauseMock = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(vi.fn()) as unknown as ReturnType<typeof vi.fn>;
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(vi.fn());
    mocks.invoke.mockReset();
    mocks.syncGameplayAudioMode.mockReset();
    mocks.syncMainMenuAudio.mockReset();
    mocks.suspendGameplayAudio.mockReset();
    mocks.disposeGameplayAudio.mockReset();
    mocks.resolveOpeningUrl.mockReset();
    mocks.resolveOpeningUrl.mockResolvedValue(
      "asset://localhost/resources/openings/chapter_1.mp4",
    );
    mocks.markOpeningSeen.mockReset();
    mocks.playerFinish.mockReset();
    mocks.openingSeen = false;
    mocks.shouldAutoPlay.mockReset();
    mocks.shouldAutoPlay.mockImplementation(
      () => !mocks.openingSeen && !import.meta.env.VITE_E2E,
    );
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    canvasGetContextSpy.mockRestore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    gameState.value = null;
    gameState.error = null;
    gameState.loading = false;
    gameState.inFlight = false;
  });

  // Same rationale as the replay slice: the persistence store's start()
  // always settles with a warning in this harness; awaiting it pins the
  // async tail so it cannot resolve against the next test's invoke mock.
  async function waitForStoreSettled(): Promise<void> {
    await waitFor(() =>
      expect(warnSpy).toHaveBeenCalledWith(
        "[Persistence] Status store unavailable",
        expect.any(TypeError),
      ),
    );
  }

  function activeOverlay(): Element | null {
    return document.querySelector(".opening-overlay.active");
  }

  async function waitForReadyVideo(): Promise<HTMLVideoElement> {
    return vi.waitFor(() => {
      const video = document.querySelector("video");
      expect(video).not.toBeNull();
      expect(video?.getAttribute("src")).not.toBeNull();
      return video as HTMLVideoElement;
    });
  }

  // Real engines set `ended` before firing the ended event; jsdom keeps the
  // flag false forever, so mark the state before dispatching. jsdom mocks
  // media events — this drives the component's event contract, not playback.
  function endPlayback(): void {
    const video = document.querySelector("video");
    expect(video).not.toBeNull();
    Object.defineProperty(video, "ended", { value: true, configurable: true });
    video!.dispatchEvent(new Event("ended"));
  }

  // The opening overlay is a dialog even while pre-mounted inactive; only
  // non-opening dialogs count as recovery dialogs here.
  function nonOpeningDialog(): HTMLElement | null {
    for (const dialog of document.querySelectorAll<HTMLElement>(
      '[role="dialog"]',
    )) {
      if (!dialog.classList.contains("opening-overlay")) return dialog;
    }
    return null;
  }

  // Samples the title-handoff DOM contract at every DOM mutation: the
  // handoff windows are one flush wide, and a MutationObserver callback
  // runs inside them, so waitFor's interval cannot jump the states over.
  // The invariant under test: once the opening has finished, the still-
  // mounted title stays inert under the black handoff cover until the
  // loading branch (success) or the recovery dialog (failure) takes over,
  // and the cover never sits over a recovery dialog.
  function observeTitleHandoff(): {
    states: string[];
    sample: () => void;
    stop: () => void;
  } {
    const states: string[] = [];
    const sample = (): void => {
      const menu = document.querySelector<HTMLElement>(".lyra-menu");
      const covered = document.querySelector(".starting-cover") !== null;
      if (menu === null) {
        states.push("unmounted");
      } else if (activeOverlay() !== null) {
        // Playback: inert under the overlay, and the cover must NOT render
        // (at z-index 100 it would hide the z-60 player and intercept Skip).
        states.push(menu.inert && !covered ? "playback" : "playback-fault");
      } else if (nonOpeningDialog() !== null) {
        // Settlement: the cover must not cover the recovery dialog.
        states.push(covered ? "cover-over-dialog" : "dialog-uncovered");
      } else {
        // The opening finished and the title is still mounted before
        // settlement: inert and covered, never interactive.
        states.push(menu.inert && covered ? "covered" : "uncovered-title");
      }
    };
    const observer = new MutationObserver(sample);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    return { states, sample, stop: () => observer.disconnect() };
  }

  async function renderSetTitle(): Promise<void> {
    render(Page);
    await waitFor(() =>
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1),
    );
    await waitForStoreSettled();
    await waitForReadyVideo();
  }

  it("plays the unseen opening, consumes seen, then starts persistence exactly once", async () => {
    const user = userEvent.setup();
    let resolveStart!: (result: unknown) => void;
    mockTitleCommands(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    await renderSetTitle();
    const newGame = await screen.findByRole("button", { name: "開始新遊戲" });

    await user.click(newGame);

    // Trusted click: suspend the title mix, then start playback in the same
    // stack; the title is inert under the overlay and nothing was persisted
    // yet. The handoff cover must NOT render during playback: at z-index 100
    // it would hide the z-60 player and intercept pointer clicks on Skip.
    expect(mocks.suspendGameplayAudio).toHaveBeenCalledTimes(1);
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(mocks.suspendGameplayAudio.mock.invocationCallOrder[0]).toBeLessThan(
      playMock.mock.invocationCallOrder[0],
    );
    expect(startCalls).toBe(0);
    expect(document.querySelector<HTMLElement>(".lyra-menu")?.inert).toBe(true);
    expect(document.querySelector(".starting-cover")).toBeNull();
    expect(activeOverlay()).not.toBeNull();

    endPlayback();

    // Completion consumes seen and hands off to persistence. From the
    // opening sealing (the overlay retires) until the loading branch settles
    // the handoff, the title must never flash interactive and must never be
    // uncovered: every sample with the menu still mounted finds it inert
    // under the black handoff cover — the finished opening leaves the title
    // mounted only in that covered state — and the title BGM must not resync
    // before settlement.
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
    const handoff = observeTitleHandoff();
    try {
      handoff.sample();
      await waitFor(() => {
        handoff.sample();
        expect(gameState.loading).toBe(true);
      });
      expect(handoff.states).not.toContain("playback-fault");
      expect(handoff.states).not.toContain("uncovered-title");
      expect(handoff.states).toContain("covered");
    } finally {
      // An assertion failure must not leak the observer into later tests.
      handoff.stop();
    }
    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);
    expect(startCalls).toBe(1);

    await screen.findByText("載入中...");

    resolveStart({ state: currentState(), thumbnailCapture: null });

    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(startCalls).toBe(1);
    // Normal handoff: the title audio controller is disposed before the
    // gameplay sync takes the mix over.
    expect(mocks.disposeGameplayAudio).toHaveBeenCalledTimes(1);
    expect(mocks.syncGameplayAudioMode).toHaveBeenCalledTimes(1);
    expect(mocks.disposeGameplayAudio.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.syncGameplayAudioMode.mock.invocationCallOrder[0]!,
    );
    expect(document.querySelector(".starting-cover")).toBeNull();
  });

  // Scoped re-review: loading unmounts the title GameplayAudio and dispose
  // clears the SFX-preload guard; the pending persistence wait's Escape
  // consume must stay a consume only — calling preloadKnownGameplaySfx
  // there would recreate the disposed controller for a second preload.
  it("does not re-preload SFX when Escape lands in the pending start wait after the opening", async () => {
    const user = userEvent.setup();
    mocks.preloadKnownGameplaySfx.mockReset();
    mocks.retryLockedGameplayAudio.mockReset();
    let resolveStart!: (result: unknown) => void;
    mockTitleCommands(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    await renderSetTitle();
    const newGame = await screen.findByRole("button", {
      name: "開始新遊戲",
    });

    await user.click(newGame);
    endPlayback();
    await waitFor(() => expect(gameState.loading).toBe(true));

    // The click's pointerdown was the first gesture: it preloaded SFX once
    // on the live title. Loading has since unmounted the title audio.
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
      bubbles: true,
    });
    document.body.dispatchEvent(escape);
    // Consumption unchanged: the handoff Escape is still swallowed…
    expect(escape.defaultPrevented).toBe(true);
    // …but the destroyed title audio must not be recreated for a preload.
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);

    resolveStart({ state: currentState(), thumbnailCapture: null });
    await waitFor(() => expect(gameState.value).not.toBeNull());
  });

  it("does not re-preload SFX when Escape lands in the pending start wait of the E2E bypass", async () => {
    const user = userEvent.setup();
    mocks.preloadKnownGameplaySfx.mockReset();
    mocks.retryLockedGameplayAudio.mockReset();
    vi.stubEnv("VITE_E2E", "true");
    let resolveStart!: (result: unknown) => void;
    mockTitleCommands(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    await renderSetTitle();
    const newGame = await screen.findByRole("button", {
      name: "開始新遊戲",
    });

    // The bypass never plays an opening: loading begins inside the click
    // stack. The first gesture preloaded once from the live title…
    await user.click(newGame);
    await waitFor(() => expect(gameState.loading).toBe(true));
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);

    // …and an Escape in the pending wait must not add a second preload —
    // no opening ever justified a handoff preload on this path.
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
      bubbles: true,
    });
    document.body.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(mocks.preloadKnownGameplaySfx).toHaveBeenCalledTimes(1);

    resolveStart({ state: currentState(), thumbnailCapture: null });
    await waitFor(() => expect(gameState.value).not.toBeNull());
  });

  it("resumes the title BGM with the recovery dialog when the persistence start fails", async () => {
    const user = userEvent.setup();
    let rejectStart!: (reason: unknown) => void;
    mockTitleCommands(
      () =>
        new Promise((_, reject) => {
          rejectStart = reject;
        }),
    );
    await renderSetTitle();
    const newGame = await screen.findByRole("button", { name: "開始新遊戲" });

    await user.click(newGame);

    // Playback completes, dispatches persistence, and stays pending: until
    // the deferred rejection settles it, no dialog may appear, the title
    // must never flash interactive or uncovered (it is either gone because
    // loading took over, or inert under the handoff cover), and the title
    // BGM must not resume — the completed playback attempt has already
    // consumed seen.
    endPlayback();
    const handoff = observeTitleHandoff();
    let dialog!: HTMLElement;
    try {
      handoff.sample();
      await waitFor(() => {
        handoff.sample();
        expect(gameState.loading).toBe(true);
      });
      expect(handoff.states).not.toContain("playback-fault");
      expect(handoff.states).not.toContain("uncovered-title");
      expect(handoff.states).toContain("covered");
      expect(nonOpeningDialog()).toBeNull();
      expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(1);
      expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
      expect(startCalls).toBe(1);

      rejectStart({
        code: "saveWriteFailed",
        message: "無法儲存新遊戲",
        failureToken: "new-game-token",
      });

      // Keep watching through the rejection and the recovery dialog remount:
      // the handoff cover must be gone by the time the dialog mounts — it
      // must not cover the recovery dialog.
      dialog = await waitFor(() => {
        handoff.sample();
        return screen.getByRole("dialog", { name: "無法儲存新遊戲" });
      });
      expect(handoff.states).not.toContain("cover-over-dialog");
      expect(handoff.states).not.toContain("uncovered-title");
    } finally {
      // An assertion failure must not leak the observer into later tests.
      handoff.stop();
    }
    expect(within(dialog).getByRole("button", { name: "重試" })).toBeEnabled();
    // The playback attempt itself completed, so the seen write stands.
    expect(mocks.markOpeningSeen).toHaveBeenCalledWith("chapter_1");
    expect(startCalls).toBe(1);
    // The title branch remounted: menu BGM resumes through the normal sync,
    // and the handoff cover is gone so the dialog is not obscured.
    expect(mocks.syncMainMenuAudio).toHaveBeenCalledTimes(2);
    expect(document.querySelector(".starting-cover")).toBeNull();
  });

  it("bypasses a pending URL, and 重試 retries persistence without playback or seen writes", async () => {
    const user = userEvent.setup();
    let resolveUrl!: (url: string | null) => void;
    const urlPromise = new Promise<string | null>((resolve) => {
      resolveUrl = resolve;
    });
    mocks.resolveOpeningUrl.mockImplementation(() => urlPromise);
    mockTitleCommands(async (attempt) => {
      if (attempt === 1) {
        throw {
          code: "saveWriteFailed",
          message: "無法儲存新遊戲",
          failureToken: "retry-token",
        };
      }
      return { state: currentState(), thumbnailCapture: null };
    });
    render(Page);
    await waitForStoreSettled();
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));

    // URL pending: immediate persistence bypass — no playback, no seen write.
    const dialog = await screen.findByRole("dialog", {
      name: "無法儲存新遊戲",
    });
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.suspendGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
    expect(startCalls).toBe(1);

    // The URL arrives while the recovery dialog is up — and it must be the
    // exact resolved URL (a missing video would make `?.getAttribute`
    // undefined, so compare against the value, never just non-null).
    resolveUrl("asset://localhost/resources/openings/chapter_1.mp4");
    await waitFor(() =>
      expect(document.querySelector("video")?.getAttribute("src")).toBe(
        "asset://localhost/resources/openings/chapter_1.mp4",
      ),
    );

    // 重試 reaches the persistence helper directly: exactly one more start
    // call, still no playback and no seen mutation.
    await user.click(within(dialog).getByRole("button", { name: "重試" }));
    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(startCalls).toBe(2);
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
  });

  it("starts immediately without playback or a seen write when the opening was already seen", async () => {
    mocks.openingSeen = true;
    const user = userEvent.setup();
    mockTitleCommands();
    await renderSetTitle();
    const newGame = await screen.findByRole("button", { name: "開始新遊戲" });

    await user.click(newGame);

    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.suspendGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
    expect(startCalls).toBe(1);
  });

  it("ignores a New Game click while an opening request is active", async () => {
    const user = userEvent.setup();
    mockTitleCommands();
    await renderSetTitle();
    const newGame = await screen.findByRole("button", { name: "開始新遊戲" });

    await user.click(newGame);
    expect(playMock).toHaveBeenCalledTimes(1);

    // jsdom does not enforce inert; the fresh-handler guard must refuse.
    await user.click(newGame);
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(startCalls).toBe(0);

    endPlayback();
    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(startCalls).toBe(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
  });

  it("consumes repeated Escape in the title-only handoff without a second skip", async () => {
    const user = userEvent.setup();
    let resolveStart!: (result: unknown) => void;
    mockTitleCommands(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    await renderSetTitle();
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));

    const propagated = vi.fn();
    window.addEventListener("keydown", propagated);
    try {
      // During playback the first Escape finishes the request — consumed.
      const playbackEscape = new KeyboardEvent("keydown", {
        key: "Escape",
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(playbackEscape);
      expect(playbackEscape.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();

      // Two microtask hops after the playback Escape finishes the request:
      // the seal flush has
      // retired the overlay and rendered the handoff cover, and the page
      // continuation has released openingActive — but the persistence
      // dispatch has not begun. This is the title-only handoff window,
      // before loading/inFlight begins, with the title still mounted.
      await Promise.resolve();
      await Promise.resolve();
      expect(gameState.loading).toBe(false);
      expect(gameState.inFlight).toBe(false);
      expect(startCalls).toBe(0);
      expect(document.querySelector<HTMLElement>(".lyra-menu")).not.toBeNull();
      expect(activeOverlay()).toBeNull();
      expect(document.querySelector(".starting-cover")).not.toBeNull();

      // Baseline observed directly on the player: the playback Escape above
      // is the one and only finish() call so far.
      expect(mocks.playerFinish).toHaveBeenCalledTimes(1);

      // A REPEATED Escape in that window must stay in the handoff branch:
      // consumed, with no second skip and no title action underneath. (A
      // repeated keydown can never fall through to the inFlight guard — the
      // repeat early-return above it returns without consuming — so this
      // consumption can only come from the handoff branch itself.)
      const pausesBeforeRepeated = pauseMock.mock.calls.length;
      const handoffEscape = new KeyboardEvent("keydown", {
        key: "Escape",
        cancelable: true,
        bubbles: true,
        repeat: true,
      });
      document.body.dispatchEvent(handoffEscape);
      expect(handoffEscape.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
      // No second skip around the repeated dispatch itself: finish() is not
      // called again — observed directly on the player, because an idle
      // finish() is a no-op that would not show in the pause count — and
      // the dispatch adds no media action.
      expect(mocks.playerFinish).toHaveBeenCalledTimes(1);
      expect(pauseMock.mock.calls.length).toBe(pausesBeforeRepeated);
      expect(startCalls).toBe(0);
      expect(nonOpeningDialog()).toBeNull();

      // The persistence dispatch follows the DOM flush that rendered the
      // handoff cover; while it stays
      // pending, a further non-repeated Escape is still consumed without a
      // second skip or any other action underneath. (The loading branch's
      // teardown of the player itself pauses the media once more.)
      await waitFor(() => expect(gameState.loading).toBe(true));
      const pausesAtHandoff = pauseMock.mock.calls.length;
      const lateEscape = new KeyboardEvent("keydown", {
        key: "Escape",
        cancelable: true,
        bubbles: true,
      });
      document.body.dispatchEvent(lateEscape);
      expect(lateEscape.defaultPrevented).toBe(true);
      expect(propagated).not.toHaveBeenCalled();
      // No second skip: the handoff Escape adds no media action and does
      // not call the player's finish() either.
      expect(pauseMock.mock.calls.length).toBe(pausesAtHandoff);
      expect(mocks.playerFinish).toHaveBeenCalledTimes(1);
      expect(startCalls).toBe(1);
    } finally {
      window.removeEventListener("keydown", propagated);
    }

    resolveStart({ state: currentState(), thumbnailCapture: null });
    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(startCalls).toBe(1);
    expect(mocks.markOpeningSeen).toHaveBeenCalledTimes(1);
  });

  it("never starts the game when the page unmounts mid-playback", async () => {
    const user = userEvent.setup();
    mockTitleCommands();
    const { unmount } = render(Page);
    await screen.findByRole("button", { name: "開始新遊戲" });
    await waitForStoreSettled();
    await waitForReadyVideo();

    await user.click(screen.getByRole("button", { name: "開始新遊戲" }));
    await waitFor(() => expect(activeOverlay()).not.toBeNull());

    unmount();
    // Let the aborted request's continuation settle: it must not resume the
    // start flow and must not consume seen.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(startCalls).toBe(0);
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
    // Teardown still paused the media (no sound bleeding past the page).
    expect(pauseMock).toHaveBeenCalledTimes(1);
  });

  it("never plays the opening or writes seen for Continue", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        return titleDiscovery(validSlotStatus("save-1"));
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "continue_game") {
        return { state: currentState(), thumbnailCapture: null };
      }
      return {};
    });
    render(Page);
    await waitForStoreSettled();
    const continueButton = await screen.findByRole("button", {
      name: "繼續遊戲",
    });
    await waitFor(() => expect(continueButton).toBeEnabled());

    await user.click(continueButton);

    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.suspendGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
  });

  it("never plays the opening or writes seen for a manual title load", async () => {
    const user = userEvent.setup();
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "list_saves") {
        return titleDiscovery(validSlotStatus("save-1"));
      }
      if (command === "get_persistence_status") return { type: "healthy" };
      if (command === "get_thumbnail_activity") return { type: "idle" };
      if (command === "get_exit_status") return { type: "idle" };
      if (command === "load_save") {
        return { state: currentState(), thumbnailCapture: null };
      }
      return {};
    });
    render(Page);
    await waitForStoreSettled();

    await user.click(await screen.findByRole("button", { name: "載入遊戲" }));
    // Selecting a valid slot in the title browser starts the load directly.
    await user.click(
      await screen.findByRole("button", { name: "選擇自動存檔 1" }),
    );

    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
  });

  it("never plays the opening or writes seen for an in-game scene jump", async () => {
    const user = userEvent.setup();
    stubInvokeForSceneNavigation();
    mocks.currentWindow.isFullscreen.mockResolvedValue(false);
    seedGameState();
    render(Page);

    await user.keyboard("{Escape}");
    const dialog = await screen.findByRole("dialog", { name: "遊戲選單" });
    await user.click(within(dialog).getByRole("button", { name: /場景跳轉/ }));
    await user.click(await screen.findByRole("button", { name: /第二場景/ }));

    await waitFor(() => expect(gameState.value?.scene.id).toBe("scene_2"));
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
  });

  it("keeps packaged E2E New Game direct without playback or seen writes", async () => {
    vi.stubEnv("VITE_E2E", "true");
    const user = userEvent.setup();
    mockTitleCommands();
    render(Page);
    await waitForStoreSettled();
    await user.click(await screen.findByRole("button", { name: "開始新遊戲" }));

    await waitFor(() => expect(gameState.value).not.toBeNull());
    expect(playMock).not.toHaveBeenCalled();
    expect(mocks.suspendGameplayAudio).not.toHaveBeenCalled();
    expect(mocks.markOpeningSeen).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "重看開場動畫" })).toBeNull();
  });
});
