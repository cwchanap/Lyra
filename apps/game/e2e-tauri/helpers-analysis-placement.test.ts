import { afterEach, describe, expect, it, vi } from "vitest";
import { waitForAnalysisDropTarget } from "./helpers";

describe("waitForAnalysisDropTarget", () => {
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
});
