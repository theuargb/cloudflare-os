import { useEffect, useState } from 'react'
import type { GatekeeperAppProfile } from '@gadgets/workshop-shared/api'
import { useAuthenticatedApi } from '../../AuthContext'

/**
 * The management apps' cards for the profile page (AuthenticatedApi.getAppProfiles), fetched once
 * per mount: the page opens rarely, so nothing is cached. null while loading; [] on failure.
 */
export function useAppProfiles(): GatekeeperAppProfile[] | null {
  const { authenticatedApi } = useAuthenticatedApi()
  const [profiles, setProfiles] = useState<GatekeeperAppProfile[] | null>(null)

  useEffect(() => {
    let cancelled = false
    authenticatedApi.getAppProfiles()
      .then((list) => {
        if (!cancelled) setProfiles(list)
      })
      .catch((err) => {
        console.error('App profiles: failed to load', err)
        if (!cancelled) setProfiles([])
      })
    return () => {
      cancelled = true
    }
  }, [authenticatedApi])

  return profiles
}
