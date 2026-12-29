// Type check only: a host's setup and the owner's client keep their types.
import { betterAuth } from 'better-auth'
import { createAuthClient } from 'better-auth/client'
import { organization } from 'better-auth/plugins'
import { relayPin } from '../src/server/better-auth.ts'
import { relayPinClient } from '../src/server/better-auth-client.ts'

const snapshot = { revision: 1, at: '', state: {} }
export const auth = betterAuth({
  plugins: [organization(), relayPin({ secret: '', isPerson: () => true, entity: async (_, id) => ({ id, view: false }), read: async () => snapshot, command: async ({ command }) => ({ ...snapshot, revision: command.expectedRevision }) })],
})
// @ts-expect-error the secret and isPerson have no default
relayPin({ entity: async () => null, read: async () => snapshot, command: async () => snapshot })
const client = createAuthClient({ plugins: [relayPinClient()] })
export async function calls() {
  const { data } = await client.relayPin.profiles({ query: { entity: 'lock' } })
  const length: 4 | 6 | 8 | undefined = data?.[0].length
  // @ts-expect-error the length is a number
  const wrong: string | undefined = data?.[0].length
  await client.relayPin.enroll({ userId: 'a', pin: '1234' })
  // @ts-expect-error a PIN is text, so leading zeros stay
  await client.relayPin.enroll({ userId: 'a', pin: 1234 })
  return [length, wrong]
}
