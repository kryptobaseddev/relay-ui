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
  "state": { "on": true, "brightness": 64, "color": "#ffbd60", "color": "#ffbd60" }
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
import './src/base.css'
import './src/card.css'
import { ConnectedCard } from './src/ConnectedCard'
import { lookup } from './src/catalog'
import { HttpTransport } from './src/transport'

const gateway = new HttpTransport('/api', { credentials: 'same-origin' })

export function KitchenLight() {
  return <ConnectedCard transport={gateway} entityId="light.kitchen"
    spec={lookup.light} size="Medium" />
}
```

To exercise the same component offline, import `MemoryTransport` and the catalog's `seed` and `reduce`. Use `new MemoryTransport(seed, reduce)` and `entityId="light"`. The sample reducer indexes by card type. For custom IDs in memory, seed a state per device and map the ID to its card type in the reducer.

`ConnectedCard` subscribes on mount, validates incoming fields with `validate` and checks outgoing intents with the catalog reducer. A custom transport must deliver its current snapshot on subscribe and enforce the revision check on writes. A new device, transport or spec resets the view and cancels unfinished work. Keep the same spec object for the same device.

Dial, slider and color changes preview locally for 250 ms after the last input. A newer interaction replaces an unsent preview. A revision change during that interval cancels the preview. While a command is pending, controls are unavailable. A failed write, invalid reading or subscription error stops the connection and marks any displayed data as last known. **Reconnect** fetches fresh state without repeating the command. The wrapper requires a secure browser context for `crypto.randomUUID()` and uses the browser's `inert` attribute. Add an application timeout or connection watchdog for gateways that can stall. The standalone catalog uses its own simulator for inspection and command tracing.

## Lower-level client example

```ts
import { HttpTransport } from './src/transport'
import type { Snapshot, Transport } from './src/transport'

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
        requestId: crypto.randomUUID(),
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
| Conflict | On 409, read the latest snapshot and ask the user to review the change before submitting again. |
| Offline or invalid response | Keep the last good value with a stale indicator. Disable sensitive actions. Inspect the error before offering a retry. |
| Access denied or missing | On 401, 403 or 404, stop interaction and resolve access or configuration before resubscribing. |
| Unmount or entity change | Unsubscribe and abort outstanding reads or writes. Aborting a request cannot undo an action the gateway already accepted. |

## Adapter limits

**Memory.** Construct with a map of initial states and a pure synchronous reducer returning a complete state. Revisions start at zero. `peek(id)` returns a defensive copy. `push(id, state)` injects a complete replacement or seeds a new entity. Subscribers receive the current snapshot synchronously, then each accepted change. Each entity caches its last 128 successful command receipts. Reloading clears all state. The demo has no device access or durable storage.

**HTTP.** The constructor takes a base URL, optional fetch settings (including headers) and a poll interval in milliseconds. Each subscription reads immediately and polls five seconds after each completed read by default. It emits newer revisions only. Transient failures call the error handler and polling continues. A 401, 403 or 404 ends the poll. Call `read` to explicitly recheck freshness after an outage with no revision change. The adapter has no automatic write retries or application timeout. Successful responses must contain JSON. Non-success statuses throw `TransportError` with a numeric `status`. Invalid envelopes throw `TypeError`. Network, JSON parsing and abort failures propagate.

**Scale.** Share one subscription per entity among all card sizes and views. For large installations, supply a `Transport` with a multiplexed event stream and reconnect logic behind the same interface. Retain a current snapshot and bound chart histories. Keep vendor credentials and device authorization in the gateway. Serve the client over HTTPS with the host application's session and request protections.
