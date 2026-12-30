# Connecting a card

The gallery runs on synthetic data. A card reads a complete entity snapshot, then sends intent through a `Transport`. Use `MemoryTransport` for design reviews and tests. Point `HttpTransport` at your own gateway when integrating. The HTTP contract below is a proposed interface for that gateway. Vendor APIs need adapters.

## Wire format

Both methods return the latest accepted **full snapshot** as JSON. The base URL is a path prefix such as `/api`. The adapter encodes each entity ID as one URL segment.

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `{baseURL}/entities/{id}` | None | Snapshot |
| POST | `{baseURL}/entities/{id}/commands` | Command | Snapshot |

The dimmable light card might receive this snapshot.

```json
{
  "revision": 7,
  "at": "2026-08-01T15:00:00.000Z",
  "state": { "on": true, "brightness": 64, "color": "#ffbd60" }
}
```

A committed change to 80% might issue this command.

```json
{
  "action": "setBrightness",
  "args": { "brightness": 80 },
  "expectedRevision": 7,
  "requestId": "2c6fa7b6-8da0-4402-a69f-77c52d63b36b"
}
```

Use each card's declared action names, fields and units.

- `revision` is a nonnegative safe integer that increases with every accepted change to that entity, including unsolicited sensor updates. Keep revisions monotonic across gateway restarts. Use a UTC ISO 8601 timestamp for `at`.
- `state` and `args` are flat objects of strings, booleans, finite numbers or arrays of finite numbers. Use `{}` for an action without arguments. Map nested vendor data into these fields at the adapter boundary. Deliver media references as strings.
- Both transports validate the envelope and value shapes. The gateway must validate action names, fields, ranges, enum values, units and permissions per entity. Enforce read-only cards on the gateway too.
- Generate one unique `requestId` per intended change. For a retry after an uncertain outcome, use the identical command. Check for a prior receipt **before** checking the revision. Return the original snapshot for the same request and reject ID reuse with different content. Atomically reject stale revisions with HTTP 409. Apply the command, store its receipt and advance the revision together.

## Connect a React card

Load the kit's card styles and include its assets. Use a stable transport instance across renders and select a spec from the catalog. The device identifier is independent of the card type.

```tsx
import '@kryptobaseddev/relay-ui/styles.css'
import { ConnectedCard, RelayRoot } from '@kryptobaseddev/relay-ui'
import { lookup } from '@kryptobaseddev/relay-ui'
import { HttpTransport } from '@kryptobaseddev/relay-ui'

const gateway = new HttpTransport('/api', { credentials: 'same-origin' })

export function KitchenLight() {
  return <RelayRoot><ConnectedCard transport={gateway} entityId="light.kitchen"
    spec={lookup.light} size="Medium" /></RelayRoot>
}
```

To exercise the same component offline, import `MemoryTransport` and the catalog's `seed` and `reduce`. Use `new MemoryTransport(seed, reduce)` and `entityId="light"`. The sample reducer indexes by card type. For custom IDs in memory, seed a state per device and map the ID to its card type in the reducer.

`ConnectedCard` subscribes on mount, validates incoming fields with `validate` and checks outgoing intents with the catalog reducer. A custom transport must deliver its current snapshot on subscribe and enforce the revision check on writes. A new device, transport or spec resets the view and cancels unfinished work. Keep the same spec object for the same device.

Dial, slider and color changes preview locally for 250 ms after the last input. A newer interaction replaces an unsent preview. A revision change during that interval cancels the preview. While a command is pending, controls are unavailable. A failed write, invalid reading or subscription error stops the connection and marks any displayed data as last known. **Reconnect** fetches fresh state without repeating the command. Request IDs also work on a plain HTTP home address: `requestId()` uses `crypto.randomUUID()` where the browser has it and `crypto.getRandomValues()` where it does not. Without either, the card shows an error and sends nothing. A `secure` card needs a page over HTTPS or on localhost: on plain HTTP it shows no keypad, calls no access adapter and says that PINs need HTTPS. The wrapper uses the browser's `inert` attribute. Add an application timeout or connection watchdog for gateways that can stall. The standalone catalog uses its own simulator for inspection and command tracing.

## Require a PIN for connected cards

The gallery uses local mock profiles. A connected card uses a separate gateway for verification. This kit includes a client adapter and an example protocol. The server half is in [SERVER.md](SERVER.md), or write your own from the contract below. You provide the signed-in session and the device integration.

Mount one `PinHost` at the application root. Load the shared styles and create a stable access adapter for the signed-in session. The profile list contains display metadata only. Refresh it from the gateway when users, PIN lengths or lockouts change. Filter out disabled or unauthorized users on the server.

```tsx
import '@kryptobaseddev/relay-ui/styles.css'
import { ConnectedCard } from '@kryptobaseddev/relay-ui'
import { lookup } from '@kryptobaseddev/relay-ui'
import { HttpTransport } from '@kryptobaseddev/relay-ui'
import { HttpGatewayAccess } from '@kryptobaseddev/relay-ui'
import { PinHost, RelayRoot, gatewayPrompt, type Profile } from '@kryptobaseddev/relay-ui'

const api = 'https://hub.example/api' // Replace with your own gateway.
const transport = new HttpTransport(api)

export function bindDoor(listProfiles: () => Profile[]) {
  const ask = gatewayPrompt(listProfiles, (_id, command) =>
    command.args.locked ? 'Lock front door' : 'Unlock front door'
  )
  const access = new HttpGatewayAccess(api, ask)
  return function EntryPanel() {
    return <RelayRoot>
      <PinHost />
      <ConnectedCard spec={lookup.lock} entityId="entry.front"
        transport={transport} secure access={access} size="Medium" />
    </RelayRoot>
  }
}
```

Call `bindDoor` once when creating this example panel. A hub containing many cards should mount the host once above them and share the adapter. The second argument to `gatewayPrompt` should identify the actual action and target, such as arming away, disarming or changing a setpoint to 72 °F. Do not include credentials in labels. The page must be a secure context (HTTPS or localhost), or every PIN request is refused. Preferably serve the app and gateway on the same HTTPS origin. Pass the same authenticated fetch options to both adapters. Configure request protections on the gateway, including origin checks and CSRF defenses for cookie-based sessions.

**Write behavior.** All actions on a `secure` connected card use the supplied `GatewayAccess`. Each committed change requires its own authorization. Without an access adapter, protected controls are disabled. Writable cards other than the camera continue to subscribe for their visible telemetry. A newer revision or unmount cancels a pending prompt. If the user cancels, the wrapper discards the draft and keeps the last authoritative state. A grant accepted by the keypad means that the command can be submitted. The updated entity snapshot confirms the actual device change.

**Read behavior.** All 19 read-only cards and the camera use a separate view gate when `secure` is enabled. No initial snapshot, polling or ordinary subscription starts. **Unlock view** requests one snapshot after verification. The card drops that snapshot after 60 seconds, when the page is hidden, when the component unmounts, or when the user chooses **Hide now**. The adapter must implement `openView` to make this button available. A camera privacy change still requires a fresh write grant and does not extend the viewing window. The protected card omits the external inspection shortcut.

For a camera prompt, handle both the view action and the privacy command.

```tsx
const ask = gatewayPrompt(listProfiles, (_id, command) => {
  if (command.action === 'readSnapshot') return 'Unlock camera view'
  return command.args.privacy ? 'Enable camera privacy' : 'Disable camera privacy'
})
```

Restrict the read endpoint, event streams, independent inspector routes and camera frame URLs at the gateway. A frame path supplied to the card must require an authorized, short-lived session as well. The image element does not carry the grant header. Prevent caching protected responses and ensure revocation removes active viewers. The local display timeout alone cannot revoke delivered data.

### Single-use grant exchange

| Step | Client request | Expected response |
| --- | --- | --- |
| Check | `POST /api/entities/{id}/grants` with JSON `{ userId, pin, command }` | HTTP 200 and `{ grant }` for an approved intent |
| Denied | Same check, with the selected profile and entered digits | HTTP 403 and `{ remaining, lockedUntil }` |
| Locked | Same check during a cooldown | HTTP 429 and `{ remaining: 0, lockedUntil }` |
| Commit write | `POST /api/entities/{id}/commands` with just the original command and the `X-Relay-Grant` header | Full snapshot on success, HTTP 409 if the revision changed |
| Read once | `GET /api/entities/{id}` with the `X-Relay-Grant` header | Full snapshot on success |

A protected read checks a reserved intent with `action: "readSnapshot"`, `args: {}`, `expectedRevision: 0` and a fresh request ID. Zero is a placeholder because the client has no revision before its first protected read. Bind this grant to one GET on that entity. Reject this action on the write endpoint. A write grant must never authorize a read or vice versa.

The check takes a 4-, 6- or 8-digit **string** to preserve leading zeros. The proposed grant is an opaque ASCII token without spaces. The remaining count and lockout deadline are nonnegative integers. Use Unix milliseconds for the deadline and zero when no cooldown applies. For writes, the request ID and expected revision are identical across the grant and command steps. The adapter disables caching and redirects. It does not reuse a grant or add a PIN to device commands.

- Authenticate the session, validate the selected user and intended action, and enforce authorization for the actual entity on every request. Client properties, user IDs and profile names cannot establish identity on their own. The server determines which operations require a grant. Refuse direct command requests that omit a required grant.
- Enforce retry limits and timeouts on the server across browsers, sessions and devices. Protect profile creation, PIN changes, user deactivation and configuration changes with separate owner checks. Keep PIN verification data and device credentials under server control.
- Bind the grant to the verified principal and session, entity, action, arguments, expected revision and request ID. Use a short expiry, check permissions again at commit and consume the grant atomically with the authorized write. A changed intent or stale revision requires review. If the reply is lost, refresh state before retrying and ensure the gateway never executes the same accepted request twice.
- Record the authenticated actor ID, action, entity, time, result and request ID. Distinguish a successful verification from an accepted command. Exclude PINs, grant tokens, request bodies for the check route and authorization headers from traces, logs, errors and exports. Use sanitized responses with `Cache-Control: no-store`.

A custom `GatewayAccess.send(entityId, command, signal)` can replace this protocol for a different backend. Implement `GatewayAccess.openView(entityId, signal)` for protected read-only cards and cameras. Return the accepted snapshot, resolve to `null` on cancellation, or reject with a sanitized error. Honor the abort signal throughout authorization. Aborting a client request does not reverse an already accepted command.

## Lower-level client example

```ts
import { HttpTransport, requestId } from '@kryptobaseddev/relay-ui'
import type { Snapshot, Transport } from '@kryptobaseddev/relay-ui'

const transport: Transport = new HttpTransport('/api', { credentials: 'same-origin' })

function watchDimmer(id: string, render: (s: Snapshot) => void, fail: (err: Error) => void) {
  let latest: Snapshot | undefined
  const controller = new AbortController()
  const accept = (snap: Snapshot) => {
    if (!controller.signal.aborted && (!latest || snap.revision > latest.revision)) {
      latest = snap
      render(snap)
    }
  }
  const stop = transport.subscribe(id, accept, fail)
  return {
    async commit(brightness: number) {
      if (!latest || controller.signal.aborted) throw new Error('Dimmer unavailable')
      const command = {
        action: 'setBrightness',
        args: { brightness },
        expectedRevision: latest.revision,
        requestId: requestId(),
      }
      accept(await transport.send(id, command, controller.signal))
    },
    dispose() { stop(); controller.abort() },
  }
}
```

Create the subscription when the entity mounts. In React, return the cleanup function from an effect keyed by transport and entity ID. Handle a rejected `commit` in the event handler. For a slider or dial, preview changes locally and commit after a brief pause.

## Lifecycle and failure handling

| Situation | Recommended card behavior |
| --- | --- |
| First load | Keep controls disabled until a valid snapshot arrives. |
| Ready | Display accepted state. Ignore older revisions, even if a late POST response arrives after a newer poll. |
| Saving | Show a pending indication and prevent duplicate submissions. |
| Unknown outcome | On 504 the card asks the person to look at the device before trying again. Send 504 when you cannot tell whether the device obeyed. |
| Conflict | On 409, read the latest snapshot and ask the user to review the change before submitting again. |
| Offline or invalid response | Keep the last good value with a stale indicator. Disable sensitive actions. Inspect the error before offering a retry. |
| Access denied or missing | On 401, 403 or 404, stop interaction and resolve access or configuration before resubscribing. |
| Unmount or entity change | Unsubscribe and abort outstanding reads or writes. Aborting a request cannot undo an action the gateway already accepted. |

## Adapter limits

**Memory.** Construct with a map of initial states and a pure synchronous reducer returning a complete state. Revisions start at zero. `peek(id)` returns a defensive copy. `push(id, state)` injects a complete replacement or seeds a new entity. Subscribers receive the current snapshot synchronously, then each accepted change. Each entity caches its last 128 successful command receipts. Reloading clears all state. The demo has no device access or durable storage.

**HTTP.** The constructor takes a base URL, optional fetch settings (including headers) and a poll interval in milliseconds. Each subscription reads immediately and polls five seconds after each completed read by default. It emits newer revisions only. Transient failures call the error handler and polling continues. A 401, 403 or 404 ends the poll. Call `read` to explicitly recheck freshness after an outage with no revision change. The adapter has no automatic write retries or application timeout. Successful responses must contain JSON. Non-success statuses throw `TransportError` with a numeric `status`. Invalid envelopes throw `TypeError`. Network, JSON parsing and abort failures propagate.

**Scale.** Share one subscription per entity among all card sizes and views. For large installations, supply a `Transport` with a multiplexed event stream and reconnect logic behind the same interface. Retain a current snapshot and bound chart histories. Keep vendor credentials and device authorization in the gateway. Serve the client over HTTPS with the host application's session and request protections.
