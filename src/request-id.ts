/**
 * A fresh ID for one command. Browsers offer crypto.randomUUID only over HTTPS and on localhost,
 * so on a plain home address the same kind of ID is made from random bytes. There is no weaker way.
 */
export function requestId(): string {
  const source = globalThis.crypto as Partial<Crypto> | undefined
  if (typeof source?.randomUUID === 'function') return source.randomUUID()
  if (typeof source?.getRandomValues !== 'function') {
    throw new Error('This browser has no safe random numbers for a request ID. Nothing was sent.')
  }
  const bytes = source.getRandomValues(new Uint8Array(16))
  bytes[6] = bytes[6] & 0x0f | 0x40 // Version 4
  bytes[8] = bytes[8] & 0x3f | 0x80
  return Array.from(bytes, (byte, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + byte.toString(16).padStart(2, '0')).join('')
}
