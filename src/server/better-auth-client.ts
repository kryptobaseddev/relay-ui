import type { BetterAuthClientPlugin } from 'better-auth/client'
import type { relayPin } from './better-auth.ts'

/** Adds `authClient.relayPin.enroll({ userId, pin })` and the other owner calls. PIN checks go through `HttpGatewayAccess`. */
export const relayPinClient = () => ({
  id: 'relay-pin',
  $InferServerPlugin: {} as ReturnType<typeof relayPin>,
  pathMethods: { '/relay-pin/profiles': 'GET', '/relay-pin/history': 'GET', '/relay-pin/limits': 'GET' },
}) satisfies BetterAuthClientPlugin
