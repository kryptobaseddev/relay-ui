// The server part without any framework: rules, limits, grants. Every store runs the same contract.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sqlitePinStore } from './examples/sqlite-store.mjs'
import Client from 'better-sqlite3'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { betterAuthPinStore, relayPin } from './src/server/better-auth.ts'
import { CommandRefused, createPins, PinError } from './src/server/pins.ts'
import { checkPinStore } from './src/server/check-store.ts'
import { memoryPinStore } from './src/server/memory.ts'

const secret = 'test secret for these checks only, 40 ch'
const start = 1_900_000_000_000
const PIN = '048213', WRONG = '999999'

function setup(more = {}) {
  let time = start
  const store = more.store ?? memoryPinStore()
  const members = { 'home/ann': ['m1', 'owner', 'Ann'], 'home/bo': ['m2', 'member', 'Bo'], 'home/cy': ['m3', 'member', 'Cy'], 'cabin/ann': ['m4', 'owner', 'Ann'], 'cabin/dee': ['m5', 'member', 'Dee'] }
  for (let i = 0; i < 12; i++) members['home/p' + i] = ['mp' + i, 'member', 'P' + i]
  const events = []
  const settings = {
    rate: { session: 1e6, person: 1e6, organization: 1e6 }, onEvent: event => { events.push(event) },
    store, secret, now: () => time,
    member: async (org, user) => { const m = members[org + '/' + user]; return m ? { memberId: m[0], role: m[1], name: m[2] } : null },
    entity: async (_org, name) => {
      const id = name.toLowerCase() // this hub does not care about capitals
      const found = { lock: { view: false }, camera: {}, lamp: { secure: false }, bare: {} }[id]
      return found ? { id, ...found } : null
    },
    ...more.options,
  }
  const pins = createPins(settings)
  const actor = (user = 'ann', changes = {}) => {
    const org = changes.organizationId ?? 'home', m = members[org + '/' + user]
    return { organizationId: org, userId: user, role: m?.[1] ?? 'none', memberId: m?.[0] ?? 'none', sessionId: 's-' + user, signedInAt: time, person: true, ...changes }
  }
  /** `another()` is the same hub in one more process. */
  return { pins, another: () => createPins(settings), events, store, members, actor, now: () => time, wait: ms => { time += ms } }
}
let serial = 0
const unlock = (changes = {}) => ({ action: 'setLocked', args: { locked: false }, expectedRevision: 7, requestId: 'r-' + ++serial, ...changes })
const code = (status, name) => error => error instanceof PinError && error.status === status && (!name || error.code === name)
const check = (t, pin = PIN, changes = {}, who = t.actor()) => t.pins.verify(who, { entityId: 'lock', userId: 'bo', pin, command: unlock(), ...changes })
/** Runs a command against a device that notes its calls. */
const send = (t, input, who = t.actor(), device = async call => { (t.calls ??= []).push(call); return call.userId }) => t.pins.run(who, { entityId: 'lock', ...input }, device)
const history = async t => (await t.pins.history(t.actor(), { limit: 200 })).map(event => event.result)

// Stores
await checkPinStore(memoryPinStore())
await checkPinStore(sqlitePinStore(new DatabaseSync(':memory:')))
const client = new Client(':memory:')
await checkPinStore(sqlitePinStore(client, work => client.transaction(work)()))
const orm = drizzle(new Client(':memory:'))
await checkPinStore(sqlitePinStore(orm.$client, work => orm.transaction(work)))
for (const db of [new DatabaseSync(':memory:'), new Client(':memory:')]) {
  // On a connection where someone else has a transaction open, a rollback would take the count of wrong tries with it.
  const store = sqlitePinStore(db), t = setup({ store }), shared = /connection of its own/
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const command = unlock(), { grant } = await check(t, PIN, { command })
  const before = [await store.profiles('home'), db.prepare('SELECT * FROM relay_pin_counter').all(), db.prepare('SELECT * FROM relay_pin_grant').all()]
  db.exec('BEGIN')
  assert.throws(() => sqlitePinStore(db), shared)
  for (const [name, ...input] of [['saveProfile', { ...before[0][0], rev: 2 }], ['saveCounter', { slot: 'x', rev: 1 }], ['addGrant', {}], ['takeGrant', before[2][0].slot], ['addCommand', {}],
    ['finishCommand', 'x', 'done', 1], ['dropCounters', 'x'], ['dropGrants', 'home', 'bo'], ['saveSetting', {}], ['addEvent', {}], ['purge', 9e15, 9e15]]) await assert.rejects(store[name](...input), shared, name)
  for (const pin of [WRONG, PIN]) await assert.rejects(check(t, pin), shared, 'no answer about a PIN that was not counted')
  await assert.rejects(send(t, { command, grant }), shared)
  assert.equal(t.calls, undefined, 'the device was not called')
  db.exec('ROLLBACK')
  assert.deepEqual([await store.profiles('home'), db.prepare('SELECT * FROM relay_pin_counter').all(), db.prepare('SELECT * FROM relay_pin_grant').all()], before)
  assert.equal(await send(t, { command, grant }), 'bo', 'the grant still works afterwards')
}
assert.throws(() => sqlitePinStore({ exec() {}, prepare() {} }), /inTransaction/)
for (const wait of [async work => { await null; return work() }, async work => work(), work => { setImmediate(() => { try { work() } catch {} }) }]) {
  // A transaction that waits is refused, and does not switch the guard off afterwards.
  const db = new DatabaseSync(':memory:'), store = sqlitePinStore(db, wait), t = setup({ store })
  await assert.rejects(store.takeGrant('x'), /at once/)
  await assert.rejects(t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN }))
  await new Promise(setImmediate)
  db.exec('BEGIN')
  await assert.rejects(store.dropCounters('x'), /connection of its own/)
}
{ // The contract notices a store that reads first and writes later.
  const slow = memoryPinStore(), save = slow.saveCounter, seen = new Map()
  slow.saveCounter = async row => { const fits = (seen.get(row.slot) ?? 0) === row.rev - 1; await null; if (fits) seen.set(row.slot, row.rev); await save(row); return fits }
  await assert.rejects(checkPinStore(slow), /parallel counts/)
  const twice = memoryPinStore(), take = twice.takeGrant
  twice.takeGrant = async (slot, command) => { const found = await twice.grant(slot); await take(slot, command); return !!found }
  await assert.rejects(checkPinStore(twice), /exactly once/)
}
assert.throws(() => createPins({ ...setup().pins, secret: 'short' }), /32 characters/)

{ // How a PIN is stored, and that nothing leaks.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  await t.pins.enroll(t.actor(), { userId: 'cy', pin: PIN })
  const [bo, cy] = await t.store.profiles('home')
  assert.match(bo.hash, /^pbkdf2-sha256\$600000\$[\w-]{22}\$[\w-]{43}$/)
  assert.notEqual(bo.hash.split('$')[3], cy.hash.split('$')[3])
  const { grant } = await check(t)
  assert.match(grant, /^[\w-]{43}$/)
  await check(t, WRONG)
  const dump = t.store.dump() + JSON.stringify(await t.pins.history(t.actor())) + JSON.stringify(await t.pins.profiles(t.actor()))
  for (const word of [PIN, WRONG, grant, '"locked":', secret]) assert.ok(!dump.includes(word), 'stored or shown: ' + word)
  // The hash is useless with another secret.
  const other = createPins({ store: t.store, secret: secret.replace('test', 'else'), now: t.now, member: async () => ({ memberId: 'm2', role: 'member', name: '' }), entity: async (_org, id) => ({ id }) })
  assert.equal((await other.verify(t.actor(), { entityId: 'lock', userId: 'bo', pin: PIN, command: unlock() })).grant, undefined)
  for (const pin of ['12345', '12345678901', 'abcd', '１２３４', ' 1234', 1234, null, {}, ['1234']]) {
    await assert.rejects(check(t, pin), error => code(400)(error) && !error.message.includes(String(pin)))
  }
}

{ // Unknown, disabled, removed and wrong look the same, also over many tries.
  const t = setup()
  for (const userId of ['bo', 'cy', 'ann']) await t.pins.enroll(t.actor(), { userId, pin: PIN })
  await t.pins.disable(t.actor(), { userId: 'cy' })
  delete t.members['home/ann']
  const me = t.actor('bo')
  const answers = async (userId, pin) => {
    const all = []
    for (let i = 0; i < 5; i++) all.push(await check(t, pin, { userId }, me))
    return JSON.stringify(all)
  }
  const wrong = await answers('bo', WRONG)
  assert.equal(wrong, JSON.stringify([2, 1, 0, 0, 0].map((remaining, i) => ({ remaining, lockedUntil: i < 2 ? 0 : start + 30_000 }))))
  for (const [userId, pin] of [['cy', PIN], ['nobody', PIN], ['ann', PIN]]) assert.equal(await answers(userId, pin), wrong, userId)

  // Time: the slow hash always runs. Compare the middle of several runs.
  const middle = async userId => {
    const runs = []
    for (let i = 0; i < 7; i++) {
      t.wait(8 * 86_400_000)
      const from = performance.now()
      await check(t, WRONG, { userId }, t.actor('bo'))
      runs.push(performance.now() - from)
    }
    return runs.sort((a, b) => a - b)[3]
  }
  const known = await middle('bo')
  for (const userId of ['cy', 'nobody', 'ann']) {
    const ratio = await middle(userId) / known
    assert.ok(ratio > .5 && ratio < 2, userId + ' takes ' + ratio + ' times as long')
  }
}

for (const kind of ['memory', 'sqlite']) { // 50 at once, over sessions, never more tries than allowed.
  const store = kind === 'memory' ? memoryPinStore() : sqlitePinStore(new DatabaseSync(':memory:'))
  const t = setup({ store })
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const many = Array.from({ length: 50 }, (_, i) => ({ ...t, pins: t.another(), actor: () => t.actor('ann', { sessionId: 's' + i }) }))
  const answers = await Promise.all(many.map(one => check(one, WRONG)))
  assert.equal(answers.filter(a => a.remaining > 0).length, 2)
  const log = await history(t)
  assert.equal(log.filter(r => r === 'denied').length + log.filter(r => r === 'locked').length, 3, 'exactly three PINs were looked at')
  assert.deepEqual(await check(t), { remaining: 0, lockedUntil: start + 30_000 }, 'the right PIN does not help during a lockout')

  // The wait doubles, up to an hour.
  const waits = []
  for (let round = 0; round < 10; round++) {
    const { lockedUntil } = await check(t)
    waits.push((lockedUntil - t.now()) / 1000)
    t.wait(lockedUntil - t.now())
    for (let i = 0; i < 3; i++) await check(t, WRONG)
  }
  assert.deepEqual(waits.slice(0, 4), [30, 60, 120, 240])
  assert.equal(waits.at(-1), 3600)

  // Only the owner, freshly signed in, can end it early.
  await assert.rejects(t.pins.resetLockout(t.actor('cy'), { userId: 'bo' }), code(403, 'NOT_ALLOWED'))
  await assert.rejects(t.pins.resetLockout(t.actor('ann', { signedInAt: t.now() - 600_000 }), { userId: 'bo' }), code(403, 'NOT_FRESH'))
  await t.pins.resetLockout(t.actor(), { userId: 'bo' })
  assert.ok((await check(t)).grant)
}

{ // One right PIN among many wrong ones does not open more tries for the others.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  await Promise.all([check(t), ...Array.from({ length: 49 }, () => check({ ...t, pins: t.another() }, WRONG))])
  assert.ok((await history(t)).filter(r => ['denied', 'locked', 'verified'].includes(r)).length <= 3)
}

{ // A restart in the middle of a lockout.
  const folder = mkdtempSync(join(tmpdir(), 'relay-pin-')), file = join(folder, 'pins.db')
  try {
    let db = new DatabaseSync(file), t = setup({ store: sqlitePinStore(db) })
    await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
    await check(t, WRONG)
    await check(t, WRONG)
    db.close()
    db = new DatabaseSync(file); t = setup({ store: sqlitePinStore(db) })
    assert.equal((await check(t, WRONG)).lockedUntil, start + 30_000, 'two failures from before still count')
    db.close()
    db = new DatabaseSync(file); t = setup({ store: sqlitePinStore(db) })
    assert.deepEqual(await check(t), { remaining: 0, lockedUntil: start + 30_000 })
    // The clock moves back: the lockout stays, but never longer than the longest wait.
    t.wait(-60_000)
    assert.deepEqual(await check(t), { remaining: 0, lockedUntil: start + 30_000 })
    t.wait(-10 * 365 * 86_400_000)
    const end = t.now() + 3_600_000
    assert.deepEqual(await check(t), { remaining: 0, lockedUntil: end })
    t.wait(3_599_999)
    assert.deepEqual(await check(t), { remaining: 0, lockedUntil: end }, 'the end does not move along')
    t.wait(1)
    assert.ok((await check(t)).grant)
    db.close()
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

{ // A grant works once, for exactly what was checked.
  const t = setup()
  for (const userId of ['ann', 'bo']) await t.pins.enroll(t.actor(), { userId, pin: PIN })
  await t.pins.enroll(t.actor('ann', { organizationId: 'cabin' }), { userId: 'ann', pin: PIN })
  const get = async (command = unlock(), who = t.actor()) => ({ command, grant: (await check(t, PIN, { command }, who)).grant })
  const spend = (input, who) => send(t, input, who)
  const refuse = (work, note) => assert.rejects(work, code(403, 'GRANT_REQUIRED'), note)

  const one = await get()
  assert.equal(await spend(one), 'bo')
  assert.deepEqual(t.calls, [{ organizationId: 'home', actorId: 'ann', role: 'owner', entityId: 'lock', userId: 'bo', command: one.command }])
  await refuse(spend({ ...one, command: unlock() }), 'replay')
  await assert.rejects(spend(one), code(409, 'REPEATED'))
  const race = await get()
  const results = await Promise.allSettled(Array.from({ length: 50 }, () => spend(race)))
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(t.calls.length, 2)

  for (const [note, change, who] of [
    ['action', { action: 'other' }], ['value', { args: { locked: true } }], ['type of value', { args: { locked: 0 } }],
    ['extra value', { args: { locked: false, code: 1 } }], ['revision', { expectedRevision: 8 }], ['request ID', { requestId: 'other' }],
    ['session', {}, t.actor('ann', { sessionId: 'other' })], ['person', {}, t.actor('bo', { sessionId: 's-ann' })],
    ['own role', {}, t.actor('ann', { role: 'member' })], ['organization', {}, t.actor('ann', { organizationId: 'cabin' })],
    ['membership', {}, t.actor('ann', { memberId: 'again' })],
  ]) {
    const { command, grant } = await get()
    await refuse(spend({ command: { ...command, ...change }, grant }, who), note)
    await refuse(spend({ command, grant }), note + ': the grant is thrown away')
  }
  { const { command, grant } = await get(); await refuse(spend({ entityId: 'camera', command, grant }), 'entity') }
  { // Order of the values does not matter.
    const { grant } = await get(unlock({ requestId: 'order', args: { a: 1, b: [1, 2] } }))
    await spend({ grant, command: unlock({ requestId: 'order', args: { b: [1, 2], a: 1 } }) })
  }
  { const g = await get(); t.wait(19_999); await spend(g) }
  { const g = await get(); t.wait(20_000); await refuse(spend(g), 'expired') }
  { const g = await get(); t.wait(-1); await refuse(spend(g), 'clock moved back') }

  // Changes to the person whose PIN it was.
  { const g = await get(); t.members['home/bo'][1] = 'guest'; await refuse(spend(g), 'role'); t.members['home/bo'][1] = 'member' }
  { const g = await get(); const old = t.members['home/bo']; delete t.members['home/bo']; await refuse(spend(g), 'removed'); t.members['home/bo'] = old }
  { const g = await get(); t.members['home/bo'][0] = 'm9'; await refuse(spend(g), 'removed and added again'); assert.equal((await check(t)).grant, undefined); await t.pins.resetLockout(t.actor(), { userId: 'bo' }); t.members['home/bo'][0] = 'm2' }
  { const g = await get(); await t.pins.change(t.actor(), { userId: 'bo', pin: '1234' }); await refuse(spend(g), 'PIN changed'); await t.pins.change(t.actor(), { userId: 'bo', pin: PIN }) }
  { const g = await get(); await t.pins.disable(t.actor(), { userId: 'bo' }); await refuse(spend(g), 'disabled'); await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN }); await refuse(spend(g), 'enabled again') }
  { // A PIN change that lands while the check is running.
    const add = t.store.addGrant
    t.store.addGrant = async row => { t.store.addGrant = add; await t.pins.change(t.actor(), { userId: 'bo', pin: PIN }); await add(row) }
    await refuse(spend(await get()), 'PIN changed during the check')
  }

  // Reads and writes never mix, and open entities stay open.
  const view = { action: 'readSnapshot', args: {}, expectedRevision: 0, requestId: 'view' }
  const { grant } = await check(t, PIN, { entityId: 'camera', command: view })
  const read = (entityId, grant) => t.pins.read(t.actor(), { entityId, grant })
  await assert.rejects(spend({ entityId: 'camera', command: view, grant }), code(400))
  await refuse(read('camera'))
  assert.equal((await read('camera', grant)).userId, 'bo')
  await refuse(read('camera', grant))
  const write = await get()
  await refuse(read('camera', write.grant))
  await assert.rejects(check(t, PIN, { command: { ...view, expectedRevision: 1 } }), code(400))
  assert.equal((await read('lock')).userId, null)
  assert.equal(await spend({ entityId: 'lamp', command: unlock() }), null)
  for (const none of [undefined, null, '', 'x'.repeat(43), 'x'.repeat(1e6), {}]) await refuse(spend({ command: unlock(), grant: none }))
  await assert.rejects(spend({ entityId: 'nope', command: unlock() }), code(404))
}

{ // Managing needs an owner with a fresh sign-in. Machines are refused everywhere.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const input = { userId: 'bo', pin: PIN, attempts: 5, retrySeconds: 60, entityId: 'lock', secure: false }
  const managed = ['enroll', 'change', 'disable', 'resetLockout', 'setLimits', 'setProtection']
  for (const name of managed) {
    await assert.rejects(t.pins[name](t.actor('cy'), input), code(403, 'NOT_ALLOWED'), name)
    for (const signedInAt of [t.now() - 600_000, t.now() + 60_000, NaN, undefined]) {
      await assert.rejects(t.pins[name](t.actor('ann', { signedInAt }), input), code(403, 'NOT_FRESH'), name)
    }
  }
  for (const name of [...managed, 'changeOwn', 'verify', 'run', 'read', 'profiles', 'history', 'limits']) {
    const second = name === 'profiles' ? 'lamp' : { ...input, command: unlock(), entityId: 'lamp' }
    for (const person of [false, undefined, 'yes']) await assert.rejects(t.pins[name](t.actor('ann', { person }), second), code(403, 'NOT_A_PERSON'), name)
    await assert.rejects(t.pins[name]({ ...t.actor(), sessionId: '' }, second), code(401), name)
  }
  await t.pins.setLimits(t.actor(), { attempts: 1, retrySeconds: 5 })
  assert.deepEqual(await t.pins.limits(t.actor()), { attempts: 1, retrySeconds: 5, pinLength: 6 })
  assert.deepEqual(await check(t, WRONG), { remaining: 0, lockedUntil: t.now() + 5000 })
  for (const bad of [{ attempts: 0, retrySeconds: 5 }, { attempts: 11, retrySeconds: 5 }, { attempts: 3, retrySeconds: 0 }, { attempts: '3', retrySeconds: 5 }, {}, null]) await assert.rejects(t.pins.setLimits(t.actor(), bad), code(400))

  await t.pins.setProtection(t.actor(), { entityId: 'lock', secure: false })
  assert.equal(await send(t, { command: unlock() }), null)
  await t.pins.setProtection(t.actor(), { entityId: 'lamp', secure: true })
  await assert.rejects(send(t, { entityId: 'lamp', command: unlock() }), code(403, 'GRANT_REQUIRED'))
  assert.deepEqual(await t.pins.protection('home', 'bare'), { id: 'bare', write: true, view: true }, 'protected unless the server says otherwise')
  assert.deepEqual(await t.pins.protection('cabin', 'lock'), { id: 'lock', write: true, view: false }, 'another organization keeps its own rules')

  await assert.rejects(t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN }), code(409))
  await assert.rejects(t.pins.change(t.actor(), { userId: 'cy', pin: PIN }), code(409))
  await assert.rejects(t.pins.enroll(t.actor(), { userId: 'dee', pin: PIN }), code(404), 'someone from another organization')
  const race = await Promise.allSettled([1, 2, 3].map(() => t.another().enroll(t.actor(), { userId: 'cy', pin: PIN })))
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1)
  assert.deepEqual(await t.pins.history(t.actor('ann', { organizationId: 'cabin' })), [])
  assert.deepEqual((await history(t)).slice(0, 5), ['enrolled', 'protection-on', 'protection-off', 'locked', 'limits'])
}

{ // Who may use what. The list, the check and the grant all ask the server.
  const t = setup({ options: { allowed: ({ userId, entityId, action }) => !(userId === 'cy' && entityId === 'lock') && !(userId === 'bo' && action === 'secret') } })
  for (const userId of ['ann', 'bo', 'cy']) await t.pins.enroll(t.actor(), { userId, pin: PIN })
  assert.deepEqual((await t.pins.profiles(t.actor(), 'lock')).map(p => p.name), ['Ann', 'Bo'])
  assert.deepEqual(await t.pins.profiles(t.actor('bo'), 'camera').then(list => list[2]), { id: 'cy', name: 'Cy', length: 6, lockedUntil: 0 })
  await assert.rejects(t.pins.profiles(t.actor('bo')), code(403))
  await assert.rejects(t.pins.profiles(t.actor('cy'), 'lock'), code(403))
  await assert.rejects(t.pins.read(t.actor('cy'), { entityId: 'lock' }), code(403, 'NOT_ALLOWED'))
  await assert.rejects(send(t, { command: unlock() }, t.actor('cy')), code(403, 'NOT_ALLOWED'))
  assert.equal((await check(t, PIN, { userId: 'cy' })).remaining, 2)
  assert.equal((await check(t, PIN, { command: unlock({ action: 'secret' }) })).remaining, 2)
}

{ // Malformed and huge input is refused before anything is counted.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const long = 'x'.repeat(1e6)
  const args = Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, 1]))
  for (const command of [null, [], 'x', {}, unlock({ action: long }), unlock({ action: '' }), unlock({ action: '1234' }), unlock({ action: 'a\nb' }), unlock({ requestId: long }),
    unlock({ requestId: 'a b' }), unlock({ requestId: 5 }), unlock({ expectedRevision: -1 }), unlock({ expectedRevision: 1.5 }), unlock({ expectedRevision: '7' }), unlock({ args: null }),
    unlock({ args: [] }), unlock({ args }), unlock({ args: { a: null } }), unlock({ args: { a: {} } }), unlock({ args: { a: NaN } }), unlock({ args: { a: long } }),
    unlock({ args: { a: Array(1001).fill(1) } }), unlock({ args: { a: ['x'] } }), unlock({ args: { [long]: 1 } })]) await assert.rejects(check(t, PIN, { command }), code(400))
  for (const userId of [null, '', ' ', 5, {}, long, 'a\u0000']) await assert.rejects(check(t, PIN, { userId }), code(400))
  for (const entityId of [null, '', '.', '..', long, 'a\n']) await assert.rejects(check(t, PIN, { entityId }), code(400))
  assert.ok((await check(t, PIN, { command: unlock({ args: JSON.parse('{"__proto__":1}') }) })).grant)
  assert.equal(({}).polluted, undefined)
  assert.equal((await history(t)).length, 2, 'only the enrolment and the good check')
}

// The findings of the first security review, one block each.

{ // 1. Too many requests: per session, person and organization, few hashes at once, and no rows for made-up names.
  const t = setup({ options: { rate: undefined } })
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const ask = (user, sessionId, userId = 'bo') => check(t, WRONG, { userId }, t.actor(user, { sessionId }))
  const next = (Math.floor(start / 10_000) + 1) * 10_000
  for (let i = 0; i < 10; i++) assert.notEqual((await ask('p0', 'a', 'nobody' + i)).lockedUntil, next)
  assert.deepEqual(await ask('p0', 'a'), { remaining: 0, lockedUntil: next }, 'one session')
  for (let i = 0; i < 20; i++) await ask('p0', 'b' + i, 'nobody' + i)
  assert.equal((await ask('p0', 'c')).lockedUntil, next, 'one person with many sessions')
  assert.notEqual((await ask('p1', 'd')).lockedUntil, next, 'someone else can go on')
  for (let i = 0; i < 69; i++) await ask('p' + (2 + i % 9), 'e' + i, 'nobody')
  assert.equal((await ask('p11', 'f')).lockedUntil, next, 'the whole organization')
  t.wait(10_000)
  assert.notEqual((await ask('p0', 'a', 'someone')).lockedUntil, next + 10_000)

  const before = JSON.parse(t.store.dump())
  assert.equal(before[1].length, 2, 'counters only for the real person')
  const rows = (await t.pins.history(t.actor())).filter(e => e.result === 'unknown-person')
  assert.equal(rows.length, new Set(rows.map(e => e.actorId)).size, 'one row for each person who tries')
  assert.ok(rows.every(e => e.userId === '' && !JSON.stringify(e).includes('nobody')))

  // 20 at once in one process: two are looked at, the others hear it at once and use up no try.
  const busy = setup()
  await busy.pins.enroll(busy.actor(), { userId: 'bo', pin: PIN })
  await check(busy, PIN)
  const from = performance.now(), quick = []
  const all = await Promise.all(Array.from({ length: 20 }, (_, i) => check(busy, WRONG, {}, busy.actor('p' + i % 12)).then(r => { quick.push(performance.now() - from); return r })))
  assert.equal(all.filter(r => r.remaining === 2).length, 2)
  assert.equal(all.filter(r => r.lockedUntil === start + 1000).length, 18)
  assert.ok(quick[17] < quick[19] / 2, 'the refused ones do not wait')
  await assert.doesNotReject(busy.pins.change(busy.actor(), { userId: 'bo', pin: PIN }))
}

{ // 2. A store that cannot undo is refused before the first PIN. This one is Drizzle on better-sqlite3 with transactions "on".
  const plugin = relayPin({ secret, isPerson: () => true, entity: async () => null, read: async () => {}, command: async () => {} })
  const schema = {}
  const raw = new Client(':memory:')
  for (const [name, { fields }] of Object.entries(plugin.schema)) {
    const columns = Object.entries(fields).map(([field, { type, unique }]) => [field, type, unique])
    raw.exec(`CREATE TABLE ${name} (id TEXT PRIMARY KEY, ${columns.map(([field, type, unique]) => '"' + field + '"' + (type === 'number' ? ' INTEGER' : ' TEXT') + (unique ? ' UNIQUE' : ''))})`)
    schema[name] = sqliteTable(name, { id: text('id').primaryKey(), ...Object.fromEntries(columns.map(([field, type]) => [field, type === 'number' ? integer(field) : text(field)])) })
  }
  for (const transaction of [true, false]) {
    const db = drizzle(raw, { schema })
    const store = betterAuthPinStore(drizzleAdapter(db, { provider: 'sqlite', schema, transaction })({ plugins: [plugin], logger: { disabled: true } }))
    const t = setup({ store })
    await assert.rejects(t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN }), error => code(503, 'STORE_UNSAFE')(error) && /SERVER\.md/.test(error.message))
    await assert.rejects(check(t), code(503, 'STORE_UNSAFE'))
    await assert.rejects(send(t, { entityId: 'lamp', command: unlock() }), code(503, 'STORE_UNSAFE'))
    assert.deepEqual([await store.profiles('home'), raw.prepare('SELECT * FROM relayPinGrant').all()], [[], []])
  }
  const good = setup({ store: sqlitePinStore(raw, work => raw.transaction(work)()) })
  await good.pins.enroll(good.actor(), { userId: 'bo', pin: PIN })
  const command = unlock(), { grant } = await check(good, PIN, { command })
  assert.equal(await send(good, { command, grant }), 'bo')
}

{ // 3. What happened to a command is never guessed.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const stateOf = command => JSON.parse(t.store.dump())[3].find(row => row.requestId === command.requestId)?.state
  let runs = 0
  const go = async (device, protect = true) => {
    const command = unlock(), entityId = protect ? 'lock' : 'lamp'
    const grant = protect ? (await check(t, PIN, { command })).grant : undefined
    const again = () => send(t, { entityId, command, grant }, t.actor(), async () => { runs++ })
    return { command, again, result: send(t, { entityId, command, grant }, t.actor(), () => { assert.equal(stateOf(command), 'started', 'saved before the device is called'); return device() }) }
  }
  const outcome = (status, name, state) => error => code(status, name)(error) && error.state === state
  for (const protect of [true, false]) {
    const cases = [
      [async () => { throw new CommandRefused(422) }, outcome(422, 'REFUSED', 'failed'), 'failed', outcome(409, 'REPEATED', 'failed')],
      ...[Object.assign(new Error('timeout'), { status: 408 }), Object.assign(new Error(), { status: 409 }), new PinError(403, 'X', 'x'), new Error('ECONNREFUSED'), null].map(error =>
        [async () => { throw error }, outcome(504, 'OUTCOME_UNKNOWN', 'unknown'), 'unknown', outcome(504, 'OUTCOME_UNKNOWN', 'unknown')]),
      [() => { throw new Error('at once') }, outcome(504, 'OUTCOME_UNKNOWN', 'unknown'), 'unknown', outcome(504, 'OUTCOME_UNKNOWN', 'unknown')],
    ]
    for (const [device, answer, state, repeated] of cases) {
      const one = await go(device, protect)
      await assert.rejects(one.result, error => answer(error) && (state !== 'unknown' || /Look at the device/.test(error.message)))
      assert.equal(stateOf(one.command), state)
      await assert.rejects(one.again(), repeated)
    }
    const fine = await go(async () => 'open', protect)
    assert.equal(await fine.result, 'open')
    assert.equal(stateOf(fine.command), 'done')
    await assert.rejects(fine.again(), outcome(409, 'REPEATED', 'done'))
    // Again while it still runs, by someone else, and with other values.
    let finish
    const slow = await go(() => new Promise(done => { finish = done }), protect)
    while (!finish) await new Promise(setImmediate)
    await assert.rejects(slow.again(), outcome(504, 'OUTCOME_UNKNOWN', 'started'))
    await assert.rejects(send(t, { entityId: protect ? 'lock' : 'lamp', command: slow.command }, t.actor('cy')), code(409, 'REQUEST_USED'))
    await assert.rejects(send(t, { entityId: protect ? 'lock' : 'lamp', command: { ...slow.command, expectedRevision: 9 } }), code(409, 'REQUEST_USED'))
    finish('late')
    assert.equal(await slow.result, 'late')
  }
  assert.equal(runs, 0, 'a request ID never runs twice')
  { // Two grants for one request ID, used at the same time.
    const command = unlock(), grants = [await check(t, PIN, { command }), await check(t, PIN, { command })]
    const both = await Promise.allSettled(grants.map(({ grant }) => send(t, { command, grant })))
    assert.deepEqual(both.map(r => r.status).sort(), ['fulfilled', 'rejected'])
    // The second one comes while the first runs, or just after it.
    assert.ok(['started', 'done'].includes(both.find(r => r.reason).reason.state))
    assert.equal(t.calls.filter(call => call.command.requestId === command.requestId).length, 1)
  }
  { // The history and the record fail after the grant is used up: the command runs and its result comes back.
    const ready = async () => { const command = unlock(); return { command, grant: (await check(t, PIN, { command })).grant } }
    const { addEvent, finishCommand } = t.store
    const [first, second, third] = [await ready(), await ready(), await ready()]
    t.store.addEvent = t.store.finishCommand = async () => { throw new Error('disk full') }
    assert.equal(await send(t, first), 'bo')
    await assert.rejects(send(t, second, t.actor(), async () => { throw new CommandRefused() }), outcome(409, 'REFUSED', 'failed'))
    await assert.rejects(send(t, third, t.actor(), async () => { throw new Error() }), outcome(504, 'OUTCOME_UNKNOWN', 'unknown'))
    Object.assign(t.store, { addEvent, finishCommand })
    assert.ok(t.events.some(event => event.result === 'history-failed'))
    await assert.rejects(send(t, first), outcome(504, 'OUTCOME_UNKNOWN', 'started'), 'without a saved end the answer is "unknown"')
  }
  assert.deepEqual([...new Set(await history(t))].sort(), ['done', 'enrolled', 'failed', 'unknown', 'used', 'verified'])
}

{ // 5. One member cannot keep the owner out. The owner sees who tried. All together there is still an end.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'ann', pin: PIN })
  const guess = who => check(t, WRONG, { userId: 'ann' }, t.actor(who))
  const mine = () => check(t, PIN, { userId: 'ann' })
  for (let i = 0; i < 6; i++) await guess('cy')
  assert.ok((await guess('cy')).lockedUntil > start)
  assert.ok((await mine()).grant, 'the owner still gets in')
  assert.deepEqual([(await t.pins.profiles(t.actor('cy'), 'lock'))[0].lockedUntil > start, (await t.pins.profiles(t.actor(), 'lock'))[0].lockedUntil], [true, 0])
  const last = (await t.pins.history(t.actor())).find(event => event.result === 'locked')
  assert.deepEqual([last.actorName, last.userName, last.entityId], ['Cy', 'Ann', 'lock'])
  assert.ok(t.events.some(event => event.result === 'locked' && event.actorId === 'cy'), 'onEvent tells the host')

  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) await guess('p' + i)
  assert.ok((await guess('p9')).lockedUntil > start, 'many members together')
  assert.equal((await mine()).grant, undefined)
  // The owner ends all of it.
  await t.pins.resetLockout(t.actor(), { userId: 'ann' })
  assert.ok((await mine()).grant)
  assert.equal((await guess('cy')).remaining, 2)
}

{ // 6. Right PINs in between do not give more guesses. At 50 the PIN is off, until a new one.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  let wrong = 0
  while (wrong < 49) {
    t.wait(3_600_000)
    const { grant, remaining } = await check(t, WRONG, {}, t.actor('cy'))
    assert.equal(grant, undefined)
    if (remaining || t.events.at(-1).result === 'locked') wrong++
    assert.ok((await check(t)).grant, 'still on after ' + wrong)
  }
  t.wait(8 * 86_400_000) // purge must not forget the total
  await t.pins.resetLockout(t.actor(), { userId: 'bo' })
  const command = unlock(), { grant } = await check(t, PIN, { command })
  assert.equal((await check(t, WRONG)).remaining, 2, 'the answer does not tell')
  assert.deepEqual(t.events.slice(-2).map(event => event.result), ['denied', 'switched-off'])
  await assert.rejects(send(t, { command, grant }), code(403, 'GRANT_REQUIRED'))
  assert.equal((await check(t)).grant, undefined)
  assert.deepEqual(await t.pins.profiles(t.actor()), [])
  await t.pins.resetLockout(t.actor(), { userId: 'bo' })
  assert.equal((await check(t)).grant, undefined, 'a reset is not enough')

  // Only an owner gives a new one. On a shared screen, a fresh sign-in could be used by the person who guessed. The count starts over.
  for (const input of [{ pin: '654321' }, { current: PIN, pin: '654321' }]) await assert.rejects(t.pins.changeOwn(t.actor('bo'), input), code(409, 'CONFLICT'))
  await assert.rejects(t.pins.change(t.actor(), { userId: 'bo', pin: '654321' }), code(409, 'CONFLICT'))
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: '654321' })
  await t.pins.resetLockout(t.actor(), { userId: 'bo' })
  assert.equal((await check(t, WRONG)).remaining, 2)
  assert.ok((await check(t, '654321')).grant)

  // The limits are options.
  const short = setup({ options: { wrongTriesPerPin: 2, longestWaitSeconds: 10 } })
  await short.pins.enroll(short.actor(), { userId: 'bo', pin: PIN })
  await check(short, WRONG)
  await check(short, WRONG)
  assert.equal(short.events.at(-1).result, 'switched-off')
  assert.deepEqual(await check(short, PIN), { remaining: 0, lockedUntil: start + 10_000 })
  await short.pins.enroll(short.actor(), { userId: 'bo', pin: PIN })
  assert.ok((await check(short)).grant, 'the owner gives a new one')
}

{ // People change their own PIN.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  const own = (input, changes) => t.pins.changeOwn(t.actor('bo', changes), { current: PIN, pin: '123456', ...input })
  for (const signedInAt of [t.now() - 600_000, t.now() + 60_000]) await assert.rejects(own({}, { signedInAt }), code(403, 'NOT_FRESH'))
  await assert.rejects(t.pins.changeOwn(t.actor('cy'), { current: PIN, pin: '123456' }), code(409), 'enrolling stays with the owner')
  for (const bad of [{ current: undefined }, { pin: '12' }, { pin: undefined }]) await assert.rejects(own(bad), code(400))
  const command = unlock(), { grant } = await check(t, PIN, { command })
  // Wrong ones count on the same counter, and a userId in the input changes nothing.
  assert.deepEqual(await own({ current: WRONG, userId: 'ann' }), { remaining: 2, lockedUntil: 0 })
  assert.equal((await check(t, WRONG, {}, t.actor('bo'))).remaining, 1)
  // Someone else's lockout is still there afterwards.
  for (let i = 0; i < 3; i++) await check(t, WRONG, {}, t.actor('cy'))
  assert.deepEqual(await own(), { ok: true })
  assert.equal((await check(t, '123456', {}, t.actor('cy'))).lockedUntil, start + 30_000)
  await assert.rejects(send(t, { command, grant }), code(403, 'GRANT_REQUIRED'))
  assert.ok((await check(t, '123456', {}, t.actor('bo'))).grant)
  assert.ok((await history(t)).includes('changed-own'))
  for (let i = 0; i < 3; i++) await own({ current: WRONG })
  assert.equal((await own({ current: '123456' })).lockedUntil, start + 30_000, 'not during a lockout')
  await t.pins.disable(t.actor(), { userId: 'bo' })
  await assert.rejects(own(), code(409), 'what the owner disabled stays off')

  const off = setup({ options: { ownChange: false } })
  await off.pins.enroll(off.actor(), { userId: 'bo', pin: PIN })
  await assert.rejects(off.pins.changeOwn(off.actor('bo'), { current: PIN, pin: '123456' }), code(403, 'NOT_ALLOWED'))
}

{ // 7. Another spelling is the same entity, in every call.
  const t = setup({ options: { allowed: ({ userId, entityId }) => entityId === entityId.toLowerCase() && !(userId === 'cy' && entityId === 'lock') } })
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  await t.pins.setProtection(t.actor(), { entityId: 'LAMP', secure: true })
  assert.deepEqual(await t.pins.protection('home', 'lamp'), { id: 'lamp', write: true, view: true })
  for (const entityId of ['lamp', 'Lamp', 'LAMP']) await assert.rejects(send(t, { entityId, command: unlock() }), code(403, 'GRANT_REQUIRED'))
  const command = unlock(), { grant } = await check(t, PIN, { entityId: 'LOCK', command })
  await send(t, { entityId: 'Lock', command, grant })
  assert.equal(t.calls[0].entityId, 'lock', 'the device gets the one true name')
  await assert.rejects(t.pins.profiles(t.actor('cy'), 'LOCK'), code(403))
  await assert.rejects(t.pins.read(t.actor(), { entityId: 'CAMERA' }), code(403, 'GRANT_REQUIRED'))
  assert.ok((await t.pins.history(t.actor())).every(event => event.entityId === event.entityId.toLowerCase()))
}

{ // Low: purge runs at most once a minute, and the clock cannot stop it.
  const t = setup(), purge = t.store.purge, at = []
  t.store.purge = async (...args) => { at.push(args); await purge(...args) }
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  await check(t)
  await check(t, WRONG)
  t.wait(59_999)
  await check(t)
  assert.equal(at.length, 1)
  assert.equal(JSON.parse(t.store.dump())[2].length, 2)
  t.wait(1)
  await check(t)
  assert.deepEqual(at[1], [start + 60_000, start + 60_000 - 7 * 86_400_000])
  assert.equal(JSON.parse(t.store.dump())[2].length, 2, 'expired grants are gone')
  t.wait(-86_400_000)
  await check(t)
  assert.equal(at.length, 3)
}

{ // Low: a new PIN from the owner ends the lockout. A broken onEvent changes nothing.
  const t = setup({ options: { onEvent() { throw new Error('mail is down') } } })
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  for (let i = 0; i < 3; i++) await check(t, WRONG)
  assert.ok((await check(t)).lockedUntil)
  await t.pins.change(t.actor(), { userId: 'bo', pin: '123456' })
  assert.ok((await check(t, '123456')).grant)
}
console.log('Server checks passed: hashing, equal answers, limits under 50 parallel tries, restart, single-use grants, outcomes, owner rules, input.')
