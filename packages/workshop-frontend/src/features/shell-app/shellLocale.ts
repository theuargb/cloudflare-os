import type { RpcStub } from 'capnweb'
import type { AuthenticatedApi } from '@gadgets/workshop-shared/api'

/**
 * The Workshop UI language the shell app shows and the ones it may offer (WorkshopStatus.uiLocale,
 * uiLocales). Without UI locales the Workshop speaks English only and offers no switch.
 */
export const shellUiLocale = 'en'
export const shellUiLocales: readonly { code: string; name: string }[] = []

/** Saves `code` as the user's language and reloads into it; no language is switchable here. */
export async function switchShellUiLocale(_api: RpcStub<AuthenticatedApi>, code: string): Promise<void> {
  throw new TypeError(`Unknown language: ${code}`)
}
