// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useNavigate,
} from "@tanstack/react-router";
import { newMessagePortRpcSession, RpcStub, RpcTarget } from "capnweb";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppRouteMode, GatekeeperAppRouteReceiver } from "@gadgets/workshop-shared/app-host";
import type { GatekeeperAppNavigateOptions, GatekeeperAppPathReceiver } from "@gadgets/workshop-shared/gatekeeper-app";
import type { GatekeeperAppTheme, GatekeeperAppThemeReceiver } from "@gadgets/workshop-shared/theme";
import type { GatekeeperUiFrame } from "@gadgets/workshop-shared/gatekeeper";
import SandboxedGatekeeperApp from "./SandboxedGatekeeperApp";
import { appRouteFromMatch, appRouteLocation } from "./features/app-route/appRoute";

vi.mock("./ThemeContext", () => ({ useTheme: () => ({ resolvedThemeMode: "light" }) }));
vi.mock("./ServerConfigContext", () => ({ useServerConfig: () => ({ accentColor: null }) }));
vi.mock("./features/shell-app/useShellApp", () => ({ useShellApp: () => null }));
vi.mock("./features/shell-app/workshopStatus", () => ({
  useWorkshopStatus: () => ({
    userName: "Ada", isAdmin: false, siteName: "Workshop", notice: "", unreadChats: 0,
    connectionLost: false, themeMode: "system", uiLocale: "en", uiLocales: [],
  }),
}));
vi.mock("./errorReporting", () => ({ forwardTrustedFrameError: () => false }));
vi.mock("./AuthContext", () => ({ useAuthenticatedApi: () => ({ authenticatedApi: {} }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface TestHost extends RpcTarget {
  subscribeTheme(receiver: GatekeeperAppThemeReceiver): Promise<GatekeeperAppTheme>;
  subscribeRoute(receiver: GatekeeperAppRouteReceiver): Promise<string>;
  reportRoute(route: string, mode?: AppRouteMode): Promise<void>;
  subscribePath(receiver: GatekeeperAppPathReceiver): Promise<void>;
  navigatePath(path: unknown, options?: GatekeeperAppNavigateOptions): Promise<void>;
}

class EmptyUi extends RpcTarget {}

class TestThemeReceiver extends RpcTarget implements GatekeeperAppThemeReceiver {
  setTheme(_theme: GatekeeperAppTheme): void {}
}

class TestPathReceiver extends RpcTarget implements GatekeeperAppPathReceiver {
  paths: string[] = [];
  disposeCount = 0;

  setPath(path: string): void {
    this.paths.push(path);
  }

  [Symbol.dispose](): void {
    this.disposeCount++;
  }
}

class TestRouteReceiver extends RpcTarget implements GatekeeperAppRouteReceiver {
  routes: string[] = [];

  setRoute(route: string): void {
    this.routes.push(route);
  }
}

describe("SandboxedGatekeeperApp routes in the Workshop URL", () => {
  let container: HTMLDivElement | undefined;
  let root: Root | undefined;
  let host: RpcStub<TestHost> | undefined;

  afterEach(async () => {
    host?.[Symbol.dispose]();
    await act(async () => root?.unmount());
    container?.remove();
  });

  // Mount the host the way the shell does: the splat route holds the app's route, and the app's
  // reports are mirrored back into the URL (KeptGatekeeperApp's useMirrorRoute).
  async function mountRoutedApp(initialPath: string) {
    const frame = {
      iframeHtml: "<!doctype html><title>Context</title>",
      ui: new RpcStub(new EmptyUi()),
    } as unknown as GatekeeperUiFrame;
    const rootRoute = createRootRoute({ component: Outlet });
    const AppHost = () => {
      const { appId, _splat } = appRoute.useParams();
      const search = appRoute.useSearch();
      const navigate = useNavigate();
      const route = useMemo(() => appRouteFromMatch(_splat, search), [_splat, search]);
      const mirror = (next: string, mode: AppRouteMode) =>
        void navigate({ ...appRouteLocation(appId, next), replace: mode !== "push" });
      return (
        <SandboxedGatekeeperApp frame={frame} frameDocument={{ iframeHtml: frame.iframeHtml! }} documentKey="1"
          gatekeeperVendorId={appId} route={route} onRouteChange={mirror} onCapabilityLost={() => {}} />
      );
    };
    const appRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/gatekeepers/$appId/$",
      validateSearch: (search: Record<string, unknown>) => search,
      component: AppHost,
    });
    const router = createRouter({
      history: createMemoryHistory({ initialEntries: [initialPath] }),
      routeTree: rootRoute.addChildren([appRoute]),
    });

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root!.render(<RouterProvider router={router} />));

    const iframe = container.querySelector("iframe");
    if (!iframe) throw new Error("Missing gatekeeper iframe");
    const { port1, port2 } = new MessageChannel();
    host = newMessagePortRpcSession<TestHost>(port1);
    window.dispatchEvent(new MessageEvent("message", {
      data: { type: "handshake" }, origin: "null", source: iframe.contentWindow, ports: [port2],
    }));
    return { iframe, router };
  }

  it("syncs the app-local path with the URL and browser history without remounting", async () => {
    const { iframe, router } = await mountRoutedApp("/gatekeepers/context/collections/c1");
    const receiver = new TestPathReceiver();
    // The current path arrives through setPath() before subscribePath() resolves.
    await host!.subscribePath(receiver);
    expect(receiver.paths).toEqual(["/collections/c1"]);
    const lastPath = () => receiver.paths.at(-1);

    // Segments carry any character but "/"; the URL percent-encodes them.
    const filePath = "/collections/c1/files/guides/a b#?%.md";
    await act(async () => {
      await host!.navigatePath(filePath);
    });
    await vi.waitFor(() => expect(router.state.location.href).toBe(
      "/gatekeepers/context/collections/c1/files/guides/a%20b%23%3F%25.md",
    ));
    await vi.waitFor(() => expect(lastPath()).toBe(filePath));
    const pushed = router.history.length;

    // The current path is a no-op; replace swaps the entry rather than pushing one.
    await act(async () => {
      await host!.navigatePath(filePath);
      await host!.navigatePath("/collections/c1/files/renamed.md", { replace: true });
    });
    await vi.waitFor(() => expect(lastPath()).toBe("/collections/c1/files/renamed.md"));
    expect(router.history.length).toBe(pushed);

    // Back/Forward reach the live app through the same session, and the iframe stays mounted.
    await act(async () => router.history.back());
    await vi.waitFor(() => expect(lastPath()).toBe("/collections/c1"));
    await act(async () => router.history.forward());
    await vi.waitFor(() => expect(lastPath()).toBe("/collections/c1/files/renamed.md"));
    expect(container!.querySelector("iframe")).toBe(iframe);

    await act(async () => {
      await host!.navigatePath("/");
    });
    await vi.waitFor(() => expect(router.state.location.href).toBe("/gatekeepers/context"));
    await vi.waitFor(() => expect(lastPath()).toBe("/"));
  });

  it.each([
    ["a relative path", "collections/c1"],
    ["an empty segment", "/collections//c1"],
    ["a trailing slash", "/collections/c1/"],
    ["a parent segment", "/collections/../admin"],
    ["a control character", "/collections/c1\n"],
    ["an oversized path", `/${"x".repeat(4_096)}`],
    ["a non-string", 42],
  ])("rejects navigation to %s without moving", async (_name, path) => {
    const { router } = await mountRoutedApp("/gatekeepers/context/collections/c1");
    await expect(host!.navigatePath(path)).rejects.toThrow(/gatekeeper app path/i);
    expect(router.state.location.href).toBe("/gatekeepers/context/collections/c1");
  });

  it("releases a replaced path receiver and the current one on unmount", async () => {
    const { router } = await mountRoutedApp("/gatekeepers/context");
    const first = new TestPathReceiver();
    const second = new TestPathReceiver();
    await host!.subscribePath(first);
    await host!.subscribePath(second);
    await vi.waitFor(() => expect(first.disposeCount).toBe(1));

    await act(async () => {
      await host!.navigatePath("/collections/c2");
    });
    await vi.waitFor(() => expect(second.paths).toEqual(["/", "/collections/c2"]));
    expect(first.paths).toEqual(["/"]);
    expect(router.state.location.href).toBe("/gatekeepers/context/collections/c2");

    await act(async () => root!.unmount());
    root = undefined;
    await vi.waitFor(() => expect(second.disposeCount).toBe(1));
  });

  it("delivers the current path ahead of a change that commits while the app subscribes", async () => {
    const { router } = await mountRoutedApp("/gatekeepers/context/collections/c1");
    const receiver = new TestPathReceiver();
    // Until the app awaits the call, capnweb never pulls its result: this holds the window open
    // between the host running subscribePath() and the app learning the call's outcome.
    const subscription = host!.subscribePath(receiver);
    await vi.waitFor(() => expect(receiver.paths).toEqual(["/collections/c1"]));

    await act(async () => router.history.push("/gatekeepers/context/collections/c2"));
    await vi.waitFor(() => expect(receiver.paths).toEqual(["/collections/c1", "/collections/c2"]));
    await subscription;
    expect(receiver.paths).toEqual(["/collections/c1", "/collections/c2"]);
  });

  it("keeps a reported route with its query in the URL and pushes only foreign changes back", async () => {
    const { router } = await mountRoutedApp("/gatekeepers/context/trade/invoices?id=5");
    const receiver = new TestRouteReceiver();
    await expect(host!.subscribeRoute(receiver)).resolves.toBe("trade/invoices?id=5");

    await act(async () => {
      await host!.reportRoute("trade/invoices/7?tab=lines", "push");
    });
    await vi.waitFor(() => expect(router.state.location.href).toBe("/gatekeepers/context/trade/invoices/7?tab=lines"));

    await act(async () => router.history.back());
    await vi.waitFor(() => expect(receiver.routes).toEqual(["trade/invoices?id=5"]));
  });

  it("keeps the Workshop's own controls out of the frame's reach", async () => {
    await mountRoutedApp("/gatekeepers/context");
    const pathReceiver = new TestPathReceiver();
    await host!.subscribePath(pathReceiver);
    const theme = await host!.subscribeTheme(new TestThemeReceiver());

    // A stub forwards any name, so the frame can attempt these; the host must refuse them. An RpcPromise
    // is callable, and expect().rejects calls a function, so wrap it in a real promise first.
    const frameHost = host as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const refusal = (call: Promise<unknown>) =>
      expect(Promise.resolve(call)).rejects.toThrow("is not a function");
    await refusal(frameHost.pushRoute!("collections/forged"));
    await refusal(frameHost.updateTheme!({ mode: "dark", accentColor: null }));
    await refusal(frameHost.updateWorkshop!({}));
    await refusal(frameHost.suspendPresentation!());
    await refusal(frameHost.dispose!());

    await host!.subscribePath(pathReceiver);
    await expect(host!.subscribeTheme(new TestThemeReceiver())).resolves.toEqual(theme);
    expect(pathReceiver.paths).toEqual(["/", "/"]);
  });
});
