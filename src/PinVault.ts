/**
 * In-memory, single-tab authority for the Relay simulator.
 *
 * The UI must authorize management calls as Owner, except for initial enrollment.
 * A caller with browser access can replace this entire object. In a real hub the
 * gateway must own enrollment, authorization, throttling and the audit trail.
 * Do not use this local decision as proof of permission to a physical device.
 */
export type PinLength = 4 | 6 | 8
export type PinPolicy = { attempts: number; retrySeconds: number }
export type PinUser = {
  id: string
  name: string
  role: 'Owner' | 'Member'
  length: PinLength
  enabled: boolean
  failures: number
  lockedUntil: number
  lastUsed: number | null
}
export type PinEvent = {
  at: number
  userId: string
  name: string
  cardId: string
  action: string
  outcome: string
}
export type PinResult = { ok: boolean; message: string; remaining: number; lockedUntil: number }

type Credential = { salt: Uint8Array<ArrayBuffer>; verifier: Uint8Array<ArrayBuffer> }
type Account = { profile: PinUser; credential: Credential }

function checkedPolicy({ attempts, retrySeconds }: PinPolicy): PinPolicy {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10)
    throw new RangeError('Choose 1 to 10 attempts.')
  if (!Number.isInteger(retrySeconds) || retrySeconds < 1 || retrySeconds > 3600)
    throw new RangeError('Choose a timeout between 1 and 3600 seconds.')
  return { attempts, retrySeconds }
}

function checkEnrollment(pin: string, repeat: string) {
  if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6}|\d{8})$/.test(pin))
    throw new Error('Use 4, 6 or 8 digits.')
  if (pin !== repeat) throw new Error('PINs don’t match. Try again.')
}

function requireCrypto() {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto unavailable. Use HTTPS or localhost.')
  return globalThis.crypto
}

async function derive(pin: string, salt: Credential['salt']) {
  const { subtle } = requireCrypto()
  const input = new TextEncoder().encode(pin)
  try {
    const key = await subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits'])
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' }, key, 256,
    )
    return new Uint8Array(bits)
  } finally {
    input.fill(0)
  }
}

async function enroll(pin: string, repeat: string): Promise<Credential> {
  checkEnrollment(pin, repeat)
  const salt = requireCrypto().getRandomValues(new Uint8Array(16))
  return { salt, verifier: await derive(pin, salt) }
}

async function matches(pin: string, credential: Credential) {
  if (typeof pin !== 'string' || !/^(?:\d{4}|\d{6}|\d{8})$/.test(pin)) return false
  const candidate = await derive(pin, credential.salt)
  let diff = 0
  for (let i = 0; i < candidate.length; i++) diff |= candidate[i] ^ credential.verifier[i]
  candidate.fill(0)
  return diff === 0
}

export class PinVault {
  #accounts = new Map<string, Account>()
  #secured = new Set(['alarm', 'lock'])
  #events: PinEvent[] = []
  #policy: PinPolicy
  #now: () => number
  #version = 0
  #listeners = new Set<() => void>()
  #queue: Promise<void> = Promise.resolve()

  constructor(policy: Partial<PinPolicy> = {}, now: () => number = Date.now) {
    this.#policy = checkedPolicy({ attempts: 3, retrySeconds: 30, ...policy })
    this.#now = now
  }

  get version() { return this.#version }
  get policy(): PinPolicy { return { ...this.#policy } }
  get history(): PinEvent[] { return this.#events.map(e => ({ ...e })) }
  get users(): PinUser[] {
    return Array.from(this.#accounts.values(), ({ profile }) => {
      const copy = { ...profile }
      this.#expire(copy)
      return copy
    })
  }

  isSecure(cardId: string) { return this.#secured.has(cardId) }

  subscribe(fn: () => void): () => void {
    this.#listeners.add(fn)
    return () => { this.#listeners.delete(fn) }
  }

  // Serialize async work so concurrent attempts see all prior failures.
  #run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work)
    this.#queue = next.then(() => {}, () => {})
    return next
  }

  #account(id: string): Account {
    const account = this.#accounts.get(id)
    if (!account) throw new Error('User no longer available.')
    return account
  }

  #expire(user: PinUser) {
    if (user.lockedUntil && user.lockedUntil <= this.#now()) {
      user.failures = 0
      user.lockedUntil = 0
    }
  }

  #record(user: Pick<PinUser, 'id' | 'name'> | undefined, cardId: string, action: string, outcome: string) {
    this.#events.unshift({
      at: this.#now(), userId: user?.id ?? '', name: user?.name ?? 'Unknown user',
      cardId, action, outcome,
    })
    if (this.#events.length > 200) this.#events.pop()
    this.#version++
    for (const listener of this.#listeners) {
      try { listener() } catch { /* An observer cannot change the result of an accepted action. */ }
    }
  }

  #management(action: string, outcome = 'Updated', cardId = 'access') {
    const owner = this.users.find(u => u.role === 'Owner')
    this.#record(owner ?? { id: '', name: 'Setup' }, cardId, action, outcome)
  }

  addUser(name: string, pin: string, repeat: string): Promise<void> {
    return this.#run(async () => {
      const label = typeof name === 'string' ? name.normalize('NFKC').trim().replace(/\s+/g, ' ') : ''
      if (!label || label.length > 48) throw new Error('Enter a name with 1 to 48 characters.')
      if (this.users.some(u => u.name.toLowerCase() === label.toLowerCase()))
        throw new Error('That name is already in use.')
      const credential = await enroll(pin, repeat)
      const id = requireCrypto().randomUUID()
      const profile: PinUser = {
        id, name: label, role: this.#accounts.size === 0 ? 'Owner' : 'Member',
        length: pin.length as PinLength, enabled: true, failures: 0, lockedUntil: 0, lastUsed: null,
      }
      this.#accounts.set(id, { profile, credential })
      this.#management('Add user · ' + label, 'Created')
    })
  }

  changePin(id: string, pin: string, repeat: string): Promise<void> {
    return this.#run(async () => {
      const account = this.#account(id)
      const next = await enroll(pin, repeat)
      this.#account(id) // A synchronous removal during enrollment invalidates this operation.
      account.credential.verifier.fill(0)
      account.credential = next
      Object.assign(account.profile, { length: pin.length, failures: 0, lockedUntil: 0 })
      this.#management('Change PIN · ' + account.profile.name)
    })
  }

  setEnabled(id: string, enabled: boolean) {
    const { profile } = this.#account(id)
    if (typeof enabled !== 'boolean') throw new Error('Choose an enabled state.')
    if (!enabled && profile.role === 'Owner') throw new Error('The owner must stay enabled.')
    if (profile.enabled === enabled) return
    profile.enabled = enabled
    this.#management((enabled ? 'Enable' : 'Disable') + ' user · ' + profile.name)
  }

  removeUser(id: string) {
    const { profile, credential } = this.#account(id)
    if (profile.role === 'Owner') throw new Error('The owner cannot be removed.')
    credential.verifier.fill(0)
    this.#accounts.delete(id)
    this.#management('Remove user · ' + profile.name, 'Removed')
  }

  setPolicy(policy: PinPolicy) {
    this.#policy = checkedPolicy(policy)
    for (const { profile } of this.#accounts.values()) {
      this.#expire(profile)
      // Keep an existing cooldown intact even when the configured duration changes.
      if (!profile.lockedUntil && profile.failures >= policy.attempts)
        profile.lockedUntil = this.#now() + policy.retrySeconds * 1000
    }
    this.#management('Retry rules · ' + policy.attempts + ' attempts / ' + policy.retrySeconds + 's')
  }

  setSecure(cardId: string, secure: boolean) {
    if (typeof cardId !== 'string' || !cardId.trim() || typeof secure !== 'boolean')
      throw new Error('Choose a card and security state.')
    if (this.isSecure(cardId) === secure) return
    if (secure) this.#secured.add(cardId)
    else this.#secured.delete(cardId)
    this.#management(secure ? 'Enable security' : 'Disable security', 'Updated', cardId)
  }

  verify(id: string, pin: string, cardId: string, action: string, ownerOnly = false): Promise<PinResult> {
    return this.#run(async () => {
      const account = this.#accounts.get(id)
      const user = account?.profile
      const finish = (outcome: string, message: string, remaining = 0): PinResult => {
        const result = { ok: outcome === 'Allowed', message, remaining, lockedUntil: user?.lockedUntil ?? 0 }
        this.#record(user, cardId, action, outcome)
        return result
      }
      if (!account || !user) return finish('Unknown user', 'Select a user.')
      this.#expire(user)
      if (!user.enabled) return finish('Disabled', 'This user is disabled.')
      if (ownerOnly && user.role !== 'Owner') return finish('Owner required', 'Only the owner can do this.')
      if (user.lockedUntil) return finish('Locked out', 'Try again after the timeout.')

      const ok = await matches(pin, account.credential)
      // Management actions may run while Web Crypto is working.
      if (this.#accounts.get(id) !== account) return finish('Unknown user', 'This user was removed.')
      if (!user.enabled) return finish('Disabled', 'This user is disabled.')
      if (user.lockedUntil) return finish('Locked out', 'Try again after the timeout.')
      if (!ok) {
        user.failures++
        const remaining = this.#policy.attempts - user.failures
        if (remaining <= 0) {
          user.lockedUntil = this.#now() + this.#policy.retrySeconds * 1000
          return finish('Locked out', 'Incorrect PIN. Try again after the timeout.')
        }
        return finish('Incorrect PIN', 'Incorrect PIN. Try again.', remaining)
      }
      user.failures = 0
      user.lastUsed = this.#now()
      return finish('Allowed', 'PIN accepted.', this.#policy.attempts)
    })
  }
}
