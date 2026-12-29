/** Every row carries a `slot`: a short, unique text key made by Relay. Times are Unix milliseconds. */
export type PinProfile = {
  slot: string
  organizationId: string
  userId: string
  /** The membership this PIN was made for. A person who left and came back needs a new PIN. */
  memberId: string
  length: 4 | 6 | 8
  hash: string
  /** `off`: an owner disabled it. `guessed`: too many wrong tries switched it off. */
  state: 'on' | 'off' | 'guessed'
  rev: number
}
export type PinCounter = {
  slot: string
  /** Slot of the PIN that this counter of one signed-in person belongs to. Empty for the counter of a PIN as a whole. */
  about: string
  failures: number
  lockouts: number
  lockedUntil: number
  /** Wrong tries since the PIN was set. Only on the counter of a PIN as a whole. */
  total: number
  changedAt: number
  rev: number
}
export type PinGrant = {
  slot: string
  organizationId: string
  userId: string
  profileRev: number
  /** Keyed hash of everything the grant is bound to. */
  binding: string
  createdAt: number
  expiresAt: number
}
export type PinSetting = { slot: string; organizationId: string; value: string }
export type PinEvent = {
  organizationId: string
  at: number
  actorId: string
  userId: string
  entityId: string
  action: string
  result: string
  requestId: string
}
/** One command, saved before the device is called. A row that stays `started` means nobody knows what the device did. */
export type PinCommand = {
  slot: string
  organizationId: string
  entityId: string
  actorId: string
  /** The person whose PIN was used, empty when none was needed. */
  userId: string
  action: string
  requestId: string
  /** Keyed hash of the entity, action, values and revision. */
  fingerprint: string
  state: 'started' | 'done' | 'failed' | 'unknown'
  at: number
}

/**
 * Where PIN data lives. Every write must be saved before its promise resolves, and a read must
 * see every earlier write. Calls marked ATOMIC must be one step in the database: a single
 * statement or a transaction, never a read followed by a separate write.
 * Run `checkPinStore` from `relay-ui/server/testing` against your own store.
 */
export interface PinStore {
  profile(slot: string): Promise<PinProfile | null>
  profiles(organizationId: string): Promise<PinProfile[]>
  /** ATOMIC. Save only when the stored `rev` is exactly `row.rev - 1`. No row counts as 0, so rev 1 inserts. Return whether it was saved. */
  saveProfile(row: PinProfile): Promise<boolean>
  counter(slot: string): Promise<PinCounter | null>
  /** ATOMIC. The same rule as `saveProfile`. The limit on tries depends on it. */
  saveCounter(row: PinCounter): Promise<boolean>
  grant(slot: string): Promise<PinGrant | null>
  addGrant(row: PinGrant): Promise<void>
  /**
   * ATOMIC. Delete the grant, and insert `command` when it is given: both or neither. Return true for exactly
   * one caller. Return false, and change nothing, when the grant is gone or a command with this slot exists.
   */
  takeGrant(slot: string, command?: PinCommand): Promise<boolean>
  dropGrants(organizationId: string, userId: string): Promise<void>
  command(slot: string): Promise<PinCommand | null>
  /** ATOMIC. Insert. Return false when a command with this slot exists. */
  addCommand(row: PinCommand): Promise<boolean>
  /** Set the state and time of a command that is still `started`. */
  finishCommand(slot: string, state: PinCommand['state'], at: number): Promise<void>
  /** Delete the counters with this `about`. It is never empty. */
  dropCounters(about: string): Promise<void>
  setting(slot: string): Promise<string | null>
  /** Insert or replace. */
  saveSetting(row: PinSetting): Promise<void>
  addEvent(event: PinEvent): Promise<void>
  /** Newest first, only this organization, only events before `before`. */
  events(organizationId: string, before: number, limit: number): Promise<PinEvent[]>
  /** Delete grants with `expiresAt <= grantsBefore`, and counters with `total` 0 where `changedAt` and `lockedUntil` are both below `countersBefore`. */
  purge(grantsBefore: number, countersBefore: number): Promise<void>
}
