import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'
import type { AppRouteMode } from '@gadgets/workshop-shared/app-host'
import GatekeeperAppPage from './GatekeeperAppPage'
import { trackAppHistory } from './features/app-history/appHistory'

/** The app the `/gatekeepers/$appId` route shows: its id and the app route from the URL (`at`). */
type ShownApp = { appId: string, route: string }

type KeptAppState = {
  /** The kept app: the last one shown, or the pinned one. It stays mounted after its route is left. */
  app: ShownApp | null,
  /** With a pinned app: another app opened over it (its route is on screen), else null. */
  other: ShownApp | null,
  /** Whether an app route is on screen. */
  active: boolean,
  /** The pinned app's last route ('' = its start screen), also while it is off screen. */
  lastRoute: string,
  /** The pinned app's id, if any. */
  pinned: string | undefined,
  show: (app: ShownApp) => void,
  hide: () => void,
  recordRoute: (route: string) => void,
}

const KeptAppContext = createContext<KeptAppState | null>(null)

function useKeptApp(): KeptAppState {
  const context = useContext(KeptAppContext)
  if (!context) throw new Error('KeptGatekeeperApp must be used within a KeptGatekeeperAppProvider')
  return context
}

// The app the user last opened; the shell boots it hidden at start so opening it is instant.
const LAST_APP_KEY = 'gadgets:last-app'

/**
 * Holds a gatekeeper app across Workshop routes, so returning to it from chat or any other page
 * shows it at once, at the screen it was left on, without reloading the frame.
 *
 * Without `pinned` the kept app is the last one opened; at start the app last opened on the previous
 * visit boots hidden, unless a route already shows an app. With `pinned` (the shell app) that app is
 * mounted from the start and never replaced; another app opened by its route shows over it.
 */
export function KeptGatekeeperAppProvider({ pinned, children }: { pinned?: string, children: ReactNode }) {
  const router = useRouter()
  const [app, setApp] = useState<ShownApp | null>(() => (pinned ? { appId: pinned, route: '' } : null))
  const [other, setOther] = useState<ShownApp | null>(null)
  const [active, setActive] = useState(false)
  const [lastRoute, setLastRoute] = useState('')
  // Which app screen each history entry shows, so an app's «back» can tell the previous screen.
  useEffect(() => trackAppHistory(router), [router])
  const show = useCallback((next: ShownApp) => {
    const keep = (current: ShownApp | null) =>
      current?.appId === next.appId && current.route === next.route ? current : next
    if (pinned && next.appId !== pinned) {
      setOther(keep)
    } else {
      setApp(keep)
      setOther(null)
      if (pinned) setLastRoute(next.route)
      else try { localStorage.setItem(LAST_APP_KEY, next.appId) } catch { /* storage unavailable */ }
    }
    setActive(true)
  }, [pinned])
  const hide = useCallback(() => {
    setActive(false)
    setOther(null)
  }, [])
  // Runs after the routes' effects (children first), so an app route's `show` wins over this.
  useEffect(() => {
    if (pinned) return
    let last: string | null = null
    try { last = localStorage.getItem(LAST_APP_KEY) } catch { /* storage unavailable */ }
    if (last) setApp((current) => current ?? { appId: last, route: '' })
  }, [pinned])
  const value = useMemo<KeptAppState>(
    () => ({ app, other, active, lastRoute, pinned, show, hide, recordRoute: setLastRoute }),
    [app, other, active, lastRoute, pinned, show, hide],
  )
  return <KeptAppContext.Provider value={value}>{children}</KeptAppContext.Provider>
}

/** Called by the app route: puts the app on screen at `route`, and takes it off screen on leave. */
export function useShowGatekeeperApp(appId: string, route: string): void {
  const { show, hide } = useKeptApp()
  useEffect(() => {
    show({ appId, route })
  }, [show, appId, route])
  useEffect(() => hide, [hide])
}

/** The pinned app's last route: where closing a Workshop page over it returns. */
export function useShellReturnRoute(): string {
  return useKeptApp().lastRoute
}

/**
 * Mirrors an app's navigation into the URL while `onScreen`: a new screen pushes a history entry,
 * a params-only change replaces it. Off screen the navigation stays inside the app.
 */
function useMirrorRoute(appId: string | undefined, onScreen: boolean, record?: (route: string) => void) {
  const navigate = useNavigate()
  const onScreenRef = useRef(onScreen)
  onScreenRef.current = onScreen
  return useCallback((next: string, mode: AppRouteMode) => {
    record?.(next)
    if (!onScreenRef.current || !appId) return
    void navigate({
      to: '/gatekeepers/$appId',
      params: { appId },
      search: { at: next || undefined },
      replace: mode !== 'push',
    })
  }, [navigate, appId, record])
}

/**
 * The kept app, rendered by the layout over its content area. Without a pinned app, switching to
 * another app replaces it (the page is keyed by app id); leaving the layout (sign-out, the
 * fullscreen editor) unmounts it. The pinned app is always rendered; another app layers over it.
 */
export function KeptGatekeeperApp() {
  const { app, other, active, pinned, recordRoute } = useKeptApp()
  const onRouteChange = useMirrorRoute(app?.appId, active && !other, pinned ? recordRoute : undefined)
  const onOtherRouteChange = useMirrorRoute(other?.appId, active)
  if (!app) return null
  if (!pinned) {
    return (
      <div className={active ? 'absolute inset-0' : 'hidden'}>
        <GatekeeperAppPage key={app.appId} appId={app.appId} route={app.route} visible={active} onRouteChange={onRouteChange} />
      </div>
    )
  }
  return (
    <>
      <div className="absolute inset-0">
        <GatekeeperAppPage appId={app.appId} route={app.route} visible onRouteChange={onRouteChange} />
      </div>
      {other && (
        <div className="absolute inset-0 z-20 bg-kumo-base">
          <GatekeeperAppPage key={other.appId} appId={other.appId} route={other.route} visible={active} onRouteChange={onOtherRouteChange} />
        </div>
      )}
    </>
  )
}
