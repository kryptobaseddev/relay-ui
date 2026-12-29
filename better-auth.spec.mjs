// End to end: the built package, Better Auth, SQLite and the real client half of the protocol.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'
import { createAuthClient } from 'better-auth/client'
import { admin, bearer, organization } from 'better-auth/plugins'
import { HttpGatewayAccess, HttpTransport } from '@kryptobaseddev/relay-ui'
import { betterAuthPinStore, relayPin } from '@kryptobaseddev/relay-ui/better-auth'
import { relayPinClient } from '@kryptobaseddev/relay-ui/better-auth/client'
import { checkPinStore } from '@kryptobaseddev/relay-ui/server/testing'
import { startHost } from './examples/better-auth-host.mjs'

const PIN = '048213', WRONG = '999999', secret = 'test secret for these checks only, 40 ch'
const door = 'door/front'
const folder = mkdtempSync(join(tmpdir(), 'relay-auth-'))
const file = join(folder, 'hub.db')
const logs = [], grants = [], replies = []
let limit = false

// What the API key plugin does with enableSessionForAPIKeys: a stand-in session without a sign-in.
const keys = { id: 'keys', hooks: { before: [{
  matcher: ctx => !!ctx.headers?.get('x-test-key'),
  handler: createAuthMiddleware(async ctx => {
    const row = await ctx.context.adapter.findOne({ model: 'session', where: [{ field: 'id', value: ctx.headers.get('x-test-key') }] })
    ctx.context.session = { session: { ...row, id: 'key' }, user: await ctx.context.internalAdapter.findUserById(row.userId) }
  }),
}] } }
const options = {
  file, secret,
  pin: {
    isPerson: (_session, request) => request.headers.get('x-agent') !== 'yes',
    // Database errors often repeat their values.
    allowed: ({ action }) => { if (action === 'explode') throw new Error('Failed query, values: ' + WRONG); return true },
  },
  auth: {
    logger: { level: 'debug', log: (...line) => logs.push(line.map(part => part instanceof Error ? part.stack : typeof part === 'string' ? part : JSON.stringify(part)).join(' ')) },
    session: { cookieCache: { enabled: true, maxAge: 300 } },
    rateLimit: { get enabled() { return limit } },
    plugins: [bearer(), admin(), keys],
  },
}
const errors = console.error
console.error = (...line) => logs.push(line.join(' '))
let host = await startHost(options)

/** A browser: keeps its cookies and sends its origin. */
async function browser(name, fresh = true) {
  const jar = new Map()
  const headers = (more = {}) => ({ origin: host.origin, cookie: [...jar].map(pair => pair.join('=')).join('; '), ...more })
  const call = async (path, body, more) => {
    const response = await fetch(host.origin + '/api/auth' + path, {
      method: body === undefined ? 'GET' : 'POST', headers: headers({ ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...more }),
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    for (const line of response.headers.getSetCookie()) {
      const [, key, value] = line.match(/^([^=]+)=([^;]*)/)
      if (/max-age=0/i.test(line)) jar.delete(key); else jar.set(key, value)
    }
    const text = await response.text()
    if (path.startsWith('/relay-pin')) {
      if (!path.endsWith('/grants') || !response.ok) replies.push(text)
      if (response.ok) assert.equal(response.headers.get('cache-control'), 'no-store')
    }
    let data = null
    try { data = JSON.parse(text) } catch {}
    return { status: response.status, data, headers: response.headers }
  }
  const user = { email: name + '@example.test', password: 'a long test password', name }
  const signed = await call('/sign-' + (fresh ? 'up' : 'in') + '/email', user)
  assert.equal(signed.status, 200, JSON.stringify(signed.data))
  return { id: signed.data.user.id, call, headers, jar, token: signed.data.token }
}
const sql = (text, ...values) => host.db.prepare(text).run(...values)
const revision = () => host.snapshot(door).revision
let serial = 0
const unlock = (more = {}) => ({ action: 'setLocked', args: { locked: serial % 2 === 0 }, expectedRevision: revision(), requestId: 'request-' + ++serial, ...more })
const path = (id, end = '') => '/relay-pin/entities/' + encodeURIComponent(id) + end
const ask = (who, command, more = {}, headers) => who.call(path(more.entity ?? door, '/grants'), { userId: bo.id, pin: PIN, command, ...more }, headers)
const grantFor = async (who, command = unlock(), more) => {
  const { status, data } = await ask(who, command, more)
  assert.equal(status, 200, JSON.stringify(data))
  grants.push(data.grant)
  return { command, grant: data.grant }
}
const use = (who, { command, grant }, headers) => who.call(path(door, '/commands'), command, { 'x-relay-grant': grant, ...headers })
const manage = (who, name, body, headers) => who.call('/relay-pin/' + name, body, headers)
const age = (who, seconds) => sql('UPDATE session SET createdAt = ? WHERE userId = ?', new Date(Date.now() - seconds * 1000).toISOString(), who.id)
const code = (reply, status, name) => { assert.equal(reply.status, status, JSON.stringify(reply.data)); if (name) assert.equal(reply.data.code, name) }

// The store on Better Auth keeps the contract. A separate database, so it starts empty.
{
  const other = await startHost({ secret })
  await checkPinStore(betterAuthPinStore((await other.auth.$context).adapter))
  await other.stop()
}

const ann = await browser('ann'), bo = await browser('bo'), dee = await browser('dee')
const home = (await ann.call('/organization/create', { name: 'Home', slug: 'home' })).data
const cabin = (await dee.call('/organization/create', { name: 'Cabin', slug: 'cabin' })).data
await host.auth.api.addMember({ body: { userId: bo.id, organizationId: home.id, role: 'member' } })
for (const [who, org] of [[ann, home], [bo, home], [dee, cabin]]) code(await who.call('/organization/set-active', { organizationId: org.id }), 200)
const membership = () => host.db.prepare('SELECT id FROM member WHERE userId = ?').get(bo.id).id

{ // The owner manages PINs with the typed client.
  const client = createAuthClient({ baseURL: host.origin, plugins: [relayPinClient()], fetchOptions: { customFetchImpl: (url, init) => {
    const headers = new Headers(init.headers)
    for (const [key, value] of Object.entries(ann.headers())) headers.set(key, value)
    return fetch(url, { ...init, headers })
  } } })
  assert.deepEqual((await client.relayPin.enroll({ userId: bo.id, pin: PIN })).data, { ok: true })
  assert.equal((await client.relayPin.enroll({ userId: bo.id, pin: PIN })).error.code, 'CONFLICT')
  assert.deepEqual((await client.relayPin.limits()).data, { attempts: 3, retrySeconds: 30 })
  assert.deepEqual((await client.relayPin.profiles({ query: { entity: door } })).data, [{ id: bo.id, name: 'bo', length: 6, lockedUntil: 0 }])
}

{ // The real HttpGatewayAccess and HttpTransport.
  const settings = { headers: ann.headers() }
  const transport = new HttpTransport(host.api, settings)
  const before = await transport.read(door)
  assert.equal(before.state.locked, true)
  const signal = new AbortController().signal
  const seen = []
  const access = new HttpGatewayAccess(host.api, async ({ verify }) => {
    seen.push(await verify(bo.id, WRONG))
    seen.push(await verify(bo.id, PIN))
  }, settings)
  const command = { action: 'setLocked', args: { locked: false }, expectedRevision: before.revision, requestId: crypto.randomUUID() }
  const after = await access.send(door, command, signal)
  assert.equal(after.state.locked, false)
  assert.equal(after.revision, before.revision + 1)
  assert.deepEqual(seen.map(r => [r.ok, r.remaining]), [[false, 2], [true, 0]])
  await assert.rejects(transport.send(door, { ...command, expectedRevision: after.revision, requestId: 'direct' }), { status: 403 })
  await assert.rejects(access.send(door, command, signal), { status: 409 }, 'the same request never runs twice')
  await assert.rejects(access.send(door, { ...command, requestId: 'stale' }, signal), { status: 409 })
  assert.equal(revision(), after.revision)

  await assert.rejects(transport.read('camera'), { status: 403 })
  const view = new HttpGatewayAccess(host.api, async ({ verify }) => (await verify(bo.id, PIN)).ok, settings)
  assert.equal(typeof (await view.openView('camera', signal)).state.privacy, 'boolean')
  assert.equal(await new HttpGatewayAccess(host.api, async () => false, settings).openView('camera', signal), null)
  await assert.rejects(transport.read('nothing'), { status: 404 })

  // An open entity needs no PIN until the owner protects it.
  const lamp = { action: 'setBrightness', args: { brightness: 40 }, expectedRevision: 0, requestId: 'lamp-1' }
  assert.equal((await transport.send('lamp', lamp)).state.brightness, 40)
  code(await manage(ann, 'set-protection', { entityId: 'lamp', secure: true }), 200)
  await assert.rejects(transport.send('lamp', { ...lamp, expectedRevision: 1, requestId: 'lamp-2' }), { status: 403 })
}

{ // One grant, two requests at the same time, and a replay.
  const one = await grantFor(ann), from = revision()
  const results = await Promise.all(Array.from({ length: 10 }, () => use(ann, one)))
  assert.deepEqual(results.map(r => r.status).sort(), [200, ...Array(9).fill(403)])
  assert.equal(revision(), from + 1)
  code(await use(ann, one), 403, 'GRANT_REQUIRED')
  const other = await grantFor(ann)
  code(await use(ann, { ...other, command: { ...other.command, args: { locked: 'x' } } }), 403)
  code(await use(bo, await grantFor(ann)), 403)
  assert.equal(revision(), from + 1)
}

{ // Role change, removal, PIN change and disable end a grant.
  const ended = async (change, back) => {
    const g = await grantFor(ann), from = revision()
    code(await change(), 200)
    code(await use(ann, g), 403)
    assert.equal(revision(), from)
    await back?.()
  }
  const role = name => ann.call('/organization/update-member-role', { memberId: membership(), role: name })
  await ended(() => role('admin'), () => role('member'))
  await ended(() => manage(ann, 'change', { userId: bo.id, pin: '1234' }), () => manage(ann, 'change', { userId: bo.id, pin: PIN }))
  await ended(() => manage(ann, 'disable', { userId: bo.id }), () => manage(ann, 'enroll', { userId: bo.id, pin: PIN }))
  await ended(async () => { sql('UPDATE user SET banned = 1 WHERE id = ?', bo.id); return { status: 200 } }, () => sql('UPDATE user SET banned = 0 WHERE id = ?', bo.id))
  await ended(() => ann.call('/organization/remove-member', { memberIdOrEmail: membership() }))
  await host.auth.api.addMember({ body: { userId: bo.id, organizationId: home.id, role: 'member' } })
  code(await ask(ann, unlock()), 403)
  code(await manage(ann, 'enroll', { userId: bo.id, pin: PIN }), 200)
}

{ // Signing out ends a grant, also for a copy of the cookies with a cached session.
  const wall = await browser('ann', false)
  code(await wall.call('/organization/set-active', { organizationId: home.id }), 200)
  await wall.call('/get-session')
  assert.ok([...wall.jar.keys()].some(key => key.includes('session_data')), 'the cookie cache is on')
  const g = await grantFor(wall), copy = { cookie: wall.headers().cookie }
  code(await wall.call('/sign-out', {}), 200)
  code(await use(wall, g, copy), 401)
  code(await use(ann, g), 403)
}

{ // Keys, tokens, AI sessions and impersonation are refused everywhere.
  const session = host.db.prepare('SELECT * FROM session WHERE userId = ?').get(ann.id)
  const g = await grantFor(ann)
  const bodies = { enroll: { userId: bo.id, pin: PIN }, change: { userId: bo.id, pin: PIN }, disable: { userId: bo.id }, 'reset-lockout': { userId: bo.id }, 'set-limits': { attempts: 9, retrySeconds: 1 }, 'set-protection': { entityId: door, secure: false } }
  const everywhere = async (headers, status, name) => {
    for (const [end, body] of Object.entries(bodies)) code(await manage(ann, end, body, headers), status, name)
    for (const end of ['profiles', 'history', 'limits']) code(await manage(ann, end, undefined, headers), status, name)
    code(await ask(ann, unlock(), {}, headers), status, name)
    code(await use(ann, g, headers), status, name)
    code(await ann.call(path('lamp'), undefined, headers), status, name)
  }
  await everywhere({ authorization: 'Bearer ' + session.token }, 403, 'NOT_A_PERSON')
  await everywhere({ authorization: 'Bearer ' + session.token, cookie: 'none=1' }, 403, 'NOT_A_PERSON')
  await everywhere({ 'x-api-key': 'anything' }, 403, 'NOT_A_PERSON')
  await everywhere({ 'x-agent': 'yes' }, 403, 'NOT_A_PERSON')
  await everywhere({ 'x-test-key': session.id, cookie: 'none=1' }, 401)
  sql('UPDATE session SET impersonatedBy = ? WHERE userId = ?', dee.id, ann.id)
  await everywhere({}, 403, 'NOT_A_PERSON')
  sql('UPDATE session SET impersonatedBy = NULL WHERE userId = ?', ann.id)
  await assert.rejects(host.auth.api.relayPinLimits({ headers: new Headers(ann.headers()) }), error => error.body.code === 'HTTP_ONLY')

  // Not signed in, another site, no origin, a form.
  await everywhere({ cookie: 'none=1' }, 401)
  for (const origin of ['https://evil.example', 'null', '']) {
    code(await ask(ann, unlock(), {}, { origin }), 403)
    code(await use(ann, g, { origin }), 403)
    code(await manage(ann, 'disable', { userId: bo.id }, { origin }), 403)
  }
  code(await ask(ann, unlock(), {}, { 'content-type': 'text/plain' }), 415)

  // Not an owner, not fresh.
  for (const [end, body] of Object.entries(bodies)) code(await manage(bo, end, body), 403, 'NOT_ALLOWED')
  code(await manage(bo, 'history'), 403, 'NOT_ALLOWED')
  age(ann, 601)
  for (const [end, body] of Object.entries(bodies)) code(await manage(ann, end, body), 403, 'NOT_FRESH')
  age(ann, -3600)
  for (const [end, body] of Object.entries(bodies)) code(await manage(ann, end, body), 403, 'NOT_FRESH')
  age(ann, 601)
  code(await use(ann, await grantFor(ann)), 200)
  age(ann, 0)
}

{ // Another organization sees and does nothing here.
  code(await ask(dee, unlock()), 403)
  assert.deepEqual((await manage(dee, 'profiles')).data, [])
  assert.deepEqual((await manage(dee, 'history')).data.map(e => e.result), ['denied'])
  code(await manage(dee, 'enroll', { userId: bo.id, pin: PIN }), 404)
  code(await use(dee, await grantFor(ann)), 403)
  // Someone who chose an organization and was then removed from it.
  sql('UPDATE session SET activeOrganizationId = ? WHERE userId = ?', home.id, dee.id)
  code(await manage(dee, 'profiles?entity=' + encodeURIComponent(door)), 403)
}

{ // Malformed and huge input.
  code(await ann.call(path(door, '/grants'), '{"pin":"' + PIN), 400)
  code(await ann.call(path(door, '/grants'), '"' + PIN + '"'), 400)
  code(await ann.call(path(door, '/grants'), '{}'), 400)
  code(await ann.call(path(door, '/grants'), 'x'.repeat(70_000)), 413)
  code(await ann.call('/relay-pin/entities/%zz/grants', {}), 400)
  code(await ann.call('/relay-pin/history?limit=x'), 400)
  const g = await grantFor(ann)
  code(await use(ann, { ...g, grant: 'x'.repeat(5000) }), 403)
}

{ // 50 wrong PINs at once from two sessions, then a restart.
  const wrong = await Promise.all(Array.from({ length: 50 }, (_, i) => ask(i % 2 ? ann : bo, unlock(), { pin: WRONG })))
  assert.deepEqual(wrong.map(r => r.status).filter(s => s === 403).length, 2)
  assert.ok(wrong.every(r => r.status === 403 || (r.status === 429 && r.data.remaining === 0 && r.data.lockedUntil > Date.now())))
  const { data } = await manage(ann, 'history')
  const last = data.slice(0, data.findIndex(e => e.result === 'verified'))
  assert.equal(last.length, 3, 'only three PINs were looked at')
  assert.ok((await manage(ann, 'profiles')).data[0].lockedUntil > Date.now())
  await host.stop()
  host = await startHost(options)
  code(await ask(ann, unlock()), 429)
  code(await manage(ann, 'reset-lockout', { userId: bo.id }), 200)
  code(await use(ann, await grantFor(ann)), 200)
}

{ // Nothing secret in the history, the database, the replies or the log.
  const events = (await manage(ann, 'history?limit=200')).data
  assert.deepEqual(Object.keys(events[0]).sort(), ['action', 'actorId', 'at', 'entityId', 'organizationId', 'requestId', 'result', 'userId'])
  code(await ask(ann, unlock({ action: 'explode' })), 500, 'FAILED')
  const tables = host.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  const stored = JSON.stringify(tables.map(({ name }) => host.db.prepare('SELECT * FROM "' + name + '"').all()))
  assert.ok(logs.some(line => line.includes('relay-pin: ')), 'the failure is logged')
  assert.ok(grants.length > 10)
  for (const [place, words] of Object.entries({ database: stored, log: logs.join('\n'), replies: replies.join('\n') })) {
    for (const word of [PIN, WRONG, ...grants]) assert.ok(!words.includes(word), place + ' holds ' + word)
  }
  assert.ok(!logs.join('\n').includes('pbkdf2'))
}

{ // Better Auth's own rate limit covers the PIN check.
  await host.stop()
  limit = true
  host = await startHost({ ...options, file: ':memory:', auth: { ...options.auth, rateLimit: { enabled: true } } })
  const reached = []
  for (let i = 0; i < 12; i++) reached.push((await fetch(host.api + path(door, '/grants').slice('/relay-pin'.length), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status)
  assert.equal(reached.filter(status => status === 429).length, 2)
}
await host.stop()

{ // A setup that cannot be safe does not start.
  const parts = { entity: async () => ({}), read: async () => {}, command: async () => {} }
  const start = (plugins, database) => betterAuth({ secret, baseURL: 'http://127.0.0.1', telemetry: { enabled: false }, database, plugins }).$context
  await assert.rejects(async () => start([organization(), relayPin({ ...parts, saveCommand: async () => {}, store: {} })], new DatabaseSync(':memory:')), /transactions/)
  await assert.rejects(async () => start([relayPin(parts)], new DatabaseSync(':memory:')), /organization plugin/)
  await assert.rejects(async () => start([organization(), relayPin(parts)]), /needs a database/)
  await assert.rejects(async () => start([organization(), relayPin({ ...parts, secret: 'short' })], new DatabaseSync(':memory:')), /32 characters/)
}
console.error = errors
rmSync(folder, { recursive: true, force: true })
console.log('Better Auth checks passed: real client, single use, sign-out, roles, keys, origins, limits, restart, no secrets kept.')
