import { useEffect, useState } from 'react'
import { Dialog } from '@cloudflare/kumo'
import { useAuthenticatedApi } from '../../AuthContext'
import { ChangePasswordForm } from './ChangePasswordForm'

/**
 * Blocks a password-mode session whose password an administrator set
 * (AdminApi.setTemporaryPassword) until the user chooses their own. Mounted inside AuthProvider;
 * renders nothing otherwise, and nothing when the check fails (the session itself still works).
 */
export function TemporaryPasswordGate() {
  const { authenticatedApi } = useAuthenticatedApi()
  const [username, setUsername] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    authenticatedApi.getSignIns()
      .then((signIns) => {
        if (!cancelled && signIns.password?.temporary) setUsername(signIns.password.username)
      })
      .catch((err) => console.error('Failed to load sign-ins:', err))
    return () => { cancelled = true }
  }, [authenticatedApi])

  if (username === null) return null
  return (
    <Dialog.Root open role="alertdialog" onOpenChange={() => {}}>
      <Dialog
        className="responsive-dialog !z-[1000] !w-[min(420px,calc(100vw-32px))] overflow-hidden bg-kumo-base p-0 !top-[20%] !-translate-y-0"
        size="sm"
      >
        <div className="border-b border-kumo-line px-5 py-4">
          <Dialog.Title className="text-[15px] leading-5 font-medium tracking-[-0.3px] text-kumo-default">
            Choose a new password
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-[12px] leading-4 font-normal tracking-[-0.2px] text-kumo-subtle">
            An administrator set your password. Choose your own to continue.
          </Dialog.Description>
        </div>
        <div className="px-5 py-4">
          <ChangePasswordForm
            username={username}
            currentLabel="Temporary password"
            onChanged={() => setUsername(null)}
          />
        </div>
      </Dialog>
    </Dialog.Root>
  )
}
