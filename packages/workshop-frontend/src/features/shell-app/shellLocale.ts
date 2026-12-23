import type { RpcStub } from 'capnweb'
import type { AuthenticatedApi } from '@gadgets/workshop-shared/api'
import { switchUiLocale, uiLocale, uiLocaleName, uiLocales } from '../../uiLocale'

/**
 * The Workshop UI language the shell app shows and the ones it may offer (WorkshopStatus.uiLocale,
 * uiLocales), each named in itself.
 */
export const shellUiLocale = uiLocale
export const shellUiLocales: readonly { code: string; name: string }[] = uiLocales.map((code) => ({ code, name: uiLocaleName(code) }))

/** Saves `code` as the user's language and reloads into it. */
export function switchShellUiLocale(api: RpcStub<AuthenticatedApi>, code: string): Promise<void> {
  return switchUiLocale(api, code)
}
