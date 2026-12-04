// Sign-in links: how one account is reached by several sign-in identities.
//
// An account is a UserDurableObject named by its account id, the username or email it was created
// with; that id never changes, because workspaces, sharing, the user directory, ADMINS and every
// app's actorId key on it. Any other identity that should open the account (the Access email of a
// password account, the password username of an Access account, the id of an account merged into
// it) is a *link*: the Durable Object named by that identity stores only `linkedTo`, the account id.
// The account keeps the reverse list in `linkedSignIns` (and `mergedAccounts` for merged ones), so
// its owner and admins can see every way in.
//
// Every sign-in entry (PublicApi.authenticateFromCfAccess/login, gatekeeper sign-in, the device
// session callback) resolves its identity with signInTarget() before naming the account's DO.
// Session tokens always carry the account id, so PublicApi.authenticate() needs no resolution.
//
// The functions below run inside the Durable Object they are given storage of, so each is atomic;
// steps that span two objects (link object + account) are ordered by their callers so that a
// failure between them leaves a state the same call completes when retried.

import { createSignInError, SIGN_IN_ERROR_CODES, type AccountSignIns } from "@gadgets/workshop-shared/api";
import type { UserStorage } from "../storage-schema/user-storage.js";
import type { UserDurableObject } from "../user.js";

/** A password as stored: the username it is salted with and the server-side hash of its hash. */
export type StoredPassword = { username: string; hashHash: Uint8Array };

/** What a retired (merged) account hands to the account it was merged into. */
export type RetiredAccount = {
  password: StoredPassword | null;
  linkedSignIns: string[];
  mergedAccounts: string[];
};

/** The account `identity` signs in to: the account it links to, itself when it is an account, or
 * null when it is neither. Reading an identity that names nothing creates nothing. */
export function signInTarget(users: DurableObjectNamespace<UserDurableObject>, identity: string)
    : Promise<string | null> {
  return users.getByName(identity).signInTarget();
}

/** This object's answer to signInTarget(). */
export function targetOf(storage: UserStorage): string | null {
  return storage.linkedTo.get() ?? (storage.created.get() ? storage.profile.get().id : null);
}

/**
 * Point this identity object at `accountId`. Returns the account it pointed at before (null when
 * none). Refuses an account of its own (`identityHasAccount`) and, unless `replace`, an identity
 * already linked elsewhere (`identityTaken`). Linking to the current target changes nothing.
 */
export function linkTo(storage: UserStorage, accountId: string, replace: boolean): string | null {
  const current = storage.linkedTo.get();
  if (current === accountId) return current;
  if (current === null && storage.created.get()) {
    throw createSignInError(SIGN_IN_ERROR_CODES.identityHasAccount);
  }
  if (current !== null && !replace) throw createSignInError(SIGN_IN_ERROR_CODES.identityTaken);
  storage.linkedTo.put(accountId);
  return current;
}

/** Detach this identity object from its account. A retired account stays merged. */
export function unlink(storage: UserStorage): void {
  if (storage.created.get()) throw createSignInError(SIGN_IN_ERROR_CODES.mergedPermanent);
  storage.linkedTo.put(null);
}

/** Record on the account that `identity` links to it (and, when `merged`, that it was merged). */
export function addLinked(storage: UserStorage, identity: string, merged: boolean): void {
  storage.linkedSignIns.put(withEntry(storage.linkedSignIns.get(), identity));
  if (merged) storage.mergedAccounts.put(withEntry(storage.mergedAccounts.get(), identity));
}

/** Forget on the account that `identity` links to it; drops the password it salts, if any. */
export function removeLinked(storage: UserStorage, identity: string): void {
  storage.linkedSignIns.put(storage.linkedSignIns.get().filter(entry => entry !== identity));
  storage.mergedAccounts.put(storage.mergedAccounts.get().filter(entry => entry !== identity));
  if (storage.passwordUsername.get() === identity) clearPassword(storage);
}

/** The username this account's password is salted with, or null without a password. */
export function passwordUsernameOf(storage: UserStorage): string | null {
  if (storage.passwordHashHash.get() === null) return null;
  return storage.passwordUsername.get() ?? storage.profile.get().id;
}

/** Whether `passwordHash` (salted with `username`, see PublicApi.login()) is this account's. */
export async function passwordMatches(storage: UserStorage, username: string, passwordHash: Uint8Array)
    : Promise<boolean> {
  const stored = storage.passwordHashHash.get();
  if (stored === null || passwordUsernameOf(storage) !== username) return false;
  const presented = await hashHash(passwordHash);
  return presented.byteLength === stored.byteLength &&
      crypto.subtle.timingSafeEqual(presented, stored);
}

/**
 * Give this account a password sign-in salted with `username`. An account created with a username
 * keeps that username (`passwordUsernameFixed`); an existing password is kept unless `replace`
 * (`passwordExists`). Returns the previous password username, or null when there was none.
 */
export async function setPassword(
    storage: UserStorage, username: string, passwordHash: Uint8Array,
    options: { temporary: boolean; replace: boolean }): Promise<string | null> {
  const accountId = storage.profile.get().id;
  if (!accountId.includes("@") && username !== accountId) {
    throw createSignInError(SIGN_IN_ERROR_CODES.passwordUsernameFixed);
  }
  const previous = passwordUsernameOf(storage);
  if (previous !== null && !options.replace) throw createSignInError(SIGN_IN_ERROR_CODES.passwordExists);
  storage.passwordHashHash.put(await hashHash(passwordHash));
  storage.passwordUsername.put(username === accountId ? null : username);
  storage.passwordTemporary.put(options.temporary);
  return previous;
}

/** How this account is signed in to (AccountSignIns). */
export function signInsOf(storage: UserStorage): AccountSignIns {
  const username = passwordUsernameOf(storage);
  return {
    accountId: storage.profile.get().id,
    password: username === null ? null : { username, temporary: storage.passwordTemporary.get() },
    linked: storage.linkedSignIns.get(),
    merged: storage.mergedAccounts.get(),
  };
}

/**
 * Retire this account into `primaryId` (AdminApi.mergeAccounts): it now links there, its sessions
 * end, and its password and sign-ins are returned for the primary to take over. Repeating it for the
 * same primary returns the same hand-over, so a merge that failed midway can be completed.
 */
export function retire(storage: UserStorage, primaryId: string): RetiredAccount {
  const current = storage.linkedTo.get();
  if (!storage.created.get() || storage.profile.get().id === primaryId ||
      (current !== null && current !== primaryId)) {
    throw createSignInError(SIGN_IN_ERROR_CODES.identityTaken);
  }
  storage.linkedTo.put(primaryId);
  for (const session of Array.from(storage.sessions.list())) storage.sessions.delete(session.tokenId);
  const username = passwordUsernameOf(storage);
  const hash = storage.passwordHashHash.get();
  return {
    password: username !== null && hash !== null ? { username, hashHash: hash } : null,
    linkedSignIns: storage.linkedSignIns.get(),
    mergedAccounts: storage.mergedAccounts.get(),
  };
}

/** Take in an account merged into this one: link its id, and its password when this has none. */
export function absorb(storage: UserStorage, duplicateId: string, password: StoredPassword | null): void {
  addLinked(storage, duplicateId, true);
  if (password === null || storage.passwordHashHash.get() !== null) return;
  storage.passwordHashHash.put(password.hashHash);
  storage.passwordUsername.put(password.username === storage.profile.get().id ? null : password.username);
  storage.passwordTemporary.put(false);
}

function clearPassword(storage: UserStorage): void {
  storage.passwordHashHash.put(null);
  storage.passwordUsername.put(null);
  storage.passwordTemporary.put(false);
}

function withEntry(list: string[], entry: string): string[] {
  return list.includes(entry) ? list : [...list, entry].toSorted();
}

async function hashHash(passwordHash: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", passwordHash));
}
