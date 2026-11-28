import { render, screen, waitFor, within } from "@testing-library/svelte";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import SublocationNav from "./SublocationNav.svelte";
import type { SublocationView } from "../state/types";

const sublocations: SublocationView[] = [
  {
    id: "coffee_shop",
    label: "喫茶店",
    sceneTag: "雨夜喫茶店",
    hotspots: [],
    characters: [],
  },
  {
    id: "alley",
    label: "小巷",
    sceneTag: "暗巷",
    hotspots: [],
    characters: [],
  },
  {
    id: "office",
    label: "事務所",
    sceneTag: "偵探事務所",
    hotspots: [],
    characters: [],
  },
];

describe("SublocationNav", () => {
  it("renders a button for each sublocation", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
  });

  it("marks the current sublocation as active", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "alley",
      onEnter: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).not.toHaveClass("active");
    expect(buttons[1]).toHaveClass("active");
    expect(buttons[2]).not.toHaveClass("active");
  });

  it("shows zero-padded index numbers", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    expect(within(buttons[0]).getByText("01")).toBeInTheDocument();
    expect(within(buttons[1]).getByText("02")).toBeInTheDocument();
    expect(within(buttons[2]).getByText("03")).toBeInTheDocument();
  });

  it("shows active mark only for current sublocation", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    expect(within(buttons[0]).getByText("▸")).toBeInTheDocument();
    expect(within(buttons[1]).queryByText("▸")).not.toBeInTheDocument();
    expect(within(buttons[2]).queryByText("▸")).not.toBeInTheDocument();
  });

  it("calls onEnter with correct id when clicking a button", async () => {
    const user = userEvent.setup();
    const onEnter = vi.fn();

    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter,
    });

    await user.click(screen.getByRole("button", { name: /小巷/ }));
    expect(onEnter).toHaveBeenCalledWith("alley");
  });

  it("disables all buttons when disabled prop is true", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      disabled: true,
    });

    const buttons = screen.getAllByRole("button");
    for (const btn of buttons) {
      expect(btn).toBeDisabled();
    }
  });

  it("adds scene class when placement is scene", () => {
    const { container } = render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
    });

    expect(container.querySelector("nav")).toHaveClass("scene");
  });

  it("provides operable direction controls for scene navigation only when overflowing", async () => {
    const user = userEvent.setup();
    const { container } = render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
    });
    const chips = container.querySelector<HTMLElement>(".chips")!;
    Object.defineProperty(chips, "clientWidth", {
      configurable: true,
      get: () => 200,
    });
    Object.defineProperty(chips, "scrollWidth", {
      configurable: true,
      get: () => 400,
    });
    window.dispatchEvent(new Event("resize"));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "向右捲動地點" }),
      ).toBeEnabled();
      expect(
        screen.getByRole("button", { name: "向左捲動地點" }),
      ).toBeEnabled();
    });
    chips.scrollBy = vi.fn();
    await user.click(screen.getByRole("button", { name: "向右捲動地點" }));
    await user.click(screen.getByRole("button", { name: "向左捲動地點" }));
    expect(chips.scrollBy).toHaveBeenNthCalledWith(1, { left: 160 });
    expect(chips.scrollBy).toHaveBeenNthCalledWith(2, { left: -160 });
  });

  it("disables scene direction controls when all locations fit without overflow", async () => {
    const { container } = render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
    });
    const chips = container.querySelector<HTMLElement>(".chips")!;
    Object.defineProperty(chips, "clientWidth", {
      configurable: true,
      get: () => 300,
    });
    Object.defineProperty(chips, "scrollWidth", {
      configurable: true,
      get: () => 300,
    });
    window.dispatchEvent(new Event("resize"));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "向左捲動地點" }),
      ).toBeDisabled();
      expect(
        screen.getByRole("button", { name: "向右捲動地點" }),
      ).toBeDisabled();
    });
  });

  it("recomputes scene overflow when chip content changes", async () => {
    const { container, rerender } = render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
      remaining: null,
    });
    const chips = container.querySelector<HTMLElement>(".chips")!;
    let overflowing = false;
    Object.defineProperty(chips, "clientWidth", {
      configurable: true,
      get: () => 300,
    });
    Object.defineProperty(chips, "scrollWidth", {
      configurable: true,
      get: () => (overflowing ? 400 : 300),
    });
    window.dispatchEvent(new Event("resize"));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "向右捲動地點" }),
      ).toBeDisabled();
    });

    overflowing = true;
    await rerender({
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
      remaining: { coffee_shop: 1 },
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "向右捲動地點" }),
      ).toBeEnabled();
    });
  });

  it("recomputes scene overflow once document fonts finish loading", async () => {
    let resolveFonts: (() => void) | undefined;
    const fonts = {
      ready: new Promise<void>((resolve) => {
        resolveFonts = resolve;
      }),
    };
    const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: fonts,
    });
    try {
      const { container } = render(SublocationNav, {
        sublocations,
        currentId: "coffee_shop",
        onEnter: vi.fn(),
        placement: "scene",
      });
      const chips = container.querySelector<HTMLElement>(".chips")!;
      let overflowing = false;
      Object.defineProperty(chips, "clientWidth", {
        configurable: true,
        get: () => 300,
      });
      Object.defineProperty(chips, "scrollWidth", {
        configurable: true,
        get: () => (overflowing ? 400 : 300),
      });
      window.dispatchEvent(new Event("resize"));
      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "向右捲動地點" }),
        ).toBeDisabled();
      });

      overflowing = true;
      resolveFonts?.();

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "向右捲動地點" }),
        ).toBeEnabled();
      });
    } finally {
      if (originalFonts) {
        Object.defineProperty(document, "fonts", originalFonts);
      } else {
        delete (document as { fonts?: FontFaceSet }).fonts;
      }
    }
  });

  it("hides an oversized scrollbar without shrinking the chips", async () => {
    let resize: ResizeObserverCallback | undefined;
    const disconnect = vi.fn();
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    try {
      const { container, unmount } = render(SublocationNav, {
        sublocations,
        currentId: "coffee_shop",
        onEnter: vi.fn(),
        placement: "scene",
      });
      const chips = container.querySelector<HTMLElement>(".chips")!;
      let height = 44;
      Object.defineProperty(chips, "clientHeight", { get: () => height });
      await waitFor(() => expect(resize).toBeDefined());
      resize!([], {} as ResizeObserver);
      expect(chips).not.toHaveClass("scrollbar-hidden");
      height = 40;
      resize!([], {} as ResizeObserver);
      expect(chips).toHaveClass("scrollbar-hidden");
      unmount();
      expect(disconnect).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("disables scene direction controls while navigation is disabled", () => {
    render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "scene",
      disabled: true,
    });
    expect(screen.getByRole("button", { name: "向左捲動地點" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "向右捲動地點" })).toBeDisabled();
  });

  it("brings the active scene chip into view on mount and selection change", async () => {
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      const { rerender } = render(SublocationNav, {
        sublocations,
        currentId: "coffee_shop",
        onEnter: vi.fn(),
        placement: "scene",
      });
      await waitFor(() =>
        expect(scroll).toHaveBeenCalledWith({
          inline: "nearest",
          block: "nearest",
        }),
      );
      expect(scroll.mock.instances[0]).toBe(
        screen.getByRole("button", { name: /喫茶店/ }),
      );
      scroll.mockClear();
      await rerender({
        sublocations,
        currentId: "office",
        onEnter: vi.fn(),
        placement: "scene",
      });
      await waitFor(() => expect(scroll).toHaveBeenCalledOnce());
      expect(scroll.mock.instances[0]).toBe(
        screen.getByRole("button", { name: /事務所/ }),
      );
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("does not add scene class when placement is page", () => {
    const { container } = render(SublocationNav, {
      sublocations,
      currentId: "coffee_shop",
      onEnter: vi.fn(),
      placement: "page",
    });

    expect(container.querySelector("nav")).not.toHaveClass("scene");
  });

  it("does not auto-scroll the page variant", async () => {
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      render(SublocationNav, {
        sublocations,
        currentId: "office",
        onEnter: vi.fn(),
        placement: "page",
      });
      await Promise.resolve();
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it("renders no active button when currentId is null", () => {
    render(SublocationNav, {
      sublocations,
      currentId: null,
      onEnter: vi.fn(),
    });

    const buttons = screen.getAllByRole("button");
    for (const btn of buttons) {
      expect(btn).not.toHaveClass("active");
    }
    expect(screen.queryByText("▸")).not.toBeInTheDocument();
  });
});
