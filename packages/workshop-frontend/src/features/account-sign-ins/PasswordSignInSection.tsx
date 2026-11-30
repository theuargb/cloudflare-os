import { useCallback, useEffect, useState } from 'react'
import { useKumoToastManager } from '@cloudflare/kumo'
import { Key } from '@phosphor-icons/react'
import { normalizeUsername, type AccountSignIns } from '@gadgets/workshop-shared/api'
import { useAuthenticatedApi } from '../../AuthContext'
import { hashPassword } from '../../passwordHash'
import { FieldLabel, INPUT, PasswordField, PRIMARY_BTN, SectionLabel } from '../../settingsControls'
import { ChangePasswordForm, newPasswordProblem } from './ChangePasswordForm'
import { signInErrorMessage } from './signInErrors'

/**
 * The profile's sign-in section, in every sign-in method: the password sign-in (add one, or change
 * it) and the other sign-ins that open this account. A password lets the user keep their account
 * when the deployment stops using Cloudflare Access (cloudflare-os/docs/account-sign-ins.md).
 */
export function PasswordSignInSection() {
  const { authenticatedApi } = useAuthenticatedApi()
  const toasts = useKumoToastManager()
  const [signIns, setSignIns] = useState<AccountSignIns | null>(null)

  const load = useCallback(async () => {
    try {
      setSignIns(await authenticatedApi.getSignIns())
    } catch (err) {
      console.error('Failed to load sign-ins:', err)
    }
  }, [authenticatedApi])

  useEffect(() => { void load() }, [load])

  if (!signIns) return null
  const password = signIns.password
  const others = signIns.linked.filter((identity) => identity !== password?.username)

  return (
    <section className="flex flex-col gap-3">
      <SectionLabel>Security</SectionLabel>
      <div className="flex flex-col gap-5 rounded-xl border border-kumo-line bg-kumo-base p-5">
        {password === null ? (
          <AddPasswordForm
            accountId={signIns.accountId}
            onAdded={() => {
              toasts.add({ title: 'Password sign-in added', variant: 'success' })
              void load()
            }}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <FieldLabel>Username</FieldLabel>
              <p className="mt-1 font-mono text-[13px] text-kumo-default">{password.username}</p>
              {password.temporary && (
                <p className="mt-1 text-[12px] text-kumo-warning">
                  Set by an administrator — choose your own password.
                </p>
              )}
            </div>
            <ChangePasswordForm
              username={password.username}
              onChanged={() => {
                toasts.add({ title: 'Password changed successfully', variant: 'success' })
                void load()
              }}
            />
          </div>
        )}
        {others.length > 0 && (
          <div className="border-t border-kumo-line pt-4">
            <FieldLabel>Also signs you in</FieldLabel>
            <ul className="mt-1.5 flex flex-col gap-1">
              {others.map((identity) => (
                <li key={identity} className="text-[13px] text-kumo-default">
                  <span className="font-mono">{identity}</span>
                  {signIns.merged.includes(identity) && (
                    <span className="ml-2 text-kumo-subtle">(merged account)</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

// The username a new password sign-in starts with: the account id itself for a username account
// (the only one it may use), the local part of an email when that is a valid username.
function suggestedUsername(accountId: string): string {
  const candidate = accountId.includes('@') ? accountId.slice(0, accountId.indexOf('@')) : accountId
  try {
    return normalizeUsername(candidate)
  } catch {
    return ''
  }
}

function AddPasswordForm({ accountId, onAdded }: { accountId: string; onAdded: () => void }) {
  const { authenticatedApi } = useAuthenticatedApi()
  const usernameFixed = !accountId.includes('@')
  const [username, setUsername] = useState(() => suggestedUsername(accountId))
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (!username || !password || !confirmation || busy) return
    const problem = newPasswordProblem(password, confirmation)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const passwordHash = await hashPassword(username, password)
      await authenticatedApi.setPasswordSignIn(normalizeUsername(username), passwordHash)
      onAdded()
    } catch (err) {
      setError(signInErrorMessage(err, 'Failed to add a password sign-in'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="flex max-w-sm flex-col gap-4"
      onSubmit={(event) => { event.preventDefault(); void submit() }}
    >
      <div>
        <p className="text-[14px] font-medium text-kumo-default">Password sign-in</p>
        <p className="mt-1 text-[12px] text-kumo-subtle">
          Lets you sign in with a username and password if this deployment stops using Cloudflare Access.
        </p>
      </div>
      <div>
        <FieldLabel>Username</FieldLabel>
        <input
          className={`${INPUT} mt-1.5`}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          readOnly={usernameFixed}
          autoComplete="username"
          placeholder="your-username"
        />
      </div>
      <PasswordField
        label="New password"
        value={password}
        onChange={setPassword}
        placeholder="Enter new password"
        description="Must be at least 8 characters"
        autoComplete="new-password"
      />
      <PasswordField
        label="Confirm new password"
        value={confirmation}
        onChange={setConfirmation}
        placeholder="Confirm new password"
        autoComplete="new-password"
        error={error}
      />
      <div className="pt-1">
        <button
          type="submit"
          disabled={busy || !username || !password || !confirmation}
          className={PRIMARY_BTN}
        >
          <Key size={14} weight="bold" />
          {busy ? 'Adding…' : 'Add password sign-in'}
        </button>
      </div>
    </form>
  )
}
