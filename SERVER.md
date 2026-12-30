# The server part of PIN protection

Relay's keypad asks for a PIN. This part checks it on your server and decides. It comes as a plain library and as a Better Auth plugin built on that library.

A PIN is a quick extra check on a screen that is already signed in, such as a shared wall tablet. It is never a way to sign in. It never replaces a stronger check you already have, such as a fresh sign-in or an approval of an exact change.

| Import | Contents |
| --- | --- |
| `@kryptobaseddev/relay-ui/server` | `createPins`, `PinError`, `CommandRefused`, `defaultPinLength` and the types. No framework, no React, only Web Crypto |
| `@kryptobaseddev/relay-ui/better-auth` | The plugin `relayPin`, `betterAuthPinStore` and `CommandRefused` |
| `@kryptobaseddev/relay-ui/better-auth/client` | `relayPinClient` for the owner's screens |
| `@kryptobaseddev/relay-ui/server/testing` | `memoryPinStore` and `checkPinStore` |

Import the first two on the server only.

## Set up with Better Auth

Needs Better Auth 1.7.31 or newer, a database adapter with real transactions (see [Your own store](#your-own-store) for better-sqlite3), and the organization plugin or your own `organization` and `member` functions.

```ts
import { CommandRefused, relayPin } from '@kryptobaseddev/relay-ui/better-auth'

plugins: [organization(), relayPin({
  secret: process.env.RELAY_PIN_SECRET, // its own, 32 characters or more. Without it the server does not start
  isPerson: session => ['/sign-in/email', '/sign-up/email'].includes(session.madeBy), // see Machines
  entity: (organizationId, id) => findCard(organizationId, id), // { id, secure?, view? } or null
  read: ({ organizationId, entityId }) => hub.snapshot(organizationId, entityId),
  // Throw new CommandRefused(409) for a stale revision. See "What happened to a command".
  command: ({ organizationId, entityId, command }) => hub.run(organizationId, entityId, command),
  onEvent: event => { if (['locked', 'switched-off'].includes(event.result)) tellOwner(event) },
})]
```

Create the tables with the Better Auth CLI (`generate` or `migrate`). Six tables start with `relayPin`. Nothing else changes, so dropping them undoes it. In the browser, point both adapters at the plugin:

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
| `POST change-own` | Every member with a PIN, fresh | `{ current, pin }`. Always the person who is signed in |
| `POST disable`, `reset-lockout` | Owner, fresh | `{ userId }` |
| `POST set-limits` | Owner, fresh | `{ attempts, retrySeconds }` |
| `POST set-protection` | Owner, fresh | `{ entityId, secure }` |
| `GET limits`, `history` | Owner | Current limits with the `pinLength` to offer first, and who did what, with names |

With `relayPinClient()` these are `authClient.relayPin.enroll({ userId, pin })` and so on.

## Set up without Better Auth

```ts
import { createPins } from '@kryptobaseddev/relay-ui/server'

const pins = createPins({ store, secret, entity, member })
// Build the actor from your own session check on every call. Never from the request body.
const actor = { organizationId, userId, role, memberId, sessionId, signedInAt, person: true }

const result = await pins.verify(actor, { entityId, userId, pin, command }) // POST grants
const call = await pins.read(actor, { entityId, grant })                    // before every read
const snapshot = await pins.run(actor, { entityId, command, grant },       // every command
  call => hub.run(call.organizationId, call.entityId, call.command))
```

- `verify` and `changeOwn` can return `{ remaining, lockedUntil }`. Send 429 when `lockedUntil` is set, else 403.
- `read` and `run` throw a `PinError` with a `status`, a `code` and sometimes a `state` when the request must be refused. Call them for every entity, protected or not, so the server decides and not the client. Use the `entityId` they give you, not the one from the request.
- `enroll`, `change`, `changeOwn`, `disable`, `resetLockout`, `setLimits`, `setProtection`, `profiles`, `limits` and `history` do what the table above says.
- Your routes must check the origin, limit the body size and the number of requests, and send `Cache-Control: no-store`. Do not log bodies or the `X-Relay-Grant` header.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `entity(organizationId, id)` | required | null for an unknown entity. Else `{ id, secure?, view? }`, with the one true `id`. Every rule, record and device call uses that `id`, so return the same one for `heater`, `HEATER` and other spellings. `secure: false` starts open. `view: false` leaves readings open and protects only actions. Anything you leave out is protected. A saved `set-protection` wins over `secure` |
| `allowed({ userId, role, entityId, action })` | everyone | Asked for the signed-in person and for the owner of the PIN. `action` is missing when the list of people is made |
| `member(organizationId, userId)` | organization plugin | The current `{ memberId, role, name }`, or null |
| `ownerRoles` | `['owner']` | Who manages PINs |
| `freshSeconds` | 600 | How recent the sign-in must be. The plugin also keeps to `freshAge` when that is shorter |
| `grantSeconds` | 20 | Life of a grant, 60 at most |
| `longestWaitSeconds` | 3600 | The longest wait after wrong PINs |
| `wrongTriesPerPin` | 50 | Wrong tries until a PIN is switched off |
| `ownChange` | true | Whether people may change their own PIN |
| `rate` | `{ session: 10, person: 30, organization: 100 }` | PIN checks in 10 seconds |
| `onEvent(event)` | none | Called after each event is saved. Alert the owner on `locked` and `switched-off`. Not awaited, errors are ignored |
| `isPerson(session, request)` | required, plugin only | Only `true` lets the request through. See Machines |

## The rules

- **Storage.** A PIN goes through HMAC-SHA-256 with your secret, then PBKDF2-HMAC-SHA-256 with 600,000 rounds and a random salt per PIN. PBKDF2 is the only slow hash that every Web Crypto has, so nothing has to be installed. 600,000 is the number OWASP advises. Four digits have 10,000 possibilities, so with the database **and** the secret every PIN can be found. Keep the secret out of the database and its backups. A new secret makes all PINs useless, and an owner must set new ones.
- **Tries.** A try is counted before the PIN is looked at, and saved. After 3 failures (1 to 10) the signed-in person who tried waits 30 seconds (1 to 3,600) for that PIN, on all their screens. The wait doubles with every further lockout, up to an hour. After 5 times as many failures by everyone together, the PIN waits for everyone. So one member cannot quickly keep the owner out. Several together can. One alone can make the owner wait 30 seconds after about 8 minutes of trying, and 1 or 2 minutes after hours. A right PIN clears the failures and takes one step off. After 7 quiet days it starts over.
- **Switched off.** Wrong tries are also added up since the PIN was set. A right PIN and a reset do not clear that total. At 50 the PIN is switched off and its grants end. One member who keeps trying gets there in about 10 hours, eight members in 5 minutes. Only an owner gives a new PIN, with `enroll` after a fresh sign-in. `change` and `reset-lockout` do not switch it on again. After a new PIN the same can start over, so look in the history who it was.
- **Too many requests.** On top of that a session, a person and an organization have a limit in 10 seconds, whatever the spelling of the address. Two PINs are hashed at the same time, and further requests get 429 at once. These two live in the memory of one process, so each process has its own.
- **Your own PIN.** People change it with the current PIN, which counts as a try, and a sign-in from the last 10 minutes. Grants end and a lockout stays. Making the first PIN stays with the owner.
- **Length.** Offer 6 digits first, `defaultPinLength`. 4 and 8 work too.
- **Same answer.** A wrong PIN, a PIN that is off and an unknown person get the same answer and the same slow work. Tries at unknown people are counted in memory and leave one history row an hour for each signed-in person who tries. After a restart, or with several processes, their count starts over and a real person's does not, so a patient member could tell the two apart.
- **Grant.** 32 random bytes, stored as a keyed hash. It fits one person, session, organization, entity, action, exact values, revision and request ID, once. A grant that is shown with anything else is thrown away. It ends with the session, and when the role, the membership or the PIN changes. A read sends no request ID, so a read grant fits one read of one entity.
- **Managing** needs an owner who signed in within the last 10 minutes. A PIN never counts for that.
- **Clock.** A wait is never longer than the longest wait from now, also after the clock was wrong.
- **Machines.** See below.
- **History** keeps time, actor, owner of the PIN, entity, action, request ID and result: `verified` (the PIN was right), `denied`, `locked`, `switched-off`, `unknown-person`, `used` (the grant was used up), `refused` (a grant that did not fit), `done`, `failed` and `unknown` for protected commands, and each change by an owner or by the person. Relay never deletes history. If a row cannot be written after the grant is used up, the command still runs and `onEvent` gets `history-failed`.
- **Origins.** The plugin leaves the origin and CSRF checks of Better Auth on. Do not turn them off with `disableCSRFCheck` or `disableOriginCheck`. Better Auth limits requests only in production unless you set `rateLimit.enabled`.

## Machines

Relay refuses these itself, also for open entities:

- requests with an `Authorization` header other than Basic, or with an `x-api-key` header
- sessions with `impersonatedBy`
- stand-in sessions that are not in the session store, such as those of the API key plugin

It does **not** notice anything else. A session token that a script sends as a normal cookie looks exactly like a browser. So do an API key in another header, and an AI that signs in with a person's password. Only you know how your machines sign in, so `isPerson` is required, and anything but `true` is a no.

A good way is to remember how each session was made and to accept only the ways people use. Then a session made by a script on the server is refused without a list of machines. `examples/better-auth-host.mjs` does this:

```ts
session: { additionalFields: { madeBy: { type: 'string', required: false, input: false } } },
databaseHooks: { session: { create: { before: async (session, ctx) => ({ data: { ...session, madeBy: ctx?.path ?? '' } }) } } },
```

Never give a person's password or cookie to a machine. Nothing here can find that.

## What happened to a command

Relay saves each command before it calls your device, in the same step that uses up the grant. A request ID runs at most once in an organization.

| State | When | Answer | Answer to the same request again |
| --- | --- | --- | --- |
| `started` | The device is being called, or the server stopped in between | | 504 `OUTCOME_UNKNOWN` |
| `done` | Your function returned | 200 | 409 `REPEATED`, `state: 'done'` |
| `failed` | Your function threw `CommandRefused` | Its status, 409 unless you give another | 409 `REPEATED`, `state: 'failed'` |
| `unknown` | Every other error, a timeout too | 504 `OUTCOME_UNKNOWN` | 504 `OUTCOME_UNKNOWN` |

Throw `CommandRefused` only when the device certainly did nothing. On 504 the card tells the person to look at the device before trying again. The same ID with other content, or from someone else, gets 409 `REQUEST_USED`.

## Your duties

- Refuse a stale revision with `CommandRefused`, in one step with the change.
- Protect every other way to the same device: event streams, camera pictures, other routes, automations. `pins.protection(organizationId, entityId)` tells whether an entity is protected.
- Command records stay in `relayPinCommand`. Deleting an old one lets its request ID run again. Commands to open entities have no limit and leave a record each time, so limit those requests yourself and delete old records when they can no longer be repeated.

## Your own store

Implement `PinStore`. Every call saves before it returns, and reads see all earlier writes. These calls must be **one atomic step**:

| Call | In SQL |
| --- | --- |
| `saveProfile`, `saveCounter` with `rev` 1 | `INSERT … ON CONFLICT (slot) DO NOTHING`, true when a row was added |
| `saveProfile`, `saveCounter` with a higher `rev` | `UPDATE … WHERE slot = ? AND rev = ?` with the old `rev`, true when a row changed |
| `takeGrant` | In one transaction: `DELETE … WHERE slot = ?`, then insert `command` when it is given. True when both worked. If the command exists, undo the delete and return false |
| `addCommand` | `INSERT … ON CONFLICT (slot) DO NOTHING`, true when a row was added |

`slot` must be a primary key or have a unique index. Add indexes on the `expiresAt` of grants and on the `about` and `changedAt` of counters. Times need 64-bit numbers. Then run the contract against a new, empty store on the database you use in production:

```ts
import { checkPinStore } from '@kryptobaseddev/relay-ui/server/testing'
await checkPinStore(myStore) // throws at the first broken rule
```

Before the first PIN is set, checked or used, `createPins` makes a step fail half way and looks whether it was undone. If not, every call is refused with 503 `STORE_UNSAFE`, and the plugin logs why.

### better-sqlite3, and Drizzle on it

better-sqlite3 cannot wait inside a transaction, and the adapters of Better Auth do. With `drizzleAdapter` on better-sqlite3 the plugin's own tables are therefore refused, with `transaction` on or off. Give the plugin a store that does not wait. `examples/sqlite-store.mjs` is one, and it is in the package folder too. Copy it into your project and give it **a connection that nothing else uses**, best with a file of its own:

```ts
import { sqlitePinStore } from './sqlite-store.mjs'

relayPin({ store: sqlitePinStore(new Database('pins.db')), ... })     // better-sqlite3, also next to Drizzle
relayPin({ store: sqlitePinStore(new DatabaseSync('pins.db')), ... }) // node:sqlite
```

Do not give it the connection that Better Auth or your app uses. Better Auth keeps transactions open there. When one rolls back, and a refused sign-up is enough for that, the count of a wrong PIN would go with it. The store refuses to write while someone else's transaction is open, so on a shared connection PIN checks fail with an error at such moments. Prefer a separate file. In the same file, a PIN check that meets an open write of the same process stops the whole process for about 5 seconds and then fails. Add the PIN file to your backups. It also holds what was saved with `set-protection`: without it, an entity that starts open is open again.

If you write your own store, keep to the same rule: a saved count must never depend on someone else's transaction. `checkPinStore` cannot see this.

The store makes its own tables, `relay_pin_*`. The tests run `checkPinStore` on both drivers and on Drizzle.

## What a PIN does not protect against

- Someone who watches the PIN being entered, or guesses a birthday. Six or eight digits are better than four.
- A patient guesser. Three tries and a growing wait slow it down a lot. They do not make four digits strong. Look at the history.
- Members who enter wrong PINs on purpose. They lock themselves out first, and the history names them. Several together, or one with a lot of patience, can still make a PIN wait or switch it off. The owner can end that after a fresh sign-in.
- A screen with harmful code in it. That code sees the digits, and can send its own command once a person enters a PIN.
- Someone with your secret and your database, or with control over the server.
- The device itself, its own app, its buttons, or another route to it that you did not protect.
