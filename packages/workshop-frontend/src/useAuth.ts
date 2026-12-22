import { useState, useEffect, useRef } from 'react'
import { RpcStub } from 'capnweb'
import { PublicApi, AuthenticatedApi, normalizeUsername, type AccessSignInState } from '@gadgets/workshop-shared/api'
import { hashPassword } from './passwordHash'
import { setReportedUserId } from './errorReporting'
import { nativeApp } from './features/native-app/nativeApp'
import { NativeConnectSession } from './features/native-app/connectSession'
import { browserPushSupport, disableBrowserPush } from './features/notifications/browserPush'
import { forgetModelSelection } from './modelSelection'
import { forgetNextUiDrafts } from './features/ui-variant/forgetNextUiDrafts'
import { forgetWorkspaceUrlIds, resumeWorkspaceUrlIds } from './workspaceUrlIds'
import { disconnectNativeNotificationEnrollment } from './features/notifications/nativeNotificationEnrollment'
import { classifyRpcError } from './rpcErrors'
import { clearBootSnapshot } from './features/boot-snapshot/bootSnapshot'

const CF_ACCESS_MODE = import.meta.env.VITE_CF_ACCESS_MODE === 'true'

// Set once this browser's Access identity has opened an account, so later loads skip asking
// whether the email is new (getAccessSignInState) and pipeline authenticateFromCfAccess() as before.
// Cleared on sign-out: the next Access sign-in may be another email.
const ACCESS_SIGNED_IN_KEY = 'cfAccessSignedIn'

interface AuthState {
  token: string | null
  authenticatedApi: RpcStub<AuthenticatedApi> | null
  isLoading: boolean
  error: string | null
}

export { CF_ACCESS_MODE }

export function useAuth(publicApi: RpcStub<PublicApi>) {
  const [nativeConnectSession] = useState(() => new NativeConnectSession())
  const [authState, setAuthState] = useState<AuthState>({
    token: null,
    authenticatedApi: null,
    isLoading: true,
    error: null
  })
  // The first Access sign-in of an email with no account, while the user chooses between linking
  // a password account and creating one (AccessFirstSignInPage). Null otherwise.
  const [accessFirstSignIn, setAccessFirstSignIn] = useState<AccessSignInState | null>(null)

  // Track current authenticated API stub for cleanup on unmount.
  // State closures go stale in cleanup functions, so we use a ref.
  const authenticatedApiRef = useRef<RpcStub<AuthenticatedApi> | null>(null)
  authenticatedApiRef.current = authState.authenticatedApi

  /**
   * Names the signed-in user on error reports, for as long as this stub is the current one.
   *
   * Keyed on the stub rather than called from each authenticate path, so it covers however the
   * session was established — stored token, inline login, or CF Access. This is why the claim lives
   * in the hook and not in `AuthProvider`: the public blueprint page renders outside that provider
   * and logs in inline, so reports from the rest of its session would otherwise name nobody.
   *
   * `whoami` is pipelined rather than awaited, so its answer can outlive the session that asked.
   * The cleanup drops it when the stub is replaced or cleared, which is what stops a logout or a
   * newer login from being overwritten by the previous user. Disposal would not be enough on its
   * own: capnweb does not guarantee that disposing a stub rejects calls already in flight.
   *
   * Nothing is cleared on cleanup. It also runs on unmount, and two instances of this hook can be
   * mounted at once — the blueprint page runs its own inside the root's — so an inner one going
   * away must not blank an identity the outer still holds.
   *
   * The same `whoami` is what notices a refused session. The authenticate call is pipelined, so a
   * stored token the server no longer knows (expired, revoked, or wiped with the deployment's
   * storage) still yields a stub, and every call on it fails. An auth failure here signs out, so the
   * login screen replaces a shell that cannot load anything. Transport failures and object resets
   * are left to the reconnect path, and `cancelled` keeps a late refusal of a replaced stub from
   * signing out the session that replaced it.
   */
  useEffect(() => {
    const authenticatedApi = authState.authenticatedApi
    if (!authenticatedApi) return
    let cancelled = false
    const identity = authenticatedApi.whoami()
    const untrack = nativeConnectSession.track(authenticatedApi, identity)
    identity.then((info) => {
      if (cancelled) return
      // However it was established, a confirmed session learns workspace url ids again after a
      // sign-out, here or in another tab, stopped it.
      resumeWorkspaceUrlIds()
      if (CF_ACCESS_MODE) localStorage.setItem(ACCESS_SIGNED_IN_KEY, '1')
      // Only a real user account names a person: for a gadget author `id` is its owner's id.
      if (info.type === 'user') setReportedUserId(info.id)
    }).catch((err) => {
      if (!cancelled && classifyRpcError(err) === 'auth') logout()
    })
    return () => { cancelled = true; untrack() }
  }, [authState.authenticatedApi, nativeConnectSession])

  useEffect(() => {
    let cancelled = false
    if (CF_ACCESS_MODE) {
      if (localStorage.getItem(ACCESS_SIGNED_IN_KEY) === '1') {
        authenticateWithCfAccess()
      } else {
        // Ask before authenticating: authenticateFromCfAccess() would create an account for a new
        // email, which may belong to someone who already has a password account.
        publicApi.getAccessSignInState().then((state) => {
          if (cancelled) return
          if (state.account === 'new' && state.canLinkPasswordAccount) {
            setAccessFirstSignIn(state)
            setAuthState(prev => ({ ...prev, isLoading: false }))
          } else {
            authenticateWithCfAccess()
          }
        }).catch((err) => {
          if (cancelled) return
          setAuthState(prev => ({
            ...prev, isLoading: false, error: err instanceof Error ? err.message : String(err),
          }))
        })
      }
    } else {
      const storedToken = localStorage.getItem('authToken')
      if (storedToken) {
        authenticateWithToken(storedToken)
      } else {
        setAuthState(prev => ({ ...prev, isLoading: false }))
      }
    }
    return () => {
      cancelled = true
      // The authenticateWithXxx functions also dispose the old stub via their setAuthState
      // updater, so this may double-dispose on reconnect. That's fine — dispose is idempotent.
      authenticatedApiRef.current?.[Symbol.dispose]()
    }
  }, [publicApi])

  const authenticateWithCfAccess = () => {
    setAuthState(prev => {
      if (prev.authenticatedApi) {
        prev.authenticatedApi[Symbol.dispose]()
      }
      return { ...prev, authenticatedApi: null, isLoading: true, error: null }
    })

    // Use promise pipelining - no need to await. The CF Access JWT is already attached
    // to the request by the browser (injected by the Access service worker/cookie), so
    // the server validates it and returns an authenticated stub immediately.
    const authenticatedApi = publicApi.authenticateFromCfAccess()
    setAuthState({
      token: null,
      authenticatedApi,
      isLoading: false,
      error: null
    })
  }

  /** Creates an account for the Access email (the AccessFirstSignInPage's second choice). */
  const createAccessAccount = () => {
    setAccessFirstSignIn(null)
    authenticateWithCfAccess()
  }

  /**
   * Links the Access email to the password account `username` and opens it. The link is awaited
   * through `whoami`, so a refusal (wrong password, an email that is an account of its own)
   * reaches the caller before the session changes.
   */
  const linkAccessAccount = async (username: string, password: string) => {
    const passwordHash = await hashPassword(username, password)
    const authenticatedApi = publicApi.linkAccessToPasswordAccount(normalizeUsername(username), passwordHash)
    try {
      await authenticatedApi.whoami()
    } catch (err) {
      authenticatedApi[Symbol.dispose]()
      throw err
    }
    setAccessFirstSignIn(null)
    setAuthState({ token: null, authenticatedApi, isLoading: false, error: null })
  }

  const authenticateWithToken = (token: string) => {
    setAuthState(prev => {
      // Dispose the previous authenticated API stub if it exists
      if (prev.authenticatedApi) {
        prev.authenticatedApi[Symbol.dispose]()
      }
      return {
        ...prev,
        authenticatedApi: null, // Clear the disposed stub
        isLoading: true,
        error: null
      }
    })

    // Use promise pipelining - we can use the returned promise as a stub immediately
    // without awaiting. Authentication errors will be handled when the stub is actually used.
    const authenticatedApi = publicApi.authenticate(token)
    setAuthState({
      token,
      authenticatedApi,
      isLoading: false,
      error: null
    })
  }

  const login = (token: string) => {
    authenticateWithToken(token)
  }

  const logout = () => {
    try {
      disconnectNativeNotificationEnrollment()
      nativeApp()?.sessionEnded?.()
    } catch (error) {
      console.error('Failed to disconnect native notifications:', error)
    }
    setReportedUserId(undefined)
    // On a shared computer, signing out is how the user stops this browser showing their chats.
    const releasePush = browserPushSupport() === 'supported'
      ? disableBrowserPush().catch(error =>
          console.error('Failed to stop browser notifications:', error))
      : Promise.resolve()

    setAuthState(prev => {
      prev.authenticatedApi?.[Symbol.dispose]()
      return {
        token: null,
        authenticatedApi: null,
        isLoading: false,
        error: null
      }
    })
    localStorage.removeItem('authToken')
    localStorage.removeItem(ACCESS_SIGNED_IN_KEY)
    clearBootSnapshot()
    forgetModelSelection()
    // The new design's drafts go with the sign-in the two UIs share, as do the workspace url ids
    // both keep, which were told to this account.
    forgetNextUiDrafts()
    forgetWorkspaceUrlIds()

    if (CF_ACCESS_MODE) {
      void releasePush.then(() => window.location.assign('/cdn-cgi/access/logout'))
      return
    }
  }

  return {
    ...authState,
    accessFirstSignIn,
    createAccessAccount,
    linkAccessAccount,
    login,
    logout,
    isAuthenticated: !!authState.authenticatedApi
  }
}
