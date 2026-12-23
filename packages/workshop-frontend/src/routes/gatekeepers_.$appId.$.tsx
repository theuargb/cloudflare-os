import { useMemo } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useShowGatekeeperApp } from '../KeptGatekeeperApp'
import { appRouteFromMatch } from '../features/app-route/appRoute'
import { useAppTitle } from '../features/app-title/titleStore'
import { useDocumentTitle } from '../useDocumentTitle'
import { useGatekeeperApps } from '../useGatekeeperApps'

/**
 * Generic host for any gatekeeper-served management app (VendorDescription.providesUi). The set of
 * apps comes from the backend (useGatekeeperApps); nothing about a specific
 * gatekeeper is hardcoded here. The app itself is rendered by the shell (KeptGatekeeperApp), which
 * keeps it mounted after the user leaves this route; this route only puts it on screen at its route.
 * GatekeeperAppPage renders "not available" if the id isn't bound.
 *
 * The file is `gatekeepers_.$appId.$` (trailing underscore) so the URL is /gatekeepers/$appId
 * without nesting inside the /gatekeepers connectors page's component.
 *
 * The splat and the search are the app's own route (see features/app-route/appRoute.ts): they
 * restore the screen on reload and deep-link launcher picks. Changing them keeps this match (and the
 * kept app) mounted, since TanStack doesn't remount on param changes.
 */
export const Route = createFileRoute('/gatekeepers_/$appId/$')({
  validateSearch: (search: Record<string, unknown>) => search,
  component: GatekeeperApp,
})

function GatekeeperApp() {
  const { appId, _splat } = Route.useParams()
  const search = Route.useSearch()
  const route = useMemo(() => appRouteFromMatch(_splat, search), [_splat, search])
  const app = useGatekeeperApps().find((a) => a.id === appId)
  const screenTitle = useAppTitle(appId, route)
  useDocumentTitle(screenTitle ?? app?.title ?? 'App')
  useShowGatekeeperApp(appId, route)
  return null
}
