import { afterEach, describe, expect, it, vi } from "vitest";
import {
  waitForAnalysisDropTarget,
  waitForClassifyDockTargets,
} from "./helpers";

describe("analysis geometry waits", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("polls until a draft-write lock exposes the semantic target", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="order-board"><section class="timeline-panel"></section></div>
      </div>
    `;
    let measurements = 0;
    vi.stubGlobal("browser", {
      waitUntil: async (
        condition: () => Promise<boolean>,
        options: { timeoutMsg?: string },
      ) => {
        for (let poll = 0; poll < 4; poll += 1) {
          if (await condition()) return true;
        }
        throw new Error(options.timeoutMsg ?? "waitUntil timeout");
      },
      execute: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => {
        if (args[0] === "measure") {
          measurements += 1;
          if (measurements === 2) {
            const target = document.createElement("div");
            target.setAttribute("data-analysis-drop-target", "order:end");
            document.querySelector(".order-board")?.appendChild(target);
          }
        }
        return Promise.resolve(fn(...args));
      },
    });

    const geometry = await waitForAnalysisDropTarget("order:end");

    expect(measurements).toBe(2);
    expect(geometry.targets.some((target) => target.id === "order:end")).toBe(
      true,
    );
  });

  it("polls until a draft-write lock exposes every classify dock target", async () => {
    document.body.innerHTML = `
      <div data-analysis-workspace>
        <div class="classify-board"><div class="dock"></div></div>
      </div>
    `;
    let measurements = 0;
    vi.stubGlobal("browser", {
      waitUntil: async (
        condition: () => Promise<boolean>,
        options: { timeoutMsg?: string },
      ) => {
        for (let poll = 0; poll < 4; poll += 1) {
          if (await condition()) return true;
        }
        throw new Error(options.timeoutMsg ?? "waitUntil timeout");
      },
      execute: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => {
        if (args[0] === "measure") {
          measurements += 1;
          if (measurements === 2) {
            for (const groupId of ["g1", "g2"]) {
              const target = document.createElement("div");
              target.setAttribute("data-analysis-classify-dock-target", "true");
              target.setAttribute(
                "data-analysis-drop-target",
                `classify:group:${groupId}`,
              );
              document.querySelector(".dock")?.appendChild(target);
            }
          }
        }
        return Promise.resolve(fn(...args));
      },
    });

    const geometry = await waitForClassifyDockTargets(2);

    expect(measurements).toBe(2);
    expect(geometry.targets.filter((target) => target.dock)).toHaveLength(2);
  });
});
