import { useState, type FormEvent } from 'react'
import { Button, Input } from '@cloudflare/kumo'
import { normalizeUsername } from '@gadgets/workshop-shared/api'
import { hashPassword } from '../../passwordHash'
import { MIN_PASSWORD_LENGTH } from '../account-sign-ins/ChangePasswordForm'

/**
 * Admin → Users: sets a password the user must change on their next sign-in
 * (AdminApi.setTemporaryPassword). An account created with a username signs in with that username,
 * so the field is locked to it; an email account may choose one, starting from its current one.
 */
export function TemporaryPasswordForm({ accountId, currentUsername, busy, onSubmit }: {
  accountId: string
  currentUsername?: string
  busy: boolean
  /** Sets the password; resolves to whether it was set. */
  onSubmit: (username: string, passwordHash: Uint8Array) => Promise<boolean>
}) {
  const usernameFixed = !accountId.includes('@')
  const [username, setUsername] = useState(usernameFixed ? accountId : currentUsername ?? '')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!username.trim() || !password || busy) return
    if (password.length < MIN_PASSWORD_LENGTH) {
      setProblem('Password must be at least 8 characters')
      return
    }
    let name: string
    try {
      name = normalizeUsername(username)
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Invalid username')
      return
    }
    setProblem(null)
    if (await onSubmit(name, await hashPassword(name, password))) setPassword('')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <h4 className="text-sm font-semibold text-kumo-default">Set temporary password</h4>
      <p className="text-xs text-kumo-subtle">
        The user signs in with it once and is then asked to choose their own.
      </p>
      <Input
        className="w-full"
        label="Username"
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        readOnly={usernameFixed}
        disabled={busy}
        autoComplete="off"
      />
      <Input
        className="w-full"
        type="password"
        label="Temporary password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={busy}
        autoComplete="new-password"
      />
      {problem && <p className="text-sm text-kumo-danger">{problem}</p>}
      <div>
        <Button type="submit" variant="secondary" disabled={busy || !username.trim() || !password}>
          Set password
        </Button>
      </div>
    </form>
  )
}
