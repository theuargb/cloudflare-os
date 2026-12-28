import { isAppRoute } from '@gadgets/workshop-shared/app-host'

// A gatekeeper app's route (`seg/seg?k=v`, see app-host.ts) lives in the Workshop URL as
// /gatekeepers/<appId>/<route path>?<route query>: the path in the splat, the query in the search.
// TanStack decodes the splat and parses the search (JSON-aware), so a route is rebuilt from the
// match rather than read verbatim; every route the host stores or compares is normalized the same way.

type SearchValue = string | number | boolean
type AppSearch = Record<string, SearchValue | SearchValue[]>

/** The TanStack navigation target that shows `appId` at `route`. */
export type AppRouteLocation = {
  to: '/gatekeepers/$appId/$',
  params: { appId: string, _splat: string },
  search: AppSearch,
}

function splitRoute(route: string): [path: string, query: string] {
  const at = route.indexOf('?')
  return at < 0 ? [route, ''] : [route.slice(0, at), route.slice(at + 1)]
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

// TanStack's search parser turns "5" into 5 and "true" into true, and its stringifier quotes a string
// that parses as JSON ("5" becomes %225%22). Handing it those values typed keeps the URL plain; the
// test mirrors the parser's, so the typed value converts back to exactly the same text.
function searchValue(value: string): SearchValue {
  if (value === 'true') return true
  if (value === 'false') return false
  const number = +value
  return value !== '' && Number.isFinite(number) && `${number}` === value ? number : value
}

/** The navigation target for `appId` at `route` (no route = the app's start screen). */
export function appRouteLocation(appId: string, route: string): AppRouteLocation {
  const [path, query] = splitRoute(route)
  const values = new Map<string, SearchValue[]>()
  for (const [key, value] of new URLSearchParams(query)) {
    const list = values.get(key)
    if (list) list.push(searchValue(value))
    else values.set(key, [searchValue(value)])
  }
  return {
    to: '/gatekeepers/$appId/$',
    params: { appId, _splat: path.split('/').filter(Boolean).map(safeDecode).join('/') },
    // fromEntries defines own properties, so a `__proto__` key stays a plain key.
    search: Object.fromEntries(Array.from(values, ([key, list]) => [key, list.length === 1 ? list[0]! : list])),
  }
}

/** The app route a matched URL shows: '' for the start screen or anything that is not a valid route. */
export function appRouteFromMatch(splat: string | undefined, search: Record<string, unknown>): string {
  const path = (splat ?? '').split('/').filter(Boolean).map(encodeURIComponent).join('/')
  const pairs: [string, string][] = []
  const add = (key: string, value: unknown) => {
    if (typeof value === 'string') pairs.push([key, value])
    else if (typeof value === 'number' || typeof value === 'boolean') pairs.push([key, String(value)])
  }
  for (const [key, value] of Object.entries(search)) {
    if (Array.isArray(value)) for (const item of value) add(key, item)
    else add(key, value)
  }
  const query = new URLSearchParams(pairs).toString()
  const route = query ? `${path}?${query}` : path
  return isAppRoute(route) ? route : ''
}

/** `route` as the Workshop URL renders it back, so app reports and URL-derived routes compare equal. */
export function normalizeAppRoute(route: string): string {
  const { params, search } = appRouteLocation('', route)
  return appRouteFromMatch(params._splat, search)
}

/** The app-local path (see gatekeeper-app.ts) of `route`: decoded segments under '/', query dropped. */
export function appPathOf(route: string): string {
  const [path] = splitRoute(route)
  return `/${path.split('/').filter(Boolean).map(safeDecode).join('/')}`
}

/** The route of a valid app-local path (see parseGatekeeperAppPath). */
export function appRouteOfPath(path: string): string {
  return path === '/' ? '' : path.slice(1).split('/').map(encodeURIComponent).join('/')
}
