# The server part of PIN protection

Relay's keypad asks for a PIN. This part checks it on your server and decides. It comes as a plain library and as a Better Auth plugin built on that library.

A PIN is a quick extra check on a screen that is already signed in, such as a shared wall tablet. It is never a way to sign in. It never replaces a stronger check you already have, such as a fresh sign-in or an approval of an exact change.

| Import | Contents |
| --- | --- |
| `@kryptobaseddev/relay-ui/server` | `createPins`, `PinError` and the types. No framework, no React, only Web Crypto |
| `@kryptobaseddev/relay-ui/better-auth` | The plugin `relayPin`, and `betterAuthPinStore` |
| `@kryptobaseddev/relay-ui/better-auth/client` | `relayPinClient` for the owner's screens |
| `@kryptobaseddev/relay-ui/server/testing` | `memoryPinStore` and `checkPinStore` |

Import the first two on the server only.

## Set up with Better Auth

Needs Better Auth 1.7.31 or newer, a database, and the organization plugin or your own `organization` and `member` functions.

```ts
import { relayPin } from '@kryptobaseddev/relay-ui/better-auth'

plugins: [organization(), relayPin({
  secret: process.env.RELAY_PIN_SECRET,
  entity: (organizationId, id) => findCard(organizationId, id), // { secure?, view? } or null
  read: ({ organizationId, entityId }) => hub.snapshot(organizationId, entityId),
  command: ({ organizationId, entityId, command }) => hub.run(organizationId, entityId, command),
})]
```

Create the tables with the Better Auth CLI (`generate` or `migrate`). Five tables start with `relayPin`. Nothing else changes, so dropping them undoes it. In the browser, point both adapters at the plugin:

```ts
const base = location.origin + '/api/auth/relay-pin'
const transport = new HttpTransport(base)
const access = new HttpGatewayAccess(base, gatewayPrompt(() => profiles, describe))
```

A full host with a simulated lock is in the repository under `examples/better-auth-host.mjs`.

| Endpoint under `/relay-pin` | Who | Purpose |
| --- | --- | --- |
| `GET profiles?entity=` | Members | The people for the keypad. Without `entity`: everyone with a PIN, owners only |
| `POST entities/{id}/grants` | Members | Check a PIN for one exact command |
| `POST entities/{id}/commands` | Members | Run a command. A protected one needs the grant |
| `GET entities/{id}` | Members | Read. A protected view needs the grant |
| `POST enroll`, `change` | Owner, fresh | `{ userId, pin }` |
| `POST disable`, `reset-lockout` | Owner, fresh | `{ userId }` |
| `POST set-limits` | Owner, fresh | `{ attempts, retrySeconds }` |
| `POST set-protection` | Owner, fresh | `{ entityId, secure }` |
| `GET limits`, `history` | Owner | Current limits, and who did what |

With `relayPinClient()` these are `authClient.relayPin.enroll({ userId, pin })` and so on.

## Set up without Better Auth

```ts
import { createPins } from '@kryptobaseddev/relay-ui/server'

const pins = createPins({ store, secret, entity, member })
// Build the actor from your own session check on every call. Never from the request body.
const actor = { organizationId, userId, role, memberId, sessionId, signedInAt, person: true }

const result = await pins.verify(actor, { entityId, userId, pin, command }) // POST grants
const usedBy = await pins.spend(actor, { entityId, command, grant })        // before every command
await pins.spend(actor, { entityId, grant })                                // before every read
```

- `verify` returns `{ grant }` (send 200) or `{ remaining, lockedUntil }` (send 429 when `lockedUntil` is set, else 403).
- `spend` throws a `PinError` with a `status` when the request must be refused. It returns null for an entity that is not protected. Call it always, so the server decides and not the client.
- `enroll`, `change`, `disable`, `resetLockout`, `setLimits`, `setProtection`, `profiles`, `limits` and `history` do what the table above says.
- Your routes must check the origin, limit the body size and the number of requests, and send `Cache-Control: no-store`. Do not log bodies or the `X-Relay-Grant` header.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `entity(organizationId, id)` | required | null for an unknown entity. `secure: false` starts open. `view: false` leaves readings open and protects only actions. Anything you leave out is protected. A saved `set-protection` wins over `secure` |
| `allowed({ userId, role, entityId, action })` | everyone | Asked for the signed-in person and for the owner of the PIN. `action` is missing when the list of people is made |
| `member(organizationId, userId)` | organization plugin | The current `{ memberId, role, name }`, or null |
| `ownerRoles` | `['owner']` | Who manages PINs |
| `freshSeconds` | 600 | How recent the sign-in must be. The plugin also keeps to `freshAge` when that is shorter |
| `grantSeconds` | 20 | Life of a grant, 60 at most |
| `isPerson(session, request)` | plugin only | Return false for sessions of an AI, a script or a device |
| `saveCommand(use, trx)` | plugin only | Save your command record in the transaction that uses up the grant |

## The rules

- **Storage.** A PIN goes through HMAC-SHA-256 with your secret, then PBKDF2-HMAC-SHA-256 with 600,000 rounds and a random salt per PIN. PBKDF2 is the only slow hash that every Web Crypto has, so nothing has to be installed. 600,000 is the number OWASP advises. Four digits have 10,000 possibilities, so with the database **and** the secret every PIN can be found. Keep the secret out of the database and its backups. A new secret makes all PINs useless, and an owner must set new ones.
- **Tries.** A try is counted before the PIN is looked at. After 3 failures (1 to 10) the person waits 30 seconds (1 to 3,600). The wait doubles with every further lockout, up to a day. A right PIN takes one step off. After 7 quiet days it starts over. It counts per person in an organization, over all screens and sessions, and is saved.
- **Same answer.** A wrong PIN, a disabled PIN and an unknown person get the same answer and the same slow work.
- **Grant.** 32 random bytes, stored as a keyed hash. It fits one person, session, organization, entity, action, exact values, revision and request ID, once. A grant that is shown with anything else is thrown away. It ends with the session, and when the role, the membership or the PIN changes. A read sends no request ID, so a read grant fits one read of one entity.
- **Managing** needs an owner who signed in within the last minutes. A PIN never counts for that.
- **Machines.** Requests with an API key, a bearer token or impersonation are refused, also for open entities. Use `isPerson` for sessions that Relay cannot recognise, such as an AI that has its own sign-in.
- **History** keeps time, actor, owner of the PIN, entity, action, request ID and result. `verified` means the PIN was right. `used` means the command was let through. Whether the device obeyed is for your own record. Relay never deletes history.
- **Origins.** The plugin leaves the origin and CSRF checks of Better Auth on. Do not turn them off with `disableCSRFCheck` or `disableOriginCheck`. Better Auth limits requests only in production unless you set `rateLimit.enabled`.

## Your duties

- Refuse a request ID you have already run, and a stale revision. The unique request ID in `saveCommand` of the example does the first.
- Protect every other way to the same device: event streams, camera pictures, other routes, automations. `pins.protection(organizationId, entityId)` tells whether an entity is protected.
- With `saveCommand` the grant and your record are saved together or not at all. Without it a crash in between loses the grant, and the person enters the PIN again. It never runs a command twice.

## Your own store

Implement `PinStore`. Every call saves before it returns, and reads see all earlier writes. Three kinds of calls must be **one atomic step**:

| Call | In SQL |
| --- | --- |
| `saveProfile`, `saveCounter` with `rev` 1 | `INSERT … ON CONFLICT (slot) DO NOTHING`, true when a row was added |
| `saveProfile`, `saveCounter` with a higher `rev` | `UPDATE … WHERE slot = ? AND rev = ?` with the old `rev`, true when a row changed |
| `takeGrant` | `DELETE … WHERE slot = ?`, true when a row went away. Save `use` as your command record in the same transaction |

`slot` must be a primary key or have a unique index. Times need 64-bit numbers. Then run the contract against a new, empty store on the database you use in production:

```ts
import { checkPinStore } from '@kryptobaseddev/relay-ui/server/testing'
await checkPinStore(myStore) // throws at the first broken rule
```

`examples/sqlite-store.mjs` in the repository is a complete store for `node:sqlite`.

## What a PIN does not protect against

- Someone who watches the PIN being entered, or guesses a birthday. Six or eight digits are better than four.
- A patient guesser. Three tries and a growing wait slow it down a lot. They do not make four digits strong. Look at the history.
- Someone who locks a person out on purpose by entering wrong PINs. The owner can end the lockout after a fresh sign-in.
- A screen with harmful code in it. That code sees the digits, and can send its own command once a person enters a PIN.
- Someone with your secret and your database, or with control over the server.
- The device itself, its own app, its buttons, or another route to it that you did not protect.
