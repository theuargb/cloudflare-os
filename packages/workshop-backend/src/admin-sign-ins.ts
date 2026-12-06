// AdminApi's account sign-in methods (getUserSignIns, linkSignIn, unlinkSignIn,
// setTemporaryPassword, mergeAccounts); AdminApiImpl (admin-settings.ts) delegates here. The model
// is auth/sign-in-links.ts. Each change is recorded in the admin audit log as an AdminSettingRecord
// before it is made, and nothing is recorded for a call that changes nothing or is refused.
//
// A change spans several Durable Objects (the identity's, the account's, the previous account's),
// so each is ordered so that a failure midway leaves a state the same call completes when retried:
// the identity object is pointed first (that alone decides where a sign-in lands), the accounts'
// own lists follow.

import {
  createSignInError, normalizeSignIn, normalizeUsername, SIGN_IN_ERROR_CODES, type AccountSignIns,
  type AdminSettingChange, type AdminSettingMethod,
} from "@gadgets/workshop-shared/api";
import type { UserDurableObject } from "./user.js";
import type { UserDirectoryDurableObject } from "./user-directory.js";
import { signInTarget } from "./auth/sign-in-links.js";

/** What the sign-in methods reach: the account objects, the directory and the audit log. */
export type AdminSignInDeps = {
  users: DurableObjectNamespace<UserDurableObject>;
  directory: DurableObjectNamespace<UserDirectoryDurableObject>;
  /** Appends `method`'s changes to the admin audit log; throws, refusing the change, when it can't. */
  audit(method: AdminSettingMethod, changes: AdminSettingChange[]): Promise<void>;
};

/** AdminApi.getUserSignIns(). */
export async function getUserSignIns(deps: AdminSignInDeps, accountId: string): Promise<AccountSignIns> {
  return deps.users.getByName(await ownAccount(deps, accountId)).getSignIns();
}

/** AdminApi.linkSignIn(). */
export async function linkSignIn(deps: AdminSignInDeps, identity: string, accountId: string)
    : Promise<void> {
  const { identity: normalized } = normalizeSignIn(identity);
  if (normalized === accountId) return;
  await ownAccount(deps, accountId);
  const current = await signInTarget(deps.users, normalized);
  if (current === accountId) return;
  if (current === normalized) throw createSignInError(SIGN_IN_ERROR_CODES.identityHasAccount);
  await deps.audit("linkSignIn", [{
    setting: "signIns", key: normalized, ...(current !== null && { before: current }), after: accountId,
  }]);
  const previous = await deps.users.getByName(normalized).linkSignIn(accountId, true);
  if (previous !== null && previous !== accountId) {
    await deps.users.getByName(previous).removeLinkedSignIn(normalized);
  }
  await deps.users.getByName(accountId).addLinkedSignIn(normalized, false);
}

/** AdminApi.unlinkSignIn(). */
export async function unlinkSignIn(deps: AdminSignInDeps, identity: string): Promise<void> {
  const { identity: normalized } = normalizeSignIn(identity);
  const current = await signInTarget(deps.users, normalized);
  if (current === null) return;
  if (current === normalized) throw createSignInError(SIGN_IN_ERROR_CODES.identityHasAccount);
  if ((await deps.users.getByName(current).getSignIns()).merged.includes(normalized)) {
    throw createSignInError(SIGN_IN_ERROR_CODES.mergedPermanent);
  }
  await deps.audit("unlinkSignIn", [{ setting: "signIns", key: normalized, before: current }]);
  await deps.users.getByName(normalized).unlinkSignIn();
  await deps.users.getByName(current).removeLinkedSignIn(normalized);
}

/** AdminApi.setTemporaryPassword(). */
export async function setTemporaryPassword(
    deps: AdminSignInDeps, accountId: string, username: string, passwordHash: Uint8Array)
    : Promise<void> {
  const normalized = normalizeUsername(username);
  await ownAccount(deps, accountId);
  if (!accountId.includes("@") && normalized !== accountId) {
    throw createSignInError(SIGN_IN_ERROR_CODES.passwordUsernameFixed);
  }
  if (normalized !== accountId) {
    const target = await signInTarget(deps.users, normalized);
    if (target === normalized) throw createSignInError(SIGN_IN_ERROR_CODES.identityHasAccount);
    if (target !== null && target !== accountId) {
      throw createSignInError(SIGN_IN_ERROR_CODES.identityTaken);
    }
  }
  const owner = deps.users.getByName(accountId);
  const oldUsername = (await owner.getSignIns()).password?.username;
  await deps.audit("setTemporaryPassword", [{
    setting: "password", key: accountId, ...(oldUsername !== undefined && { before: oldUsername }),
    after: normalized,
  }]);
  if (normalized !== accountId) await deps.users.getByName(normalized).linkSignIn(accountId, false);
  const previous = await owner.setPasswordSignIn(
      normalized, passwordHash, { temporary: true, replace: true });
  if (previous !== null && previous !== normalized && previous !== accountId) {
    await deps.users.getByName(previous).unlinkSignIn();
    await owner.removeLinkedSignIn(previous);
  }
  if (normalized !== accountId) await owner.addLinkedSignIn(normalized, false);
}

/** AdminApi.mergeAccounts(). */
export async function mergeAccounts(deps: AdminSignInDeps, duplicateId: string, primaryId: string)
    : Promise<void> {
  if (duplicateId === primaryId) throw createSignInError(SIGN_IN_ERROR_CODES.accountNotFound);
  await ownAccount(deps, primaryId);
  const target = await signInTarget(deps.users, duplicateId);
  if (target !== duplicateId && target !== primaryId) {
    throw createSignInError(SIGN_IN_ERROR_CODES.accountNotFound);
  }
  // Resuming a merge that failed midway records nothing new: its record is already written.
  if (target === duplicateId) {
    await deps.audit("mergeAccounts", [{ setting: "signIns", key: duplicateId, after: primaryId }]);
  }
  const retired = await deps.users.getByName(duplicateId).retireInto(primaryId);
  const primary = deps.users.getByName(primaryId);
  for (const identity of retired.linkedSignIns) {
    await deps.users.getByName(identity).linkSignIn(primaryId, true);
    await primary.addLinkedSignIn(identity, retired.mergedAccounts.includes(identity));
  }
  await primary.absorbMergedAccount(duplicateId, retired.password);
  await deps.directory.getByName("").removeUser(duplicateId);
}

// `accountId`, refused unless it names an account of its own (not a link, not a retired account).
async function ownAccount(deps: AdminSignInDeps, accountId: string): Promise<string> {
  if (accountId === "" || await signInTarget(deps.users, accountId) !== accountId) {
    throw createSignInError(SIGN_IN_ERROR_CODES.accountNotFound);
  }
  return accountId;
}
