import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useServerConfig } from '../../ServerConfigContext'

const Badge = ({ className }: { className: string }) => (
  <span className={`pointer-events-none inline-flex h-5 shrink-0 items-center whitespace-nowrap bg-kumo-warning px-2 text-xs font-semibold text-black ${className}`}>
    Test base
  </span>
)

/**
 * The badge of a deployment that is a test copy (ServerConfig.testBase), for a bar; nothing elsewhere. Hidden while a
 * dialog dims the bar (known by Kumo's backdrop): TestBaseMark then shows the badge above it.
 */
export function TestBaseBadge() {
  if (!useServerConfig()?.testBase) return null
  return <Badge className="rounded-full [body:has([data-base-ui-portal]>.bg-kumo-recessed)_&]:invisible" />
}

/**
 * Marks every page of a test copy: a warning edge around the window, the tab title's prefix, and the
 * badge at the top of pages without a bar of their own. The shell app and the pages over it
 * (`data-shell-app`) show the badge in their bars instead. While a dialog is open, the badge hangs from the top edge
 * on every page, above the title of a dialog as high as the window. Rendered into `<body>`: `.app-viewport` is a
 * stacking context of its own, so nothing inside it can lie above a dialog.
 */
export default function TestBaseMark() {
  const testBase = useServerConfig()?.testBase === true
  const prefix = 'Test · '

  useEffect(() => {
    if (!testBase) return
    // Pages set and restore document.title on their own; whoever writes it, the prefix goes in front.
    const mark = () => {
      if (!document.title.startsWith(prefix)) document.title = prefix + document.title
    }
    mark()
    const observer = new MutationObserver(mark)
    observer.observe(document.head, { subtree: true, childList: true, characterData: true })
    return () => {
      observer.disconnect()
      document.title = document.title.slice(prefix.length)
    }
  }, [testBase, prefix])

  if (!testBase) return null
  return createPortal(
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[2000] border-2 border-kumo-warning" />
      <div className="pointer-events-none fixed inset-x-0 top-1.5 z-[2000] flex justify-center [body:has([data-shell-app])_&]:hidden [body:has([data-base-ui-portal]>.bg-kumo-recessed)_&]:hidden">
        <Badge className="rounded-full" />
      </div>
      <div className="pointer-events-none fixed inset-x-0 top-0 z-[2000] hidden justify-center [body:has([data-base-ui-portal]>.bg-kumo-recessed)_&]:flex">
        <Badge className="rounded-b-md" />
      </div>
    </>,
    document.body,
  )
}
