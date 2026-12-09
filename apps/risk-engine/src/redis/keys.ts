/**
 * Every Redis key the engine touches. The first group is the contract the SDK
 * reads; the second is the engine's own state.
 * The prefix is the same one the SDK is configured with.
 */
export class Keys {
  constructor(private readonly prefix: string) {}

  // --- Read by the SDK ---
  score(sid: string): string {
    return `${this.prefix}score:sid:${sid}`;
  }
  blockSid(sid: string): string {
    return `${this.prefix}block:sid:${sid}`;
  }
  blockIp(ip: string): string {
    return `${this.prefix}block:ip:${ip}`;
  }
  restrictSub(sub: string): string {
    return `${this.prefix}restrict:sub:${sub}`;
  }
  get heartbeat(): string {
    return `${this.prefix}engine:heartbeat`;
  }

  // --- Engine state ---
  /** Hash with the session's score, last signal and revoked flag. */
  session(sid: string): string {
    return `${this.prefix}engine:sess:${sid}`;
  }
  /** Sorted set of sessions waiting for score recovery, ordered by the time they are due. */
  get recovery(): string {
    return `${this.prefix}engine:recovery`;
  }
  /** Remembers an event id so a repeat is dropped. */
  seen(eventId: string): string {
    return `${this.prefix}engine:seen:${eventId}`;
  }
  /** Fixed-window counter of one rule's signal for one session. */
  counter(rule: string, sid: string): string {
    return `${this.prefix}engine:cnt:${rule}:${sid}`;
  }
  /** Distinct members seen in a window (sorted set: member -> time). */
  distinct(rule: string, sid: string): string {
    return `${this.prefix}engine:set:${rule}:${sid}`;
  }
  streak(sid: string): string {
    return `${this.prefix}engine:streak:${sid}`;
  }
  network(sid: string): string {
    return `${this.prefix}engine:net:${sid}`;
  }
  /** Set while a rule's penalty is in cooldown, so one burst costs points once per window. */
  fired(rule: string, sid: string): string {
    return `${this.prefix}engine:fired:${rule}:${sid}`;
  }
  /** Users (or sessions without one) seen from one IP recently (sorted set: id -> time). */
  ipSeenAccounts(ip: string): string {
    return `${this.prefix}engine:ipseen:${ip}`;
  }
  /** Users or sessions blocked from one IP recently (sorted set: id -> time). */
  ipBlockedSessions(ip: string): string {
    return `${this.prefix}engine:ipsess:${ip}`;
  }
  /** Sessions of one user blocked recently (sorted set: sid -> time). */
  userBlockedSessions(sub: string): string {
    return `${this.prefix}engine:usersess:${sub}`;
  }
  /** Blocks applied in Redis whose incident and audit record are not yet in PostgreSQL (sid -> JSON). */
  get pendingBlocks(): string {
    return `${this.prefix}engine:pending:blocks`;
  }
  get stats(): string {
    return `${this.prefix}engine:stats`;
  }
}
