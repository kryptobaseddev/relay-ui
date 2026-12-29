import type { PinCommand, PinCounter, PinGrant, PinProfile, PinStore } from './store.ts'

const expect = (ok: unknown, rule: string) => { if (!ok) throw new Error('PIN store: ' + rule) }
const wins = (results: boolean[]) => results.filter(Boolean).length
const all = <T>(work: (index: number) => Promise<T>) => Promise.all(Array.from({ length: 50 }, (_, index) => work(index)))

/**
 * The rules every store must keep. Works with any test runner: it throws on the first broken rule.
 * Give it a new, empty store. Use the same kind of database and connection as in production.
 */
export async function checkPinStore(store: PinStore): Promise<void> {
  const profile = (rev: number, more: Partial<PinProfile> = {}): PinProfile =>
    ({ slot: 'p1', organizationId: 'o1', userId: 'u1', memberId: 'm1', length: 6, hash: 'hash', state: 'on', rev, ...more })
  expect(await store.profile('p1') === null, 'an unknown profile is null')
  expect(!await store.saveProfile(profile(2)), 'rev 2 needs a stored rev 1')
  expect(wins(await all(i => store.saveProfile(profile(1, { hash: 'h' + i })))) === 1, 'only one of many parallel first saves may win')
  expect(!await store.saveProfile(profile(1)), 'a second rev 1 is refused')
  expect(wins(await all(i => store.saveProfile(profile(2, { hash: 'n' + i })))) === 1, 'only one of many parallel changes may win')
  expect(await store.saveProfile(profile(3, { state: 'off', hash: '', length: 8 })), 'the next rev is saved')
  const row = await store.profile('p1')
  expect(row && row.rev === 3 && row.state === 'off' && row.hash === '' && row.length === 8 && row.memberId === 'm1', 'a profile comes back as it was saved')
  await store.saveProfile(profile(1, { slot: 'p2', organizationId: 'o2' }))
  expect((await store.profiles('o1')).length === 1 && (await store.profiles('o3')).length === 0, 'profiles stay inside their organization')

  const time = 1_900_000_000_000 // larger than 32 bits
  const counter = (rev: number, more: Partial<PinCounter> = {}): PinCounter =>
    ({ slot: 'c1', about: 'p1', failures: rev, lockouts: 1, lockedUntil: time, total: 0, changedAt: time, rev, ...more })
  expect(await store.counter('c1') === null, 'an unknown counter is null')
  for (let rev = 1; rev <= 3; rev++) expect(wins(await all(() => store.saveCounter(counter(rev)))) === 1, 'only one of many parallel counts may win')
  const count = await store.counter('c1')
  expect(count && count.rev === 3 && count.failures === 3 && count.lockouts === 1 && count.lockedUntil === time && count.changedAt === time, 'a counter comes back as it was saved')

  const grant = (slot: string, more: Partial<PinGrant> = {}): PinGrant =>
    ({ slot, organizationId: 'o1', userId: 'u1', profileRev: 3, binding: 'b', createdAt: time, expiresAt: time + 20, ...more })
  const command = (slot: string): PinCommand =>
    ({ slot, organizationId: 'o1', entityId: 'e', actorId: 'u2', userId: 'u1', action: 'a', requestId: slot, fingerprint: 'f', state: 'started', at: time })
  await store.addGrant(grant('g1'))
  const saved = await store.grant('g1')
  expect(saved && saved.binding === 'b' && saved.profileRev === 3 && saved.createdAt === time && saved.expiresAt === time + 20, 'a grant comes back as it was saved')
  expect(wins(await all(() => store.takeGrant('g1', command('r1')))) === 1, 'a grant is taken exactly once')
  expect(await store.grant('g1') === null && !await store.takeGrant('g1'), 'a taken grant is gone')
  expect((await store.command('r1'))?.state === 'started', 'the command is saved with the grant')
  expect(!await store.takeGrant('g1', command('r2')) && await store.command('r2') === null, 'without a grant no command is saved')
  await store.addGrant(grant('g6'))
  expect(!await store.takeGrant('g6', command('r1')) && await store.grant('g6'), 'when the command exists the grant stays')
  expect(await store.takeGrant('g6'), 'a grant can be taken without a command')
  expect(wins(await all(() => store.addCommand(command('r3')))) === 1, 'a command is added exactly once')
  await store.finishCommand('r3', 'unknown', time + 1)
  await store.finishCommand('r3', 'done', time + 2)
  const ended = await store.command('r3')
  expect(ended && ended.state === 'unknown' && ended.at === time + 1 && ended.fingerprint === 'f', 'a command ends once')
  await Promise.all([store.addGrant(grant('g2')), store.addGrant(grant('g3', { userId: 'u2' })), store.addGrant(grant('g4', { organizationId: 'o2' }))])
  await store.dropGrants('o1', 'u1')
  expect(!await store.grant('g2') && await store.grant('g3') && await store.grant('g4'), 'dropGrants removes the grants of one person in one organization')

  expect(await store.setting('s1') === null, 'an unknown setting is null')
  await store.saveSetting({ slot: 's1', organizationId: 'o1', value: 'on' })
  await store.saveSetting({ slot: 's1', organizationId: 'o1', value: 'off' })
  expect(await store.setting('s1') === 'off', 'a setting is replaced')

  for (const [at, organizationId] of [[time, 'o1'], [time + 2, 'o1'], [time + 1, 'o1'], [time + 1, 'o2']] as const)
    await store.addEvent({ organizationId, at, actorId: 'u2', userId: '', entityId: '', action: '', result: 'r', requestId: '' })
  const times = async (before: number, limit: number) => (await store.events('o1', before, limit)).map(event => event.at - time).join()
  expect(await times(time + 9, 9) === '2,1,0' && await times(time + 2, 1) === '1', 'events are newest first, before the given time, inside their organization')

  await store.addGrant(grant('g5', { expiresAt: time + 21 }))
  await store.saveCounter(counter(1, { slot: 'c2', changedAt: time - 9, lockedUntil: 0 }))
  await store.saveCounter(counter(1, { slot: 'c3', changedAt: time - 9, lockedUntil: time + 9 }))
  await store.purge(time + 20, time)
  expect(!await store.grant('g3') && await store.grant('g5'), 'purge removes only expired grants')
  await store.saveCounter(counter(1, { slot: 'c4', about: '', changedAt: time - 9, lockedUntil: 0, total: 1 }))
  await store.purge(time + 20, time)
  expect(await store.counter('c4'), 'purge keeps counters with a total')
  expect(!await store.counter('c2') && await store.counter('c1') && await store.counter('c3'), 'purge removes only quiet counters')
  await store.dropCounters('p1')
  expect(!await store.counter('c1') && !await store.counter('c3') && await store.counter('c4'), 'dropCounters removes the counters about one PIN')
}
