/** Every row carries a `slot`: a short, unique text key made by Relay. Times are Unix milliseconds. */
export type PinProfile = {
  slot: string
  organizationId: string
  userId: string
  /** The membership this PIN was made for. A person who left and came back needs a new PIN. */
  memberId: string
  length: 4 | 6 | 8
  hash: string
  enabled: boolean
  rev: number
}
export type PinCounter = {
  slot: string
  failures: number
  lockouts: number
  lockedUntil: number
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
/** What a used grant allowed. Save it as your command record in the same transaction, see `takeGrant`. */
export type PinUse = {
  organizationId: string
  actorId: string
  userId: string
  entityId: string
  command: { action: string; args: Record<string, string | number | boolean | number[]>; expectedRevision: number; requestId: string }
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
   * ATOMIC. Delete the grant and return true for exactly one caller, false for all others.
   * When `use` is given you may save it as the command record in the same transaction. If that fails, keep the grant and throw.
   */
  takeGrant(slot: string, use?: PinUse): Promise<boolean>
  dropGrants(organizationId: string, userId: string): Promise<void>
  setting(slot: string): Promise<string | null>
  /** Insert or replace. */
  saveSetting(row: PinSetting): Promise<void>
  addEvent(event: PinEvent): Promise<void>
  /** Newest first, only this organization, only events before `before`. */
  events(organizationId: string, before: number, limit: number): Promise<PinEvent[]>
  /** Delete grants with `expiresAt <= grantsBefore`, and counters where `changedAt` and `lockedUntil` are both below `countersBefore`. */
  purge(grantsBefore: number, countersBefore: number): Promise<void>
}
