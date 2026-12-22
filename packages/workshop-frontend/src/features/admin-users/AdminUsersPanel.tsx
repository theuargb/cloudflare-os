import { useEffect, useState } from 'react'
import { Badge, Button, Input, Loader, Table } from '@cloudflare/kumo'
import type { RpcStub } from 'capnweb'
import type { AdminApi, AdminUserRecord } from '@gadgets/workshop-shared/api'
import { logRpcFailure, rpcFailureDescription } from '../../rpcErrors'
import { UserSignInsDetail } from './UserSignInsDetail'

const CARD = 'bg-kumo-elevated border border-kumo-line rounded-xl p-6'
const SEARCH_DELAY_MS = 300
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

// One loaded list: the query it answers, its users so far and the cursor of the next page.
type Listing = { query: string; users: AdminUserRecord[]; nextCursor?: string }

/**
 * Admin → Users: the deployment's accounts and, for the one selected, how it is signed in to
 * (linked sign-ins, password, merging a duplicate in). See cloudflare-os/docs/account-sign-ins.md.
 */
export function AdminUsersPanel({ admin }: { admin: RpcStub<AdminApi> }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [listing, setListing] = useState<Listing | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  // Bumped after a change in the detail, to list the users again.
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    admin.listUsers(query ? { query } : {})
      .then((page) => {
        if (cancelled) return
        setListing({ query, users: page.users, nextCursor: page.nextCursor })
        setError(null)
      })
      .catch((err) => {
        if (cancelled) return
        logRpcFailure('Failed to list users', err)
        setError(rpcFailureDescription(err) ?? 'Failed to load users.')
      })
    return () => { cancelled = true }
  }, [admin, query, reloads])

  const loadMore = async () => {
    if (!listing?.nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const page = await admin.listUsers({ ...(listing.query && { query: listing.query }), cursor: listing.nextCursor })
      setListing((current) => current && current.query === listing.query
        ? { query: current.query, users: [...current.users, ...page.users], nextCursor: page.nextCursor }
        : current)
    } catch (err) {
      logRpcFailure('Failed to list users', err)
      setError(rpcFailureDescription(err) ?? 'Failed to load users.')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className={CARD}>
        <h3 className="mb-1 text-lg font-semibold text-kumo-strong">Users</h3>
        <p className="mb-4 text-sm text-kumo-subtle">
          Every account of this deployment. Choose one to see and change how it signs in.
        </p>
        <Input
          className="mb-4 w-full"
          aria-label="Search users"
          placeholder="Search by id or name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {error && <p className="mb-3 text-sm text-kumo-danger">{error}</p>}
        {listing === null ? (
          !error && <div className="flex justify-center py-8"><Loader /></div>
        ) : listing.users.length === 0 ? (
          <p className="text-sm text-kumo-subtle">No users match.</p>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.Head>Account</Table.Head>
                <Table.Head>Last sign-in</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {listing.users.map((user) => (
                <Table.Row
                  key={user.id}
                  onClick={() => setSelected(user.id)}
                  className={`cursor-pointer ${selected === user.id ? 'bg-kumo-tint' : 'hover:bg-kumo-tint'}`}
                >
                  <Table.Cell>
                    <div className="flex items-center gap-2">
                      <span className="break-all font-mono text-[13px]">{user.id}</span>
                      {user.isAdmin && <Badge variant="secondary">Admin</Badge>}
                    </div>
                    {user.name !== user.id && <div className="text-xs text-kumo-subtle">{user.name}</div>}
                  </Table.Cell>
                  <Table.Cell className="whitespace-nowrap text-sm text-kumo-subtle">
                    {user.lastLogin ? DATE.format(user.lastLogin) : '—'}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
        {listing?.nextCursor && (
          <div className="mt-4 flex justify-center">
            <Button variant="secondary" onClick={() => void loadMore()} loading={loadingMore}>Load more</Button>
          </div>
        )}
      </div>

      {selected !== null && (
        <UserSignInsDetail
          key={selected}
          admin={admin}
          accountId={selected}
          onChanged={() => setReloads((n) => n + 1)}
        />
      )}
    </div>
  )
}
