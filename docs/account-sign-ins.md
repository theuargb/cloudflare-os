# Account sign-ins

A deployment signs users in with Cloudflare Access (an email) or with passwords (a username), and can
switch between them. An account must survive the switch: workspaces, sharing, the user directory,
`ADMINS` and every app's `actorId` key on the account id. This document is the model; the code is
`workshop-backend/src/auth/sign-in-links.ts` (primitives), `auth/sign-in-flows.ts` (user flows) and
`admin-sign-ins.ts` (admin operations).

## Model

- **Account id.** An account is the `UserDurableObject` named by the username or email it was created
  with. The id never changes.
- **Links.** Any other identity that opens the account is a link: the Durable Object named by that
  identity stores only `linkedTo` (the account id) and is never created as an account. The account
  keeps the reverse list in `linkedSignIns`, and the ids of accounts merged into it also in
  `mergedAccounts`.
- **Password sign-in.** An account has at most one password. It is salted with its username:
  `passwordUsername`, or the account id when that is null. A password set by an admin is
  `passwordTemporary` until the user changes it; the Workshop blocks on that change in password mode.
- **Resolution.** Every sign-in entry resolves its identity with `signInTarget()` before naming the
  account object: `PublicApi.authenticateFromCfAccess`, `PublicApi.login`, gatekeeper (OAuth)
  sign-in and the device-session callback. An identity that links elsewhere never creates an
  account. Session tokens carry the account id, so `PublicApi.authenticate()` resolves nothing.
- **Admins.** `ADMINS` lists account ids in both sign-in methods.

## Switching sign-in method

| From → to | User path | Admin path |
|---|---|---|
| Password → Access | First Access sign-in of an unknown email offers "I already have an account": the password proves the account and links the email (`PublicApi.linkAccessToPasswordAccount`). | Admin → Users → link the email to the account (`AdminApi.linkSignIn`) before the switch. |
| Access → Password | Settings → add a password sign-in (`AuthenticatedApi.setPasswordSignIn`) before the switch; the username becomes a link. | Admin → Users → set a temporary password (`AdminApi.setTemporaryPassword`). |

## Merging duplicates

`AdminApi.mergeAccounts(duplicate, primary)` retires the duplicate when one person ended up with two
accounts:

1. The duplicate links to the primary, and its sessions end.
2. Its links move to the primary. Its own id becomes a merged link, which cannot be unlinked.
3. The primary keeps its own password. The duplicate's password moves only when the primary has none.
4. The duplicate leaves the user directory. Its workspaces and data are not moved.
5. `ActorContext.formerActorIds` lists the merged ids, so apps can fold their own records. PEAK
   re-keys or disables the duplicate's platform user (`PlatformAccess.absorbFormerActors`).

Each admin operation is recorded in the admin audit log before it is made. Operations spanning
several objects point the identity object first, because that alone decides where a sign-in lands.
A failure midway is therefore completed by repeating the same call.
