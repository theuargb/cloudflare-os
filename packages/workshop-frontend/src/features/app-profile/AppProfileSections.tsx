import { useKumoToastManager } from '@cloudflare/kumo'
import { useNavigate } from '@tanstack/react-router'
import { Copy } from '@phosphor-icons/react'
import type { AppProfileCard, AppProfileRow } from '@gadgets/workshop-shared/app-host'
import { useGatekeeperApps } from '../../useGatekeeperApps'
import { useAppProfiles } from './useAppProfiles'
import { appRouteLocation } from '../app-route/appRoute'

const ICON_BTN =
  'press grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-kumo-inactive transition-colors hover:bg-kumo-tint hover:text-kumo-default'

/**
 * What the management apps know about the user (GatekeeperUser.getAppProfile), one section per app
 * under the app's title: read-only cards of grouped rows, a copy button where the app asks for one,
 * and a link into the app. Nothing while loading or when no app answers with cards.
 */
export function AppProfileSections() {
  const profiles = useAppProfiles()
  const apps = useGatekeeperApps()
  if (!profiles) return null
  return profiles.map(({ appId, cards }) => {
    const app = apps.find((candidate) => candidate.id === appId)
    if (!app) return null
    return (
      <section key={appId} className="flex flex-col gap-3">
        <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.08em] text-kumo-inactive">{app.title}</h2>
        {cards.map((card) => <ProfileCard key={card.id} appId={appId} card={card} />)}
      </section>
    )
  })
}

function ProfileCard({ appId, card }: { appId: string, card: AppProfileCard }) {
  const navigate = useNavigate()
  const { link } = card
  return (
    <div className="overflow-hidden rounded-xl border border-kumo-line bg-kumo-base">
      <div className="flex items-start gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium tracking-[-0.25px] text-kumo-default">{card.title}</p>
          {card.caption && <p className="mt-0.5 text-[12px] leading-4 text-kumo-subtle">{card.caption}</p>}
        </div>
        {link && (
          <button
            type="button"
            onClick={() => void navigate(appRouteLocation(appId, link.route))}
            className="shrink-0 cursor-pointer text-[13px] font-medium text-kumo-brand hover:underline"
          >
            {link.title}
          </button>
        )}
      </div>
      {card.groups.length === 0
        ? card.empty && <p className="px-5 pb-4 text-[13px] text-kumo-subtle">{card.empty}</p>
        : card.groups.map((group, index) => (
          <div key={index} className="border-t border-kumo-line">
            {group.title && (
              <p className="px-5 pt-3 text-[11px] font-medium uppercase tracking-[0.08em] text-kumo-inactive">{group.title}</p>
            )}
            <ul className="divide-y divide-kumo-line">
              {group.rows.map((row, rowIndex) => <ProfileRow key={rowIndex} row={row} />)}
            </ul>
          </div>
        ))}
    </div>
  )
}

function ProfileRow({ row }: { row: AppProfileRow }) {
  const toasts = useKumoToastManager()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(row.value ?? row.label)
      toasts.add({ title: 'Copied', variant: 'success' })
    } catch {
      toasts.add({ title: 'Failed to copy', variant: 'error' })
    }
  }
  return (
    <li className="flex items-center justify-between gap-4 px-5 py-2.5">
      <span className="min-w-0 text-[13px] text-kumo-default">{row.label}</span>
      <span className="flex min-w-0 items-center gap-1">
        {row.value !== undefined && (
          <span className={`min-w-0 break-words text-right text-[13px] text-kumo-subtle ${row.copy ? 'font-mono text-[12px]' : ''}`}>
            {row.value}
          </span>
        )}
        {row.copy && (
          <button type="button" onClick={() => void copy()} aria-label="Copy" className={ICON_BTN}>
            <Copy size={14} />
          </button>
        )}
      </span>
    </li>
  )
}
