import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { HttpGatewayAccess } from './src/GatewayAccess.ts'
import { MemoryTransport } from './src/transport.ts'
import { lookup, reduce, seed } from './src/catalog.ts'

const base = 'https://hub.example/api'
const entity = 'entry/lock'
const cmd = { action: 'setLocked', args: { locked: false }, expectedRevision: 7, requestId: 'request-1' }
const ack = { revision: 8, at: new Date().toISOString(), state: { ...seed.lock, locked: false } }
const fresh = () => new AbortController().signal
const original = globalThis.fetch
const calls = []
const replies = []
const send = (ask, signal = fresh()) => new HttpGatewayAccess(base + '/', ask, {
  headers: { 'X-Session': 'fixture', 'X-Relay-Grant': 'stale' },
}).send(entity, cmd, signal)

globalThis.fetch = async (url, init) => {
  assert.equal(init.method, 'POST')
  assert.equal(init.cache, 'no-store')
  assert.equal(init.redirect, 'error')
  assert.equal(init.headers.get('X-Session'), 'fixture')
  const grant = init.headers.get('X-Relay-Grant')
  const body = JSON.parse(init.body)
  if (url === base + '/entities/entry%2Flock/grants') {
    assert.equal(grant, null)
    assert.deepEqual(body.command, cmd)
    assert.equal(body.userId, 'demo')
    assert.equal(typeof body.pin, 'string')
    assert.ok(body.pin.startsWith('0'))
    calls.push('verify')
  } else {
    assert.equal(url, base + '/entities/entry%2Flock/commands')
    assert.equal(grant, 'ephemeral-grant')
    assert.deepEqual(body, cmd)
    calls.push('command')
  }
  return replies.shift()
}
try {
  assert.throws(() => new HttpGatewayAccess('http://hub.example/api', async () => {}), /HTTPS/)
  assert.equal(await send(async () => true), null)
  await assert.rejects(send(async p => { await p.verify('demo', 'short') }), /full PIN/)
  assert.equal(calls.length, 0)

  const until = Date.now() + 30000
  replies.push(Response.json({ remaining: 1, lockedUntil: 0 }, { status: 403 }))
  replies.push(Response.json({ remaining: 0, lockedUntil: until }, { status: 429 }))
  assert.equal(await send(async p => {
    const denied = await p.verify('demo', '0123')
    assert.equal(denied.ok, false)
    assert.equal(denied.remaining, 1)
    const locked = await p.verify('demo', '012345')
    assert.equal(locked.ok, false)
    assert.equal(locked.lockedUntil, until)
  }), null)
  assert.deepEqual(calls.splice(0), ['verify', 'verify'])

  replies.push(Response.json({ grant: 'ephemeral-grant' }), Response.json(ack))
  let stale
  assert.deepEqual(await send(async p => {
    stale = p.verify
    p.command.args.locked = true
    const waiting = p.verify('demo', '01234567')
    await assert.rejects(p.verify('demo', '0123'), /already/)
    const accepted = await waiting
    assert.equal(accepted.ok, true)
    assert.equal(Object.hasOwn(accepted, 'grant'), false)
    await assert.rejects(p.verify('demo', '0123'), /already/)
  }), ack)
  assert.deepEqual(calls.splice(0), ['verify', 'command'])
  await assert.rejects(stale('demo', '0123'), { name: 'AbortError' })
  assert.equal(await send(async () => {}), null)
  assert.equal(calls.length, 0)

  replies.push(Response.json({ grant: 'ephemeral-grant' }))
  assert.equal(await send(async p => { await p.verify('demo', '0123'); return false }), null)
  const abort = new AbortController()
  replies.push(Response.json({ grant: 'ephemeral-grant' }))
  await assert.rejects(send(async p => {
    await p.verify('demo', '0123')
    abort.abort()
  }, abort.signal), { name: 'AbortError' })
  replies.push(Response.json({ grant: '' }))
  await assert.rejects(send(async p => { await p.verify('demo', '0123') }), /unavailable/)
  replies.push(new Response('Unexpected response body'))
  await assert.rejects(send(async p => { await p.verify('demo', '0123') }), /unavailable/)
  assert.deepEqual(calls.splice(0), Array(4).fill('verify'))
  replies.push(Response.json({ grant: 'ephemeral-grant' }), new Response(null, { status: 409 }))
  await assert.rejects(send(async p => { await p.verify('demo', '0123') }), { status: 409 })
  assert.deepEqual(calls, ['verify', 'command'])
  assert.equal(replies.length, 0)
} finally {
  globalThis.fetch = original
}

// Exercise the internal subscription/command lifecycle without mounting a DOM.
const source = await readFile('src/ConnectedCard.tsx', 'utf8')
const bundle = await build({
  stdin: { contents: source + '\nexport {connect}', resolveDir: process.cwd() + '/src', loader: 'tsx' },
  write: false, bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic',
  loader: { '.svg': 'dataurl', '.jpg': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"' },
})
const { connect } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const transport = new MemoryTransport(seed, reduce)
const setup = { entityId: 'lock', spec: lookup.lock, transport, secure: true }
let view
const render = next => { view = next }
const change = () => view.send('setLocked', { locked: false })
let stop = connect(setup, render)
change()
assert.equal(transport.peek('lock').revision, 0)
assert.equal(view.saving, false)
stop()
let requests = 0
const cancel = { send: async () => { requests++; return null } }
stop = connect({ ...setup, access: cancel }, render)
change()
change()
await Promise.resolve()
assert.equal(requests, 1)
assert.equal(view.saving, false)
assert.equal(transport.peek('lock').revision, 0)
stop()
let pending
const hold = { send: (id, command, signal) => new Promise(resolve => {
  pending = { id, command, signal, resolve }
}) }
stop = connect({ ...setup, access: hold }, render)
change()
assert.equal(view.saving, true)
assert.equal(pending.command.expectedRevision, 0)
transport.push('lock', seed.lock)
assert.equal(pending.signal.aborted, true)
pending.resolve(ack)
await Promise.resolve()
assert.equal(view.snapshot.revision, 1)
assert.equal(view.saving, false)
change()
assert.equal(pending.command.expectedRevision, 1)
stop()
assert.equal(pending.signal.aborted, true)
pending.resolve(ack)
await Promise.resolve()
stop = connect({ ...setup, access: { send: async () => ack } }, render)
change()
await Promise.resolve()
assert.equal(view.snapshot.revision, 8)
assert.equal(view.snapshot.state.locked, false)
assert.equal(transport.peek('lock').revision, 1)
stop()
stop = connect({ ...setup, secure: false }, render)
change()
await Promise.resolve()
assert.equal(transport.peek('lock').revision, 2)
stop()

// A page without HTTPS can be changed on its way, so nobody may type a PIN there. An app's own access is refused as well.
{
  let asked = 0
  const touch = async () => { asked++; return null }
  const own = { send: touch, openView: touch }
  const wait = () => new Promise(done => setTimeout(done, 300))
  globalThis.isSecureContext = false
  globalThis.fetch = touch
  try {
    const client = new HttpGatewayAccess(base, touch)
    await assert.rejects(client.send(entity, cmd, fresh()), /PINs need HTTPS.*Nothing was sent/)
    await assert.rejects(client.openView(entity, fresh()), /PINs need HTTPS.*Nothing was sent/)
    for (const access of [own, client]) {
      stop = connect({ ...setup, access }, render)
      change()
      await wait()
      assert.match(view.error, /PINs need HTTPS/)
      stop = connect({ transport, secure: true, entityId: 'light', spec: lookup.light, access }, render)
      view.send('setBrightness', { brightness: 30 })
      await wait()
      assert.match(view.error, /PINs need HTTPS/)
      stop = connect({ transport, secure: true, entityId: 'camera', spec: lookup.camera, access }, render)
      await view.gate.unlock()
      assert.match(view.error, /PINs need HTTPS/)
    }
    assert.equal(asked, 0)
    const { revision } = transport.peek('lock')
    stop = connect({ ...setup, secure: false }, render)
    view.send('setLocked', { locked: true })
    await Promise.resolve()
    assert.equal(transport.peek('lock').revision, revision + 1, 'a card without secure still works')
    stop()
  } finally {
    delete globalThis.isSecureContext
    globalThis.fetch = original
  }
}

// Gaps: built-in layouts say Unknown. A card with its own render has to say that it can.
{
  const gaps = new MemoryTransport({ mine: { on: false } }, reduce)
  const mine = { ...lookup.toggle, id: 'mine', render: ({ state }) => ({ glance: '', main: state.channel.length }) }
  const at = spec => { stop = connect({ entityId: 'mine', transport: gaps, spec }, render); stop(); return view }
  assert.match(at(mine).error, /Invalid channel/)
  assert.equal(at(mine).snapshot, undefined, 'render is never called with a gap')
  assert.equal(at({ ...mine, partialState: true }).snapshot.state.on, false)
  assert.equal(at({ ...mine, render: undefined, layout: 'toggle' }).snapshot.state.on, false)
}
console.log('Gateway grants, cancellation, cooldown responses, protected writes and revision checks passed.')

// A view grant authorizes exactly one GET. The PIN and grant stay out of the URL.
const viewHTTP = []
globalThis.fetch = async (url, init) => {
  viewHTTP.push(init.method)
  if (init.method === 'POST') {
    assert.equal(url, base + '/entities/porch%2F1/grants')
    assert.equal(init.headers.has('X-Relay-Grant'), false)
    const { command } = JSON.parse(init.body)
    assert.equal(command.action, 'readSnapshot')
    assert.equal(command.expectedRevision, 0)
    assert.deepEqual(command.args, {})
    assert.ok(command.requestId)
    return Response.json({ grant: 'read-once' })
  }
  assert.equal(url, base + '/entities/porch%2F1')
  assert.equal(init.method, 'GET')
  assert.equal(init.headers.get('X-Relay-Grant'), 'read-once')
  assert.equal(init.body, null)
  assert.equal(init.cache, 'no-store')
  return Response.json(transport.peek('camera'))
}
try {
  const readAccess = new HttpGatewayAccess(base, async p => {
    assert.equal(p.command.action, 'readSnapshot')
    return (await p.verify('demo', '0123')).ok
  })
  const payload = await readAccess.openView('porch/1', fresh())
  assert.deepEqual(payload.state, seed.camera)
  assert.deepEqual(viewHTTP, ['POST', 'GET'])
  await assert.rejects(readAccess.send('porch/1', { ...cmd, action: 'readSnapshot' }, fresh()), /openView/)
  const canceled = new HttpGatewayAccess(base, async () => false)
  assert.equal(await canceled.openView('porch/1', fresh()), null)
  assert.equal(viewHTTP.length, 2)
} finally {
  globalThis.fetch = original
}

// No timers run for real and no network calls occur during these tests.
const realTimer = globalThis.setTimeout
const realClear = globalThis.clearTimeout
const originalDocument = globalThis.document
const mockDocument = new EventTarget()
mockDocument.hidden = false
const timers = new Map()
let timerId = 0
globalThis.document = mockDocument
globalThis.setTimeout = (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId }
globalThis.clearTimeout = id => timers.delete(id)
let unprotected = 0
const forbidden = () => { unprotected++; throw new Error('Protected card attempted ordinary I/O') }
const hiddenTransport = { read: forbidden, subscribe: forbidden, send: forbidden }
const gatedCards = Object.values(lookup).filter(c =>
  c.id === 'camera' || !Object.values(c.fields).some(f => f.write))
const gatedSource = spec => ({ transport: hiddenTransport, secure: true, entityId: spec.id, spec })
let reads = 0
const viewAccess = { openView: async id => { reads++; return transport.peek(id) }, send: forbidden }
try {
  assert.equal(gatedCards.length, 20)
  for (const spec of gatedCards) {
    stop = connect({ ...gatedSource(spec), access: cancel }, render)
    assert.equal(view.gate.unlock, undefined)
    assert.equal(view.snapshot, undefined)
    stop()
    const before = reads
    stop = connect({ ...gatedSource(spec), access: viewAccess }, render)
    assert.equal(view.snapshot, undefined)
    assert.equal(reads, before)
    const ready = view.gate.unlock()
    assert.equal(view.gate.opening, true)
    await view.gate.unlock()
    await ready
    assert.equal(reads, before + 1)
    assert.deepEqual(view.snapshot.state, seed[spec.id])
    assert.equal(timers.size, 1)
    const timer = [...timers.values()][0]
    assert.equal(timer.ms, 60_000)
    timer.fn()
    assert.equal(view.snapshot, undefined)
    assert.equal(timers.size, 0)
    stop()
  }

  const camera = gatedSource(lookup.camera)
  const writeCalls = []
  const cameraAccess = {
    ...viewAccess,
    send: async (id, command) => {
      writeCalls.push(command)
      return { ...transport.peek(id), revision: 1, state: { ...seed.camera, privacy: true } }
    },
  }
  stop = connect({ ...camera, access: cameraAccess }, render)
  view.send('setPrivacy', { privacy: true })
  assert.equal(writeCalls.length, 0)
  await view.gate.unlock()
  const deadline = [...timers.keys()][0]
  view.send('setPrivacy', { privacy: true })
  await Promise.resolve()
  assert.equal(writeCalls.length, 1)
  assert.equal(writeCalls[0].action, 'setPrivacy')
  assert.equal(writeCalls[0].expectedRevision, 0)
  assert.equal(view.snapshot.state.privacy, true)
  assert.deepEqual([...timers.keys()], [deadline])
  view.gate.hide()
  assert.equal(view.snapshot, undefined)
  assert.equal(timers.size, 0)
  await view.gate.unlock()
  mockDocument.hidden = true
  mockDocument.dispatchEvent(new Event('visibilitychange'))
  assert.equal(view.snapshot, undefined)
  assert.equal(timers.size, 0)
  mockDocument.hidden = false
  stop()

  let attempt
  stop = connect({ ...camera, access: {
    ...cameraAccess, openView: async (_id, signal) => new Promise(resolve => { attempt = { signal, resolve } }),
  } }, render)
  const waiting = view.gate.unlock()
  mockDocument.hidden = true
  mockDocument.dispatchEvent(new Event('visibilitychange'))
  assert.equal(attempt.signal.aborted, true)
  attempt.resolve(transport.peek('camera'))
  await waiting
  assert.equal(view.snapshot, undefined)
  mockDocument.hidden = false
  stop()
  stop = connect({ ...camera, access: { ...cameraAccess, openView: async () => null } }, render)
  await view.gate.unlock()
  assert.equal(view.snapshot, undefined)
  stop()
  stop = connect({ ...camera, access: { ...cameraAccess, openView: async () => ack } }, render)
  await view.gate.unlock()
  assert.equal(view.snapshot, undefined)
  assert.ok(view.error)
  stop()
  assert.equal(unprotected, 0)
  assert.equal(timers.size, 0)
} finally {
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
  globalThis.setTimeout = realTimer
  globalThis.clearTimeout = realClear
}
console.log('All 19 sensors and the camera require protected reads. Expiry, hide and camera writes passed.')
