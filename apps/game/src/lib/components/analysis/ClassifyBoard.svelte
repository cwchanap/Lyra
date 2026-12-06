<script lang="ts">
  import {
    applyClassifyPlacement,
    type ClassifyPlacementTarget,
  } from "$lib/analysis/classify-draft";
  import type { AnalysisBoardView, AnalysisDraft } from "$lib/state/types";
  import AnalysisCard from "./AnalysisCard.svelte";

  type ClassifyBoardView = Extract<AnalysisBoardView, { kind: "classify" }>;
  type ClassifyDraft = Extract<AnalysisDraft, { kind: "classify" }>;

  let {
    board,
    onDraft,
    disabled = false,
    readOnly = false,
    resolveDropTarget,
  }: {
    board: ClassifyBoardView;
    onDraft: (draft: ClassifyDraft, focusKey: string) => void | Promise<void>;
    disabled?: boolean;
    readOnly?: boolean;
    resolveDropTarget?: (x: number, y: number) => string | null;
  } = $props();

  let selectedCardId = $state<string | null>(null);
  let pending = $state(false);
  // Keep card anchors focusable while Workbench waits for the draft callback;
  // selection and drag handlers still guard against pending mutations.
  let draggingCardId = $state<string | null>(null);
  let dragTargetId = $state<string | null>(null);
  let liveMessage = $state("");
  // Structural edit state. The Workbench passes a transient `disabled` while a
  // draft write is in flight; the placement dock must stay mounted then or the
  // group list jumps into its row. `editable` is the transiently mutable state.
  let editing = $derived(
    board.draft.kind === "classify" &&
      !readOnly &&
      board.available &&
      !board.completed &&
      !board.readOnly,
  );
  let editable = $derived(editing && !disabled);
  let assignedCardIds = $derived(
    board.draft.kind === "classify" ? board.draft.groupByCard : {},
  );
  let unassignedCards = $derived(
    board.cards.filter((card) => assignedCardIds[card.id] === undefined),
  );

  function cardsForGroup(groupId: string) {
    return board.cards.filter((card) => assignedCardIds[card.id] === groupId);
  }

  function selectedCard() {
    if (!selectedCardId) return null;
    /* v8 ignore next -- unreachable: selectedCardId is only set to valid card IDs by selectCard */
    return board.cards.find((card) => card.id === selectedCardId) ?? null;
  }

  function selectCard(cardId: string) {
    /* v8 ignore next -- unreachable: onSelect is undefined when not editable */
    if (!editable || pending) return;
    const card = board.cards.find((candidate) => candidate.id === cardId);
    /* v8 ignore next -- unreachable: AnalysisCard does not expose a clickable select for unavailable cards */
    if (!card || !card.available) return;
    selectedCardId = selectedCardId === cardId ? null : cardId;
  }

  function decodeClassifyTarget(
    id: string | null,
  ): ClassifyPlacementTarget | null {
    if (id === "classify:unassigned") return { kind: "unassigned" };
    const prefix = "classify:group:";
    return id?.startsWith(prefix)
      ? { kind: "group", groupId: id.slice(prefix.length) }
      : null;
  }

  function handleDragStart(cardId: string) {
    /* v8 ignore next -- unreachable: AnalysisCard only calls onDragStart when dragEnabled is true, which already excludes non-editable and pending states */
    if (!editable || pending) return;
    draggingCardId = cardId;
    dragTargetId = null;
    liveMessage = "";
  }

  function handleDragTargetChange(targetId: string | null) {
    /* v8 ignore next -- unreachable: AnalysisCard only calls onDragTargetChange after onDragStart sets draggingCardId */
    if (!draggingCardId) return;
    dragTargetId = targetId;
  }

  function handleDragCancel() {
    draggingCardId = null;
    dragTargetId = null;
  }

  async function placeCard(
    cardId: string,
    target: ClassifyPlacementTarget | null,
    onSuccess?: () => void,
  ) {
    /* v8 ignore next -- unreachable: dropCard is only called from AnalysisCard onDrop which requires editable; assign/remove buttons are only rendered when editable */
    if (!editable || pending || board.draft.kind !== "classify") return;

    if (target === null) {
      liveMessage = "無效的放置位置。";
      return;
    }

    const nextGroupByCard = applyClassifyPlacement(
      board,
      board.draft.groupByCard,
      cardId,
      target,
    );
    if (nextGroupByCard === null) {
      liveMessage = "無效的放置位置。";
      return;
    }
    if (nextGroupByCard === board.draft.groupByCard) {
      liveMessage = "未變更：卡片已在這個位置。";
      return;
    }

    liveMessage = "";
    pending = true;
    try {
      await onDraft(
        { kind: "classify", groupByCard: nextGroupByCard },
        `card:${cardId}`,
      );
      onSuccess?.();
    } catch {
      // Preserve the current selection so the player can retry.
    } finally {
      pending = false;
    }
  }

  async function assignCard(groupId: string) {
    /* v8 ignore next -- unreachable: assign button only rendered when editable */
    if (!editable || pending) return;
    /* v8 ignore next -- unreachable: editable already requires draft.kind === "classify" */
    if (board.draft.kind !== "classify") {
      return;
    }
    const cardId = selectedCardId;
    /* v8 ignore next -- unreachable: assign button disabled when no card selected */
    if (!cardId) return;
    const card = board.cards.find((candidate) => candidate.id === cardId);
    /* v8 ignore next -- unreachable: assign button disabled for unavailable selection */
    if (!card || !card.available) return;

    await placeCard(cardId, { kind: "group", groupId }, () => {
      selectedCardId = null;
    });
  }

  async function removeCard(cardId: string) {
    /* v8 ignore next -- unreachable: remove button only rendered when editable */
    if (!editable || pending) return;
    /* v8 ignore next -- unreachable: with a stale draft, assignedCardIds is empty so no remove buttons render */
    if (board.draft.kind !== "classify") {
      return;
    }
    const card = board.cards.find((candidate) => candidate.id === cardId);
    /* v8 ignore next -- unreachable: remove button disabled for unavailable cards */
    if (!card || !card.available) return;

    await placeCard(cardId, { kind: "unassigned" }, () => {
      if (selectedCardId === cardId) selectedCardId = null;
    });
  }

  async function dropCard(cardId: string, targetId: string | null) {
    draggingCardId = null;
    dragTargetId = null;
    await placeCard(cardId, decodeClassifyTarget(targetId));
  }
</script>

<section class="classify-board" aria-label="分類板">
  <!-- Permanently mounted so screen readers observe the live region before
       the first message is set; conditional regions miss the first
       announcement. -->
  <p class="sr-only" role="status" aria-label="分類操作提示" aria-live="polite">
    {liveMessage}
  </p>
  <div class="board-layout">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <section
      class="card-pool"
      class:drop-target={dragTargetId === "classify:unassigned"}
      aria-label="未分類卡片"
      tabindex="0"
      data-analysis-drop-target={editable ? "classify:unassigned" : undefined}
    >
      <h3>待分類</h3>
      {#if unassignedCards.length === 0}
        <p class="empty">所有卡片都已放入分組。</p>
      {:else}
        <div class="cards">
          {#each unassignedCards as card (card.id)}
            <div class="card-entry">
              <AnalysisCard
                {card}
                selected={selectedCardId === card.id}
                disabled={!editable}
                readOnly={!editable}
                dragEnabled={editable && !pending}
                {resolveDropTarget}
                onSelect={editable ? () => selectCard(card.id) : undefined}
                onDragStart={() => handleDragStart(card.id)}
                onDragTargetChange={handleDragTargetChange}
                onDrop={(targetId) => void dropCard(card.id, targetId)}
                onDragCancel={handleDragCancel}
              />
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <div class="groups" class:has-dock={editing} aria-label="分類分組">
      {#if editing}
        <!-- The dock stays outside the scrolling group list so every destination
             is reachable without scrolling. Each wrapper, not the assign button,
             is the drop surface: the button is disabled until a card is
             selected, but the destination must still be hit-testable. A
             transient lock keeps the row mounted and only drops the target. -->
        <div class="dock">
          {#each board.groups as group (group.id)}
            {@const selected = selectedCard()}
            {@const dropTarget = `classify:group:${group.id}`}
            <div
              class="dock-target"
              class:drop-target={dragTargetId === dropTarget}
              data-analysis-classify-dock-target="true"
              data-analysis-drop-target={editable ? dropTarget : undefined}
            >
              <button
                type="button"
                class="assign"
                disabled={!editable ||
                  pending ||
                  !selected ||
                  !selected.available}
                onclick={() => assignCard(group.id)}
              >
                放入「{group.label}」
              </button>
            </div>
          {/each}
        </div>
      {/if}
      <!-- The group details pane is a scrollport: when every group is empty or
           the board is read-only it contains only static text, so give it its
           own named tab stop and visible cue. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="group-list"
        role="region"
        aria-label="分組與已分類卡片"
        tabindex="0"
      >
        {#each board.groups as group (group.id)}
          {@const groupCards = cardsForGroup(group.id)}
          {@const dropTarget = `classify:group:${group.id}`}
          <section
            class="group"
            class:drop-target={dragTargetId === dropTarget}
            aria-labelledby={`group-${group.id}`}
            data-analysis-drop-target={editable ? dropTarget : undefined}
          >
            <header>
              <h3 id={`group-${group.id}`}>{group.label}</h3>
              <p>{group.description}</p>
            </header>

            {#if groupCards.length === 0}
              <p class="empty">尚未放入卡片。</p>
            {:else}
              <div class="cards">
                {#each groupCards as card (card.id)}
                  <div class="card-entry">
                    <AnalysisCard
                      {card}
                      selected={selectedCardId === card.id}
                      disabled={!editable}
                      readOnly={!editable}
                      dragEnabled={editable && !pending}
                      {resolveDropTarget}
                      onSelect={editable
                        ? () => selectCard(card.id)
                        : undefined}
                      onDragStart={() => handleDragStart(card.id)}
                      onDragTargetChange={handleDragTargetChange}
                      onDrop={(targetId) => void dropCard(card.id, targetId)}
                      onDragCancel={handleDragCancel}
                    />
                    {#if editable}
                      <button
                        type="button"
                        class="remove"
                        disabled={!card.available || pending}
                        onclick={() => removeCard(card.id)}
                      >
                        移除：{card.label}
                      </button>
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
          </section>
        {/each}
      </div>
    </div>
  </div>
</section>

<style>
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .classify-board {
    display: grid;
    gap: 1.25rem;
    min-width: 0;
    color: var(--bone);
    font-family: var(--body-jp);
  }

  .empty {
    margin: 0;
    color: var(--bone-dim);
    font-family: var(--serif-jp);
    font-size: 0.78rem;
  }

  .board-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
    gap: 1rem;
  }

  .card-pool,
  .group {
    position: relative;
    box-sizing: border-box;
    display: grid;
    align-content: start;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.9rem;
    overflow: hidden;
    background:
      linear-gradient(135deg, rgba(52, 216, 255, 0.05), transparent 34%),
      rgba(9, 9, 15, 0.72);
    border: 1px solid var(--rule);
    border-top: 2px solid var(--analysis-blue, var(--cyan));
    clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 0 100%);
  }

  .card-pool::before,
  .group::before {
    position: absolute;
    top: 0;
    left: 0;
    width: 10px;
    height: 10px;
    background: var(--cyan);
    clip-path: polygon(0 0, 100% 0, 0 100%);
    content: "";
    pointer-events: none;
  }

  .group {
    background:
      linear-gradient(135deg, var(--crimson-soft), transparent 34%),
      rgba(9, 9, 15, 0.72);
    border-top-color: var(--crimson);
  }

  .group::before {
    background: var(--crimson);
  }

  .drop-target {
    border-color: var(--cyan);
    box-shadow: 0 0 0 2px var(--cyan-soft);
  }

  .card-pool:focus-visible {
    /* Inset so the panel's overflow clip cannot cut the keyboard cue. */
    outline: 2px solid var(--cyan);
    outline-offset: -2px;
  }

  .card-pool h3,
  .group h3 {
    margin: 0;
    overflow-wrap: anywhere;
    font-family: var(--display-jp);
    font-size: 0.92rem;
    font-weight: 400;
    letter-spacing: 0.04em;
  }

  .card-pool h3 {
    color: var(--cyan);
  }

  .group h3 {
    color: var(--bone);
  }

  .groups {
    display: grid;
    min-width: 0;
    gap: 0.85rem;
  }

  .dock {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
    min-width: 0;
  }

  .dock-target {
    display: grid;
    min-width: 0;
  }

  .dock-target.drop-target {
    /* The bounded .groups fallback scrollport clips outward shadows. */
    box-shadow: inset 0 0 0 2px var(--cyan-soft);
  }

  .dock .assign {
    justify-self: stretch;
    width: 100%;
  }

  .group-list {
    display: grid;
    align-content: start;
    /* Group panels are overflow:hidden, so a bounded group list would shrink
       their auto rows to fit instead of scrolling, clipping assigned cards.
       Content-sized rows keep every panel whole; the list itself scrolls. */
    grid-auto-rows: max-content;
    gap: 0.85rem;
    min-width: 0;
  }

  .group-list:focus-visible {
    /* Inset so the group container's overflow clip cannot cut the cue. */
    outline: 2px solid var(--crimson);
    outline-offset: -2px;
  }

  .group header {
    display: grid;
    gap: 0.15rem;
  }

  .group header p {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--bone-dim);
    font-family: var(--serif-jp);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .cards {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }

  .card-entry {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  .assign,
  .remove {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    width: auto;
    max-width: 100%;
    min-height: 2rem;
    padding: 0.28rem 0.55rem;
    overflow-wrap: anywhere;
    color: var(--bone-dim);
    font: inherit;
    font-family: var(--serif-jp);
    font-size: 0.72rem;
    line-height: 1.3;
    text-align: left;
    background: transparent;
    border: 1px solid var(--rule);
    border-left: 2px solid var(--cyan);
    clip-path: polygon(0 0, calc(100% - 7px) 0, 100% 7px, 100% 100%, 0 100%);
    cursor: pointer;
  }

  .remove {
    border-left-color: var(--crimson);
  }

  .assign:hover:not(:disabled),
  .assign:focus-visible,
  .remove:hover:not(:disabled),
  .remove:focus-visible {
    color: var(--bone);
    border-color: var(--cyan);
    background: var(--cyan-soft);
  }

  .remove:hover:not(:disabled),
  .remove:focus-visible {
    border-color: var(--crimson);
    background: var(--crimson-soft);
  }

  .assign:focus-visible,
  .remove:focus-visible {
    outline: 2px solid var(--crimson);
    outline-offset: 3px;
  }

  .assign:disabled,
  .remove:disabled {
    cursor: default;
    opacity: 0.52;
  }

  @media (min-width: 721px) {
    /* Fill the bounded workbench height; each pane scrolls on its own. */
    .classify-board {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
    }

    .board-layout {
      flex: 1 1 auto;
      grid-template-rows: minmax(0, 1fr);
      min-height: 0;
    }

    .card-pool {
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
    }

    /* The dock is pinned above the independently scrolling group details; if
       the compressed column is shorter than the dock itself, this fallback
       scrollport can still reach the dock's lower edge. */
    .groups {
      grid-template-rows: minmax(0, 1fr);
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
    }

    .groups.has-dock {
      grid-template-rows: auto minmax(0, 1fr);
    }

    .group-list {
      min-height: 0;
      overflow-x: hidden;
      overflow-y: auto;
    }
  }

  @media (max-width: 720px) {
    .board-layout {
      grid-template-columns: 1fr;
    }
  }
</style>
