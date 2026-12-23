import { useState } from 'react'
import { Lock } from '@phosphor-icons/react'
import { useAuthenticatedApi } from '../../AuthContext'
import { hashPassword } from '../../passwordHash'
import { PasswordField, PRIMARY_BTN } from '../../settingsControls'
import { signInErrorMessage } from './signInErrors'

/** The shortest password the Workshop accepts. */
export const MIN_PASSWORD_LENGTH = 8

/**
 * What is wrong with a new password and its confirmation, or null when they can be set. Shared by
 * every form that sets a password.
 */
export function newPasswordProblem(password: string, confirmation: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return 'Password must be at least 8 characters'
  if (password !== confirmation) return 'Passwords do not match'
  return null
}

/**
 * Changes the signed-in account's password. Both hashes are salted with the password's username
 * (AccountSignIns.password.username), which for an Access account is not its id.
 */
export function ChangePasswordForm({ username, currentLabel = 'Current password', onChanged }: {
  username: string
  currentLabel?: string
  onChanged: () => void
}) {
  const { authenticatedApi } = useAuthenticatedApi()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    if (!currentPassword || !newPassword || !confirmPassword || busy) return
    const problem = newPasswordProblem(newPassword, confirmPassword)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const oldHash = await hashPassword(username, currentPassword)
      const newHash = await hashPassword(username, newPassword)
      await authenticatedApi.changePassword(oldHash, newHash)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      onChanged()
    } catch (err) {
      setError(signInErrorMessage(err, 'Failed to change password'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="flex max-w-sm flex-col gap-4"
      onSubmit={(event) => { event.preventDefault(); void submit() }}
    >
      <input type="text" name="username" value={username} autoComplete="username" readOnly hidden />
      <PasswordField
        label={currentLabel}
        value={currentPassword}
        onChange={setCurrentPassword}
        placeholder="Enter current password"
        autoComplete="current-password"
      />
      <PasswordField
        label="New password"
        value={newPassword}
        onChange={setNewPassword}
        placeholder="Enter new password"
        description="Must be at least 8 characters"
        autoComplete="new-password"
      />
      <PasswordField
        label="Confirm new password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        placeholder="Confirm new password"
        autoComplete="new-password"
        error={error}
      />
      <div className="pt-1">
        <button
          type="submit"
          disabled={busy || !currentPassword || !newPassword || !confirmPassword}
          className={PRIMARY_BTN}
        >
          <Lock size={14} weight="bold" />
          {busy ? 'Changing…' : 'Change password'}
        </button>
      </div>
    </form>
  )
}
