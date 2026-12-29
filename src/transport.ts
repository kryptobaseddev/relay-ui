/** The card boundary. Keep vendor-specific fields and clients behind Transport. */
export type State = Record<string, string | number | boolean | number[]>
export type Snapshot = { revision: number; at: string; state: State }
export type Command = {
  action: string
  args: State
  expectedRevision: number
  requestId: string
}
export interface Transport {
  read(id: string, signal?: AbortSignal): Promise<Snapshot>
  send(id: string, command: Command, signal?: AbortSignal): Promise<Snapshot>
  subscribe(
    id: string,
    onData: (snapshot: Snapshot) => void,
    onError?: (error: Error) => void,
  ): () => void
}

export class TransportError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'TransportError'
    this.status = status
  }
}

function record(x: unknown): x is Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  const proto = Object.getPrototypeOf(x)
  return proto === null || proto === Object.prototype
}

function revision(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

function validId(id: string) {
  if (typeof id !== 'string' || !id.trim() || id === '.' || id === '..') {
    throw new TypeError('Expected an entity ID')
  }
  return id
}

/** Copy at the boundary so one card cannot change another card's readings. */
function stateCopy(input: unknown): State {
  if (!record(input)) throw new TypeError('Expected a state object')
  return Object.fromEntries(Object.entries(input).map(([key, value]) => {
    if (typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) return [key, value]
    if (Array.isArray(value)) {
      const samples = [...value]
      if (samples.every(Number.isFinite)) return [key, samples]
    }
    throw new TypeError(`Invalid value for field ${key}`)
  }))
}

function snapshotCopy(input: unknown): Snapshot {
  if (!record(input) || !revision(input.revision) || typeof input.at !== 'string' ||
      !Number.isFinite(Date.parse(input.at))) throw new TypeError('Invalid entity snapshot')
  return { revision: input.revision, at: input.at, state: stateCopy(input.state) }
}

function commandCopy(cmd: Command): Command {
  const { action, args, expectedRevision, requestId } = cmd
  if (typeof action !== 'string' || !action.trim() ||
      typeof requestId !== 'string' || !requestId.trim() || !revision(expectedRevision)) {
    throw new TypeError('Invalid entity command')
  }
  return { action, args: stateCopy(args), expectedRevision, requestId }
}

function report(cause: unknown, onError?: (error: Error) => void) {
  const error = cause instanceof Error ? cause : new Error(String(cause))
  if (!onError) { console.error(error); return }
  try { onError(error) } catch (observerError) { console.error(observerError) }
}

type Reducer = (id: string, old: State, action: string, args: State) => State
type Listener = (snapshot: Snapshot) => void
type Receipt = { signature: string; result: Snapshot }

export class MemoryTransport implements Transport {
  private readonly entities = new Map<string, Snapshot>()
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly receipts = new Map<string, Map<string, Receipt>>()
  private readonly reduce: Reducer

  constructor(seed: Record<string, State>, reduce: Reducer) {
    this.reduce = reduce
    for (const [id, state] of Object.entries(seed)) this.push(id, state)
  }

  peek(id: string): Snapshot {
    const snap = this.entities.get(validId(id))
    if (!snap) throw new TransportError(404, `Unknown entity ${id}`)
    return snapshotCopy(snap)
  }

  async read(id: string, signal?: AbortSignal) {
    signal?.throwIfAborted()
    return this.peek(id)
  }

  private commit(id: string, state: State): Snapshot {
    const next = (this.entities.get(id)?.revision ?? -1) + 1
    if (!revision(next)) throw new RangeError('Entity revision exhausted')
    const snap = { revision: next, at: new Date().toISOString(), state: stateCopy(state) }
    this.entities.set(id, snap)
    return snap
  }

  private notify(id: string, snap: Snapshot) {
    this.listeners.get(id)?.forEach(listener => listener(snap))
  }

  /** Inject a simulated sensor update. Replaces all fields, including arrays. */
  push(id: string, state: State): void {
    this.notify(id, this.commit(validId(id), state))
  }

  async send(id: string, command: Command, signal?: AbortSignal): Promise<Snapshot> {
    signal?.throwIfAborted()
    const current = this.peek(id)
    const { action, args, expectedRevision, requestId } = commandCopy(command)
    const signature = JSON.stringify([action, expectedRevision, Object.entries(args).sort(
      ([a], [b]) => a < b ? -1 : a > b ? 1 : 0,
    )])
    const cache = this.receipts.get(id) ?? new Map<string, Receipt>()
    const prior = cache.get(requestId)
    if (prior) {
      if (prior.signature !== signature) throw new TransportError(409, 'Request ID already used')
      return snapshotCopy(prior.result)
    }
    if (expectedRevision !== current.revision) {
      throw new TransportError(409, 'Entity changed. Refresh before sending a new command.')
    }
    const result = this.commit(id, this.reduce(id, current.state, action, args))
    cache.set(requestId, { signature, result })
    if (cache.size > 128) cache.delete(cache.keys().next().value!)
    this.receipts.set(id, cache)
    this.notify(id, result)
    return snapshotCopy(result)
  }

  subscribe(id: string, onData: Listener, onError?: (error: Error) => void) {
    validId(id)
    const listeners = this.listeners.get(id) ?? new Set<Listener>()
    let last = -1
    const deliver: Listener = snap => {
      if (snap.revision <= last) return
      last = snap.revision
      try { onData(snapshotCopy(snap)) } catch (err) { report(err, onError) }
    }
    listeners.add(deliver)
    this.listeners.set(id, listeners)
    try { deliver(this.peek(id)) } catch (err) { report(err, onError) }
    return () => {
      if (listeners.delete(deliver) && listeners.size === 0) this.listeners.delete(id)
    }
  }
}

type FetchOptions = Omit<RequestInit, 'body' | 'method' | 'signal'>

export class HttpTransport implements Transport {
  private readonly baseURL: string
  private readonly options: FetchOptions
  private readonly pollMs: number

  constructor(baseURL: string, options: FetchOptions = {}, pollMs = 5000) {
    if (!Number.isFinite(pollMs) || pollMs <= 0) throw new RangeError('Invalid poll interval')
    this.baseURL = baseURL.replace(/\/+$/, '')
    this.options = options
    this.pollMs = pollMs
  }

  private async request(id: string, signal?: AbortSignal, command?: Command): Promise<Snapshot> {
    const entity = `${this.baseURL}/entities/${encodeURIComponent(validId(id))}`
    const headers = new Headers(this.options.headers)
    headers.set('Accept', 'application/json')
    if (command) headers.set('Content-Type', 'application/json')
    const response = await fetch(command ? entity + '/commands' : entity, {
      cache: 'no-store',
      ...this.options,
      headers,
      method: command ? 'POST' : 'GET',
      body: command ? JSON.stringify(commandCopy(command)) : null,
      signal: signal ?? null,
    })
    if (!response.ok) throw new TransportError(response.status, `Entity request failed (${response.status})`)
    return snapshotCopy(await response.json())
  }

  read(id: string, signal?: AbortSignal) {
    return this.request(id, signal)
  }

  send(id: string, command: Command, signal?: AbortSignal) {
    return this.request(id, signal, command)
  }

  subscribe(id: string, onData: Listener, onError?: (error: Error) => void) {
    validId(id)
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout> | undefined
    let last = -1
    const poll = async () => {
      try {
        const snap = await this.read(id, signal)
        if (!signal.aborted && snap.revision > last) {
          last = snap.revision
          onData(snap)
        }
      } catch (err) {
        if (!signal.aborted) {
          report(err, onError)
          if (err instanceof TransportError && [401, 403, 404].includes(err.status)) return
        }
      }
      if (!signal.aborted) timer = setTimeout(poll, this.pollMs)
    }
    void poll()
    return () => { clearTimeout(timer); controller.abort() }
  }
}
