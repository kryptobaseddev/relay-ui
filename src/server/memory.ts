import type { PinCommand, PinCounter, PinEvent, PinGrant, PinProfile, PinStore } from './store.ts'

/** Keeps everything in memory, for tests and trials. A restart forgets lockouts, so never use it for real. */
export function memoryPinStore() {
  const profiles = new Map<string, PinProfile>()
  const counters = new Map<string, PinCounter>()
  const grants = new Map<string, PinGrant>()
  const settings = new Map<string, string>()
  const events: PinEvent[] = []
  const commands = new Map<string, PinCommand>()
  // No await inside a function below, so each call is one step.
  const swap = <Row extends { slot: string; rev: number }>(rows: Map<string, Row>, row: Row) => {
    if ((rows.get(row.slot)?.rev ?? 0) !== row.rev - 1) return false
    rows.set(row.slot, { ...row })
    return true
  }
  const copy = <Row>(row: Row | undefined) => row ? { ...row } : null
  const store: PinStore = {
    profile: async slot => copy(profiles.get(slot)),
    profiles: async organizationId => [...profiles.values()].filter(row => row.organizationId === organizationId).map(row => ({ ...row })),
    saveProfile: async row => swap(profiles, row),
    counter: async slot => copy(counters.get(slot)),
    saveCounter: async row => swap(counters, row),
    grant: async slot => copy(grants.get(slot)),
    addGrant: async row => { grants.set(row.slot, { ...row }) },
    takeGrant: async (slot, command) => {
      if (!grants.has(slot) || (command && commands.has(command.slot))) return false
      grants.delete(slot)
      if (command) commands.set(command.slot, { ...command })
      return true
    },
    command: async slot => copy(commands.get(slot)),
    addCommand: async row => {
      if (commands.has(row.slot)) return false
      commands.set(row.slot, { ...row })
      return true
    },
    finishCommand: async (slot, state, at) => {
      const row = commands.get(slot)
      if (row?.state === 'started') commands.set(slot, { ...row, state, at })
    },
    dropCounters: async about => { for (const row of counters.values()) if (row.about === about) counters.delete(row.slot) },
    dropGrants: async (organizationId, userId) => {
      for (const row of grants.values()) if (row.organizationId === organizationId && row.userId === userId) grants.delete(row.slot)
    },
    setting: async slot => settings.get(slot) ?? null,
    saveSetting: async row => { settings.set(row.slot, row.value) },
    addEvent: async event => { events.push({ ...event }) },
    events: async (organizationId, before, limit) =>
      events.filter(event => event.organizationId === organizationId && event.at < before).reverse().sort((a, b) => b.at - a.at).slice(0, limit),
    purge: async (grantsBefore, countersBefore) => {
      for (const row of grants.values()) if (row.expiresAt <= grantsBefore) grants.delete(row.slot)
      for (const row of counters.values()) if (!row.total && row.changedAt < countersBefore && row.lockedUntil < countersBefore) counters.delete(row.slot)
    },
  }
  /** `dump` shows everything stored, so a test can look for things that must not be there. */
  return Object.assign(store, { dump: () => JSON.stringify([[...profiles.values()], [...counters.values()], [...grants.values()], [...commands.values()], [...settings], events]) })
}
