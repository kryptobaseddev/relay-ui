import assert from 'node:assert/strict'
import { PinVault } from './src/PinVault.ts'
import { cards } from './src/catalog.ts'

// Synthetic fixtures exercise leading zeroes and all three lengths.
let now = 1_800_000_000_000
const vault = new PinVault({}, () => now)
const ownerPin = '0029'
const memberPin = '030491'
const replacement = '00918273'
assert.deepEqual(vault.users, [])
assert.deepEqual(vault.policy, { attempts: 3, retrySeconds: 30 })
assert.equal(vault.version, 0)
assert.deepEqual(cards.filter(c => vault.isSecure(c.id)).map(c => c.id).sort(), ['alarm','lock'])

let updates = 0
const stop = vault.subscribe(() => updates++)
await assert.rejects(vault.addUser(' ', ownerPin, ownerPin))
await assert.rejects(vault.addUser('Owner', ownerPin, '1234'))
for (const bad of ['000', '10012', '1234567', '123456789', 'ABCD', '12 3', ' 0123', 1234]) {
  await assert.rejects(vault.addUser('Owner', bad, bad))
}
assert.equal(vault.users.length, 0)
assert.equal(vault.version, 0)

const enrollment = await Promise.allSettled([
  vault.addUser('  Alex  ', ownerPin, ownerPin),
  vault.addUser('aLeX', ownerPin, ownerPin),
  vault.addUser('Sam', memberPin, memberPin),
])
assert.deepEqual(enrollment.map(r => r.status), ['fulfilled','rejected','fulfilled'])
const [owner, member] = vault.users
assert.equal(owner.name, 'Alex')
assert.equal(owner.role, 'Owner')
assert.equal(member.role, 'Member')
assert.equal(owner.length, 4)
assert.equal(member.length, 6)
assert.notEqual(owner.id, member.id)
assert.throws(() => vault.setEnabled(owner.id, false))
assert.throws(() => vault.removeUser(owner.id))
assert.equal((await vault.verify('missing', ownerPin, 'alarm', 'Arm')).ok, false)
assert.equal((await vault.verify(member.id, memberPin, 'access', 'Settings', true)).ok, false)
assert.equal(vault.history[0].outcome, 'Owner required')
assert.equal((await vault.verify(owner.id, ownerPin, 'access', 'Settings', true)).ok, true)
assert.equal(vault.users[0].lastUsed, now)

for (const {id} of cards) {
  const original = vault.isSecure(id)
  vault.setSecure(id, !original)
  assert.equal(vault.isSecure(id), !original)
  vault.setSecure(id, original)
  assert.equal(vault.isSecure(id), original)
}
for (const invalid of [{attempts: 0}, {attempts: 11}, {attempts: 1.2}, {retrySeconds: 0}, {retrySeconds: 3601}, {retrySeconds: NaN}]) {
  assert.throws(() => new PinVault(invalid))
  assert.throws(() => vault.setPolicy({ ...vault.policy, ...invalid }))
}
vault.setPolicy({ attempts: 2, retrySeconds: 7 })
const [first, second, third] = await Promise.all([
  vault.verify(member.id, '111111', 'alarm', 'Disarm'),
  vault.verify(member.id, '222222', 'lock', 'Unlock'),
  vault.verify(member.id, memberPin, 'alarm', 'Disarm'),
])
assert.equal(first.remaining, 1)
assert.equal(first.ok, false)
assert.equal(second.remaining, 0)
assert.equal(second.ok, false)
assert.equal(second.lockedUntil, now + 7000)
assert.equal(third.ok, false)
assert.equal(third.lockedUntil, second.lockedUntil)
assert.equal(vault.users[1].lastUsed, null)
assert.equal((await vault.verify(owner.id, ownerPin, 'lock', 'Unlock')).ok, true)
assert.equal(vault.users[1].failures, 2)
vault.setPolicy({ attempts: 3, retrySeconds: 1 })
now += 6999
assert.equal((await vault.verify(member.id, memberPin, 'alarm', 'Arm')).ok, false)
now += 1
assert.equal(vault.users[1].failures, 0)
assert.equal(vault.users[1].lockedUntil, 0)
assert.equal((await vault.verify(member.id, memberPin, 'alarm', 'Arm')).ok, true)
assert.deepEqual(vault.history[0], {
  at: now, userId: member.id, name: 'Sam', cardId: 'alarm', action: 'Arm', outcome: 'Allowed',
})
assert.equal(vault.users[1].lastUsed, now)
assert.equal((await vault.verify(member.id, ownerPin, 'lock', 'Lock')).ok, false)
assert.equal((await vault.verify(member.id, memberPin, 'lock', 'Lock')).ok, true)
assert.equal(vault.users[1].failures, 0)

await assert.rejects(vault.changePin(member.id, replacement, memberPin))
await vault.changePin(member.id, replacement, replacement)
assert.equal(vault.users[1].length, 8)
assert.equal((await vault.verify(member.id, memberPin, 'alarm', 'Disarm')).ok, false)
assert.equal((await vault.verify(member.id, replacement, 'alarm', 'Disarm')).ok, true)
vault.setEnabled(member.id, false)
assert.equal((await vault.verify(member.id, replacement, 'alarm', 'Disarm')).ok, false)
assert.equal(vault.history[0].outcome, 'Disabled')
vault.setEnabled(member.id, true)
assert.equal((await vault.verify(member.id, replacement, 'alarm', 'Disarm')).ok, true)
assert.equal(updates, vault.version)
stop()
const before = updates

// Neither an exported record nor a mutated snapshot grants access.
const data = { users: vault.users, history: vault.history, policy: vault.policy, vault }
const encoded = JSON.stringify(data)
for (const pin of [ownerPin, memberPin, replacement]) assert.ok(!encoded.includes('"' + pin + '"'))
assert.doesNotMatch(encoded, /verifier|salt|credential/i)
assert.deepEqual(JSON.parse(JSON.stringify(vault)), {})
data.users[1].role = 'Owner'
data.policy.attempts = 99
data.history[0].name = 'Rewritten'
assert.equal(vault.users[1].role, 'Member')
assert.equal(vault.policy.attempts, 3)
assert.equal(vault.history[0].name, 'Sam')

vault.removeUser(member.id)
assert.equal(vault.users.length, 1)
assert.equal((await vault.verify(member.id, replacement, 'alarm', 'Arm')).ok, false)
assert.equal(vault.history[0].outcome, 'Unknown user')
for (let i = 0; i < 210; i++) vault.setSecure('thermostat', i % 2 === 0)
assert.equal(vault.history.length, 200)
assert.equal(updates, before)
assert.equal(new PinVault().users.length, 0)

console.log('PIN tests passed: 4/6/8 digits, enrollment, changes, roles, ' + cards.length +
  ' secure flags, concurrent checks, retry timing, user attribution, audit privacy and cleanup.')
