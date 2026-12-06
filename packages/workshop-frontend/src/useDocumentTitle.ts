import { useEffect } from 'react'
import { inNativeApp } from './features/native-app/nativeApp'
import { useSiteName } from './ServerConfigContext'

/**
 * Sets document.title to "<title> - <siteName>" (just "<title>" inside a native app, whose own chrome
 * names the instance) for the lifetime of the calling component,
 * restoring the previous title on unmount. The site name comes from the admin-configurable
 * deployment config. Pass null/undefined to leave the title unchanged (useful while a page's
 * dynamic title is still loading).
 */
export function useDocumentTitle(title: string | null | undefined) {
  const siteName = useSiteName()

  useEffect(() => {
    if (title == null) return

    const previousTitle = document.title
    document.title = !title ? siteName : inNativeApp() ? title : `${title} - ${siteName}`

    return () => {
      document.title = previousTitle
    }
  }, [title, siteName])
}
