// Fan-out of the app-host surface (navigation, record search, work queues, profile cards) across a user's
// management-app accounts. Every gatekeeper answer is untrusted and bounded: each call runs under
// a deadline, a failing or slow app is isolated from the others, and entries are sanitized.

import type { GatekeeperAppNavigation, GatekeeperAppProfile, GatekeeperWork } from "@gadgets/workshop-shared/api";
import type { AccountDescription, ActorContext, GatekeeperUser } from "@gadgets/workshop-shared/gatekeeper";
import { sanitizeAppNavigation, sanitizeAppProfile, sanitizeAppSearchHits, sanitizeAppWork } from "@gadgets/workshop-shared/app-host";
import { createWorkshopLogger } from "./observability";

const logger = createWorkshopLogger("workshop.app-host");

/** Per-app deadline for navigation; slow apps must not hold the launcher. */
const APP_NAVIGATION_TIMEOUT_MS = 1500;

/** Per-app deadline for record search; slow apps must not hold Spotlight. */
const APP_SEARCH_TIMEOUT_MS = 800;

/** Per-app deadline for work queues (one count query per module and organization in the app). */
const APP_WORK_TIMEOUT_MS = 3000;

/** Per-app deadline for profile cards; the profile page renders without a slow app. */
const APP_PROFILE_TIMEOUT_MS = 3000;

/**
 * The app-host methods of a GatekeeperUser, which are optional on the interface. They are called
 * only on accounts whose description declares `providesUi`, which is why they can be viewed as required.
 */
export type AppHostStub = Required<Pick<GatekeeperUser, "getAppNavigation" | "searchApp" | "getWork" | "getAppProfile">>;

/** One provided account as the fan-out sees it. `appId` is the vendor id, which names the app. */
export type AppHostAccount = { appId: string, description: AccountDescription, stub: AppHostStub };

function withDeadline<T>(call: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    call,
    scheduler.wait(ms).then((): never => { throw new Error("timeout"); }),
  ]);
}

/**
 * Navigation (launcher actions) of every management app (AuthenticatedApi.listAppNavigation):
 * all providesUi accounts are asked in parallel, each bounded by APP_NAVIGATION_TIMEOUT_MS. A
 * missing method, an error or a timeout yields no actions for that app. Actions are untrusted:
 * invalid ones are dropped and the rest are capped.
 */
export async function listAppNavigation(accounts: AppHostAccount[], context: ActorContext)
    : Promise<GatekeeperAppNavigation[]> {
  return Promise.all(accounts.filter(account => account.description.providesUi).map(async account => {
    try {
      let raw = await withDeadline(account.stub.getAppNavigation(context), APP_NAVIGATION_TIMEOUT_MS);
      return { appId: account.appId, ...sanitizeAppNavigation(raw) };
    } catch (err) {
      logger.warn("app navigation unavailable", {
        event: "gatekeeper.app.navigation.failed", vendorId: account.appId, error: err,
      });
      return { appId: account.appId, actions: [] };
    }
  }));
}

/**
 * Record search of one management app (AuthenticatedApi.searchApp). The account is selected by
 * vendor id, constrained to UI providers, and cannot stall Spotlight beyond APP_SEARCH_TIMEOUT_MS.
 */
export async function searchApp(accounts: AppHostAccount[], context: ActorContext,
                                appId: string, query: string) {
  query = query.trim();
  if (query.length < 2 || query.length > 100) return [];
  let account = accounts.find(candidate => candidate.appId === appId && candidate.description.providesUi);
  if (!account) return [];
  try {
    let raw = await withDeadline(account.stub.searchApp(context, { query, limit: 5 }), APP_SEARCH_TIMEOUT_MS);
    return sanitizeAppSearchHits(raw);
  } catch (err) {
    logger.warn("app search unavailable", {
      event: "gatekeeper.app.search.failed", vendorId: account.appId, error: err,
    });
    return [];
  }
}

/**
 * Work queues of every management app (AuthenticatedApi.getWork): providesUi accounts are asked in
 * parallel, each bounded by APP_WORK_TIMEOUT_MS. A missing method, an error or a timeout yields
 * nothing for that app; apps without a queue are omitted.
 */
export async function getWork(accounts: AppHostAccount[], context: ActorContext): Promise<GatekeeperWork[]> {
  let results = await Promise.all(accounts.filter(account => account.description.providesUi).map(async account => {
    try {
      let raw = await withDeadline(account.stub.getWork(context), APP_WORK_TIMEOUT_MS);
      return { appId: account.appId, ...sanitizeAppWork(raw) };
    } catch (err) {
      logger.warn("app work queues unavailable", {
        event: "gatekeeper.app.work.failed", vendorId: account.appId, error: err,
      });
      return { appId: account.appId, items: [] };
    }
  }));
  return results.filter(work => work.items.length > 0);
}

/**
 * Profile cards of every management app (AuthenticatedApi.getAppProfiles): providesUi accounts are
 * asked in parallel, each bounded by APP_PROFILE_TIMEOUT_MS. A missing method, an error or a timeout
 * yields nothing for that app; apps without cards are omitted.
 */
export async function getAppProfiles(accounts: AppHostAccount[], context: ActorContext): Promise<GatekeeperAppProfile[]> {
  let results = await Promise.all(accounts.filter(account => account.description.providesUi).map(async account => {
    try {
      let raw = await withDeadline(account.stub.getAppProfile(context), APP_PROFILE_TIMEOUT_MS);
      return { appId: account.appId, ...sanitizeAppProfile(raw) };
    } catch (err) {
      logger.warn("app profile unavailable", {
        event: "gatekeeper.app.profile.failed", vendorId: account.appId, error: err,
      });
      return { appId: account.appId, cards: [] };
    }
  }));
  return results.filter(profile => profile.cards.length > 0);
}
