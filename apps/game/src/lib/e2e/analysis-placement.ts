/**
 * Packaged Analysis placement gate (HPA-706).
 *
 * The synthetic pointer transport used to scroll the destination into view
 * before dispatching, so a gesture could "pass" while the card or its target
 * was clipped by a board pane. This module replaces that implicit setup with
 * explicit measurements:
 *
 * - only the source card's own scrolling list may be adjusted before pickup;
 * - the source and destination rects must be fully inside the viewport and
 *   every clipping ancestor (including non-scrolling `overflow: hidden`);
 * - the source center must hit the card and the destination center must
 *   resolve the requested semantic drop target before, during and after the
 *   synthetic pointer gesture;
 * - the outer Analysis workspace must not need to scroll for placement
 *   boards, and no scrollport may move between pickup and release.
 *
 * `analysisPlacementDom` is passed verbatim to `browser.execute`, so it must
 * stay self-contained (parameters + DOM globals only). Unit tests call the
 * same function against jsdom — not a mirrored helper.
 */

export type AnalysisRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type AnalysisScrollPosition = { top: number; left: number };

export type AnalysisScrollMetrics = AnalysisScrollPosition & {
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
};

export type AnalysisClipRect = {
  element: string;
  rect: AnalysisRect;
  overflowX: string;
  overflowY: string;
};

export type AnalysisCardMeasurement = {
  id: string;
  tag: string;
  boxSizing: string;
  rect: AnalysisRect;
  parentRect: AnalysisRect | null;
  clientWidth: number;
  offsetWidth: number;
  scrollWidth: number;
  scrollport:
    | (AnalysisScrollMetrics & { element: string; rect: AnalysisRect })
    | null;
  clips: AnalysisClipRect[];
  contained: boolean;
  leftOverflow: number;
  rightOverflow: number;
  topOverflow: number;
  bottomOverflow: number;
};

export type AnalysisTargetMeasurement = {
  id: string | null;
  dock: boolean;
  active: boolean;
  element: string;
  rect: AnalysisRect;
  clips: AnalysisClipRect[];
  contained: boolean;
  leftOverflow: number;
  rightOverflow: number;
  topOverflow: number;
  bottomOverflow: number;
};

export type AnalysisBoardGeometry = {
  viewport: { width: number; height: number; devicePixelRatio: number };
  board: { kind: string; id: string | null };
  workspace: AnalysisScrollMetrics | null;
  panels: {
    pool: AnalysisRect | null;
    groups: AnalysisRect | null;
    timeline: AnalysisRect | null;
    pending: AnalysisRect | null;
  };
  cards: AnalysisCardMeasurement[];
  targets: AnalysisTargetMeasurement[];
};

export type AnalysisPlacementFailure = {
  action: "drag" | "position";
  stage: string;
  message: string;
  cardId: string;
  targetId: string;
  viewport: { width: number; height: number };
  workspace: AnalysisScrollMetrics | null;
  card: AnalysisCardMeasurement | null;
  target: AnalysisTargetMeasurement | null;
  hits: {
    sourceAtCenter: string | null;
    sourceAfterMove: string | null;
    destinationBeforeMove: string | null;
    destinationAfterMove: string | null;
    destinationAfterRelease: string | null;
    /** Topmost hit at the destination and a short stack, present only in
     * failure diagnostics so an obscured target is explainable. */
    destinationTop: string | null;
    destinationStack: string[];
  } | null;
  scroll: {
    beforePickup: AnalysisScrollSnapshot;
    beforeRelease: AnalysisScrollSnapshot;
    afterRelease: AnalysisScrollSnapshot;
    firstDifferentSample?: AnalysisGestureScrollSample;
  } | null;
};

export type AnalysisGestureScrollSample = {
  label: "first-frame" | "second-frame" | "before-release";
  snapshot: AnalysisScrollSnapshot;
};

export type AnalysisScrollSnapshot = {
  workspace: AnalysisScrollPosition | null;
  sourceList: AnalysisScrollPosition | null;
  targetList: AnalysisScrollPosition | null;
  /** Every enclosing scrollable ancestor (including programmatically
   * scrollable `overflow: hidden` boxes), not just the nearest vertical list. */
  scrollports: Array<{ element: string; top: number; left: number }>;
};

export type AnalysisPlacementDomResult =
  | {
      kind: "drag";
      result:
        | {
            ok: true;
            /** Destination height at pickup and while the drag preview is
             * active. A pinned gutter must not resize during the gesture. */
            targetHeight: { idle: number; active: number };
            targetActive: boolean;
          }
        | { ok: false; failure: AnalysisPlacementFailure };
    }
  | {
      kind: "position";
      result: { ok: true } | { ok: false; failure: AnalysisPlacementFailure };
    }
  | { kind: "measure"; geometry: AnalysisBoardGeometry };

/**
 * THE serialized WDIO page script for HPA-706. One function carries the
 * measure/drag/position actions so the clipping math exists once in the page.
 */
export async function analysisPlacementDom(
  action: string,
  cardId: string,
  targetId: string,
): Promise<AnalysisPlacementDomResult> {
  const viewport = { width: window.innerWidth, height: window.innerHeight };

  const rectOf = (element: Element): AnalysisRect => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  };

  const descriptorOf = (element: Element): string => {
    const classes = (element.getAttribute("class") ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join(".");
    return `${element.tagName.toLowerCase()}${classes ? `.${classes}` : ""}`;
  };

  const overflowOf = (element: Element, axis: "x" | "y"): string => {
    const style = getComputedStyle(element);
    const own = axis === "x" ? style.overflowX : style.overflowY;
    return own || style.overflow || "visible";
  };

  const clientRectOf = (element: HTMLElement): AnalysisRect => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left + element.clientLeft,
      top: rect.top + element.clientTop,
      width: element.clientWidth,
      height: element.clientHeight,
    };
  };

  const metricsOf = (element: HTMLElement): AnalysisScrollMetrics => ({
    top: element.scrollTop,
    left: element.scrollLeft,
    clientWidth: element.clientWidth,
    clientHeight: element.clientHeight,
    scrollWidth: element.scrollWidth,
    scrollHeight: element.scrollHeight,
  });

  const offsetOf = (
    element: HTMLElement | null,
  ): AnalysisScrollPosition | null =>
    element === null
      ? null
      : { top: element.scrollTop, left: element.scrollLeft };

  const viewportRect: AnalysisRect = {
    left: 0,
    top: 0,
    width: viewport.width,
    height: viewport.height,
  };

  // Every ancestor that clips painted content, including `overflow: hidden`
  // containers that never scroll. Intersecting only the viewport would report
  // a cropped card as visible.
  const clipsOf = (element: Element): AnalysisClipRect[] => {
    const clips: AnalysisClipRect[] = [];
    let ancestor = element.parentElement;
    while (ancestor) {
      const overflowX = overflowOf(ancestor, "x");
      const overflowY = overflowOf(ancestor, "y");
      if (
        ancestor instanceof HTMLElement &&
        (overflowX !== "visible" || overflowY !== "visible") &&
        ancestor.clientWidth > 0 &&
        ancestor.clientHeight > 0
      ) {
        clips.push({
          element: descriptorOf(ancestor),
          rect: clientRectOf(ancestor),
          overflowX,
          overflowY,
        });
      }
      ancestor = ancestor.parentElement;
    }
    return clips;
  };

  const scrollportOf = (element: Element): HTMLElement | null => {
    let ancestor = element.parentElement;
    while (ancestor) {
      const overflowY = overflowOf(ancestor, "y");
      if (
        ancestor instanceof HTMLElement &&
        (overflowY === "auto" || overflowY === "scroll") &&
        ancestor.clientHeight > 0
      ) {
        return ancestor;
      }
      ancestor = ancestor.parentElement;
    }
    return null;
  };

  // Any ancestor whose scroll offset can change during the gesture: normal
  // auto/scroll ports AND every clipping (`overflow: hidden`/`clip`) ancestor,
  // even when it currently has no scroll range. A move can expand content and
  // turn such a hidden ancestor into a programmatically scrollable box only
  // AFTER pickup, so sampling the pre-pickup range would miss it.
  const scrollableAncestorsOf = (element: Element): HTMLElement[] => {
    const ancestors: HTMLElement[] = [];
    let ancestor = element.parentElement;
    while (ancestor) {
      if (ancestor instanceof HTMLElement) {
        const overflowX = overflowOf(ancestor, "x");
        const overflowY = overflowOf(ancestor, "y");
        const clipped = overflowX !== "visible" || overflowY !== "visible";
        const overflows =
          ancestor.scrollHeight > ancestor.clientHeight + 1 ||
          ancestor.scrollWidth > ancestor.clientWidth + 1;
        if (clipped || overflows) ancestors.push(ancestor);
      }
      if (ancestor === workspace) break;
      ancestor = ancestor.parentElement;
    }
    return ancestors;
  };

  const overflowAgainst = (rect: AnalysisRect, bounds: AnalysisRect) => ({
    left: Math.max(0, bounds.left - rect.left),
    right: Math.max(0, rect.left + rect.width - (bounds.left + bounds.width)),
    top: Math.max(0, bounds.top - rect.top),
    bottom: Math.max(0, rect.top + rect.height - (bounds.top + bounds.height)),
  });

  const containmentOf = (rect: AnalysisRect, clips: AnalysisClipRect[]) => {
    let left = Math.max(0, viewportRect.left - rect.left);
    let right = Math.max(
      0,
      rect.left + rect.width - (viewportRect.left + viewportRect.width),
    );
    let top = Math.max(0, viewportRect.top - rect.top);
    let bottom = Math.max(
      0,
      rect.top + rect.height - (viewportRect.top + viewportRect.height),
    );
    for (const clip of clips) {
      const overflow = overflowAgainst(rect, clip.rect);
      left = Math.max(left, overflow.left);
      right = Math.max(right, overflow.right);
      top = Math.max(top, overflow.top);
      bottom = Math.max(bottom, overflow.bottom);
    }
    // 1px rounding tolerance, matching the scrollport client-bound contract.
    return {
      contained: left <= 1 && right <= 1 && top <= 1 && bottom <= 1,
      leftOverflow: left,
      rightOverflow: right,
      topOverflow: top,
      bottomOverflow: bottom,
    };
  };

  const measureCard = (card: HTMLElement): AnalysisCardMeasurement => {
    const rect = rectOf(card);
    const clips = clipsOf(card);
    const port = scrollportOf(card);
    const parent = card.parentElement;
    return {
      id: card.getAttribute("data-analysis-card-id") ?? "",
      tag: card.tagName.toLowerCase(),
      boxSizing: getComputedStyle(card).boxSizing || "content-box",
      rect,
      parentRect: parent ? rectOf(parent) : null,
      clientWidth: card.clientWidth,
      offsetWidth: card.offsetWidth,
      scrollWidth: card.scrollWidth,
      scrollport:
        port === null
          ? null
          : {
              element: descriptorOf(port),
              rect: clientRectOf(port),
              ...metricsOf(port),
            },
      clips,
      ...containmentOf(rect, clips),
    };
  };

  const measureTarget = (target: HTMLElement): AnalysisTargetMeasurement => {
    const rect = rectOf(target);
    const clips = clipsOf(target);
    return {
      id: target.getAttribute("data-analysis-drop-target"),
      dock: target.hasAttribute("data-analysis-classify-dock-target"),
      active: target.classList.contains("drop-target"),
      element: descriptorOf(target),
      rect,
      clips,
      ...containmentOf(rect, clips),
    };
  };

  const boardRoot = document.querySelector(
    ".classify-board, .order-board, .threshold-board",
  );
  const workspace = document.querySelector<HTMLElement>(
    "[data-analysis-workspace]",
  );

  const boardKind = document.querySelector(".classify-board")
    ? "classify"
    : document.querySelector(".order-board")
      ? "order"
      : document.querySelector(".threshold-board")
        ? "threshold"
        : "none";
  const activeBoard = document.querySelector<HTMLElement>(
    '[data-analysis-board-state="active"]',
  );

  // Every board-local scrollport, including panes that are siblings of the
  // pinned controls (classify group list, order timeline). Ancestor tracking
  // alone cannot see a hover-triggered scroll in those siblings.
  const boardScrollports = (): HTMLElement[] => {
    if (boardRoot === null) return [];
    return Array.from(
      boardRoot.querySelectorAll<HTMLElement>(
        ".card-pool, .group-list, .timeline-scroll",
      ),
    );
  };

  const panelRect = (selector: string): AnalysisRect | null => {
    const panel = document.querySelector(selector);
    return panel ? rectOf(panel) : null;
  };

  const measure = (): AnalysisBoardGeometry => {
    const cards =
      boardRoot === null
        ? []
        : Array.from(
            boardRoot.querySelectorAll<HTMLElement>("[data-analysis-card-id]"),
          ).map(measureCard);
    const targets =
      boardRoot === null
        ? []
        : Array.from(
            boardRoot.querySelectorAll<HTMLElement>(
              "[data-analysis-drop-target]",
            ),
          ).map(measureTarget);
    return {
      viewport: {
        width: viewport.width,
        height: viewport.height,
        devicePixelRatio: window.devicePixelRatio,
      },
      board: {
        kind: boardKind,
        id: activeBoard?.dataset.analysisBoardId ?? null,
      },
      workspace: workspace ? metricsOf(workspace) : null,
      panels: {
        pool: panelRect(".classify-board .card-pool, .order-board .card-pool"),
        groups: panelRect(".classify-board .groups"),
        timeline: panelRect(".order-board .timeline-panel"),
        pending: panelRect(".order-board .card-pool"),
      },
      cards,
      targets,
    };
  };

  // The marked dock wrapper is the canonical classify destination. Before the
  // dock exists, the original group panel is the baseline surface. Never
  // require exactly one match: group panels and the dock legitimately share a
  // semantic target id.
  const resolveTarget = (): HTMLElement | null => {
    if (targetId.indexOf("classify:group:") === 0) {
      const dock = document.querySelector<HTMLElement>(
        `[data-analysis-classify-dock-target][data-analysis-drop-target="${targetId}"]`,
      );
      if (dock) return dock;
    }
    return document.querySelector<HTMLElement>(
      `[data-analysis-drop-target="${targetId}"]`,
    );
  };

  const targetAt = (x: number, y: number): string | null => {
    const top = document.elementsFromPoint?.(x, y)?.[0] ?? null;
    if (top === null) return null;
    const owner = top.closest<HTMLElement>("[data-analysis-drop-target]");
    const id = owner?.getAttribute("data-analysis-drop-target");
    if (!id) return null;
    // The top hit must be the measured surface itself or a descendant (the
    // disabled assign button inside the dock wrapper remains valid). Scanning
    // past an unrelated top hit would accept a destination covered by an
    // overlay, because another same-id surface may sit below it.
    if (target === null || !(target === top || target.contains(top))) {
      return null;
    }
    return id;
  };

  const destinationProbe = (point: { x: number; y: number }) => {
    const stack = document.elementsFromPoint?.(point.x, point.y) ?? [];
    return {
      id: targetAt(point.x, point.y),
      top: stack[0] ? descriptorOf(stack[0]) : null,
      stack: stack.slice(0, 3).map(descriptorOf),
    };
  };

  const centerOf = (rect: AnalysisRect) => ({
    x: Math.round(rect.left + rect.width / 2),
    y: Math.round(rect.top + rect.height / 2),
  });

  if (action === "measure") return { kind: "measure", geometry: measure() };

  const card = document.querySelector<HTMLElement>(
    `[data-analysis-card-id="${cardId}"]`,
  );
  const target = resolveTarget();

  const scrollSnapshot = (
    sourceList: HTMLElement | null,
    targetList: HTMLElement | null,
    trackedScrollports: HTMLElement[],
  ): AnalysisScrollSnapshot => ({
    workspace: offsetOf(workspace),
    sourceList: offsetOf(sourceList),
    targetList: offsetOf(targetList),
    scrollports: trackedScrollports.map((element) => ({
      element: descriptorOf(element),
      top: element.scrollTop,
      left: element.scrollLeft,
    })),
  });

  const samePosition = (
    a: AnalysisScrollPosition | null,
    b: AnalysisScrollPosition | null,
  ): boolean => {
    if (a === null || b === null) return a === b;
    return Math.abs(a.top - b.top) <= 1 && Math.abs(a.left - b.left) <= 1;
  };

  const sameSnapshot = (
    a: AnalysisScrollSnapshot,
    b: AnalysisScrollSnapshot,
  ): boolean => {
    if (
      !samePosition(a.workspace, b.workspace) ||
      !samePosition(a.sourceList, b.sourceList) ||
      !samePosition(a.targetList, b.targetList) ||
      a.scrollports.length !== b.scrollports.length
    ) {
      return false;
    }
    return a.scrollports.every((entry, index) => {
      const other = b.scrollports[index];
      return (
        other !== undefined &&
        entry.element === other.element &&
        Math.abs(entry.top - other.top) <= 1 &&
        Math.abs(entry.left - other.left) <= 1
      );
    });
  };

  const failure = (
    stage: string,
    message: string,
    selectedAction: "drag" | "position",
    extras: {
      measuredCard?: AnalysisCardMeasurement | null;
      measuredTarget?: AnalysisTargetMeasurement | null;
      hits?: AnalysisPlacementFailure["hits"];
      scroll?: AnalysisPlacementFailure["scroll"];
    } = {},
  ): { ok: false; failure: AnalysisPlacementFailure } => ({
    ok: false,
    failure: {
      action: selectedAction,
      stage,
      message,
      cardId,
      targetId,
      viewport,
      workspace: workspace ? metricsOf(workspace) : null,
      card:
        extras.measuredCard === undefined
          ? card
            ? measureCard(card)
            : null
          : extras.measuredCard,
      target:
        extras.measuredTarget === undefined
          ? target
            ? measureTarget(target)
            : null
          : extras.measuredTarget,
      hits: extras.hits ?? null,
      scroll: extras.scroll ?? null,
    },
  });

  /**
   * Scroll only this element's own scrolling list, and only when that list is
   * board-local. The shared Analysis workspace is never scrolled here; a card
   * that needs a general ancestor moved is exactly the HPA-706 regression.
   */
  const revealInOwnList = (
    element: HTMLElement,
    list: HTMLElement | null,
  ): void => {
    if (
      list === null ||
      list === workspace ||
      (boardRoot !== null && !boardRoot.contains(list))
    ) {
      return;
    }
    const bounds = clientRectOf(list);
    const rect = rectOf(element);
    if (rect.height > bounds.height) return;
    let delta = 0;
    if (rect.top < bounds.top) delta = rect.top - bounds.top;
    else if (rect.top + rect.height > bounds.top + bounds.height) {
      delta = rect.top + rect.height - (bounds.top + bounds.height);
    }
    if (delta !== 0) list.scrollTop += delta;
  };

  if (action === "position") {
    if (!target) {
      return {
        kind: "position",
        result: failure(
          "target-missing",
          `drop target ${targetId} is not in the DOM`,
          "position",
        ),
      };
    }
    const targetList = scrollportOf(target);
    const tracked = scrollableAncestorsOf(target);
    const before = scrollSnapshot(null, targetList, tracked);
    revealInOwnList(target, targetList);

    // An internal before-gutter grew from its idle block size to the active
    // preview size (0.62rem -> 2rem) when a drag hovers it, pushing lower
    // timeline cards down. When the caller names the source card, reserve that
    // growth at the list's bottom edge so a bottom-most source cannot be pushed
    // out between pickup and release. The final target check below stays
    // authoritative.
    const passiveSource =
      cardId === ""
        ? null
        : document.querySelector<HTMLElement>(
            `[data-analysis-card-id="${cardId}"]`,
          );
    if (
      passiveSource !== null &&
      targetList !== null &&
      targetList !== workspace &&
      scrollportOf(passiveSource) === targetList &&
      (boardRoot === null || boardRoot.contains(targetList))
    ) {
      const bounds = clientRectOf(targetList);
      const sourceRect = rectOf(passiveSource);
      const activePreviewGrowth = 24;
      const bottomOverRun =
        sourceRect.top +
        sourceRect.height +
        activePreviewGrowth -
        (bounds.top + bounds.height);
      if (bottomOverRun > 0) targetList.scrollTop += bottomOverRun;
    }

    const after = scrollSnapshot(null, targetList, tracked);
    const measuredTarget = measureTarget(target);
    if (!measuredTarget.contained) {
      return {
        kind: "position",
        result: failure(
          "target-not-contained",
          `drop target ${targetId} is not fully visible in the viewport and its clipping ancestors`,
          "position",
          {
            measuredTarget,
            scroll: {
              beforePickup: before,
              beforeRelease: after,
              afterRelease: after,
            },
          },
        ),
      };
    }
    return { kind: "position", result: { ok: true } };
  }

  if (!card) {
    return {
      kind: "drag",
      result: failure(
        "source-missing",
        `analysis card ${cardId} is not in the DOM`,
        "drag",
      ),
    };
  }
  if (!target) {
    return {
      kind: "drag",
      result: failure(
        "target-missing",
        `drop target ${targetId} is not in the DOM`,
        "drag",
      ),
    };
  }
  if (card instanceof HTMLButtonElement && card.disabled) {
    return {
      kind: "drag",
      result: failure(
        "source-disabled",
        `analysis card ${cardId} is a disabled button`,
        "drag",
        { measuredTarget: measureTarget(target) },
      ),
    };
  }

  // Resolve both lists before any setup. When the source and destination
  // share one list (timeline reorders), the caller's explicit destination
  // positioning is authoritative; revealing the source here would undo it.
  const sourceList = scrollportOf(card);
  const targetList = scrollportOf(target);
  const sharedList = sourceList !== null && sourceList === targetList;
  if (!sharedList) revealInOwnList(card, sourceList);

  const measuredCard = measureCard(card);
  const measuredTarget = measureTarget(target);
  if (measuredCard.rect.width <= 0 || measuredCard.rect.height <= 0) {
    return {
      kind: "drag",
      result: failure(
        "source-collapsed",
        `analysis card ${cardId} has no rendered box`,
        "drag",
        { measuredCard, measuredTarget },
      ),
    };
  }
  if (!measuredCard.contained) {
    return {
      kind: "drag",
      result: failure(
        "source-not-contained",
        `analysis card ${cardId} is clipped (${measuredCard.tag}, box-sizing ${measuredCard.boxSizing})`,
        "drag",
        { measuredCard, measuredTarget },
      ),
    };
  }

  const workspaceOverflows = (): boolean => {
    if (!workspace) return false;
    const metrics = metricsOf(workspace);
    return (
      metrics.scrollHeight - metrics.clientHeight > 1 ||
      metrics.scrollWidth - metrics.clientWidth > 1
    );
  };
  if (workspaceOverflows()) {
    return {
      kind: "drag",
      result: failure(
        "workspace-overflow",
        "the Analysis workspace must not scroll for a placement board",
        "drag",
        { measuredCard, measuredTarget },
      ),
    };
  }

  if (!measuredTarget.contained) {
    return {
      kind: "drag",
      result: failure(
        "target-not-contained",
        `drop target ${targetId} is not fully visible in the viewport and its clipping ancestors`,
        "drag",
        { measuredCard, measuredTarget },
      ),
    };
  }

  const tracked = scrollableAncestorsOf(card);
  for (const ancestor of scrollableAncestorsOf(target)) {
    if (!tracked.includes(ancestor)) tracked.push(ancestor);
  }
  // Include the board's own panes even when they are siblings of the pinned
  // source/target controls, so a reset in either pane is caught pre-release.
  for (const port of boardScrollports()) {
    if (!tracked.includes(port)) tracked.push(port);
  }

  const sourceCenter = centerOf(measuredCard.rect);
  const destinationCenter = centerOf(measuredTarget.rect);
  const topAt = (x: number, y: number): Element | null =>
    document.elementsFromPoint?.(x, y)?.[0] ?? null;
  const sourceHit = topAt(sourceCenter.x, sourceCenter.y);
  const sourceHitId =
    sourceHit !== null && (sourceHit === card || card.contains(sourceHit))
      ? cardId
      : null;
  const beforeMoveProbe = destinationProbe(destinationCenter);
  const destinationBeforeMove = beforeMoveProbe.id;
  const hits: NonNullable<AnalysisPlacementFailure["hits"]> = {
    sourceAtCenter: sourceHitId,
    sourceAfterMove: null,
    destinationBeforeMove,
    destinationAfterMove: null,
    destinationAfterRelease: null,
    destinationTop: beforeMoveProbe.top,
    destinationStack: beforeMoveProbe.stack,
  };
  if (sourceHitId !== cardId) {
    return {
      kind: "drag",
      result: failure(
        "source-hit",
        `analysis card ${cardId} does not hit-test at its own center`,
        "drag",
        { measuredCard, measuredTarget, hits },
      ),
    };
  }
  if (destinationBeforeMove !== targetId) {
    return {
      kind: "drag",
      result: failure(
        "target-hit",
        `drop target center resolves ${String(destinationBeforeMove)}, expected ${targetId}`,
        "drag",
        { measuredCard, measuredTarget, hits },
      ),
    };
  }

  const beforePickup = scrollSnapshot(sourceList, targetList, tracked);
  const pointerId = 621;
  const pointerBase = {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId,
    pointerType: "mouse",
    isPrimary: true,
  };
  const dispatch = (type: string, init: PointerEventInit) =>
    card.dispatchEvent(new PointerEvent(type, { ...pointerBase, ...init }));
  const cancel = (point: { x: number; y: number }) =>
    dispatch("pointercancel", {
      button: 0,
      buttons: 0,
      clientX: point.x,
      clientY: point.y,
    });

  dispatch("pointerdown", {
    button: 0,
    buttons: 1,
    clientX: sourceCenter.x,
    clientY: sourceCenter.y,
  });
  dispatch("pointermove", {
    button: -1,
    buttons: 1,
    clientX: destinationCenter.x,
    clientY: destinationCenter.y,
  });

  // The move highlights the active gutter/list through Svelte state, which can
  // resize or scroll a pane after this turn, including an update scheduled for
  // a later render frame. Flush tasks/microtasks, let two real frames run, then
  // flush any task the render scheduled before sampling.
  const nextFrame = () =>
    new Promise<boolean>((resolve) => {
      let finished = false;
      const finish = (ranFrame: boolean) => {
        if (finished) return;
        finished = true;
        resolve(ranFrame);
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => finish(true));
      }
      // Bounded fallback: a software-rendered frame can take ~100ms in the
      // packaged WebKitGTK harness, so allow a generous frame budget. A truly
      // throttled/occluded window still times out and cancels the gesture
      // below rather than letting a frame-queued scroll land after pointerup.
      setTimeout(() => finish(false), 500);
    });
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const firstFrame = await nextFrame();
  if (!firstFrame) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "frame-settle-timeout",
        "the browser did not run a render frame before the gesture could be sampled",
        "drag",
        { measuredCard, measuredTarget, hits },
      ),
    };
  }
  const firstFrameSample = scrollSnapshot(sourceList, targetList, tracked);
  const secondFrame = await nextFrame();
  if (!secondFrame) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "frame-settle-timeout",
        "the browser did not run the second render frame before the gesture could be sampled",
        "drag",
        { measuredCard, measuredTarget, hits },
      ),
    };
  }
  const secondFrameSample = scrollSnapshot(sourceList, targetList, tracked);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  const afterMoveCard = measureCard(card);
  const afterMoveTarget = measureTarget(target);
  const sourceAfterMoveCenter = centerOf(afterMoveCard.rect);
  if (!afterMoveCard.contained) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "source-not-contained-after-move",
        `analysis card ${cardId} became clipped after the pointer moved`,
        "drag",
        { measuredCard: afterMoveCard, measuredTarget: afterMoveTarget, hits },
      ),
    };
  }
  if (workspaceOverflows()) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "workspace-overflow-after-move",
        "the Analysis workspace started scrolling after the pointer moved",
        "drag",
        { measuredCard: afterMoveCard, measuredTarget: afterMoveTarget, hits },
      ),
    };
  }
  if (!afterMoveTarget.contained) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "target-not-contained-after-move",
        `drop target ${targetId} became clipped after the pointer moved`,
        "drag",
        { measuredCard: afterMoveCard, measuredTarget: afterMoveTarget, hits },
      ),
    };
  }

  // A source card may reflow but remain fully visible; test its remeasured
  // center. The destination is different: the pointer physically stayed at
  // the pointermove coordinates, so hit-test and release exactly there. A
  // highlight that moves the gutter away must fail, never be papered over by
  // releasing at the gutter's new center.
  const sourceAfterMove = topAt(
    sourceAfterMoveCenter.x,
    sourceAfterMoveCenter.y,
  );
  hits.sourceAfterMove =
    sourceAfterMove !== null &&
    (sourceAfterMove === card || card.contains(sourceAfterMove))
      ? cardId
      : null;
  const destinationAfterMoveProbe = destinationProbe(destinationCenter);
  const destinationAfterMove = destinationAfterMoveProbe.id;
  hits.destinationAfterMove = destinationAfterMove;
  hits.destinationTop = destinationAfterMoveProbe.top;
  hits.destinationStack = destinationAfterMoveProbe.stack;
  if (sourceAfterMove === null || hits.sourceAfterMove !== cardId) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "source-hit-after-move",
        `analysis card ${cardId} lost its center hit after the pointer moved`,
        "drag",
        { measuredCard: afterMoveCard, measuredTarget: afterMoveTarget, hits },
      ),
    };
  }
  if (destinationAfterMove !== targetId) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "target-hit-after-move",
        `drop target center resolves ${String(destinationAfterMove)} after the pointer moved, expected ${targetId}`,
        "drag",
        {
          measuredCard: afterMoveCard,
          measuredTarget: afterMoveTarget,
          hits,
        },
      ),
    };
  }

  const beforeRelease = scrollSnapshot(sourceList, targetList, tracked);
  const gestureSamples: AnalysisGestureScrollSample[] = [
    { label: "first-frame", snapshot: firstFrameSample },
    { label: "second-frame", snapshot: secondFrameSample },
    { label: "before-release", snapshot: beforeRelease },
  ];
  const firstDifferentSample = gestureSamples.find(
    (sample) => !sameSnapshot(beforePickup, sample.snapshot),
  );
  if (firstDifferentSample !== undefined) {
    cancel(destinationCenter);
    return {
      kind: "drag",
      result: failure(
        "gesture-scroll",
        "an enclosing scrollport moved between pickup and release",
        "drag",
        {
          measuredCard: afterMoveCard,
          measuredTarget: afterMoveTarget,
          hits,
          scroll: {
            beforePickup,
            beforeRelease,
            afterRelease: beforeRelease,
            firstDifferentSample,
          },
        },
      ),
    };
  }

  dispatch("pointerup", {
    button: 0,
    buttons: 0,
    clientX: destinationCenter.x,
    clientY: destinationCenter.y,
  });

  // Post-release focus scrolling may legitimately move the destination after a
  // committed drop. Keep this hit as diagnostics only; the pre-release hit and
  // the caller's authoritative draft assertion are the gate.
  const releaseProbe = destinationProbe(destinationCenter);
  hits.destinationAfterRelease = releaseProbe.id;
  hits.destinationTop = releaseProbe.top;
  hits.destinationStack = releaseProbe.stack;

  return {
    kind: "drag",
    result: {
      ok: true,
      targetHeight: {
        idle: measuredTarget.rect.height,
        active: afterMoveTarget.rect.height,
      },
      targetActive: afterMoveTarget.active,
    },
  };
}
