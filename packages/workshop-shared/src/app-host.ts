import type { RpcTarget } from "capnweb";
import type { RpcStub } from "capnweb";
import type { GatekeeperAppTheme, GatekeeperAppThemeReceiver } from "./theme.js";
import type { Tour, TourRect } from "./tour.js";
import type { GatekeeperAppNavigation } from "./gatekeeper-app.js";

/**
 * What a launcher action does; the host colours, filters and ranks by it. `create` opens a new
 * document form, `list` a journal or register, `report` a report, `operation` a process screen
 * (close a month, run payroll, import a statement), `settings` a configuration screen.
 */
export type AppActionKind = "create" | "list" | "report" | "operation" | "settings";

/**
 * One launcher entry of a gatekeeper management app (GatekeeperUser.getAppNavigation). Picking it opens
 * the app at `route`. Plain data from an untrusted app: the host validates and truncates it.
 */
export type AppAction = {
  /** Unique within the app. */
  id: string;
  /** Short title in the user's language, e.g. "New cash receipt order". */
  title: string;
  /** Where it lives inside the app, e.g. "Cash desk". */
  subtitle?: string;
  /** Extra match terms: synonyms, abbreviations, legacy names. */
  keywords?: string[];
  kind: AppActionKind;
  route: string;
  /** Suggested on the home page and boosted in launcher ranking: the app's few everyday actions. */
  featured?: boolean;
  /** Launcher type tab the action is grouped under: the kind of the section it opens. Absent = the Settings type for `settings` actions, else Other. */
  menu?: AppMenuKind;
  /** Sub-heading inside the app's block of the launcher, e.g. the section label. */
  group?: string;
  /** Id of the `AppNavigation.modules` row the action belongs to, for apps that publish several modules; absent = the app itself. */
  module?: string;
};

/**
 * Where an action sits in the launcher's type tabs: the kind of the section it opens. A module's
 * `overview` landing dashboard has no tab.
 */
export type AppSectionKind = "overview" | "documents" | "registers" | "journals" | "reports" | "references" | "classifiers" | "settings";
export type AppMenuKind = Exclude<AppSectionKind, "overview" | "settings">;

/**
 * What a management app exposes to the host: its launcher actions (⌘K) and the modules they belong to.
 */
export type AppNavigation = { actions: AppAction[]; modules?: AppActionModule[] };

/** A module of a composed app: the block heading, icon and match context of its actions in the launcher and on the home cards. */
export type AppActionModule = { id: string; title: string; icon?: { url: string } };

/**
 * Launcher navigation between the Workshop host and a sandboxed gatekeeper app. The frame has no
 * URL the user sees, so the host keeps the app route in its own URL
 * (`/gatekeepers/<appId>/<route path>?<route query>`) and hands Workshop-side changes (launcher,
 * Back/Forward, app links) to the open app over this channel; nothing remounts. A route is the
 * app's hash route without the leading `#` (`section/sub?key=value`). An app that needs only a
 * path uses the path channel of GatekeeperAppNavigation instead; both see the same URL.
 */
export interface GatekeeperAppRouteReceiver extends RpcTarget {
  /** Navigate the open app to a route the app did not report itself. */
  setRoute(route: string): void;
  /**
   * The user is about to open `route` (pointer resting on, or focus on, a launcher item): load what it needs in the background without navigating. Optional; a hint the host never
   * waits for, and a failure is ignored.
   */
  preloadRoute?(route: string): void;
}

/**
 * How a reported route enters the Workshop history: `push` adds an entry (a new screen: module,
 * section, record), `replace` overwrites the current one (filters, tabs, period on the same screen).
 */
export type AppRouteMode = "push" | "replace";

/** Longest route the host accepts from the URL or from an app. */
export const MAX_APP_ROUTE_LENGTH = 4096;

// oxlint-disable-next-line no-control-regex -- control characters are exactly what is rejected.
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

// A route path segment: non-empty, not `.`/`..`, and percent-decoding to text without `/` or control
// characters, so it maps onto exactly one segment of the Workshop URL.
function isRouteSegment(segment: string): boolean {
  if (segment === "" || segment === "." || segment === "..") return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return false;
  }
  return !decoded.includes("/") && !CONTROL_CHARACTER.test(decoded);
}

/**
 * A route is app-relative: bounded, no scheme, no `#`, no leading `/`, and its path part (before
 * `?`) is empty or well-formed segments separated by `/`.
 */
export function isAppRoute(route: unknown): route is string {
  if (typeof route !== "string" || route.length > MAX_APP_ROUTE_LENGTH || route.includes("#")
      || route.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(route)) return false;
  let path = route.split("?", 1)[0]!;
  return path === "" || path.split("/").every(isRouteSegment);
}

/** A gatekeeper app id: the lowercased suffix of its GATEKEEPER_<NAME> binding. */
export function isAppId(appId: unknown): appId is string {
  return typeof appId === "string" && /^[a-z0-9_]{1,64}$/.test(appId);
}

/** Longest frame URL the host loads. */
const MAX_APP_FRAME_URL_LENGTH = 512;

/**
 * A frame URL (GatekeeperUiFrame.iframeUrl) is a same-origin path under the vendor's own
 * `/gatekeeper/<vendor>/` prefix (underscores in the id become dashes), without `//`, `\` or `..`
 * segments, so an app can never point its frame at another vendor's or the Workshop's routes.
 */
export function isAppFrameUrl(url: unknown, vendorId: string): url is string {
  return typeof url === "string"
    && url.length <= MAX_APP_FRAME_URL_LENGTH
    && url.startsWith(`/gatekeeper/${vendorId.replaceAll("_", "-")}/`)
    && !url.includes("//")
    && !url.includes("\\")
    && !url.split(/[?#]/)[0]!.split("/").includes("..");
}

/**
 * The host capability the Workshop hands a sandboxed gatekeeper app's frame over its message port,
 * as the frame sees it (the frame holds an `RpcStub<GatekeeperAppHost>`). The host methods that
 * only some apps use (workspace navigation, prompts, presentation) are not part of this contract.
 */
export interface GatekeeperAppHost extends RpcTarget, GatekeeperAppNavigation {
  /** Learn the current theme and register a receiver for later changes. */
  subscribeTheme(receiver: RpcStub<GatekeeperAppThemeReceiver>): GatekeeperAppTheme;
  /** Register for Workshop-side navigation; returns the route to open (from the Workshop URL). */
  subscribeRoute(receiver: RpcStub<GatekeeperAppRouteReceiver>): string;
  /**
   * Keep this document when the Workshop re-acquires the app's `ui` (its socket reconnected, a deploy
   * replaced the backend, the capability was reset): the host swaps `ui` under the live session and calls
   * the receiver instead of reloading the frame. Without a subscription the frame reloads.
   */
  subscribeUi(receiver: RpcStub<GatekeeperAppUiReceiver>): void;
  /**
   * Report an in-app navigation so the Workshop mirrors it into its URL; `mode` (default `replace`)
   * decides whether Back returns to the previous screen. Invalid routes or modes throw.
   */
  reportRoute(route: string, mode?: AppRouteMode): void;
  /**
   * Go Back in the Workshop history past the entries of the current screen (same app, same route path)
   * when the entry before them shows this app — at `path` (a route without `?…`) when given. Returns
   * whether it went back; on `false` the app navigates itself. Invalid paths throw.
   */
  back(path?: string): boolean;
  /** Open the Workshop's ⌘K launcher; keystrokes inside the frame never reach the Workshop. */
  openSearch(): void;
  /**
   * Open another gatekeeper app at a route; `newTab` opens it in a new browser tab (the frame cannot
   * open windows itself). Invalid ids or routes throw.
   */
  openApp(appId: string, route: string, newTab?: boolean): void;
  /**
   * Re-read the user's apps and navigation (launcher actions), e.g. after the app changed which
   * of its areas the user sees. Calls in quick succession are ignored.
   */
  refreshNavigation(): void;
  /** Name the open screen for the browser tab (null = none: the Workshop shows the app's own name); validated and capped by the host. */
  setTitle(title: string | null): void;
  /** Reload the Workshop page: the frame cannot reload itself (a second handshake ends its session). Apps call it from a user click. */
  reloadPage(): void;
  /**
   * Read a small UI preference the Workshop keeps for apps (the frame has no storage of its own).
   * Keys are lowercase kebab-case, at most 40 characters; unset or unreadable yields null.
   */
  getAppPreference(key: string): string | null;
  /** Write a UI preference (see getAppPreference); values are at most 256 characters. */
  setAppPreference(key: string, value: string): void;
  /**
   * Ask the Workshop to run an interface tour over this frame. The host runs it once
   * per user and tour version unless `replay`; it waits until the app is on screen. Invalid tours throw.
   */
  startTour(tour: Tour, locator: RpcStub<GatekeeperAppTourLocator>, replay?: boolean): void;
  /**
   * Shell app only (AccountDescription.providesUi.shell), like the six methods below; any other app
   * gets "Not the shell app." Learn the Workshop session status the app's chrome shows and register
   * for later changes.
   */
  subscribeWorkshop(receiver: RpcStub<GatekeeperAppWorkshopReceiver>): WorkshopStatus;
  /** Open a Workshop page over the app (chats in a side panel, the rest full page). Invalid pages throw. */
  openWorkshop(page: WorkshopPage): void;
  /**
   * Start a new chat with `prompt` as its first message, sent at once (chats open in the side
   * panel); `openPrompt` only drafts it. Empty or over-long prompts throw.
   */
  sendPrompt(prompt: string): void;
  /** Switch the Workshop theme. Invalid modes throw. */
  setThemeMode(mode: WorkshopThemeMode): void;
  /** Sign the user out of the Workshop. */
  signOut(): void;
  /** Open an http(s) link in a new tab (`noopener`); the frame cannot open windows. Other links throw. */
  openExternal(href: string): void;
  /** Save `code` (one of WorkshopStatus.uiLocales) as the user's language and reload into it. Unknown codes throw. */
  setUiLocale(code: string): void;
}

/** Workshop pages a shell app opens: the chat pages in the side panel, the rest full page. */
export const WORKSHOP_PAGES = ["chat", "chats", "unread", "connections", "profile", "admin", "gatekeepers"] as const;
export type WorkshopPage = (typeof WORKSHOP_PAGES)[number];

/** A known Workshop page (see WORKSHOP_PAGES). */
export function isWorkshopPage(page: unknown): page is WorkshopPage {
  return typeof page === "string" && (WORKSHOP_PAGES as readonly string[]).includes(page);
}

export const WORKSHOP_THEME_MODES = ["system", "light", "dark"] as const;
export type WorkshopThemeMode = (typeof WORKSHOP_THEME_MODES)[number];

/** A known theme mode (see WORKSHOP_THEME_MODES). */
export function isWorkshopThemeMode(mode: unknown): mode is WorkshopThemeMode {
  return typeof mode === "string" && (WORKSHOP_THEME_MODES as readonly string[]).includes(mode);
}

/** Longest link a shell app opens through openExternal. */
export const MAX_EXTERNAL_HREF = 2048;

/** An http(s) URL a shell app may open in a new tab. */
export function isExternalHref(href: unknown): href is string {
  if (typeof href !== "string" || href.length > MAX_EXTERNAL_HREF) return false;
  try {
    let { protocol } = new URL(href);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** What a shell app's chrome shows about the Workshop session. */
export type WorkshopStatus = {
  userName: string;
  /** Deployment admin: the chrome offers the Workshop's administration page. */
  isAdmin: boolean;
  /** The site name the admin set: "" = none set (no default is substituted), null = not loaded yet. */
  siteName: string | null;
  /** Same-origin URL of the deployment logo; absent = none set or not loaded yet. */
  siteLogoUrl?: string;
  /** The deployment announcement ("" = none). */
  notice: string;
  /** Unread chat messages across the user's workspaces. */
  unreadChats: number;
  /** The Workshop lost its server connection and is reconnecting. */
  connectionLost: boolean;
  themeMode: WorkshopThemeMode;
  /** The page's language. */
  uiLocale: string;
  /** Languages the build serves, each named in itself; fewer than two = no language choice. */
  uiLocales: { code: string; name: string }[];
};

/** Frame side of the Workshop status: pushed on every change. */
export interface GatekeeperAppWorkshopReceiver extends RpcTarget {
  setWorkshop(status: WorkshopStatus): void;
}

/** Frame side of a re-acquired `ui` capability (GatekeeperAppHost.subscribeUi). */
export interface GatekeeperAppUiReceiver extends RpcTarget {
  /** `host.ui` now reaches a new capability; capabilities obtained from the old one are dead. */
  uiReplaced(): void;
  /** After a replacement: the module entry script a fresh load of this frame's document would run. */
  latestEntryScript(entryScript: string): void;
}

/**
 * Frame side of a tour: where a `data-tour` anchor is, in the frame's viewport px; null when it is
 * absent or hidden. `reveal` scrolls it into view first.
 */
export interface GatekeeperAppTourLocator extends RpcTarget {
  locate(anchor: string, reveal: boolean): TourRect | null;
}

const ACTION_KINDS: Record<AppActionKind, true> = { create: true, list: true, report: true, operation: true, settings: true };
const MENU_KINDS: Record<AppMenuKind, true> = { documents: true, registers: true, journals: true, reports: true, references: true, classifiers: true };
// One app may publish every module's actions (a composed app), hence the generous cap.
const MAX_ACTIONS = 1000;
const MAX_TEXT = 120;
const MAX_KEYWORDS = 12;
const MAX_KEYWORD = 40;
const MAX_GROUP = 60;
const MAX_MODULES = 64;

/** Keep well-formed modules: unique ids, a title, an optional icon URL; capped. */
function sanitizeAppModules(raw: unknown): AppActionModule[] {
  if (!Array.isArray(raw)) return [];
  let result: AppActionModule[] = [];
  let ids: Record<string, true> = {};
  for (let item of raw) {
    if (result.length >= MAX_MODULES) break;
    if (typeof item !== "object" || item === null) continue;
    let { id, title, icon } = item as Record<string, unknown>;
    if (typeof id !== "string" || !id || ids[id] || typeof title !== "string" || !title.trim()) continue;
    ids[id] = true;
    let url = typeof icon === "object" && icon !== null ? (icon as Record<string, unknown>).url : undefined;
    result.push({ id, title: title.trim().slice(0, MAX_GROUP), icon: typeof url === "string" ? { url } : undefined });
  }
  return result;
}

/** Keep a well-formed navigation payload from an untrusted app: invalid actions and modules are dropped, the rest capped. */
export function sanitizeAppNavigation(raw: unknown): AppNavigation {
  if (typeof raw !== "object" || raw === null) return { actions: [] };
  let { actions, modules } = raw as Record<string, unknown>;
  let result: AppNavigation = { actions: sanitizeAppActions(actions) };
  let known = sanitizeAppModules(modules);
  if (known.length > 0) result.modules = known;
  for (let action of result.actions) if (action.module && !known.some((module) => module.id === action.module)) action.module = undefined;
  return result;
}

/** Keep well-formed actions from an untrusted app: unique ids, known kinds and menus, valid routes, capped text. */
function sanitizeAppActions(raw: unknown): AppAction[] {
  if (!Array.isArray(raw)) return [];
  let result: AppAction[] = [];
  let ids: Record<string, true> = {};
  for (let item of raw) {
    if (result.length >= MAX_ACTIONS) break;
    if (typeof item !== "object" || item === null) continue;
    let { id, title, subtitle, keywords, kind, menu, group, module, route, featured } = item as Record<string, unknown>;
    if (typeof id !== "string" || ids[id] || typeof title !== "string" || !title.trim()) continue;
    if (typeof kind !== "string" || !Object.hasOwn(ACTION_KINDS, kind) || !isAppRoute(route)) continue;
    if (menu !== undefined && (typeof menu !== "string" || !Object.hasOwn(MENU_KINDS, menu))) continue;
    ids[id] = true;
    result.push({
      id,
      title: title.slice(0, MAX_TEXT),
      subtitle: typeof subtitle === "string" ? subtitle.slice(0, MAX_TEXT) : undefined,
      keywords: Array.isArray(keywords)
        ? keywords.filter((keyword): keyword is string => typeof keyword === "string").slice(0, MAX_KEYWORDS).map((keyword) => keyword.slice(0, MAX_KEYWORD))
        : undefined,
      kind: kind as AppActionKind,
      menu: menu as AppMenuKind | undefined,
      group: typeof group === "string" && group.trim() ? group.slice(0, MAX_GROUP) : undefined,
      module: typeof module === "string" && module ? module : undefined,
      route,
      featured: featured === true || undefined,
    });
  }
  return result;
}

/**
 * One record-search result from a gatekeeper management app (GatekeeperUser.searchApp). Picking it
 * opens the app at `route`. Plain data from an untrusted app: the host validates and truncates it.
 */
export type AppSearchHit = {
  /** Unique within the app's search results. */
  id: string;
  /** Primary result label. */
  title: string;
  /** Optional secondary context, such as organization or number. */
  subtitle?: string;
  /** Short record-kind label. */
  kind?: string;
  /** App-relative route to open. */
  route: string;
};

/** Keep well-formed record-search hits from an untrusted app. */
export function sanitizeAppSearchHits(raw: unknown): AppSearchHit[] {
  if (!Array.isArray(raw)) return [];
  let result: AppSearchHit[] = [];
  let ids: Record<string, true> = {};
  for (let item of raw) {
    if (result.length >= 5) break;
    if (typeof item !== "object" || item === null) continue;
    let { id, title, subtitle, kind, route } = item as Record<string, unknown>;
    if (typeof id !== "string" || ids[id] || typeof title !== "string" || !title.trim()
        || !isAppRoute(route)) continue;
    ids[id] = true;
    result.push({
      id,
      title: title.slice(0, MAX_TEXT),
      subtitle: typeof subtitle === "string" ? subtitle.slice(0, MAX_TEXT) : undefined,
      kind: typeof kind === "string" ? kind.slice(0, 40) : undefined,
      route,
    });
  }
  return result;
}

/**
 * One work queue of the actor (GatekeeperUser.getWork): rows that wait for them in an app, e.g.
 * "Statement lines to post" with its open count. A click opens the app at `route`. Plain data from an
 * untrusted app: the host validates and truncates it.
 */
export type AppWorkItem = {
  id: string;
  title: string;
  /** The module or area the queue belongs to. */
  group?: string;
  /** Id of the `AppNavigation.modules` row of the queue (its icon), for apps that publish several modules. */
  module?: string;
  /** What narrows it, e.g. the organization when the actor works in several. */
  subtitle?: string;
  /** Open items; the app sends only non-empty queues. */
  count: number;
  route: string;
};

/** The actor's work queues in the app's own order. */
export type AppWork = { items: AppWorkItem[] };

/** Most queues the host keeps per app. */
export const MAX_WORK_ITEMS = 40;

/** Keep well-formed queues with a positive count from an untrusted app, capped. */
export function sanitizeAppWork(raw: unknown): AppWork {
  if (typeof raw !== "object" || raw === null) return { items: [] };
  let { items } = raw as Record<string, unknown>;
  let ids: Record<string, true> = {};
  let result: AppWorkItem[] = [];
  for (let item of Array.isArray(items) ? items : []) {
    if (result.length >= MAX_WORK_ITEMS) break;
    if (typeof item !== "object" || item === null) continue;
    let { id, title, group, module, subtitle, count, route } = item as Record<string, unknown>;
    if (typeof id !== "string" || !NAV_ID.test(id) || ids[id] || typeof title !== "string" || !title.trim()) continue;
    if (typeof count !== "number" || !Number.isFinite(count) || count < 1 || !isAppRoute(route)) continue;
    ids[id] = true;
    result.push({
      id,
      title: title.slice(0, MAX_TEXT),
      group: typeof group === "string" && group ? group.slice(0, MAX_GROUP) : undefined,
      module: typeof module === "string" && NAV_ID.test(module) ? module : undefined,
      subtitle: typeof subtitle === "string" && subtitle ? subtitle.slice(0, MAX_TEXT) : undefined,
      count: Math.floor(count),
      route,
    });
  }
  return { items: result };
}

/** One row of an app profile card: `label` left, optional `value` right; `copy` adds a copy button for `value` (else `label`). */
export type AppProfileRow = { label: string; value?: string; copy?: true };

/** Rows under an optional sub-heading. */
export type AppProfileGroup = { title?: string; rows: AppProfileRow[] };

/**
 * One card of a management app on the Workshop profile page (GatekeeperUser.getAppProfile): what the
 * app knows about the signed-in user, e.g. their access. Read-only plain data from an untrusted app.
 */
export type AppProfileCard = {
  id: string;
  title: string;
  caption?: string;
  /** Shown instead of the rows when no group has one. */
  empty?: string;
  groups: AppProfileGroup[];
  /** Opens the app at `route`. */
  link?: { title: string; route: string };
};

/** The actor's profile cards in the app's own order. */
export type AppProfile = { cards: AppProfileCard[] };

/** Most cards the host keeps per app. */
export const MAX_PROFILE_CARDS = 8;
/** Rows per card, across its groups. */
export const MAX_PROFILE_ROWS = 400;
const MAX_PROFILE_NOTE = 240;
const MAX_PROFILE_VALUE = 1000;

function profileText(raw: unknown, max: number): string | undefined {
  return typeof raw === "string" && raw.trim() ? raw.slice(0, max) : undefined;
}

/** Keep well-formed cards, groups and rows from an untrusted app, capped. */
export function sanitizeAppProfile(raw: unknown): AppProfile {
  if (typeof raw !== "object" || raw === null) return { cards: [] };
  let { cards } = raw as Record<string, unknown>;
  let ids: Record<string, true> = {};
  let result: AppProfileCard[] = [];
  for (let card of Array.isArray(cards) ? cards : []) {
    if (result.length >= MAX_PROFILE_CARDS) break;
    if (typeof card !== "object" || card === null) continue;
    let { id, title, caption, empty, groups, link } = card as Record<string, unknown>;
    let cardTitle = profileText(title, MAX_TEXT);
    if (typeof id !== "string" || !NAV_ID.test(id) || ids[id] || !cardTitle) continue;
    ids[id] = true;
    let rowCount = 0;
    let keptGroups: AppProfileGroup[] = [];
    for (let group of Array.isArray(groups) ? groups : []) {
      if (typeof group !== "object" || group === null) continue;
      let { title: groupTitle, rows } = group as Record<string, unknown>;
      let keptRows: AppProfileRow[] = [];
      for (let row of Array.isArray(rows) ? rows : []) {
        if (rowCount >= MAX_PROFILE_ROWS) break;
        if (typeof row !== "object" || row === null) continue;
        let { label, value, copy } = row as Record<string, unknown>;
        let rowLabel = profileText(label, MAX_TEXT);
        if (!rowLabel) continue;
        keptRows.push({
          label: rowLabel,
          value: typeof value === "string" ? value.slice(0, MAX_PROFILE_VALUE) : undefined,
          copy: copy === true ? true : undefined,
        });
        rowCount++;
      }
      if (keptRows.length) keptGroups.push({ title: profileText(groupTitle, MAX_GROUP), rows: keptRows });
    }
    let linkFields = typeof link === "object" && link !== null ? link as Record<string, unknown> : {};
    let linkTitle = profileText(linkFields.title, MAX_TEXT);
    result.push({
      id,
      title: cardTitle,
      caption: profileText(caption, MAX_PROFILE_NOTE),
      empty: profileText(empty, MAX_PROFILE_NOTE),
      groups: keptGroups,
      link: linkTitle && isAppRoute(linkFields.route) ? { title: linkTitle, route: linkFields.route } : undefined,
    });
  }
  return { cards: result };
}

const NAV_ID = /^[a-z0-9][a-z0-9_./:-]{0,95}$/i;
const MAX_APP_TITLE = 120;

/** A well-formed screen title from an untrusted app: whitespace collapsed, trimmed, capped; anything else (or empty) is null. */
export function sanitizeAppTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = raw.replace(/\s+/g, " ").trim().slice(0, MAX_APP_TITLE);
  return title || null;
}
