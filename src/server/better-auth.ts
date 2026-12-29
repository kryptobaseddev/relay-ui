import type { BetterAuthPlugin, DBAdapter } from 'better-auth'
import { APIError, createAuthEndpoint, getAuthoritativeSessionFromCtx } from 'better-auth/api'
import type { Command, Snapshot } from '../transport.ts'
import { CommandRefused, createPins, PinError, type PinActor, type PinCall, type PinLimits, type PinMember, type PinOptions, type Pins } from './pins.ts'
import type { PinCommand, PinCounter, PinEvent, PinGrant, PinProfile, PinStore } from './store.ts'

export { CommandRefused }

type Trx = Omit<DBAdapter, 'transaction'>

export type RelayPinOptions = Omit<PinOptions, 'store' | 'member'> & {
  /** Returns the current snapshot of an entity. */
  read(call: PinCall): Promise<Snapshot>
  /**
   * Runs one command and returns the new snapshot. Throw `CommandRefused` when the device certainly did nothing,
   * such as for a stale revision. Every other error, a timeout too, is answered with "outcome unknown".
   */
  command(call: PinCall & { command: Command }): Promise<Snapshot>
  /** Default: the active organization of the session. */
  organization?(session: Record<string, unknown>): string | null | Promise<string | null>
  /** Default: the member table of the organization plugin, without banned people. */
  member?: PinOptions['member']
  /**
   * Return true only for the session of a person at a screen. Anything else refuses the request. You know how
   * your AI, scripts and devices sign in, Relay does not. See "Machines" in SERVER.md for what it finds itself.
   */
  isPerson(session: Record<string, unknown>, request: Request): boolean | Promise<boolean>
  /** Your own store. Needed when the adapter has no real transactions, such as Drizzle on better-sqlite3. */
  store?: PinStore
}

const text = { type: 'string', required: true } as const
const count = { type: 'number', required: true } as const
const time = { type: 'number', required: true, bigint: true } as const
const key = { ...text, index: true } as const
const timeKey = { ...time, index: true } as const
const slot = { type: 'string', required: true, unique: true } as const
const schema = {
  relayPinProfile: { fields: { slot, organizationId: key, userId: text, memberId: text, length: count, hash: { ...text, returned: false }, state: text, rev: count } },
  relayPinCounter: { fields: { slot, about: key, failures: count, lockouts: count, lockedUntil: time, total: count, changedAt: timeKey, rev: count } },
  relayPinGrant: { fields: { slot, organizationId: text, userId: text, profileRev: count, binding: { ...text, returned: false }, createdAt: time, expiresAt: timeKey } },
  relayPinCommand: { fields: { slot, organizationId: text, entityId: text, actorId: text, userId: text, action: text, requestId: text, fingerprint: { ...text, returned: false }, state: text, at: time } },
  relayPinSetting: { fields: { slot, organizationId: text, value: text } },
  relayPinEvent: { fields: { organizationId: key, at: timeKey, actorId: text, userId: text, entityId: text, action: text, result: text, requestId: text } },
} satisfies BetterAuthPlugin['schema']

/** The PIN store on the database of Better Auth. It needs an adapter with real transactions. `createPins` checks that before the first PIN. */
export function betterAuthPinStore(db: DBAdapter): PinStore {
  const at = (value: string) => [{ field: 'slot', value }]
  const find = <Row>(model: string, value: string) => db.findOne<Row>({ model, where: at(value) })
  // Some databases return large numbers as text.
  const numbers = <Row extends object>(row: Row, ...keys: (keyof Row)[]) =>
    ({ ...row, ...Object.fromEntries(keys.map(key => [key, Number(row[key])])) })
  async function insert(model: string, row: { slot: string }) {
    try {
      await db.create({ model, data: { ...row } })
      return true
    } catch (error) {
      if (await find(model, row.slot)) return false
      throw error
    }
  }
  /** One statement each: an insert against the unique slot, or an update that only fits the previous rev. */
  async function swap(model: string, row: PinProfile | PinCounter) {
    const { rev, ...set } = row
    if (rev > 1) return !!await db.incrementOne({ model, where: [...at(row.slot), { field: 'rev', value: rev - 1 }], increment: { rev: 1 }, set })
    return insert(model, row)
  }
  const take = async (trx: Trx, value: string) => !!await trx.consumeOne({ model: 'relayPinGrant', where: at(value) })
  return {
    profile: value => find<PinProfile>('relayPinProfile', value),
    profiles: organizationId => db.findMany<PinProfile>({ model: 'relayPinProfile', where: [{ field: 'organizationId', value: organizationId }], limit: 1000 }),
    saveProfile: row => swap('relayPinProfile', row),
    async counter(value) {
      const row = await find<PinCounter>('relayPinCounter', value)
      return row && numbers(row, 'lockedUntil', 'changedAt')
    },
    saveCounter: row => swap('relayPinCounter', row),
    async grant(value) {
      const row = await find<PinGrant>('relayPinGrant', value)
      return row && numbers(row, 'createdAt', 'expiresAt')
    },
    async addGrant(row) { await db.create({ model: 'relayPinGrant', data: { ...row } }) },
    async takeGrant(value, command) {
      if (!command) return take(db, value)
      let work: Promise<boolean> | undefined
      try {
        return await db.transaction(trx => work = (async () => {
          if (!await take(trx, value)) return false
          await trx.create({ model: 'relayPinCommand', data: { ...command } })
          return true
        })())
      } catch (error) {
        await work?.catch(() => {}) // a driver that cannot wait gives up first, while the work still runs
        if (await find('relayPinCommand', command.slot)) return false
        throw error
      }
    },
    async command(value) {
      const row = await find<PinCommand>('relayPinCommand', value)
      return row && numbers(row, 'at')
    },
    addCommand: row => insert('relayPinCommand', row),
    async finishCommand(value, state, time) {
      await db.updateMany({ model: 'relayPinCommand', where: [...at(value), { field: 'state', value: 'started' }], update: { state, at: time } })
    },
    async dropCounters(about) { await db.deleteMany({ model: 'relayPinCounter', where: [{ field: 'about', value: about }] }) },
    async dropGrants(organizationId, userId) {
      await db.deleteMany({ model: 'relayPinGrant', where: [{ field: 'organizationId', value: organizationId }, { field: 'userId', value: userId }] })
    },
    setting: async value => (await find<{ value: string }>('relayPinSetting', value))?.value ?? null,
    async saveSetting(row) {
      const replace = () => db.updateMany({ model: 'relayPinSetting', where: at(row.slot), update: { value: row.value } })
      if (await find('relayPinSetting', row.slot)) { await replace(); return }
      try {
        await db.create({ model: 'relayPinSetting', data: { ...row } })
      } catch (error) {
        if (!await find('relayPinSetting', row.slot)) throw error
        await replace()
      }
    },
    async addEvent(event) { await db.create({ model: 'relayPinEvent', data: { ...event } }) },
    async events(organizationId, before, limit) {
      const rows = await db.findMany<PinEvent>({
        model: 'relayPinEvent', limit, sortBy: { field: 'at', direction: 'desc' },
        where: [{ field: 'organizationId', value: organizationId }, { field: 'at', operator: 'lt', value: before }],
      })
      return rows.map(({ at, actorId, userId, entityId, action, result, requestId }) =>
        ({ organizationId, at: Number(at), actorId, userId, entityId, action, result, requestId }))
    },
    async purge(grantsBefore, countersBefore) {
      await db.deleteMany({ model: 'relayPinGrant', where: [{ field: 'expiresAt', operator: 'lte', value: grantsBefore }] })
      await db.deleteMany({ model: 'relayPinCounter', where: [
        { field: 'total', value: 0 }, { field: 'changedAt', operator: 'lt', value: countersBefore }, { field: 'lockedUntil', operator: 'lt', value: countersBefore },
      ] })
    },
  }
}

const maxBody = 65_536

/** Reads JSON itself, so a huge body stops early and no parser repeats the body in an error. */
async function readBody(request: Request): Promise<any> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new PinError(415, 'JSON_ONLY', 'Send JSON.')
  const parts: Uint8Array[] = []
  let size = 0
  const reader = request.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxBody) {
      reader.cancel().catch(() => {})
      throw new PinError(413, 'TOO_LARGE', 'Too much data.')
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  parts.reduce((offset, part) => { all.set(part, offset); return offset + part.length }, 0)
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(all))
    if (body && typeof body === 'object') return body
  } catch {}
  throw new PinError(400, 'INVALID', 'Invalid JSON.')
}

type Context = Parameters<typeof getAuthoritativeSessionFromCtx>[0] & { request?: Request; params?: Record<string, string>; setStatus(status: number): void }

/** PIN protection for Better Auth. Point `HttpGatewayAccess` and `HttpTransport` at `{your auth path}/relay-pin`. */
export function relayPin(options: RelayPinOptions) {
  // These stop the start of the server. Falling back to something weaker would go unnoticed.
  if (typeof options.secret !== 'string' || options.secret.length < 32) throw new Error('Relay PIN: give a secret of at least 32 characters. Is the environment variable set?')
  if (typeof options.isPerson !== 'function') throw new Error('Relay PIN: give an isPerson function. It must return true only for the session of a person at a screen.')
  let pins: Pins
  let member: PinOptions['member']

  /** The signed-in person, always read again from the session store: not the cookie cache, not a stand-in for an API key. */
  async function actor(ctx: Context, request: Request): Promise<PinActor> {
    const found = await getAuthoritativeSessionFromCtx(ctx)
    if (!found?.session) throw new PinError(401, 'SIGNED_OUT', 'Sign in first.')
    const { session, user } = found
    const authorization = request.headers.get('authorization')
    // Basic belongs to a proxy in front. Every other scheme is a token, and tokens are for machines.
    const person = !(authorization && !/^basic /i.test(authorization)) && !request.headers.has('x-api-key') &&
      !session.impersonatedBy && await options.isPerson(session, request) === true
    const organizationId = options.organization ? await options.organization(session) : session.activeOrganizationId
    const membership = organizationId ? await member(organizationId, user.id) : null
    if (!organizationId || !membership) throw new PinError(403, 'NOT_ALLOWED', 'Choose an organization you belong to.')
    return {
      organizationId, userId: user.id, role: membership.role, memberId: membership.memberId,
      sessionId: session.id, signedInAt: new Date(session.createdAt).getTime(), person,
    }
  }

  async function run<T>(input: unknown, work: (actor: PinActor, request: Request, ctx: Context) => Promise<T>): Promise<T> {
    const ctx = input as Context
    try {
      // Without the original request there is no way to tell a person from a key.
      if (!ctx.request) throw new PinError(400, 'HTTP_ONLY', 'Call this over HTTP.')
      return await work(await actor(ctx, ctx.request), ctx.request, ctx)
    } catch (error) {
      if (error instanceof PinError) {
        if (error.code === 'STORE_UNSAFE') ctx.context.logger.error('relay-pin: ' + error.message)
        throw new APIError(error.status as 400, { code: error.code, message: error.message, ...(error.state && { state: error.state }) })
      }
      if (error instanceof CommandRefused) throw new APIError(error.status as 400, { code: 'REFUSED', message: error.message })
      // Database errors can repeat the values they were given, so only the kind of error is logged.
      ctx.context.logger.error('relay-pin: ' + (error instanceof Error ? error.name : 'unknown error'))
      throw new APIError('INTERNAL_SERVER_ERROR', { code: 'FAILED', message: 'PIN protection is unavailable.' })
    }
  }

  const entityOf = (ctx: Context) => {
    try { return decodeURIComponent(ctx.params?.id ?? '') } catch { throw new PinError(400, 'INVALID', 'Invalid entity.') }
  }
  // The body is read by hand, see readBody. $Infer only gives the client its types.
  const post = <Body>() => ({ method: 'POST', disableBody: true, metadata: { noStore: true, $Infer: { body: {} as Body } } }) as const
  const get = <Query>() => ({ method: 'GET', metadata: { noStore: true, $Infer: { query: {} as Query } } }) as const
  /** An owner's change: a name for the endpoint, and what to do with the body. */
  const manage = <Body, Path extends string>(path: Path, work: (who: PinActor, body: Body) => Promise<void>) =>
    createAuthEndpoint(path, post<Body>(), ctx => run(ctx, async (who, request) => {
      await work(who, await readBody(request))
      return { ok: true }
    }))

  return {
    id: 'relay-pin',
    schema,
    init(ctx) {
      if (!ctx.options.database) throw new Error('Relay PIN: Better Auth needs a database.')
      if (!options.member && !ctx.options.plugins?.some(plugin => plugin.id === 'organization')) {
        throw new Error('Relay PIN: add the organization plugin, or give your own organization and member functions.')
      }
      member = options.member ?? (async (organizationId, userId): Promise<PinMember | null> => {
        const row = await ctx.adapter.findOne<{ id: string; role: string }>({
          model: 'member', where: [{ field: 'organizationId', value: organizationId }, { field: 'userId', value: userId }],
        })
        const user = row && await ctx.internalAdapter.findUserById(userId) as { name: string; banned?: boolean; banExpires?: Date | null } | null
        if (!row || !user || (user.banned && !(user.banExpires && new Date(user.banExpires) < new Date()))) return null
        return { memberId: row.id, role: row.role, name: user.name }
      })
      const freshAge = ctx.sessionConfig.freshAge
      const fresh = options.freshSeconds ?? 600
      pins = createPins({
        ...options, member,
        onEvent(event) {
          if (event.result === 'history-failed') ctx.logger.error('relay-pin: the history could not be written')
          return options.onEvent?.(event)
        },
        freshSeconds: freshAge ? Math.min(freshAge, fresh) : fresh,
        store: options.store ?? betterAuthPinStore(ctx.adapter),
      })
    },
    rateLimit: [{ pathMatcher: (path: string) => /^\/relay-pin\/entities\/[^/]+\/grants$/.test(path), window: 10, max: 10 }],
    endpoints: {
      relayPinGrant: createAuthEndpoint('/relay-pin/entities/:id/grants', post<{ userId: string; pin: string; command: Command }>(),
        ctx => run(ctx, async (who, request, context) => {
          const { userId, pin, command } = await readBody(request)
          const result = await pins.verify(who, { entityId: entityOf(context), userId, pin, command })
          if (!('grant' in result)) context.setStatus(result.lockedUntil ? 429 : 403)
          return result
        })),
      relayPinCommand: createAuthEndpoint('/relay-pin/entities/:id/commands', post<Command>(),
        ctx => run(ctx, async (who, request, context) => {
          const { action, args, expectedRevision, requestId } = await readBody(request)
          const command: Command = { action, args, expectedRevision, requestId }
          return pins.run(who, { entityId: entityOf(context), command, grant: request.headers.get('x-relay-grant') }, options.command)
        })),
      relayPinRead: createAuthEndpoint('/relay-pin/entities/:id', get(),
        ctx => run(ctx, async (who, request, context) =>
          options.read(await pins.read(who, { entityId: entityOf(context), grant: request.headers.get('x-relay-grant') })))),
      relayPinChangeOwn: createAuthEndpoint('/relay-pin/change-own', post<{ current?: string; pin: string }>(),
        ctx => run(ctx, async (who, request, context) => {
          const result = await pins.changeOwn(who, await readBody(request))
          if (!('ok' in result)) context.setStatus(result.lockedUntil ? 429 : 403)
          return result
        })),
      relayPinProfiles: createAuthEndpoint('/relay-pin/profiles', get<{ entity?: string }>(),
        ctx => run(ctx, (who, request) => pins.profiles(who, new URL(request.url).searchParams.get('entity') ?? undefined))),
      relayPinHistory: createAuthEndpoint('/relay-pin/history', get<{ before?: number; limit?: number }>(),
        ctx => run(ctx, (who, request) => {
          const query = new URL(request.url).searchParams
          const number = (name: string) => query.has(name) ? Number(query.get(name)) : undefined
          return pins.history(who, { before: number('before'), limit: number('limit') })
        })),
      relayPinLimits: createAuthEndpoint('/relay-pin/limits', get(), ctx => run(ctx, who => pins.limits(who))),
      relayPinEnroll: manage('/relay-pin/enroll', (who, body: { userId: string; pin: string }) => pins.enroll(who, body)),
      relayPinChange: manage('/relay-pin/change', (who, body: { userId: string; pin: string }) => pins.change(who, body)),
      relayPinDisable: manage('/relay-pin/disable', (who, body: { userId: string }) => pins.disable(who, body)),
      relayPinResetLockout: manage('/relay-pin/reset-lockout', (who, body: { userId: string }) => pins.resetLockout(who, body)),
      relayPinSetLimits: manage('/relay-pin/set-limits', (who, body: PinLimits) => pins.setLimits(who, body)),
      relayPinSetProtection: manage('/relay-pin/set-protection', (who, body: { entityId: string; secure: boolean }) => pins.setProtection(who, body)),
    },
  } satisfies BetterAuthPlugin
}
