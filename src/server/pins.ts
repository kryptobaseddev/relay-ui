import type { Command } from '../transport.ts'
import type { PinCommand, PinCounter, PinEvent, PinProfile, PinStore } from './store.ts'

/** Who is asking. Fill this from your own session check on every call, never from the request body. */
export type PinActor = {
  organizationId: string
  userId: string
  role: string
  /** Id of this membership. It must change when someone is removed and added again. */
  memberId: string
  sessionId: string
  /** When this session signed in, in Unix milliseconds. Renewing a session must not change it. */
  signedInAt: number
  /** True only for a person at a screen. API keys, machine clients and AI sessions are false. */
  person: boolean
}
export type PinMember = { memberId: string; role: string; name: string }
export type PinLimits = { attempts: number; retrySeconds: number }
type PinDenied = { remaining: number; lockedUntil: number }
export type PinCheck = { grant: string } | PinDenied
/** One allowed read or command. `entityId` is the name your `entity` function gave. `userId` is the person whose PIN was used, null when none was needed. */
export type PinCall = { organizationId: string; actorId: string; role: string; entityId: string; userId: string | null }
type Access = { organizationId: string; userId: string; role: string; entityId: string; action?: string }

export type PinOptions = {
  store: PinStore
  /** At least 32 characters, kept outside the database. A new secret makes every PIN useless. */
  secret: string
  /** The current membership of a person, read fresh. Null when they are not in the organization. */
  member(organizationId: string, userId: string): Promise<PinMember | null>
  /**
   * Looks up an entity by the name in the request. Return its one true `id`, or null when there is none.
   * Only that id is used from there on, so another spelling cannot get around protection. An entity is
   * protected unless `secure` is false. `view: false` leaves its readings open and protects only its actions.
   */
  entity(organizationId: string, entityId: string): Promise<{ id: string; secure?: boolean; view?: boolean } | null>
  /** Which people may use an entity. Asked for the signed-in person and for the owner of the PIN. Default: every member. */
  allowed?(access: Access): boolean | Promise<boolean>
  /** Roles that manage PINs. Default: owner. */
  ownerRoles?: string[]
  /** How recent a sign-in must be to manage PINs. Default 600. */
  freshSeconds?: number
  /** Life of a grant, 1 to 60. Default 20. */
  grantSeconds?: number
  /** The longest wait after wrong PINs. Default 3600. */
  longestWaitSeconds?: number
  /** Wrong tries since the PIN was set, right ones in between do not help. Then the PIN is switched off. Default 50. */
  wrongTriesPerPin?: number
  /** Whether people may change their own PIN, with the current one and a fresh sign-in. Default true. */
  ownChange?: boolean
  /** PIN checks in 10 seconds. Default 10 for a session, 30 for a signed-in person, 100 for an organization. */
  rate?: { session?: number; person?: number; organization?: number }
  /** Called after an event is saved. Alert the owner on `locked` and `switched-off`. It is not awaited, and its errors are ignored. */
  onEvent?(event: PinEvent): unknown
  now?: () => number
}

/** The message is safe to show. It never holds a PIN, a grant or a request body. */
export class PinError extends Error {
  readonly status: number
  readonly code: string
  /** What is on record for a command that did not simply succeed. */
  readonly state?: PinCommand['state']
  constructor(status: number, code: string, message: string, state?: PinCommand['state']) {
    super(message)
    this.name = 'PinError'
    this.status = status
    this.code = code
    this.state = state
  }
}

/**
 * Throw this from your device code only when the device certainly did nothing, such as a stale
 * revision or a value out of range. Every other error counts as "outcome unknown".
 */
export class CommandRefused extends Error {
  readonly status: number
  constructor(status: 400 | 403 | 404 | 409 | 422 = 409) {
    super('The hub refused this.')
    this.name = 'CommandRefused'
    this.status = status
  }
}

/** Offer this length first when someone makes a PIN. 4 and 8 are allowed too. */
export const defaultPinLength = 6

const readAction = 'readSnapshot'
const defaults: PinLimits = { attempts: 3, retrySeconds: 30 }
const quiet = 7 * 86_400_000 // after this long without a try, a counter starts over
// OWASP's work factor for PBKDF2-HMAC-SHA256, the only slow hash every Web Crypto has.
const iterations = 600_000
const scheme = 'pbkdf2-sha256$' + iterations
const maxHashing = 2 // at the same time, so PIN checks cannot fill the thread pool that everything else needs
const ghostLimit = 10_000

const bytes = (text: string) => new TextEncoder().encode(text)
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = (size: number) => encode(crypto.getRandomValues(new Uint8Array(size)))
const invalid = (what: string) => new PinError(400, 'INVALID', 'Invalid ' + what + '.')
const refused = () => new PinError(403, 'GRANT_REQUIRED', 'This needs a new PIN check.')

function same(a: string, b: string) {
  let difference = a.length ^ b.length
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

const digest = async (...parts: unknown[]) =>
  encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(JSON.stringify(parts)))))

function text(value: unknown, what: string, max = 256): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) throw invalid(what)
  return value
}

function whole(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) throw invalid(what)
  return value
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

function entityName(value: unknown) {
  const id = text(value, 'entity')
  if (id === '.' || id === '..') throw invalid('entity')
  return id
}

function pinText(value: unknown): string {
  if (typeof value !== 'string' || !/^(?:\d{4}|\d{6}|\d{8})$/.test(value)) throw invalid('PIN')
  return value
}

/** A checked copy with its arguments in a fixed order, so equal commands always read the same. */
function commandCopy(input: unknown): Command {
  if (!record(input) || !record(input.args)) throw invalid('command')
  const { action, args, expectedRevision, requestId } = input
  // Names only: these two reach the history.
  if (typeof action !== 'string' || !/^[A-Za-z][\w.:-]{0,63}$/.test(action)) throw invalid('action')
  if (typeof requestId !== 'string' || !/^[\w.:-]{1,128}$/.test(requestId)) throw invalid('request ID')
  const entries = Object.entries(args).sort(([a], [b]) => a < b ? -1 : 1)
  if (entries.length > 64) throw invalid('arguments')
  for (const [key, value] of entries) {
    const fits = key.length <= 64 && (typeof value === 'boolean' || Number.isFinite(value) ||
      (typeof value === 'string' && value.length <= 4096) ||
      (Array.isArray(value) && value.length <= 1000 && value.every(Number.isFinite)))
    if (!fits) throw invalid('arguments')
  }
  return {
    action, requestId, expectedRevision: whole(expectedRevision, 'revision', 0, Number.MAX_SAFE_INTEGER),
    args: structuredClone(Object.fromEntries(entries)) as Command['args'],
  }
}

export type Pins = ReturnType<typeof createPins>
type Book = Pick<PinStore, 'counter' | 'saveCounter'>
type About = { userId?: string; entityId?: string; action?: string; requestId?: string }

export function createPins(options: PinOptions) {
  const { store, member } = options
  const now = options.now ?? Date.now
  const allowed = options.allowed ?? (() => true)
  const owners = options.ownerRoles ?? ['owner']
  const fresh = (options.freshSeconds ?? 600) * 1000
  const life = whole(options.grantSeconds ?? 20, 'grantSeconds', 1, 60) * 1000
  const longest = whole(options.longestWaitSeconds ?? 3600, 'longestWaitSeconds', 1, 86_400) * 1000
  const wrongTries = whole(options.wrongTriesPerPin ?? 50, 'wrongTriesPerPin', 1, 1000)
  const rate = { session: 10, person: 30, organization: 100, ...options.rate }
  if (typeof options.secret !== 'string' || options.secret.length < 32) throw new Error('Relay PIN: give a secret of at least 32 characters.')
  if (!(fresh > 0)) throw new Error('Relay PIN: freshSeconds must be above 0.')
  const key = crypto.subtle.importKey('raw', bytes(options.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  key.catch(() => {})
  const mac = async (...parts: unknown[]) =>
    encode(new Uint8Array(await crypto.subtle.sign('HMAC', await key, bytes(JSON.stringify(parts)))))

  const personSlot = (organizationId: string, userId: string) => digest('person', organizationId, userId)
  const settingSlot = (organizationId: string, name: string) => digest('setting', organizationId, name)
  const grantSlot = (token: string) => mac('grant', token)

  /** The secret goes in first, so a copied database alone cannot be searched for PINs. */
  async function slowHash(organizationId: string, userId: string, pin: string, salt: string) {
    const input = await crypto.subtle.importKey('raw', bytes(await mac('pin', organizationId, userId, salt, pin)), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations }, input, 256)
    return scheme + '$' + salt + '$' + encode(new Uint8Array(bits))
  }

  let hashing = 0
  /** Runs work that needs the slow hash, or answers `busy` at once. */
  async function gate<T, B>(work: () => Promise<T>, busy: () => B): Promise<T | B> {
    if (hashing >= maxHashing) return busy()
    hashing++
    try { return await work() } finally { hashing-- }
  }

  let period = NaN
  const hits = new Map<string, number>()
  /** Counts PIN checks in steps of 10 seconds. Returns when the next one is allowed, 0 for now. */
  function tooMany({ organizationId, userId, sessionId }: PinActor) {
    const current = Math.floor(now() / 10_000)
    if (current !== period) { hits.clear(); period = current }
    const counts = [['session', sessionId, rate.session], ['person', userId, rate.person], ['organization', '', rate.organization]] as const
    const names = counts.map(([kind, id]) => JSON.stringify([kind, organizationId, id]))
    if (counts.some(([, , max], i) => (hits.get(names[i]) ?? 0) >= max)) return (current + 1) * 10_000
    for (const name of names) hits.set(name, (hits.get(name) ?? 0) + 1)
    return 0
  }

  let proof: Promise<void> | undefined
  /** Before anything depends on it: a step that fails half way must leave the grant in place. */
  function ready() {
    return proof ??= prove().catch(error => { proof = undefined; throw error })
  }
  async function prove() {
    const slot = 'probe-' + random(16), at = now()
    const command: PinCommand = { slot: 'probe', organizationId: '', entityId: '', actorId: '', userId: '', action: '', requestId: '', fingerprint: '', state: 'done', at }
    await store.addCommand(command)
    await store.addGrant({ slot, organizationId: '', userId: '', profileRev: 0, binding: '', createdAt: at, expiresAt: at + 60_000 })
    // This command exists already, so the whole step must be undone.
    const taken = await store.takeGrant(slot, command).catch(() => true)
    const kept = await store.takeGrant(slot)
    if (taken || !kept) throw new PinError(503, 'STORE_UNSAFE', 'The PIN store cannot undo a step that fails half way. Turn on real transactions, or use a store of your own. See "Your own store" in SERVER.md.')
  }

  function person(actor: PinActor) {
    if (!actor?.userId || !actor.sessionId || !actor.organizationId || !actor.memberId) throw new PinError(401, 'SIGNED_OUT', 'Sign in first.')
    if (actor.person !== true) throw new PinError(403, 'NOT_A_PERSON', 'Only a signed-in person can use a PIN.')
  }

  function owner(actor: PinActor) {
    person(actor)
    if (!actor.role.split(',').some(role => owners.includes(role.trim()))) throw new PinError(403, 'NOT_ALLOWED', 'Only an owner can do this.')
  }

  function justSignedIn(actor: PinActor) {
    // A sign-in from the future means the clock moved back. That is not fresh. One second is rounding.
    const age = now() - actor.signedInAt
    if (!(age >= -1000 && age < fresh)) throw new PinError(403, 'NOT_FRESH', 'Sign in again first.')
  }

  function freshOwner(actor: PinActor) {
    owner(actor)
    justSignedIn(actor)
  }

  /** The one true id of an entity, and whether an action (`write`) or a reading (`view`) of it needs a PIN. */
  async function protection(organizationId: string, name: string) {
    const base = await options.entity(organizationId, entityName(name))
    if (!base) throw new PinError(404, 'UNKNOWN_ENTITY', 'Unknown entity.')
    const id = entityName(base.id)
    const saved = await store.setting(await settingSlot(organizationId, 'entity:' + id))
    const write = saved === null ? base.secure !== false : saved !== 'off'
    return { id, write, view: write && base.view !== false }
  }

  async function mayUse(actor: PinActor, entityId: string, action?: string) {
    const { organizationId, userId, role } = actor
    if (!await allowed({ organizationId, userId, role, entityId, action })) throw new PinError(403, 'NOT_ALLOWED', 'Not allowed.')
  }

  async function limits(organizationId: string): Promise<PinLimits> {
    const saved = await store.setting(await settingSlot(organizationId, 'limits'))
    if (saved === null) return defaults
    const [attempts, retrySeconds] = saved.split('/').map(Number)
    return { attempts: whole(attempts, 'saved limits', 1, 10), retrySeconds: whole(retrySeconds, 'saved limits', 1, 3600) }
  }

  function tell(event: PinEvent) {
    try { Promise.resolve(options.onEvent?.(event)).catch(() => {}) } catch {}
  }
  const eventOf = (actor: PinActor, result: string, more: About): PinEvent => ({
    organizationId: actor.organizationId, at: now(), actorId: actor.userId, result,
    userId: more.userId ?? '', entityId: more.entityId ?? '', action: more.action ?? '', requestId: more.requestId ?? '',
  })
  async function log(actor: PinActor, result: string, more: About = {}) {
    const event = eventOf(actor, result, more)
    await store.addEvent(event)
    tell(event)
  }
  /** Once a grant is used up, a history that cannot be written must not stop or hide the command. */
  const note = (actor: PinActor, result: string, more: About) =>
    log(actor, result, more).catch(() => tell(eventOf(actor, 'history-failed', more)))

  /** Apply a change to a counter, again and again until nobody else came in between. */
  async function count(book: Book, slot: string, change: (old: PinCounter | null) => Omit<PinCounter, 'slot' | 'rev' | 'changedAt'> | null) {
    for (let round = 0; round < 200; round++) {
      const old = await book.counter(slot)
      const next = change(old)
      if (!next) return { old, saved: null }
      const saved = { ...next, slot, changedAt: now(), rev: (old?.rev ?? 0) + 1 }
      if (await book.saveCounter(saved)) return { old, saved }
    }
    throw new PinError(503, 'BUSY', 'Too many tries at once.')
  }

  /** The end of a lockout, 0 when there is none. A clock that was wrong cannot make it longer than the longest wait. */
  async function lockedUntil(book: Book, slot: string) {
    const row = await book.counter(slot), at = now()
    if (!row || row.lockedUntil <= at) return 0
    if (row.lockedUntil <= at + longest) return row.lockedUntil
    await book.saveCounter({ ...row, lockedUntil: at + longest, changedAt: at, rev: row.rev + 1 })
    return at + longest
  }

  /** Use up one try. `about` is the person a counter for one screen user belongs to, and empty for the counter of the PIN itself. */
  const use = (book: Book, slot: string, about: string, attempts: number, retrySeconds: number) => count(book, slot, old => {
    const at = now()
    if (old && old.lockedUntil > at) return null
    const rested = !old || old.changedAt < at - quiet
    const failures = (rested ? 0 : old.failures) + 1
    const lockouts = rested ? 0 : old.lockouts
    const total = about ? 0 : (old?.total ?? 0) + 1
    if (failures < attempts) return { about, failures, lockouts, lockedUntil: 0, total }
    return { about, failures: 0, lockouts: lockouts + 1, lockedUntil: at + Math.min(retrySeconds * 1000 * 2 ** lockouts, longest), total }
  })

  /** Give a try back after a right PIN. Tries that others made in the meantime still count, and so do earlier wrong ones in the total. */
  const giveBack = (book: Book, slot: string, own: PinCounter) => count(book, slot, row => {
    if (!row) return null
    const total = Math.max(0, row.total - 1)
    return row.rev === own.rev
      ? { ...row, total, failures: 0, lockouts: Math.max(0, row.lockouts - (own.lockedUntil ? 2 : 1)), lockedUntil: 0 }
      : { ...row, total, failures: Math.max(0, row.failures - 1) }
  })

  // People without a PIN are counted in memory, so made-up names leave no rows behind. The reads and
  // writes stay the same as for real people, on one shared row, so the time tells nothing either.
  const ghosts = new Map<string, PinCounter>()
  const ghostBook = (organizationId: string): Book => ({
    async counter(slot) {
      await store.counter(slot)
      return ghosts.get(slot) ?? null
    },
    async saveCounter(row) {
      await store.saveSetting({ slot: await settingSlot(organizationId, 'unknown'), organizationId, value: String(now()) })
      if ((ghosts.get(row.slot)?.rev ?? 0) !== row.rev - 1) return false
      ghosts.delete(row.slot)
      ghosts.set(row.slot, row)
      if (ghosts.size > ghostLimit) ghosts.delete(ghosts.keys().next().value!)
      return true
    },
  })
  const folded = new Map<string, number>()
  /** At most one row an hour for each signed-in person who tries names without a PIN. */
  async function logUnknown(actor: PinActor, about: About) {
    const name = JSON.stringify([actor.organizationId, actor.userId]), at = now()
    if (Math.abs(at - (folded.get(name) ?? -Infinity)) < 3_600_000) {
      await store.saveSetting({ slot: await settingSlot(actor.organizationId, 'unknown'), organizationId: actor.organizationId, value: String(at) })
      return
    }
    folded.delete(name)
    folded.set(name, at)
    if (folded.size > ghostLimit) folded.delete(folded.keys().next().value!)
    await log(actor, 'unknown-person', { ...about, userId: '' })
  }

  let tidied = NaN
  async function tidy() {
    const at = now()
    if (Math.abs(at - tidied) < 60_000) return
    tidied = at
    await store.purge(at, at - quiet)
  }

  /** Check a PIN and count the try. `usable` tells whether this PIN may be used here. */
  const tryPin = (actor: PinActor, userId: string, pin: string, about: About, usable: (profile: PinProfile) => Promise<PinMember | null>) =>
    gate(async (): Promise<PinDenied | { profile: PinProfile; found: PinMember }> => {
      await tidy()
      const { organizationId } = actor
      const { attempts, retrySeconds } = await limits(organizationId)
      const slot = await personSlot(organizationId, userId)
      const pair = await digest('pair', organizationId, actor.userId, userId)
      const profile = await store.profile(slot)
      const book = profile ? store : ghostBook(organizationId)
      const locked = (until: number): PinDenied => ({ remaining: 0, lockedUntil: until })

      // Use up a try before looking at the PIN. Parallel requests cannot get more tries than allowed.
      // First for this signed-in person with this PIN, then for the PIN as a whole.
      const until = Math.max(await lockedUntil(book, slot), await lockedUntil(book, pair))
      if (until) return locked(until)
      const own = await use(book, pair, slot, attempts, retrySeconds)
      if (!own.saved) return locked(own.old!.lockedUntil)
      const whole = await use(book, slot, '', attempts * 5, retrySeconds)
      if (!whole.saved) return locked(whole.old!.lockedUntil)

      const found = profile?.state === 'on' && whole.saved.total <= wrongTries ? await usable(profile) : null
      // Always do the slow part, also when there is nothing to compare with.
      const stored = profile?.hash || scheme + '$' + random(16) + '$'
      const match = same(await slowHash(organizationId, userId, pin, stored.split('$')[2] ?? ''), stored)
      if (match && found && profile) {
        await giveBack(book, pair, own.saved)
        await giveBack(book, slot, whole.saved)
        return { profile, found }
      }
      const end = Math.max(own.saved.lockedUntil, whole.saved.lockedUntil)
      if (!profile) await logUnknown(actor, about)
      else await log(actor, end ? 'locked' : 'denied', { ...about, userId })
      if (profile?.state === 'on' && whole.saved.total >= wrongTries &&
          await store.saveProfile({ ...profile, state: 'guessed', hash: '', rev: profile.rev + 1 })) {
        await store.dropGrants(organizationId, userId)
        await log(actor, 'switched-off', { ...about, userId })
      }
      return { remaining: end ? 0 : attempts - own.saved.failures, lockedUntil: end }
    }, () => ({ remaining: 0, lockedUntil: now() + 1000 }))

  /** The PIN's owner as they are now, or null when their PIN must not work here. */
  async function holder(profile: PinProfile | null, entityId: string, action: string) {
    if (profile?.state !== 'on') return null
    const { organizationId, userId } = profile
    const found = await member(organizationId, userId)
    if (!found || found.memberId !== profile.memberId) return null
    return await allowed({ organizationId, userId, role: found.role, entityId, action }) ? found : null
  }

  /** Everything a grant is bound to. A read sends no request ID, so its grant is good for one read of that entity. */
  const bind = (actor: PinActor, userId: string, found: PinMember, entityId: string, command: Command) =>
    mac('binding', actor.organizationId, actor.sessionId, actor.userId, actor.memberId, actor.role,
      userId, found.memberId, found.role, entityId, command.action, Object.entries(command.args),
      command.expectedRevision, command.action === readAction ? '' : command.requestId)

  /** Use up a grant that fits, together with `row`. Throws in all other cases. */
  async function takeGrant(actor: PinActor, entityId: string, command: Command, token: unknown, row?: PinCommand) {
    if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw refused()
    const slot = await grantSlot(token)
    const grant = await store.grant(slot)
    if (!grant) throw refused()
    const { organizationId, userId } = grant
    const at = now()
    const profile = await store.profile(await personSlot(organizationId, userId))
    const found = await holder(profile, entityId, command.action)
    const good = organizationId === actor.organizationId && grant.createdAt <= at && at < grant.expiresAt &&
      !!found && profile?.rev === grant.profileRev && same(await bind(actor, userId, found, entityId, command), grant.binding)
    if (good) return await store.takeGrant(slot, row && { ...row, userId }) ? userId : null
    // A grant that does not fit is thrown away too.
    if (await store.takeGrant(slot)) {
      await note(actor, 'refused', { userId: organizationId === actor.organizationId ? userId : '', entityId, action: command.action, requestId: command.requestId })
    }
    throw refused()
  }

  const clear = async (organizationId: string, userId: string, total?: number) => {
    const slot = await personSlot(organizationId, userId)
    await store.dropCounters(slot)
    await count(store, slot, old => ({ about: '', failures: 0, lockouts: 0, lockedUntil: 0, total: total ?? old?.total ?? 0 }))
  }

  /** Saves a new PIN over `old` and voids the grants of the last one. */
  async function savePin(organizationId: string, userId: string, memberId: string, pin: string, old: PinProfile | null) {
    const saved = await store.saveProfile({
      slot: await personSlot(organizationId, userId), organizationId, userId, memberId, length: pin.length as PinProfile['length'],
      hash: await gate(() => slowHash(organizationId, userId, pin, random(16)), () => { throw new PinError(429, 'BUSY', 'Busy. Try again in a moment.') }),
      state: 'on', rev: (old?.rev ?? 0) + 1,
    })
    if (!saved) throw new PinError(409, 'CONFLICT', 'Someone else changed this at the same time.')
    await store.dropGrants(organizationId, userId)
  }

  /** The owner gives someone a PIN (`replace` false) or a new one. Clears their lockout and the total. */
  async function setPin(actor: PinActor, input: { userId: string; pin: string }, replace: boolean) {
    freshOwner(actor)
    await ready()
    const { organizationId } = actor
    const userId = text(input?.userId, 'person', 128)
    const pin = pinText(input.pin)
    const found = await member(organizationId, userId)
    if (!found) throw new PinError(404, 'UNKNOWN_PERSON', 'This person is not in the organization.')
    const old = await store.profile(await personSlot(organizationId, userId))
    const active = old?.state === 'on' && old.memberId === found.memberId
    if (active !== replace) throw new PinError(409, 'CONFLICT', replace ? 'This person has no PIN yet.' : 'This person already has a PIN.')
    await savePin(organizationId, userId, found.memberId, pin, old)
    await clear(organizationId, userId, 0)
    await log(actor, replace ? 'changed' : 'enrolled', { userId })
  }

  const unknownOutcome = (state: PinCommand['state']) =>
    new PinError(504, 'OUTCOME_UNKNOWN', 'It is not known whether this worked. Look at the device before you try again.', state)

  /** The answer to a request ID that was used before. */
  function repeated(row: PinCommand, actor: PinActor, fingerprint: string) {
    if (row.actorId !== actor.userId || !same(row.fingerprint, fingerprint)) return new PinError(409, 'REQUEST_USED', 'This request ID was used for something else.')
    if (row.state === 'done') return new PinError(409, 'REPEATED', 'This was already done.', 'done')
    if (row.state === 'failed') return new PinError(409, 'REPEATED', 'This was already refused.', 'failed')
    return unknownOutcome(row.state)
  }

  return {
    protection,

    enroll: (actor: PinActor, input: { userId: string; pin: string }) => setPin(actor, input, false),
    change: (actor: PinActor, input: { userId: string; pin: string }) => setPin(actor, input, true),

    /**
     * People change their own PIN with the current one. A PIN that is off stays off, also after too many
     * wrong tries: only an owner gives a new one. The lockout stays as it is.
     */
    async changeOwn(actor: PinActor, input: { current: string; pin: string }): Promise<{ ok: true } | PinDenied> {
      person(actor)
      if (options.ownChange === false) throw new PinError(403, 'NOT_ALLOWED', 'Ask an owner to change your PIN.')
      justSignedIn(actor)
      await ready()
      const { organizationId, userId, memberId } = actor
      const pin = pinText(input?.pin)
      const slot = await personSlot(organizationId, userId)
      const old = await store.profile(slot)
      if (!old || old.state !== 'on' || old.memberId !== memberId) throw new PinError(409, 'CONFLICT', 'You have no PIN. Ask an owner.')
      const current = pinText(input.current)
      const until = tooMany(actor)
      if (until) return { remaining: 0, lockedUntil: until }
      const result = await tryPin(actor, userId, current, {}, async profile => profile.memberId === memberId ? member(organizationId, userId) : null)
      if (!('profile' in result)) return result
      await savePin(organizationId, userId, memberId, pin, result.profile)
      await count(store, slot, row => row && { ...row, total: 0 })
      await log(actor, 'changed-own', { userId })
      return { ok: true }
    },

    async disable(actor: PinActor, input: { userId: string }) {
      freshOwner(actor)
      const userId = text(input?.userId, 'person', 128)
      const old = await store.profile(await personSlot(actor.organizationId, userId))
      if (!old || old.state === 'off') throw new PinError(409, 'CONFLICT', 'This person has no PIN.')
      if (!await store.saveProfile({ ...old, state: 'off', hash: '', rev: old.rev + 1 })) throw new PinError(409, 'CONFLICT', 'Someone else changed this at the same time.')
      await store.dropGrants(actor.organizationId, userId)
      await log(actor, 'disabled', { userId })
    },

    /** Ends the wait for everyone who tried this PIN. The total of wrong tries stays until there is a new PIN. */
    async resetLockout(actor: PinActor, input: { userId: string }) {
      freshOwner(actor)
      const userId = text(input?.userId, 'person', 128)
      if (!await store.profile(await personSlot(actor.organizationId, userId))) throw new PinError(409, 'CONFLICT', 'This person has no PIN.')
      await clear(actor.organizationId, userId)
      await log(actor, 'reset', { userId })
    },

    async limits(actor: PinActor) {
      owner(actor)
      return { ...await limits(actor.organizationId), pinLength: defaultPinLength }
    },

    async setLimits(actor: PinActor, input: PinLimits) {
      freshOwner(actor)
      const attempts = whole(input?.attempts, 'attempts', 1, 10)
      const retrySeconds = whole(input.retrySeconds, 'retrySeconds', 1, 3600)
      const { organizationId } = actor
      await store.saveSetting({ slot: await settingSlot(organizationId, 'limits'), organizationId, value: attempts + '/' + retrySeconds })
      await log(actor, 'limits')
    },

    async setProtection(actor: PinActor, input: { entityId: string; secure: boolean }) {
      freshOwner(actor)
      const { organizationId } = actor
      if (typeof input?.secure !== 'boolean') throw invalid('secure')
      const { id } = await protection(organizationId, input.entityId)
      await store.saveSetting({ slot: await settingSlot(organizationId, 'entity:' + id), organizationId, value: input.secure ? 'on' : 'off' })
      await log(actor, input.secure ? 'protection-on' : 'protection-off', { entityId: id })
    },

    /** The people to show on the keypad for an entity. Without one: everyone with a PIN, for owners only. */
    async profiles(actor: PinActor, entity?: string) {
      let entityId: string | undefined
      if (entity === undefined) owner(actor)
      else {
        person(actor)
        entityId = (await protection(actor.organizationId, entity)).id
        await mayUse(actor, entityId)
      }
      const people = []
      for (const profile of await store.profiles(actor.organizationId)) {
        const { organizationId, userId, length } = profile
        const found = profile.state === 'on' ? await member(organizationId, userId) : null
        if (!found || found.memberId !== profile.memberId) continue
        if (entityId !== undefined && !await allowed({ organizationId, userId, role: found.role, entityId })) continue
        const until = Math.max(await lockedUntil(store, profile.slot), await lockedUntil(store, await digest('pair', organizationId, actor.userId, userId)))
        people.push({ id: userId, name: found.name, length, lockedUntil: until })
      }
      return people
    },

    /** Check a PIN for one exact command. The answer is the same for a wrong PIN, a PIN that is off and an unknown person. */
    async verify(actor: PinActor, input: { entityId: string; userId: string; pin: string; command: Command }): Promise<PinCheck> {
      person(actor)
      const until = tooMany(actor)
      if (until) return { remaining: 0, lockedUntil: until }
      const { organizationId } = actor
      const name = entityName(input?.entityId)
      const userId = text(input.userId, 'person', 128)
      const pin = pinText(input.pin)
      const command = commandCopy(input.command)
      if (command.action === readAction && (command.expectedRevision || Object.keys(command.args).length)) throw invalid('command')
      await ready()
      const { id: entityId } = await protection(organizationId, name)
      await mayUse(actor, entityId, command.action)
      const about = { entityId, action: command.action, requestId: command.requestId }
      const result = await tryPin(actor, userId, pin, about, profile => holder(profile, entityId, command.action))
      if (!('profile' in result)) return result
      const grant = random(32)
      const createdAt = now()
      await store.addGrant({
        slot: await grantSlot(grant), organizationId, userId, profileRev: result.profile.rev,
        binding: await bind(actor, userId, result.found, entityId, command), createdAt, expiresAt: createdAt + life,
      })
      await log(actor, 'verified', { ...about, userId })
      return { grant }
    },

    /** Call this before every read. It lets open views through, uses up the grant of a protected one, and throws in all other cases. */
    async read(actor: PinActor, input: { entityId: string; grant?: string | null }): Promise<PinCall> {
      person(actor)
      const { organizationId, userId: actorId, role } = actor
      const { id: entityId, view } = await protection(organizationId, input?.entityId)
      await mayUse(actor, entityId, readAction)
      const call = { organizationId, actorId, role, entityId, userId: null }
      if (!view) return call
      const userId = await takeGrant(actor, entityId, { action: readAction, args: {}, expectedRevision: 0, requestId: '' }, input.grant)
      if (!userId) throw refused()
      await note(actor, 'used', { userId, entityId, action: readAction })
      return { ...call, userId }
    },

    /**
     * Runs one command with `device`, at most once for a request ID. A protected entity needs a grant, which is used
     * up in the same step that records the command as started. Then the record becomes done, failed or unknown.
     */
    async run<T>(actor: PinActor, input: { entityId: string; command: Command; grant?: string | null }, device: (call: PinCall & { command: Command }) => Promise<T>): Promise<T> {
      person(actor)
      const name = entityName(input?.entityId)
      const command = commandCopy(input.command)
      if (command.action === readAction) throw invalid('action')
      await ready()
      const { organizationId, userId: actorId, role } = actor
      const { id: entityId, write } = await protection(organizationId, name)
      await mayUse(actor, entityId, command.action)
      const { action, requestId } = command
      const slot = await digest('command', organizationId, requestId)
      const fingerprint = await mac('command', entityId, action, Object.entries(command.args), command.expectedRevision)
      const prior = await store.command(slot)
      if (prior) throw repeated(prior, actor, fingerprint)

      const row: PinCommand = { slot, organizationId, entityId, actorId, userId: '', action, requestId, fingerprint, state: 'started', at: now() }
      let userId: string | null = null, saved = false, reason: unknown = refused()
      try {
        if (write) userId = await takeGrant(actor, entityId, command, input.grant, row)
        saved = write ? !!userId : await store.addCommand(row)
      } catch (error) { reason = error }
      if (!saved) {
        // Someone may have sent the same request at the same time. Then its record says more than the missing grant.
        const other = await store.command(slot)
        throw other ? repeated(other, actor, fingerprint) : reason
      }
      const about = { userId: userId ?? '', entityId, action, requestId }
      if (userId) await note(actor, 'used', about)
      // From here on the device decides. Saving the outcome must not hide it. A row that stays "started" reads as unknown.
      const finish = async (state: 'done' | 'failed' | 'unknown') => {
        await store.finishCommand(slot, state, now()).catch(() => tell(eventOf(actor, 'history-failed', about)))
        if (userId) await note(actor, state, about)
      }
      let result: T
      try {
        result = await device({ organizationId, actorId, role, entityId, userId, command })
      } catch (error) {
        const failed = error instanceof CommandRefused
        await finish(failed ? 'failed' : 'unknown')
        throw failed ? new PinError(error.status, 'REFUSED', error.message, 'failed') : unknownOutcome('unknown')
      }
      await finish('done')
      return result
    },

    /** Newest first, with the names of people who are still members. Pass the `at` of the last event as `before` for the next page. */
    async history(actor: PinActor, input: { before?: number; limit?: number } = {}) {
      owner(actor)
      const before = whole(input.before ?? Number.MAX_SAFE_INTEGER, 'before', 0, Number.MAX_SAFE_INTEGER)
      const events = await store.events(actor.organizationId, before, whole(input.limit ?? 100, 'limit', 1, 200))
      const names = new Map([['', '']])
      for (const id of new Set(events.flatMap(event => [event.actorId, event.userId]))) {
        if (id) names.set(id, (await member(actor.organizationId, id))?.name ?? '')
      }
      return events.map(event => ({ ...event, actorName: names.get(event.actorId)!, userName: names.get(event.userId)! }))
    },
  }
}
