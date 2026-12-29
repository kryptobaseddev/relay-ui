// A PIN store in plain SQL, for a host without Better Auth. Works with node:sqlite.
// The driver is synchronous, so nothing can run between BEGIN and COMMIT. With an asynchronous
// driver use its transaction function for takeGrant. The other atomic calls are single statements.
const columns = {
  relay_pin_profile: ['slot', 'organizationId', 'userId', 'memberId', 'length', 'hash', 'enabled', 'rev'],
  relay_pin_counter: ['slot', 'failures', 'lockouts', 'lockedUntil', 'changedAt', 'rev'],
  relay_pin_grant: ['slot', 'organizationId', 'userId', 'profileRev', 'binding', 'createdAt', 'expiresAt'],
  relay_pin_setting: ['slot', 'organizationId', 'value'],
  relay_pin_event: ['organizationId', 'at', 'actorId', 'userId', 'entityId', 'action', 'result', 'requestId'],
}
const numbers = new Set(['length', 'enabled', 'rev', 'failures', 'lockouts', 'lockedUntil', 'changedAt', 'profileRev', 'createdAt', 'expiresAt', 'at'])

/** `saveCommand(use)` runs in the transaction that uses up the grant. */
export function sqlitePinStore(db, saveCommand = () => {}) {
  for (const [table, names] of Object.entries(columns)) db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${names.map(name =>
    name + (numbers.has(name) ? ' INTEGER' : ' TEXT') + ' NOT NULL' + (name === 'slot' ? ' PRIMARY KEY' : '')).join(', ')})`)
  const run = (sql, ...values) => Number(db.prepare(sql).run(...values).changes)
  const find = (table, slot) => db.prepare(`SELECT * FROM ${table} WHERE slot = ?`).get(slot) ?? null
  const values = (table, row) => columns[table].map(name => name === 'enabled' ? Number(row[name]) : row[name])
  const insert = (table, row, rule = '') =>
    run(`INSERT INTO ${table} (${columns[table]}) VALUES (${columns[table].map(() => '?')}) ${rule}`, ...values(table, row))
  const swap = (table, row) => row.rev === 1 ? insert(table, row, 'ON CONFLICT (slot) DO NOTHING') === 1
    : run(`UPDATE ${table} SET ${columns[table].map(name => name + ' = ?')} WHERE slot = ? AND rev = ?`, ...values(table, row), row.slot, row.rev - 1) === 1
  const profile = row => row && { ...row, enabled: !!row.enabled }

  return {
    profile: async slot => profile(find('relay_pin_profile', slot)),
    profiles: async organizationId => db.prepare('SELECT * FROM relay_pin_profile WHERE organizationId = ?').all(organizationId).map(profile),
    saveProfile: async row => swap('relay_pin_profile', row),
    counter: async slot => find('relay_pin_counter', slot),
    saveCounter: async row => swap('relay_pin_counter', row),
    grant: async slot => find('relay_pin_grant', slot),
    addGrant: async row => { insert('relay_pin_grant', row) },
    async takeGrant(slot, use) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const taken = run('DELETE FROM relay_pin_grant WHERE slot = ?', slot) === 1
        if (taken && use) saveCommand(use)
        db.exec('COMMIT')
        return taken
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    dropGrants: async (organizationId, userId) => { run('DELETE FROM relay_pin_grant WHERE organizationId = ? AND userId = ?', organizationId, userId) },
    setting: async slot => find('relay_pin_setting', slot)?.value ?? null,
    saveSetting: async row => { insert('relay_pin_setting', row, 'ON CONFLICT (slot) DO UPDATE SET value = excluded.value') },
    addEvent: async event => { insert('relay_pin_event', event) },
    events: async (organizationId, before, limit) =>
      db.prepare('SELECT * FROM relay_pin_event WHERE organizationId = ? AND at < ? ORDER BY at DESC, rowid DESC LIMIT ?').all(organizationId, before, limit),
    async purge(grantsBefore, countersBefore) {
      run('DELETE FROM relay_pin_grant WHERE expiresAt <= ?', grantsBefore)
      run('DELETE FROM relay_pin_counter WHERE changedAt < ? AND lockedUntil < ?', countersBefore, countersBefore)
    },
  }
}
