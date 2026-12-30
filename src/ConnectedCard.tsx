import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GatewayAccess } from './GatewayAccess'
import { HubCard, type CardProps } from './Card'
import { layoutOf, protectsView, reduce, settles, validate, type Size, type Spec } from './catalog'
import { requestId } from './request-id'
import { assertSecurePage } from './secure-page'
import { TransportError, type Snapshot, type State, type Transport } from './transport'

export type ConnectedCardProps = {
  transport: Transport
  secure?: boolean
  access?: GatewayAccess
  entityId: string
  spec: Spec
  size: Size
  wire?: boolean
  inspect?: () => void
  artwork?: Record<string, string>
  /** Draw values only. Nothing can be pressed, and no command is sent. */
  readOnly?: boolean
} & Pick<CardProps, 'reading' | 'details' | 'fill'>

type Source = Pick<ConnectedCardProps, 'transport' | 'entityId' | 'spec' | 'secure' | 'access' | 'readOnly'>
type View = {
  source: Source
  snapshot?: Snapshot
  preview?: State
  saving: boolean
  error?: string
  gate?: {
    opening: boolean
    unlock?: () => Promise<void>
    hide: () => void
  }
  send: (action: string, args: State) => void
}

const useBrowserLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect

function connect(source: Source, render: (view: View) => void) {
  const { transport, entityId, spec, secure, access, readOnly } = source
  const controller = new AbortController()
  const { signal } = controller
  let unsubscribe: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: Snapshot | undefined
  let preview: State | undefined
  let saving = false
  let pending: AbortController | undefined
  // A card that draws itself must first say that it can handle a field that is not there.
  const gaps = { partial: !spec.render || !!spec.partialState }
  const gated = secure && protectsView(spec)
  const doc = typeof document === 'undefined' ? undefined : document
  let opening: AbortController | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  let until = 0

  function clearView() {
    clearTimeout(timer)
    clearTimeout(expiry)
    opening?.abort()
    pending?.abort()
    opening = pending = undefined
    current = preview = undefined
    saving = false
    until = 0
  }

  function hide() {
    if (signal.aborted) return
    clearView()
    display()
  }

  function visibility() {
    if (doc?.hidden || (until && Date.now() >= until)) hide()
  }

  async function unlock() {
    if (!access?.openView || signal.aborted || doc?.hidden || current || opening) return
    try { assertSecurePage() } catch (error) { return fail(error) }
    const attempt = new AbortController()
    opening = attempt
    display()
    try {
      const result = await access.openView(entityId, attempt.signal)
      if (attempt.signal.aborted) return
      opening = undefined
      if (!result || doc?.hidden) return hide()
      if (!Number.isSafeInteger(result.revision) || result.revision < 0 ||
          !Number.isFinite(Date.parse(result.at))) throw new Error('Invalid view snapshot.')
      // A camera command may refresh the visible data but never extends this deadline.
      until = Date.now() + 60_000
      expiry = setTimeout(hide, 60_000)
      receive(result)
    } catch (error) {
      if (!attempt.signal.aborted) fail(error)
    }
  }

  function close() {
    if (signal.aborted) return
    controller.abort()
    if (gated) {
      doc?.removeEventListener('visibilitychange', visibility)
      doc?.defaultView?.removeEventListener('pagehide', hide)
      clearView()
    } else {
      pending?.abort()
      clearTimeout(timer)
    }
    unsubscribe?.()
  }

  function fail(error: unknown) {
    if (signal.aborted) return
    close()
    const message = error instanceof TransportError && error.status === 409
      ? 'This device changed. Refresh and review before trying again.'
      : error instanceof TransportError && error.status === 504
      ? 'It is not known whether this worked. Look at the device before you try again.'
      : error instanceof Error ? error.message : 'Could not contact this device.'
    render({ source, snapshot: current, saving: false, error: message || 'Connection lost.', send: () => {} })
  }

  function display() {
    // Capture the revision the user actually saw, even if a newer update is queued in React.
    const snapshot = current
    render({
      source, snapshot, preview, saving,
      gate: gated ? { opening: !!opening, unlock: access?.openView ? unlock : undefined, hide } : undefined,
      send(action, args) {
        if (readOnly || signal.aborted || saving || !snapshot || (secure && !access)) return
        if (gated && (doc?.hidden || Date.now() >= until)) return hide()
        if (snapshot !== current) return fail(new TransportError(409, 'Stale view'))
        try {
          // The catalog reducer checks the allowed action, arguments and resulting state.
          const next = reduce(spec, snapshot.state, action, args, gaps)
          clearTimeout(timer)
          // A newer movement replaces the value that was not sent yet.
          if (settles(spec, action)) {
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
      validate(spec, snap.state, gaps) // A field the device did not report shows as Unknown.
      // A newer authoritative revision supersedes a pending secure prompt.
      // An acknowledgment can arrive over the subscription before the HTTP reply.
      if (pending) {
        pending.abort()
        pending = undefined
        saving = false
        preview = undefined
      }
      current = snap
      if (preview && !saving) return fail(new TransportError(409, 'Draft superseded'))
      preview = undefined
      display()
    } catch (error) { fail(error) }
  }

  async function commit(base: Snapshot, action: string, args: State) {
    if (signal.aborted || saving) return
    if (gated && (doc?.hidden || Date.now() >= until)) return hide()
    if (base !== current) return fail(new TransportError(409, 'Draft superseded'))
    if (secure && !access) return fail(new Error('Protected writes require a gateway.'))
    if (secure) try { assertSecurePage() } catch (error) { return fail(error) }
    const request = secure ? new AbortController() : undefined
    pending = request
    saving = true
    display()
    try {
      const command = { action, args, expectedRevision: base.revision, requestId: requestId() }
      const ack = secure
        ? await access!.send(entityId, command, request!.signal)
        : await transport.send(entityId, command, signal)
      if (signal.aborted || request?.signal.aborted) return
      if (gated && (doc?.hidden || Date.now() >= until)) return hide()
      pending = undefined
      if (ack === null) {
        saving = false
        preview = undefined
        display()
        return
      }
      if (ack.revision <= base.revision) throw new Error('Missing revision for the accepted change.')
      saving = false
      preview = undefined
      // A subscription may already have delivered the acknowledgment or a newer revision.
      if (current && current.revision >= ack.revision) display()
      else receive(ack)
    } catch (error) {
      if (!request?.signal.aborted) fail(error)
    }
  }

  if (gated) {
    // Never start an unprotected subscription or retrieve hidden values ahead of approval.
    doc?.addEventListener('visibilitychange', visibility)
    doc?.defaultView?.addEventListener('pagehide', hide)
    display()
    return close
  }
  try {
    // Both supplied transports deliver an initial snapshot, including on reconnect.
    unsubscribe = transport.subscribe(entityId, receive, fail)
    if (signal.aborted) unsubscribe() // Initial delivery may have failed synchronously.
  } catch (error) { fail(error) }
  return close
}

/** Bind one catalog card to a device. Keep the transport and spec stable across renders. */
export function ConnectedCard({ transport, entityId, spec, size, wire, inspect, artwork, secure, access, readOnly, reading, details, fill }: ConnectedCardProps) {
  const [attempt, retry] = useState(0)
  const source = useMemo(() => ({ transport, entityId, spec, secure, access, readOnly }), [transport, entityId, spec, secure, access, readOnly, attempt])
  const [view, setView] = useState<View>()
  useEffect(() => connect(source, setView), [source])

  // Saving makes the card inert, which drops keyboard focus. Give it back to the same control.
  const root = useRef<HTMLDivElement>(null)
  const held = useRef(-1)
  const wasWorking = useRef(false)
  const pressed = useRef<Element | null>(null)
  const working = !!view?.saving || !!view?.gate?.opening
  const controls = () => [...(root.current?.querySelectorAll<HTMLElement>('button,input,select,[tabindex]') ?? [])]
  useBrowserLayoutEffect(() => {
    // A preview comes first. Wait until saving has started and ended.
    if (working) { wasWorking.current = true; return }
    if (!wasWorking.current) return
    wasWorking.current = false
    if (held.current < 0) return
    const list = controls(), target = list[held.current] ?? list[0]
    held.current = -1
    if (!document.activeElement || document.activeElement === document.body) target?.focus({ preventScroll: true })
  })
  // Safari does not focus a button that is pressed, so note the pressed control as well.
  const note = (e: { target: EventTarget }) => { pressed.current = (e.target as Element).closest('button,input,select,[tabindex]') }
  const remember = () => {
    const list = controls(), at = list.indexOf(document.activeElement as HTMLElement)
    held.current = at < 0 ? list.indexOf(pressed.current as HTMLElement) : at
  }

  const box = fill ? 'filled' : undefined
  if (view?.source !== source || (!view.snapshot && !view.error && !view.gate)) {
    return <div role="status">Loading {spec.label}…</div>
  }
  const { snapshot, preview, saving, error, send, gate } = view
  if (gate && !snapshot) {
    return <div ref={root} className={box} onClickCapture={note}><article className={'card ' + size + (fill ? ' fill' : '')} aria-label={spec.label + ' protected'} aria-busy={gate.opening}>
      <strong>{spec.label}</strong>
      {gate.unlock
        ? <button type="button" className="btn" aria-label={'Unlock view, ' + spec.label} disabled={gate.opening} onClick={() => { remember(); void gate.unlock?.() }}>
            {gate.opening ? 'Authorizing…' : 'Unlock view'}
          </button>
        : <span role="status">Protected view unavailable.</span>}
    </article></div>
  }
  const ungated = secure && !access && !readOnly // A card that sends nothing needs no gateway to be read.
  // A confirmation belongs to one specific revision. Reset it if the device changes.
  const resetOnUpdate = ['lock', 'alarm', 'number'].includes(layoutOf(spec))
  return <div ref={root} className={box} onClickCapture={note} aria-busy={saving}>
    {snapshot && <div>
      <HubCard readOnly={readOnly} pinGuarded={secure} key={resetOnUpdate ? snapshot.revision : spec.id}
        spec={spec} size={size} state={preview ?? snapshot.state}
        send={(action, args) => { remember(); send(action, args) }} wire={wire} artwork={artwork}
        paused={saving || !!error || ungated} fill={fill} details={details} inspect={gate ? undefined : inspect}
        reading={reading && error ? { ...reading, status: 'unknown' } : reading} />
    </div>}
    {gate && <div className="spread">
      <small>Private snapshot · 60 seconds</small>
      <button type="button" className="btn" onClick={gate.hide}>Hide now</button>
    </div>}
    {error ? <div role="alert">
      <p>{snapshot ? 'Last known state. ' : ''}{error}</p>
      <button type="button" className="btn" onClick={() => retry(n => n + 1)}>Reconnect</button>
    </div> : <div role="status">{ungated ? 'Protected writes require a gateway.' : saving ? (secure ? 'Authorizing…' : 'Saving…') : preview ? 'Preview' : ''}</div>}
  </div>
}
