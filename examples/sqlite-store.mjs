// A PIN store in plain SQL, for a synchronous SQLite driver such as node:sqlite or better-sqlite3.
// Give it a connection that nothing else uses, best with a file of its own: sqlitePinStore(new Database('pins.db')).
// On a shared connection the count of a wrong PIN would be lost when someone else's transaction rolls back.
// The second argument is optional and runs the work in your own kind of transaction.
// Nothing can run between the start and the end of a transaction, because the work never waits.
const columns = {
  relay_pin_profile: ['slot', 'organizationId', 'userId', 'memberId', 'length', 'hash', 'state', 'rev'],
  relay_pin_counter: ['slot', 'about', 'failures', 'lockouts', 'lockedUntil', 'total', 'changedAt', 'rev'],
  relay_pin_grant: ['slot', 'organizationId', 'userId', 'profileRev', 'binding', 'createdAt', 'expiresAt'],
  relay_pin_command: ['slot', 'organizationId', 'entityId', 'actorId', 'userId', 'action', 'requestId', 'fingerprint', 'state', 'at'],
  relay_pin_setting: ['slot', 'organizationId', 'value'],
  relay_pin_event: ['organizationId', 'at', 'actorId', 'userId', 'entityId', 'action', 'result', 'requestId'],
}
const numbers = new Set(['length', 'rev', 'failures', 'lockouts', 'lockedUntil', 'total', 'changedAt', 'profileRev', 'createdAt', 'expiresAt', 'at'])

const indexes = { relay_pin_profile: 'organizationId', relay_pin_counter: 'about', relay_pin_grant: 'expiresAt', relay_pin_event: 'organizationId, at' }

export function sqlitePinStore(db, transaction = work => {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}) {
  const taken = () => db.inTransaction ?? db.isTransaction // better-sqlite3, node:sqlite
  if (typeof taken() !== 'boolean') throw new Error('PIN store: this SQLite driver has no inTransaction or isTransaction.')
  let own = false
  const alone = () => { if (!own && taken()) throw new Error('PIN store: someone else has a transaction open here. Give the PIN store a connection of its own.') }
  alone()
  for (const [table, names] of Object.entries(columns)) db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${names.map(name =>
    name + (numbers.has(name) ? ' INTEGER' : ' TEXT') + ' NOT NULL' + (name === 'slot' ? ' PRIMARY KEY' : '')).join(', ')})`)
  for (const [table, names] of Object.entries(indexes)) db.exec(`CREATE INDEX IF NOT EXISTS ${table}_by ON ${table} (${names})`)
  db.exec('CREATE INDEX IF NOT EXISTS relay_pin_counter_quiet ON relay_pin_counter (changedAt)')
  const run = (sql, ...values) => { alone(); return Number(db.prepare(sql).run(...values).changes) }
  const find = (table, slot) => db.prepare(`SELECT * FROM ${table} WHERE slot = ?`).get(slot) ?? null
  const values = (table, row) => columns[table].map(name => row[name])
  const insert = (table, row, rule = '') =>
    run(`INSERT INTO ${table} (${columns[table]}) VALUES (${columns[table].map(() => '?')}) ${rule}`, ...values(table, row))
  const swap = (table, row) => row.rev === 1 ? insert(table, row, 'ON CONFLICT (slot) DO NOTHING') === 1
    : run(`UPDATE ${table} SET ${columns[table].map(name => name + ' = ?')} WHERE slot = ? AND rev = ?`, ...values(table, row), row.slot, row.rev - 1) === 1
  const addCommand = row => insert('relay_pin_command', row, 'ON CONFLICT (slot) DO NOTHING') === 1
  const undo = new Error('undo')
  const late = new Error('PIN store: the transaction must do its work at once and return the result, not a promise.')

  return {
    profile: async slot => find('relay_pin_profile', slot),
    profiles: async organizationId => db.prepare('SELECT * FROM relay_pin_profile WHERE organizationId = ?').all(organizationId),
    saveProfile: async row => swap('relay_pin_profile', row),
    counter: async slot => find('relay_pin_counter', slot),
    saveCounter: async row => swap('relay_pin_counter', row),
    grant: async slot => find('relay_pin_grant', slot),
    addGrant: async row => { insert('relay_pin_grant', row) },
    async takeGrant(slot, command) {
      alone()
      let open = true
      try {
        const done = transaction(() => {
          if (!open) throw late
          own = true
          if (!run('DELETE FROM relay_pin_grant WHERE slot = ?', slot)) return false
          if (command && !addCommand(command)) throw undo // brings the grant back
          return true
        })
        if (typeof done !== 'boolean') {
          Promise.resolve(done).catch(() => {})
          throw late
        }
        return done
      } catch (error) {
        if (error === undo) return false
        throw error
      } finally {
        open = own = false
      }
    },
    command: async slot => find('relay_pin_command', slot),
    addCommand: async row => addCommand(row),
    finishCommand: async (slot, state, at) => { run("UPDATE relay_pin_command SET state = ?, at = ? WHERE slot = ? AND state = 'started'", state, at, slot) },
    dropCounters: async about => { run('DELETE FROM relay_pin_counter WHERE about = ?', about) },
    dropGrants: async (organizationId, userId) => { run('DELETE FROM relay_pin_grant WHERE organizationId = ? AND userId = ?', organizationId, userId) },
    setting: async slot => find('relay_pin_setting', slot)?.value ?? null,
    saveSetting: async row => { insert('relay_pin_setting', row, 'ON CONFLICT (slot) DO UPDATE SET value = excluded.value') },
    addEvent: async event => { insert('relay_pin_event', event) },
    events: async (organizationId, before, limit) =>
      db.prepare('SELECT * FROM relay_pin_event WHERE organizationId = ? AND at < ? ORDER BY at DESC, rowid DESC LIMIT ?').all(organizationId, before, limit),
    async purge(grantsBefore, countersBefore) {
      run('DELETE FROM relay_pin_grant WHERE expiresAt <= ?', grantsBefore)
      run('DELETE FROM relay_pin_counter WHERE total = 0 AND changedAt < ? AND lockedUntil < ?', countersBefore, countersBefore)
    },
  }
}
