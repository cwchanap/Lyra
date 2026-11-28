import type { CssRect } from "./screenshot-pixels";

/**
 * Scroll-into-view geometry for the screenshot-crop compositor proof
 * (HPA-831). Elements inside a scrollable container — the Case File
 * submenu's `.game-menu-extra` at 800x600 — are clipped by their
 * scrollport, so the crop must come from the element rect intersected
 * with the scrollport rect, and only after the post-scroll layout has
 * settled: a still-moving rect maps pixels that were never painted
 * together in one frame.
 */

export type ScrollGeometrySample = {
  rect: CssRect;
  /** Nearest y-scrollable ancestor's CSS rect, or null when the element
   * is not inside a scrollport. */
  scrollport: CssRect | null;
};

/**
 * Whether the crop geometry is bound to the EXACT DOM node the source proof
 * inspected. The source script stores that node in a page-owned pin registry
 * (`__lyraImageEvidencePins`, key = a per-inspection token); the probe
 * resolves the token and requires the same live, connected node, still the
 * selector's only match with the exact pinned URL, and inside the crop
 * target. A same-URL replacement node has no pin, so it can never stand in.
 */
export type ImageBinding =
  | { status: "unbound" }
  | { status: "missing"; pin: string }
  | { status: "detached"; pin: string }
  | { status: "stale"; pin: string }
  | { status: "ambiguous"; count: number }
  | { status: "outside-target"; src: string }
  | { status: "bound"; src: string; pin: string };

export type ImageVisibility =
  | { visible: true }
  | { visible: false; reason: string };

export type ScrollGeometryProbe = ScrollGeometrySample & {
  viewport: { width: number; height: number };
  devicePixelRatio: number;
  imageBinding: ImageBinding;
  /** The pinned image's own client rect when bound; null otherwise. The
   * crop must measure this rect, not just the wrapper, or an image moved
   * outside its wrapper could still "pass" on unrelated wrapper pixels. */
  imageRect: CssRect | null;
  /** Computed visibility and non-occlusion verdict for the pinned image when
   * bound; null otherwise. */
  imageVisibility: ImageVisibility | null;
};

/**
 * THE serialized WDIO page script — passed verbatim to
 * `browser.execute(probeScrollGeometryDom, selector, scrollIntoView,
 * imageSelector?, expectedImageSrc?, pin?)`,
 * so it must stay self-contained (parameters + DOM globals only; module
 * scope does not survive WebDriver serialization). Unit tests invoke the
 * identical function against jsdom.
 *
 * Reads the target element's rect plus its nearest y-scrollable ancestor
 * (the scrollport that clips the painted area); `scrollIntoView` scrolls
 * every clipped ancestor synchronously first.
 *
 * When `imageSelector`/`expectedImageSrc`/`pin` are passed the probe binds
 * the geometry to the page-pinned node: the token must still resolve to the
 * same live element, that element must be the ONLY selector match carrying
 * the exact expected URL, and it must be (or live inside) the crop target.
 * A stale sibling, a same-URL replacement or a duplicated match is reported
 * as such, never guessed at.
 */
export function probeScrollGeometryDom(
  selector: string,
  scrollIntoView: boolean,
  imageSelector?: string | null,
  expectedImageSrc?: string | null,
  pin?: string | null,
): ScrollGeometryProbe | null {
  const first = document.querySelector(selector);
  if (!first) return null;

  let element: Element = first;
  let imageBinding: ImageBinding = { status: "unbound" };
  let boundImage: HTMLImageElement | null = null;
  if (
    typeof imageSelector === "string" &&
    typeof expectedImageSrc === "string" &&
    typeof pin === "string"
  ) {
    const registry = (
      globalThis as typeof globalThis & {
        __lyraImageEvidencePins?: Record<string, Element | undefined>;
      }
    ).__lyraImageEvidencePins;
    const pinned = registry?.[pin];
    const selectorMatches = Array.from(
      document.querySelectorAll(imageSelector),
    ).filter(
      (candidate): candidate is HTMLImageElement =>
        candidate instanceof HTMLImageElement &&
        (candidate.currentSrc || candidate.src) === expectedImageSrc,
    );
    if (!(pinned instanceof HTMLImageElement)) {
      imageBinding = { status: "missing", pin };
    } else if (!pinned.isConnected) {
      imageBinding = { status: "detached", pin };
    } else if ((pinned.currentSrc || pinned.src) !== expectedImageSrc) {
      imageBinding = { status: "stale", pin };
    } else if (selectorMatches.length > 1) {
      imageBinding = { status: "ambiguous", count: selectorMatches.length };
    } else if (selectorMatches[0] !== pinned) {
      // The selector/URL now resolves to a different node than the pin.
      imageBinding = { status: "stale", pin };
    } else if (first instanceof HTMLImageElement) {
      if (!pinned.matches(selector)) {
        imageBinding = { status: "outside-target", src: expectedImageSrc };
      } else {
        // Image-selector crop: measure the pinned node, never a same-selector
        // sibling that happens to come first in the DOM.
        element = pinned;
        boundImage = pinned;
        imageBinding = { status: "bound", src: expectedImageSrc, pin };
      }
    } else {
      const targetMatches = document.querySelectorAll(selector).length;
      if (targetMatches > 1) {
        imageBinding = { status: "ambiguous", count: targetMatches };
      } else if (!first.contains(pinned)) {
        imageBinding = { status: "outside-target", src: expectedImageSrc };
      } else {
        boundImage = pinned;
        imageBinding = { status: "bound", src: expectedImageSrc, pin };
      }
    }
  }

  if (scrollIntoView) {
    element.scrollIntoView({ block: "center", inline: "nearest" });
  }
  const rectOf = (candidate: Element) => {
    const r = candidate.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    };
  };
  // The scrollport clips the element's painted area, so the crop must
  // intersect with it (not just the viewport) or it can read pixels the
  // scrollport never paints.
  let scrollport: Element | null = element.parentElement;
  while (scrollport) {
    const style = getComputedStyle(scrollport);
    if (
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      scrollport.scrollHeight > scrollport.clientHeight + 1
    ) {
      break;
    }
    scrollport = scrollport.parentElement;
  }
  const elementRect = rectOf(element);
  const scrollportRect = scrollport ? rectOf(scrollport) : null;
  const viewportRect: CssRect = {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };
  const boundImageRect = boundImage === null ? null : rectOf(boundImage);

  let imageVisibility: ImageVisibility | null = null;
  if (boundImage !== null && boundImageRect !== null) {
    let hiddenReason: string | null = null;
    let ancestor: Element | null = boundImage;
    while (ancestor) {
      const style = getComputedStyle(ancestor);
      if (style.display === "none") {
        hiddenReason = "display:none";
        break;
      }
      if (
        ancestor === boundImage &&
        style.visibility !== "" &&
        style.visibility !== "visible"
      ) {
        hiddenReason = `visibility:${style.visibility}`;
        break;
      }
      if (style.opacity !== "") {
        const opacity = Number.parseFloat(style.opacity);
        if (Number.isFinite(opacity) && opacity <= 0) {
          hiddenReason = `opacity:${style.opacity}`;
          break;
        }
      }
      ancestor = ancestor.parentElement;
    }

    if (hiddenReason === null) {
      const intersect = (a: CssRect, b: CssRect): CssRect => {
        const left = Math.max(a.left, b.left);
        const top = Math.max(a.top, b.top);
        const right = Math.min(a.left + a.width, b.left + b.width);
        const bottom = Math.min(a.top + a.height, b.top + b.height);
        return {
          left,
          top,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      };
      const visibleRect = intersect(
        intersect(
          intersect(elementRect, boundImageRect),
          scrollportRect ?? viewportRect,
        ),
        viewportRect,
      );
      if (
        visibleRect.width > 0 &&
        visibleRect.height > 0 &&
        (typeof document.elementsFromPoint === "function" ||
          typeof document.elementFromPoint === "function")
      ) {
        const sampleFractions =
          visibleRect.width > 4 && visibleRect.height > 4
            ? [
                [0.5, 0.5],
                [0.25, 0.25],
                [0.75, 0.25],
                [0.25, 0.75],
                [0.75, 0.75],
              ]
            : [[0.5, 0.5]];
        const alphaOf = (color: string): number => {
          if (color === "" || color === "transparent") return 0;
          const match = /rgba?\(([^)]+)\)/.exec(color);
          if (!match) return 1;
          const parts = (match[1] ?? "").split(/[\s,/]+/).filter(Boolean);
          return parts.length >= 4 ? Number.parseFloat(parts[3] ?? "1") : 1;
        };
        // Only elements that actually paint can hide the image; a transparent
        // hit-test target over it must not be reported as an occluder.
        const paints = (candidate: Element): boolean => {
          const style = getComputedStyle(candidate);
          if (style.display === "none") return false;
          if (style.visibility !== "" && style.visibility !== "visible") {
            return false;
          }
          if (style.opacity !== "") {
            const opacity = Number.parseFloat(style.opacity);
            if (Number.isFinite(opacity) && opacity <= 0) return false;
          }
          if (
            [
              "IMG",
              "CANVAS",
              "VIDEO",
              "SVG",
              "IFRAME",
              "OBJECT",
              "EMBED",
            ].includes(candidate.tagName)
          ) {
            return true;
          }
          if (
            style.backgroundImage !== "" &&
            style.backgroundImage !== "none"
          ) {
            return true;
          }
          if (alphaOf(style.backgroundColor) > 0) return true;
          const backdropFilter = style.getPropertyValue("backdrop-filter");
          if (backdropFilter !== "" && backdropFilter !== "none") return true;
          for (const child of Array.from(candidate.childNodes)) {
            if (
              child.nodeType === 3 &&
              (child.textContent ?? "").trim().length > 0
            ) {
              return true;
            }
          }
          return false;
        };
        // Hit testing skips `pointer-events: none`, so an opaque cover with
        // that style would otherwise be invisible to this probe. Force every
        // element hit-testable for the duration of the synchronous samples.
        const pointerEventsOverride = document.createElement("style");
        pointerEventsOverride.textContent =
          "* { pointer-events: auto !important; }";
        (document.head ?? document.documentElement).append(
          pointerEventsOverride,
        );
        try {
          for (const [fx, fy] of sampleFractions) {
            const px = visibleRect.left + visibleRect.width * fx;
            const py = visibleRect.top + visibleRect.height * fy;
            if (typeof document.elementsFromPoint === "function") {
              const stack = document.elementsFromPoint(px, py);
              const boundIndex = stack.indexOf(boundImage);
              const coverLimit = boundIndex >= 0 ? boundIndex : stack.length;
              const occluder = stack
                .slice(0, coverLimit)
                .find(
                  (candidate) =>
                    candidate !== boundImage &&
                    !boundImage.contains(candidate) &&
                    !candidate.contains(boundImage) &&
                    paints(candidate),
                );
              if (occluder) {
                hiddenReason = `occluded-by:${occluder.tagName.toLowerCase()}`;
                break;
              }
            } else if (typeof document.elementFromPoint === "function") {
              const top = document.elementFromPoint(px, py);
              if (
                top &&
                top !== boundImage &&
                !boundImage.contains(top) &&
                !top.contains(boundImage) &&
                paints(top)
              ) {
                hiddenReason = `occluded-by:${top.tagName.toLowerCase()}`;
                break;
              }
            }
          }
        } finally {
          pointerEventsOverride.remove();
        }
      }
    }

    imageVisibility =
      hiddenReason === null
        ? { visible: true }
        : { visible: false, reason: hiddenReason };
  }

  return {
    rect: elementRect,
    scrollport: scrollportRect,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
    },
    devicePixelRatio: window.devicePixelRatio,
    imageBinding,
    imageRect: boundImageRect,
    imageVisibility,
  };
}

function cssRectEqual(a: CssRect | null, b: CssRect | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height
  );
}

/** Two consecutive samples carry identical geometry — the only state in
 * which a screenshot crop maps painted pixels rather than a mid-scroll
 * frame. */
export function scrollGeometryEqual(
  a: ScrollGeometrySample,
  b: ScrollGeometrySample,
): boolean {
  return (
    cssRectEqual(a.rect, b.rect) && cssRectEqual(a.scrollport, b.scrollport)
  );
}

/**
 * The settle verdict the bounded wait must reach before the screenshot
 * maps pixels: stable only when the LAST two samples agree. An earlier
 * agreeing pair followed by movement is still unsettled — exhausting the
 * wait without a stable pair must fail (with the sample trail as
 * diagnostics), never crop whatever the last rectangle happened to cover.
 */
export function scrollGeometrySettled(
  samples: readonly ScrollGeometrySample[],
): boolean {
  const last = samples.length - 1;
  return last >= 1 && scrollGeometryEqual(samples[last - 1], samples[last]);
}
