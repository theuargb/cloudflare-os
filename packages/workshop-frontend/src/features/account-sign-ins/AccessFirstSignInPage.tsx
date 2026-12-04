import { useState, type FormEvent } from 'react'
import { Banner, Button, Input } from '@cloudflare/kumo'
import { Hexagon } from '@phosphor-icons/react'
import { getSignInErrorCode, SIGN_IN_ERROR_CODES, type AccessSignInState } from '@gadgets/workshop-shared/api'
import SiteLogo from '../../components/SiteLogo'
import { useSiteName } from '../../ServerConfigContext'
import { useDocumentTitle } from '../../useDocumentTitle'
import { signInErrorMessage } from './signInErrors'

/**
 * The first Cloudflare Access sign-in of an email with no account, on a deployment that has
 * password accounts: the user either proves an existing password account, which the email then
 * opens for good, or creates a new account for the email (cloudflare-os/docs/account-sign-ins.md).
 */
export function AccessFirstSignInPage({ state, onLink, onCreate }: {
  state: AccessSignInState
  /** Links the email to the password account; rejects with the server's refusal. */
  onLink: (username: string, password: string) => Promise<void>
  onCreate: () => void
}) {
  const siteName = useSiteName()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; ownAccount: boolean } | null>(null)
  useDocumentTitle('Sign in')

  const link = async (event: FormEvent) => {
    event.preventDefault()
    if (!username || !password || busy) return
    setBusy(true)
    setError(null)
    try {
      await onLink(username, password)
    } catch (err) {
      setError({
        message: signInErrorMessage(err, 'Linking failed'),
        ownAccount: getSignInErrorCode(err) === SIGN_IN_ERROR_CODES.identityHasAccount,
      })
      setBusy(false)
    }
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col items-center justify-start overflow-y-auto bg-kumo-base px-4 py-8">
      <div className="relative my-auto w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center">
          <SiteLogo size={40} className="mb-3">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-kumo-brand">
              <Hexagon size={20} className="text-white" weight="bold" />
            </div>
          </SiteLogo>
          <h1 className="text-xl font-semibold text-kumo-default">Welcome</h1>
          <p className="mt-1 text-center text-sm text-kumo-subtle">
            {`You're signed in to ${siteName} with Cloudflare Access as ${state.email}.`}
          </p>
        </div>

        <form onSubmit={link} className="space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-kumo-default">I already have an account</h2>
            <p className="mt-1 text-sm text-kumo-subtle">
              Sign in with your username and password once; afterwards Cloudflare Access opens that account.
            </p>
          </div>
          <Input
            className="w-full"
            label="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            autoComplete="username"
            disabled={busy}
            placeholder="your-username"
          />
          <Input
            className="w-full"
            type="password"
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={busy}
            placeholder="••••••••"
          />
          {error && (
            <Banner
              variant="error"
              title={error.message}
              description={error.ownAccount ? 'Ask an administrator to merge your accounts.' : undefined}
            />
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={!username || !password}
            loading={busy}
            className="w-full justify-center"
          >
            Link and continue
          </Button>
        </form>

        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-kumo-line" />
          <span className="text-xs text-kumo-subtle">or</span>
          <div className="h-px flex-1 bg-kumo-line" />
        </div>

        {state.signupsEnabled ? (
          <Button variant="secondary" onClick={onCreate} disabled={busy} className="w-full justify-center">
            Create a new account
          </Button>
        ) : (
          <p className="text-center text-sm text-kumo-subtle">New sign-ups are disabled on this deployment.</p>
        )}
      </div>
    </div>
  )
}
