/** How legitimate users misbehave without meaning harm, and what counts as hurting them. */
export const PROFILES = ['normal', 'double-click', 'reload', 'foreign-link', 'retry'] as const;
export type Profile = (typeof PROFILES)[number];

/** The step at which one-off behaviour happens, early enough for every session to reach it. */
export const SPECIAL_STEP = 3;
const DOUBLE_CLICK_EVERY = 3;

/** By position, so every group of ten users holds the same mix: six normal and one of each other. */
export function profileFor(index: number, mixed: boolean): Profile {
  return mixed ? (PROFILES[(index % 10) - 5] ?? 'normal') : 'normal';
}

export interface PlannedRequest {
  readonly path: string;
  /** A refusal the user brought on themselves; absent when the request must succeed. */
  readonly expected?: number;
}

export interface Actions {
  readonly requests: readonly PlannedRequest[];
  /** Sent at once, or each after the previous answer. */
  readonly together: boolean;
}

export function actionsFor(
  profile: Profile,
  step: number,
  path: string,
  context: { foreign: readonly number[]; pick: (min: number, max: number) => number },
): Actions {
  const one: Actions = { requests: [{ path }], together: false };
  if (profile === 'double-click') return step % DOUBLE_CLICK_EVERY === 0 ? { requests: [{ path }, { path }], together: true } : one;
  if (step !== SPECIAL_STEP) return one;
  const refused = (id: number): PlannedRequest => ({ path: `/orders/${id}`, expected: 404 });
  switch (profile) {
    case 'reload':
      return { requests: Array.from({ length: context.pick(5, 10) }, () => ({ path })), together: true };
    case 'foreign-link':
      return { requests: context.foreign.slice(0, context.pick(1, 2)).map(refused), together: false };
    case 'retry':
      return { requests: Array.from({ length: 3 }, () => refused(context.foreign[0]!)), together: false };
    default:
      return one;
  }
}

export const isHarm = (status: number, expected?: number): boolean => status >= 400 && status !== expected;
/** A request that had to be refused and was served: the API leaked someone else's data. */
export const isExposure = (status: number, expected?: number): boolean => expected !== undefined && status < 400;

export interface LegitResult {
  readonly users: number;
  /** Users refused something that should have succeeded, or with a session blocked or restricted. */
  readonly affected: number;
  /** Requests for another user's order that were served. */
  readonly exposed: number;
  readonly requests: number;
  /** Harmful refusals by status and reason. */
  readonly refusals: Record<string, number>;
  readonly profiles: Partial<Record<Profile, { users: number; affected: number }>>;
}

export function mergeLegit(groups: readonly LegitResult[]): LegitResult {
  const refusals: Record<string, number> = {};
  const profiles: LegitResult['profiles'] = {};
  for (const group of groups) {
    for (const [key, count] of Object.entries(group.refusals)) refusals[key] = (refusals[key] ?? 0) + count;
    for (const [key, { users, affected }] of Object.entries(group.profiles) as [Profile, { users: number; affected: number }][]) {
      const total = profiles[key] ?? { users: 0, affected: 0 };
      profiles[key] = { users: total.users + users, affected: total.affected + affected };
    }
  }
  const sum = (key: 'users' | 'affected' | 'exposed' | 'requests') => groups.reduce((total, g) => total + g[key], 0);
  return { users: sum('users'), affected: sum('affected'), exposed: sum('exposed'), requests: sum('requests'), refusals, profiles };
}
