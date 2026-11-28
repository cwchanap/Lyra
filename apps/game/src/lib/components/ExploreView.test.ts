import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { userEvent } from "@testing-library/user-event";
import { createRawSnippet } from "svelte";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import ExploreView from "./ExploreView.svelte";
import type {
  InvestigationMapView,
  SceneView,
  SublocationView,
} from "../state/types";

const cityMap: InvestigationMapView = {
  id: "city_map.tokyo",
  backgroundAssetId: "background.city_map.tokyo",
  nodes: [{ sublocationId: "coffee_shop", regionId: null, x: 0.5, y: 0.5 }],
  regions: [],
};

const sublocation: SublocationView = {
  id: "coffee_shop",
  label: "喫茶店",
  sceneTag: "雨夜喫茶店",
  hotspots: [
    {
      id: "table",
      label: "桌面",
      description: "濕掉的收據壓在杯底。",
      inspected: false,
      layout: { kind: "rect", x: 0.1, y: 0.2, w: 0.3, h: 0.2 },
    },
  ],
  characters: [],
};

function investigationScene(
  currentId: string | null = "coffee_shop",
  map: InvestigationMapView | null = null,
): SceneView & { kind: "investigation" } {
  return {
    kind: "investigation",
    id: "inv_scene",
    title: "調査開始",
    summary: "調查增田圭死亡現場。",
    index: 0,
    total: 1,
    currentSublocationId: currentId,
    map,
    visibleSublocations: [sublocation],
  };
}

describe("ExploreView", () => {
  it("keeps a long location name accessible within the declared HUD budget", async () => {
    const label = "雨夜證物調查室".repeat(40);
    const scene = investigationScene();
    scene.visibleSublocations = [{ ...sublocation, label }];
    render(ExploreView, {
      scene,
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    const location = screen.getByRole("region", { name: "目前地點" });
    expect(location).toHaveTextContent(label);
    expect(location).toHaveAttribute("tabindex", "0");
    expect(
      screen.getByRole("button", { name: new RegExp(label) }),
    ).toBeInTheDocument();
    location.focus();
    expect(location).toHaveFocus();

    const surface = readFileSync(
      "src/lib/components/InvestigationSceneSurface.svelte",
      "utf8",
    );
    const explore = readFileSync(
      "src/lib/components/ExploreView.svelte",
      "utf8",
    );
    const nav = readFileSync(
      "src/lib/components/SublocationNav.svelte",
      "utf8",
    );
    expect(surface).toMatch(
      /\.scene-label\s*\{[^}]*max-height:\s*74px;[^}]*overflow:\s*auto;/,
    );
    expect(explore).toMatch(/\.hud-side\s*\{[^}]*max-height:\s*74px;/);
    expect(surface).toMatch(
      /\.scene-hud\s*\{[^}]*gap:\s*6px;[^}]*padding:\s*8px /,
    );
    expect(nav).toMatch(
      /\.nav\.scene\s*\{[^}]*box-sizing:\s*border-box;[^}]*max-height:\s*54px;/,
    );
    expect(nav).toMatch(/\.scene button\s*\{[^}]*white-space:\s*nowrap;/);
    expect(8 + 74 + 6 + 54 + 8).toBe(150);
  });

  it.each([
    { name: "scene HUD", scene: investigationScene() },
    { name: "map header", scene: investigationScene(null, cityMap) },
  ])(
    "offers the game menu in the $name with its trigger as focus origin",
    async ({ scene }) => {
      const onOpenGameMenu = vi.fn();
      render(ExploreView, {
        scene,
        onInspect: vi.fn(),
        onInterview: vi.fn(),
        onEnterSublocation: vi.fn(),
        onOpenGameMenu,
      });
      const trigger = screen.getByRole("button", { name: "遊戲選單" });
      expect(trigger).toHaveAttribute("data-game-menu-trigger");
      expect(
        trigger.closest(
          scene.currentSublocationId ? ".scene-hud" : ".map-objective",
        ),
      ).not.toBeNull();
      await userEvent.setup().click(trigger);
      expect(onOpenGameMenu).toHaveBeenCalledExactlyOnceWith(trigger);
    },
  );

  it("keeps the HUD menu inaccessible behind the SHOW tray until it is closed", async () => {
    const user = userEvent.setup();
    const onOpenGameMenu = vi.fn();
    const scene = investigationScene();
    scene.visibleSublocations = [
      {
        ...sublocation,
        characters: [
          {
            id: "clerk",
            name: "店員",
            role: "證人",
            bio: "",
            acceptsPresent: true,
            layout: null,
            topics: [],
          },
        ],
      },
    ];
    render(ExploreView, {
      scene,
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
      onOpenGameMenu,
    });
    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    const hud = trigger.closest<HTMLElement>(".scene-hud")!;
    await user.click(screen.getByRole("button", { name: /出示紀錄/ }));
    expect(hud.inert || hud.hasAttribute("inert")).toBe(true);
    const tray = screen.getByRole("dialog", { name: "出示紀錄" });
    expect(tray.querySelector("[data-game-menu-trigger]")).toBeNull();
    await user.click(within(tray).getByRole("button", { name: /收回/ }));
    expect(hud.inert || hud.hasAttribute("inert")).toBe(false);
    await user.click(trigger);
    expect(onOpenGameMenu).toHaveBeenCalledExactlyOnceWith(trigger);
  });

  it("renders InvestigationSceneSurface when investigation scene has a current sublocation", async () => {
    render(ExploreView, {
      scene: investigationScene(),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /調查：桌面/ }),
      ).toBeInTheDocument();
    });
  });

  it("renders muted message and the game menu when investigation has no current sublocation", async () => {
    const onOpenGameMenu = vi.fn();
    render(ExploreView, {
      scene: investigationScene(null),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
      onOpenGameMenu,
    });

    expect(screen.getByText("尚未進入任何地點。")).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "遊戲選單" });
    await userEvent.setup().click(trigger);
    expect(onOpenGameMenu).toHaveBeenCalledExactlyOnceWith(trigger);
  });

  it("renders the city map when the scene is mapped and no sublocation is entered", async () => {
    render(ExploreView, {
      scene: investigationScene(null, cityMap),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    // jsdom fires no real image load events; the map gate needs one.
    await waitFor(() => {
      expect(document.querySelector("img.map-background")).not.toBeNull();
    });
    await fireEvent.load(
      document.querySelector("img.map-background") as HTMLImageElement,
    );

    expect(
      screen.getByRole("button", {
        name: /前往：喫茶店 — 調查增田圭死亡現場。/,
      }),
    ).toHaveAttribute("data-map-destination", "coffee_shop");
    expect(screen.queryByText("尚未進入任何地點。")).not.toBeInTheDocument();
  });

  it("never renders SublocationNav for a mapped scene, even after entering", () => {
    render(ExploreView, {
      scene: investigationScene("coffee_shop", cityMap),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByText("地點 · LOCATIONS")).not.toBeInTheDocument();
  });

  it("renders the city map without SublocationNav while pending destination selection", () => {
    render(ExploreView, {
      scene: investigationScene(null, cityMap),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("renders InvestigationSceneSurface with SublocationNav for a mapless entered scene", () => {
    render(ExploreView, {
      scene: investigationScene("coffee_shop"),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    expect(
      screen.getByRole("navigation", { name: "地點導航" }),
    ).toBeInTheDocument();
  });

  it("renders nothing for a non-investigation scene", () => {
    const { container } = render(ExploreView, {
      scene: {
        kind: "linear",
        id: "intro",
        title: "序章",
        summary: "",
        index: 0,
        total: 1,
      },
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    expect(container.querySelector("button")).not.toBeInTheDocument();
    expect(container.textContent).not.toContain("尚未進入");
  });

  it("passes disabled prop to surface and nav", async () => {
    render(ExploreView, {
      scene: investigationScene(),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
      disabled: true,
    });

    await waitFor(() => {
      const buttons = screen.getAllByRole("button");
      for (const btn of buttons) {
        expect(btn).toBeDisabled();
      }
    });
  });

  it("wires onInspect through to InvestigationSceneSurface", async () => {
    const user = userEvent.setup();
    const onInspect = vi.fn();

    render(ExploreView, {
      scene: investigationScene(),
      onInspect,
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /調查：桌面/ }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /調查：桌面/ }));
    expect(onInspect).toHaveBeenCalledWith("table");
  });

  it("renders SublocationNav with scene placement", async () => {
    render(ExploreView, {
      scene: investigationScene(),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    await waitFor(() => {
      expect(screen.getByText("地點 · LOCATIONS")).toBeInTheDocument();
    });
  });

  it("renders a supplied HUD once beside the existing sublocation navigation", async () => {
    const hud = createRawSnippet(() => ({
      render: () => '<p data-testid="primary-objective-hud">追查雨夜目擊者</p>',
    }));

    render(ExploreView, {
      scene: investigationScene(),
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
      hud,
    });

    await waitFor(() => {
      const sceneHud = document.querySelector(".scene-hud");
      const navigation = screen.getByRole("navigation", {
        name: "地點導航",
      });
      const objectiveHud = screen.getByTestId("primary-objective-hud");

      expect(sceneHud).toContainElement(navigation);
      expect(sceneHud).toContainElement(objectiveHud);
      expect(screen.getAllByTestId("primary-objective-hud")).toHaveLength(1);
      expect(
        navigation.compareDocumentPosition(objectiveHud) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.toBe(0);
    });
  });

  it("anchors the navigator and objective in a shared container instead of pinning each at the same top offset", async () => {
    // Both HUDs remain in one host so the scene header can lay them out together.
    const manySublocations: SublocationView[] = Array.from(
      { length: 8 },
      (_, index) => ({
        id: `loc_${index}`,
        label: `地點 ${index + 1}`,
        sceneTag: `場景 ${index + 1}`,
        hotspots: [],
        characters: [],
      }),
    );
    const scene: SceneView & { kind: "investigation" } = {
      kind: "investigation",
      id: "inv_scene",
      title: "調査開始",
      summary: "",
      index: 0,
      total: 1,
      currentSublocationId: "loc_0",
      map: null,
      visibleSublocations: manySublocations,
    };
    const hud = createRawSnippet(() => ({
      render: () =>
        '<section class="primary-objective-hud"><p>追查雨夜目擊者</p></section>',
    }));

    render(ExploreView, {
      scene,
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
      hud,
    });

    await waitFor(() => {
      expect(
        screen.getByRole("navigation", { name: "地點導航" }),
      ).toBeInTheDocument();
    });

    const navigation = screen.getByRole("navigation", { name: "地點導航" });
    const objectiveHud = document.querySelector(
      ".primary-objective-hud",
    ) as HTMLElement | null;
    expect(objectiveHud).not.toBeNull();

    // Both HUDs resolve to the SAME `.explore-hud` ancestor — the single
    // positioned host — rather than each anchoring itself independently.
    const navHost = navigation.closest(".explore-hud");
    const objectiveHost = objectiveHud!.closest(".explore-hud");
    expect(navHost).not.toBeNull();
    expect(navHost).toBe(objectiveHost);
    expect(navHost!.parentElement).toBe(document.querySelector(".scene-hud"));

    // The objective follows the navigator in document order; when the wrapped
    // navigator grows tall the objective flows after it instead of overlapping.
    expect(
      navigation.compareDocumentPosition(objectiveHud!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);

    // The navigator keeps its scene styling and its wrapping chip row, so a
    // long location list grows the navigator height (which the shared host
    // accounts for).
    expect(navigation).toHaveClass("scene");
    expect(navigation.querySelector(".chips")).not.toBeNull();
  });

  it("shows auto-outro progress and per-location open targets", async () => {
    const yard: SublocationView = {
      id: "yard",
      label: "後院",
      sceneTag: "雨中的後院",
      hotspots: [
        {
          id: "gate",
          label: "後門",
          description: "門閂被撬過。",
          inspected: false,
          layout: { kind: "rect", x: 0.5, y: 0.5, w: 0.1, h: 0.1 },
        },
        {
          id: "bin",
          label: "垃圾桶",
          description: "空的。",
          inspected: true,
          layout: { kind: "rect", x: 0.7, y: 0.5, w: 0.1, h: 0.1 },
        },
      ],
      characters: [
        {
          id: "neighbor",
          name: "鄰居",
          role: "目擊者",
          bio: "",
          acceptsPresent: false,
          layout: null,
          topics: [
            {
              id: "noise",
              label: "聲響",
              discussed: false,
              requiresPresent: false,
            },
          ],
        },
      ],
    };
    render(ExploreView, {
      scene: {
        ...investigationScene(),
        visibleSublocations: [sublocation, yard],
        outroProgress: { done: 1, total: 4 },
      },
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    const progress = await screen.findByRole("status", { name: "調查進度" });
    expect(progress).toHaveTextContent("1 / 4");
    expect(progress).toHaveTextContent("尚有 3 項未查");
    expect(progress).toHaveTextContent("全部查完後自動前進");

    const navigation = screen.getByRole("navigation", { name: "地點導航" });
    expect(
      within(navigation).getByRole("button", { name: /喫茶店/ }),
    ).toHaveTextContent("尚有 1 項未查");
    expect(
      within(navigation).getByRole("button", { name: /後院/ }),
    ).toHaveTextContent("尚有 2 項未查");
  });

  it("hides progress when an authored unlock decides the outro", async () => {
    render(ExploreView, {
      scene: { ...investigationScene(), outroProgress: null },
      onInspect: vi.fn(),
      onInterview: vi.fn(),
      onEnterSublocation: vi.fn(),
    });

    const navigation = await screen.findByRole("navigation", {
      name: "地點導航",
    });
    expect(
      screen.queryByRole("status", { name: "調查進度" }),
    ).not.toBeInTheDocument();
    expect(navigation).not.toHaveTextContent("未查");
  });
});
