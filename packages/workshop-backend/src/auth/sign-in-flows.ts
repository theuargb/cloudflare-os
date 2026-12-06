// The user-facing sign-in link flows that span several Durable Objects (see sign-in-links.ts for
// the model): a first Cloudflare Access sign-in linking its email to a password account, and an
// account adding a password sign-in. PublicApiImpl and AuthenticatedApiImpl (server.ts) call these.

import {
  createSignInError, normalizeUsername, SIGN_IN_ERROR_CODES, type AccessSignInState,
} from "@gadgets/workshop-shared/api";
import type { UserDurableObject } from "../user.js";
import type { UserDirectoryDurableObject } from "../user-directory.js";
import { signInTarget } from "./sign-in-links.js";

type Users = DurableObjectNamespace<UserDurableObject>;

/** PublicApi.getAccessSignInState() for the Access-verified `email`. */
export async function accessSignInState(
    users: Users, directory: DurableObjectNamespace<UserDirectoryDurableObject>, email: string,
    signupsEnabled: boolean): Promise<AccessSignInState> {
  const target = await signInTarget(users, email);
  const canLinkPasswordAccount = target === null && await directory.getByName("").hasPasswordAccounts();
  return { email, account: target === null ? "new" : "existing", canLinkPasswordAccount, signupsEnabled };
}

/**
 * Link the Access-verified `email` to the password account `username` proves with `passwordHash`
 * (PublicApi.linkAccessToPasswordAccount()). Returns the account id. The email object is pointed
 * at the account before the account records it, so a failure between the two leaves a link that
 * already signs in and that the same call completes.
 */
export async function linkAccessEmail(users: Users, email: string, username: string,
                                      passwordHash: Uint8Array): Promise<string> {
  let normalized: string;
  try {
    normalized = normalizeUsername(username);
  } catch {
    throw createSignInError(SIGN_IN_ERROR_CODES.wrongPassword);
  }
  const accountId = await signInTarget(users, normalized);
  if (accountId === null) throw createSignInError(SIGN_IN_ERROR_CODES.wrongPassword);
  const account = users.getByName(accountId);
  if (!await account.verifyPassword(normalized, passwordHash)) {
    throw createSignInError(SIGN_IN_ERROR_CODES.wrongPassword);
  }
  await users.getByName(email).linkSignIn(accountId, false);
  await account.addLinkedSignIn(email, false);
  return accountId;
}

/**
 * Give `accountId` a password sign-in under `username` (AuthenticatedApi.setPasswordSignIn()).
 * A username other than the account id is claimed first, so no other account can take it while
 * the password is set, and released again when setting it fails.
 */
export async function addPasswordSignIn(users: Users, accountId: string, username: string,
                                        passwordHash: Uint8Array): Promise<void> {
  const normalized = normalizeUsername(username);
  const account = users.getByName(accountId);
  if (await account.hasPasswordLogin()) throw createSignInError(SIGN_IN_ERROR_CODES.passwordExists);
  if (normalized === accountId) {
    await account.setPasswordSignIn(normalized, passwordHash, { temporary: false, replace: false });
    return;
  }
  const claim = users.getByName(normalized);
  const previous = await claim.linkSignIn(accountId, false);
  try {
    await account.setPasswordSignIn(normalized, passwordHash, { temporary: false, replace: false });
  } catch (error) {
    if (previous === null) await claim.unlinkSignIn();
    throw error;
  }
  await account.addLinkedSignIn(normalized, false);
}
