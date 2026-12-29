import type { BetterAuthPlugin, DBAdapter } from 'better-auth'
import { APIError, createAuthEndpoint, getAuthoritativeSessionFromCtx } from 'better-auth/api'
import type { Command, Snapshot } from '../transport.ts'
import { createPins, PinError, type PinActor, type PinLimits, type PinMember, type PinOptions, type Pins } from './pins.ts'
import type { PinCounter, PinEvent, PinGrant, PinProfile, PinStore, PinUse } from './store.ts'

type Trx = Omit<DBAdapter, 'transaction'>
/** One allowed read or command. `userId` is the person whose PIN was used, null when none was needed. */
export type RelayCall = { organizationId: string; actorId: string; role: string; entityId: string; userId: string | null }

export type RelayPinOptions = Omit<PinOptions, 'store' | 'secret' | 'member'> & {
  /** At least 32 characters, kept outside the database. Default: the secret of Better Auth. Give your own if you rotate that one. */
  secret?: string
  /** Returns the current snapshot of an entity. */
  read(call: RelayCall): Promise<Snapshot>
  /**
   * Runs one command and returns the new snapshot. Refuse a request ID you have seen and a stale
   * revision here. An error with a `status` from 400 to 499 keeps that status.
   */
  command(call: RelayCall & { command: Command }): Promise<Snapshot>
  /** Save the command record in the transaction that uses up the grant. The adapter must have real transactions. */
  saveCommand?(use: PinUse, trx: Trx): Promise<void>
  /** Default: the active organization of the session. */
  organization?(session: Record<string, unknown>): string | null | Promise<string | null>
  /** Default: the member table of the organization plugin, without banned people. */
  member?: PinOptions['member']
  /** Return false for sessions that belong to an AI, a script or a device. Keys, bearer tokens and impersonation are always refused. */
  isPerson?(session: Record<string, unknown>, request: Request): boolean | Promise<boolean>
  /** Your own store, instead of tables made by this plugin. */
  store?: PinStore
}

const text = { type: 'string', required: true } as const
const count = { type: 'number', required: true } as const
const time = { type: 'number', required: true, bigint: true } as const
const slot = { type: 'string', required: true, unique: true } as const
const schema = {
  relayPinProfile: { fields: { slot, organizationId: { ...text, index: true }, userId: text, memberId: text, length: count, hash: { ...text, returned: false }, enabled: { type: 'boolean', required: true }, rev: count } },
  relayPinCounter: { fields: { slot, failures: count, lockouts: count, lockedUntil: time, changedAt: time, rev: count } },
  relayPinGrant: { fields: { slot, organizationId: text, userId: text, profileRev: count, binding: { ...text, returned: false }, createdAt: time, expiresAt: time } },
  relayPinSetting: { fields: { slot, organizationId: text, value: text } },
  relayPinEvent: { fields: { organizationId: { ...text, index: true }, at: time, actorId: text, userId: text, entityId: text, action: text, result: text, requestId: text } },
} satisfies BetterAuthPlugin['schema']

/** The PIN store on the database of Better Auth. */
export function betterAuthPinStore(db: DBAdapter, saveCommand?: RelayPinOptions['saveCommand']): PinStore {
  const at = (value: string) => [{ field: 'slot', value }]
  const find = <Row>(model: string, value: string) => db.findOne<Row>({ model, where: at(value) })
  // Some databases return large numbers as text.
  const numbers = <Row extends object>(row: Row, ...keys: (keyof Row)[]) =>
    ({ ...row, ...Object.fromEntries(keys.map(key => [key, Number(row[key])])) })
  /** One statement each: an insert against the unique slot, or an update that only fits the previous rev. */
  async function swap(model: string, row: PinProfile | PinCounter) {
    const { rev, ...set } = row
    if (rev > 1) return !!await db.incrementOne({ model, where: [...at(row.slot), { field: 'rev', value: rev - 1 }], increment: { rev: 1 }, set })
    try {
      await db.create({ model, data: { ...row } })
      return true
    } catch (error) {
      if (await find(model, row.slot)) return false
      throw error
    }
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
    takeGrant: (value, use) => !use || !saveCommand ? take(db, value) : db.transaction(async trx => {
      if (!await take(trx, value)) return false
      await saveCommand(use, trx)
      return true
    }),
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
        { field: 'changedAt', operator: 'lt', value: countersBefore }, { field: 'lockedUntil', operator: 'lt', value: countersBefore },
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
      !session.impersonatedBy && (await options.isPerson?.(session, request) ?? true)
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
      if (error instanceof PinError) throw new APIError(error.status as 400, { code: error.code, message: error.message })
      const status = Number((error as { status?: unknown } | null)?.status)
      if (status >= 400 && status < 500) throw new APIError(status as 400, { code: 'REFUSED', message: 'The hub refused this.' })
      // Database errors can repeat the values they were given, so only the kind of error is logged.
      ctx.context.logger.error('relay-pin: ' + (error instanceof Error ? error.name : 'unknown error'))
      throw new APIError('INTERNAL_SERVER_ERROR', { code: 'FAILED', message: 'PIN protection is unavailable.' })
    }
  }

  const entityOf = (ctx: Context) => {
    try { return decodeURIComponent(ctx.params?.id ?? '') } catch { throw new PinError(400, 'INVALID', 'Invalid entity.') }
  }
  const call = (who: PinActor, entityId: string, userId: string | null): RelayCall =>
    ({ organizationId: who.organizationId, actorId: who.userId, role: who.role, entityId, userId })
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
      if (options.saveCommand && (options.store || !ctx.adapter.options?.adapterConfig.transaction)) {
        throw new Error('Relay PIN: saveCommand needs a Better Auth adapter with transactions turned on.')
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
        ...options, member, secret: options.secret ?? ctx.secret,
        freshSeconds: freshAge ? Math.min(freshAge, fresh) : fresh,
        store: options.store ?? betterAuthPinStore(ctx.adapter, options.saveCommand),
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
          const entityId = entityOf(context), command: Command = { action, args, expectedRevision, requestId }
          const userId = await pins.spend(who, { entityId, command, grant: request.headers.get('x-relay-grant') })
          return options.command({ ...call(who, entityId, userId), command })
        })),
      relayPinRead: createAuthEndpoint('/relay-pin/entities/:id', get(),
        ctx => run(ctx, async (who, request, context) => {
          const entityId = entityOf(context)
          return options.read(call(who, entityId, await pins.spend(who, { entityId, grant: request.headers.get('x-relay-grant') })))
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
