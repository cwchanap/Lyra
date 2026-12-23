<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { Snippet } from "svelte";
  import {
    audioPreferences,
    updateAudioPreferences,
  } from "$lib/audio/gameplay-audio-runtime.svelte";
  import type { GameStateView, ObjectiveView } from "../state/types";
  import {
    closeTopmostEscapeClaim,
    escapeClaimed,
    escapeClaimWatermark,
  } from "$lib/state/escape-coordinator";
  import AudioSettings from "./AudioSettings.svelte";
  import GameAtmosphere from "./GameAtmosphere.svelte";
  import PrimaryObjectiveHud from "./PrimaryObjectiveHud.svelte";
  import MenuTrigger from "./MenuTrigger.svelte";

  let {
    gameState,
    onCloseCase,
    onSaveGame,
    onLoadGame,
    onReturnToTitle,
    onTopLayerEscape,
    disabled = false,
    open = $bindable(false),
    topLayerOpen = false,
    gameplayInert = false,
    sceneMenuEnabled = false,
    caseFileMenuEnabled = true,
    activePrimaryObjective = null,
    interrogationPresentation = false,
    analysisPresentation = false,
    gameMenuRequest = null,
    onGameMenuRequestHandled,
    caseFileRequest = null,
    onCaseFileRequestHandled,
    children,
    menu,
    sceneMenu,
  }: {
    gameState: GameStateView;
    onCloseCase: () => void;
    onSaveGame?: () => void;
    onLoadGame?: () => void;
    onReturnToTitle?: () => void;
    onTopLayerEscape?: () => void;
    disabled?: boolean;
    // Bound by +page.svelte so menu-triggered transitions (dossier reexamine)
    // can close the menu programmatically — otherwise the reexamine dialogue
    // renders behind this modal scrim. Self-manages via the fallback when no
    // parent binds (tests/standalone renders), preserving prior behavior.
    open?: boolean;
    topLayerOpen?: boolean;
    gameplayInert?: boolean;
    sceneMenuEnabled?: boolean;
    // Gates the Case File root-menu entry and its submenu. The `menu` snippet
    // is always passed from +page.svelte, but its body guards CaseFilePanel
    // on shouldShowCaseFile(mode) (false for gameComplete). Without this
    // flag the button would show in every mode and open an empty submenu after
    // completion. Mirrors the sceneMenuEnabled/sceneMenu split so the button
    // availability is decoupled from snippet presence.
    caseFileMenuEnabled?: boolean;
    activePrimaryObjective?: ObjectiveView | null;
    interrogationPresentation?: boolean;
    analysisPresentation?: boolean;
    gameMenuRequest?: {
      id: number;
      returnFocusTo: HTMLElement | null;
      allowWhileEscapeClaimed?: boolean;
    } | null;
    onGameMenuRequestHandled?: (id: number) => void;
    caseFileRequest?: { id: number; returnFocusTo: HTMLElement | null } | null;
    onCaseFileRequestHandled?: (id: number) => void;
    children: Snippet;
    menu?: Snippet;
    sceneMenu?: Snippet;
  } = $props();

  type MenuPanel = "scene" | "caseFile" | "sound" | null;

  let showChapterHud = $derived(
    gameState.mode.type !== "explore" &&
      !interrogationPresentation &&
      !analysisPresentation,
  );
  let showPrimaryObjectiveHud = $derived(
    gameState.mode.type !== "gameComplete",
  );
  let resumeButton: HTMLButtonElement | undefined = $state();
  let headerHeight = $state(0);
  let submenuBackButton: HTMLButtonElement | undefined = $state();
  let gameMenuPanel: HTMLDivElement | undefined = $state();
  let activeMenuPanel = $state<MenuPanel>(null);
  // The submenu that was opened from the root menu, so step-back (Escape or
  // BACK) can re-find and refocus the originating control rather than Resume.
  // We store the panel id (not the element) because the root-menu buttons are
  // destroyed/recreated when the submenu view toggles, so an element ref would
  // go stale. Mirrors the WAI-ARIA expectation that dismissing a sub-layer
  // returns focus to its trigger.
  let lastOpenedSubmenu: Exclude<MenuPanel, null> | null = null;
  let handledGameMenuRequestId = $state<number | null>(null);
  let handledCaseFileRequestId = $state<number | null>(null);
  let menuTitle = $derived(menuPanelTitle(activeMenuPanel));
  let menuContext = $derived(
    activeMenuPanel === null
      ? `FILE\u00a0${String(gameState.chapter.index + 1).padStart(2, "0")}`
      : "SUB\u00a0MENU",
  );
  let previouslyFocusedElement: HTMLElement | null = null;
  let mainElement: HTMLElement | undefined;
  // Claims registered before the menu opened are covered by it, not part of
  // its submenu. Only claims registered after this watermark may consume
  // Escape while a submenu is active.
  let menuEscapeClaimWatermark = 0;
  let chapterSummary: HTMLParagraphElement | undefined;
  let chapterSummaryScrollable = $state(false);

  function updateChapterSummaryScrollable(
    node: HTMLParagraphElement | undefined = chapterSummary,
  ) {
    chapterSummaryScrollable =
      gameState.mode.type === "dialogue" &&
      !!node &&
      node.scrollHeight > node.clientHeight + 1;
  }

  const focusableSelector = [
    "button:not(:disabled)",
    "[href]",
    "input:not(:disabled)",
    "select:not(:disabled)",
    "textarea:not(:disabled)",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  async function reassertFullscreenIfActive() {
    // Distinguish "no Tauri runtime" (silent) from real IPC failures
    // (logged). In browser/preview/test environments the Tauri module may
    // be absent (import fails) OR present but uninitialized
    // (`getCurrentWindow()` throws because the runtime bridge is missing) —
    // both are the expected no-runtime case and must stay silent. In
    // production Tauri the import and `getCurrentWindow()` always succeed,
    // so a failure in `isFullscreen()`/`setFullscreen()` is a real error
    // (permission revoked, window race) and must leave a diagnostic —
    // otherwise the menu opens but fullscreen reassertion silently no-ops
    // and the regression is invisible.
    let windowApi;
    try {
      windowApi = await import("@tauri-apps/api/window");
    } catch {
      return;
    }
    let currentWindow;
    try {
      currentWindow = windowApi.getCurrentWindow();
    } catch {
      return;
    }
    try {
      const wasFullscreen = await currentWindow.isFullscreen();
      if (wasFullscreen === true) {
        await currentWindow.setFullscreen(true);
      }
    } catch (error) {
      console.warn("[GameShell] fullscreen reassert failed:", error);
    }
  }

  async function openGameMenu(focusOrigin: HTMLElement | null = null) {
    const suppliedFocusOrigin = focusOrigin?.isConnected ? focusOrigin : null;

    if (!open) {
      const activeElement = suppliedFocusOrigin ?? document.activeElement;
      previouslyFocusedElement =
        activeElement instanceof HTMLElement ? activeElement : null;
      menuEscapeClaimWatermark = escapeClaimWatermark();
      activeMenuPanel = null;
      lastOpenedSubmenu = null;
      open = true;
      await tick();
      resumeButton?.focus();
    } else if (suppliedFocusOrigin) {
      previouslyFocusedElement = suppliedFocusOrigin;
    }
  }

  function tryOpenGameMenu(
    focusOrigin: HTMLElement | null = null,
    {
      allowWhileEscapeClaimed = false,
    }: { allowWhileEscapeClaimed?: boolean } = {},
  ) {
    if (
      disabled ||
      topLayerOpen ||
      gameplayInert ||
      open ||
      (focusOrigin &&
        (!focusOrigin.isConnected ||
          focusOrigin.closest("[inert]") ||
          focusOrigin.matches(":disabled"))) ||
      (allowWhileEscapeClaimed &&
        !focusOrigin?.matches("[data-interrogation-game-menu]")) ||
      (escapeClaimed() && !allowWhileEscapeClaimed)
    ) {
      return;
    }
    void reassertFullscreenIfActive();
    void openGameMenu(focusOrigin);
  }

  // Escape is the keyboard way out: during dialogue it hands focus to the
  // advance button, because a refocused 遊戲選單 trigger would make the next
  // Space reopen the menu instead of advancing.
  function closeGameMenu({ byEscape = false } = {}) {
    if (!open) {
      return;
    }

    activeMenuPanel = null;
    open = false;
    menuEscapeClaimWatermark = 0;
    const elementToRestore = previouslyFocusedElement;
    previouslyFocusedElement = null;

    void tick().then(() => {
      const advanceButton =
        byEscape && gameState.mode.type === "dialogue"
          ? mainElement?.querySelector<HTMLButtonElement>(".advance-button")
          : null;
      if (advanceButton) {
        advanceButton.focus();
      } else if (elementToRestore?.isConnected) {
        elementToRestore.focus();
      }
    });
  }

  function handleCloseCase() {
    closeGameMenu();
    onCloseCase();
  }

  function menuPanelTitle(panel: MenuPanel) {
    if (panel === "scene") return "場景跳轉";
    if (panel === "caseFile") return "案件檔案";
    if (panel === "sound") return "音訊設定";
    return "遊戲選單";
  }

  function openMenuPanel(panel: Exclude<MenuPanel, null>) {
    lastOpenedSubmenu = panel;
    activeMenuPanel = panel;
    void tick().then(() => {
      const target = gameMenuPanel?.querySelector<HTMLElement>(
        "[data-submenu-initial-focus]",
      );
      (target ?? submenuBackButton)?.focus();
    });
  }

  async function openRequestedCaseFile(request: {
    id: number;
    returnFocusTo: HTMLElement | null;
  }) {
    if (!caseFileMenuEnabled || !menu) {
      onCaseFileRequestHandled?.(request.id);
      return;
    }

    await openGameMenu(request.returnFocusTo);
    openMenuPanel("caseFile");
    onCaseFileRequestHandled?.(request.id);
  }

  function openRequestedGameMenu(request: {
    id: number;
    returnFocusTo: HTMLElement | null;
    allowWhileEscapeClaimed?: boolean;
  }) {
    tryOpenGameMenu(request.returnFocusTo, request);
    onGameMenuRequestHandled?.(request.id);
  }

  function closeMenuPanel() {
    const target = lastOpenedSubmenu;
    activeMenuPanel = null;
    lastOpenedSubmenu = null;
    // Return focus to the control that opened the submenu (not Resume) so
    // keyboard/SR users land back where they were. The root-menu buttons are
    // recreated when the submenu view closes, so re-find the trigger via its
    // data-opens marker after the re-render. Fall back to Resume if it's gone.
    void tick().then(() => {
      const openerButton = target
        ? gameMenuPanel?.querySelector<HTMLButtonElement>(
            `button[data-opens="${target}"]`,
          )
        : undefined;
      if (openerButton) {
        openerButton.focus();
      } else {
        resumeButton?.focus();
      }
    });
  }

  function handleGameMenuKeydown(event: KeyboardEvent) {
    if (event.key !== "Tab" || !gameMenuPanel) {
      return;
    }

    const focusableElements = Array.from(
      gameMenuPanel.querySelectorAll<HTMLElement>(focusableSelector),
    ).filter((element) => {
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    });

    if (focusableElements.length === 0) {
      event.preventDefault();
      gameMenuPanel.focus();
      return;
    }

    const firstElement = focusableElements[0];
    const lastElement = focusableElements.at(-1);

    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement?.focus();
      return;
    }

    if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  onMount(() => {
    // Global capture-phase Escape listener — the sole entry point for Escape.
    // capture:true + stopImmediatePropagation ensures Escape never reaches
    // dialogue/investigation controls behind the overlay, so they can't
    // intercept it before the menu toggles.
    //
    // Coexistence note: DialogueBox also registers a window keydown for the
    // L history-toggle shortcut and a Space/Enter advance fallback that only
    // fires when focus is on <body>/a non-interactive element (focused
    // interactive controls keep their native Space/Enter activation). Neither
    // handles Escape. capture + stopImmediatePropagation keeps the contract
    // one-directional — Escape is owned here, L and the body-focus Space/Enter
    // fallback stay owned by DialogueBox. Dialogue advance is primarily owned
    // by the visible advance button + click-to-advance .box; the window key
    // is only a focus-agnostic fallback for when the advance button is not
    // focused.
    //
    // Priority: submenu screens step back to the root menu before the menu
    // closes, because the submenu is the topmost layer. A submenu may also
    // host its own internal layer (Case File relation navigation) that claims
    // Escape via the escape-coordinator; that claim steps back within the
    // submenu before the submenu itself closes. The root menu itself still
    // closes before consulting any background overlay claim.
    // Then, if a nested overlay (e.g. the investigation topic popover) has
    // claimed Escape via the escape-coordinator, one Escape closes that
    // overlay instead of opening the menu — "close one layer per Escape."
    // Only when no overlay claims Escape does the menu open. Overlays claim
    // Escape through $lib/state/escape-coordinator; see InvestigationSceneSurface
    // for the popover usage.
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      // A composing Escape belongs to the focused field's IME, not to the
      // layer stack: it cancels the in-flight composition (e.g. a CJK term
      // in the evidence tray search) and must reach the input untouched —
      // cancelling it here would close the tray and discard the query.
      // macOS WebKit can deliver that cancelling Escape with
      // isComposing === false and keyCode === 229, so guard both.
      if (event.isComposing || event.keyCode === 229) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      // Ignore auto-repeated Escape keydowns. The "close one layer per
      // Escape" contract means one action per physical press, not one per
      // OS key-repeat tick (~30ms). Without this guard, holding Escape
      // dismisses queued acquisition popups in rapid succession.
      if (event.repeat) {
        return;
      }

      if (topLayerOpen) {
        onTopLayerEscape?.();
        return;
      }

      if (open) {
        if (activeMenuPanel !== null) {
          // A submenu may host its own internal layer — e.g. Case File
          // relation navigation ("返回上一項") — that claims Escape via the
          // escape-coordinator. Step back within that layer before closing
          // the submenu, honoring "close one layer per Escape" so a player
          // who followed a supporting-record or supersession link returns to
          // the source item instead of being bounced to the root menu.
          if (closeTopmostEscapeClaim(menuEscapeClaimWatermark)) {
            return;
          }
          closeMenuPanel();
          return;
        }
        closeGameMenu({ byEscape: true });
        return;
      }

      if (closeTopmostEscapeClaim()) {
        return;
      }

      tryOpenGameMenu();
    };

    window.addEventListener("keydown", handleKeydown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeydown, { capture: true });
    };
  });

  $effect(() => {
    void gameState.mode.type;
    void gameState.chapter.summary;
    updateChapterSummaryScrollable();
  });

  $effect(() => {
    if (!open && activeMenuPanel !== null) {
      activeMenuPanel = null;
    }
  });

  $effect(() => {
    const request = gameMenuRequest;
    if (!request || request.id === handledGameMenuRequestId) {
      return;
    }

    handledGameMenuRequestId = request.id;
    void openRequestedGameMenu(request);
  });

  $effect(() => {
    const request = caseFileRequest;
    if (!request || request.id === handledCaseFileRequestId) {
      return;
    }

    handledCaseFileRequestId = request.id;
    void openRequestedCaseFile(request);
  });
</script>

<div
  class={[
    "shell",
    {
      "analysis-presentation": analysisPresentation,
      "interrogation-presentation": interrogationPresentation,
      "ordinary-dialogue":
        gameState.mode.type === "dialogue" &&
        !interrogationPresentation &&
        !analysisPresentation,
    },
  ]}
  style:--shell-header-height={showChapterHud ? `${headerHeight + 1}px` : "0px"}
>
  <GameAtmosphere intensity={0.55} />

  {#if showChapterHud}
    <header inert={open || gameplayInert} bind:offsetHeight={headerHeight}>
      <div class="left">
        <span class="case-marker">
          <span class="diamond"></span>
          FILE&nbsp;{String(gameState.chapter.index + 1).padStart(
            2,
            "0",
          )}&nbsp;/&nbsp;{String(gameState.chapter.total).padStart(2, "0")}
        </span>
        <div class="title-row">
          <p class="eyebrow">
            第&nbsp;{gameState.chapter.index + 1}&nbsp;章&nbsp;·&nbsp;CHAPTER
          </p>
          <h1>{gameState.chapter.title}</h1>
        </div>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <p
          class="summary"
          tabindex={chapterSummaryScrollable ? 0 : undefined}
          data-dialogue-scroll-region={chapterSummaryScrollable
            ? ""
            : undefined}
          {@attach (node) => {
            chapterSummary = node;
            const update = () => updateChapterSummaryScrollable(node);
            update();
            window.addEventListener("resize", update);
            const observer = new ResizeObserver(update);
            observer.observe(node);
            void document.fonts?.ready.then(update, () => {});
            return () => {
              window.removeEventListener("resize", update);
              observer.disconnect();
              if (chapterSummary === node) chapterSummary = undefined;
            };
          }}
        >
          {gameState.chapter.summary}
        </p>
        {#if showPrimaryObjectiveHud}
          <PrimaryObjectiveHud
            objective={activePrimaryObjective}
            compact={gameState.mode.type === "dialogue"}
          />
        {/if}
      </div>
      <MenuTrigger {disabled} onOpen={tryOpenGameMenu} />
    </header>

    <div class="rule"></div>
  {/if}

  <main
    data-save-thumbnail-layout="main"
    inert={open || gameplayInert}
    bind:this={mainElement}
  >
    {#if analysisPresentation && gameState.mode.type === "dialogue"}
      <div class="analysis-dialogue-menu">
        <MenuTrigger {disabled} onOpen={tryOpenGameMenu} />
      </div>
    {/if}
    {@render children()}
  </main>

  {#if open}
    <div
      class="game-menu-scrim"
      data-save-thumbnail-exclude=""
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-menu-title"
      tabindex="-1"
      inert={topLayerOpen}
      onclick={(event) => {
        // Backdrop-dismiss: only close when the click lands on the scrim
        // itself (currentTarget), not when it bubbles up from inside the
        // panel. This replaces the panel-level stopPropagation so the panel
        // needs no click handler (and thus no ARIA role/keyboard handler
        // pairing that svelte-check would otherwise flag).
        if (event.target === event.currentTarget) {
          closeGameMenu();
        }
      }}
      onkeydown={handleGameMenuKeydown}
    >
      <div
        class="game-menu-panel"
        class:submenu={activeMenuPanel !== null}
        class:case-file={activeMenuPanel === "caseFile"}
        bind:this={gameMenuPanel}
        tabindex="-1"
      >
        {#if activeMenuPanel !== null}
          <button
            bind:this={submenuBackButton}
            type="button"
            class="submenu-back-button"
            onclick={closeMenuPanel}
          >
            <span>返回選單</span>
            <span class="en">BACK</span>
          </button>
        {/if}

        <div class="game-menu-heading">
          <span class="case-marker">
            <span class="diamond"></span>
            CASE&nbsp;MENU
          </span>
          <h2 id="game-menu-title">{menuTitle}</h2>
          <p>{menuContext}</p>
        </div>

        {#if activeMenuPanel === null}
          <div class="game-menu-actions">
            <button
              bind:this={resumeButton}
              type="button"
              class="primary"
              onclick={() => closeGameMenu()}
            >
              <span>繼續調查</span>
              <span class="en">RESUME</span>
            </button>
            {#if onSaveGame}
              <button
                type="button"
                aria-label="儲存遊戲"
                data-focus-target="save-game"
                onclick={onSaveGame}
              >
                <span>儲存遊戲</span>
                <span class="en">SAVE&nbsp;GAME</span>
              </button>
            {/if}
            {#if onLoadGame}
              <button
                type="button"
                aria-label="載入遊戲"
                data-focus-target="load-game"
                onclick={onLoadGame}
              >
                <span>載入遊戲</span>
                <span class="en">LOAD&nbsp;GAME</span>
              </button>
            {/if}
            {#if sceneMenuEnabled && sceneMenu}
              <button
                type="button"
                data-opens="scene"
                onclick={() => openMenuPanel("scene")}
              >
                <span>場景跳轉</span>
                <span class="en">SCENE&nbsp;SELECT</span>
              </button>
            {/if}
            {#if caseFileMenuEnabled && menu}
              <button
                type="button"
                data-opens="caseFile"
                onclick={() => openMenuPanel("caseFile")}
              >
                <span>案件檔案</span>
                <span class="en">CASE FILE</span>
              </button>
            {/if}
            <button
              type="button"
              data-opens="sound"
              onclick={() => openMenuPanel("sound")}
            >
              <span>音訊設定</span>
              <span class="en">SOUND</span>
            </button>
            <button
              type="button"
              aria-label="返回標題畫面"
              data-focus-target="return-to-title"
              onclick={onReturnToTitle ?? handleCloseCase}
              {disabled}
            >
              <span>返回標題畫面</span>
              <span class="en">RETURN&nbsp;TO&nbsp;TITLE</span>
            </button>
          </div>
        {:else}
          <div class="game-submenu">
            <div class="game-menu-extra">
              {#if activeMenuPanel === "scene" && sceneMenuEnabled && sceneMenu}
                {@render sceneMenu()}
              {:else if activeMenuPanel === "caseFile" && caseFileMenuEnabled && menu}
                {@render menu()}
              {:else if activeMenuPanel === "sound"}
                <AudioSettings
                  preferences={audioPreferences}
                  onUpdate={updateAudioPreferences}
                />
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .shell {
    position: relative;
    min-height: 100vh;
    color: var(--bone);
    isolation: isolate;
  }

  .shell.analysis-presentation,
  .shell.interrogation-presentation {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    min-height: 0;
    overflow: hidden;
  }

  header {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 32px;
    padding: 22px clamp(20px, 3vw, 40px) 18px;
  }

  .left {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1 1 360px;
    max-width: 720px;
    min-width: 0;
  }

  .case-marker {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-family: var(--impact);
    font-weight: 500;
    font-size: 11px;
    letter-spacing: 0.32em;
    color: var(--bone);
    padding: 6px 11px 5px;
    border: 1px solid var(--crimson);
    background: var(--crimson-soft);
    text-transform: uppercase;
  }

  .case-marker .diamond {
    width: 5px;
    height: 5px;
    background: var(--crimson);
    transform: rotate(45deg);
    box-shadow: 0 0 7px var(--crimson);
  }

  .title-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .eyebrow {
    margin: 0;
    font-family: var(--impact);
    font-weight: 500;
    font-size: 11px;
    letter-spacing: 0.32em;
    color: var(--cyan);
    text-transform: uppercase;
  }

  h1 {
    margin: 0;
    font-family: var(--display-jp);
    font-weight: 400;
    font-size: clamp(22px, 2.4vw, 30px);
    line-height: 1.05;
    letter-spacing: 0.06em;
    color: var(--bone);
    text-shadow: 2px 2px 0 var(--cell);
  }

  .summary {
    margin: 4px 0 0;
    color: var(--bone);
    font-family: var(--serif-jp);
    font-size: 13px;
    line-height: 1.55;
    max-width: 56ch;
  }

  @media (max-height: 700px) {
    .ordinary-dialogue header {
      gap: 6px;
      padding-top: 8px;
      padding-bottom: 8px;
      flex-wrap: nowrap;
    }

    .ordinary-dialogue .left {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      align-items: center;
      gap: 6px 12px;
    }

    .ordinary-dialogue .summary {
      margin: 0;
      max-height: 4.65em;
      overflow-y: auto;
      overflow-wrap: anywhere;
      scrollbar-width: thin;
    }

    .ordinary-dialogue .left :global(.primary-objective-hud) {
      max-height: 60px;
      padding: 4px 8px;
    }
  }

  .rule {
    position: relative;
    z-index: 2;
    height: 1px;
    margin: 0 clamp(20px, 3vw, 40px);
    background: linear-gradient(
      90deg,
      transparent,
      var(--rule-strong) 12%,
      var(--rule-strong) 88%,
      transparent
    );
  }

  main {
    position: relative;
    z-index: 2;
  }

  .analysis-dialogue-menu {
    position: fixed;
    top: 12px;
    right: clamp(20px, 3vw, 40px);
    z-index: 27;
  }

  .shell.analysis-presentation > main,
  .shell.interrogation-presentation > main {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  /* Analysis keeps the shared stage wrapper and backdrop, but the workbench
     must consume the remaining stage height rather than expanding below the
     fixed presentation viewport. */
  .shell.analysis-presentation > main > :global(.interrogation-stage) {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
  }

  .shell.analysis-presentation
    > main
    > :global(.interrogation-stage)
    > :global(.analysis-workbench) {
    flex: 1 1 0;
    min-height: 0;
  }

  .shell.interrogation-presentation
    > main
    > :global(.interrogation-stage.active) {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
    height: 100%;
  }

  .game-menu-scrim {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    place-items: center;
    padding: 24px;
    background:
      linear-gradient(rgba(6, 6, 10, 0.76), rgba(6, 6, 10, 0.82)),
      repeating-linear-gradient(
        to bottom,
        transparent 0,
        transparent 4px,
        rgba(0, 0, 0, 0.24) 5px
      );
    backdrop-filter: blur(5px);
  }

  .game-menu-panel {
    box-sizing: border-box;
    position: relative;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    gap: 22px;
    width: min(560px, calc(100vw - 48px));
    height: min(620px, calc(100dvh - 48px));
    padding: 24px;
    overflow: hidden;
    border: 1px solid var(--rule-strong);
    background: rgba(8, 8, 14, 0.94);
    box-shadow:
      0 20px 70px rgba(0, 0, 0, 0.48),
      inset 0 0 0 1px rgba(236, 228, 207, 0.05);
  }

  .game-menu-panel.case-file {
    width: min(1160px, calc(100vw - 48px));
    height: min(672px, calc(100dvh - 48px));
  }

  .game-menu-heading {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .game-menu-panel.submenu .game-menu-heading {
    padding-right: 128px;
  }

  .game-menu-heading h2,
  .game-menu-heading p {
    margin: 0;
  }

  .game-menu-heading h2 {
    font-family: var(--display-jp);
    font-weight: 400;
    font-size: 28px;
    line-height: 1;
    letter-spacing: 0.08em;
    color: var(--bone);
  }

  .game-menu-heading p {
    font-family: var(--impact);
    font-size: 11px;
    letter-spacing: 0.28em;
    color: var(--cyan);
  }

  .game-menu-actions {
    display: grid;
    align-content: start;
    gap: 10px;
    min-height: 0;
    overflow-y: auto;
  }

  .game-submenu {
    display: grid;
    min-height: 0;
  }

  .game-menu-actions button,
  .submenu-back-button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
    min-height: 52px;
    padding: 12px 14px;
    border: 1px solid var(--rule-strong);
    background: rgba(236, 228, 207, 0.04);
    color: var(--bone);
    font: inherit;
    font-family: var(--serif-jp);
    font-size: 15px;
    letter-spacing: 0.08em;
    cursor: pointer;
    transition:
      background 0.18s,
      border-color 0.18s,
      color 0.18s;
  }

  .submenu-back-button {
    position: absolute;
    top: 18px;
    right: 18px;
    z-index: 1;
    width: auto;
    min-width: 108px;
    min-height: 36px;
    padding: 8px 10px;
    font-size: 12px;
  }

  .game-menu-actions button.primary,
  .game-menu-actions button:hover:not(:disabled),
  .game-menu-actions button:focus-visible,
  .submenu-back-button:hover,
  .submenu-back-button:focus-visible {
    border-color: var(--crimson);
    background: var(--crimson-soft);
    color: var(--bone);
  }

  .game-menu-actions button:disabled {
    opacity: 0.55;
    cursor: wait;
  }

  .game-menu-actions .en,
  .submenu-back-button .en {
    flex: 0 0 auto;
    font-family: var(--impact);
    font-size: 10px;
    letter-spacing: 0.22em;
    color: var(--bone-faint);
  }

  .game-menu-extra {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
  }

  @media (max-width: 720px) {
    /* lyra-mobile-breakpoint — see tokens.css; keep in sync with the other
       three 720px compaction sites. */
    .game-menu-scrim {
      padding: 18px;
      align-items: end;
    }

    .game-menu-panel {
      width: min(560px, calc(100vw - 36px));
      height: min(620px, calc(100dvh - 36px));
      padding: 20px;
    }

    .game-menu-panel.case-file {
      width: min(1160px, calc(100vw - 36px));
      height: min(672px, calc(100dvh - 36px));
    }

    .submenu-back-button {
      top: 14px;
      right: 14px;
    }
  }
</style>
