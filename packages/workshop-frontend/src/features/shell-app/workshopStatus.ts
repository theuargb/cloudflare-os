import { useMemo } from 'react'
import type { WorkshopStatus } from '@gadgets/workshop-shared/app-host'
import { useAuthenticatedApi } from '../../AuthContext'
import { useConnectionLost } from '../../RpcContext'
import { useServerConfig, useServerConfigError } from '../../ServerConfigContext'
import { useTheme } from '../../ThemeContext'
import { useUnreadState } from '../notifications/UnreadStateBridge'
import { shellUiLocale, shellUiLocales } from './shellLocale'

/** What the shell app's chrome shows about this Workshop session (GatekeeperAppHost.subscribeWorkshop). */
export function useWorkshopStatus(): WorkshopStatus {
  const { currentUser, isAdmin } = useAuthenticatedApi()
  const config = useServerConfig()
  const configFailed = useServerConfigError()
  const siteName = config ? config.siteName.trim() : configFailed ? '' : null
  const siteLogoUrl = config?.siteLogo?.url
  const notice = config?.announcement ?? ''
  const unreadChats = useUnreadState()?.state?.unreadMessageCount ?? 0
  const connectionLost = useConnectionLost()
  const { themeMode } = useTheme()
  const userName = currentUser?.name ?? ''
  return useMemo(
    () => ({ userName, isAdmin, siteName, siteLogoUrl, notice, unreadChats, connectionLost, themeMode, uiLocale: shellUiLocale, uiLocales: [...shellUiLocales] }),
    [userName, isAdmin, siteName, siteLogoUrl, notice, unreadChats, connectionLost, themeMode],
  )
}
