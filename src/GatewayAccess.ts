import { assertSecurePage } from './secure-page.ts'
import { HttpTransport, TransportError, type Command, type Snapshot } from './transport.ts'

/** A protected request can finish without an operation when the user closes the prompt. */
export interface GatewayAccess {
  openView?(entityId: string, signal: AbortSignal): Promise<Snapshot | null>
  send(entityId: string, command: Command, signal: AbortSignal): Promise<Snapshot | null>
}

export type GatewayResult = {
  ok: boolean
  message: string
  remaining: number
  lockedUntil: number // Unix time in milliseconds, zero when available
}

export type GatewayPrompt = {
  entityId: string
  command: Command
  signal: AbortSignal
  verify: (userId: string, pin: string) => Promise<GatewayResult>
}

/** Resolve after verification. Return false on cancellation, and close on abort. */
export type GatewayAsk = (request: GatewayPrompt) => Promise<void | boolean>

type Options = Omit<RequestInit, 'body' | 'method' | 'signal'>
const grantHeader = 'X-Relay-Grant'

function validCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Host code supplies the keypad. Only the configured HTTPS service validates the PIN.
 * One local grant can be spent on exactly one read or write. The gateway enforces
 * scope, expiry, lockouts, authorization and atomic consumption across clients.
 */
export class HttpGatewayAccess implements GatewayAccess {
  private readonly base: string
  private readonly ask: GatewayAsk
  private readonly options: Options

  constructor(baseURL: string, ask: GatewayAsk, options: Options = {}) {
    const url = new URL(baseURL, globalThis.location?.href ?? 'https://localhost/')
    // Plain HTTP would expose the PIN on the network. Only this computer itself is exempt.
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) || url.username || url.password || url.hash || url.search) {
      throw new Error('Provide an HTTPS gateway URL (or localhost) without credentials, query or fragment.')
    }
    this.base = url.href.replace(/\/+$/, '')
    this.ask = ask
    this.options = { ...options, cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' }
  }

  async openView(entityId: string, signal: AbortSignal): Promise<Snapshot | null> {
    assertSecurePage()
    // No entity revision is available before the protected read.
    const intent = { action: 'readSnapshot', args: {}, expectedRevision: 0, requestId: crypto.randomUUID() }
    return this.exchange(entityId, intent, signal, true)
  }

  async send(entityId: string, command: Command, signal: AbortSignal): Promise<Snapshot | null> {
    if (command.action === 'readSnapshot') throw new Error('Use openView for protected reads.')
    return this.exchange(entityId, command, signal, false)
  }

  private async exchange(entityId: string, command: Command, signal: AbortSignal, read: boolean): Promise<Snapshot | null> {
    signal.throwIfAborted()
    assertSecurePage()
    if (!entityId.trim() || entityId === '.' || entityId === '..') throw new TypeError('Invalid entity ID')
    // Separate copies keep prompt edits from modifying the command.
    const { action, args, expectedRevision, requestId } = command
    const intent = structuredClone({ action, args, expectedRevision, requestId })
    const url = this.base + '/entities/' + encodeURIComponent(entityId) + '/grants'
    const headers = new Headers(this.options.headers)
    headers.delete(grantHeader)
    headers.set('Content-Type', 'application/json')
    headers.set('Accept', 'application/json')

    const prompt = new AbortController()
    const abort = () => prompt.abort()
    signal.addEventListener('abort', abort, { once: true })
    let token: string | undefined
    let pending = false
    const verify: GatewayPrompt['verify'] = async (userId, pin) => {
      prompt.signal.throwIfAborted()
      if (pending || token) throw new Error('A verification is already in progress or accepted.')
      if (typeof userId !== 'string' || !userId.trim() || typeof pin !== 'string' || !/^(?:\d{4}|\d{6}|\d{8})$/.test(pin)) {
        throw new TypeError('Select a user and enter their full PIN.')
      }
      pending = true
      try {
        const response = await fetch(url, {
          ...this.options, headers, signal: prompt.signal, method: 'POST',
          body: JSON.stringify({ userId, pin, command: intent }),
        })
        if (![200, 403, 429].includes(response.status)) {
          throw new TransportError(response.status, 'The gateway could not verify this action.')
        }
        // Use only typed protocol values. Never display a raw service error body.
        const result: unknown = await response.json()
        prompt.signal.throwIfAborted()
        if (!result || typeof result !== 'object') throw new Error()
        if (response.status === 200) {
          if (!('grant' in result) || typeof result.grant !== 'string' ||
              !/^[\x21-\x7E]{1,4096}$/.test(result.grant)) throw new Error()
          token = result.grant
          return { ok: true, message: 'Verified', remaining: 0, lockedUntil: 0 }
        }
        if (!('remaining' in result) || !validCount(result.remaining) ||
            !('lockedUntil' in result) || !validCount(result.lockedUntil) ||
            (response.status === 429 && !result.lockedUntil)) throw new Error()
        return {
          ok: false,
          message: result.lockedUntil ? 'Try again after the timeout.' : 'Access denied.',
          remaining: result.remaining,
          lockedUntil: result.lockedUntil,
        }
      } catch (error) {
        prompt.signal.throwIfAborted()
        if (error instanceof TransportError) throw error
        throw new Error('PIN verification is unavailable.')
      } finally {
        pending = false
      }
    }
    let accepted: void | boolean
    try {
      accepted = await this.ask({ entityId, command: structuredClone(intent), signal: prompt.signal, verify })
    } finally {
      signal.removeEventListener('abort', abort)
      prompt.abort() // Invalidate the callback, including a request still pending at cancellation.
    }
    signal.throwIfAborted()
    if (!token || accepted === false) return null
    const authorized = new Headers(headers)
    authorized.set(grantHeader, token)
    const once = new HttpTransport(this.base, { ...this.options, headers: authorized })
    try {
      const result = read
        ? await once.read(entityId, signal)
        : await once.send(entityId, intent, signal)
      signal.throwIfAborted()
      return result
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof TransportError) throw error
      throw new Error(read
        ? 'Could not load the protected view.'
        : 'Could not confirm the protected command. Refresh before retrying.')
    }
  }
}
