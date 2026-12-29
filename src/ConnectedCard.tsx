import { useEffect, useMemo, useState } from 'react'
import { HubCard } from './Card'
import { reduce, validate, type Size, type Spec } from './catalog'
import { TransportError, type Snapshot, type State, type Transport } from './transport'

export type ConnectedCardProps = {
  transport: Transport
  entityId: string
  spec: Spec
  size: Size
  wire?: boolean
  inspect?: () => void
}

type Source = Pick<ConnectedCardProps, 'transport' | 'entityId' | 'spec'>
type View = {
  source: Source
  snapshot?: Snapshot
  preview?: State
  saving: boolean
  error?: string
  send: (action: string, args: State) => void
}

// Continuous controls stage one unsent value. A newer interaction replaces it.
const continuous = new Set(['setBrightness', 'setColor', 'setTemperature', 'setVolume', 'setPosition', 'seek', 'setTarget'])

function connect(source: Source, render: (view: View) => void) {
  const { transport, entityId, spec } = source
  const controller = new AbortController()
  const { signal } = controller
  let unsubscribe: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: Snapshot | undefined
  let preview: State | undefined
  let saving = false

  function close() {
    if (signal.aborted) return
    controller.abort()
    clearTimeout(timer)
    unsubscribe?.()
  }

  function fail(error: unknown) {
    if (signal.aborted) return
    close()
    const message = error instanceof TransportError && error.status === 409
      ? 'This device changed. Refresh and review before trying again.'
      : error instanceof Error ? error.message : 'Could not contact this device.'
    render({ source, snapshot: current, saving: false, error: message || 'Connection lost.', send: () => {} })
  }

  function display() {
    // Capture the revision the user actually saw, even if a newer update is queued in React.
    const snapshot = current
    render({
      source, snapshot, preview, saving,
      send(action, args) {
        if (signal.aborted || saving || !snapshot) return
        if (snapshot !== current) return fail(new TransportError(409, 'Stale view'))
        try {
          // The catalog reducer checks the allowed action, arguments and resulting state.
          const next = reduce(spec.id, snapshot.state, action, args)
          clearTimeout(timer)
          if (continuous.has(action)) {
            preview = next
            display()
            timer = setTimeout(() => void commit(snapshot, action, args), 250)
          } else {
            void commit(snapshot, action, args)
          }
        } catch (error) { fail(error) }
      },
    })
  }

  function receive(snap: Snapshot) {
    if (signal.aborted || (current && snap.revision <= current.revision)) return
    try {
      validate(spec, snap.state)
      current = snap
      if (preview && !saving) return fail(new TransportError(409, 'Draft superseded'))
      preview = undefined
      display()
    } catch (error) { fail(error) }
  }

  async function commit(base: Snapshot, action: string, args: State) {
    if (signal.aborted || saving) return
    if (base !== current) return fail(new TransportError(409, 'Draft superseded'))
    saving = true
    display()
    try {
      const ack = await transport.send(entityId, {
        action, args, expectedRevision: base.revision, requestId: crypto.randomUUID(),
      }, signal)
      if (signal.aborted) return
      if (ack.revision <= base.revision) throw new Error('Missing revision for the accepted change.')
      saving = false
      preview = undefined
      // A subscription may already have delivered the acknowledgment or a newer revision.
      if (current && current.revision >= ack.revision) display()
      else receive(ack)
    } catch (error) { fail(error) }
  }

  try {
    // Both supplied transports deliver an initial snapshot, including on reconnect.
    unsubscribe = transport.subscribe(entityId, receive, fail)
    if (signal.aborted) unsubscribe() // Initial delivery may have failed synchronously.
  } catch (error) { fail(error) }
  return close
}

/** Bind one catalog card to a device. Keep the transport and spec stable across renders. */
export function ConnectedCard({ transport, entityId, spec, size, wire, inspect }: ConnectedCardProps) {
  const [attempt, retry] = useState(0)
  const source = useMemo(() => ({ transport, entityId, spec }), [transport, entityId, spec, attempt])
  const [view, setView] = useState<View>()
  useEffect(() => connect(source, setView), [source])

  if (view?.source !== source || (!view.snapshot && !view.error)) {
    return <div role="status">Loading {spec.label}…</div>
  }
  const { snapshot, preview, saving, error, send } = view
  // A confirmation belongs to one specific revision. Reset it if the device changes.
  const resetOnUpdate = spec.id === 'lock' || spec.id === 'alarm' || spec.id === 'number'
  return <div aria-busy={saving}>
    {snapshot && <div inert={saving || !!error}>
      <HubCard key={resetOnUpdate ? snapshot.revision : spec.id}
        spec={spec} size={size} state={preview ?? snapshot.state}
        send={send} wire={wire} inspect={inspect} />
    </div>}
    {error ? <div role="alert">
      <p>{snapshot ? 'Last known state. ' : ''}{error}</p>
      <button type="button" className="btn" onClick={() => retry(n => n + 1)}>Reconnect</button>
    </div> : <div role="status">{saving ? 'Saving…' : preview ? 'Preview' : ''}</div>}
  </div>
}
