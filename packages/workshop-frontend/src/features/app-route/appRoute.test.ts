import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { isAppRoute } from '@gadgets/workshop-shared/app-host'
import { appPathOf, appRouteFromMatch, appRouteLocation, appRouteOfPath, normalizeAppRoute } from './appRoute'

// The route the Workshop URL gives back after navigating to `route`: TanStack's own search
// serialization, as the router runs it.
function throughUrl(route: string): string {
  const { params, search } = appRouteLocation('context', route)
  return appRouteFromMatch(params._splat, defaultParseSearch(defaultStringifySearch(search)))
}

describe('app routes in the Workshop URL', () => {
  it.each([
    'trade/invoices?id=5&tab=lines',
    'a%20b/c',
    '',
    'list?k=a&k=b',
    'x?q=%225%22',
    'x?flag=true&n=05&e=1e3&neg=-0&empty=',
  ])('round-trips %j', (route) => {
    expect(normalizeAppRoute(route)).toBe(route)
    expect(throughUrl(route)).toBe(route)
  })

  it('keeps plain values plain in the query', () => {
    expect(defaultStringifySearch(appRouteLocation('context', 'x?id=5&on=true').search)).toBe('?id=5&on=true')
  })

  it('reads hand-typed values TanStack parsed as JSON', () => {
    expect(appRouteFromMatch('trade/invoices', { id: 5, open: false, tags: ['a', 1] })).toBe('trade/invoices?id=5&open=false&tags=a&tags=1')
  })

  it.each(['a//b', '../x', 'a%2Fb', 'x#y', 'a/b/', 'a/%E0', '/a', 'javascript:x'])('rejects %j', (route) => {
    expect(isAppRoute(route)).toBe(false)
  })

  it('maps routes to app-local paths and back', () => {
    expect(appPathOf('collections/c1/a%20b%23%3F%25.md?x=1')).toBe('/collections/c1/a b#?%.md')
    expect(appRouteOfPath('/collections/c1/a b#?%.md')).toBe('collections/c1/a%20b%23%3F%25.md')
    expect(appPathOf('')).toBe('/')
    expect(appRouteOfPath('/')).toBe('')
  })
})
