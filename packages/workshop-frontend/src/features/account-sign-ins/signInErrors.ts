import { getSignInErrorCode, SIGN_IN_ERROR_CODES } from '@gadgets/workshop-shared/api'
import { rpcFailureDescription } from '../../rpcErrors'

/**
 * What to tell the user about a failed sign-in change. Expected refusals carry a code
 * (SIGN_IN_ERROR_CODES) and are worded here, so the UI shows them in its own language; anything
 * else shows the server's message, or `fallback` for a transport failure.
 */
export function signInErrorMessage(err: unknown, fallback: string): string {
  switch (getSignInErrorCode(err)) {
    case SIGN_IN_ERROR_CODES.wrongPassword:
      return 'Incorrect username or password.'
    case SIGN_IN_ERROR_CODES.identityHasAccount:
      return 'This sign-in is an account of its own. An administrator can merge the two accounts.'
    case SIGN_IN_ERROR_CODES.identityTaken:
      return 'This sign-in is linked to another account.'
    case SIGN_IN_ERROR_CODES.passwordExists:
      return 'This account already has a password sign-in.'
    case SIGN_IN_ERROR_CODES.passwordUsernameFixed:
      return 'An account created with a username signs in with that username.'
    case SIGN_IN_ERROR_CODES.mergedPermanent:
      return 'A merged account stays merged.'
    case SIGN_IN_ERROR_CODES.accountNotFound:
      return 'Account not found.'
    case SIGN_IN_ERROR_CODES.invalidIdentity:
      return 'A sign-in is a username (letters, digits, underscores, starting with a letter) or an email address.'
    default:
      return rpcFailureDescription(err) ?? fallback
  }
}
