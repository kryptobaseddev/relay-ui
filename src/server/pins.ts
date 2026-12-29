import type { Command } from '../transport.ts'
import type { PinCounter, PinProfile, PinStore, PinUse } from './store.ts'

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
export type PinCheck = { grant: string } | { remaining: number; lockedUntil: number }
type Access = { organizationId: string; userId: string; role: string; entityId: string; action?: string }

export type PinOptions = {
  store: PinStore
  /** At least 32 characters, kept outside the database. A new secret makes every PIN useless. */
  secret: string
  /** The current membership of a person, read fresh. Null when they are not in the organization. */
  member(organizationId: string, userId: string): Promise<PinMember | null>
  /**
   * The entities this organization has, null for an unknown one. An entity is protected unless
   * `secure` is false. `view: false` leaves its readings open and protects only its actions.
   */
  entity(organizationId: string, entityId: string): Promise<{ secure?: boolean; view?: boolean } | null>
  /** Which people may use an entity. Asked for the signed-in person and for the owner of the PIN. Default: every member. */
  allowed?(access: Access): boolean | Promise<boolean>
  /** Roles that manage PINs. Default: owner. */
  ownerRoles?: string[]
  /** How recent a sign-in must be to manage PINs. Default 600. */
  freshSeconds?: number
  /** Life of a grant, 1 to 60. Default 20. */
  grantSeconds?: number
  now?: () => number
}

/** The message is safe to show. It never holds a PIN, a grant or a request body. */
export class PinError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'PinError'
    this.status = status
    this.code = code
  }
}

const readAction = 'readSnapshot'
const defaults: PinLimits = { attempts: 3, retrySeconds: 30 }
const day = 86_400_000
const quiet = 7 * day // after this long without a try, a counter starts over
// OWASP's work factor for PBKDF2-HMAC-SHA256, the only slow hash every Web Crypto has.
const iterations = 600_000
const scheme = 'pbkdf2-sha256$' + iterations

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

export function createPins(options: PinOptions) {
  const { store, member, entity } = options
  const now = options.now ?? Date.now
  const allowed = options.allowed ?? (() => true)
  const owners = options.ownerRoles ?? ['owner']
  const fresh = (options.freshSeconds ?? 600) * 1000
  const life = whole(options.grantSeconds ?? 20, 'grantSeconds', 1, 60) * 1000
  if (typeof options.secret !== 'string' || options.secret.length < 32) throw new Error('Relay PIN: give a secret of at least 32 characters.')
  if (!(fresh > 0)) throw new Error('Relay PIN: freshSeconds must be above 0.')
  const key = crypto.subtle.importKey('raw', bytes(options.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  key.catch(() => {})
  const mac = async (...parts: unknown[]) =>
    new Uint8Array(await crypto.subtle.sign('HMAC', await key, bytes(JSON.stringify(parts))))

  const personSlot = (organizationId: string, userId: string) => digest('person', organizationId, userId)
  const settingSlot = (organizationId: string, name: string) => digest('setting', organizationId, name)
  const grantSlot = async (token: string) => encode(await mac('grant', token))

  /** The secret goes in first, so a copied database alone cannot be searched for PINs. */
  async function slowHash(organizationId: string, userId: string, pin: string, salt: string) {
    const input = await crypto.subtle.importKey('raw', await mac('pin', organizationId, userId, salt, pin), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations }, input, 256)
    return scheme + '$' + salt + '$' + encode(new Uint8Array(bits))
  }

  function person(actor: PinActor) {
    if (!actor?.userId || !actor.sessionId || !actor.organizationId || !actor.memberId) throw new PinError(401, 'SIGNED_OUT', 'Sign in first.')
    if (actor.person !== true) throw new PinError(403, 'NOT_A_PERSON', 'Only a signed-in person can use a PIN.')
  }

  function owner(actor: PinActor) {
    person(actor)
    if (!actor.role.split(',').some(role => owners.includes(role.trim()))) throw new PinError(403, 'NOT_ALLOWED', 'Only an owner can do this.')
  }

  function freshOwner(actor: PinActor) {
    owner(actor)
    // A sign-in from the future means the clock moved back. That is not fresh. One second is rounding.
    const age = now() - actor.signedInAt
    if (!(age >= -1000 && age < fresh)) throw new PinError(403, 'NOT_FRESH', 'Sign in again first.')
  }

  async function protection(organizationId: string, entityId: string) {
    const base = await entity(organizationId, entityName(entityId))
    if (!base) throw new PinError(404, 'UNKNOWN_ENTITY', 'Unknown entity.')
    const saved = await store.setting(await settingSlot(organizationId, 'entity:' + entityId))
    const write = saved === null ? base.secure !== false : saved !== 'off'
    return { write, view: write && base.view !== false }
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

  const log = (actor: PinActor, result: string, more: { userId?: string; entityId?: string; action?: string; requestId?: string } = {}) =>
    store.addEvent({
      organizationId: actor.organizationId, at: now(), actorId: actor.userId, result,
      userId: more.userId ?? '', entityId: more.entityId ?? '', action: more.action ?? '', requestId: more.requestId ?? '',
    })

  /** Apply a change to a counter, again and again until nobody else came in between. */
  async function count(slot: string, change: (old: PinCounter | null) => Omit<PinCounter, 'slot' | 'rev' | 'changedAt'> | null) {
    for (let round = 0; round < 200; round++) {
      const old = await store.counter(slot)
      const next = change(old)
      if (!next) return { old, saved: null }
      const saved = { ...next, slot, changedAt: now(), rev: (old?.rev ?? 0) + 1 }
      if (await store.saveCounter(saved)) return { old, saved }
    }
    throw new PinError(503, 'BUSY', 'Too many tries at once.')
  }

  const clear = async (organizationId: string, userId: string) =>
    count(await personSlot(organizationId, userId), () => ({ failures: 0, lockouts: 0, lockedUntil: 0 }))

  /** The PIN's owner as they are now, or null when their PIN must not work here. */
  async function holder(profile: PinProfile | null, entityId: string, action: string) {
    if (!profile?.enabled) return null
    const { organizationId, userId } = profile
    const found = await member(organizationId, userId)
    if (!found || found.memberId !== profile.memberId) return null
    return await allowed({ organizationId, userId, role: found.role, entityId, action }) ? found : null
  }

  /** Everything a grant is bound to. A read sends no request ID, so its grant is good for one read of that entity. */
  const bind = async (actor: PinActor, userId: string, found: PinMember, entityId: string, command: Command) =>
    encode(await mac('binding', actor.organizationId, actor.sessionId, actor.userId, actor.memberId, actor.role,
      userId, found.memberId, found.role, entityId, command.action, Object.entries(command.args),
      command.expectedRevision, command.action === readAction ? '' : command.requestId))

  /** Give someone a PIN (`replace` false) or a new one. Voids their grants and clears their lockout. */
  async function setPin(actor: PinActor, input: { userId: string; pin: string }, replace: boolean) {
    freshOwner(actor)
    const { organizationId } = actor
    const userId = text(input?.userId, 'person', 128)
    const pin = pinText(input.pin)
    const found = await member(organizationId, userId)
    if (!found) throw new PinError(404, 'UNKNOWN_PERSON', 'This person is not in the organization.')
    const slot = await personSlot(organizationId, userId)
    const old = await store.profile(slot)
    const active = !!old?.enabled && old.memberId === found.memberId
    if (active !== replace) throw new PinError(409, 'CONFLICT', replace ? 'This person has no PIN yet.' : 'This person already has a PIN.')
    const saved = await store.saveProfile({
      slot, organizationId, userId, memberId: found.memberId, length: pin.length as PinProfile['length'],
      hash: await slowHash(organizationId, userId, pin, random(16)), enabled: true, rev: (old?.rev ?? 0) + 1,
    })
    if (!saved) throw new PinError(409, 'CONFLICT', 'Someone else changed this at the same time.')
    await store.dropGrants(organizationId, userId)
    await clear(organizationId, userId)
    await log(actor, replace ? 'changed' : 'enrolled', { userId })
  }

  return {
    /** Whether an action (`write`) or a reading (`view`) of an entity needs a PIN. */
    protection,

    enroll: (actor: PinActor, input: { userId: string; pin: string }) => setPin(actor, input, false),
    change: (actor: PinActor, input: { userId: string; pin: string }) => setPin(actor, input, true),

    async disable(actor: PinActor, input: { userId: string }) {
      freshOwner(actor)
      const userId = text(input?.userId, 'person', 128)
      const old = await store.profile(await personSlot(actor.organizationId, userId))
      if (!old?.enabled) throw new PinError(409, 'CONFLICT', 'This person has no PIN.')
      if (!await store.saveProfile({ ...old, enabled: false, hash: '', rev: old.rev + 1 })) throw new PinError(409, 'CONFLICT', 'Someone else changed this at the same time.')
      await store.dropGrants(actor.organizationId, userId)
      await log(actor, 'disabled', { userId })
    },

    async resetLockout(actor: PinActor, input: { userId: string }) {
      freshOwner(actor)
      const userId = text(input?.userId, 'person', 128)
      await clear(actor.organizationId, userId)
      await log(actor, 'reset', { userId })
    },

    async limits(actor: PinActor) {
      owner(actor)
      return limits(actor.organizationId)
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
      const entityId = entityName(input?.entityId)
      if (typeof input.secure !== 'boolean') throw invalid('secure')
      await protection(organizationId, entityId)
      await store.saveSetting({ slot: await settingSlot(organizationId, 'entity:' + entityId), organizationId, value: input.secure ? 'on' : 'off' })
      await log(actor, input.secure ? 'protection-on' : 'protection-off', { entityId })
    },

    /** The people to show on the keypad for an entity. Without one: everyone with a PIN, for owners only. */
    async profiles(actor: PinActor, entityId?: string) {
      if (entityId === undefined) owner(actor)
      else {
        person(actor)
        await protection(actor.organizationId, entityId)
        await mayUse(actor, entityId)
      }
      const people = []
      for (const profile of await store.profiles(actor.organizationId)) {
        const { organizationId, userId, length } = profile
        const found = profile.enabled ? await member(organizationId, userId) : null
        if (!found || found.memberId !== profile.memberId) continue
        if (entityId !== undefined && !await allowed({ organizationId, userId, role: found.role, entityId })) continue
        const lockedUntil = (await store.counter(profile.slot))?.lockedUntil ?? 0
        people.push({ id: userId, name: found.name, length, lockedUntil: lockedUntil > now() ? lockedUntil : 0 })
      }
      return people
    },

    /** Check a PIN for one exact command. The answer is the same for a wrong PIN, a disabled PIN and an unknown person. */
    async verify(actor: PinActor, input: { entityId: string; userId: string; pin: string; command: Command }): Promise<PinCheck> {
      person(actor)
      const { organizationId } = actor
      const entityId = entityName(input?.entityId)
      const userId = text(input.userId, 'person', 128)
      const pin = pinText(input.pin)
      const command = commandCopy(input.command)
      if (command.action === readAction && (command.expectedRevision || Object.keys(command.args).length)) throw invalid('command')
      await protection(organizationId, entityId)
      await mayUse(actor, entityId, command.action)
      await store.purge(now(), now() - quiet)

      // Use up a try before looking at the PIN. Parallel requests cannot get more tries than allowed.
      const { attempts, retrySeconds } = await limits(organizationId)
      const slot = await personSlot(organizationId, userId)
      const { old, saved } = await count(slot, old => {
        if (old && old.lockedUntil > now()) return null
        const failures = (old?.failures ?? 0) + 1
        const lockouts = old?.lockouts ?? 0
        if (failures < attempts) return { failures, lockouts, lockedUntil: 0 }
        return { failures: 0, lockouts: lockouts + 1, lockedUntil: now() + Math.min(retrySeconds * 1000 * 2 ** lockouts, day) }
      })
      if (!saved) return { remaining: 0, lockedUntil: old!.lockedUntil }

      const profile = await store.profile(slot)
      const found = await holder(profile, entityId, command.action)
      // Always do the slow part, also when there is nothing to compare with.
      const stored = profile?.hash || scheme + '$' + random(16) + '$'
      const match = same(await slowHash(organizationId, userId, pin, stored.split('$')[2] ?? ''), stored)
      const about = { userId: profile ? userId : '', entityId, action: command.action, requestId: command.requestId }
      if (!match || !found || !profile) {
        await log(actor, saved.lockedUntil ? 'locked' : 'denied', about)
        return { remaining: saved.lockedUntil ? 0 : attempts - saved.failures, lockedUntil: saved.lockedUntil }
      }

      // Give the try back. Tries that others made in the meantime still count.
      await count(slot, current => !current ? null : current.rev === saved.rev
        ? { failures: 0, lockouts: Math.max(0, (old?.lockouts ?? 0) - 1), lockedUntil: 0 }
        : { ...current, failures: Math.max(0, current.failures - 1) })
      const grant = random(32)
      const createdAt = now()
      await store.addGrant({
        slot: await grantSlot(grant), organizationId, userId, profileRev: profile.rev,
        binding: await bind(actor, userId, found, entityId, command), createdAt, expiresAt: createdAt + life,
      })
      await log(actor, 'verified', about)
      return { grant }
    },

    /**
     * Call this before every read and every command. It lets open entities through, uses up the grant
     * of a protected one, and throws in all other cases. Leave `command` out for a read.
     * Returns the person whose PIN was used, or null when none was needed.
     */
    async spend(actor: PinActor, input: { entityId: string; command?: Command; grant?: string | null }): Promise<string | null> {
      person(actor)
      const { organizationId } = actor
      const entityId = entityName(input?.entityId)
      const reading = input.command === undefined
      const command = reading ? { action: readAction, args: {}, expectedRevision: 0, requestId: '' } : commandCopy(input.command)
      if (!reading && command.action === readAction) throw invalid('action')
      const needs = await protection(organizationId, entityId)
      await mayUse(actor, entityId, command.action)
      if (!(reading ? needs.view : needs.write)) return null

      if (typeof input.grant !== 'string' || !/^[\w-]{43}$/.test(input.grant)) throw refused()
      const slot = await grantSlot(input.grant)
      const grant = await store.grant(slot)
      if (!grant) throw refused()
      const { userId } = grant
      const at = now()
      const profile = await store.profile(await personSlot(grant.organizationId, userId))
      const found = await holder(profile, entityId, command.action)
      const good = grant.organizationId === organizationId && grant.createdAt <= at && at < grant.expiresAt &&
        !!found && profile?.rev === grant.profileRev && same(await bind(actor, userId, found, entityId, command), grant.binding)
      const use: PinUse = { organizationId, actorId: actor.userId, userId, entityId, command, at }
      // A grant that does not fit is thrown away too.
      const taken = await store.takeGrant(slot, good ? use : undefined)
      const about = { userId: grant.organizationId === organizationId ? userId : '', entityId, action: command.action, requestId: command.requestId }
      if (taken) await log(actor, good ? 'used' : 'refused', about)
      if (!taken || !good) throw refused()
      return userId
    },

    /** Newest first. Pass the `at` of the last event as `before` for the next page. */
    async history(actor: PinActor, input: { before?: number; limit?: number } = {}) {
      owner(actor)
      const before = whole(input.before ?? Number.MAX_SAFE_INTEGER, 'before', 0, Number.MAX_SAFE_INTEGER)
      return store.events(actor.organizationId, before, whole(input.limit ?? 100, 'limit', 1, 200))
    },
  }
}
