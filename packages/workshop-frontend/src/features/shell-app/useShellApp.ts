import type { GatekeeperAppInfo } from '@gadgets/workshop-shared/api'
import { useGatekeeperApps } from '../../useGatekeeperApps'

/**
 * The app that replaces the Workshop chrome (AccountDescription.providesUi.shell), or null. The
 * first one wins; the boot snapshot makes it known on the first paint after the first visit.
 */
export function useShellApp(): GatekeeperAppInfo | null {
  return useGatekeeperApps().find((app) => app.shell) ?? null
}
