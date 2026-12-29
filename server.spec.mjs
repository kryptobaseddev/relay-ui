// The server part without any framework: rules, limits, grants. Every store runs the same contract.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { sqlitePinStore } from './examples/sqlite-store.mjs'
import { createPins, PinError } from './src/server/pins.ts'
import { checkPinStore } from './src/server/check-store.ts'
import { memoryPinStore } from './src/server/memory.ts'

const secret = 'test secret for these checks only, 40 ch'
const start = 1_900_000_000_000
const PIN = '048213', WRONG = '999999'

function setup(more = {}) {
  let time = start
  const store = more.store ?? memoryPinStore()
  const members = { 'home/ann': ['m1', 'owner', 'Ann'], 'home/bo': ['m2', 'member', 'Bo'], 'home/cy': ['m3', 'member', 'Cy'], 'cabin/ann': ['m4', 'owner', 'Ann'], 'cabin/dee': ['m5', 'member', 'Dee'] }
  const pins = createPins({
    store, secret, now: () => time,
    member: async (org, user) => { const m = members[org + '/' + user]; return m ? { memberId: m[0], role: m[1], name: m[2] } : null },
    entity: async (_org, id) => ({ lock: { view: false }, camera: {}, lamp: { secure: false }, bare: {} })[id] ?? null,
    ...more.options,
  })
  const actor = (user = 'ann', changes = {}) => {
    const org = changes.organizationId ?? 'home', m = members[org + '/' + user]
    return { organizationId: org, userId: user, role: m?.[1] ?? 'none', memberId: m?.[0] ?? 'none', sessionId: 's-' + user, signedInAt: time, person: true, ...changes }
  }
  return { pins, store, members, actor, now: () => time, wait: ms => { time += ms } }
}
let serial = 0
const unlock = (changes = {}) => ({ action: 'setLocked', args: { locked: false }, expectedRevision: 7, requestId: 'r-' + ++serial, ...changes })
const code = (status, name) => error => error instanceof PinError && error.status === status && (!name || error.code === name)
const check = (t, pin = PIN, changes = {}, who = t.actor()) => t.pins.verify(who, { entityId: 'lock', userId: 'bo', pin, command: unlock(), ...changes })
const history = async t => (await t.pins.history(t.actor(), { limit: 200 })).map(event => event.result)

// Stores
await checkPinStore(memoryPinStore())
await checkPinStore(sqlitePinStore(new DatabaseSync(':memory:')))
{ // The contract notices a store that reads first and writes later.
  const slow = memoryPinStore(), save = slow.saveCounter, seen = new Map()
  slow.saveCounter = async row => { const fits = (seen.get(row.slot) ?? 0) === row.rev - 1; await null; if (fits) seen.set(row.slot, row.rev); await save(row); return fits }
  await assert.rejects(checkPinStore(slow), /parallel counts/)
  const twice = memoryPinStore(), take = twice.takeGrant
  twice.takeGrant = async (slot, use) => { const found = await twice.grant(slot); await take(slot, use); return !!found }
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
  const other = createPins({ store: t.store, secret: secret.replace('test', 'else'), now: t.now, member: async () => ({ memberId: 'm2', role: 'member', name: '' }), entity: async () => ({}) })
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
  const many = () => Promise.all(Array.from({ length: 50 }, (_, i) => check(t, WRONG, {}, t.actor(i % 2 ? 'ann' : 'cy', { sessionId: 's' + i }))))
  const answers = await many()
  assert.equal(answers.filter(a => a.remaining > 0).length, 2)
  const log = await history(t)
  assert.equal(log.filter(r => r === 'denied').length + log.filter(r => r === 'locked').length, 3, 'exactly three PINs were looked at')
  assert.deepEqual(await check(t), { remaining: 0, lockedUntil: start + 30_000 }, 'the right PIN does not help during a lockout')

  // The wait doubles, up to a day.
  const waits = []
  for (let round = 0; round < 14; round++) {
    const { lockedUntil } = await check(t)
    waits.push((lockedUntil - t.now()) / 1000)
    t.wait(lockedUntil - t.now())
    for (let i = 0; i < 3; i++) await check(t, WRONG)
  }
  assert.deepEqual(waits.slice(0, 4), [30, 60, 120, 240])
  assert.equal(waits.at(-1), 86_400)

  // Only the owner, freshly signed in, can end it early.
  await assert.rejects(t.pins.resetLockout(t.actor('cy'), { userId: 'bo' }), code(403, 'NOT_ALLOWED'))
  await assert.rejects(t.pins.resetLockout(t.actor('ann', { signedInAt: t.now() - 600_000 }), { userId: 'bo' }), code(403, 'NOT_FRESH'))
  await t.pins.resetLockout(t.actor(), { userId: 'bo' })
  assert.ok((await check(t)).grant)
}

{ // One right PIN among many wrong ones does not open more tries for the others.
  const t = setup()
  await t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN })
  await Promise.all([check(t), ...Array.from({ length: 49 }, () => check(t, WRONG))])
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
    // The clock moves back: the lockout stays.
    t.wait(-3_600_000)
    assert.deepEqual(await check(t), { remaining: 0, lockedUntil: start + 30_000 })
    db.close()
  } finally { rmSync(folder, { recursive: true, force: true }) }
}

{ // A grant works once, for exactly what was checked.
  const t = setup()
  for (const userId of ['ann', 'bo']) await t.pins.enroll(t.actor(), { userId, pin: PIN })
  await t.pins.enroll(t.actor('ann', { organizationId: 'cabin' }), { userId: 'ann', pin: PIN })
  const get = async (command = unlock(), who = t.actor()) => ({ command, grant: (await check(t, PIN, { command }, who)).grant })
  const spend = (input, who = t.actor()) => t.pins.spend(who, { entityId: 'lock', ...input })
  const refuse = (work, note) => assert.rejects(work, code(403, 'GRANT_REQUIRED'), note)

  const one = await get()
  assert.equal(await spend(one), 'bo')
  assert.deepEqual(t.store.uses.map(use => [use.actorId, use.userId, use.entityId, use.command.requestId]), [['ann', 'bo', 'lock', one.command.requestId]])
  await refuse(spend(one), 'replay')
  const race = await get()
  const results = await Promise.allSettled(Array.from({ length: 50 }, () => spend(race)))
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(t.store.uses.length, 2)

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
  { const { command, grant } = await get(); await refuse(t.pins.spend(t.actor(), { entityId: 'camera', command, grant }), 'entity') }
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
  await assert.rejects(t.pins.spend(t.actor(), { entityId: 'camera', command: view, grant }), code(400))
  await refuse(t.pins.spend(t.actor(), { entityId: 'camera' }))
  assert.equal(await t.pins.spend(t.actor(), { entityId: 'camera', grant }), 'bo')
  await refuse(t.pins.spend(t.actor(), { entityId: 'camera', grant }))
  const write = await get(unlock(), t.actor())
  await refuse(t.pins.spend(t.actor(), { entityId: 'camera', grant: write.grant }))
  await assert.rejects(check(t, PIN, { command: { ...view, expectedRevision: 1 } }), code(400))
  assert.equal(await t.pins.spend(t.actor(), { entityId: 'lock' }), null)
  assert.equal(await t.pins.spend(t.actor(), { entityId: 'lamp', command: unlock() }), null)
  for (const none of [undefined, null, '', 'x'.repeat(43), 'x'.repeat(1e6), {}]) await refuse(spend({ command: unlock(), grant: none }))
  await assert.rejects(t.pins.spend(t.actor(), { entityId: 'nope', command: unlock() }), code(404))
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
  for (const name of [...managed, 'verify', 'spend', 'profiles', 'history', 'limits']) {
    const second = name === 'profiles' ? 'lamp' : { ...input, command: unlock(), entityId: 'lamp' }
    for (const person of [false, undefined, 'yes']) await assert.rejects(t.pins[name](t.actor('ann', { person }), second), code(403, 'NOT_A_PERSON'), name)
    await assert.rejects(t.pins[name]({ ...t.actor(), sessionId: '' }, second), code(401), name)
  }
  await t.pins.setLimits(t.actor(), { attempts: 1, retrySeconds: 5 })
  assert.deepEqual(await t.pins.limits(t.actor()), { attempts: 1, retrySeconds: 5 })
  assert.deepEqual(await check(t, WRONG), { remaining: 0, lockedUntil: t.now() + 5000 })
  for (const bad of [{ attempts: 0, retrySeconds: 5 }, { attempts: 11, retrySeconds: 5 }, { attempts: 3, retrySeconds: 0 }, { attempts: '3', retrySeconds: 5 }, {}, null]) await assert.rejects(t.pins.setLimits(t.actor(), bad), code(400))

  await t.pins.setProtection(t.actor(), { entityId: 'lock', secure: false })
  assert.equal(await t.pins.spend(t.actor(), { entityId: 'lock', command: unlock() }), null)
  await t.pins.setProtection(t.actor(), { entityId: 'lamp', secure: true })
  await assert.rejects(t.pins.spend(t.actor(), { entityId: 'lamp', command: unlock() }), code(403, 'GRANT_REQUIRED'))
  assert.deepEqual(await t.pins.protection('home', 'bare'), { write: true, view: true }, 'protected unless the server says otherwise')
  assert.deepEqual(await t.pins.protection('cabin', 'lock'), { write: true, view: false }, 'another organization keeps its own rules')

  await assert.rejects(t.pins.enroll(t.actor(), { userId: 'bo', pin: PIN }), code(409))
  await assert.rejects(t.pins.change(t.actor(), { userId: 'cy', pin: PIN }), code(409))
  await assert.rejects(t.pins.enroll(t.actor(), { userId: 'dee', pin: PIN }), code(404), 'someone from another organization')
  const race = await Promise.allSettled([1, 2, 3].map(() => t.pins.enroll(t.actor(), { userId: 'cy', pin: PIN })))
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
  await assert.rejects(t.pins.spend(t.actor('cy'), { entityId: 'lock' }), code(403, 'NOT_ALLOWED'))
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
console.log('Server checks passed: hashing, equal answers, limits under 50 parallel tries, restart, single-use grants, owner rules, input.')
