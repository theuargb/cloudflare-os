import { useMemo } from 'react'
import type { WorkshopStatus } from '@gadgets/workshop-shared/app-host'
import { useAuthenticatedApi } from '../../AuthContext'
import { useConnectionLost } from '../../RpcContext'
import { useServerConfig, useSiteName } from '../../ServerConfigContext'
import { useTheme } from '../../ThemeContext'
import { useUnreadState } from '../notifications/UnreadStateBridge'
import { shellUiLocale, shellUiLocales } from './shellLocale'

/** What the shell app's chrome shows about this Workshop session (GatekeeperAppHost.subscribeWorkshop). */
export function useWorkshopStatus(): WorkshopStatus {
  const { currentUser, isAdmin } = useAuthenticatedApi()
  const siteName = useSiteName()
  const notice = useServerConfig()?.announcement ?? ''
  const unreadChats = useUnreadState()?.state?.unreadMessageCount ?? 0
  const connectionLost = useConnectionLost()
  const { themeMode } = useTheme()
  const userName = currentUser?.name ?? ''
  return useMemo(
    () => ({ userName, isAdmin, siteName, notice, unreadChats, connectionLost, themeMode, uiLocale: shellUiLocale, uiLocales: [...shellUiLocales] }),
    [userName, isAdmin, siteName, notice, unreadChats, connectionLost, themeMode],
  )
}
