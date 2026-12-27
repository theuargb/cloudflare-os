import { useEffect } from 'react'
import { useServerConfig } from '../../ServerConfigContext'

/** The badge of a deployment that is a test copy (ServerConfig.testBase), for a bar; nothing elsewhere. */
export function TestBaseBadge() {
  if (!useServerConfig()?.testBase) return null
  return (
    <span className="pointer-events-none inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-kumo-warning px-2 text-xs font-semibold text-black">
      Test base
    </span>
  )
}

/**
 * Marks every page of a test copy: a warning edge around the window, the tab title's prefix, and the
 * badge at the top of pages without a bar of their own. The shell app and the pages over it
 * (`data-shell-app`) show the badge in their bars instead.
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
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[2000] border-2 border-kumo-warning" />
      <div className="pointer-events-none fixed inset-x-0 top-1.5 z-[2000] flex justify-center [body:has([data-shell-app])_&]:hidden">
        <TestBaseBadge />
      </div>
    </>
  )
}
