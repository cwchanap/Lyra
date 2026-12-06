import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  analysisPlacementDom,
  type AnalysisPlacementDomResult,
  type AnalysisPlacementFailure,
} from "./analysis-placement";

/**
 * These tests run the very function `browser.execute` serializes into the
 * packaged WebKitGTK page (`analysisPlacementDom`) against jsdom, not a
 * mirrored Node helper.
 */

const DOM_SELECTORS = {
  workspace: "[data-analysis-workspace]",
  boardRoot: ".classify-board, .order-board, .threshold-board",
  classifyBoard: ".classify-board",
  orderBoard: ".order-board",
  thresholdBoard: ".threshold-board",
  boardScrollports: ".card-pool, .group-list, .timeline-scroll",
  activeDropTargetClass: "drop-target",
  cardIdAttribute: "data-analysis-card-id",
  dropTargetAttribute: "data-analysis-drop-target",
  dockTargetAttribute: "data-analysis-classify-dock-target",
  boardIdAttribute: "data-analysis-board-id",
  classifyGroups: ".classify-board .groups",
  orderTimeline: ".order-board .timeline-panel",
  orderPool: ".order-board .card-pool",
  pendingPool: ".classify-board .card-pool, .order-board .card-pool",
} as const;

const runAnalysisPlacementDom = (
  action: string,
  cardId: string,
  targetId: string,
) => analysisPlacementDom(action, cardId, targetId, DOM_SELECTORS);

const RECTS = new WeakMap<Element, Partial<DOMRect>>();
const SCROLLED: Element[] = [];
const ZERO_RECT = {
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
} as DOMRect;

Element.prototype.getBoundingClientRect = function (this: Element) {
  return { ...ZERO_RECT, ...RECTS.get(this) } as DOMRect;
};
Element.prototype.scrollIntoView = function (this: Element) {
  SCROLLED.push(this);
};

function setRect(
  element: Element,
  rect: { left: number; top: number; width: number; height: number },
): void {
  RECTS.set(element, {
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    width: rect.width,
    height: rect.height,
  });
}

function setMetrics(
  element: Element,
  metrics: {
    clientWidth?: number;
    clientHeight?: number;
    scrollWidth?: number;
    scrollHeight?: number;
    clientLeft?: number;
    clientTop?: number;
    offsetWidth?: number;
  },
): void {
  for (const [key, value] of Object.entries(metrics)) {
    Object.defineProperty(element, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
}

let originalElementsFromPoint: typeof document.elementsFromPoint | undefined;

function stubHitTest(at: (x: number, y: number) => Element[]): void {
  document.elementsFromPoint = at;
}

/** Assert a failed drag before narrowing; an unexpected success is a test
 * failure, never a silent skip past the assertion block. */
function expectDragFailure(
  result: AnalysisPlacementDomResult,
): AnalysisPlacementFailure {
  expect(result.kind).toBe("drag");
  if (result.kind !== "drag") {
    throw new Error(`expected a drag result, got ${result.kind}`);
  }
  expect(result.result.ok).toBe(false);
  if (result.result.ok) {
    throw new Error("expected the drag gate to fail, but it succeeded");
  }
  return result.result.failure;
}

beforeEach(() => {
  document.body.innerHTML = "";
  SCROLLED.length = 0;
  originalElementsFromPoint = document.elementsFromPoint;
  document.elementsFromPoint = () => [];
});

afterEach(() => {
  if (originalElementsFromPoint) {
    document.elementsFromPoint = originalElementsFromPoint;
  } else {
    delete (document as Partial<Document>).elementsFromPoint;
  }
});

function mountOrderBoard(options?: {
  poolOverflow?: "hidden" | "auto";
  poolScrollHeight?: number;
}): {
  workspace: HTMLElement;
  pool: HTMLElement;
  timeline: HTMLElement;
  card: HTMLElement;
  target: HTMLElement;
} {
  document.body.innerHTML = `
    <div data-analysis-workspace>
      <div class="order-board">
        <section class="timeline-panel">
          <div class="timeline"><li><div class="insertion-gutter end-gutter" data-analysis-drop-target="order:end"></div></li></div>
        </section>
        <section class="card-pool">
          <article class="analysis-card" data-analysis-card-id="event_1">
            <span>card</span>
          </article>
        </section>
      </div>
    </div>
  `;
  const workspace = document.querySelector<HTMLElement>(
    "[data-analysis-workspace]",
  );
  const pool = document.querySelector<HTMLElement>(".card-pool");
  const timeline = document.querySelector<HTMLElement>(".timeline-panel");
  const card = document.querySelector<HTMLElement>(
    '[data-analysis-card-id="event_1"]',
  );
  const target = document.querySelector<HTMLElement>(
    '[data-analysis-drop-target="order:end"]',
  );
  if (!workspace || !pool || !timeline || !card || !target) {
    throw new Error("order fixture is incomplete");
  }
  setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
  setMetrics(workspace, {
    clientWidth: 1024,
    clientHeight: 768,
    scrollWidth: 1024,
    scrollHeight: 768,
  });
  pool.style.overflowX = options?.poolOverflow ?? "hidden";
  pool.style.overflowY = options?.poolOverflow ?? "hidden";
  setRect(pool, { left: 100, top: 100, width: 300, height: 400 });
  setMetrics(pool, {
    clientWidth: 300,
    clientHeight: 400,
    scrollWidth: 300,
    scrollHeight: options?.poolScrollHeight ?? 400,
  });
  timeline.style.overflowX = "hidden";
  timeline.style.overflowY = "hidden";
  setRect(timeline, { left: 420, top: 100, width: 400, height: 400 });
  setMetrics(timeline, {
    clientWidth: 400,
    clientHeight: 400,
    scrollWidth: 400,
    scrollHeight: 400,
  });
  setRect(card, { left: 110, top: 140, width: 280, height: 80 });
  setRect(target, { left: 500, top: 300, width: 200, height: 32 });
  return { workspace, pool, timeline, card, target };
}

describe("analysisPlacementDom — the actual serialized WDIO page script", () => {
  it("dispatches a drag when the article source and target are both fully visible", async () => {
    const { card, target } = mountOrderBoard();
    const cardCenter = { x: 250, y: 180 };
    const targetCenter = { x: 600, y: 316 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y) return [target];
      return [];
    });
    const events: string[] = [];
    card.addEventListener("pointerdown", () => events.push("down"));
    card.addEventListener("pointermove", () => events.push("move"));
    card.addEventListener("pointerup", () => events.push("up"));

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: false,
    });
    expect(events).toEqual(["down", "move", "up"]);
    expect(SCROLLED).toHaveLength(0);
  });

  it("reports when the destination shows its active drop-target state", async () => {
    const { card, target } = mountOrderBoard();
    const cardCenter = { x: 250, y: 180 };
    const targetCenter = { x: 600, y: 316 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y) return [target];
      return [];
    });
    card.addEventListener("pointermove", () => {
      target.classList.add("drop-target");
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: true,
    });
  });

  it("reports the Order article's content-box overflow at its clipping scrollport", async () => {
    const { card, target } = mountOrderBoard();
    // The shared width:100% rule lacks border-box, so the article's padding
    // and border push it past the pool's clipping client edge.
    setRect(card, { left: 110, top: 140, width: 334, height: 80 });
    stubHitTest((x, y) => {
      if (x >= 110 && x <= 444 && y >= 140 && y <= 220) return [card];
      if (x >= 500 && x <= 700 && y >= 300 && y <= 332) return [target];
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("source-not-contained");
    expect(failure.card?.tag).toBe("article");
    expect(failure.card?.boxSizing).toBe("content-box");
    expect(failure.card?.rightOverflow).toBeGreaterThan(30);
    expect(SCROLLED).toHaveLength(0);
  });

  it("prefers the marked classify dock wrapper over the group panel", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="classify-board">
          <div class="groups">
            <div class="group" data-analysis-drop-target="classify:group:g1"></div>
            <div class="classify-dock" data-analysis-classify-dock-target data-analysis-drop-target="classify:group:g1">
              <button class="assign" disabled>放入「g1」</button>
            </div>
          </div>
          <section class="card-pool">
            <button class="analysis-card" data-analysis-card-id="card_1">card</button>
          </section>
        </div>
      </div>
    `;
    const workspace = document.querySelector<HTMLElement>(
      "[data-analysis-workspace]",
    );
    const group = document.querySelector<HTMLElement>(".group");
    const dock = document.querySelector<HTMLElement>(".classify-dock");
    const assign = document.querySelector<HTMLElement>(".assign");
    const card = document.querySelector<HTMLElement>(
      '[data-analysis-card-id="card_1"]',
    );
    if (!workspace || !group || !dock || !assign || !card) {
      throw new Error("classify fixture is incomplete");
    }
    setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
    setMetrics(workspace, {
      clientWidth: 1024,
      clientHeight: 768,
      scrollWidth: 1024,
      scrollHeight: 768,
    });
    // The fallback group panel is off-screen: selecting it must fail.
    setRect(group, { left: 100, top: 2000, width: 300, height: 300 });
    setMetrics(group, {
      clientWidth: 300,
      clientHeight: 300,
      scrollWidth: 300,
      scrollHeight: 300,
    });
    setRect(dock, { left: 500, top: 100, width: 200, height: 60 });
    setMetrics(dock, { clientWidth: 200, clientHeight: 60 });
    setRect(assign, { left: 510, top: 110, width: 180, height: 40 });
    setMetrics(assign, { clientWidth: 180, clientHeight: 40 });
    card.style.boxSizing = "border-box";
    setRect(card, { left: 110, top: 140, width: 280, height: 80 });
    const cardCenter = { x: 250, y: 180 };
    const dockCenter = { x: 600, y: 130 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === dockCenter.x && y === dockCenter.y) return [assign];
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "card_1",
      "classify:group:g1",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 60, active: 60 },
      targetActive: false,
    });
  });

  it("scrolls only the source card's list and leaves the destination list alone", async () => {
    const { workspace, pool, timeline, card, target } = mountOrderBoard({
      poolOverflow: "auto",
    });
    let poolScrollTop = 0;
    let destinationScrollTop = 25;
    pool.style.overflowY = "auto";
    timeline.style.overflowY = "auto";
    timeline.style.overflowX = "hidden";
    setRect(pool, { left: 100, top: 100, width: 300, height: 200 });
    setMetrics(pool, {
      clientWidth: 300,
      clientHeight: 200,
      scrollWidth: 300,
      scrollHeight: 500,
    });
    setRect(card, { left: 110, top: 400, width: 280, height: 80 });
    Object.defineProperty(pool, "scrollTop", {
      configurable: true,
      get: () => poolScrollTop,
      set: (value: number) => {
        poolScrollTop = value;
        setRect(card, {
          left: 110,
          top: 400 - value,
          width: 280,
          height: 80,
        });
      },
    });
    Object.defineProperty(timeline, "scrollTop", {
      configurable: true,
      get: () => destinationScrollTop,
      set: (value: number) => {
        destinationScrollTop = value;
      },
    });
    stubHitTest((x, y) => {
      const cardRect = card.getBoundingClientRect();
      if (
        x >= cardRect.left &&
        x <= cardRect.right &&
        y >= cardRect.top &&
        y <= cardRect.bottom
      ) {
        return [card];
      }
      const targetRect = target.getBoundingClientRect();
      if (
        x >= targetRect.left &&
        x <= targetRect.right &&
        y >= targetRect.top &&
        y <= targetRect.bottom
      ) {
        return [target];
      }
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: false,
    });
    expect(poolScrollTop).toBe(180);
    expect(destinationScrollTop).toBe(25);
    expect(workspace.scrollTop).toBe(0);
    expect(SCROLLED).toHaveLength(0);
  });

  it("rejects a disabled button source without dispatching", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="classify-board">
          <section class="card-pool">
            <button class="analysis-card" data-analysis-card-id="card_1" disabled>card</button>
          </section>
          <div class="group" data-analysis-drop-target="classify:group:g1"></div>
        </div>
      </div>
    `;
    const workspace = document.querySelector<HTMLElement>(
      "[data-analysis-workspace]",
    );
    const card = document.querySelector<HTMLElement>(
      '[data-analysis-card-id="card_1"]',
    );
    const target = document.querySelector<HTMLElement>(".group");
    if (!workspace || !card || !target)
      throw new Error("fixture is incomplete");
    setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
    setMetrics(workspace, {
      clientWidth: 1024,
      clientHeight: 768,
      scrollWidth: 1024,
      scrollHeight: 768,
    });
    setRect(card, { left: 100, top: 100, width: 200, height: 60 });
    setRect(target, { left: 400, top: 100, width: 200, height: 200 });
    setMetrics(target, {
      clientWidth: 200,
      clientHeight: 200,
      scrollWidth: 200,
      scrollHeight: 200,
    });
    let dispatched = false;
    card.addEventListener("pointerdown", () => {
      dispatched = true;
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "card_1",
      "classify:group:g1",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("source-disabled");
    expect(dispatched).toBe(false);
  });

  it("leaves a shared-list destination position to the caller", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="order-board">
          <section class="timeline-panel">
            <div class="timeline-scroll">
              <article class="analysis-card" data-analysis-card-id="event_2">card</article>
              <div class="insertion-gutter" data-analysis-drop-target="order:before:event_3"></div>
            </div>
          </section>
        </div>
      </div>
    `;
    const workspace = document.querySelector<HTMLElement>(
      "[data-analysis-workspace]",
    );
    const timeline = document.querySelector<HTMLElement>(".timeline-panel");
    const list = document.querySelector<HTMLElement>(".timeline-scroll");
    const card = document.querySelector<HTMLElement>(
      '[data-analysis-card-id="event_2"]',
    );
    const target = document.querySelector<HTMLElement>(
      '[data-analysis-drop-target="order:before:event_3"]',
    );
    if (!workspace || !timeline || !list || !card || !target) {
      throw new Error("shared-list fixture is incomplete");
    }
    setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
    setMetrics(workspace, {
      clientWidth: 1024,
      clientHeight: 768,
      scrollWidth: 1024,
      scrollHeight: 768,
    });
    timeline.style.overflowX = "hidden";
    timeline.style.overflowY = "hidden";
    setRect(timeline, { left: 100, top: 100, width: 500, height: 400 });
    setMetrics(timeline, {
      clientWidth: 500,
      clientHeight: 400,
      scrollWidth: 500,
      scrollHeight: 400,
    });
    list.style.overflowX = "hidden";
    list.style.overflowY = "auto";
    setRect(list, { left: 100, top: 100, width: 480, height: 300 });
    setMetrics(list, {
      clientWidth: 480,
      clientHeight: 300,
      scrollWidth: 480,
      scrollHeight: 500,
    });
    let listScrollTop = 24;
    Object.defineProperty(list, "scrollTop", {
      configurable: true,
      get: () => listScrollTop,
      set: (value: number) => {
        listScrollTop = value;
      },
    });
    setRect(card, { left: 120, top: 120, width: 300, height: 60 });
    setRect(target, { left: 120, top: 200, width: 300, height: 32 });
    const cardCenter = { x: 270, y: 150 };
    const targetCenter = { x: 270, y: 216 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y) return [target];
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_2",
      "order:before:event_3",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: false,
    });
    expect(listScrollTop).toBe(24);
    expect(SCROLLED).toHaveLength(0);
  });

  it("reserves active-gutter growth for a shared-list source on position", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="order-board">
          <section class="timeline-panel">
            <div class="timeline-scroll">
              <div data-analysis-drop-target="order:before:event_3"></div>
              <article class="analysis-card" data-analysis-card-id="event_3">card</article>
            </div>
          </section>
        </div>
      </div>
    `;
    const workspace = document.querySelector<HTMLElement>(
      "[data-analysis-workspace]",
    );
    const list = document.querySelector<HTMLElement>(".timeline-scroll");
    const target = document.querySelector<HTMLElement>(
      '[data-analysis-drop-target="order:before:event_3"]',
    );
    const card = document.querySelector<HTMLElement>(
      '[data-analysis-card-id="event_3"]',
    );
    if (!workspace || !list || !target || !card) {
      throw new Error("shared-list position fixture is incomplete");
    }
    setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
    setMetrics(workspace, {
      clientWidth: 1024,
      clientHeight: 768,
      scrollWidth: 1024,
      scrollHeight: 768,
    });
    list.style.overflowX = "hidden";
    list.style.overflowY = "auto";
    setRect(list, { left: 100, top: 100, width: 300, height: 300 });
    setMetrics(list, {
      clientWidth: 300,
      clientHeight: 300,
      scrollWidth: 300,
      scrollHeight: 500,
    });
    let listScrollTop = 0;
    Object.defineProperty(list, "scrollTop", {
      configurable: true,
      get: () => listScrollTop,
      set: (value: number) => {
        listScrollTop = value;
        // Both children live in the scrolled content.
        setRect(target, {
          left: 110,
          top: 350 - value,
          width: 280,
          height: 32,
        });
        setRect(card, { left: 110, top: 370 - value, width: 280, height: 80 });
      },
    });
    setRect(target, { left: 110, top: 350, width: 280, height: 32 });
    setRect(card, { left: 110, top: 370, width: 280, height: 80 });

    const result = await runAnalysisPlacementDom(
      "position",
      "event_3",
      "order:before:event_3",
    );

    expect(result.kind).toBe("position");
    if (result.kind !== "position") return;
    expect(result.result).toEqual({ ok: true });
    // Source bottom 450 + 24px reservation must fit the 400px list bottom.
    expect(listScrollTop).toBe(74);
    expect(workspace.scrollTop).toBe(0);
  });

  it("does not fail a valid drop when focus scrolling moves the target after release", async () => {
    const { card, target } = mountOrderBoard();
    const cardCenter = { x: 250, y: 180 };
    const targetCenter = { x: 600, y: 316 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y) return [target];
      return [];
    });
    let postRelease = false;
    card.addEventListener("pointerup", () => {
      postRelease = true;
      // The valid drop committed and focus scrolling moved the destination.
      stubHitTest(() => []);
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    expect(postRelease).toBe(true);
    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: false,
    });
  });

  it("catches a queued scroll on a hidden ancestor that had no range at pickup", async () => {
    const { pool, card, target } = mountOrderBoard();
    let poolScrollTop = 0;
    Object.defineProperty(pool, "scrollTop", {
      configurable: true,
      get: () => poolScrollTop,
      set: (value: number) => {
        poolScrollTop = value;
      },
    });
    // The move expands content and queues the programmatic scroll for the next
    // render frame; the pool is overflow:hidden with no range at pickup time.
    card.addEventListener("pointermove", () => {
      requestAnimationFrame(() => {
        poolScrollTop = 10;
      });
    });
    stubHitTest((x, y) => {
      const cardRect = card.getBoundingClientRect();
      if (
        x >= cardRect.left &&
        x <= cardRect.right &&
        y >= cardRect.top &&
        y <= cardRect.bottom
      ) {
        return [card];
      }
      const targetRect = target.getBoundingClientRect();
      if (
        x >= targetRect.left &&
        x <= targetRect.right &&
        y >= targetRect.top &&
        y <= targetRect.bottom
      ) {
        return [target];
      }
      return [];
    });
    let pointerUps = 0;
    let pointerCancels = 0;
    card.addEventListener("pointerup", () => {
      pointerUps += 1;
    });
    card.addEventListener("pointercancel", () => {
      pointerCancels += 1;
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("gesture-scroll");
    expect(
      failure.scroll?.beforeRelease.scrollports.some(
        (entry) => entry.top === 10,
      ),
    ).toBe(true);
    expect(pointerUps).toBe(0);
    expect(pointerCancels).toBe(1);
  });

  it("catches a scroll that reverts before the final release sample", async () => {
    const { pool, card, target } = mountOrderBoard();
    let poolScrollTop = 0;
    Object.defineProperty(pool, "scrollTop", {
      configurable: true,
      get: () => poolScrollTop,
      set: (value: number) => {
        poolScrollTop = value;
      },
    });
    card.addEventListener("pointermove", () => {
      requestAnimationFrame(() => {
        poolScrollTop = 12;
        requestAnimationFrame(() => {
          poolScrollTop = 0;
        });
      });
    });
    stubHitTest((x, y) => {
      const cardRect = card.getBoundingClientRect();
      if (
        x >= cardRect.left &&
        x <= cardRect.right &&
        y >= cardRect.top &&
        y <= cardRect.bottom
      ) {
        return [card];
      }
      const targetRect = target.getBoundingClientRect();
      if (
        x >= targetRect.left &&
        x <= targetRect.right &&
        y >= targetRect.top &&
        y <= targetRect.bottom
      ) {
        return [target];
      }
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("gesture-scroll");
    expect(failure.scroll?.firstDifferentSample?.label).toBe("first-frame");
    expect(
      failure.scroll?.firstDifferentSample?.snapshot.scrollports.some(
        (entry) => entry.top === 12,
      ),
    ).toBe(true);
    expect(
      failure.scroll?.beforeRelease.scrollports.every(
        (entry) => entry.top === 0,
      ),
    ).toBe(true);
  });

  it("catches a hover-triggered scroll in a sibling pane", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="classify-board">
          <div class="groups">
            <div class="classify-dock" data-analysis-classify-dock-target data-analysis-drop-target="classify:group:g1">
              <button class="assign">放入「g1」</button>
            </div>
            <div class="group-list"><section class="group">group</section></div>
          </div>
          <section class="card-pool">
            <button class="analysis-card" data-analysis-card-id="card_1">card</button>
          </section>
        </div>
      </div>
    `;
    const workspace = document.querySelector<HTMLElement>(
      "[data-analysis-workspace]",
    );
    const dock = document.querySelector<HTMLElement>(".classify-dock");
    const groupList = document.querySelector<HTMLElement>(".group-list");
    const card = document.querySelector<HTMLElement>(
      '[data-analysis-card-id="card_1"]',
    );
    if (!workspace || !dock || !groupList || !card) {
      throw new Error("sibling-scroll fixture is incomplete");
    }
    setRect(workspace, { left: 0, top: 0, width: 1024, height: 768 });
    setMetrics(workspace, {
      clientWidth: 1024,
      clientHeight: 768,
      scrollWidth: 1024,
      scrollHeight: 768,
    });
    card.style.boxSizing = "border-box";
    setRect(card, { left: 110, top: 140, width: 280, height: 80 });
    setRect(dock, { left: 500, top: 100, width: 200, height: 60 });
    setMetrics(dock, { clientWidth: 200, clientHeight: 60 });
    groupList.style.overflowX = "hidden";
    groupList.style.overflowY = "auto";
    setRect(groupList, { left: 500, top: 200, width: 200, height: 300 });
    setMetrics(groupList, {
      clientWidth: 200,
      clientHeight: 300,
      scrollWidth: 200,
      scrollHeight: 600,
    });
    let groupScrollTop = 0;
    Object.defineProperty(groupList, "scrollTop", {
      configurable: true,
      get: () => groupScrollTop,
      set: (value: number) => {
        groupScrollTop = value;
      },
    });
    // The group list is a sibling of both the source pane and the pinned dock;
    // neither is its descendant. A hover-triggered reset there used to pass.
    card.addEventListener("pointermove", () => {
      requestAnimationFrame(() => {
        groupScrollTop = 12;
      });
    });
    const cardCenter = { x: 250, y: 180 };
    const dockCenter = { x: 600, y: 130 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === dockCenter.x && y === dockCenter.y) return [dock];
      return [];
    });
    let pointerUps = 0;
    let pointerCancels = 0;
    card.addEventListener("pointerup", () => {
      pointerUps += 1;
    });
    card.addEventListener("pointercancel", () => {
      pointerCancels += 1;
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "card_1",
      "classify:group:g1",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("gesture-scroll");
    expect(
      failure.scroll?.beforeRelease.scrollports.some(
        (entry) => entry.element.includes("group-list") && entry.top === 12,
      ),
    ).toBe(true);
    expect(pointerUps).toBe(0);
    expect(pointerCancels).toBe(1);
  });

  it("rejects a destination covered by an unrelated top hit", async () => {
    const { card, target } = mountOrderBoard();
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    document.body.appendChild(overlay);
    const cardCenter = { x: 250, y: 180 };
    const targetCenter = { x: 600, y: 316 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y)
        return [overlay, target];
      return [];
    });
    let pointerUps = 0;
    card.addEventListener("pointerup", () => {
      pointerUps += 1;
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("target-hit");
    expect(failure.hits?.destinationBeforeMove).toBeNull();
    expect(failure.hits?.destinationTop).toBe("div.overlay");
    expect(failure.hits?.destinationStack).toContain("div.overlay");
    expect(pointerUps).toBe(0);
    overlay.remove();
  });

  it("does not release at a gutter center the pointer never moved to", async () => {
    const { card, target } = mountOrderBoard();
    // The highlight moves the gutter away from the move coordinates without
    // scrolling; the helper must not recompute a new center and release there.
    card.addEventListener("pointermove", () => {
      setRect(target, { left: 500, top: 400, width: 200, height: 32 });
    });
    stubHitTest((x, y) => {
      const cardRect = card.getBoundingClientRect();
      if (
        x >= cardRect.left &&
        x <= cardRect.right &&
        y >= cardRect.top &&
        y <= cardRect.bottom
      ) {
        return [card];
      }
      const targetRect = target.getBoundingClientRect();
      if (
        x >= targetRect.left &&
        x <= targetRect.right &&
        y >= targetRect.top &&
        y <= targetRect.bottom
      ) {
        return [target];
      }
      return [];
    });
    let pointerUps = 0;
    let pointerCancels = 0;
    card.addEventListener("pointerup", () => {
      pointerUps += 1;
    });
    card.addEventListener("pointercancel", () => {
      pointerCancels += 1;
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    const failure = expectDragFailure(result);
    expect(failure.stage).toBe("target-hit-after-move");
    expect(failure.hits?.destinationAfterMove).toBeNull();
    expect(pointerUps).toBe(0);
    expect(pointerCancels).toBe(1);
  });

  it("re-checks a shifted source at its remeasured center", async () => {
    const { card, target } = mountOrderBoard();
    // The card reflows but stays fully visible; the pickup point is now above
    // it. The source hit must use the remeasured center, not the stale one.
    card.addEventListener("pointermove", () => {
      setRect(card, { left: 110, top: 200, width: 280, height: 80 });
    });
    stubHitTest((x, y) => {
      const cardRect = card.getBoundingClientRect();
      if (
        x >= cardRect.left &&
        x <= cardRect.right &&
        y >= cardRect.top &&
        y <= cardRect.bottom
      ) {
        return [card];
      }
      const targetRect = target.getBoundingClientRect();
      if (
        x >= targetRect.left &&
        x <= targetRect.right &&
        y >= targetRect.top &&
        y <= targetRect.bottom
      ) {
        return [target];
      }
      return [];
    });

    const result = await runAnalysisPlacementDom(
      "drag",
      "event_1",
      "order:end",
    );

    expect(result.kind).toBe("drag");
    if (result.kind !== "drag") return;
    expect(result.result).toEqual({
      ok: true,
      targetHeight: { idle: 32, active: 32 },
      targetActive: false,
    });
  });

  it("treats a zero-height clipping scrollport as hiding its contents", async () => {
    const { pool } = mountOrderBoard();
    pool.style.overflowX = "hidden";
    pool.style.overflowY = "auto";
    setRect(pool, { left: 100, top: 100, width: 300, height: 0 });
    setMetrics(pool, {
      clientWidth: 300,
      clientHeight: 0,
      scrollWidth: 300,
      scrollHeight: 400,
    });

    const result = await runAnalysisPlacementDom("measure", "", "");

    expect(result.kind).toBe("measure");
    if (result.kind !== "measure") return;
    const card = result.geometry.cards.find(
      (candidate) => candidate.id === "event_1",
    );
    expect(card).toBeDefined();
    const clip = card?.clips.find((candidate) =>
      candidate.element.includes("card-pool"),
    );
    expect(clip?.rect.height).toBe(0);
    expect(card?.contained).toBe(false);
    expect(card?.bottomOverflow).toBeGreaterThan(0);
  });

  it("identifies the displayed completed board by aria-current", async () => {
    document.body.innerHTML = `
      <button
        data-analysis-board-id="local_event_sequence"
        data-analysis-board-state="completed"
        aria-current="page"
      >本機事件順序</button>
      <div data-analysis-workspace>
        <div class="order-board"></div>
      </div>
    `;

    const result = await runAnalysisPlacementDom("measure", "", "");

    expect(result.kind).toBe("measure");
    if (result.kind !== "measure") return;
    expect(result.geometry.board).toEqual({
      kind: "order",
      id: "local_event_sequence",
    });
  });

  it("settles on the timer fallback when render frames are throttled", async () => {
    const { card, target } = mountOrderBoard();
    const cardCenter = { x: 250, y: 180 };
    const targetCenter = { x: 600, y: 316 };
    stubHitTest((x, y) => {
      if (x === cardCenter.x && y === cardCenter.y) return [card];
      if (x === targetCenter.x && y === targetCenter.y) return [target];
      return [];
    });
    let pointerUps = 0;
    let pointerCancels = 0;
    card.addEventListener("pointerup", () => {
      pointerUps += 1;
    });
    card.addEventListener("pointercancel", () => {
      pointerCancels += 1;
    });
    const originalFrame = globalThis.requestAnimationFrame;
    // Xvfb WebKitGTK paints on demand and can throttle an otherwise quiet rAF.
    // That must not fail the gesture: without a frame, no frame-queued scroll
    // can run before the synchronous pre-release measurements and pointerup.
    globalThis.requestAnimationFrame = () => 0;
    try {
      const result = await runAnalysisPlacementDom(
        "drag",
        "event_1",
        "order:end",
      );

      expect(result.kind).toBe("drag");
      if (result.kind !== "drag") return;
      expect(result.result).toEqual({
        ok: true,
        targetHeight: { idle: 32, active: 32 },
        targetActive: false,
      });
      expect(pointerUps).toBe(1);
      expect(pointerCancels).toBe(0);
    } finally {
      globalThis.requestAnimationFrame = originalFrame;
    }
  });
});
