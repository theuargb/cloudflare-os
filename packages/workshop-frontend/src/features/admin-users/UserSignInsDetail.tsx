import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Badge, Button, Input, Loader } from '@cloudflare/kumo'
import type { RpcStub } from 'capnweb'
import type { AccountSignIns, AdminApi } from '@gadgets/workshop-shared/api'
import DeleteConfirmationDialog from '../../components/DeleteConfirmationDialog'
import { signInErrorMessage } from '../account-sign-ins/signInErrors'
import { TemporaryPasswordForm } from './TemporaryPasswordForm'

const CARD = 'bg-kumo-elevated border border-kumo-line rounded-xl p-6'
const SECTION = 'border-t border-kumo-line pt-4 mt-4'

/**
 * One account's sign-ins in Admin → Users: its password, the sign-ins linked to it (unlink), and
 * the admin changes: link a sign-in, set a temporary password, merge a duplicate account into it.
 * Every change reloads the detail and tells the list (`onChanged`).
 */
export function UserSignInsDetail({ admin, accountId, onChanged }: {
  admin: RpcStub<AdminApi>
  accountId: string
  onChanged: () => void
}) {
  const [signIns, setSignIns] = useState<AccountSignIns | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [linkInput, setLinkInput] = useState('')
  const [mergeInput, setMergeInput] = useState('')
  const [confirmMerge, setConfirmMerge] = useState(false)

  const load = useCallback(async () => {
    try {
      setSignIns(await admin.getUserSignIns(accountId))
    } catch (err) {
      setError(signInErrorMessage(err, 'Failed to load sign-ins.'))
    }
  }, [admin, accountId])

  useEffect(() => { void load() }, [load])

  // Runs one change; on success reloads, tells the list, and reports whether it succeeded.
  const run = async (change: () => Promise<void>, fallback: string): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      await change()
      await load()
      onChanged()
      return true
    } catch (err) {
      setError(signInErrorMessage(err, fallback))
      return false
    } finally {
      setBusy(false)
    }
  }

  const link = async (event: FormEvent) => {
    event.preventDefault()
    const identity = linkInput.trim()
    if (!identity || busy) return
    if (await run(() => admin.linkSignIn(identity, accountId), 'Failed to link the sign-in.')) setLinkInput('')
  }

  const merge = async () => {
    const duplicate = mergeInput.trim()
    if (await run(() => admin.mergeAccounts(duplicate, accountId), 'Failed to merge the accounts.')) {
      setMergeInput('')
    }
    setConfirmMerge(false)
  }

  if (signIns === null) {
    return (
      <div className={CARD}>
        {error ? <p className="text-sm text-kumo-danger">{error}</p> : <div className="flex justify-center py-8"><Loader /></div>}
      </div>
    )
  }

  return (
    <div className={CARD}>
      <h3 className="break-all font-mono text-lg font-semibold text-kumo-strong">{signIns.accountId}</h3>
      {error && <p className="mt-2 text-sm text-kumo-danger">{error}</p>}

      <div className={SECTION}>
        <h4 className="text-sm font-semibold text-kumo-default">Password</h4>
        {signIns.password ? (
          <p className="mt-1 flex items-center gap-2 text-sm">
            <span className="font-mono">{signIns.password.username}</span>
            {signIns.password.temporary && <Badge variant="warning">Temporary</Badge>}
          </p>
        ) : (
          <p className="mt-1 text-sm text-kumo-subtle">None</p>
        )}
      </div>

      <div className={SECTION}>
        <h4 className="text-sm font-semibold text-kumo-default">Linked sign-ins</h4>
        {signIns.linked.length === 0 ? (
          <p className="mt-1 text-sm text-kumo-subtle">None</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {signIns.linked.map((identity) => {
              const merged = signIns.merged.includes(identity)
              return (
                <li key={identity} className="flex items-center justify-between gap-3 text-sm">
                  <span className="break-all font-mono">{identity}</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || merged}
                    onClick={() => void run(() => admin.unlinkSignIn(identity), 'Failed to unlink the sign-in.')}
                  >
                    {merged ? 'Merged account' : 'Unlink'}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        <form onSubmit={link} className="mt-4 flex items-end gap-2">
          <Input
            className="w-full"
            label="Link a sign-in"
            placeholder="username or email"
            value={linkInput}
            onChange={(event) => setLinkInput(event.target.value)}
            disabled={busy}
          />
          <Button type="submit" variant="secondary" disabled={busy || !linkInput.trim()}>Link</Button>
        </form>
        <p className="mt-1 text-xs text-kumo-subtle">
          Emails must match exactly what Cloudflare Access or the sign-in provider sends.
        </p>
      </div>

      <div className={SECTION}>
        <TemporaryPasswordForm
          key={signIns.password?.username ?? ''}
          accountId={signIns.accountId}
          currentUsername={signIns.password?.username}
          busy={busy}
          onSubmit={(username, passwordHash) =>
            run(() => admin.setTemporaryPassword(signIns.accountId, username, passwordHash),
                'Failed to set the password.')}
        />
      </div>

      <div className={SECTION}>
        <h4 className="text-sm font-semibold text-kumo-default">Merge another account into this one</h4>
        <form
          onSubmit={(event) => { event.preventDefault(); if (mergeInput.trim()) setConfirmMerge(true) }}
          className="mt-2 flex items-end gap-2"
        >
          <Input
            className="w-full"
            label="Duplicate account id"
            placeholder="username or email"
            value={mergeInput}
            onChange={(event) => setMergeInput(event.target.value)}
            disabled={busy}
          />
          <Button type="submit" variant="secondary" disabled={busy || !mergeInput.trim()}>Merge…</Button>
        </form>
      </div>

      <DeleteConfirmationDialog
        open={confirmMerge}
        title={`Merge ${mergeInput.trim()} into ${signIns.accountId}?`}
        confirmLabel="Merge"
        confirmingLabel="Merging…"
        isDeleting={busy}
        onOpenChange={setConfirmMerge}
        onConfirm={() => void merge()}
        description={
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>The duplicate's sign-ins move to this account, and it can no longer be signed in to. This cannot be undone.</li>
            <li>This account keeps its own password; the duplicate's password moves only when this account has none.</li>
            <li>Its workspaces, chats and connections stay with the retired account, reachable only by admin inspection.</li>
            <li>Its PEAK user is folded on this user's next PEAK visit: renamed to this account if this account has none, otherwise disabled.</li>
            <li>If the duplicate was an admin, add this account's id to the deployment's admins.</li>
          </ul>
        }
      />
    </div>
  )
}
