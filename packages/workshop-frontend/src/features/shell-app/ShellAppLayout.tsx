import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useMatch, useMatches, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ArrowsIn, ArrowsOut, X } from '@phosphor-icons/react'
import type { GatekeeperAppInfo } from '@gadgets/workshop-shared/api'
import { KeptGatekeeperApp, KeptGatekeeperAppProvider, useShellReturnRoute } from '../../KeptGatekeeperApp'
import Spotlight from '../../components/Spotlight/Spotlight'
import { OPEN_COMMAND_PALETTE_EVENT } from '../../components/AppShell/commandPaletteBus'
import ReconnectingChip from '../../components/ReconnectingChip'
import { useConnectionLost } from '../../RpcContext'
import { useSiteName } from '../../ServerConfigContext'
import { TestBaseBadge } from '../test-base/TestBaseMark'
import TourHost from '../tour/TourHost'
import { appRouteLocation } from '../app-route/appRoute'

/** How a route shows beside the shell app: the app itself, a chat side panel, or a full page over it. */
type RouteKind = 'home' | 'app' | 'panel' | 'page'

// Chat pages open in the side panel; their titles head it.
const PANEL_TITLES: readonly (readonly [prefix: string, title: string])[] = [
  ['/chat', 'New chat'],
  ['/workspaces', 'Chats'],
  ['/workspace/', 'Chat'],
  ['/unread', 'Unread'],
]

function panelTitle(pathname: string): string | null {
  return PANEL_TITLES.find(([prefix]) => pathname === prefix || (prefix.endsWith('/') && pathname.startsWith(prefix)))?.[1] ?? null
}

function routeKind(pathname: string): RouteKind {
  if (pathname === '/') return 'home'
  if (/^\/gatekeepers\/[^/]+(\/|$)/.test(pathname)) return 'app'
  return panelTitle(pathname) ? 'panel' : 'page'
}

/**
 * The Workshop layout when a shell app (AccountDescription.providesUi.shell) owns the chrome: the
 * app fills the window from the start, chats open in a side panel over it, every other Workshop page
 * as a full page over it. The Workshop keeps only its overlays (search, tours) and its pages.
 */
export default function ShellAppLayout({ app }: { app: GatekeeperAppInfo }) {
  return (
    <KeptGatekeeperAppProvider pinned={app.id}>
      <ShellFrame appId={app.id} />
    </KeptGatekeeperAppProvider>
  )
}

function ShellFrame({ appId }: { appId: string }) {
  const pathname = useMatches({ select: (matches) => matches[matches.length - 1]?.pathname ?? '/' })
  const kind = routeKind(pathname)
  const navigate = useNavigate()
  const returnRoute = useShellReturnRoute()
  const close = () => void navigate(appRouteLocation(appId, returnRoute))
  return (
    <div data-shell-app="" className="relative h-full min-h-0 w-full overflow-hidden bg-kumo-base">
      <KeptGatekeeperApp />
      {kind === 'home' && <HomeRedirect appId={appId} />}
      {kind === 'app' && <Outlet />}
      {kind === 'panel' && <ShellPanel title={panelTitle(pathname) ?? ''} onClose={close}><Outlet /></ShellPanel>}
      {kind === 'page' && <ShellPage onClose={close}><Outlet /></ShellPage>}
      <ShellSpotlight />
      <TourHost />
    </div>
  )
}

/** The Workshop Home is the shell app's: `/` opens it, or a new chat when a prompt is handed over. */
function HomeRedirect({ appId }: { appId: string }) {
  const prompt = useMatch({ from: '/', shouldThrow: false })?.search.prompt
  return prompt
    ? <Navigate to="/chat" search={{ prompt }} replace />
    : <Navigate {...appRouteLocation(appId, '')} replace />
}

function ShellPanel({ title, onClose, children }: { title: string, onClose: () => void, children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <aside
      aria-label={title}
      className={expanded
        ? 'absolute inset-0 z-30 flex flex-col bg-kumo-base'
        : 'absolute inset-y-0 right-0 z-30 flex w-[min(480px,100vw)] flex-col border-l border-kumo-line bg-kumo-base shadow-xl'}
    >
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-kumo-line px-2">
        <span className="min-w-0 flex-1 truncate px-1 text-sm font-medium text-kumo-default">{title}</span>
        <TestBaseBadge />
        <ConnectionChip />
        <BarButton label={expanded ? 'Collapse' : 'Expand'} onClick={() => setExpanded((value) => !value)}>
          {expanded ? <ArrowsIn size={16} /> : <ArrowsOut size={16} />}
        </BarButton>
        <BarButton label="Close" onClick={onClose}><X size={16} /></BarButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </aside>
  )
}

function ShellPage({ onClose, children }: { onClose: () => void, children: ReactNode }) {
  const siteName = useSiteName()
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-kumo-base">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-kumo-line px-2">
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-kumo-default transition-colors hover:bg-kumo-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumo-ring"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {siteName}
        </button>
        <span className="ml-auto flex shrink-0 items-center gap-2"><ConnectionChip /><TestBaseBadge /></span>
      </div>
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  )
}

function BarButton({ label, onClick, children }: { label: string, onClick: () => void, children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-md text-kumo-inactive transition-colors hover:bg-kumo-tint hover:text-kumo-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumo-ring"
    >
      {children}
    </button>
  )
}

function ConnectionChip() {
  return useConnectionLost() ? <ReconnectingChip /> : null
}

/** ⌘K / Ctrl+K and the app's forwarded ⌘K (openSearch) open the Workshop search. */
function ShellSpotlight() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')) {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    const onOpen = () => setOpen(true)
    document.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpen)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpen)
    }
  }, [])
  return <Spotlight open={open} onClose={() => setOpen(false)} />
}
