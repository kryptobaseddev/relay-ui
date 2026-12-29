// A small hub with Better Auth, SQLite and one simulated door lock. Run it: node examples/better-auth-host.mjs
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { betterAuth } from 'better-auth'
import { toNodeHandler } from 'better-auth/node'
import { organization } from 'better-auth/plugins'
import { lookup, reduce, seed } from '@kryptobaseddev/relay-ui/contract'
import { CommandRefused, relayPin } from '@kryptobaseddev/relay-ui/better-auth'

// Every session remembers how it was made. Sessions made in other ways, such as by a script on the server, are not people.
// A person's password in the hands of an AI still looks like a person: never hand it out.
const signIns = ['/sign-in/email', '/sign-up/email']
export const isPerson = session => signIns.includes(session.madeBy)

/** Pass `pin` and `auth` to change options. The tests use this. */
export async function startHost({ file = ':memory:', port = 0, secret, pin = {}, auth: more = {} }) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE IF NOT EXISTS door (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL)')
  for (const id of ['door/front', 'camera', 'lamp']) {
    const card = { 'door/front': 'lock', camera: 'camera', lamp: 'light' }[id]
    db.prepare('INSERT OR IGNORE INTO door VALUES (?, 0, ?, ?)').run(id, new Date().toISOString(), JSON.stringify(seed[card]))
  }
  const specs = { 'door/front': lookup.lock, camera: lookup.camera, lamp: lookup.light }
  const snapshot = id => {
    const row = db.prepare('SELECT * FROM door WHERE id = ?').get(id)
    return { revision: row.revision, at: row.at, state: JSON.parse(row.state) }
  }

  const server = createServer()
  await new Promise(done => server.listen(port, '127.0.0.1', done))
  const origin = 'http://127.0.0.1:' + server.address().port

  const auth = betterAuth({
    database: db, secret, baseURL: origin, telemetry: { enabled: false },
    emailAndPassword: { enabled: true },
    ...more,
    session: { ...more.session, additionalFields: { madeBy: { type: 'string', required: false, input: false } } },
    databaseHooks: { session: { create: { before: async (session, ctx) => ({ data: { ...session, madeBy: ctx?.path ?? '' } }) } } },
    plugins: [
      organization(),
      relayPin({
        secret, // use one of its own, not the one of Better Auth
        isPerson,
        // The server decides what is protected. The lamp is open until an owner protects it.
        entity: (_organization, id) => Object.hasOwn(specs, id) ? { id, secure: id !== 'lamp', view: id === 'camera' } : null,
        read: async ({ entityId }) => snapshot(entityId),
        async command({ entityId, command: { action, args, expectedRevision } }) {
          const state = reduce(specs[entityId], snapshot(entityId).state, action, args)
          const done = db.prepare('UPDATE door SET revision = revision + 1, at = ?, state = ? WHERE id = ? AND revision = ?')
            .run(new Date().toISOString(), JSON.stringify(state), entityId, expectedRevision)
          if (!done.changes) throw new CommandRefused(409) // nothing happened, that is certain
          return snapshot(entityId)
        },
        ...pin,
      }),
      ...more.plugins ?? [],
    ],
  })
  await (await auth.$context).runMigrations()
  server.on('request', toNodeHandler(auth))
  return {
    auth, db, origin, api: origin + '/api/auth/relay-pin', snapshot,
    stop: () => new Promise(done => { server.closeAllConnections(); server.close(() => { db.close(); done() }) }),
  }
}

if (process.argv[1]?.endsWith('better-auth-host.mjs')) {
  const host = await startHost({ secret: process.env.BETTER_AUTH_SECRET })
  console.log('Hub for tests on ' + host.origin + '. Everything is gone when it stops.')
}
